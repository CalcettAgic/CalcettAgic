import { describe, expect, it } from 'vitest';
import { matchLink, shareMessages, whatsappUrl } from '../src/lib/shareText.js';

const hours = (n) => new Date(Date.now() + n * 3600e3).toISOString();
const LINK = 'https://calcettagic.github.io/CalcettAgic/#/matches/m1';
const players = [
  { id: 'p1', shortName: 'Gabri' }, { id: 'p2', shortName: 'De Cap' }, { id: 'p3', shortName: 'Willi' },
];
const base = {
  id: 'm1', status: 'scheduled', starts_at: hours(48), ends_at: hours(49), rsvp_deadline: hours(24), players_per_team: 4,
  venue: { name: 'Campo Prova' }, result_at: null, finalized_at: null, ratings_close_at: null, score_a: null, score_b: null,
  mvp_id: null, match_quality: null, attendances: [{ player_id: 'p1', status: 'confirmed' }, { player_id: 'p2', status: 'confirmed' }],
  match_teams: [{ player_id: 'p1', team: 'A' }, { player_id: 'p2', team: 'B' }], match_player_stats: [],
};
const voting = { ...base, starts_at: hours(-70), ends_at: hours(-69), result_at: hours(-5), ratings_close_at: hours(40), score_a: 10, score_b: 1,
  match_player_stats: [{ player_id: 'p1', goals: 4 }, { player_id: 'p3', goals: 1 }, { player_id: 'p2', goals: 0 }] };
const closed = { ...voting, finalized_at: hours(-1), mvp_id: 'p1', match_quality: 72 };

describe('shareMessages', () => {
  it('announces an upcoming match with place, mode, confirmed players and the link', () => {
    const [msg, ...rest] = shareMessages({ match: base, players, link: LINK });
    expect(rest).toEqual([]);
    expect(msg.text).toContain('*CalcettAgic*');
    expect(msg.text).toContain('nuova partita');
    expect(msg.text).toContain('Campo Prova');
    expect(msg.text).toContain('4 vs 4 (8 posti) · 2 confermati');
    expect(msg.text.endsWith(LINK)).toBe(true);
  });

  it('offers the result announcement and a reminder while voting is open, with only the number of voters', () => {
    const messages = shareMessages({ match: voting, players, summary: { voters: 3, roster: 4 }, link: LINK });
    expect(messages.map((m) => m.id)).toEqual(['result', 'reminder']);
    expect(messages[0].text).toContain('Squadra A 10 – 1 Squadra B');
    expect(messages[0].text).toContain('Gabri ×4, Willi');
    expect(messages[0].text).not.toContain('De Cap');
    expect(messages[1].text).toContain('Hanno votato 3 su 4.');
    expect(messages[1].text).toMatch(/chiusura tra 1 g 1[56] h/);
  });

  it('announces the MVP when the match is closed, or says there is none', () => {
    expect(shareMessages({ match: closed, players, link: LINK })[0].text).toContain('🏆 MVP: *Gabri*');
    expect(shareMessages({ match: closed, players, link: LINK })[0].text).toContain('Match Quality: 72');
    const tie = shareMessages({ match: { ...closed, mvp_id: null, match_quality: null }, players, link: LINK })[0].text;
    expect(tie).toContain('Nessun MVP (voti pari)');
    expect(tie).not.toContain('Match Quality');
  });

  it('has nothing to say while the result is missing or when the match is cancelled', () => {
    expect(shareMessages({ match: { ...base, starts_at: hours(-2) }, players, link: LINK })).toEqual([]);
    expect(shareMessages({ match: { ...base, status: 'cancelled' }, players, link: LINK })).toEqual([]);
  });
});

describe('links', () => {
  it('builds the WhatsApp link with the text fully encoded, and the match link from the current page', () => {
    expect(whatsappUrl('Ciao & *grassetto*\n#/x')).toBe('https://wa.me/?text=Ciao%20%26%20*grassetto*%0A%23%2Fx');
    expect(matchLink('m1', { origin: 'https://calcettagic.github.io', pathname: '/CalcettAgic/' })).toBe(LINK);
  });
});
