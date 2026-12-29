"use client";

import { useEffect, useRef, useState } from "react";
import { Menu } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { LANDING } from "./landing-copy";

/**
 * Landing chrome — floating glass pill nav (desktop) with a
 * screen-filling staggered overlay menu (all sizes), plus a "noise"
 * CTA that appears only after the visitor scrolls past the hero.
 *
 * Sits inside the one continuous world: no full-width bar, no section
 * background — just a floating island above the canvas.
 */
export function LandingNav() {
  const [open, setOpen] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setPastHero(window.scrollY > window.innerHeight * 0.55);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Scroll lock + Escape + focus management for the overlay.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const links = LANDING.nav.links;

  return (
    <>
      <header className="pointer-events-none fixed inset-x-0 top-5 z-40 flex justify-center px-4 sm:top-6">
        <nav
          aria-label="Landing"
          aria-hidden={!pastHero}
          className={`pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-white/85 py-1.5 pr-1.5 pl-3 shadow-[0_16px_40px_-20px_rgb(20_44_65/0.3)] backdrop-blur-xl transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] ${
            pastHero
              ? "translate-y-0 opacity-100"
              : "pointer-events-none -translate-y-2 opacity-0"
          }`}
        >
          <a
            href="#top"
            tabIndex={pastHero ? 0 : -1}
            className="mr-1 flex items-center gap-2 rounded-full px-1 py-1 transition-opacity duration-500 hover:opacity-75"
          >
            <LogoMark size={26} className="rounded-[7px]" />
            <span className="text-[0.82rem] font-semibold tracking-tight text-foreground/90">
              ReplyFlow
            </span>
          </a>
          {/* The whole pill appears only after the hero — the top of
              the page stays quiet so the headline owns screen one. */}
          <span
            aria-hidden="true"
            className={`mx-1 hidden h-4 w-px bg-border transition-opacity duration-700 md:block ${
              pastHero ? "opacity-100" : "opacity-0"
            }`}
          />
          <div
            className={`hidden items-center transition-opacity duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] md:flex ${
              pastHero ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                tabIndex={pastHero ? 0 : -1}
                className="rounded-full px-3.5 py-1.5 text-[0.8rem] text-foreground/80 transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-secondary hover:text-foreground"
              >
                {link.label}
              </a>
            ))}
          </div>
          <a
            href={LANDING.hero.ctaPrimary.href}
            tabIndex={pastHero ? 0 : -1}
            aria-hidden={!pastHero}
            className={`ml-1 hidden rounded-full bg-primary px-4 py-1.5 text-[0.8rem] font-medium text-primary-foreground transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-primary-hover active:scale-[0.97] sm:block ${
              pastHero ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-1 opacity-0"
            }`}
          >
            Get started
          </a>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={open}
            aria-label={LANDING.nav.menuLabel}
            className="ml-1 flex h-9 w-9 items-center justify-center rounded-full text-foreground/80 transition-colors duration-500 hover:bg-secondary hover:text-foreground sm:hidden"
          >
            <Menu className="h-4.5 w-4.5" strokeWidth={1.25} />
          </button>
        </nav>
      </header>

      {/* Screen-filling overlay menu with hamburger-morph close.
          Open/close state is driven by inline styles so no cascade or
          compositing quirk can ever leave the overlay stuck. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        aria-hidden={!open}
        className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur-2xl"
        style={{
          opacity: open ? 1 : 0,
          pointerEvents: open ? "auto" : "none",
          visibility: open ? "visible" : "hidden",
          transition:
            "opacity 0.5s cubic-bezier(0.32,0.72,0,1), visibility 0s linear " +
            (open ? "0s" : "0.5s"),
        }}
      >
        <div className="flex justify-end px-6 pt-6">
          <button
            ref={closeRef}
            type="button"
            onClick={() => setOpen(false)}
            aria-label={LANDING.nav.closeLabel}
            className="relative flex h-11 w-11 items-center justify-center rounded-full border border-border text-foreground"
          >
            <span
              aria-hidden="true"
              className={`absolute h-px w-4.5 bg-current transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                open ? "rotate-45" : "rotate-0"
              }`}
            />
            <span
              aria-hidden="true"
              className={`absolute h-px w-4.5 bg-current transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                open ? "-rotate-45" : "rotate-90"
              }`}
            />
          </button>
        </div>
        <nav
          aria-label="Menu links"
          className={`flex flex-1 flex-col items-start justify-center gap-2 px-8 pb-24 transition-opacity duration-500 ${
            open ? "opacity-100" : "opacity-0"
          }`}
        >
          {links.map((link, i) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className={`text-4xl font-medium tracking-tight text-foreground/90 transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] hover:text-primary-text sm:text-5xl ${
                open ? "translate-y-0 opacity-100" : "translate-y-12 opacity-0"
              }`}
              style={{ transitionDelay: open ? `${120 + i * 70}ms` : "0ms" }}
            >
              {link.label}
            </a>
          ))}
          <div
            className={`mt-10 flex flex-wrap gap-4 transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              open ? "translate-y-0 opacity-100" : "translate-y-12 opacity-0"
            }`}
            style={{ transitionDelay: open ? "420ms" : "0ms" }}
          >
            <a
              href={LANDING.hero.ctaPrimary.href}
              onClick={() => setOpen(false)}
              className="rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-primary-hover active:scale-[0.97]"
            >
              Get started
            </a>
            <a
              href={LANDING.nav.signIn.href}
              onClick={() => setOpen(false)}
              className="rounded-full border border-border bg-white px-6 py-2.5 text-sm font-medium text-foreground/90 transition-colors duration-500 hover:border-foreground/25 hover:bg-secondary hover:text-foreground"
            >
              Sign in
            </a>
          </div>
        </nav>
      </div>
    </>
  );
}
