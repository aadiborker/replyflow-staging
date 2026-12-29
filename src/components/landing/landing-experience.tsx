"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowDown } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { WhatsAppIcon } from "./whatsapp-icon";
import { LANDING } from "./landing-copy";
import { createWorld } from "./reply-world";
import { SplineScene } from "./spline-scene";
import { Reveal, MagneticCta } from "./motion";
import { LandingNav } from "./landing-nav";
import { ChapterPreview } from "./previews";

/**
 * The landing experience — ONE continuous world.
 *
 * A fixed canvas (reply-world) sits behind the whole page; scroll
 * progress morphs it through the five states of "From noise to
 * reply". Sections never re-skin: the same white field, the same
 * brand-green light, continuous fog and grain across every beat.
 */
export function LandingExperience() {
  const rootRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const problemRef = useRef<HTMLDivElement>(null);
  const chaptersRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const hero = heroRef.current;
    if (!root || !hero) return;

    const canvas = root.querySelector<HTMLCanvasElement>("#reply-world-canvas");
    if (!canvas) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;

    const world = createWorld(canvas);
    const pointer = { x: 0, y: 0 };
    let pointerActive = false;

    const onPointerMove = (e: PointerEvent) => {
      pointerActive = true;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    };
    const onPointerLeave = () => {
      pointerActive = false;
    };
    if (!coarse && !reduced) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onPointerLeave);
    }

    // ---- scroll progress → world -------------------------------------
    // Polled in the world's own rAF loop instead of a scroll listener:
    // scroll events are coalesced/unreliable in embedded webviews, and
    // the world already runs a frame loop. Reads scrollY per frame (a
    // cheap, layout-safe read) and writes styles only on change.
    const max = () =>
      Math.max(1, document.documentElement.scrollHeight - window.innerHeight);

    const update = () => {
      // World progress covers hero → close (footer trails the close).
      const p = Math.min(1, Math.max(0, window.scrollY / max()));
      world.set({
        progress: p,
        pointer: pointerActive ? pointer : null,
      });
      // Fog tint + vignette drift with progress (same world, new light).
      root.style.setProperty("--lp", p.toFixed(4));
    };
    update();
    world.onFrame(update);

    // ---- scrubbed beats: hero exit, problem reveal --------------------
    // The hero submerges into the world as the story starts, and the
    // problem fragments resolve out of the world's noise. Pure
    // transform/opacity math driven from the same per-frame poll —
    // consistent with the world engine, no extra animation library.
    const problem = problemRef.current;
    let lastHeroP = -1;
    let lastProblemP = -1;
    const onScrub = () => {
      const vh = window.innerHeight;
      if (!reduced) {
        const heroP = Math.min(1, Math.max(0, window.scrollY / (vh * 0.82)));
        if (heroP !== lastHeroP) {
          lastHeroP = heroP;
          hero.style.opacity = String(1 - heroP);
          hero.style.transform = `translate3d(0, ${(-18 * heroP).toFixed(2)}%, 0) scale(${(1 - 0.04 * heroP).toFixed(4)})`;
          hero.style.filter = heroP > 0.02 ? `blur(${(14 * heroP).toFixed(1)}px)` : "";
        }
      }
      if (problem) {
        const rect = problem.getBoundingClientRect();
        const raw = (vh * 0.9 - rect.top) / (vh * 0.6);
        const problemP = reduced
          ? 1
          : Math.min(1, Math.max(0, raw));
        if (problemP !== lastProblemP) {
          lastProblemP = problemP;
          problem.style.opacity = String(0.15 + 0.85 * problemP);
          problem.style.transform = `scale(${(0.94 + 0.06 * problemP).toFixed(4)})`;
        }
      }
    };
    onScrub();
    world.onFrame(onScrub);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      world.destroy();
    };
  }, []);

  return (
    <div
      ref={rootRef}
      id="top"
      className="relative"
      style={{ "--lp": 0 } as React.CSSProperties}
    >
      {/* ============ THE WORLD (fixed, behind everything) ============ */}
      <div className="fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        {/* Spline depth layer — only when NEXT_PUBLIC_SPLINE_SCENE_URL set */}
        <SplineScene className="absolute inset-0" />
        {/* Continuous canvas world — the page's single environment */}
        <canvas
          id="reply-world-canvas"
          className="absolute inset-0 h-full w-full"
        />
        {/* Atmosphere: fog + vignette shifting with --lp (scroll light) */}
        <div
          className="absolute inset-0 transition-[opacity] duration-1000"
          style={{
            background:
              "radial-gradient(120% 90% at 50% 110%, rgb(9 186 97 / 0.12), transparent 60%)",
            opacity: "calc(0.35 + var(--lp) * 0.5)",
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(140% 100% at 50% 0%, transparent 55%, rgb(20 44 65 / 0.06) 100%)",
          }}
        />
        {/* Fixed film grain (skill rule: never on scrolling containers) */}
        <div className="grain absolute inset-0 opacity-[0.035] mix-blend-multiply" />
      </div>

      <LandingNav />

      <main>
        {/* ============================ HERO ============================ */}
        <section
          ref={heroRef}
          aria-label={LANDING.hero.ariaScene}
          className="relative flex min-h-[100dvh] flex-col items-center justify-center px-5 pb-24 pt-28 text-center sm:px-8"
        >
          <Reveal y={12} delay={60}>
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-white px-3.5 py-1.5 text-[0.65rem] font-medium tracking-[0.22em] text-foreground/80 uppercase">
              <WhatsAppIcon className="h-3.5 w-3.5 text-[#25D366]" />
              {LANDING.hero.eyebrow}
            </p>
          </Reveal>

          <h1 className="mt-7 font-display text-[13.5vw] leading-[0.95] font-medium tracking-[-0.03em] text-balance text-foreground sm:text-[11vw] lg:text-[7.2rem]">
            <span className="rise-line">
              <span style={{ animationDelay: "80ms" }}>{LANDING.hero.titleTop}</span>
            </span>
            <span className="rise-line">
              <span style={{ animationDelay: "220ms" }}>{LANDING.hero.titleBottom}</span>
            </span>
          </h1>

          <Reveal y={18} delay={320}>
            <p className="mx-auto mt-7 max-w-xl text-pretty text-[1.05rem] leading-relaxed text-foreground/75">
              {LANDING.hero.lede}
            </p>
          </Reveal>

          <Reveal y={18} delay={440}>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
              <MagneticCta
                href={LANDING.hero.ctaPrimary.href}
                className="bg-primary px-7 py-3 shadow-[0_0_0_1px_color-mix(in_oklab,var(--primary)_55%,transparent),0_18px_50px_-16px_color-mix(in_oklab,var(--primary)_65%,transparent)] transition-colors duration-500 hover:bg-primary-hover"
              >
                {LANDING.hero.ctaPrimary.label}
              </MagneticCta>
              <MagneticCta
                href={LANDING.hero.ctaSecondary.href}
                variant="ghost"
                className="border border-border px-7 py-3 transition-colors duration-500 hover:border-foreground/25 hover:bg-secondary"
              >
                {LANDING.hero.ctaSecondary.label}
              </MagneticCta>
            </div>
          </Reveal>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-9 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2.5 text-foreground/70"
          >
            <span className="text-[0.62rem] tracking-[0.26em] uppercase">
              {LANDING.hero.scrollHint}
            </span>
            <ArrowDown className="h-3.5 w-3.5 animate-bounce" strokeWidth={1.25} />
          </div>
        </section>

        {/* ========================== PROBLEM =========================== */}
        <section
          ref={problemRef}
          aria-labelledby="problem-title"
          className="relative flex min-h-[92dvh] flex-col items-center justify-center px-5 py-28 sm:px-8"
        >
          <Reveal>
            <p className="text-[0.65rem] font-medium tracking-[0.26em] text-primary-text/80 uppercase">
              {LANDING.problem.eyebrow}
            </p>
          </Reveal>
          <Reveal delay={90}>
            <h2
              id="problem-title"
              className="mt-4 max-w-2xl text-center font-display text-4xl leading-[1.05] font-medium tracking-[-0.02em] text-balance text-foreground/90 sm:text-5xl"
            >
              {LANDING.problem.title}
            </h2>
          </Reveal>
          <Reveal delay={160}>
            <p className="mt-5 max-w-md text-center text-[0.98rem] leading-relaxed text-foreground/80">
              {LANDING.problem.body}
            </p>
          </Reveal>

          {/* Drifting fragment chips — the visual noise. */}
          <div className="pointer-events-none mt-14 flex max-w-3xl flex-wrap justify-center gap-x-4 gap-y-3.5 sm:gap-x-6">
            {LANDING.problem.fragments.map((fragment, i) => (
              <Reveal key={fragment} delay={i * 70} y={14}>
                <span
                  className="drift inline-block cursor-default rounded-full border border-border bg-white px-4 py-2 text-[0.82rem] whitespace-nowrap text-foreground/80 shadow-[0_10px_30px_-18px_rgb(20_44_65/0.35)] transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-[1.04] hover:border-primary/50 hover:text-foreground"
                  style={
                    {
                      "--drift-dur": `${8 + (i % 4) * 1.7}s`,
                      "--drift-delay": `${-i * 0.9}s`,
                    } as React.CSSProperties
                  }
                >
                  {fragment}
                </span>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ===================== FEATURE CHAPTERS ======================= */}
        <div ref={chaptersRef}>
          {LANDING.chapters.map((chapter, index) => (
            <section
              key={chapter.id}
              id={chapter.id}
              aria-labelledby={`${chapter.id}-title`}
              className="relative flex min-h-[100dvh] flex-col justify-center px-5 py-28 sm:px-8"
            >
              <div
                className={`mx-auto grid w-full max-w-6xl items-center gap-12 lg:grid-cols-2 lg:gap-16 ${
                  index % 2 === 1 ? "lg:[&>*:first-child]:order-2" : ""
                }`}
              >
                {/* Copy — the story text of this beat. */}
                <div className="max-w-xl">
                  <Reveal>
                    <p className="text-[0.65rem] font-medium tracking-[0.26em] text-primary-text/80 uppercase">
                      {chapter.eyebrow}
                    </p>
                  </Reveal>
                  <Reveal delay={80}>
                    <h2
                      id={`${chapter.id}-title`}
                      className="mt-4 font-display text-4xl leading-[1.04] font-medium tracking-[-0.02em] text-balance text-foreground sm:text-[2.9rem]"
                    >
                      {chapter.title}
                    </h2>
                  </Reveal>
                  <Reveal delay={150}>
                    <p className="mt-5 text-[1rem] leading-relaxed text-foreground/80">
                      {chapter.body}
                    </p>
                  </Reveal>
                  <Reveal delay={220}>
                    <ul className="mt-8 space-y-1.5">
                      {chapter.points.map((point) => (
                        <li
                          key={point}
                          className="group/point -mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 text-[0.92rem] text-foreground/80 transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:translate-x-1 hover:bg-secondary hover:text-foreground"
                        >
                          <span className="h-1 w-1 shrink-0 rounded-full bg-primary shadow-[0_0_8px_1px_color-mix(in_oklab,var(--primary)_70%,transparent)] transition-transform duration-500 group-hover/point:scale-[2.2]" />
                          {point}
                        </li>
                      ))}
                    </ul>
                  </Reveal>
                </div>

                {/* Preview — same world, shared materials. */}
                <Reveal delay={140} y={36}>
                  <ChapterPreview id={chapter.id} />
                </Reveal>
              </div>
            </section>
          ))}
        </div>

        {/* =========================== CLOSE ============================ */}
        <section
          ref={closeRef}
          aria-labelledby="close-title"
          className="relative flex min-h-[92dvh] flex-col items-center justify-center px-5 py-32 text-center sm:px-8"
        >
          <Reveal>
            <p className="text-[0.65rem] font-medium tracking-[0.26em] text-primary-text/80 uppercase">
              {LANDING.close.eyebrow}
            </p>
          </Reveal>
          <Reveal delay={90}>
            <h2
              id="close-title"
              className="mt-5 max-w-3xl font-display text-5xl leading-[1.02] font-medium tracking-[-0.025em] text-balance text-foreground sm:text-6xl lg:text-7xl"
            >
              {LANDING.close.title}
            </h2>
          </Reveal>
          <Reveal delay={170}>
            <p className="mt-6 max-w-md text-[1rem] leading-relaxed text-foreground/80">
              {LANDING.close.body}
            </p>
          </Reveal>
          <Reveal delay={260}>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-3.5">
              <MagneticCta
                href={LANDING.close.ctaPrimary.href}
                className="bg-primary px-8 py-3.5 text-base shadow-[0_0_0_1px_color-mix(in_oklab,var(--primary)_55%,transparent),0_18px_50px_-16px_color-mix(in_oklab,var(--primary)_65%,transparent)] transition-colors duration-500 hover:bg-primary-hover"
              >
                {LANDING.close.ctaPrimary.label}
              </MagneticCta>
              <MagneticCta
                href={LANDING.close.ctaSecondary.href}
                variant="ghost"
                className="border border-border px-8 py-3.5 text-base transition-colors duration-500 hover:border-foreground/25 hover:bg-secondary"
              >
                {LANDING.close.ctaSecondary.label}
              </MagneticCta>
            </div>
          </Reveal>
        </section>
      </main>

      {/* =========================== FOOTER ============================ */}
      <footer className="relative border-t border-border px-5 py-14 sm:px-8">
        <div className="mx-auto grid max-w-6xl gap-10 sm:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <p className="flex items-center gap-2.5">
              <LogoMark size={32} className="rounded-lg" />
              <span className="text-[0.95rem] font-semibold tracking-tight">
                {LANDING.brand}
              </span>
            </p>
            <p className="mt-4 max-w-xs text-[0.82rem] leading-relaxed text-foreground/75">
              {LANDING.footer.blurb}
            </p>
          </div>
          {LANDING.footer.columns.map((column) => (
            <div key={column.heading}>
              <p className="text-[0.65rem] font-medium tracking-[0.22em] text-foreground/75 uppercase">
                {column.heading}
              </p>
              <ul className="mt-4 space-y-1">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="group/flink inline-flex items-center gap-1.5 rounded-md py-1 text-[0.88rem] text-foreground/75 transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:translate-x-0.5 hover:text-foreground"
                    >
                      <span className="h-px w-0 bg-primary transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/flink:w-3" />
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mx-auto mt-12 flex max-w-6xl flex-col gap-1.5 border-t border-border pt-6 text-[0.75rem] text-foreground/75 sm:flex-row sm:items-center sm:justify-between">
          <p>{LANDING.footer.operatorLine}</p>
          <p>{LANDING.footer.metaLine}</p>
        </div>
      </footer>
    </div>
  );
}
