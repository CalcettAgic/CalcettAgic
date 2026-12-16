import { describe, expect, it, vi } from 'vitest';
import {
  buildEmail, buildRaw, decryptToken, encryptToken, escapeHtml, handle, noLinks, oneLine, sameSecret, timeLeft,
} from '../supabase/functions/notify/index.ts';

const KEY = Buffer.alloc(32, 7).toString('base64');
const ENV = {
  NOTIFY_SECRET: 's3cret', GRANT_KEY: KEY, GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csecret',
  SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x', SUPABASE_ANON_KEY: 'sb_publishable_x',
  SITE_URL: 'https://calcettagic.github.io/CalcettAgic',
};
const MATCH = {
  id: 'm1', starts_at: '2026-12-20T17:30:00Z', rsvp_deadline: '2026-12-19T17:30:00Z', players_per_team: 5, venue: 'Campo <Prova>', address: null,
  score_a: 5, score_b: 3, ratings_close_at: '2026-12-22T19:00:00Z', match_quality: 71, mvp: 'Fede', voters: 4, roster: 10,
};
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
const request = (body, headers = { 'x-notify-secret': 's3cret' }, method = 'POST') =>
  new Request('https://f.test/notify', { method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined });
const decode = (raw) => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

// Finto mondo esterno: database (PostgREST), Google (token) e Gmail.
async function world({ payload, grants, google = () => json(200, { access_token: 'at', scope: 'x gmail.send' }), gmail = () => json(200, {}) }) {
  const sent = [];
  const rpcCalls = [];
  const cipher = await encryptToken(KEY, 'refresh-token-1');
  const doFetch = vi.fn(async (url, options = {}) => {
    if (url.includes('/rpc/')) {
      const name = url.split('/rpc/')[1];
      const args = JSON.parse(options.body);
      rpcCalls.push([name, args]);
      if (name === 'notification_payload') return json(200, payload);
      if (name === 'gmail_grants_for') return json(200, grants.map((g) => ({ cipher, ...g })));
      return json(200, null);
    }
    if (url.includes('oauth2.googleapis.com')) return google(options);
    if (url.includes('gmail.googleapis.com')) {
      sent.push(JSON.parse(options.body).raw);
      return gmail(options);
    }
    if (url.endsWith('/auth/v1/user')) return json(200, { id: 'u1', email: 'admin@gmail.com' });
    return json(404, {});
  });
  return { doFetch, sent, rpcCalls, cipher };
}

const SENDER = { profile_id: 'a1', email: 'Admin@Gmail.com', name: 'Gabri' };
const GROUP = { skip: false, kind: 'closed', match: MATCH, senders: ['a1', 'a2'], recipients: [{ email: 'Anna@x.it', name: 'Anna' }, { email: 'bruno@x.it', name: 'Bruno' }, { email: 'admin@gmail.com', name: 'Gabri' }] };

