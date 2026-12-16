/** Belly fullness is water swallowed since the last balloon blast. */
export const BELLY_FULL_ML = 30;

export function bellyFullness(ml: number): number {
  if (ml <= 0) return 0;
  return Math.min(1, Math.log10(1 + ml) / Math.log10(1 + BELLY_FULL_ML));
}

/** Crossfade weights for the medium (1) and huge (2) belly art. */
export function stageOpacities(fullness: number): [number, number] {
  const ramp = (a: number, b: number) =>
    Math.min(1, Math.max(0, (fullness - a) / (b - a)));
  const midIn = ramp(0.3, 0.42);
  const hugeIn = ramp(0.74, 0.9);
  return [midIn * (1 - hugeIn), hugeIn];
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
