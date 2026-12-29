"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * How often the sidebar refreshes the unread conversation count.
 * Replaces the previous always-on `conversations` Realtime channel,
 * which streamed every account conversation change to every dashboard
 * page (Contacts, Broadcasts, Settings, …).
 */
export const TOTAL_UNREAD_POLL_MS = 30_000;

/**
 * Count of conversations with at least one unread inbound message for
 * the current user. Used by the sidebar to surface a green dot on the
 * Inbox nav entry when the user is elsewhere in the app.
 *
 * Uses a cheap `count` head query on an interval (and on tab focus)
 * instead of postgres_changes, so large broadcasts / status storms do
 * not fan out conversation rows to idle dashboard sessions.
 */
export function useTotalUnread(): number {
  const [total, setTotal] = useState(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    const refresh = async () => {
      if (cancelled || inFlightRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      inFlightRef.current = true;
      try {
        // RLS scopes this to the signed-in member's account.
        const { count, error } = await supabase
          .from("conversations")
          .select("id", { count: "exact", head: true })
          .gt("unread_count", 0);
        if (cancelled || error) return;
        setTotal(count ?? 0);
      } finally {
        inFlightRef.current = false;
      }
    };

    void refresh();

    const interval = setInterval(() => {
      void refresh();
    }, TOTAL_UNREAD_POLL_MS);

    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return total;
}