describe('notify function: access and notices', () => {
  it('refuses calls without the shared secret, with the wrong method or with a bad kind', async () => {
    const w = await world({ payload: {}, grants: [] });
    const deps = { env: ENV, fetch: w.doFetch };
    expect((await handle(request({ kind: 'closed' }, {}), deps)).status).toBe(401);
    expect((await handle(request({ kind: 'closed' }, { 'x-notify-secret': 'sbagliato' }), deps)).status).toBe(401);
    expect((await handle(request(null, {}, 'GET'), deps)).status).toBe(405);
    expect((await handle(request({ kind: 'spam' }), deps)).status).toBe(400);
    expect(w.doFetch).not.toHaveBeenCalled();
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abd', 'abc')).toBe(false);
  });

  it('answers the browser preflight only for the site origin', async () => {
    const response = await handle(new Request('https://f.test/notify', { method: 'OPTIONS' }), { env: ENV, fetch: vi.fn() });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('https://calcettagic.github.io');
  });

  it('sends one email from the first valid sender, with colleagues in blind copy and the sender left out', async () => {
    const w = await world({ payload: GROUP, grants: [SENDER, { profile_id: 'a2', email: 'b@gmail.com', name: 'Fede' }] });
    const response = await handle(request({ kind: 'closed', match_id: 'm1' }), { env: ENV, fetch: w.doFetch });
    expect(await response.json()).toEqual({ sent: 2, from: 'a1' });
    expect(w.sent).toHaveLength(1);
    const mime = decode(w.sent[0]);
    expect(mime).toContain('To: admin@gmail.com');
    expect(mime).toContain('Bcc: anna@x.it, bruno@x.it');
    expect(mime).not.toContain('Bcc: anna@x.it, bruno@x.it, admin');
    expect(mime).toContain('Content-Type: multipart/alternative');
    const refresh = w.doFetch.mock.calls.find(([url]) => url.includes('oauth2'))[1];
    expect(refresh.body).toContain('refresh_token=refresh-token-1');
    expect(w.rpcCalls.map(([name]) => name)).toEqual(['notification_payload', 'gmail_grants_for', 'mark_gmail_grant']);
    expect(w.rpcCalls.at(-1)[1]).toEqual({ p_profile: 'a1', p_ok: true });
  });

  it('skips when the database says so, and when nobody would receive it', async () => {
    const skipped = await world({ payload: { skip: true, reason: 'già inviato' }, grants: [] });
    expect(await (await handle(request({ kind: 'closed', match_id: 'm1' }), { env: ENV, fetch: skipped.doFetch })).json()).toEqual({ sent: 0, skipped: 'già inviato' });
    const alone = await world({ payload: { ...GROUP, recipients: [{ email: 'admin@gmail.com', name: 'G' }] }, grants: [SENDER] });
    expect((await (await handle(request({ kind: 'closed', match_id: 'm1' }), { env: ENV, fetch: alone.doFetch })).json()).skipped).toBe('nessun destinatario');
    expect(alone.sent).toEqual([]);
  });

  it('falls back to the next admin when the first permission expired, marking it expired', async () => {
    let calls = 0;
    const google = () => { calls += 1; return calls === 1 ? json(400, { error: 'invalid_grant' }) : json(200, { access_token: 'at2', scope: 'gmail.send' }); };
    const w = await world({ payload: GROUP, grants: [SENDER, { profile_id: 'a2', email: 'b@gmail.com', name: 'Fede' }], google });
    const response = await handle(request({ kind: 'closed', match_id: 'm1' }), { env: ENV, fetch: w.doFetch });
    expect(await response.json()).toMatchObject({ sent: 3, from: 'a2' });
    expect(w.rpcCalls).toContainEqual(['mark_gmail_grant', { p_profile: 'a1', p_ok: false }]);
    expect(decode(w.sent[0])).toContain('To: b@gmail.com');
  });

  it('puts the notice back when nobody could send it, except for the test email', async () => {
    const google = () => json(400, { error: 'invalid_grant' });
    const w = await world({ payload: GROUP, grants: [SENDER], google });
    const response = await handle(request({ kind: 'closed', match_id: 'm1' }), { env: ENV, fetch: w.doFetch });
    expect(await response.json()).toEqual({ sent: 0, skipped: 'nessun Gmail disponibile per inviare' });
    expect(w.rpcCalls).toContainEqual(['release_notification', { p_kind: 'closed', p_match_id: 'm1' }]);

    const test = await world({ payload: { skip: false, kind: 'test', match: null, senders: ['a1'], recipients: [{ email: 'admin@gmail.com', name: 'Gabri' }] }, grants: [SENDER], google });
    await handle(request({ kind: 'test', profile_id: 'a1' }), { env: ENV, fetch: test.doFetch });
    expect(test.rpcCalls.some(([name]) => name === 'release_notification')).toBe(false);
  });

  it('marks the permission expired when Gmail refuses it, and keeps it when the failure is temporary', async () => {
    const revoked = await world({ payload: GROUP, grants: [SENDER], gmail: () => json(401, { error: { message: 'invalid' } }) });
    await handle(request({ kind: 'closed', match_id: 'm1' }), { env: ENV, fetch: revoked.doFetch });
    expect(revoked.rpcCalls).toContainEqual(['mark_gmail_grant', { p_profile: 'a1', p_ok: false }]);

    const busy = await world({ payload: GROUP, grants: [SENDER], gmail: () => json(429, { error: { message: 'rate' } }) });
    await handle(request({ kind: 'closed', match_id: 'm1' }), { env: ENV, fetch: busy.doFetch });
    expect(busy.rpcCalls.some(([name, args]) => name === 'mark_gmail_grant' && args.p_ok === false)).toBe(false);
    expect(busy.rpcCalls.some(([name]) => name === 'release_notification')).toBe(true);
  });

  it('splits very large groups in several messages of at most 90 recipients', async () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ email: `p${i}@x.it`, name: `P${i}` }));
    const w = await world({ payload: { ...GROUP, recipients: many }, grants: [SENDER] });
    const response = await handle(request({ kind: 'closed', match_id: 'm1' }), { env: ENV, fetch: w.doFetch });
    expect(await response.json()).toMatchObject({ sent: 200 });
    expect(w.sent).toHaveLength(3);
  });
});

