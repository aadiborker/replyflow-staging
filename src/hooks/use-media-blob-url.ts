"use client";

import { useEffect, useState } from "react";
import { isProxiedMediaUrl, loadMediaBlob } from "@/lib/media/blob-cache";
import { isChatMediaStorageUrl } from "@/lib/storage/chat-media";

export type MediaLoadStatus = "idle" | "loading" | "ready" | "error";

interface MediaBlobUrlState {
  /** Ready-to-render URL: signed/public media, or an object URL for proxied. */
  src: string | null;
  status: MediaLoadStatus;
}

/** A settled load, tagged with the URL it belongs to. */
interface ResolvedMedia {
  url: string;
  objectUrl: string | null;
  failed: boolean;
}

async function signChatMediaUrl(url: string): Promise<string> {
  const res = await fetch(
    `/api/media/sign?url=${encodeURIComponent(url)}`,
    { credentials: "same-origin" },
  );
  if (!res.ok) throw new Error(`sign failed (${res.status})`);
  const json = (await res.json()) as { signedUrl?: string };
  if (!json.signedUrl) throw new Error("sign failed: empty");
  return json.signedUrl;
}

/**
 * Resolve a `messages.media_url` into something an `<img>` can render.
 *
 * - Inbound `/api/whatsapp/media/*` → credentialed blob object URL.
 * - Private `chat-media` storage URLs → signed URL via `/api/media/sign`.
 * - Other https URLs → used as-is.
 *
 * Only use this for images. Video and audio must keep their plain URL so
 * the element streams instead of buffering up to 16 MB before it plays —
 * call `signChatMediaUrl` / the sign API for those when needed.
 */
export function useMediaBlobUrl(url: string | undefined): MediaBlobUrlState {
  const [resolved, setResolved] = useState<ResolvedMedia | null>(null);

  useEffect(() => {
    if (!url) return;
    if (!isProxiedMediaUrl(url) && !isChatMediaStorageUrl(url)) return;

    let cancelled = false;
    let objectUrl: string | null = null;

    const run = async () => {
      try {
        if (isChatMediaStorageUrl(url)) {
          const signed = await signChatMediaUrl(url);
          if (cancelled) return;
          setResolved({ url, objectUrl: signed, failed: false });
          return;
        }

        const blob = await loadMediaBlob(url);
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolved({ url, objectUrl, failed: false });
      } catch {
        if (cancelled) return;
        setResolved({ url, objectUrl: null, failed: true });
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  if (!url) return { src: null, status: "idle" };

  if (!isProxiedMediaUrl(url) && !isChatMediaStorageUrl(url)) {
    return { src: url, status: "ready" };
  }

  if (resolved?.url === url) {
    return resolved.failed
      ? { src: null, status: "error" }
      : { src: resolved.objectUrl, status: "ready" };
  }

  return { src: null, status: "loading" };
}
