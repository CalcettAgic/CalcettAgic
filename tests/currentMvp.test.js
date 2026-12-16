// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentMvpProfile, isCurrentMvp, pickCurrentMvp, setCurrentMvp } from '../src/lib/currentMvp.js';
import { avatar } from '../src/components/avatar.js';
import { championCard } from '../src/components/championCard.js';
import { playerCard } from '../src/components/playerCard.js';
import { pitch } from '../src/components/pitch.js';

const mvp = { id: 'u2', full_name: 'Mario Rossi', nickname: null, avatar_url: null, champion_path: null };
const closed = [{ id: 'm1', starts_at: '2026-12-10T17:00:00Z', mvp_id: 'u2', mvp }];
const now = new Date('2026-12-16T10:00:00Z');

afterEach(() => setCurrentMvp(null));

describe('current MVP', () => {
  it('lasts until the next match starts, and disappears without a winner or a tie', () => {
    expect(pickCurrentMvp(closed, [], now)).toMatchObject({ id: 'u2', profile: mvp, matchId: 'm1' });
    const later = [{ id: 'm2', starts_at: '2026-12-17T17:00:00Z', status: 'scheduled' }];
    expect(pickCurrentMvp(closed, later, now)).toMatchObject({ id: 'u2' });
    expect(pickCurrentMvp(closed, later, new Date('2026-12-17T17:00:00Z'))).toBeNull();
    expect(pickCurrentMvp(closed, [{ id: 'm2', starts_at: '2026-12-12T17:00:00Z', status: 'cancelled' }], now)).toMatchObject({ id: 'u2' });
    expect(pickCurrentMvp([{ ...closed[0], mvp_id: null, mvp: null }], [], now)).toBeNull();
    expect(pickCurrentMvp([], [], now)).toBeNull();
  });

  it('puts a crown on the avatar, the cards and the pitch token of the current MVP only', () => {
    expect(avatar(mvp, 40).className).toBe('avatar avatar--fallback');
    setCurrentMvp({ id: 'u2', profile: mvp });
    expect(isCurrentMvp('u2')).toBe(true);
    expect(isCurrentMvp('u3')).toBe(false);
    expect(currentMvpProfile()).toEqual(mvp);

    const crowned = avatar(mvp, 40);
    expect(crowned.className).toBe('avatar-mvp');
    expect(crowned.textContent).toContain('👑');
    expect(avatar({ ...mvp, id: 'u3' }, 40).className).not.toContain('avatar-mvp');

    const attrs = Object.fromEntries(['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'stamina', 'vision', 'gk_reflexes', 'gk_positioning', 'gk_handling', 'gk_diving', 'gk_kicking'].map((k) => [k, 70]));
    const card = playerCard({ ...mvp, preferred_role: 'MID' }, attrs);
    expect(card.classList.contains('fut--mvp')).toBe(true);
    expect(card.querySelector('.mvp-ribbon').textContent).toBe('👑 MVP');
    expect(playerCard({ ...mvp, id: 'u3', preferred_role: 'MID' }, attrs).querySelector('.mvp-ribbon')).toBeNull();

    const player = (id) => ({ id, name: 'Mario Rossi', shortName: 'Mario', overall: 70, gk: 50, rated: true, sector: 'MID' });
    const field = pitch({ a: [player('u2')], b: [player('u3')], formationA: '1', formationB: '1' });
    const tokens = [...field.querySelectorAll('.token')];
    expect(tokens.filter((t) => t.classList.contains('token--mvp'))).toHaveLength(1);
    expect(tokens.find((t) => t.classList.contains('token--mvp')).textContent).toContain('👑');
  });

  it('shows the ribbon and the gold frame on the champion card of the current MVP', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://abc.supabase.co');
    const player = { ...mvp, preferred_role: 'MID', champion_path: '11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png' };
    expect(championCard(player, null).classList.contains('champion--mvp')).toBe(false);
    setCurrentMvp({ id: 'u2', profile: mvp });
    const card = championCard(player, null);
    expect(card.classList.contains('champion--mvp')).toBe(true);
    expect(card.querySelector('.mvp-ribbon').textContent).toBe('👑 MVP');
    vi.unstubAllEnvs();
  });
});
