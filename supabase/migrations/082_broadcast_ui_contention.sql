-- Reduce lock contention while large broadcasts are sending, and speed
-- chronological recipient paging used by the detail page.

-- A) One UPDATE per status change (was up to 4 sequential UPDATEs via _bcast_bump).
CREATE OR REPLACE FUNCTION public.broadcast_recipient_aggregate_trigger()
RETURNS TRIGGER AS $$
DECLARE
  bid uuid;
  old_status text;
  new_status text;
  d_sent int := 0;
  d_delivered int := 0;
  d_read int := 0;
  d_replied int := 0;
  d_failed int := 0;
BEGIN
  IF TG_OP = 'DELETE' THEN
    bid := OLD.broadcast_id;
    old_status := OLD.status;
    new_status := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    bid := NEW.broadcast_id;
    old_status := NULL;
    new_status := NEW.status;
  ELSE
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
      RETURN NEW;
    END IF;
    bid := NEW.broadcast_id;
    old_status := OLD.status;
    new_status := NEW.status;
  END IF;

  IF old_status = 'sent' THEN
    d_sent := d_sent - 1;
  ELSIF old_status = 'delivered' THEN
    d_sent := d_sent - 1;
    d_delivered := d_delivered - 1;
  ELSIF old_status = 'read' THEN
    d_sent := d_sent - 1;
    d_delivered := d_delivered - 1;
    d_read := d_read - 1;
  ELSIF old_status = 'replied' THEN
    d_sent := d_sent - 1;
    d_delivered := d_delivered - 1;
    d_read := d_read - 1;
    d_replied := d_replied - 1;
  ELSIF old_status = 'failed' THEN
    d_failed := d_failed - 1;
  END IF;

  IF new_status = 'sent' THEN
    d_sent := d_sent + 1;
  ELSIF new_status = 'delivered' THEN
    d_sent := d_sent + 1;
    d_delivered := d_delivered + 1;
  ELSIF new_status = 'read' THEN
    d_sent := d_sent + 1;
    d_delivered := d_delivered + 1;
    d_read := d_read + 1;
  ELSIF new_status = 'replied' THEN
    d_sent := d_sent + 1;
    d_delivered := d_delivered + 1;
    d_read := d_read + 1;
    d_replied := d_replied + 1;
  ELSIF new_status = 'failed' THEN
    d_failed := d_failed + 1;
  END IF;

  IF d_sent = 0 AND d_delivered = 0 AND d_read = 0 AND d_replied = 0 AND d_failed = 0 THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  UPDATE broadcasts SET
    sent_count = GREATEST(0, sent_count + d_sent),
    delivered_count = GREATEST(0, delivered_count + d_delivered),
    read_count = GREATEST(0, read_count + d_read),
    replied_count = GREATEST(0, replied_count + d_replied),
    failed_count = GREATEST(0, failed_count + d_failed),
    updated_at = NOW()
  WHERE id = bid;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- B) Chronological recipient list: order by sent_at, created_at, id.
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_broadcast_sent_at
  ON public.broadcast_recipients (broadcast_id, sent_at ASC NULLS LAST, created_at ASC, id);
