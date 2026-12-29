/**
 * Resolve the customer's first reply after a broadcast send so the
 * broadcast detail page can preview it and deep-link into Inbox.
 */

export type BroadcastReplyMessage = {
  id: string;
  conversation_id: string;
  content_text?: string | null;
  content_type?: string | null;
  interactive_reply_id?: string | null;
  created_at: string;
  sender_type: string;
};

export type BroadcastReplyRecipient = {
  id: string;
  contact_id: string | null;
  status: string;
  sent_at?: string | null;
  replied_at?: string | null;
  tapped_button?: string | null;
  contact?: { name?: string | null; phone?: string | null } | null;
};

export type BroadcastReplyRow = {
  recipientId: string;
  contactId: string | null;
  contactName: string;
  phone: string;
  repliedAt: string | null;
  tappedButton: string | null;
  preview: string;
  conversationId: string | null;
  messageId: string | null;
};

function previewFromMessage(
  message: BroadcastReplyMessage | null,
  tappedButton: string | null,
): string {
  if (tappedButton?.trim()) {
    return tappedButton.trim();
  }
  const text = message?.content_text?.trim();
  if (text) return text;
  if (message?.interactive_reply_id) {
    return message.interactive_reply_id;
  }
  switch (message?.content_type) {
    case "image":
      return "[Image]";
    case "audio":
      return "[Audio]";
    case "video":
      return "[Video]";
    case "document":
      return "[Document]";
    case "location":
      return "[Location]";
    case "interactive":
      return "[Button reply]";
    default:
      return "[Reply]";
  }
}

/**
 * Pick the earliest customer message at/after the broadcast send
 * (fallback: replied_at). Used once conversations + inbound messages
 * for the replied contacts have been loaded.
 */
export function pickReplyMessage(args: {
  messages: BroadcastReplyMessage[];
  conversationId: string | null;
  sentAt?: string | null;
  repliedAt?: string | null;
}): BroadcastReplyMessage | null {
  const { messages, conversationId, sentAt, repliedAt } = args;
  if (!conversationId) return null;

  const lowerBound = sentAt ?? repliedAt;
  const boundMs = lowerBound ? Date.parse(lowerBound) : NaN;

  let best: BroadcastReplyMessage | null = null;
  for (const msg of messages) {
    if (msg.conversation_id !== conversationId) continue;
    if (msg.sender_type !== "customer") continue;
    if (Number.isFinite(boundMs)) {
      const created = Date.parse(msg.created_at);
      if (Number.isFinite(created) && created < boundMs - 5_000) continue;
    }
    if (
      !best ||
      Date.parse(msg.created_at) < Date.parse(best.created_at)
    ) {
      best = msg;
    }
  }
  return best;
}

/** Map rows from `list_broadcast_replies` RPC (migration 081). */
export function broadcastReplyRowsFromRpc(
  rows: {
    recipient_id: string;
    contact_id: string | null;
    contact_name: string | null;
    phone: string | null;
    replied_at: string | null;
    tapped_button: string | null;
    conversation_id: string | null;
    message_id: string | null;
    content_text: string | null;
    content_type: string | null;
    interactive_reply_id: string | null;
    message_created_at: string | null;
  }[],
): BroadcastReplyRow[] {
  return rows.map((row) => {
    const message: BroadcastReplyMessage | null = row.message_id
      ? {
          id: row.message_id,
          conversation_id: row.conversation_id ?? "",
          content_text: row.content_text,
          content_type: row.content_type,
          interactive_reply_id: row.interactive_reply_id,
          created_at: row.message_created_at ?? row.replied_at ?? "",
          sender_type: "customer",
        }
      : null;
    return {
      recipientId: row.recipient_id,
      contactId: row.contact_id,
      contactName: row.contact_name?.trim() || row.phone || "Unknown",
      phone: row.phone ?? "",
      repliedAt: row.replied_at,
      tappedButton: row.tapped_button,
      preview: previewFromMessage(message, row.tapped_button),
      conversationId: row.conversation_id,
      messageId: row.message_id,
    };
  });
}

export function buildBroadcastReplyRows(args: {
  recipients: BroadcastReplyRecipient[];
  conversations: { id: string; contact_id: string | null }[];
  messages: BroadcastReplyMessage[];
}): BroadcastReplyRow[] {
  const convByContact = new Map<string, string>();
  for (const c of args.conversations) {
    if (c.contact_id) convByContact.set(c.contact_id, c.id);
  }

  const rows: BroadcastReplyRow[] = [];
  for (const recipient of args.recipients) {
    if (recipient.status !== "replied") continue;
    const contactId = recipient.contact_id;
    const conversationId = contactId
      ? (convByContact.get(contactId) ?? null)
      : null;
    const message = pickReplyMessage({
      messages: args.messages,
      conversationId,
      sentAt: recipient.sent_at,
      repliedAt: recipient.replied_at,
    });
    const tapped = recipient.tapped_button?.trim() || null;
    rows.push({
      recipientId: recipient.id,
      contactId,
      contactName: recipient.contact?.name?.trim() || "Unknown",
      phone: recipient.contact?.phone?.trim() || "—",
      repliedAt: recipient.replied_at ?? message?.created_at ?? null,
      tappedButton: tapped,
      preview: previewFromMessage(message, tapped),
      conversationId,
      messageId: message?.id ?? null,
    });
  }

  rows.sort((a, b) => {
    const am = a.repliedAt ? Date.parse(a.repliedAt) : 0;
    const bm = b.repliedAt ? Date.parse(b.repliedAt) : 0;
    return bm - am;
  });
  return rows;
}
