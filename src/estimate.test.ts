import { describe, expect, it } from 'vitest';
import { compareWater, estimatePrompt, formatMl } from './estimate';

describe('estimatePrompt', () => {
  it('treats the chowmein recipe prompt as one median query', () => {
    const e = estimatePrompt('hey chatgpt can u tell me what is the recipe of chowmein would be');
    expect(e.factor).toBe(1);
    expect(e.waterMl).toBeCloseTo(0.912, 5);
    expect(e.wh).toBeCloseTo(0.33, 5);
    expect(e.co2G).toBeCloseTo(0.15, 5);
    expect(e.drops).toBe(18);
    expect(e.multLabel).toBe('1× median query');
  });

  it('scales a code request above the median but below the cap', () => {
    const e = estimatePrompt('write a python script that sorts my csv files');
    expect(e.factor).toBeGreaterThan(1);
    expect(e.factor).toBeLessThanOrEqual(10);
    expect(e.waterMl).toBeGreaterThan(0.912);
    expect(e.drops).toBeGreaterThan(18);
  });

  it('never drops below six or above 72 visual drops', () => {
    expect(estimatePrompt('hi').drops).toBeGreaterThanOrEqual(6);
    expect(estimatePrompt('write detailed code for a full web app with essays and long reports').drops).toBeLessThanOrEqual(72);
  });

  it('splits water across drops exactly', () => {
    const e = estimatePrompt('explain how a rainbow forms step by step');
    expect(e.dropMl * e.drops).toBeCloseTo(e.waterMl, 8);
  });

  it('formats small and normal numbers', () => {
    expect(formatMl(0.052)).toBe('0.052');
    expect(formatMl(0.912)).toBe('0.91');
    expect(compareWater(0.912)).toContain('fifth of a teaspoon');
  });
});
