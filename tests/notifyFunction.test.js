import { describe, expect, it, vi } from 'vitest';
import { buildEmail, escapeHtml, handle, noLinks, sameSecret, timeLeft } from '../supabase/functions/notify/index.ts';

const ENV = { NOTIFY_SECRET: 's3cret', SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x', SITE_URL: 'https://calcettagic.github.io/CalcettAgic' };
const MATCH = {
  id: 'm1', starts_at: '2026-12-20T17:30:00Z', rsvp_deadline: '2026-12-19T17:30:00Z', players_per_team: 5, venue: 'Campo <Prova>', address: null,
  score_a: 5, score_b: 3, ratings_close_at: '2026-12-22T19:00:00Z', match_quality: 71, mvp: 'Fede', voters: 4, roster: 10,
};
const request = (body, headers = { 'x-notify-secret': 's3cret' }, method = 'POST') =>
  new Request('https://f.test/notify', { method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined });

function deps(payload, { ok = true } = {}) {
  const sent = [];
  const doFetch = vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => payload }));
  return { env: ENV, fetch: doFetch, send: async (messages) => { sent.push(...messages); return []; }, sent, doFetch };
}

describe('notify function', () => {
  it('refuses calls without the shared secret, with the wrong method or with a bad kind', async () => {
    const d = deps({});
    expect((await handle(request({ kind: 'closed' }, {}), d)).status).toBe(401);
    expect((await handle(request({ kind: 'closed' }, { 'x-notify-secret': 'sbagliato' }), d)).status).toBe(401);
    expect((await handle(request(null, { 'x-notify-secret': 's3cret' }, 'GET'), d)).status).toBe(405);
    expect((await handle(request({ kind: 'spam' }), d)).status).toBe(400);
    expect(d.doFetch).not.toHaveBeenCalled();
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abd', 'abc')).toBe(false);
    expect(sameSecret(undefined, 'abc')).toBe(false);
  });

  it('asks the database for recipients and sends one email each, skipping already sent notices', async () => {
    const d = deps({ skip: false, kind: 'closed', match: MATCH, recipients: [{ email: 'a@x.it', name: 'Anna' }, { email: 'b@x.it', name: 'Bruno' }] });
    const response = await handle(request({ kind: 'closed', match_id: 'm1' }), d);
    expect(await response.json()).toEqual({ sent: 2, failed: 0 });
    const [url, options] = d.doFetch.mock.calls[0];
    expect(url).toBe('https://p.supabase.co/rest/v1/rpc/notification_payload');
    expect(JSON.parse(options.body)).toEqual({ p_kind: 'closed', p_match_id: 'm1', p_profile_id: null });
    expect(options.headers.Authorization).toBeUndefined();
    expect(d.sent.map((m) => m.to)).toEqual(['a@x.it', 'b@x.it']);
    expect(d.sent[0].subject).toContain('MVP: Fede');
    expect(d.sent[0].text).toContain('Ciao Anna,');
    expect(d.sent[0].text).toContain('https://calcettagic.github.io/CalcettAgic/#/matches/m1');

    const skipped = deps({ skip: true, reason: 'già inviato' });
    expect(await (await handle(request({ kind: 'closed', match_id: 'm1' }), skipped)).json()).toEqual({ sent: 0, skipped: 'già inviato' });
    expect(skipped.sent).toEqual([]);
    expect((await handle(request({ kind: 'closed', match_id: 'm1' }), deps({}, { ok: false }))).status).toBe(502);
  });
  it('keeps user-written text on one line and without links, so it cannot add headers or phishing links', async () => {
    const evil = { ...MATCH, mvp: 'x\r\nReply-To: evil@x.io', venue: 'Campo https://truffa.example.com/login', address: 'Via\nRoma www.truffa.it' };
    const d = deps({ skip: false, kind: 'closed', match: evil, recipients: [{ email: 'a@x.it', name: 'An\r\nna' }] });
    await handle(request({ kind: 'closed', match_id: 'm1' }), d);
    expect(d.sent[0].subject).not.toMatch(/[\r\n]/);
    expect(d.sent[0].subject).toBe('✅ Votazioni chiuse · MVP: x Reply-To: evil@x.io');
    expect(d.sent[0].text.split('\n')[0]).toBe('Ciao An na,');

    const place = buildEmail('new_match', evil, { siteUrl: 'https://s.test/' });
    expect(place.text('Anna')).toContain('📍 Campo – Via Roma');
    expect(place.text('Anna')).not.toContain('truffa');
    expect(noLinks('a https://x.it/b c')).toBe('a  c');
  });
});

describe('email texts', () => {
  const now = new Date('2026-12-21T19:00:00Z');
  const make = (kind, match = MATCH) => buildEmail(kind, match, { siteUrl: 'https://s.test/app/', now });

  it('writes the four notices and the test, with the right subject and link', () => {
    expect(make('new_match').subject).toMatch(/^⚽ Nuova partita: /);
    expect(make('result_open').subject).toBe('🏁 Finita! 5–3 · vota i compagni');
    expect(make('result_open').text('Anna')).toContain('Le votazioni sono aperte per 1 g');
    expect(make('reminder').text('Anna')).toContain('Hanno votato 4 su 10.');
    expect(make('closed').text('Anna')).toContain('📊 Match Quality: 71');
    expect(make('closed', { ...MATCH, mvp: null }).subject).toBe('✅ Votazioni chiuse');
    expect(make('closed', { ...MATCH, mvp: null }).text('Anna')).toContain('Nessun MVP');
    expect(make('test', null).text('Anna')).toContain('https://s.test/app/#/profile');
    expect(make('boh')).toBeNull();
    expect(make('closed').text('Anna')).toContain('Disattivali dal tuo profilo');
  });

  it('escapes names and places in the HTML version', () => {
    const html = make('new_match').html('<b>Anna</b>');
    expect(html).toContain('Campo &lt;Prova&gt;');
    expect(html).toContain('&lt;b&gt;Anna&lt;/b&gt;');
    expect(html).not.toContain('<b>Anna</b>');
    expect(escapeHtml(`"&'`)).toBe('&quot;&amp;&#39;');
  });

  it('writes the time left in days and hours', () => {
    expect(timeLeft('2026-12-22T19:00:00Z', now)).toBe('1 g 0 h');
    expect(timeLeft('2026-12-21T22:00:00Z', now)).toBe('3 h');
    expect(timeLeft('2026-12-21T19:20:00Z', now)).toBe('20 min');
    expect(timeLeft('2026-12-20T19:00:00Z', now)).toBe('0 min');
  });
});
