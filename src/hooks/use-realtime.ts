"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Message, Conversation } from "@/types";
import type { RealtimeChannel } from "@supabase/supabase-js";

interface RealtimeEvent<T> {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: T;
  old: Partial<T>;
}

interface UseRealtimeOptions {
  channelName: string;
  /** Required — conversations are filtered to this account. */
  accountId?: string | null;
  /**
   * When set, subscribe to `messages` for this thread only. Without it,
   * message Realtime is skipped; the conversation list still updates via
   * filtered `conversations` events (last_message / unread).
   */
  activeConversationId?: string | null;
  onMessageEvent?: (event: RealtimeEvent<Message>) => void;
  onConversationEvent?: (event: RealtimeEvent<Conversation>) => void;
  enabled?: boolean;
  /** Tear down the channel while the tab is hidden (default true). */
  pauseWhenHidden?: boolean;
}

export function conversationRealtimeFilter(accountId: string): string {
  return `account_id=eq.${accountId}`;
}

export function messageRealtimeFilter(conversationId: string): string {
  return `conversation_id=eq.${conversationId}`;
}

function useDocumentVisible(pauseWhenHidden: boolean): boolean {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (!pauseWhenHidden) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore visibility when tab pausing is disabled.
      setVisible(true);
      return;
    }
    const sync = () => {
      setVisible(document.visibilityState === "visible");
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [pauseWhenHidden]);

  return pauseWhenHidden ? visible : true;
}

export function useRealtime({
  channelName,
  accountId,
  activeConversationId = null,
  onMessageEvent,
  onConversationEvent,
  enabled = true,
  pauseWhenHidden = true,
}: UseRealtimeOptions) {
  const channelRef = useRef<RealtimeChannel | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const documentVisible = useDocumentVisible(pauseWhenHidden);

  // Store latest callbacks in refs to avoid re-subscribing when the
  // parent re-renders with fresh closures. Assigned inside an effect
  // so the mutation doesn't happen during render (React 19's refs
  // rule) — subscribers only read `.current` inside async Realtime
  // callbacks, which always run after the render that updates it.
  const onMessageRef = useRef(onMessageEvent);
  const onConversationRef = useRef(onConversationEvent);
  useEffect(() => {
    onMessageRef.current = onMessageEvent;
    onConversationRef.current = onConversationEvent;
  });

  const live = enabled && documentVisible && Boolean(accountId);

  useEffect(() => {
    if (!live || !accountId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Reflect a disconnected channel immediately.
      setIsConnected(false);
      return;
    }

    const supabase = createClient();

    let channel = supabase.channel(
      `${channelName}:${accountId}:${activeConversationId ?? "list"}`,
    );

    channel = channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "conversations",
        filter: conversationRealtimeFilter(accountId),
      },
      (payload) => {
        onConversationRef.current?.({
          eventType: payload.eventType as RealtimeEvent<Conversation>["eventType"],
          new: payload.new as Conversation,
          old: payload.old as Partial<Conversation>,
        });
      },
    );

    // Only the open thread needs message payloads. Status updates and
    // bubbles for other chats would otherwise stream the whole account
    // (including broadcast inbox rows when that persist path is on).
    if (activeConversationId) {
      channel = channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: messageRealtimeFilter(activeConversationId),
        },
        (payload) => {
          onMessageRef.current?.({
            eventType: payload.eventType as RealtimeEvent<Message>["eventType"],
            new: payload.new as Message,
            old: payload.old as Partial<Message>,
          });
        },
      );
    }

    channel.subscribe((status) => {
      setIsConnected(status === "SUBSCRIBED");
    });

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
      setIsConnected(false);
    };
  }, [channelName, accountId, activeConversationId, live]);

  const unsubscribe = useCallback(() => {
    if (channelRef.current) {
      const supabase = createClient();
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
      setIsConnected(false);
    }
  }, []);

  return { isConnected, unsubscribe };
}
