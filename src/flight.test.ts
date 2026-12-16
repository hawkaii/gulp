import { describe, expect, it } from 'vitest';
import { RESTITUTION, bounceVelocity } from './flight';

describe('wall bounce', () => {
  it('reverses the direction', () => {
    expect(bounceVelocity(-200)).toBeGreaterThan(0);
    expect(bounceVelocity(200)).toBeLessThan(0);
  });

  it('loses energy on every hit', () => {
    expect(bounceVelocity(-200)).toBeCloseTo(200 * RESTITUTION, 6);
    expect(Math.abs(bounceVelocity(200))).toBeCloseTo(200 * RESTITUTION, 6);
  });

  it('keeps a dead stop dead', () => {
    expect(bounceVelocity(0)).toBeCloseTo(0, 6);
  });
});
