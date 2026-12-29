export type WorldParams = {
  /** Scroll progress 0..1 across the whole story. */
  progress: number;
  /** Pointer position in canvas px, or null when idle / touch. */
  pointer: { x: number; y: number } | null;
};

export type WorldInstance = {
  el: HTMLCanvasElement;
  set: (params: WorldParams) => void;
  /** Register a per-frame hook, run inside the world's rAF loop. */
  onFrame: (hook: () => void) => void;
  destroy: () => void;
};
