import { describe, expect, it } from "vitest";
import {
  buildBroadcastReplyRows,
  pickReplyMessage,
} from "./replies";

describe("pickReplyMessage", () => {
  it("picks the earliest customer message after sent_at", () => {
    const message = pickReplyMessage({
      conversationId: "c1",
      sentAt: "2026-11-06T10:00:00.000Z",
      messages: [
        {
          id: "m0",
          conversation_id: "c1",
          sender_type: "customer",
          content_text: "too early",
          created_at: "2026-11-06T09:00:00.000Z",
        },
        {
          id: "m1",
          conversation_id: "c1",
          sender_type: "customer",
          content_text: "first reply",
          created_at: "2026-11-06T10:05:00.000Z",
        },
        {
          id: "m2",
          conversation_id: "c1",
          sender_type: "customer",
          content_text: "second",
          created_at: "2026-11-06T10:10:00.000Z",
        },
      ],
    });
    expect(message?.id).toBe("m1");
  });
});

describe("buildBroadcastReplyRows", () => {
  it("builds preview rows with inbox deep-link ids", () => {
    const rows = buildBroadcastReplyRows({
      recipients: [
        {
          id: "r1",
          contact_id: "ct1",
          status: "replied",
          sent_at: "2026-11-06T10:00:00.000Z",
          replied_at: "2026-11-06T10:05:00.000Z",
          contact: { name: "Ada", phone: "+1555" },
        },
        {
          id: "r2",
          contact_id: "ct2",
          status: "sent",
          contact: { name: "Skip", phone: "+1" },
        },
      ],
      conversations: [{ id: "cv1", contact_id: "ct1" }],
      messages: [
        {
          id: "m1",
          conversation_id: "cv1",
          sender_type: "customer",
          content_text: "Yes interested",
          created_at: "2026-11-06T10:05:00.000Z",
        },
      ],
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      contactName: "Ada",
      preview: "Yes interested",
      conversationId: "cv1",
      messageId: "m1",
    });
  });

  it("prefers tapped button label when present", () => {
    const rows = buildBroadcastReplyRows({
      recipients: [
        {
          id: "r1",
          contact_id: "ct1",
          status: "replied",
          sent_at: "2026-11-06T10:00:00.000Z",
          tapped_button: "I'm interested",
          contact: { name: "Ada", phone: "+1555" },
        },
      ],
      conversations: [{ id: "cv1", contact_id: "ct1" }],
      messages: [
        {
          id: "m1",
          conversation_id: "cv1",
          sender_type: "customer",
          content_type: "interactive",
          interactive_reply_id: "interested",
          created_at: "2026-11-06T10:05:00.000Z",
        },
      ],
    });
    expect(rows[0].preview).toBe("I'm interested");
  });
});
