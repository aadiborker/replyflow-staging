'use client';

import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';

type TrackLandingProps = {
  trackingNumber: string;
  destinationUrl: string;
  title?: string;
};

export function TrackLanding({
  trackingNumber,
  destinationUrl,
  title = 'Your shipment',
}: TrackLandingProps) {
  const [copied, setCopied] = useState(false);

  async function copyTracking() {
    try {
      await navigator.clipboard.writeText(trackingNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older in-app browsers
      const el = document.createElement('textarea');
      el.value = trackingNumber;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.left = '-9999px';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-6 py-10">
      <div className="space-y-2 text-center">
        <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
          ReplyFlow
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">
          Copy your tracking number, then open the carrier tracker.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Tracking number
        </p>
        <p className="break-all font-mono text-xl font-semibold tracking-wide text-foreground">
          {trackingNumber}
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => void copyTracking()}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:opacity-90"
        >
          {copied ? (
            <>
              <Check className="size-4" />
              Copied
            </>
          ) : (
            <>
              <Copy className="size-4" />
              Copy tracking number
            </>
          )}
        </button>

        <a
          href={destinationUrl}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
        >
          Open tracker
          <ExternalLink className="size-4" />
        </a>
      </div>
    </main>
  );
}
