import { describe, expect, it } from 'vitest';
import { initials, parseRoute, resolveView, safeAvatarUrl } from '../src/lib/access.js';

const session = { user: { id: 'u1' } };
const active = { status: 'active', app_role: 'user' };

describe('resolveView', () => {
  it('shows login without a session', () => {
    expect(resolveView({ session: null, profile: active, route: 'home' })).toBe('login');
  });

  it('shows pending when the profile is pending or missing', () => {
    expect(resolveView({ session, profile: { status: 'pending' }, route: 'home' })).toBe('pending');
    expect(resolveView({ session, profile: null, route: 'home' })).toBe('pending');
  });

  it('blocks rejected and disabled members', () => {
    expect(resolveView({ session, profile: { status: 'rejected' }, route: 'home' })).toBe('blocked');
    expect(resolveView({ session, profile: { status: 'disabled' }, route: 'admin' })).toBe('blocked');
  });

  it('sends non-admins away from the admin page', () => {
    expect(resolveView({ session, profile: active, route: 'admin' })).toBe('home');
    expect(resolveView({ session, profile: { status: 'active', app_role: 'admin' }, route: 'admin' })).toBe('admin');
  });
});

describe('parseRoute', () => {
  it('falls back to home for unknown or empty hashes', () => {
    expect(parseRoute('')).toBe('home');
    expect(parseRoute('#/unknown')).toBe('home');
    expect(parseRoute('#/admin')).toBe('admin');
    expect(parseRoute('#/admin/123')).toBe('admin');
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
