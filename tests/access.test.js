import { describe, expect, it } from 'vitest';
import { initials, parseRoute, resolveView, safeAvatarUrl } from '../src/lib/access.js';
import { ADMIN_TERMS_VERSION } from '../src/lib/adminTerms.js';

const session = { user: { id: 'u1' } };
const active = { status: 'active', app_role: 'user' };
const route = (name) => ({ name, id: null });

describe('resolveView', () => {
  it('shows login without a session', () => {
    expect(resolveView({ session: null, profile: active, route: route('home') })).toBe('login');
  });

  it('shows pending when the profile is pending or missing', () => {
    expect(resolveView({ session, profile: { status: 'pending' }, route: route('home') })).toBe('pending');
    expect(resolveView({ session, profile: null, route: route('home') })).toBe('pending');
  });

  it('blocks rejected and disabled members', () => {
    expect(resolveView({ session, profile: { status: 'rejected' }, route: route('matches') })).toBe('blocked');
    expect(resolveView({ session, profile: { status: 'disabled' }, route: route('admin') })).toBe('blocked');
  });

  it('keeps a viewer on read-only pages: matches, players, leaderboards; everything else goes home', () => {
    const viewer = { status: 'viewer', app_role: 'user' };
    for (const name of ['home', 'matches', 'match', 'leaderboards', 'players', 'player', 'waiting']) {
      expect(resolveView({ session, profile: viewer, route: route(name) })).toBe(name);
    }
    for (const name of ['highlights', 'profile', 'match-new', 'match-vote', 'match-teams', 'match-result', 'player-edit', 'admin']) {
      expect(resolveView({ session, profile: viewer, route: route(name) })).toBe('home');
    }
  });

  it('sends non-admins away from the admin page', () => {
    expect(resolveView({ session, profile: active, route: route('admin') })).toBe('home');
    expect(resolveView({ session, profile: { status: 'active', app_role: 'admin' }, route: route('admin') })).toBe('admin');
  });

  it('shows admins the rules screen until they accept the current version, and never to others', () => {
    const admin = (version) => ({ status: 'active', app_role: 'admin', admin_terms_version: version });
    expect(resolveView({ session, profile: admin(0), route: route('admin') })).toBe('admin-welcome');
    expect(resolveView({ session, profile: admin(0), route: route('home') })).toBe('admin-welcome');
    expect(resolveView({ session, profile: admin(ADMIN_TERMS_VERSION), route: route('home') })).toBe('home');
    expect(resolveView({ session, profile: admin(undefined), route: route('home') })).toBe('home');
    expect(resolveView({ session, profile: { ...active, admin_terms_version: 0 }, route: route('home') })).toBe('home');
  });
});

describe('parseRoute', () => {
  const id = '0b7c1c1e-1111-4222-8333-944455556666';

  it('falls back to home for unknown or empty hashes', () => {
    expect(parseRoute('')).toEqual({ name: 'home', id: null });
    expect(parseRoute('#/unknown')).toEqual({ name: 'home', id: null });
    expect(parseRoute('#/matches/not-a-uuid')).toEqual({ name: 'home', id: null });
  });

  it('extracts ids from detail routes', () => {
    expect(parseRoute('#/matches')).toEqual({ name: 'matches', id: null });
    expect(parseRoute('#/matches/new')).toEqual({ name: 'match-new', id: null });
    expect(parseRoute(`#/matches/${id}`)).toEqual({ name: 'match', id });
    expect(parseRoute(`#/matches/${id}/edit`)).toEqual({ name: 'match-edit', id });
    expect(parseRoute(`#/players/${id}/`)).toEqual({ name: 'player', id });
    expect(parseRoute(`#/waiting/${id}`)).toEqual({ name: 'waiting', id });
    expect(parseRoute(`#/players/${id}/ratings`)).toEqual({ name: 'player-ratings', id });
    expect(parseRoute(`#/admin/roster/${id}/ratings`)).toEqual({ name: 'roster-ratings', id });
    expect(resolveView({ session, profile: { status: 'active', app_role: 'user' }, route: { name: 'roster-ratings', id } })).toBe('home');
    expect(parseRoute(`#/matches/${id}/teams`)).toEqual({ name: 'match-teams', id });
    expect(parseRoute(`#/matches/${id}/result`)).toEqual({ name: 'match-result', id });
    expect(parseRoute(`#/matches/${id}/vote`)).toEqual({ name: 'match-vote', id });
    expect(parseRoute('#/leaderboards')).toEqual({ name: 'leaderboards', id: null });
  });

  it('only admins reach the ratings editor', () => {
    const r = { name: 'player-ratings', id };
    expect(resolveView({ session, profile: active, route: r })).toBe('player');
    expect(resolveView({ session, profile: { status: 'active', app_role: 'admin' }, route: r })).toBe('player-ratings');
  });

  it('only admins reach the player profile editor', () => {
    const r = parseRoute(`#/players/${id}/edit`);
    expect(r).toEqual({ name: 'player-edit', id });
    expect(resolveView({ session, profile: active, route: r })).toBe('player');
    expect(resolveView({ session, profile: { status: 'active', app_role: 'admin' }, route: r })).toBe('player-edit');
  });

  it('only admins reach the bulk base rating page', () => {
    const r = parseRoute('#/admin/ratings');
    expect(r).toEqual({ name: 'admin-ratings', id: null });
    expect(resolveView({ session, profile: active, route: r })).toBe('home');
    expect(resolveView({ session, profile: { status: 'active', app_role: 'admin' }, route: r })).toBe('admin-ratings');
  });
});

describe('safeAvatarUrl', () => {
  it('accepts only https Google avatar hosts', () => {
    expect(safeAvatarUrl('https://lh3.googleusercontent.com/a/x')).toBe('https://lh3.googleusercontent.com/a/x');
    expect(safeAvatarUrl('http://lh3.googleusercontent.com/a/x')).toBeNull();
    expect(safeAvatarUrl('https://evil.example.com/x.png')).toBeNull();
    expect(safeAvatarUrl('https://googleusercontent.com.evil.com/x')).toBeNull();
    expect(safeAvatarUrl('javascript:alert(1)')).toBeNull();
    expect(safeAvatarUrl(null)).toBeNull();
  });
});

describe('initials', () => {
  it('uses first and last name, with a fallback', () => {
    expect(initials('Gabriel Mario Schifone')).toBe('GS');
    expect(initials('Federico')).toBe('FE');
    expect(initials('')).toBe('?');
  });
});
