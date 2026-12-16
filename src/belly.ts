/** Belly fullness is water swallowed since the last balloon blast. */
export const BELLY_FULL_ML = 30;

export function bellyFullness(ml: number): number {
  if (ml <= 0) return 0;
  return Math.min(1, Math.log10(1 + ml) / Math.log10(1 + BELLY_FULL_ML));
}

export function setBelly(critters: HTMLElement, ml: number): number {
  const fullness = bellyFullness(ml);
  critters.style.setProperty('--belly', fullness.toFixed(4));
  critters.classList.toggle('belly-full', fullness >= 0.995);
  return fullness;
}
