// @vitest-environment happy-dom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminPage } from '../../src/pages/admin.js';
import { adminRatingsPage } from '../../src/pages/adminRatings.js';
import { adminWelcomePage } from '../../src/pages/adminWelcome.js';
import { gmailBanner } from '../../src/components/gmailBanner.js';
import { sharePanel } from '../../src/components/sharePanel.js';
import { ADMIN_TERMS_VERSION } from '../../src/lib/adminTerms.js';
import { ratingsPage } from '../../src/pages/ratings.js';
import { renderHeader } from '../../src/components/header.js';
import { highlightsPage } from '../../src/pages/highlights.js';
import { homePage } from '../../src/pages/home.js';
import { matchesPage } from '../../src/pages/matches.js';
import { matchFormPage } from '../../src/pages/matchForm.js';
import { photosPage } from '../../src/pages/photos.js';
import { photoGallery } from '../../src/components/photoGallery.js';
import { deleteMatchPhoto } from '../../src/lib/api.js';
import { setInjuredPlayers } from '../../src/lib/injured.js';
import { matchDetailPage } from '../../src/pages/matchDetail.js';
import { matchVotePage } from '../../src/pages/matchVote.js';
import { matchResultPage } from '../../src/pages/matchResult.js';
import { pitch } from '../../src/components/pitch.js';
import { playerEditPage } from '../../src/pages/playerEdit.js';
import { playerPage, playersPage, waitingPage } from '../../src/pages/players.js';
import { profilePage } from '../../src/pages/profile.js';
import { buttonsOf, closedMatch, fakeSupabase, linksOf, match, player } from './fakes.js';

// Smoke test: ogni pagina deve costruirsi senza errori e senza testo rotto ("[object ...]", "undefined"), con i controlli giusti
// per il ruolo. Sono gli errori che i test sul database non vedono (due sono arrivati in produzione).
const ADMIN = player('u9', 'Gabriel Admin', { app_role: 'admin' });
const ORGANIZER = player('u1', 'Organizzatore');
const MEMBER = player('u2', 'Mario Rossi');

const members = [
  { id: 'a1', email: 'g@x.it', full_name: 'Gabriel', status: 'active', app_role: 'admin', created_at: '2026-01-01', claim_entry_id: null },
  { id: 'a2', email: 'm@x.it', full_name: 'Mario Rossi', status: 'active', app_role: 'user', created_at: '2026-01-02', claim_entry_id: null },
  { id: 'a3', email: 'l@x.it', full_name: 'Luca Neri', status: 'pending', app_role: 'user', created_at: '2026-01-03', claim_entry_id: 'e1', claim_name: 'Luca Neri' },
  { id: 'a4', email: 'u@x.it', full_name: 'Ugo Blu', status: 'disabled', app_role: 'user', created_at: '2026-01-04', claim_entry_id: null },
];
const clips = [
  { id: 'h1', kind: 'goal', title: 'Gol da fuori area', drive_file_id: '1AbCdEfGhIjKlMnOp', match_id: null, created_at: '2026-12-10',
    players: [{ player: player('u2', 'Mario Rossi') }, { player: player('u3', 'Luca Bianchi') }] },
  { id: 'h2', kind: 'save', title: 'Parata', drive_file_id: '1ZyXwVuTsRqPoNmLk', match_id: null, created_at: '2026-12-09', players: [] },
];

