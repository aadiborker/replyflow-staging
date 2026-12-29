"use client";

import {
  useEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";

/**
 * Landing motion primitives — GSAP-free React wrappers used by the
 * landing experience. (GSAP itself is reserved for the orchestrator's
 * world scrub; per-element choreography uses rAF + CSS variables so
 * the whole page animates with zero scroll listeners on elements.)
 */

/** Decorative landing world. Announced via aria-label on the section. */
export const WORLD_LABEL =
  "A bright field where scattered message signals gradually organize into clear lanes as you scroll";

type FadeUpProps = {
  children: ReactNode;
  className?: string;
  /** Pixels to travel. Default 28. */
  y?: number;
  /** Extra transition delay in ms. */
  delay?: number;
};

/**
 * Scroll-into-view reveal driven by IntersectionObserver. Uses the
 * `fx` CSS gate from globals.css: before it is observed the element
 * sits translated/blurred; after, CSS variables flip to resolved.
 */
export function Reveal({
  children,
  className = "",
  y = 28,
  delay = 0,
}: FadeUpProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      el.classList.add("fx-done");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target as HTMLElement;
          target.style.setProperty("--fx-d", "0");
          target.classList.add("fx-done");
          io.unobserve(target);
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`fx ${className}`}
      style={{
        "--fx-y": `${y}px`,
        transitionDelay: `${delay}ms`,
      } as CSSProperties}
    >
      {children}
    </div>
  );
}

/**
 * Magnetic CTA — pointer-reactive pill with nested trailing icon
 * (button-in-button). Pointer events only; touch falls back to the
 * plain button. Follows the skill's island-button architecture.
 */
export function MagneticCta({
  href,
  children,
  icon = "arrow",
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  icon?: "arrow" | "none";
  variant?: "primary" | "ghost";
  className?: string;
}) {
  const ref = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const strength = 0.35;
    let raf = 0;
    let tx = 0;
    let ty = 0;
    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      tx = (e.clientX - (rect.left + rect.width / 2)) * strength;
      ty = (e.clientY - (rect.top + rect.height / 2)) * strength;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.transform = `translate(${tx}px, ${ty}px)`;
      });
    };
    const onLeave = () => {
      cancelAnimationFrame(raf);
      el.style.transform = "";
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
    };
  }, []);

  const isPrimary = variant === "primary";
  return (
    <a
      ref={ref}
      href={href}
      data-cta={variant}
      className={`magnetic group relative inline-flex select-none items-center justify-center gap-3 overflow-hidden rounded-full transition-[transform,box-shadow] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] ${className}`}
    >
      <span
        className={
          isPrimary
            ? "text-[0.95rem] font-semibold tracking-tight text-primary-foreground"
            : "text-[0.95rem] font-medium tracking-tight text-foreground/90"
        }
      >
        {children}
      </span>
      {icon === "arrow" && (
        <span
          aria-hidden="true"
          className={
            isPrimary
              ? "flex h-8 w-8 items-center justify-center rounded-full bg-primary-foreground/12 transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5 group-hover:-translate-y-px group-hover:scale-105"
              : "flex h-8 w-8 items-center justify-center rounded-full border border-border transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5 group-hover:-translate-y-px group-hover:scale-105"
          }
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 14 14"
            fill="none"
            className="transition-transform duration-500 group-hover:translate-x-px"
          >
            <path
              d="M2.5 11.5L11.5 2.5M11.5 2.5H4.5M11.5 2.5V9.5"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={isPrimary ? "text-primary-foreground" : "text-foreground/70"}
            />
          </svg>
        </span>
      )}
    </a>
  );
}
