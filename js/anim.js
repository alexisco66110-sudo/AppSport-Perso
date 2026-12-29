// Moteur d'animation : tweens, respect de « Réduire les animations ».
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = () => motionQuery.matches;

export const ease = {
  linear: (t) => t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  outQuart: (t) => 1 - (1 - t) ** 4,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t) => { const c = 1.35; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
};

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

// Tween piloté par requestAnimationFrame. Renvoie une fonction d'annulation.
export function tween({ duration = 600, delay = 0, easing = ease.outCubic, onUpdate, onDone }) {
  if (reduced() || duration <= 0) {
    onUpdate?.(1, 1);
    onDone?.();
    return () => {};
  }
  let raf;
  let start;
  let cancelled = false;
  const frame = (now) => {
    if (cancelled) return;
    start ??= now + delay;
    const t = clamp((now - start) / duration);
    if (now >= start) onUpdate?.(easing(t), t);
    if (t < 1) raf = requestAnimationFrame(frame);
    else onDone?.();
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelled = true; cancelAnimationFrame(raf); };
}

// Affiche un nombre. L'API est gardée pour les vues qui l'utilisent.
export class Odometer {
  constructor(el) { this.el = el; }

  set(text) { this.el.textContent = String(text); }
}
