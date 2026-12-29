-- Run in the CAMPCO production project after replacing the flow ID below.
-- Applies atomically to the active shop, with or without the welcome already installed.
-- Preserves the home menu options and tracked links.
DO $$
DECLARE
  target_id uuid := 'PASTE-CAMPCO-CART-FLOW-ID-HERE';
  start_destination text;
BEGIN
  PERFORM 1 FROM public.flows
  WHERE id = target_id AND status = 'active' AND trigger_type = 'keyword'
    AND entry_node_id = 'start'
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(trigger_config->'keywords') AS word
      WHERE lower(btrim(word)) = 'hi'
    )
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected an active keyword flow with the Hi trigger and entry node start';
  END IF;

  PERFORM 1 FROM public.flow_nodes
  WHERE flow_id = target_id AND node_key = 'home' AND node_type = 'send_list'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected the existing CAMPCO Cart home menu';
  END IF;

  SELECT config->>'next_node_key' INTO start_destination
  FROM public.flow_nodes
  WHERE flow_id = target_id AND node_key = 'start' AND node_type = 'start'
  FOR UPDATE;
  IF start_destination IS NULL OR start_destination NOT IN ('home', 'campco_welcome') THEN
    RAISE EXCEPTION 'Expected start to lead to home or campco_welcome';
  END IF;

  IF start_destination = 'home' THEN
    INSERT INTO public.flow_nodes (flow_id, node_key, node_type, config)
    VALUES
    (target_id, 'campco_welcome', 'send_buttons', '{
      "text": "Hi! Welcome to *CAMPCO* 🍫 How can we help you today?",
      "buttons": [
        {"reply_id":"campco_our_products","title":"Our Products","next_node_key":"home"},
        {"reply_id":"campco_chat_team","title":"Chat with our team","next_node_key":"campco_chat_ack"}
      ]
    }'),
    (target_id, 'campco_chat_ack', 'send_message', '{
      "text": "Sure! Please type your question here and our team will get back to you.",
      "next_node_key": "campco_chat_handoff"
    }'),
    (target_id, 'campco_chat_handoff', 'handoff', '{
      "note": "Customer selected Chat with our team from the CAMPCO welcome."
    }');

    UPDATE public.flow_nodes
    SET config = jsonb_set(config, '{next_node_key}', '"campco_welcome"'::jsonb)
    WHERE flow_id = target_id AND node_key = 'start';
  END IF;

  UPDATE public.flow_nodes
  SET config = jsonb_set(config, '{text}', to_jsonb(
    regexp_replace(config->>'text', '^[^' || chr(10) || chr(13) || ']*',
      'Browse our products below 🍫')
  ))
  WHERE flow_id = target_id AND node_key = 'home'
    AND config->>'text' LIKE 'Welcome to *CAMPCO Cart*%';

  UPDATE public.flows
  SET trigger_config = trigger_config || '{"match_type":"exact","case_sensitive":false}'::jsonb,
      fallback_policy = fallback_policy || '{"on_unknown_reply":"ignore"}'::jsonb,
      updated_at = now()
  WHERE id = target_id;
END;
$$;
