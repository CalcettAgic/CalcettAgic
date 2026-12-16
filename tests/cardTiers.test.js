// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { ALL_ATTRIBUTES, overallTier, tierLabel } from '../src/lib/ratings.js';
import { playerCard } from '../src/components/playerCard.js';

const attrsOf = (value) => ({ ...Object.fromEntries(ALL_ATTRIBUTES.map(([key]) => [key, value])), skill_moves: 3, weak_foot: 3 });

describe('card tiers', () => {
  it('picks the tier from the Overall, with the lower bound included', () => {
    const expected = { 59: 'bronze', 60: 'silver', 69: 'silver', 70: 'gold', 79: 'gold', 80: 'rare', 87: 'rare', 88: 'elite', 92: 'elite', 93: 'icon', 99: 'icon' };
    for (const [value, tier] of Object.entries(expected)) expect(overallTier(Number(value))).toBe(tier);
    expect(overallTier(null)).toBe('none');
    expect(tierLabel(84)).toBe('Oro raro');
  });

  it('styles the technical card with the tier and names it on the card', () => {
    const card = playerCard({ full_name: 'Mario Rossi', preferred_role: 'MID' }, attrsOf(90));
    expect(card.classList.contains('fut--elite')).toBe(true);
    expect(card.querySelector('.fut__tier').textContent).toBe('Speciale');

    const unrated = playerCard({ full_name: 'Mario Rossi', preferred_role: 'MID' }, null);
    expect(unrated.classList.contains('fut--none')).toBe(true);
    expect(unrated.querySelector('.fut__tier')).toBeNull();
  });
});
