import { describe, expect, it } from 'vitest';
import { BELLY_FULL_ML, bellyFullness } from './belly';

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
