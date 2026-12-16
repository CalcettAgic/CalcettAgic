// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { loginPage } from '../src/pages/login.js';
import { boardCard, podium } from '../src/pages/leaderboards.js';

const row = (rank, id, name, value) => ({ rank, value, note: null, entry: { name, profile: { id, full_name: name } } });

describe('podium', () => {
  it('puts the first place in the middle of three, and nothing when there is no one', () => {
    const board = { rows: [row(1, 'a', 'Anna', '84'), row(2, 'b', 'Bruno', '80'), row(3, 'c', 'Carla', '75'), row(4, 'd', 'Dario', '70')] };
    const el = podium(board, { me: 'b' });
    const names = [...el.querySelectorAll('.podium__name')].map((n) => n.textContent);
    expect(names).toEqual(['Bruno', 'Anna', 'Carla']);
    expect(el.querySelector('.podium__place--1 .ovr').textContent).toBe('84');
    expect(el.querySelector('.podium__place--2').classList.contains('is-me')).toBe(true);
    expect(podium({ rows: [] })).toBeNull();
    expect(podium(undefined)).toBeNull();
  });

  it('shows two places in order, and both gold ones on a tie', () => {
    const two = podium({ rows: [row(1, 'a', 'Anna', '84'), row(2, 'b', 'Bruno', '80')] });
    expect([...two.querySelectorAll('.podium__name')].map((n) => n.textContent)).toEqual(['Anna', 'Bruno']);
    const tie = podium({ rows: [row(1, 'a', 'Anna', '84'), row(1, 'b', 'Bruno', '84')] });
    expect(tie.querySelectorAll('.podium__place--1')).toHaveLength(2);
  });

  it('keeps the board cards: icon, title and the player row marked as mine', () => {
    const card = boardCard({ icon: '⭐', title: 'Overall più alto', rows: [row(1, 'a', 'Anna', '84')] }, { me: 'a' });
    expect(card.querySelector('.board__icon').textContent).toBe('⭐');
    expect(card.querySelector('.board__row.is-me')).not.toBeNull();
  });
});

describe('loginPage', () => {
  it('shows the app promise, the features and the Google button, and reports a failed sign-in', async () => {
    const signInWithOAuth = vi.fn(async () => ({ error: { message: 'no' } }));
    const root = loginPage({ supabase: { auth: { signInWithOAuth } }, authError: null });
    expect(root.textContent).toContain('Il calcetto di Agic');
    expect(root.querySelectorAll('.login__features li')).toHaveLength(4);
    const alert = root.querySelector('.alert');
    expect(alert.hidden).toBe(true);
    root.querySelector('.login__cta').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(signInWithOAuth).toHaveBeenCalledWith(expect.objectContaining({ provider: 'google' }));
    expect(alert.hidden).toBe(false);
    expect(alert.textContent).toContain('no');
    expect(root.querySelector('a[href="./privacy.html"]')).not.toBeNull();
  });
});
