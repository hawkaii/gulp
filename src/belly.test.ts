import { describe, expect, it } from 'vitest';
import { BELLY_FULL_ML, bellyFullness, stageOpacities } from './belly';

describe('belly fullness', () => {
  it('starts empty', () => {
    expect(bellyFullness(0)).toBe(0);
  });

  it('ignores negative water', () => {
    expect(bellyFullness(-4)).toBe(0);
  });

  it('grows with every sip', () => {
    const sip = bellyFullness(0.8);
    const cup = bellyFullness(10);
    const more = bellyFullness(20);
    expect(sip).toBeGreaterThan(0);
    expect(cup).toBeGreaterThan(sip);
    expect(more).toBeGreaterThan(cup);
    expect(more).toBeLessThan(1);
  });

  it('is full at the launch point', () => {
    expect(bellyFullness(BELLY_FULL_ML)).toBeCloseTo(1, 6);
  });

  it('caps at full', () => {
    expect(bellyFullness(250)).toBe(1);
    expect(bellyFullness(10_000)).toBe(1);
  });
});

describe('belly art stages', () => {
  it('shows no stage art when empty', () => {
    expect(stageOpacities(0)).toEqual([0, 0]);
  });

  it('shows the medium belly first, fully opaque', () => {
    expect(stageOpacities(0.42)).toEqual([1, 0]);
  });

  it('switches to the huge belly later', () => {
    expect(stageOpacities(0.7)).toEqual([1, 0]);
    expect(stageOpacities(0.9)).toEqual([0, 1]);
  });

  it('shows only the huge belly when full', () => {
    const [mid, huge] = stageOpacities(1);
    expect(mid).toBe(0);
    expect(huge).toBe(1);
  });

  it('never mixes two belly stages', () => {
    for (const f of [0, 0.3, 0.36, 0.5, 0.7, 0.82, 0.9, 1]) {
      const [mid, huge] = stageOpacities(f);
      expect(mid * huge).toBe(0);
      expect(mid === 0 || mid === 1).toBe(true);
      expect(huge === 0 || huge === 1).toBe(true);
    }
  });
});
