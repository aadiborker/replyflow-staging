-- Backfill inbox conversations + bubbles from broadcasts that already
-- reached Meta. Those sends lived only on broadcast_recipients, so the
-- chat thread never showed them.
--
-- Idempotent: skips contacts that already have a conversation, and
-- skips whatsapp_message_id values already stored on messages.

CREATE OR REPLACE FUNCTION public.render_broadcast_template_body(
  p_body text,
  p_template_name text,
  p_vars jsonb,
  p_name text,
  p_phone text,
  p_email text,
  p_company text
) RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  result text := COALESCE(NULLIF(trim(p_body), ''), '');
  rec record;
  replacement text;
  slot text;
  mapping jsonb;
BEGIN
  IF result = '' THEN
    RETURN '[template: ' || COALESCE(p_template_name, 'broadcast') || ']';
  END IF;

  FOR rec IN
    SELECT DISTINCT (m)[1] AS n
    FROM regexp_matches(result, '\{\{(\d+)\}\}', 'g') AS m
  LOOP
    slot := rec.n;
    replacement := NULL;
    IF p_vars IS NOT NULL THEN
      mapping := COALESCE(p_vars -> slot, p_vars -> ('{{' || slot || '}}'));
      IF mapping IS NOT NULL THEN
        IF mapping ->> 'type' = 'static' THEN
          replacement := COALESCE(mapping ->> 'value', '');
        ELSIF mapping ->> 'type' = 'field' THEN
          replacement := CASE mapping ->> 'value'
            WHEN 'name' THEN p_name
            WHEN 'phone' THEN p_phone
            WHEN 'email' THEN p_email
            WHEN 'company' THEN p_company
            ELSE ''
          END;
        END IF;
      END IF;
    END IF;
    result := replace(
      result,
      '{{' || slot || '}}',
      COALESCE(replacement, '{{' || slot || '}}')
    );
  END LOOP;

  RETURN result;
END;
$$;

ALTER FUNCTION public.render_broadcast_template_body(
  text, text, jsonb, text, text, text, text
) OWNER TO postgres;

-- 1) Open a conversation for every sent recipient that has a contact
--    but no thread yet.
INSERT INTO conversations (
  account_id,
  user_id,
  contact_id,
  status,
  created_at,
  updated_at
)
SELECT DISTINCT ON (b.account_id, r.contact_id)
  b.account_id,
  COALESCE(b.user_id, acc.owner_user_id),
  r.contact_id,
  'open',
  COALESCE(r.sent_at, r.created_at, NOW()),
  NOW()
FROM broadcast_recipients r
JOIN broadcasts b ON b.id = r.broadcast_id
JOIN accounts acc ON acc.id = b.account_id
WHERE r.contact_id IS NOT NULL
  AND r.whatsapp_message_id IS NOT NULL
  AND r.status IN ('sent', 'delivered', 'read', 'replied')
  AND NOT EXISTS (
    SELECT 1
    FROM conversations c
    WHERE c.account_id = b.account_id
      AND c.contact_id = r.contact_id
  );

-- 2) Write the outbound bubble. Prefer the account's matching
--    template language, then any language of the same name.
INSERT INTO messages (
  conversation_id,
  sender_type,
  content_type,
  content_text,
  template_name,
  message_id,
  status,
  created_at
)
SELECT
  c.id,
  'agent',
  'template',
  public.render_broadcast_template_body(
    COALESCE(t_exact.body_text, t_any.body_text),
    b.template_name,
    b.template_variables,
    ct.name,
    ct.phone,
    ct.email,
    ct.company
  ),
  b.template_name,
  r.whatsapp_message_id,
  CASE r.status
    WHEN 'read' THEN 'read'
    WHEN 'delivered' THEN 'delivered'
    ELSE 'sent'
  END,
  COALESCE(r.sent_at, r.created_at, NOW())
FROM broadcast_recipients r
JOIN broadcasts b ON b.id = r.broadcast_id
JOIN contacts ct ON ct.id = r.contact_id
JOIN conversations c
  ON c.account_id = b.account_id
 AND c.contact_id = r.contact_id
LEFT JOIN message_templates t_exact
  ON t_exact.account_id = b.account_id
 AND t_exact.name = b.template_name
 AND t_exact.language = COALESCE(b.template_language, 'en_US')
LEFT JOIN LATERAL (
  SELECT mt.body_text
  FROM message_templates mt
  WHERE mt.account_id = b.account_id
    AND mt.name = b.template_name
  ORDER BY mt.created_at ASC
  LIMIT 1
) t_any ON t_exact.body_text IS NULL
WHERE r.contact_id IS NOT NULL
  AND r.whatsapp_message_id IS NOT NULL
  AND r.status IN ('sent', 'delivered', 'read', 'replied')
  AND NOT EXISTS (
    SELECT 1
    FROM messages m
    WHERE m.message_id = r.whatsapp_message_id
  );

-- 3) Refresh the conversation preview when this broadcast is the
--    newest thing in the thread.
UPDATE conversations c
SET last_message_text = src.content_text,
    last_message_at = src.created_at,
    updated_at = NOW()
FROM (
  SELECT DISTINCT ON (m.conversation_id)
    m.conversation_id,
    m.content_text,
    m.created_at
  FROM messages m
  JOIN broadcast_recipients r ON r.whatsapp_message_id = m.message_id
  WHERE m.sender_type = 'agent'
    AND m.content_type = 'template'
  ORDER BY m.conversation_id, m.created_at DESC, m.id DESC
) src
WHERE c.id = src.conversation_id
  AND (c.last_message_at IS NULL OR c.last_message_at <= src.created_at);
