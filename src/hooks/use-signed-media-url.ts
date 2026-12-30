"use client";

import { useEffect, useState } from "react";
import { isChatMediaStorageUrl } from "@/lib/storage/chat-media";

/**
 * For streaming media (video/audio) and document links that cannot go
 * through the image blob hook. Re-signs private chat-media URLs; leaves
 * other URLs untouched.
 */
export function useSignedMediaUrl(url: string | undefined): string | undefined {
  const [signed, setSigned] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!url) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear the previous URL when the source disappears.
      setSigned(undefined);
      return;
    }
    if (!isChatMediaStorageUrl(url)) {
      setSigned(url);
      return;
    }

    let cancelled = false;
    void fetch(`/api/media/sign?url=${encodeURIComponent(url)}`, {
      credentials: "same-origin",
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { signedUrl?: string };
        if (!json.signedUrl) throw new Error("empty");
        if (!cancelled) setSigned(json.signedUrl);
      })
      .catch(() => {
        if (!cancelled) setSigned(undefined);
      });

    return () => {
      cancelled = true;
    };
  }, [url]);

  return signed;
}
