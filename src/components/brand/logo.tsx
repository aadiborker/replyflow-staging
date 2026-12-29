import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * ReplyFlow brand marks.
 *
 * The mark is the shipped brand asset (public/logo-mark.svg): a signal
 * green rounded square holding the white chat-to-arrow glyph. It is
 * the same artwork the favicon uses (src/app/icon.svg), so the browser
 * tab and the in-app chrome always agree.
 *
 * The wordmark is set in the app's own sans face — navy "Reply" and
 * brand-green "Flow" — which keeps it crisp at every size and lets it
 * inherit the surrounding type scale. Logos are exempt from the body
 * text contrast rule, so the brand green is used as-is.
 */

export function LogoMark({
  size = 32,
  className,
  decorative = true,
}: {
  size?: number;
  className?: string;
  /** Decorative marks next to a wordmark are hidden from AT. */
  decorative?: boolean;
}) {
  return (
    // Static SVG from /public — next/image would only pass it through.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo-mark.svg"
      alt={decorative ? "" : "ReplyFlow"}
      aria-hidden={decorative ? true : undefined}
      width={size}
      height={size}
      className={cn("shrink-0 select-none", className)}
    />
  );
}

export function LogoWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-semibold tracking-tight", className)}>
      <span className="text-foreground">Reply</span>
      <span className="text-primary-text">Flow</span>
    </span>
  );
}

/** Mark + wordmark lockup, optionally a link. */
export function Logo({
  href,
  size = 32,
  wordmarkClassName = "text-lg",
  className,
  onClick,
  markClassName,
}: {
  href?: string;
  size?: number;
  wordmarkClassName?: string;
  className?: string;
  onClick?: () => void;
  markClassName?: string;
}) {
  const content = (
    <>
      <LogoMark size={size} className={markClassName} />
      <LogoWordmark className={wordmarkClassName} />
    </>
  );

  if (!href) {
    return (
      <span className={cn("inline-flex items-center gap-2.5", className)}>
        {content}
      </span>
    );
  }

  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-2.5 outline-none",
        className,
      )}
    >
      {content}
    </Link>
  );
}
