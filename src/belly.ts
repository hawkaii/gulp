/** Belly fullness is water swallowed since the last balloon blast. */
export const BELLY_FULL_ML = 20;

export function bellyFullness(ml: number): number {
  if (ml <= 0) return 0;
  return Math.min(1, Math.log10(1 + ml) / Math.log10(1 + BELLY_FULL_ML));
}

/**
 * Which belly art to show: [medium, huge]. One stage is fully opaque, never a
 * half-mixed blend, so the shirt never ghosts through a translucent belly.
 */
export function stageOpacities(fullness: number): [number, number] {
  if (fullness >= 0.82) return [0, 1];
  if (fullness >= 0.36) return [1, 0];
  return [0, 0];
}

export function setBelly(critters: HTMLElement, ml: number): number {
  const fullness = bellyFullness(ml);
  const [mid, huge] = stageOpacities(fullness);
  critters.style.setProperty('--belly', fullness.toFixed(4));
  critters.style.setProperty('--stage-1', mid.toFixed(3));
  critters.style.setProperty('--stage-2', huge.toFixed(3));
  critters.classList.toggle('belly-full', fullness >= 0.995);
  return fullness;
}
