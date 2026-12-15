import { describe, expect, it } from 'vitest';
import { POSTER_SIZE, posterModel } from '../src/lib/poster.js';

const hours = (n) => new Date(Date.now() + n * 3600e3).toISOString();
const players = [
  { id: 'p1', shortName: 'Gabri', champion_path: 'a/b.png' }, { id: 'p2', shortName: 'De Cap', champion_path: null },
  { id: 'p3', shortName: 'Willi' }, { id: 'p4', name: 'Marco Rossi' },
];
const base = {
  id: 'm1', status: 'scheduled', starts_at: hours(48), ends_at: hours(49), rsvp_deadline: hours(24), players_per_team: 4,
  venue: { name: 'Campo Prova' }, result_at: null, finalized_at: null, ratings_close_at: null, score_a: null, score_b: null,
  mvp_id: null, match_quality: null, match_teams: [{ player_id: 'p1', team: 'A' }, { player_id: 'p2', team: 'A' }, { player_id: 'p3', team: 'B' }],
  match_player_stats: [],
};
const voting = { ...base, starts_at: hours(-70), ends_at: hours(-69), result_at: hours(-5), ratings_close_at: hours(40), score_a: 5, score_b: 2,
  match_player_stats: [{ player_id: 'p2', goals: 3 }, { player_id: 'p1', goals: 2 }, { player_id: 'p3', goals: 2 }, { player_id: 'p9', goals: 0 }] };

describe('posterModel', () => {
  it('has a 4:5 portrait size', () => {
    expect(POSTER_SIZE.width / POSTER_SIZE.height).toBe(0.8);
  });

  it('describes an upcoming match with the confirmed players and their champion', () => {
    const model = posterModel({ match: base, players });
    expect(model).toMatchObject({ kind: 'upcoming', venue: 'Campo Prova', total: 8, mode: '4 vs 4 · 8 posti' });
    expect(model.players.map((p) => p.name)).toEqual(['Gabri', 'De Cap', 'Willi', 'Marco Rossi']);
    expect(model.players[0].championPath).toBe('a/b.png');
    expect(model.players[1].championPath).toBeNull();
    expect(model.file).toMatch(/^agic-partita-\d{4}-\d{2}-\d{2}\.png$/);
    expect(model.date.day).toMatch(/^\d{1,2}$/);
  });

  it('shows the score, the scorers of each side ordered by goals, and the voting status while voting is open', () => {
    const model = posterModel({ match: voting, players, summary: { voters: 2, roster: 3 } });
    expect(model).toMatchObject({ kind: 'result', final: false, scoreA: 5, scoreB: 2, mvp: null, quality: null });
    expect(model.scorers).toEqual({ A: ['De Cap ×3', 'Gabri ×2'], B: ['Willi ×2'] });
    expect(model.voting).toMatchObject({ voted: 2, roster: 3 });
    expect(model.voting.left).toMatch(/1 g 1[56] h/);
  });

  it('shows the MVP and the quality when the match is closed, and no MVP on a tie, with no voting block', () => {
    const closed = { ...voting, finalized_at: hours(-1), mvp_id: 'p2', match_quality: 70 };
    expect(posterModel({ match: closed, players })).toMatchObject({ final: true, voting: null, quality: 70, mvp: { name: 'De Cap' } });
    expect(posterModel({ match: { ...closed, mvp_id: null }, players }).mvp).toBeNull();
    // Un ex membro non rompe la locandina.
    expect(posterModel({ match: { ...closed, mvp_id: 'gone' }, players }).mvp.name).toBe('Ex membro');
  });

  it('keeps only the five best scorers per side, and has nothing for a match waiting for its result or a cancelled one', () => {
    const many = { ...voting, match_player_stats: players.concat(['p5', 'p6', 'p7', 'p8'].map((id) => ({ id, shortName: id }))).map((p, i) => ({ player_id: p.id, goals: 9 - i })) };
    const teams = many.match_player_stats.map((s) => ({ player_id: s.player_id, team: 'A' }));
    const model = posterModel({ match: { ...many, match_teams: teams }, players: players.concat(['p5', 'p6', 'p7', 'p8'].map((id) => ({ id, shortName: id }))) });
    expect(model.scorers.A).toHaveLength(5);
    expect(posterModel({ match: { ...base, starts_at: hours(-2) }, players })).toBeNull();
    expect(posterModel({ match: { ...base, status: 'cancelled' }, players })).toBeNull();
  });
});
