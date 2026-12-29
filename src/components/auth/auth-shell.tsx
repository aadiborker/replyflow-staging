import type { ReactNode } from "react";

import { Logo } from "@/components/brand/logo";

/**
 * Shared chrome for login / signup / forgot-password.
 * Brand-first: the ReplyFlow lockup is the hero signal; the soft green
 * atmosphere is fixed so the first impression stays ReplyFlow rather
 * than a generic admin card.
 */
export function AuthShell({
  children,
  subtitle,
}: {
  children: ReactNode;
  subtitle?: string;
}) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-background"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-20%,rgb(9_186_97/0.16),transparent),radial-gradient(ellipse_60%_40%_at_100%_100%,rgb(20_44_65/0.06),transparent),radial-gradient(ellipse_50%_30%_at_0%_80%,rgb(9_186_97/0.07),transparent)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.6] [background-image:linear-gradient(to_right,rgb(20_44_65/0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgb(20_44_65/0.05)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]"
      />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo
            href="/login"
            size={52}
            wordmarkClassName="text-3xl"
            className="flex-col gap-3 transition-transform duration-300 hover:scale-[1.02]"
          />
          {subtitle ? (
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
              {subtitle}
            </p>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  );
}
