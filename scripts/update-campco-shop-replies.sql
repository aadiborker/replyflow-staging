-- Apply after deploying the matching flow engine. Replace the saved flow ID.
DO $$
DECLARE
  target_id uuid := 'PASTE-CAMPCO-CART-FLOW-ID-HERE';
BEGIN
  PERFORM 1 FROM public.flows
  WHERE id = target_id AND status = 'active' AND trigger_type = 'keyword'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected an active CAMPCO keyword flow';
  END IF;

  PERFORM 1 FROM public.flow_nodes
  WHERE flow_id = target_id AND node_key = 'home' AND node_type = 'send_list'
    AND jsonb_path_exists(config, '$.sections[*].rows[*] ? (@.reply_id == "nav_website" && @.next_node_key == "see_store")')
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected the CAMPCO shop website option';
  END IF;

  UPDATE public.flow_nodes
  SET config = jsonb_build_object(
    'text', 'Open the full CAMPCO website here: https://campcocart.com'
  )
  WHERE flow_id = target_id AND node_key = 'see_store' AND node_type = 'send_message';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected the CAMPCO shop website reply';
  END IF;

  UPDATE public.flow_nodes
  SET config = config - 'next_node_key'
  WHERE flow_id = target_id AND node_type = 'send_message'
    AND (
      (
        node_key IN ('see_industrial', 'see_oil', 'see_spice', 'see_baking', 'see_bestsellers', 'see_mouth')
        AND config->>'next_node_key' = 'home'
      ) OR (
        node_key IN ('see_chocolates', 'see_premium', 'see_treats', 'see_dark', 'see_gifts', 'see_drinking', 'see_eclairs')
        AND config->>'next_node_key' = 'chocolates_menu'
      )
    );

  UPDATE public.flows
  SET trigger_config = trigger_config || '{"match_type":"exact"}'::jsonb,
      fallback_policy = coalesce(fallback_policy, '{}'::jsonb) || '{"on_unknown_reply":"ignore"}'::jsonb,
      updated_at = now()
  WHERE id = target_id;
END;
$$;
