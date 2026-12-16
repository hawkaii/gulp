import { describe, expect, it } from 'vitest';
import { smoothPath } from './pipe';

describe('pipe path', () => {
  it('starts at the first point', () => {
    const d = smoothPath([
      { x: 10, y: 20 },
      { x: 40, y: 30 },
    ]);
    expect(d.startsWith('M 10.0 20.0')).toBe(true);
  });

  it('draws one cubic curve per segment', () => {
    const d = smoothPath([
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 40 },
      { x: 30, y: 90 },
    ]);
    expect((d.match(/ C /g) ?? []).length).toBe(3);
    expect(d.endsWith('30.0 90.0')).toBe(true);
  });

  it('returns an empty path for too few points', () => {
    expect(smoothPath([])).toBe('');
    expect(smoothPath([{ x: 1, y: 1 }])).toBe('');
  });
});
