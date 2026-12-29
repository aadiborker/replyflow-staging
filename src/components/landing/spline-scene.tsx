"use client";

/**
 * Optional Spline depth layer.
 *
 * The landing ships complete WITHOUT Spline — the canvas world
 * (reply-world.tsx) is the always-on engine. When
 * NEXT_PUBLIC_SPLINE_SCENE_URL is set, this component lazy-loads the
 * official viewer and composites the scene BEHIND the canvas world as
 * an ambient depth layer. The HTML (wordmark, headline, CTAs) always
 * renders first and never waits on 3D.
 *
 * See docs/landing-spline.md for scene design guidance.
 */

import { Suspense, lazy, useEffect, useRef, useState } from "react";

const Spline = lazy(() => import("@splinetool/react-spline"));

export function SplineScene({ className }: { className?: string }) {
  const sceneUrl = process.env.NEXT_PUBLIC_SPLINE_SCENE_URL;
  const [failed, setFailed] = useState(false);
  const [near, setNear] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Load only when close to the viewport (reserve no space — it is a
  // background layer; canvas keeps its dimensions regardless).
  useEffect(() => {
    const el = ref.current;
    if (!el || !sceneUrl) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "600px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [sceneUrl]);

  if (!sceneUrl || failed || !near) return null;

  return (
    <div
      ref={ref}
      className={className}
      aria-hidden="true"
      style={{ opacity: 0, transition: "opacity 1.6s var(--landing-ease)" }}
      data-spline-layer=""
    >
      <Suspense fallback={null}>
        <Spline
          scene={sceneUrl}
          onError={() => setFailed(true)}
          onLoad={() => {
            const el = ref.current;
            if (el) el.style.opacity = "1";
          }}
          style={{ width: "100%", height: "100%" }}
        />
      </Suspense>
    </div>
  );
}
