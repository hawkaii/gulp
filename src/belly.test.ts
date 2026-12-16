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

  it('crossfades the medium belly in first', () => {
    const [mid, huge] = stageOpacities(0.42);
    expect(mid).toBeGreaterThan(0);
    expect(huge).toBe(0);
  });

  it('shows only the huge belly when full', () => {
    const [mid, huge] = stageOpacities(1);
    expect(mid).toBe(0);
    expect(huge).toBe(1);
  });

  it('keeps the weights inside 0..1', () => {
    for (const f of [0, 0.3, 0.5, 0.7, 0.9, 1]) {
      const [mid, huge] = stageOpacities(f);
      expect(mid).toBeGreaterThanOrEqual(0);
      expect(mid).toBeLessThanOrEqual(1);
      expect(huge).toBeGreaterThanOrEqual(0);
      expect(huge).toBeLessThanOrEqual(1);
    }
  });
});