async function show(pagePromise) {
  const root = document.createElement('div');
  root.append(await pagePromise);
  document.body.replaceChildren(root);
  expect(root.textContent).not.toMatch(/\[object|undefined|NaN/);
  return root;
}

beforeEach(() => document.body.replaceChildren());

describe('matchDetailPage', () => {
  const page = (profile, m) => matchDetailPage({
    supabase: fakeSupabase({ tables: { matches: [m], profiles: [ORGANIZER, MEMBER] }, rpc: { get_match_summary: { closed: true, voters: 0, roster: 0, players: [], feedback: {} } } }),
    profile, params: { id: m.id }, refresh() {},
  });

  it('shows a guest as "Ospite" without a link, lets the organizer edit or remove him, and offers the form only before the result', async () => {
    const guest = { ...player('g1', 'Pino Esterno'), is_guest: true, guest_skill: 8, preferred_role: 'FWD' };
    const withGuest = (extra = {}) => match({
      attendances: [
        { player_id: 'u2', status: 'confirmed', waitlist_pos: null, player: MEMBER },
        { player_id: 'g1', status: 'confirmed', waitlist_pos: null, player: guest },
      ],
      ...extra,
    });
    const root = await show(page(ORGANIZER, withGuest()));
    const row = [...root.querySelectorAll('li.member')].find((li) => li.textContent.includes('Pino Esterno'));
    expect(row.querySelector('.chip--guest').textContent).toBe('Ospite');
    expect(row.querySelector('a')).toBeNull();
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Modifica', 'Elimina']);
    expect(root.querySelector('details.guest-panel summary').textContent).toContain('Aggiungi un esterno');
    expect(root.querySelector('a[href="#/players/u2"]')).not.toBeNull();

    row.querySelector('button').click();
    expect(root.querySelector('.guest-panel input[type="text"]').value).toBe('Pino Esterno');
    expect(root.querySelector('.guest-panel select[aria-label="Bravura da 1 a 10"]').value).toBe('8');
    expect(root.querySelector('.guest-panel button[type="submit"]').textContent).toBe('Salva modifiche');

    const member = await show(page(player('u7', 'Nuovo Giocatore'), withGuest()));
    expect(member.querySelector('.guest-panel')).toBeNull();
    expect([...member.querySelectorAll('li.member')].find((li) => li.textContent.includes('Pino Esterno')).querySelector('button')).toBeNull();

    const soon = (h2) => new Date(Date.now() + h2 * 3600e3).toISOString();
    const played = await show(page(ORGANIZER, withGuest({ starts_at: soon(-70), ends_at: soon(-69), result_at: soon(-5), ratings_close_at: soon(40), score_a: 1, score_b: 0 })));
    expect(played.querySelector('.guest-panel')).toBeNull();
  });

  it('after kick-off shows only the official list of who plays, by team, instead of the RSVP lists', async () => {
    const rows = [['u2', 'A'], ['u3', 'A'], ['u4', 'B'], ['u5', 'B']];
    const ps = { u2: MEMBER, u3: player('u3', 'Fede Coppola'), u4: player('u4', 'Anna Neri'), u5: player('u5', 'Luca Blu') };
    const soon = (hours) => new Date(Date.now() + hours * 3600e3).toISOString();
    const attendances = [...rows.map(([id]) => ({ player_id: id, status: 'confirmed', waitlist_pos: null, player: ps[id] })),
      { player_id: 'u6', status: 'maybe', waitlist_pos: null, player: player('u6', 'Gigi Forse') }];
    const teams = rows.map(([id, team], i) => ({ player_id: id, team, slot: i % 2, gk_order: i % 2 + 1 }));
    const summary = { closed: false, voters: 0, roster: 4, players: [], feedback: {} };
    const side = async (m) => {
      const supabase = fakeSupabase({ tables: { matches: [m], profiles: [] }, rpc: { get_match_summary: summary } });
      const root = await show(matchDetailPage({ supabase, profile: MEMBER, params: { id: m.id }, refresh() {} }));
      return root.querySelector('.match-page__side');
    };

    const before = await side(match({ attendances, match_teams: teams, formation_a: '1', formation_b: '1' }));
    expect([...before.querySelectorAll('h2')].map((e) => e.textContent)).toEqual(['Confermati (4/8)', "Lista d'attesa (0)", 'Forse (1)', 'Non partecipano (0)']);

    const started = await side(match({ starts_at: soon(-2), ends_at: soon(-1), attendances, match_teams: teams, formation_a: '1', formation_b: '1' }));
    expect([...started.querySelectorAll('h2')].map((e) => e.textContent)).toEqual(['Giocano (4)']);
    expect([...started.querySelectorAll('h3')].map((e) => e.textContent)).toEqual(['Squadra A', 'Squadra B']);
    expect(started.textContent).toContain('Anna Neri');
    expect(started.textContent).not.toContain('Gigi Forse');

    const noTeams = await side(match({ starts_at: soon(-2), ends_at: soon(-1), attendances }));
    expect([...noTeams.querySelectorAll('h2')].map((e) => e.textContent)).toEqual(['Confermati (4)']);
  });

  it('loads the match and shows the admin tools on an open match: sign up and delete', async () => {
    const root = await show(page(ADMIN, match()));
    expect(root.textContent).toContain('Campo Prova');
    expect(buttonsOf(root)).toEqual(expect.arrayContaining(['Iscrivi', 'Annulla partita', '🗑️ Elimina la partita']));
    expect(root.querySelector('select[aria-label="Giocatore da iscrivere"]')).not.toBeNull();
  });

  it('shows "reopen" instead of "delete" on a closed match', async () => {
    const root = await show(page(ADMIN, closedMatch()));
    expect(buttonsOf(root)).toContain('🔓 Riapri la partita');
    expect(buttonsOf(root)).not.toContain('🗑️ Elimina la partita');
  });

  it('gives a non-admin organizer no sign-up and no admin tools, and a plain member only the RSVP', async () => {
    const organizer = await show(page(ORGANIZER, match()));
    expect(buttonsOf(organizer)).toContain('Annulla partita');
    expect(buttonsOf(organizer)).not.toContain('Iscrivi');
    expect(buttonsOf(organizer).join()).not.toMatch(/Elimina la partita|Riapri/);

    const member = await show(page(player('u7', 'Nuovo Giocatore'), match()));
    expect(buttonsOf(member)).toEqual(expect.arrayContaining(['Partecipo', 'Forse', 'Non partecipo']));
    expect(buttonsOf(member)).not.toContain('Annulla partita');
  });

  it('offers "Correggi risultato" on a closed match to the admin only: it asks, reopens the match and opens the result form', async () => {
    const closed = closedMatch();
    const calls = [];
    const supabase = fakeSupabase({ tables: { matches: [closed], profiles: [ORGANIZER, MEMBER] }, rpc: { get_match_summary: { closed: true, voters: 0, roster: 0, players: [], feedback: {} } } });
    const rpc = supabase.rpc;
    supabase.rpc = (name, args) => { calls.push(name); return rpc(name, args); };

    const asOrganizer = await show(matchDetailPage({ supabase, profile: ORGANIZER, params: { id: closed.id }, refresh() {} }));
    expect(buttonsOf(asOrganizer)).not.toContain('Correggi risultato');

    const root = await show(matchDetailPage({ supabase, profile: ADMIN, params: { id: closed.id }, refresh() {} }));
    const button = [...root.querySelectorAll('.result button')].find((b) => b.textContent === 'Correggi risultato');
    const originalConfirm = window.confirm;
    window.confirm = vi.fn().mockReturnValue(false);
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).not.toContain('admin_reopen_match');

    window.confirm = vi.fn().mockReturnValue(true);
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    window.confirm = originalConfirm;
    expect(calls).toContain('admin_reopen_match');
    expect(window.location.hash).toBe(`#/matches/${closed.id}/result`);
    window.location.hash = '';
  });

  it('folds the secondary cards (share, video, photos, admin tools) and keeps the organizer panel open, with the roster slot on its own', async () => {
    const root = await show(page(ADMIN, match()));
    const folded = [...root.querySelectorAll('details.fold')].map((d) => [d.querySelector('summary h2').textContent, d.open]);
    expect(folded).toEqual(expect.arrayContaining([
      ['📣 Avvisa il gruppo', false], ['Gestione organizzatore', true], ['🎬 Video', false], ['📸 Foto', false], ['Strumenti admin', false],
      ["Lista d'attesa (0)", false], ['Forse (0)', false], ['Non partecipano (0)', false],
    ]));
    expect(root.querySelectorAll('.match-page__side .mp-roster')).toHaveLength(1);
    expect(root.querySelector('.match-hero h1')).not.toBeNull();
    expect(root.querySelector('.match-hero').textContent).toContain('Conferme entro');

    const played = await show(page(ADMIN, closedMatch()));
    expect(played.querySelector('.match-hero').textContent).not.toContain('Conferme entro');
  });

  it('lets only an admin close the votes early, after a confirmation that says how many voted', async () => {
    const soon = (h2) => new Date(Date.now() + h2 * 3600e3).toISOString();
    const voting = match({ starts_at: soon(-70), ends_at: soon(-69), result_at: soon(-5), ratings_close_at: soon(40), score_a: 4, score_b: 2 });
    const calls = [];
    const supabase = fakeSupabase({ tables: { matches: [voting], profiles: [ORGANIZER, MEMBER] }, rpc: { get_match_summary: { closed: false, voters: 3, roster: 4, players: [], feedback: {} } } });
    const rpc = supabase.rpc;
    supabase.rpc = (name, args) => { calls.push(name); return rpc(name, args); };

    const asOrganizer = await show(matchDetailPage({ supabase, profile: ORGANIZER, params: { id: voting.id }, refresh() {} }));
    expect(buttonsOf(asOrganizer)).not.toContain('⏹️ Chiudi le votazioni ora');

    const root = await show(matchDetailPage({ supabase, profile: ADMIN, params: { id: voting.id }, refresh() {} }));
    const button = [...root.querySelectorAll('button')].find((b) => b.textContent.includes('Chiudi le votazioni ora'));
    const originalConfirm = window.confirm;
    const confirm = vi.fn().mockReturnValue(false);
    window.confirm = confirm;
    button.click();
    expect(confirm.mock.calls[0][0]).toContain('Hanno votato 3 su 4');
    expect(calls).not.toContain('admin_close_voting');
    confirm.mockReturnValue(true);
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toContain('admin_close_voting');
    window.confirm = originalConfirm;
  });

  it('gives the organizer and admins a ready message for the group, and plain members nothing', async () => {
    const soon = (h2) => new Date(Date.now() + h2 * 3600e3).toISOString();
    const voting = match({ starts_at: soon(-70), ends_at: soon(-69), result_at: soon(-5), ratings_close_at: soon(40), score_a: 4, score_b: 2 });
    const asOrganizer = await show(page(ORGANIZER, voting));
    const areas = [...asOrganizer.querySelectorAll('.share textarea')];
    expect(areas.map((a) => a.getAttribute('aria-label'))).toEqual(['Annuncia il risultato', 'Promemoria per votare']);
    expect(areas[0].value).toContain('Squadra A 4 – 2 Squadra B');
    expect(areas[0].value).toContain('#/matches/m1');

    const copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text) => { copied.push(text); return Promise.resolve(); } } });
    const opened = [];
    const originalOpen = window.open;
    window.open = (...args) => { opened.push(args); };
    areas[0].value = `${areas[0].value}\nTesto aggiunto`;
    const buttons = [...asOrganizer.querySelectorAll('.share .share__item')].find((el) => el.querySelector('textarea')).querySelectorAll('button');
    buttons[0].click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(copied[0]).toContain('Testo aggiunto');
    buttons[1].click();
    expect(opened[0][0]).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(decodeURIComponent(opened[0][0])).toContain('Testo aggiunto');
    expect(opened[0][2]).toContain('noopener');
    window.open = originalOpen;

    const member = await show(page(player('u7', 'Nuovo Giocatore'), voting));
    expect(member.querySelector('.share')).toBeNull();
  });

  it('offers the poster of the current phase, and no poster while the match waits for its result', async () => {
    const soon = (h2) => new Date(Date.now() + h2 * 3600e3).toISOString();
    const voting = match({ starts_at: soon(-70), ends_at: soon(-69), result_at: soon(-5), ratings_close_at: soon(40), score_a: 4, score_b: 2 });
    const upcoming = await show(page(ORGANIZER, match()));
    expect(buttonsOf(upcoming)).toContain('🖼️ Crea la locandina');
    expect(upcoming.querySelector('.share__poster').hidden).toBe(true);
    const result = await show(page(ORGANIZER, voting));
    expect(buttonsOf(result)).toContain('🖼️ Crea la locandina');
    const waiting = await show(page(ORGANIZER, match({ starts_at: soon(-2), ends_at: soon(-1) })));
    expect(buttonsOf(waiting)).not.toContain('🖼️ Crea la locandina');
  });

  it('says so when the match does not exist', async () => {
    const root = await show(matchDetailPage({ supabase: fakeSupabase(), profile: ADMIN, params: { id: 'nope' }, refresh() {} }));
    expect(root.textContent).toContain('Partita non trovata');
  });
});