describe('notify function: handing over the permission', () => {
  const grantRequest = (token = 'refresh-token-1234', headers = { authorization: 'Bearer user-jwt' }) =>
    request({ action: 'grant', refresh_token: token }, headers);

  it('verifies the permission with Google, encrypts it and stores it for the logged-in admin', async () => {
    const w = await world({ payload: {}, grants: [] });
    const response = await handle(grantRequest(), { env: ENV, fetch: w.doFetch });
    expect(await response.json()).toEqual({ ok: true, email: 'admin@gmail.com' });
    const [, args] = w.rpcCalls.find(([name]) => name === 'store_gmail_grant');
    expect(args.p_profile).toBe('u1');
    expect(args.p_cipher).toMatch(/^v1\./);
    expect(args.p_cipher).not.toContain('refresh-token');
    expect(await decryptToken(KEY, args.p_cipher)).toBe('refresh-token-1234');
  });

  it('refuses without a login, with a permission that cannot send, or with a token Google rejects', async () => {
    const w = await world({ payload: {}, grants: [] });
    expect((await handle(grantRequest('refresh-token-1234', {}), { env: ENV, fetch: w.doFetch })).status).toBe(400);
    expect((await handle(grantRequest('short'), { env: ENV, fetch: w.doFetch })).status).toBe(400);

    const noScope = await world({ payload: {}, grants: [], google: () => json(200, { access_token: 'at', scope: 'openid email' }) });
    expect((await handle(grantRequest(), { env: ENV, fetch: noScope.doFetch })).status).toBe(400);
    const rejected = await world({ payload: {}, grants: [], google: () => json(400, { error: 'invalid_grant' }) });
    expect((await handle(grantRequest(), { env: ENV, fetch: rejected.doFetch })).status).toBe(400);
    expect(rejected.rpcCalls).toEqual([]);
  });

  it('says so when the database refuses because the user is not an admin', async () => {
    const w = await world({ payload: {}, grants: [] });
    const refusing = vi.fn(async (url, options) => (url.includes('/rpc/store_gmail_grant') ? json(403, {}) : w.doFetch(url, options)));
    const response = await handle(grantRequest(), { env: ENV, fetch: refusing });
    expect(response.status).toBe(403);
  });

  it('encrypts differently every time and rejects a wrong key', async () => {
    const a = await encryptToken(KEY, 'x-token-123');
    const b = await encryptToken(KEY, 'x-token-123');
    expect(a).not.toBe(b);
    await expect(decryptToken(Buffer.alloc(32, 9).toString('base64'), a)).rejects.toThrow();
    await expect(encryptToken(Buffer.alloc(8).toString('base64'), 'x')).rejects.toThrow(/32 byte/);
  });
});

describe('email texts', () => {
  const now = new Date('2026-12-21T19:00:00Z');
  const make = (kind, match = MATCH, extra = {}) => buildEmail(kind, match, { siteUrl: 'https://s.test/app/', now, ...extra });

  it('writes the four notices and the test, with the right subject, link and sender', () => {
    expect(make('new_match').subject).toMatch(/^⚽ Nuova partita: /);
    expect(make('result_open').subject).toBe('🏁 Finita! 5–3 · vota i compagni');
    expect(make('result_open').text('')).toContain('Le votazioni sono aperte per 1 g');
    expect(make('reminder').text('')).toContain('Hanno votato 4 su 10.');
    expect(make('closed').text('')).toContain('📊 Match Quality: 71');
    expect(make('closed', { ...MATCH, mvp: null }).subject).toBe('✅ Votazioni chiuse');
    expect(make('closed', { ...MATCH, mvp: null }).text('')).toContain('Nessun MVP');
    expect(make('test', null).text('Gabri')).toContain('https://s.test/app/#/profile');
    expect(make('boh')).toBeNull();
    expect(make('closed').text('')).toContain('Ciao a tutti,');
    expect(make('closed', MATCH, { senderName: 'Gabri' }).text('')).toContain('Inviata da Gabri per CalcettAgic.');
  });

  it('keeps user-written text on one line and without links, so it cannot add headers or phishing links', () => {
    const evil = { ...MATCH, mvp: 'x\r\nReply-To: evil@x.io', venue: 'Campo https://truffa.example.com/login', address: 'Via\nRoma www.truffa.it' };
    expect(make('closed', evil).subject).toBe('✅ Votazioni chiuse · MVP: x Reply-To: evil@x.io');
    const place = make('new_match', evil);
    expect(place.text('')).toContain('📍 Campo – Via Roma');
    expect(place.text('')).not.toContain('truffa');
    expect(noLinks('a https://x.it/b c')).toBe('a  c');
    expect(oneLine('a\r\nb')).toBe('a b');

    const raw = decode(buildRaw({ fromName: 'Mario\r\nBcc: evil@x.io', fromEmail: 'a@gmail.com', bcc: ['b@x.it'], subject: 'Oggetto\r\nX: y', text: 't', html: 'h' }));
    const headers = raw.split('\r\n\r\n')[0];
    expect(headers.split('\r\n').filter((line) => line.startsWith('Bcc:'))).toEqual(['Bcc: b@x.it']);
    expect(headers).not.toMatch(/\nX: y/);
  });

  it('escapes names and places in the HTML version, and writes the time left', () => {
    const html = make('new_match').html('');
    expect(html).toContain('Campo &lt;Prova&gt;');
    expect(escapeHtml(`"&'`)).toBe('&quot;&amp;&#39;');
    expect(timeLeft('2026-12-22T19:00:00Z', now)).toBe('1 g 0 h');
    expect(timeLeft('2026-12-21T22:00:00Z', now)).toBe('3 h');
    expect(timeLeft('2026-12-21T19:20:00Z', now)).toBe('20 min');
  });
});
