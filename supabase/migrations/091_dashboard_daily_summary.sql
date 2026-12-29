-- One bounded result for both daily cards. Keep the existing RLS policies.
CREATE OR REPLACE FUNCTION public.dashboard_daily_summary(
  p_account_id uuid, p_yesterday timestamptz, p_today timestamptz,
  p_tomorrow timestamptz, p_recovery_start timestamptz, p_commerce boolean
) RETURNS TABLE(today_count bigint, yesterday_count bigint, recovered_count bigint, revenue numeric)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = auth.uid() AND account_id = p_account_id) THEN
    RAISE EXCEPTION 'Account access denied' USING ERRCODE = '42501';
  END IF;
  SELECT s.today_count, s.yesterday_count INTO today_count, yesterday_count
  FROM dashboard_sent_counts(p_yesterday, p_today, p_tomorrow) s;
  IF p_commerce AND EXISTS (
    SELECT 1 FROM woocommerce_abandoned_carts WHERE account_id = p_account_id
  ) THEN
    SELECT count(*), COALESCE(sum(recovered_total), 0) INTO recovered_count, revenue
    FROM woocommerce_abandoned_carts
    WHERE account_id = p_account_id AND status = 'recovered' AND recovered_at >= p_recovery_start;
  END IF;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.dashboard_daily_summary(uuid,timestamptz,timestamptz,timestamptz,timestamptz,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dashboard_daily_summary(uuid,timestamptz,timestamptz,timestamptz,timestamptz,boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