describe('adminPage', () => {
  it('shows the counters, keeps rarely used sections folded and the tools in folds', async () => {
    const root = await show(adminPage({ supabase: fakeSupabase({ rpc: { admin_list_members: members, admin_list_roster: [] } }), profile: ADMIN, refresh() {} }));
    const tiles = [...root.querySelectorAll('.admin-tile')].map((t) => [t.querySelector('span').textContent, t.querySelector('strong').textContent]);
    expect(tiles).toEqual([['Membri attivi', '2'], ['Richieste in attesa', '1'], ['Admin', '1']]);
    expect(root.querySelector('.admin-tile.is-alert span').textContent).toBe('Richieste in attesa');
    const folds = [...root.querySelectorAll('details.admin-fold')];
    expect(folds.map((f) => f.querySelector('summary').textContent)).toEqual(['Disattivati (1)', 'Rifiutati (0)', '✉️ Avvisi via email', '💾 Copia dei dati']);
    expect(folds.every((f) => !f.open)).toBe(true);
    expect(root.textContent).toContain('Richieste in attesa (1)');
  });

  it('renders every member action as a real button, and "Rendi admin" only for active non-admins', async () => {
    const root = await show(adminPage({ supabase: fakeSupabase({ rpc: { admin_list_members: members, admin_list_roster: [] } }), profile: ADMIN, refresh() {} }));
    const rows = Object.fromEntries([...root.querySelectorAll('li.member')]
      .filter((li) => li.querySelector('.member__actions'))
      .map((li) => [li.querySelector('strong').textContent, [...li.querySelectorAll('.member__actions > *')].map((e) => e.textContent.trim())]));
    expect(rows['Gabriel']).toEqual(['Nome', 'Admin']);
    expect(rows['Mario Rossi']).toEqual(['Nome', 'Rendi admin', 'Disattiva']);
    expect(rows['Luca Neri']).toEqual(['Conferma', 'Spettatore', 'Rifiuta', 'Nome']);
    expect(rows['Ugo Blu']).toEqual(['Nome', 'Riattiva']);
  });

  it('keeps the "who is it" choice locked on a viewer until "Rendi giocatore" is pressed', async () => {
    const viewer = { id: 'v1', email: 'z@x.it', full_name: 'Zia Pina', status: 'viewer', app_role: 'user', created_at: '2026-01-05', claim_entry_id: null, claim_name: null };
    const supabase = fakeSupabase({ rpc: { admin_list_members: [viewer], admin_list_roster: [] } });
    const root = await show(adminPage({ supabase, profile: ADMIN, refresh() {} }));
    const row = root.querySelector('li.member--request');
    const confirmButton = () => [...row.querySelectorAll('button')].find((b) => b.textContent === 'Conferma');
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Conferma', 'Rendi giocatore', 'Disattiva', 'Nome']);
    expect(row.querySelector('select').hidden).toBe(true);
    expect(confirmButton().hidden).toBe(true);

    [...row.querySelectorAll('button')].find((b) => b.textContent === 'Rendi giocatore').click();
    expect(row.querySelector('select').hidden).toBe(false);
    expect(confirmButton().hidden).toBe(false);
  });

  it('leaves the choice to the admin: nothing is preselected, and approval needs a colleague or "new player"', async () => {
    const entry = (id, name) => ({ id, full_name: name, preferred_role: null, foot: null, state: 'free', champion_path: null, champion_theme: 'nerazzurro', attributes: null });
    const roster = [entry('r1', 'Anna Bianchi'), entry('r2', 'Marco Verdi'), entry('r3', 'Luca Neri')];
    const request = (id, full, email) => ({ id, email, full_name: full, status: 'pending', app_role: 'user', created_at: '2026-01-05', claim_entry_id: null, claim_name: null });
    const people = [request('p1', 'Anna Bianchi', 'a.bianchi@gmail.com'), request('p2', 'Boh', 'mverdi82@gmail.com')];
    const calls = [];
    const supabase = fakeSupabase({ rpc: { admin_list_members: people, admin_list_roster: roster } });
    const rpc = supabase.rpc;
    supabase.rpc = (name, args) => { calls.push([name, args]); return rpc(name, args); };
    const root = await show(adminPage({ supabase, profile: ADMIN, refresh() {} }));

    const rows = [...root.querySelectorAll('li.member--request')];
    expect(rows).toHaveLength(2);
    expect(root.querySelector('.request__hint')).toBeNull();
    expect(rows.map((r) => r.querySelector('select').value)).toEqual(['', '']);
    expect([...rows[0].querySelectorAll('option')].map((o) => o.textContent)).toEqual(
      ['Scegli chi è…', 'Anna Bianchi', 'Marco Verdi', 'Luca Neri', 'Nessuno dell\'elenco (nuovo giocatore)']);

    const click = async (row, label) => {
      [...row.querySelectorAll('button')].find((b) => b.textContent === label).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const [originalConfirm, originalAlert] = [window.confirm, window.alert];
    window.confirm = vi.fn().mockReturnValue(true);
    window.alert = vi.fn();
    await click(rows[0], 'Conferma');
    expect(window.alert).toHaveBeenCalled();
    expect(calls.some(([name]) => name === 'admin_approve_member')).toBe(false);

    rows[1].querySelector('select').value = 'r3';
    await click(rows[1], 'Conferma');
    expect(calls).toContainEqual(['admin_approve_member', { target: 'p2', p_entry: 'r3' }]);

    rows[0].querySelector('select').value = '__new';
    await click(rows[0], 'Conferma');
    window.confirm = originalConfirm;
    window.alert = originalAlert;
    expect(calls).toContainEqual(['admin_approve_member', { target: 'p1', p_entry: null }]);
  });

  it('offers the champion upload for roster colleagues who have not signed in yet, but not for those who already have a profile', async () => {
    const entry = (id, name, state) => ({
      id, full_name: name, preferred_role: 'MID', foot: null, state, champion_path: null, champion_theme: 'nerazzurro',
      member: state === 'free' ? null : { id: `m-${id}`, email: `${id}@x.it` },
    });
    const roster = [entry('r1', 'Anna Bianchi', 'free'), entry('r2', 'Bruno Verdi', 'requested'), entry('r3', 'Carla Neri', 'claimed')];
    const root = await show(adminPage({ supabase: fakeSupabase({ rpc: { admin_list_members: members, admin_list_roster: roster } }), profile: ADMIN, refresh() {} }));
    const rowOf = (name) => [...root.querySelectorAll('li.member')].find((li) => li.querySelector('strong')?.textContent === name);
    expect(rowOf('Anna Bianchi').querySelector('details.member__champion input[type="file"]')).not.toBeNull();
    expect(rowOf('Bruno Verdi').querySelector('details.member__champion input[type="file"]')).not.toBeNull();
    expect(rowOf('Carla Neri').querySelector('details.member__champion')).toBeNull();
  });

  it('shows the overall already set for roster colleagues, and a link to edit their ratings, only until they have a profile', async () => {
    const ATTR = Object.fromEntries(['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'stamina', 'vision',
      'gk_reflexes', 'gk_positioning', 'gk_handling', 'gk_diving', 'gk_kicking'].map((k) => [k, 60]));
    const entry = (id, name, state, attributes) => ({
      id, full_name: name, preferred_role: 'MID', foot: null, state, champion_path: null, champion_theme: 'nerazzurro', attributes,
      member: state === 'free' ? null : { id: `m-${id}`, email: `${id}@x.it` },
    });
    const roster = [entry('r1', 'Anna Bianchi', 'free', ATTR), entry('r2', 'Bruno Verdi', 'free', null), entry('r3', 'Carla Neri', 'claimed', ATTR)];
    const root = await show(adminPage({ supabase: fakeSupabase({ rpc: { admin_list_members: members, admin_list_roster: roster } }), profile: ADMIN, refresh() {} }));
    const rowOf = (name) => [...root.querySelectorAll('li.member')].find((li) => li.querySelector('strong')?.textContent === name);
    expect(rowOf('Anna Bianchi').querySelector('.ovr').textContent).toBe('60');
    expect(rowOf('Bruno Verdi').querySelector('.ovr').textContent).toBe('–');
    expect(rowOf('Anna Bianchi').querySelector('a[href="#/admin/roster/r1/ratings"]')).not.toBeNull();
    expect(rowOf('Carla Neri').querySelector('a[href*="/ratings"]')).toBeNull();
  });

  it('edits the ratings of a roster colleague on the same page used for players', async () => {
    const entry = { id: '0a1b2c3d-1111-4222-8333-444455556666', full_name: 'Anna Bianchi', preferred_role: 'FWD', state: 'free', attributes: null };
    const calls = [];
    const supabase = fakeSupabase({ rpc: { admin_list_roster: [entry] } });
    const rpc = supabase.rpc;
    supabase.rpc = (name, args) => { calls.push([name, args]); return rpc(name, args); };
    const root = await show(ratingsPage({ supabase, profile: ADMIN, params: { id: entry.id }, route: 'roster-ratings' }));
    expect(root.textContent).toContain('Valutazioni di Anna Bianchi');
    expect(root.textContent).toContain('Collega non ancora entrato');
    root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const [, args] = calls.find(([name]) => name === 'admin_set_roster_attributes');
    expect(args.p_entry_id).toBe(entry.id);
    expect(args.p_attributes.pace).toBe(50);
    expect(args.p_attributes.skill_moves).toBe(3);

    const missing = await show(ratingsPage({ supabase: fakeSupabase({ rpc: { admin_list_roster: [] } }), profile: ADMIN, params: { id: 'zz' }, route: 'roster-ratings' }));
    expect(missing.textContent).toContain('Collega non trovato');
  });
});

describe('highlightsPage', () => {
  const page = (profile) => highlightsPage({
    supabase: fakeSupabase({ tables: { highlights: clips, profiles: [MEMBER], matches: [match()] } }), profile, refresh() {},
  });

  it('lists clips with their tagged players, and shows the add form only to admins', async () => {
    const admin = await show(page(ADMIN));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(admin.textContent).toContain('Gol da fuori area');
    expect(linksOf(admin)).toEqual(expect.arrayContaining(['Mario Rossi', 'Luca Bianchi']));
    expect(buttonsOf(admin)).toContain('Aggiungi highlight');

    const member = await show(page(MEMBER));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(member.textContent).toContain('Parata');
    expect(buttonsOf(member)).not.toContain('Aggiungi highlight');
  });

  it('preselects the player when an admin arrives from that player\'s page, ignoring unknown ids', async () => {
    window.location.hash = '#/highlights?player=u2';
    const root = await show(page(ADMIN));
    const checked = [...root.querySelectorAll('.highlight-form input[type="checkbox"]')].filter((box) => box.checked).map((box) => box.value);
    expect(checked).toEqual(['u2']);
    expect(root.querySelector('details.highlight-add').open).toBe(true);

    window.location.hash = '#/highlights?player=nope';
    const other = await show(page(ADMIN));
    expect([...other.querySelectorAll('.highlight-form input[type="checkbox"]')].some((box) => box.checked)).toBe(false);
    window.location.hash = '';
  });

  it('puts the latest clip in evidence, opens a large viewer on tap and moves through the list', async () => {
    const root = await show(page(MEMBER));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.querySelector('.highlight-lead .highlight--featured').textContent).toContain('Gol da fuori area');
    expect(root.querySelectorAll('.highlight-grid .highlight')).toHaveLength(1);

    root.querySelector('.highlight--featured button.highlight__media').click();
    const viewer = document.querySelector('dialog.viewer');
    expect(viewer.querySelector('iframe').getAttribute('src')).toBe('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/preview');
    expect(viewer.querySelector('iframe').getAttribute('sandbox')).not.toContain('allow-top-navigation');
    expect(viewer.textContent).toContain('1 / 2');
    const [prev, next] = [...viewer.querySelectorAll('.viewer__nav button')];
    expect(prev.disabled).toBe(true);
    next.click();
    expect(viewer.querySelector('iframe').getAttribute('src')).toContain('1ZyXwVuTsRqPoNmLk');
    expect(viewer.textContent).toContain('2 / 2');
    expect(next.disabled).toBe(true);
    viewer.querySelector('.viewer__bar button').click();
    expect(document.querySelector('dialog.viewer')).toBeNull();
  });

  it('toggles a reaction and keeps the card and the viewer in sync', async () => {
    const calls = [];
    const supabase = fakeSupabase({ tables: { highlights: clips, profiles: [MEMBER], matches: [match()] } });
    supabase.rpc = (name, args) => { calls.push([name, args]); return Promise.resolve({ data: true, error: null }); };
    const root = await show(highlightsPage({ supabase, profile: MEMBER, refresh() {} }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    const clap = root.querySelector('.highlight--featured .reaction[data-emoji="clap"]');
    expect(clap.getAttribute('aria-pressed')).toBe('false');
    clap.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toContainEqual(['toggle_highlight_reaction', { p_highlight_id: 'h1', p_emoji: 'clap' }]);
    expect(clap.getAttribute('aria-pressed')).toBe('true');
    expect(clap.textContent).toContain('1');

    root.querySelector('.highlight--featured button.highlight__media').click();
    expect(document.querySelector('dialog.viewer .reaction[data-emoji="clap"]').getAttribute('aria-pressed')).toBe('true');
    document.querySelector('dialog.viewer').remove();
  });

  it('shows no featured clip when a filter is active, and lets admins pick the people in the clip by face', async () => {
    const root = await show(page(ADMIN));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.querySelectorAll('.player-pick input[type="checkbox"]').length).toBeGreaterThan(0);
    expect(root.textContent).toContain('Chi è nel video?');

    const select = root.querySelector('select[aria-label="Filtra per giocatore"]');
    select.value = 'u2';
    select.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.querySelector('.highlight-lead')).toBeNull();
    expect(root.querySelectorAll('.highlight-grid .highlight')).toHaveLength(2);
    select.value = '';
    select.dispatchEvent(new Event('change'));
  });
});

