import { describe, expect, it } from "vitest";
import {
  conversationRealtimeFilter,
  messageRealtimeFilter,
} from "./use-realtime";
import { TOTAL_UNREAD_POLL_MS } from "./use-total-unread";

describe("realtime filters", () => {
  it("scopes conversations to the account", () => {
    expect(conversationRealtimeFilter("acc-123")).toBe(
      "account_id=eq.acc-123",
    );
  });

  it("scopes messages to the open thread", () => {
    expect(messageRealtimeFilter("conv-9")).toBe(
      "conversation_id=eq.conv-9",
    );
  });
});

describe("useTotalUnread polling", () => {
  it("polls on a modest interval instead of streaming every conversation change", () => {
    expect(TOTAL_UNREAD_POLL_MS).toBe(30_000);
  });
});
