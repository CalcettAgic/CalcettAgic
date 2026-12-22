import { describe, expect, it } from 'vitest';
import { radarPoints, roleFit } from '../src/components/pesPanel.js';

const attrs = (o = {}) => ({ pace: 50, shooting: 50, passing: 50, dribbling: 50, defending: 50, physical: 50, stamina: 50, vision: 50, gk_reflexes: 40, gk_positioning: 40, gk_handling: 40, gk_diving: 40, gk_kicking: 40, ...o });

describe('roleFit', () => {
  it('marks the preferred role, the secondary roles and the roles close to his best', () => {
    const fit = roleFit({ preferred_role: 'FWD', secondary_roles: ['DEF'] }, attrs({ shooting: 90, dribbling: 85, pace: 80, passing: 78, vision: 66 }));
    expect(fit.FWD.level).toBe('main');
    expect(fit.DEF.level).toBe('alt');
    expect(fit.MID.level).toBe('ok');
    expect(fit.GK.level).toBe('low');
  });

  it('never calls the goalkeeper spot good just because the outfield ratings are close, unless it is his role', () => {
    expect(roleFit({ preferred_role: 'MID', secondary_roles: [] }, attrs({ gk_reflexes: 99, gk_positioning: 99, gk_handling: 99, gk_diving: 99, gk_kicking: 99 })).GK.level).toBe('low');
    expect(roleFit({ preferred_role: 'MID', secondary_roles: ['GK'] }, attrs()).GK.level).toBe('alt');
    expect(roleFit({ preferred_role: 'GK', secondary_roles: [] }, attrs()).GK.level).toBe('main');
  });

  it('treats a player without a preferred role as a midfielder, and rounds the ratings', () => {
    const fit = roleFit({ preferred_role: null, secondary_roles: null }, attrs({ passing: 61, vision: 60 }));
    expect(fit.MID.level).toBe('main');
    expect(Number.isInteger(fit.MID.value)).toBe(true);
  });
});

describe('radarPoints', () => {
  it('puts the first axis straight up and clamps values to 0-99', () => {
    const [top, right] = radarPoints([99, 99, 99, 99, 99, 99], 75, 75, 50);
    expect(top[0]).toBeCloseTo(75);
    expect(top[1]).toBeCloseTo(25);
    expect(right[0]).toBeGreaterThan(75);
    const clamped = radarPoints([500, -20, 'x', 0, 0, 0], 75, 75, 50);
    expect(clamped[0][1]).toBeCloseTo(25);
    expect(clamped[1]).toEqual([75, 75]);
    expect(clamped[2]).toEqual([75, 75]);
  });
});