describe('player pages', () => {
  const supabase = fakeSupabase({ tables: { profiles: [MEMBER], highlights: clips } });

  it('shows the profile and rating buttons of another player to an admin only', async () => {
    const asAdmin = await show(playerPage({ supabase, profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    expect(linksOf(asAdmin)).toEqual(expect.arrayContaining(['Modifica profilo', 'Modifica valutazioni']));
    const asMember = await show(playerPage({ supabase, profile: player('u5', 'Altro'), params: { id: 'u2' }, refresh() {} }));
    expect(linksOf(asMember)).not.toContain('Modifica profilo');
    expect(linksOf(asMember)).not.toContain('Modifica valutazioni');
  });

  it('lists the players', async () => {
    const root = await show(playersPage({ supabase, profile: ADMIN }));
    expect(root.textContent).toContain('Mario Rossi');
    expect(root.querySelector('.waiting-roster')).toBeNull();
  });

  it('shows the attendance squares on the player page by who really played, not by the survey: green, purple if hurt, grey otherwise', async () => {
    const rows = [
      { id: 'm1', starts_at: '2026-12-01T20:00:00Z', score_a: 2, score_b: 1, mvp_id: 'u2', a: [{ status: 'confirmed' }], t: [{ team: 'A' }], s: [] },
      { id: 'm2', starts_at: '2026-12-08T20:00:00Z', score_a: 0, score_b: 0, mvp_id: null, a: [{ status: 'declined' }], t: [], s: [] },
      { id: 'm3', starts_at: '2026-12-15T20:00:00Z', score_a: 1, score_b: 4, mvp_id: null, a: [{ status: 'maybe' }], t: [{ team: 'B' }], s: [{ injured: true }] },
      { id: 'm4', starts_at: '2026-12-22T20:00:00Z', score_a: 1, score_b: 1, mvp_id: null, a: [], t: [], s: [] },
    ];
    const supabase = fakeSupabase({ tables: { profiles: [MEMBER], matches: rows } });
    const root = await show(playerPage({ supabase, profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    const squares = [...root.querySelectorAll('.presence-grid .presence')];
    expect(squares.map((s) => s.textContent)).toEqual(['1', '2', '3', '4']);
    expect(squares.map((s) => s.className.match(/presence--(played|injured|skipped)/)[1])).toEqual(['played', 'skipped', 'injured', 'skipped']);
    expect(squares[0].classList.contains('presence--mvp')).toBe(true);
    expect(squares[0].getAttribute('href')).toBe('#/matches/m1');
    expect(squares[0].getAttribute('title')).toContain('Ha giocato');
    expect(squares[1].getAttribute('title')).toContain('Non ha giocato');
    expect(squares[1].getAttribute('title')).not.toContain('non aveva risposto');
    expect(squares[3].getAttribute('title')).toContain('non aveva risposto');
    expect(squares[2].getAttribute('title')).toContain('Infortunato');
    expect(root.querySelector('.presences').textContent).toContain('Ha giocato 2 delle ultime 4 partite.');
    expect([...root.querySelectorAll('.presence-legend li')].map((li) => li.textContent.trim())).toEqual(['Ha giocato', 'Infortunato', 'Non ha giocato', '★MVP']);
    expect(root.querySelector('.presences').textContent).not.toMatch(/Forse|Non partecipo/);

    const empty = await show(playerPage({ supabase: fakeSupabase({ tables: { profiles: [MEMBER] } }), profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    expect(empty.textContent).toContain('Ancora nessuna partita giocata.');
  });

  it('arranges the profile card: name and nickname in the head, role and foot as tags, the doti panel only for a rated player (no role pitch)', async () => {
    const flat = Object.fromEntries(['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'stamina', 'vision', 'gk_reflexes', 'gk_positioning', 'gk_handling', 'gk_diving', 'gk_kicking'].map((key) => [key, 64]));
    const rated = fakeSupabase({ tables: { profiles: [{ ...MEMBER, nickname: 'Il Mario', preferred_role: 'DEF', secondary_roles: ['MID'], foot: 'left' }], player_attributes: [{ player_id: 'u2', ...flat, skill_moves: 3, weak_foot: 3, updated_at: '2026-12-10T10:00:00Z' }] } });
    const root = await show(playerPage({ supabase: rated, profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    const card = root.querySelector('.profile-head').closest('.card');
    expect(card.querySelector('.profile-head h1').textContent).toBe('Mario Rossi');
    expect(card.querySelector('.profile-head__nick').textContent).toBe('"Il Mario"');
    expect([...card.querySelectorAll('.profile-tags .chip')].map((c) => c.textContent)).toEqual(['DIF', '+ CEN', 'Piede sinistro']);
    expect(card.querySelector('dl.facts')).toBeNull();
    expect(card.textContent).toContain('Ultima valutazione: 10/12/2026');

    const panel = card.querySelector('.pes');
    expect(panel).not.toBeNull();
    expect(panel.querySelector('.pes__ring').getAttribute('aria-label')).toBe('Overall 64');
    expect(panel.querySelectorAll('.pes__stat')).toHaveLength(8);
    expect(panel.querySelectorAll('.pes__radar polygon').length).toBeGreaterThan(0);
    expect(root.querySelector('.pes__pitch, .pes__zone')).toBeNull();
    expect(root.textContent).not.toContain('Scheda tecnica');

    const unrated = await show(playerPage({ supabase, profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    expect(unrated.querySelector('.pes')).toBeNull();
    expect(unrated.querySelector('.profile-head h1').textContent).toBe('Mario Rossi');
  });

  it('shows apart the colleagues who have not signed in yet; each one opens his champion page', async () => {
    const waiting = [
      { id: 'r1', full_name: 'Anna Bianchi', preferred_role: 'FWD', foot: null, champion_path: null, champion_theme: 'nerazzurro', attributes: null },
      { id: 'r2', full_name: 'Bruno Verdi', preferred_role: 'DEF', foot: 'left', champion_path: null, champion_theme: 'nerazzurro', attributes: null },
    ];
    const supabase = fakeSupabase({ tables: { profiles: [MEMBER] }, rpc: { list_waiting_roster: waiting } });
    const root = await show(playersPage({ supabase, profile: MEMBER }));
    const section = root.querySelector('.waiting-roster');
    expect(section.querySelector('h2').textContent).toBe('🆕 In arrivo (2)');
    expect([...section.querySelectorAll('li strong')].map((s) => s.textContent)).toEqual(['Anna Bianchi', 'Bruno Verdi']);
    expect([...section.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#/waiting/r1', '#/waiting/r2']);
    expect(root.querySelector('h1').textContent).toBe('Giocatori (1)');
    expect(root.querySelectorAll('.member-list--tiles')).toHaveLength(2);

    const page = await show(waitingPage({ supabase, params: { id: 'r2' } }));
    expect(page.querySelector('h1').textContent).toBe('Bruno Verdi');
    expect(page.textContent).toContain('Non ha ancora fatto il primo accesso');
    const gone = await show(waitingPage({ supabase, params: { id: 'zzz' } }));
    expect(gone.textContent).toContain('ha già fatto il primo accesso');
  });

  it('shows a green up arrow, a red down arrow or an equals sign for the Overall trend', async () => {
    const flat = (value) => Object.fromEntries(['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'stamina', 'vision', 'gk_reflexes', 'gk_positioning', 'gk_handling', 'gk_diving', 'gk_kicking'].map((key) => [key, value]));
    const history = [
      { player_id: 'u2', changed_at: '2026-12-01T10:00:00Z', attributes: flat(50) },
      { player_id: 'u2', changed_at: '2026-12-10T10:00:00Z', attributes: flat(53) },
    ];
    const withHistory = (rows) => fakeSupabase({ tables: { profiles: [MEMBER], highlights: clips, attribute_history: rows } });

    const up = await show(playersPage({ supabase: withHistory(history), profile: ADMIN }));
    expect(up.querySelector('.trend--up').textContent).toBe('▲ +3');
    const down = await show(playersPage({ supabase: withHistory([history[1], { ...history[0], attributes: flat(56) }]), profile: ADMIN }));
    expect(down.querySelector('.trend--down').textContent).toBe('▼ −3');
    const same = await show(playersPage({ supabase: withHistory([history[0], { ...history[1], attributes: flat(50) }]), profile: ADMIN }));
    expect(same.querySelector('.trend--same').textContent).toBe('＝');
    const none = await show(playersPage({ supabase, profile: ADMIN }));
    expect(none.querySelector('.trend')).toBeNull();
  });
});

describe('profile editing', () => {
  const inputOf = (root) => root.querySelector('input[type="text"]');

  it('locks the name for members and unlocks it for admins', async () => {
    const member = await show(profilePage({ supabase: fakeSupabase(), profile: MEMBER, refresh() {} }));
    expect(inputOf(member).readOnly).toBe(true);
    const admin = await show(profilePage({ supabase: fakeSupabase(), profile: ADMIN, refresh() {} }));
    expect(inputOf(admin).readOnly).toBe(false);
  });

  it('lets an admin edit another player and refuses everyone else', async () => {
    const supabase = fakeSupabase({ tables: { profiles: [MEMBER] } });
    const admin = await show(playerEditPage({ supabase, profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    expect(inputOf(admin).value).toBe('Mario Rossi');
    expect(inputOf(admin).readOnly).toBe(false);
    const other = await show(playerEditPage({ supabase, profile: MEMBER, params: { id: 'u2' }, refresh() {} }));
    expect(other.textContent).toContain('Solo gli admin');
  });
});

describe('result form', () => {
  const wait = () => new Promise((resolve) => setTimeout(resolve, 0));
  const hours = (n) => new Date(Date.now() + n * 3600e3).toISOString();

  it('records goals, assists and the goals conceded only by who took a turn in goal', async () => {
    const ps = { u2: MEMBER, u3: player('u3', 'Fede Coppola'), u4: player('u4', 'Anna Neri'), u5: player('u5', 'Luca Blu') };
    const rows = [['u2', 'A'], ['u3', 'A'], ['u4', 'B'], ['u5', 'B']];
    const played = match({
      starts_at: hours(-3), ends_at: hours(-2), result_at: hours(-1), ratings_close_at: hours(40), score_a: 2, score_b: 1,
      attendances: rows.map(([id]) => ({ player_id: id, status: 'confirmed', waitlist_pos: null, player: ps[id] })),
      match_teams: rows.map(([id, team], i) => ({ player_id: id, team, slot: i % 2, gk_order: (i % 2) + 1 })),
      match_player_stats: [{ player_id: 'u2', goals: 1, own_goals: 0, assists: 0, conceded: null }],
    });
    const calls = [];
    const supabase = fakeSupabase({ tables: { matches: [played], profiles: Object.values(ps) } });
    const rpc = supabase.rpc;
    supabase.rpc = (name, args) => { calls.push([name, args]); return rpc(name, args); };
    const root = await show(matchResultPage({ supabase, profile: ORGANIZER, params: { id: played.id } }));

    const rowOf = (name) => [...root.querySelectorAll('li.result-row')].find((li) => li.textContent.includes(name));
    const press = (row, label) => row.querySelector(`[aria-label$="${label}"]`).click();
    expect(root.querySelectorAll('.result-row__gk .stepper[hidden]')).toHaveLength(4);

    press(rowOf('Fede'), 'Assist di Fede Coppola: più uno');
    const keeper = rowOf('Luca');
    const box = keeper.querySelector('input[type="checkbox"]');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(keeper.querySelector('.stepper[aria-label^="Gol subiti"]').hidden).toBe(false);
    press(keeper, 'Gol subiti da Luca Blu in porta: più uno');
    const hurt = rowOf('Anna').querySelector('input[aria-label="Anna Neri si è fatto male"]');
    hurt.checked = true;
    hurt.dispatchEvent(new Event('change'));
    expect(root.querySelector('p.notice[role="status"]').hidden).toBe(false);
    expect(root.querySelector('p.notice[role="status"]').textContent).toBe('Mancano i marcatori di 1 gol della Squadra A e 1 gol della Squadra B: quei gol non contano per il Capocannoniere.');
    const originalConfirm = window.confirm;
    window.confirm = vi.fn().mockReturnValue(false);
    root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await wait();
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(calls.some(([n]) => n === 'set_match_result')).toBe(false);

    window.confirm = vi.fn().mockReturnValue(true);
    root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await wait();
    window.confirm = originalConfirm;
    const [name, args] = calls.find(([n]) => n === 'set_match_result');
    expect(name).toBe('set_match_result');
    expect(args.p_stats).toEqual(expect.arrayContaining([
      expect.objectContaining({ player_id: 'u2', goals: 1, assists: 0, conceded: null }),
      expect.objectContaining({ player_id: 'u3', assists: 1, conceded: null }),
      expect.objectContaining({ player_id: 'u5', conceded: 1 }),
      expect.objectContaining({ player_id: 'u4', injured: true, goals: 0 }),
    ]));
    expect(args.p_stats.find((s) => s.player_id === 'u3').injured).toBe(false);
    window.location.hash = '';
  });

  it('shows no warning, and saves without asking, once every goal has its scorer', async () => {
    const ps = { u2: MEMBER, u3: player('u3', 'Fede Coppola'), u4: player('u4', 'Anna Neri'), u5: player('u5', 'Luca Blu') };
    const rows = [['u2', 'A'], ['u3', 'A'], ['u4', 'B'], ['u5', 'B']];
    const played = match({
      starts_at: hours(-3), ends_at: hours(-2), result_at: hours(-1), ratings_close_at: hours(40), score_a: 2, score_b: 0,
      attendances: rows.map(([id]) => ({ player_id: id, status: 'confirmed', waitlist_pos: null, player: ps[id] })),
      match_teams: rows.map(([id, team], i) => ({ player_id: id, team, slot: i % 2, gk_order: (i % 2) + 1 })),
      match_player_stats: [{ player_id: 'u2', goals: 2, own_goals: 0, assists: 0, conceded: null }],
    });
    const calls = [];
    const supabase = fakeSupabase({ tables: { matches: [played], profiles: Object.values(ps) } });
    const rpc = supabase.rpc;
    supabase.rpc = (name, args) => { calls.push(name); return rpc(name, args); };
    const root = await show(matchResultPage({ supabase, profile: ORGANIZER, params: { id: played.id } }));
    expect(root.querySelector('p.notice[role="status"]').hidden).toBe(true);

    const originalConfirm = window.confirm;
    window.confirm = vi.fn();
    root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await wait();
    expect(window.confirm).not.toHaveBeenCalled();
    window.confirm = originalConfirm;
    expect(calls).toContain('set_match_result');
    window.location.hash = '';
  });
});

describe('email notices', () => {
  const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('shows the switch on the profile, on by default, and saves the choice', async () => {
    const calls = [];
    const supabase = fakeSupabase();
    supabase.rpc = (name, args) => { calls.push([name, args]); return Promise.resolve({ data: null, error: null }); };
    const root = await show(profilePage({ supabase, profile: MEMBER, refresh() {} }));
    await wait();
    const toggle = root.querySelector('.email-prefs input[type="checkbox"]');
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(false);

    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));
    await wait();
    expect(calls).toEqual([['set_email_notifications', { p_enabled: false }]]);
    expect(root.querySelector('.email-prefs').textContent).toContain('Avvisi disattivati');
  });

  it('shows the notice switches, the Gmail status and the test button only on the admin page', async () => {
    const optedOut = fakeSupabase({ tables: { email_opt_out: [{ profile_id: 'u2' }] } });
    const root = await show(profilePage({ supabase: optedOut, profile: MEMBER, refresh() {} }));
    await wait();
    expect(root.querySelector('.email-prefs input[type="checkbox"]').checked).toBe(false);

    const admin = await show(adminPage({
      supabase: fakeSupabase({
        rpc: { admin_list_members: members, admin_list_roster: [], my_gmail_grant: { status: 'expired', email: 'g@gmail.com' } },
        tables: { notification_settings: [{ kind: 'result_open', enabled: true }, { kind: 'closed', enabled: false }] },
      }),
      profile: ADMIN, refresh() {},
    }));
    await wait();
    const switches = [...admin.querySelectorAll('.notice-list input[type="checkbox"]')];
    expect(switches.map((box) => box.checked)).toEqual([true, false, false]);
    expect(admin.querySelector('.gmail-status').textContent).toContain('scaduto');
    expect(buttonsOf(admin)).toEqual(expect.arrayContaining(['Rinnova il permesso', '✉️ Invia un\'email di prova a me']));
  });

  it('shows the banner to an admin whose Gmail permission is missing or expired, or with emails waiting, and to nobody else', async () => {
    const admin = (extra) => ({ ...ADMIN, ...extra });
    const supabase = fakeSupabase();
    expect(gmailBanner({ supabase, profile: admin({ gmail_status: 'ok', notices_on: true }) })).toBeNull();
    expect(gmailBanner({ supabase, profile: admin({ gmail_status: 'none', notices_on: false }) })).toBeNull();
    expect(gmailBanner({ supabase, profile: admin({ gmail_status: undefined, notices_on: true }) })).toBeNull();
    expect(gmailBanner({ supabase, profile: { ...MEMBER, gmail_status: 'expired', notices_on: true, pending_emails: 2 } })).toBeNull();

    const missing = gmailBanner({ supabase, profile: admin({ gmail_status: 'none', notices_on: true }) });
    expect(missing.textContent).toContain('Collega il mio Gmail');
    const expired = gmailBanner({ supabase, profile: admin({ gmail_status: 'expired', notices_on: false }) });
    expect(expired.textContent).toContain('scaduto');
    expect(expired.querySelector('button').textContent).toBe('Rinnova il permesso');

    const waitingOk = gmailBanner({ supabase, profile: admin({ gmail_status: 'ok', pending_emails: 2 }) });
    expect(waitingOk.textContent).toContain('2 email non sono partite');
    expect(waitingOk.textContent).toContain('inviala dalla pagina Admin');
    expect(waitingOk.querySelector('button')).toBeNull();
    expect(waitingOk.querySelector('a').getAttribute('href')).toBe('#/admin');
    const waitingExpired = gmailBanner({ supabase, profile: admin({ gmail_status: 'expired', pending_emails: 1 }) });
    expect(waitingExpired.textContent).toContain('1 email non è partita');
    expect(waitingExpired.querySelector('button').textContent).toBe('Rinnova il permesso');
  });

  it('lists the emails waiting for an admin, sends them with their own Gmail or dismisses them', async () => {
    const calls = [];
    const rows = [{ match_id: 'm1', kind: 'closed', created_at: '2026-12-16T10:00:00Z', starts_at: '2026-12-14T17:00:00Z', score_a: 5, score_b: 3 }];
    const supabase = fakeSupabase({ rpc: { admin_list_members: members, admin_list_roster: [], admin_list_pending_notifications: rows } });
    const rpc = supabase.rpc;
    supabase.rpc = (name, args) => { calls.push([name, args]); return rpc(name, args); };
    const refresh = vi.fn();

    const noPermission = await show(adminPage({ supabase, profile: { ...ADMIN, gmail_status: 'expired' }, refresh }));
    await wait();
    const blocked = [...noPermission.querySelectorAll('.pending-email button')];
    expect(noPermission.querySelector('.pending-email').textContent).toContain('Partita chiusa con MVP');
    expect(noPermission.querySelector('.pending-email').textContent).toContain('(5–3)');
    expect(blocked[0].disabled).toBe(true);

    const ready = await show(adminPage({ supabase, profile: { ...ADMIN, gmail_status: 'ok' }, refresh }));
    await wait();
    const [send, skip] = [...ready.querySelectorAll('.pending-email button')];
    expect(send.disabled).toBe(false);
    send.click();
    await wait();
    expect(calls).toContainEqual(['admin_request_notification', { p_kind: 'closed', p_match_id: 'm1' }]);
    skip.disabled = false;
    skip.click();
    await wait();
    expect(calls).toContainEqual(['admin_dismiss_notification', { p_kind: 'closed', p_match_id: 'm1' }]);
  });

  it('lets an admin send the new-match email only after a confirmation, and nobody else sees the button', async () => {
    const calls = [];
    const supabase = fakeSupabase();
    supabase.rpc = (name, args) => { calls.push([name, args]); return Promise.resolve({ data: null, error: null }); };
    const upcoming = match();
    const panel = sharePanel({ match: upcoming, players: [], summary: null, supabase, isAdmin: true });
    const button = [...panel.querySelectorAll('button')].find((b) => b.textContent.includes('Invia l\'email al gruppo'));
    expect(button).toBeDefined();
    expect(sharePanel({ match: upcoming, players: [], summary: null, supabase, isAdmin: false })
      .textContent).not.toContain('Invia l\'email al gruppo');

    const original = window.confirm;
    window.confirm = vi.fn().mockReturnValue(false);
    button.click();
    await wait();
    expect(calls).toEqual([]);
    window.confirm = vi.fn().mockReturnValue(true);
    button.click();
    await wait();
    window.confirm = original;
    expect(calls).toEqual([['admin_request_notification', { p_kind: 'new_match', p_match_id: upcoming.id }]]);
    expect(panel.textContent).toContain('parte tra pochi secondi dal tuo Gmail');
  });

  it('asks an admin to accept the rules once, and enables the button only after the tick', async () => {
    const calls = [];
    const supabase = fakeSupabase();
    supabase.rpc = (name, args) => { calls.push([name, args]); return Promise.resolve({ data: null, error: null }); };
    const refreshed = vi.fn();
    const root = await show(adminWelcomePage({ supabase, profile: ADMIN, refresh: refreshed }));
    expect(root.textContent).toContain('Cosa puoi fare');
    expect(root.textContent).toContain('Le tue responsabilità');
    const button = root.querySelector('button[type="submit"]');
    expect(button.disabled).toBe(true);

    const tick = root.querySelector('input[type="checkbox"]');
    tick.checked = true;
    tick.dispatchEvent(new Event('change'));
    expect(button.disabled).toBe(false);
    root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await wait();
    expect(calls).toEqual([['accept_admin_terms', { p_version: ADMIN_TERMS_VERSION }]]);
    expect(refreshed).toHaveBeenCalled();
    window.location.hash = '';
    await wait();
  });
});

describe('photos', () => {
  const photo = (id, match_id, extra = {}) => ({ id, match_id, created_at: '2026-12-10T10:00:00Z', match: { id: match_id, starts_at: '2026-12-09T20:00:00Z', venue: { name: 'Campo Uno' } }, ...extra });
  const rows = [photo('p1', 'm1'), photo('p2', 'm1'), photo('p3', 'm2', { match: { id: 'm2', starts_at: '2026-12-01T20:00:00Z', venue: { name: 'Campo Due' } } })];
  const withStorage = (supabase, removed = []) => {
    supabase.storage = { from: () => ({
      createSignedUrls: async (paths) => ({ data: paths.map((path) => ({ path, signedUrl: `https://signed.test/${path}` })), error: null }),
      remove: async (paths) => { removed.push(...paths); return { error: null }; },
    }) };
    return supabase;
  };
  const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('groups the photos into one album per match, newest match first, with signed thumbnails', async () => {
    const supabase = withStorage(fakeSupabase({ tables: { match_photos: rows } }));
    const root = await show(photosPage({ supabase, profile: MEMBER, refresh() {} }));
    await wait();
    expect(root.querySelector('h1').textContent).toBe('Foto');
    expect(root.querySelector('.media-tab.is-active').textContent).toContain('Foto');
    const albums = [...root.querySelectorAll('.card')];
    expect(albums).toHaveLength(2);
    expect(albums[0].textContent).toContain('2 foto');
    expect(albums[0].querySelectorAll('.photo-grid__cell')).toHaveLength(2);
    expect(albums[0].querySelector('img').getAttribute('src')).toBe('https://signed.test/m1/p1_t.jpg');
    expect(albums[1].textContent).toContain('Campo Due');
  });

  it('says there are no photos yet, and tells only an admin where to add them', async () => {
    const supabase = withStorage(fakeSupabase());
    expect((await show(photosPage({ supabase, profile: MEMBER, refresh() {} }))).textContent).not.toContain('Aggiungi foto');
    expect((await show(photosPage({ supabase, profile: ADMIN, refresh() {} }))).textContent).toContain('Aggiungi foto');
  });

  it('opens a full-screen viewer with arrows; only an admin can delete', async () => {
    const supabase = withStorage(fakeSupabase());
    const photos = rows.slice(0, 2).map(({ match, ...p }) => p);
    const asMember = photoGallery({ supabase, photos, isAdmin: false, onChange() {} });
    document.body.replaceChildren(asMember);
    asMember.querySelector('.photo-grid__cell').click();
    await wait();
    const viewer = document.querySelector('dialog.lightbox');
    expect(viewer.textContent).toContain('1 / 2');
    expect(viewer.textContent).not.toMatch(/Elimina|Didascalia/);
    expect(viewer.querySelector('img').getAttribute('src')).toBe('https://signed.test/m1/p1.jpg');
    [...viewer.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Foto successiva').click();
    await wait();
    expect(viewer.textContent).toContain('2 / 2');
    expect(viewer.querySelector('img').getAttribute('src')).toBe('https://signed.test/m1/p2.jpg');
    viewer.querySelector('button.btn:not(.lightbox__nav)').click();
    expect(document.querySelector('dialog.lightbox')).toBeNull();

    const asAdmin = photoGallery({ supabase, photos, isAdmin: true, onChange() {} });
    document.body.replaceChildren(asAdmin);
    asAdmin.querySelector('.photo-grid__cell').click();
    await wait();
    expect(document.querySelector('dialog.lightbox').textContent).toMatch(/Elimina/);
    expect(document.querySelector('dialog.lightbox').textContent).not.toMatch(/Didascalia/);
    document.querySelector('dialog.lightbox').remove();
  });

  it('deletes a photo: the row first, then the two files from the archive', async () => {
    const removed = [];
    const supabase = withStorage(fakeSupabase({ rpc: { admin_delete_match_photo: 'm1' } }), removed);
    const calls = [];
    const rpc = supabase.rpc;
    supabase.rpc = (name, args) => { calls.push([name, args]); return rpc(name, args); };
    expect(await deleteMatchPhoto(supabase, { id: 'p1', match_id: 'm1' })).toBeNull();
    expect(calls).toEqual([['admin_delete_match_photo', { p_id: 'p1' }]]);
    expect(removed).toEqual(['m1/p1.jpg', 'm1/p1_t.jpg']);
  });

  it('shows the photos card on a match to members and admins (with the upload form), and never to a viewer', async () => {
    const m = match();
    const base = { tables: { matches: [m], profiles: [MEMBER], match_photos: rows.slice(0, 2) } };
    const asMember = await show(matchDetailPage({ supabase: withStorage(fakeSupabase(base)), profile: MEMBER, params: { id: m.id }, refresh() {} }));
    expect(asMember.textContent).toContain('📸 Foto (2)');
    expect(asMember.textContent).not.toContain('Aggiungi foto');

    const asAdmin = await show(matchDetailPage({ supabase: withStorage(fakeSupabase(base)), profile: ADMIN, params: { id: m.id }, refresh() {} }));
    expect(asAdmin.textContent).toContain('Aggiungi foto');
    expect(asAdmin.querySelector('input[type="file"][accept="image/*"][multiple]')).not.toBeNull();

    const none = await show(matchDetailPage({ supabase: withStorage(fakeSupabase({ tables: { matches: [m], profiles: [MEMBER] } })), profile: MEMBER, params: { id: m.id }, refresh() {} }));
    expect(none.textContent).not.toContain('📸 Foto');

    const viewer = { ...player('v1', 'Zia Pina'), status: 'viewer' };
    const asViewer = await show(matchDetailPage({ supabase: withStorage(fakeSupabase(base)), profile: viewer, params: { id: m.id }, refresh() {} }));
    expect(asViewer.textContent).not.toContain('📸 Foto');
  });
});

describe('matches list and form', () => {
  const MVP = { id: 'u2', full_name: 'Mario Rossi', nickname: null };
  const rows = () => [
    match({ id: 'up', attendances: [{ player_id: 'u3', status: 'confirmed', waitlist_pos: null, player: player('u3', 'Luca Bianchi') }] }),
    closedMatch({ id: 'done', mvp: MVP, mvp_id: 'u2' }),
  ];
  const list = (profile) => matchesPage({ supabase: fakeSupabase({ tables: { matches: rows() } }), profile });

  it('splits the list into Prossime / Passate tabs, with seats and "Rispondi" on the open match and score + MVP on the played one', async () => {
    const root = await show(list(MEMBER));
    const tabs = [...root.querySelectorAll('[role="tab"]')];
    expect(tabs.map((t) => t.textContent)).toEqual(['Prossime2', 'Passate2']);
    const tabBar = root.querySelector('.tabs');
    const upcoming = tabBar.nextElementSibling;
    const past = upcoming.nextElementSibling;
    expect(tabs[0].classList.contains('is-active')).toBe(true);
    expect(upcoming.hidden).toBe(false);
    expect(past.hidden).toBe(true);

    const open = upcoming.querySelector('a[href="#/matches/up"]');
    expect(open.querySelector('.seats__label').textContent).toBe('1/8 confermati');
    expect(open.textContent).toContain('Rispondi');
    const played = upcoming.querySelector('a[href="#/matches/done"]');
    expect(played.querySelector('.seats')).toBeNull();
    expect(played.querySelector('.match-card__score strong').textContent).toBe('3 – 1');
    expect(played.querySelector('.match-card__team--a').classList.contains('is-winner')).toBe(true);
    expect(played.textContent).toContain('🏆 Mario Rossi');
    expect(past.querySelector('.month__title')).not.toBeNull();

    tabs[1].click();
    expect(past.hidden).toBe(false);
    expect(upcoming.hidden).toBe(true);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');

    const viewer = await show(list({ ...MEMBER, status: 'viewer' }));
    expect(viewer.textContent).not.toContain('Rispondi');
  });

  it('shows a live summary in the match form as the date and mode are chosen', async () => {
    const supabase = fakeSupabase({ tables: { venues: [{ id: 'v1', name: 'Campo Prova', address: null, maps_url: null }] } });
    const root = await show(matchFormPage({ supabase, profile: ADMIN, params: {} }));
    const summary = root.querySelector('.form-summary');
    expect(summary.textContent).toContain('Scegli il giorno');

    const starts = root.querySelector('input[type="datetime-local"]');
    starts.value = '2027-03-05T20:30';
    starts.dispatchEvent(new Event('change'));
    const [venue, duration, mode] = root.querySelectorAll('select');
    venue.value = 'v1';
    venue.dispatchEvent(new Event('change'));
    duration.value = '90';
    duration.dispatchEvent(new Event('change'));
    mode.value = '4';
    mode.dispatchEvent(new Event('change'));
    expect([...summary.querySelectorAll('span')].map((s) => s.textContent)).toEqual([
      '📍 Campo Prova', expect.stringMatching(/^🗓️ .*20:30 – 22:00$/), '⚽ 4 vs 4 (8 posti)',
    ]);
    expect([...root.querySelectorAll('fieldset.form-section > legend')].map((l) => l.textContent)).toEqual(['📍 Dove e quando', '👥 Chi gioca', '📝 Qualcosa da sapere?']);
  });
});

describe('adminRatingsPage', () => {
  it('lists the players that still need a base rating', async () => {
    const root = await show(adminRatingsPage({ supabase: fakeSupabase({ tables: { profiles: [MEMBER], player_attributes: [] } }), refresh() {} }));
    expect(root.textContent).toContain('Da valutare (1)');
    expect(buttonsOf(root)).toContain('Compila i vuoti');
  });
});

describe('navigation', () => {
  it('shows an icon and a label for every tab, marks the current page, and adds Admin only for admins', () => {
    const supabase = fakeSupabase();
    const nav = (profile, route) => renderHeader({ supabase, profile: { ...profile, status: 'active' }, route, params: {} }).querySelector('nav');
    const asAdmin = nav(ADMIN, 'matches');
    expect([...asAdmin.querySelectorAll('.nav__label')].map((e) => e.textContent)).toEqual(['Home', 'Partite', 'Highlights', 'Classifiche', 'Giocatori', 'Profilo', 'Admin']);
    expect(asAdmin.querySelectorAll('a > svg.icon')).toHaveLength(7);
    // L'app si chiama CalcettAgic.
    const header = renderHeader({ supabase, profile: { ...ADMIN, status: 'active' }, route: 'home', params: {} });
    expect(header.querySelector('.brand__name').textContent).toBe('CalcettAgic');
    expect(asAdmin.querySelector('[aria-current="page"]').textContent).toBe('Partite');
    expect([...nav(MEMBER, 'home').querySelectorAll('.nav__label')].map((e) => e.textContent)).not.toContain('Admin');
    const viewerNav = renderHeader({ supabase, profile: { ...MEMBER, status: 'viewer' }, route: 'home', params: {} }).querySelector('nav');
    expect([...viewerNav.querySelectorAll('.nav__label')].map((e) => e.textContent)).toEqual(['Home', 'Partite', 'Classifiche', 'Giocatori']);
  });

  it('gives a viewer no sign-up, no create button, no video and no highlights', async () => {
    const viewer = { ...player('v1', 'Zia Pina'), status: 'viewer' };
    const m = match({ match_video: { folder_id: '1AbCdEfGhIjKlMnOp' } });
    const supabase = fakeSupabase({ tables: { matches: [m], profiles: [MEMBER], highlights: clips } });
    const detail = await show(matchDetailPage({ supabase, profile: viewer, params: { id: m.id }, refresh() {} }));
    expect(buttonsOf(detail)).not.toEqual(expect.arrayContaining(['Partecipo']));
    expect(detail.textContent).not.toMatch(/Video|Drive/);
    expect(detail.querySelector('.card--rsvp .rsvp')).toBeNull();

    const list = await show(matchesPage({ supabase, profile: viewer }));
    expect(linksOf(list)).not.toContain('+ Nuova partita');

    const home = await show(homePage({ supabase, profile: viewer, refresh() {} }));
    expect(home.textContent).toContain('Spettatore');
    expect(home.textContent).not.toMatch(/Organizza una partita|Ultimi highlights|Completa il tuo profilo/);
  });
});

describe('campioncini', () => {
  const PATH = '0a1b2c3d-1111-4222-8333-444455556666/0a1b2c3d-1111-4222-8333-444455556667.png';
  const withChampion = { ...MEMBER, champion_path: PATH, champion_theme: 'campo' };
  const URL = `https://abc.supabase.co/storage/v1/object/public/champions/${PATH}`;

  beforeAll(() => vi.stubEnv('VITE_SUPABASE_URL', 'https://abc.supabase.co'));
  afterAll(() => vi.unstubAllEnvs());

  it('shows the champion card on the pitch background on the player page, and the plain card without one', async () => {
    const withIt = await show(playerPage({ supabase: fakeSupabase({ tables: { profiles: [{ ...withChampion, champion_theme: 'rossonero' }] } }), profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    expect(withIt.querySelector('.champion--campo .champion__figure').getAttribute('src')).toBe(URL);
    // La carta tecnica con le caratteristiche resta, sotto.
    expect(withIt.querySelector('.fut-wrap .fut')).not.toBeNull();

    const without = await show(playerPage({ supabase: fakeSupabase({ tables: { profiles: [MEMBER] } }), profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    expect(without.querySelector('.champion')).toBeNull();
    expect(without.querySelector('.fut')).not.toBeNull();
  });

  it('puts a plaster badge on the card of an injured player, in place of the logo, and nowhere else', async () => {
    setInjuredPlayers(['u2']);
    try {
      const hurt = await show(playerPage({ supabase: fakeSupabase({ tables: { profiles: [withChampion] } }), profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
      expect(hurt.querySelector('.champion .injury-badge')).not.toBeNull();
      expect(hurt.querySelector('.champion .champion__logo')).toBeNull();
      expect(hurt.querySelector('.fut .injury-badge')).not.toBeNull();
    } finally {
      setInjuredPlayers([]);
    }
    const fine = await show(playerPage({ supabase: fakeSupabase({ tables: { profiles: [withChampion] } }), profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    expect(fine.querySelector('.injury-badge')).toBeNull();
    expect(fine.querySelector('.champion .champion__logo')).not.toBeNull();
  });

  it('uses the champion face as avatar in lists, and ignores a path that is not valid', async () => {
    const list = await show(playersPage({ supabase: fakeSupabase({ tables: { profiles: [withChampion] } }), profile: ADMIN }));
    expect(list.querySelector('.avatar--champion img').getAttribute('src')).toBe(URL);
    const broken = await show(playersPage({ supabase: fakeSupabase({ tables: { profiles: [{ ...MEMBER, champion_path: 'https://evil.example.com/x.png' }] } }), profile: ADMIN }));
    expect(broken.querySelector('.avatar--champion')).toBeNull();
  });

  it('gives admins the uploader on the edit page and members nothing to change: the background is the pitch for everyone', async () => {
    const supabase = fakeSupabase({ tables: { profiles: [withChampion] } });
    const admin = await show(playerEditPage({ supabase, profile: ADMIN, params: { id: 'u2' }, refresh() {} }));
    expect(buttonsOf(admin)).toEqual(expect.arrayContaining(['Sostituisci', 'Rimuovi']));
    expect(buttonsOf(admin)).not.toEqual(expect.arrayContaining(['Nerazzurro']));
    expect(admin.querySelector('input[type="file"]').getAttribute('accept')).toBe('image/png');

    const member = await show(profilePage({ supabase, profile: withChampion, refresh() {} }));
    expect(buttonsOf(member)).not.toEqual(expect.arrayContaining(['Nerazzurro']));
    expect(member.querySelector('input[type="file"]')).toBeNull();
    expect(buttonsOf(member)).not.toContain('Sostituisci');
    expect(member.textContent).not.toContain('La tua carta');
  });

  it('draws pitch players as the full champion figure, or a dot with the initials without one', async () => {
    const mk = (id, name, extra = {}) => ({ id, name, shortName: name, rated: true, overall: 70, gk: 60, ...extra });
    const a = [mk('p1', 'Fede', { champion_path: PATH, champion_theme: 'campo' }), mk('p2', 'Marco Rossi')];
    const root = document.createElement('div');
    root.append(pitch({ a, b: [mk('p3', 'Luca'), mk('p4', 'Anna')], formationA: '1', formationB: '1' }));
    expect(root.querySelectorAll('.token')).toHaveLength(4);
    expect(root.querySelectorAll('.token__figure')).toHaveLength(1);
    expect(root.querySelector('[title^="Fede"] .token__figure').getAttribute('src')).toBe(URL);
    expect(root.querySelector('[title^="Marco Rossi"] .token__dot').textContent).toBe('MR');
  });

  it('opens the player sheet over the match when a player is tapped on the pitch', async () => {
    const rows = [['u2', 'A'], ['u3', 'A'], ['u4', 'B'], ['u5', 'B']];
    const ps = { u2: MEMBER, u3: player('u3', 'Fede Coppola'), u4: player('u4', 'Anna Neri'), u5: player('u5', 'Luca Blu') };
    const m = match({
      formation_a: '1', formation_b: '1',
      attendances: rows.map(([id]) => ({ player_id: id, status: 'confirmed', waitlist_pos: null, player: ps[id] })),
      match_teams: rows.map(([id, team], i) => ({ player_id: id, team, slot: i % 2, gk_order: i % 2 + 1 })),
    });
    const supabase = fakeSupabase({ tables: { matches: [m], profiles: [ps.u3] }, rpc: { get_match_summary: { closed: true, voters: 0, roster: 0, players: [], feedback: {} } } });
    const root = await show(matchDetailPage({ supabase, profile: MEMBER, params: { id: m.id }, refresh() {} }));

    const tokens = [...root.querySelectorAll('button.token')];
    expect(tokens).toHaveLength(4);
    tokens.find((t) => t.getAttribute('aria-label') === 'Apri la scheda di Fede Coppola').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const sheet = document.querySelector('dialog.sheet');
    expect(sheet).not.toBeNull();
    expect(sheet.textContent).toContain('Statistiche');
    expect(sheet.textContent).not.toContain('← Giocatori');
    sheet.querySelector('button').click();
    expect(document.querySelector('dialog.sheet')).toBeNull();
  });

  describe('MVP vote', () => {
    const rows = [['u2', 'Mario Rossi', 'A'], ['u3', 'Fede Coppola', 'A'], ['u4', 'Anna Neri', 'B'], ['u5', 'Luca Blu', 'B']];
    const profiles = { u2: MEMBER, u3: { ...player('u3', 'Fede Coppola'), champion_path: PATH, champion_theme: 'rossonero' }, u4: player('u4', 'Anna Neri'), u5: player('u5', 'Luca Blu') };
    const votingMatch = match({
      id: 'm7', result_at: new Date(Date.now() - 3600e3).toISOString(), ratings_close_at: new Date(Date.now() + 3600e3 * 40).toISOString(),
      attendances: rows.map(([id]) => ({ player_id: id, status: 'confirmed', waitlist_pos: null, player: profiles[id] })),
      match_teams: rows.map(([id, , team], i) => ({ player_id: id, team, slot: i % 2, gk_order: 1 })),
    });

    it('lists the other players as picture cards plus "Nessuno", and sends the chosen one', async () => {
      const supabase = fakeSupabase({ tables: { matches: [votingMatch] } });
      const calls = [];
      const rpc = supabase.rpc;
      supabase.rpc = (name, args) => { calls.push([name, args]); return rpc(name, args); };
      const root = await show(matchVotePage({ supabase, profile: MEMBER, params: { id: 'm7' } }));

      const tiles = [...root.querySelectorAll('.mvp-tile')];
      expect(tiles.map((t) => t.querySelector('.mvp-tile__name').textContent)).toEqual(['Fede', 'Anna', 'Luca', 'Nessuno']);
      expect(tiles[0].querySelector('.mini__figure').getAttribute('src')).toBe(URL);
      expect(root.querySelector('input[name="mvp"][value="u2"]')).toBeNull();

      const pick = (name, value) => {
        const input = root.querySelector(`input[name="${name}"][value="${value}"]`);
        input.checked = true;
        input.dispatchEvent(new Event('change'));
      };
      pick('mvp', 'u3');
      for (const id of ['u3', 'u4', 'u5']) pick(`vote-${id}`, 7);
      root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      const [, args] = calls.find(([name]) => name === 'submit_ratings');
      expect(args.p_mvp).toBe('u3');
    });

    it('never asks to rate a guest, but lets him be picked as MVP', async () => {
      const guest = { ...player('g1', 'Pino Esterno'), is_guest: true, guest_skill: 6 };
      const withGuest = {
        ...votingMatch,
        attendances: [...votingMatch.attendances, { player_id: 'g1', status: 'confirmed', waitlist_pos: null, player: guest }],
        match_teams: [...votingMatch.match_teams, { player_id: 'g1', team: 'B', slot: 2, gk_order: 3 }],
      };
      const supabase = fakeSupabase({ tables: { matches: [withGuest] } });
      const calls = [];
      const rpc = supabase.rpc;
      supabase.rpc = (name, args) => { calls.push([name, args]); return rpc(name, args); };
      const root = await show(matchVotePage({ supabase, profile: MEMBER, params: { id: 'm7' } }));

      expect(root.querySelector('input[name="mvp"][value="g1"]')).not.toBeNull();
      expect(root.querySelector('input[name="vote-g1"]')).toBeNull();
      expect(root.querySelector('.vote-progress').textContent).toBe('Hai votato 0 giocatori su 3');

      for (const id of ['u3', 'u4', 'u5']) {
        const input = root.querySelector(`input[name="vote-${id}"][value="7"]`);
        input.checked = true;
        input.dispatchEvent(new Event('change'));
      }
      const mvp = root.querySelector('input[name="mvp"][value="g1"]');
      mvp.checked = true;
      mvp.dispatchEvent(new Event('change'));
      root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      const [, args] = calls.find(([name]) => name === 'submit_ratings');
      expect(args.p_mvp).toBe('g1');
      expect(args.p_ratings.map((r) => r.player_id).sort()).toEqual(['u3', 'u4', 'u5']);
    });
  });
});
