import { describe, expect, it } from 'vitest';
import { canManage, groupAttendances, rsvpState, upgradeSuggestion, validateMatchTimes } from '../src/lib/matches.js';

describe('groupAttendances', () => {
  it('groups by status and orders the waitlist by position, including head insertions', () => {
    const groups = groupAttendances([
      { player_id: 'a', status: 'waitlist', waitlist_pos: 7 },
      { player_id: 'b', status: 'confirmed', waitlist_pos: null },
      { player_id: 'c', status: 'waitlist', waitlist_pos: -2 },
      { player_id: 'd', status: 'declined', waitlist_pos: null },
    ]);
    expect(groups.waitlist.map((a) => a.player_id)).toEqual(['c', 'a']);
    expect(groups.confirmed).toHaveLength(1);
    expect(groups.declined).toHaveLength(1);
  });
});

describe('upgradeSuggestion', () => {
  it('suggests the next mode only when full with at least 2 queued', () => {
    expect(upgradeSuggestion(5, 10, 2)).toBe(6);
    expect(upgradeSuggestion(5, 10, 1)).toBeNull();
    expect(upgradeSuggestion(5, 9, 3)).toBeNull();
    expect(upgradeSuggestion(11, 22, 4)).toBeNull();
  });
});

describe('canManage', () => {
  const match = { created_by: 'org', status: 'scheduled' };

  it('allows the organizer and admins on scheduled matches only, until the result is entered', () => {
    expect(canManage(match, { id: 'org', app_role: 'user' })).toBe(true);
    expect(canManage(match, { id: 'x', app_role: 'admin' })).toBe(true);
    expect(canManage(match, { id: 'x', app_role: 'user' })).toBe(false);
    expect(canManage({ ...match, status: 'cancelled' }, { id: 'org', app_role: 'admin' })).toBe(false);
    expect(canManage({ ...match, result_at: '2026-12-20T20:00:00Z' }, { id: 'org', app_role: 'admin' })).toBe(false);
  });
});

describe('rsvpState', () => {
  const now = new Date('2026-12-20T10:00:00Z');
  const match = (deadline, starts, status = 'scheduled') => ({ rsvp_deadline: deadline, starts_at: starts, status });

  it('reflects deadline, kickoff and cancellation', () => {
    expect(rsvpState(match('2026-12-20T12:00:00Z', '2026-12-21T19:00:00Z'), now)).toBe('open');
    expect(rsvpState(match('2026-12-20T10:00:00Z', '2026-12-21T19:00:00Z'), now)).toBe('closed');
    expect(rsvpState(match('2026-12-19T10:00:00Z', '2026-12-20T09:00:00Z'), now)).toBe('started');
    expect(rsvpState(match('2026-12-20T12:00:00Z', '2026-12-21T19:00:00Z', 'cancelled'), now)).toBe('cancelled');
  });
});

describe('validateMatchTimes', () => {
  const now = new Date('2026-12-20T10:00:00Z');

  it('rejects past kickoff, past or late deadlines and invalid dates', () => {
    const startsAt = new Date('2026-12-21T19:00:00Z');
    expect(validateMatchTimes({ startsAt, deadline: new Date('2026-12-21T18:00:00Z') }, now)).toBeNull();
    expect(validateMatchTimes({ startsAt, deadline: new Date('2026-12-21T19:30:00Z') }, now)).toMatch(/prima dell'inizio/);
    expect(validateMatchTimes({ startsAt, deadline: new Date('2026-12-20T09:00:00Z') }, now)).toMatch(/nel futuro/);
    expect(validateMatchTimes({ startsAt, deadline: new Date('2026-12-20T09:00:00Z'), deadlineChanged: false }, now)).toBeNull();
    expect(validateMatchTimes({ startsAt: new Date('2026-12-20T09:00:00Z'), deadline: startsAt }, now)).toMatch(/futuro/);
    expect(validateMatchTimes({ startsAt: new Date('x'), deadline: startsAt }, now)).toMatch(/valide/);
  });
});
