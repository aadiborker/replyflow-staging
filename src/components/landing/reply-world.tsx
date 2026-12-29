"use client";

/**
 * The world — one continuous particle field behind the whole landing.
 *
 * A fixed <canvas> sits behind the entire page and never re-skins. A
 * scroll progress value `p ∈ [0, 1]` (hero → close) reconfigures the
 * same "message signals" through the states of the story:
 *
 *   0.00–0.18  CHAOS   — signals drift on broken, jittery paths
 *   0.18–0.42  LANES   — signals organize into inbox lanes
 *   0.42–0.60  BOARD   — lanes deepen into a pipeline board grid
 *   0.60–0.78  PULSE   — the board emits expanding broadcast rings
 *   0.78–0.94  NODES   — signals converge into an automation node graph
 *   0.94–1.00  CALM    — everything resolves into one clear reply stream
 *
 * Every signal stores its position in every state and interpolates
 * through them as you scroll — the world never "cuts". The rAF loop
 * reads no layout; progress and pointer are pushed in by the
 * orchestrator via set().
 */

import type { WorldParams, WorldInstance } from "./reply-world-types";

const TAU = Math.PI * 2;

function mix(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/** Maps global story progress to a local 0..1 position inside a beat. */
function beatMix(p: number, start: number, end: number) {
  return Math.min(1, Math.max(0, (p - start) / (end - start)));
}

export function createWorld(canvas: HTMLCanvasElement): WorldInstance {
  const maybeCtx = canvas.getContext("2d", { alpha: true });
  if (!maybeCtx) {
    return {
      el: canvas,
      set: () => {},
      onFrame: () => {},
      destroy: () => {},
    };
  }
  const ctx: CanvasRenderingContext2D = maybeCtx;

  let w = 1;
  let h = 1;
  let dpr = 1;
  let reduced = false;
  let running = false;

  // Scroll-driven world state.
  let progress = 0;
  let smooth = 0; // the world lags the scrollbar slightly
  let pointer: { x: number; y: number } | null = null;
  let raf = 0;
  let last = 0;

  // ---- palette (brand green + navy on white — matches app tokens) ---
  const SIGNAL = [9, 186, 97]; // brand green ink
  const SIGNAL_HOT = [6, 122, 67]; // deeper green core
  const ACCENT = [20, 44, 65]; // navy structural ink

  type Signal = {
    // chaos position (normalized) + velocity
    cx: number;
    cy: number;
    cvx: number;
    cvy: number;
    seed: number;
    depth: number; // 0.35..1 — parallax depth + size
    kind: 0 | 1; // 0 = inbound fragment, 1 = outgoing bubble
    text: string;
    // organized targets (normalized)
    laneX: number;
    laneY: number;
    boardX: number;
    boardY: number;
    nodeX: number;
    nodeY: number;
    // current
    x: number;
    y: number;
    flash: number; // 0..1 brief brightening on "reach" events
  };

  let signals: Signal[] = [];
  // Per-frame hooks (orchestrator scrubs) — run inside the world loop
  // so everything shares one rAF and one visibility gate.
  const frameHooks: Array<() => void> = [];

  const FRAGMENTS = [
    "where is my order?",
    "invoice please",
    "do you ship to…",
    "hello??",
    "size M?",
    "refund?",
    "price for 50?",
    "delivery date?",
    "open today?",
    "can I change…",
  ];

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    w = Math.max(1, Math.round(rect.width));
    h = Math.max(1, Math.round(rect.height));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    seedSignals();
  }

  function seedSignals() {
    const mobile = Math.min(w, h) < 700;
    const n = mobile ? 24 : 54;
    signals = [];
    for (let i = 0; i < n; i++) {
      const depth = mix(0.35, 1, Math.random());
      // LANES — 8 pseudo inbox rows, staggered x.
      const lane = (i * 7.3) % 8;
      // BOARD — 4 columns × 5 rows grid.
      const col = i % 4;
      const row = Math.floor(i / 4) % 5;
      // NODES — radial fan around center.
      const angle = (i / n) * TAU;
      const radius = 0.14 + ((i * 13) % 5) * 0.055;
      signals.push({
        cx: Math.random(),
        cy: Math.random(),
        cvx: (Math.random() - 0.5) * 0.0016,
        cvy: (Math.random() - 0.5) * 0.0016,
        seed: Math.random() * 1000,
        depth,
        kind: i % 7 === 0 ? 1 : 0,
        text: FRAGMENTS[i % FRAGMENTS.length],
        laneX: ((lane * 37) % 100) / 100,
        laneY: lane / 7,
        boardX: 0.18 + (col / 3) * 0.64,
        boardY: 0.22 + (row / 4) * 0.56,
        nodeX: 0.5 + Math.cos(angle) * radius,
        nodeY: 0.5 + Math.sin(angle) * radius,
        x: 0,
        y: 0,
        flash: 0,
      });
    }
  }

  // ---- per-state geometry -------------------------------------------

  /** Chaos: position on drifting broken paths (pure oscillation — no
   * linear accumulation, so signals never wander off-world). */
  function chaosPos(s: Signal, t: number): [number, number] {
    const a = s.seed * 0.37;
    return [
      s.cx + Math.sin(a + t * 0.00011) * 0.055 + Math.sin(a * 2.3 + t * 0.000047) * 0.02,
      s.cy + Math.cos(a * 0.8 + t * 0.00009) * 0.06 + Math.cos(a * 1.9 + t * 0.000041) * 0.02,
    ];
  }

  /** Current global position by blending state targets. */
  function posAt(s: Signal, t: number): [number, number] {
    const [chx, chy] = chaosPos(s, t);
    let x = chx;
    let y = chy;

    // CHAOS → LANES
    let k = easeInOut(beatMix(smooth, 0.16, 0.4));
    if (k > 0) {
      x = mix(x, 0.12 + s.laneX * 0.62, k);
      y = mix(y, 0.08 + s.laneY * 0.84, k);
    }
    // LANES → BOARD
    k = easeInOut(beatMix(smooth, 0.42, 0.6));
    if (k > 0) {
      x = mix(x, s.boardX, k);
      y = mix(y, s.boardY, k);
    }
    // BOARD → NODES (pulse keeps board coords visible underneath)
    k = easeInOut(beatMix(smooth, 0.76, 0.92));
    if (k > 0) {
      x = mix(x, s.nodeX, k);
      y = mix(y, s.nodeY, k);
    }
    // NODES → CALM stream (one line, slight depth)
    k = easeInOut(beatMix(smooth, 0.94, 1));
    if (k > 0) {
      const lane = (s.seed * 7) % 3;
      x = mix(x, -0.1 + ((s.seed * 13) % 100) / 75, k);
      y = mix(y, 0.5 + (lane - 1) * 0.045, k);
    }
    return [x, y];
  }

  // ---- render loop ---------------------------------------------------

  let rings: Array<{ x: number; y: number; r: number; a: number }> = [];
  let nextRing = 0;

  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (!last) last = now;
    const dt = Math.min(50, now - last);
    last = now;
    const t = now;

    // Smooth the world toward scroll progress (lag = cinematic drift).
    const k = reduced ? 1 : Math.min(1, dt / 240);
    smooth += (progress - smooth) * k * 0.4;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Fog — one slow radial wash breathing with progress.
    const px = pointer ? pointer.x : w * 0.5;
    const py = pointer ? pointer.y : h * 0.42;
    const g = ctx.createRadialGradient(px, py, 0, px, py, Math.max(w, h) * 0.8);
    const beat = 0.08 + Math.sin(t * 0.0004) * 0.02;
    g.addColorStop(0, `rgba(9,186,97,${(beat * 0.28 + smooth * 0.04).toFixed(3)})`);
    g.addColorStop(0.45, `rgba(9,186,97,${(beat * 0.08).toFixed(3)})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Ambient depth particles (tiny dust, always present).
    const dust = reduced ? 24 : 70;
    ctx.fillStyle = "rgba(20,44,65,0.07)";
    for (let i = 0; i < dust; i++) {
      const a = i * 2.4 + t * 0.00002 * (1 + (i % 3));
      const r = ((i * 97) % 100) / 100;
      const dx = w * (0.5 + Math.cos(a) * r * 0.75);
      const dy = h * (0.5 + Math.sin(a * 0.9) * r * 0.75);
      ctx.fillRect(dx, dy, 1.5, 1.5);
    }

    // Broadcast rings (PULSE state).
    if (smooth > 0.58 && smooth < 0.82 && !reduced && now > nextRing) {
      nextRing = now + 900;
      rings.push({ x: w * 0.5, y: h * 0.5, r: 0, a: 0.22 });
    }
    rings = rings.filter((ring) => ring.a > 0.01);
    for (const ring of rings) {
      ring.r += dt * 0.45;
      ring.a *= Math.pow(0.9975, dt);
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, TAU);
      ctx.strokeStyle = `rgba(9,186,97,${ring.a.toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    // Inbox lanes (LANES state).
    const lanes = beatMix(smooth, 0.14, 0.42) * (1 - beatMix(smooth, 0.4, 0.58));
    if (lanes > 0.01) {
      ctx.strokeStyle = `rgba(20,44,65,${(lanes * 0.12).toFixed(3)})`;
      ctx.lineWidth = 1;
      for (let i = 0; i < 8; i++) {
        const y = h * (0.08 + (i / 7) * 0.84);
        ctx.beginPath();
        ctx.moveTo(w * 0.08, y);
        ctx.lineTo(w * 0.78, y);
        ctx.stroke();
      }
    }

    // Pipeline board columns (BOARD state).
    const board = beatMix(smooth, 0.42, 0.6) * (1 - beatMix(smooth, 0.74, 0.88));
    if (board > 0.01) {
      for (let c = 0; c < 4; c++) {
        const x = w * (0.18 + (c / 3) * 0.64);
        ctx.fillStyle = `rgba(9,186,97,${(board * 0.04).toFixed(3)})`;
        ctx.fillRect(x - w * 0.085, h * 0.16, w * 0.17, h * 0.68);
        ctx.strokeStyle = `rgba(20,44,65,${(board * 0.12).toFixed(3)})`;
        ctx.strokeRect(x - w * 0.085, h * 0.16, w * 0.17, h * 0.68);
      }
    }

    // Node graph links (NODES state) — connect neighbors.
    const nodes = beatMix(smooth, 0.76, 0.92) * (1 - beatMix(smooth, 0.93, 0.99));
    if (nodes > 0.01 && signals.length) {
      ctx.strokeStyle = `rgba(9,186,97,${(nodes * 0.35).toFixed(3)})`;
      for (let i = 0; i < signals.length; i++) {
        const a = signals[i];
        const b = signals[(i * 3 + 5) % signals.length];
        const [ax, ay] = posAt(a, t);
        const [bx, by] = posAt(b, t);
        ctx.beginPath();
        ctx.moveTo(ax * w, ay * h);
        ctx.lineTo(bx * w, by * h);
        ctx.stroke();
      }
    }

    // CALM reply stream — one bright path down the middle.
    const calm = beatMix(smooth, 0.94, 1);
    if (calm > 0.01) {
      const y = h * 0.5;
      const grad = ctx.createLinearGradient(w * 0.05, y, w * 0.95, y);
      grad.addColorStop(0, "rgba(9,186,97,0)");
      grad.addColorStop(0.5, `rgba(9,186,97,${(calm * 0.6).toFixed(3)})`);
      grad.addColorStop(1, "rgba(9,186,97,0)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.05, y);
      ctx.lineTo(w * 0.95, y);
      ctx.stroke();
    }

    // Signals.
    const calmK = beatMix(smooth, 0.94, 1);
    const density = (0.55 + Math.sin(smooth * Math.PI) * 0.35) * (1 - calmK * 0.45);
    for (const s of signals) {
      const [nx, ny] = posAt(s, t);
      // Pointer parallax — deeper signals move less.
      const pdx = pointer ? (px / w - 0.5) * 26 * s.depth : 0;
      const pdy = pointer ? (py / h - 0.5) * 26 * s.depth : 0;
      s.x = nx * w + pdx;
      s.y = ny * h + pdy;

      // Chaos jitter (fades as the world organizes).
      const chaos = 1 - beatMix(smooth, 0.16, 0.4);
      const jx = Math.sin(t * 0.003 + s.seed) * 5 * chaos * s.depth;
      const jy = Math.cos(t * 0.0025 + s.seed * 1.7) * 5 * chaos * s.depth;

      const x = s.x + jx;
      const y = s.y + jy;
      const size = (s.kind === 1 ? 10 : 8) * s.depth;
      const alpha = (0.16 + s.depth * 0.3) * density;

      // glow
      const rr = size * 2.6;
      const gg = ctx.createRadialGradient(x, y, 0, x, y, rr);
      gg.addColorStop(0, `rgba(${SIGNAL.join(",")},${(alpha * 0.35).toFixed(3)})`);
      gg.addColorStop(1, "rgba(9,186,97,0)");
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, TAU);
      ctx.fill();

      // bubble — white card on the light field, green ring
      const r = Math.round(size);
      ctx.beginPath();
      ctx.roundRect(x - r, y - r * 0.72, r * 2, r * 1.44, Math.min(r, 9));
      ctx.fillStyle =
        s.kind === 1
          ? `rgba(${SIGNAL.join(",")},${(alpha * 0.35).toFixed(3)})`
          : `rgba(255,255,255,${Math.min(1, 0.55 + alpha * 2).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${s.kind === 1 ? SIGNAL.join(",") : ACCENT.join(",")},${(alpha * 1.6).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // flash (broadcast reach / node link)
      if (s.flash > 0.01) {
        ctx.fillStyle = `rgba(${SIGNAL_HOT.join(",")},${(s.flash * 0.5).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.5, 0, TAU);
        ctx.fill();
        s.flash *= Math.pow(0.994, dt);
      }

      // fragment text on the biggest, nearest signals in chaos/lanes.
      if (s.kind === 0 && s.depth > 0.8 && smooth < 0.4 && w > 760) {
        ctx.fillStyle = `rgba(20,44,65,${(0.55 * density).toFixed(3)})`;
        ctx.font = `500 ${Math.round(11 * s.depth)}px ui-sans-serif, system-ui`;
        ctx.fillText(s.text, x + r + 6, y + 3);
      }
    }

    for (const hook of frameHooks) hook();
  }

  function set(params: WorldParams) {
    progress = params.progress;
    pointer = params.pointer;
  }

  function destroy() {
    running = false;
    cancelAnimationFrame(raf);
  }

  function start() {
    if (running) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  // Reduced motion: render one static, fully-organized frame.
  function renderStatic() {
    resize();
    smooth = 1;
    progress = 1;
    running = true;
    frame(0);
    running = false;
    cancelAnimationFrame(raf);
  }

  resize();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    reduced = true;
    renderStatic();
  } else {
    start();
  }

  const onResize = () => {
    resize();
    if (reduced) renderStatic();
  };
  window.addEventListener("resize", onResize);

  return {
    el: canvas,
    set,
    onFrame: (hook: () => void) => {
      frameHooks.push(hook);
    },
    destroy: () => {
      window.removeEventListener("resize", onResize);
      destroy();
    },
  };
}
