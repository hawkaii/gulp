import { describe, expect, it } from 'vitest';
import { pipePath, smoothPath } from './pipe';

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

describe('pipe tail', () => {
  it('ends in a vertical drop over the nozzle', () => {
    const d = pipePath(
      [
        { x: 0, y: 0 },
        { x: 50, y: 20 },
        { x: 100, y: 60 },
      ],
      { x: 140, y: 100 },
    );
    expect(d.endsWith('C 114.0 66.4 140.0 66.4 140.0 100.0')).toBe(true);
  });

  it('keeps the nozzle x fixed in the final control point', () => {
    const d = pipePath(
      [
        { x: 500, y: 100 },
        { x: 300, y: 130 },
        { x: 180, y: 200 },
      ],
      { x: 160, y: 260 },
    );
    const tail = d.slice(d.lastIndexOf('C '));
    expect(tail).toMatch(/C [\d.-]+ [\d.-]+ 160\.0 [\d.-]+ 160\.0 260\.0$/);
  });
});
