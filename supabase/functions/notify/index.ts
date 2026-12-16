// CalcettAgic - Edge Function "notify": invia le email del sito dal Gmail degli admin, con l'API di Gmail.
// Due usi, entrambi con segreti nelle impostazioni della funzione (NON nel sito):
//  1) il database (pg_net) la chiama con l'intestazione x-notify-secret per ogni avviso: lei chiede a Postgres destinatari e testo
//     (notification_payload, riservata al service role), sceglie il primo admin con un permesso Gmail valido e spedisce;
//  2) un admin, dal sito, le consegna il permesso Gmail appena concesso ({ "action": "grant", "refresh_token": ... } con il suo login):
//     la funzione lo verifica con Google, lo cifra (AES-GCM) e lo salva (store_gmail_grant).
// Segreti: NOTIFY_SECRET, GRANT_KEY (32 byte in base64), GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (gli stessi dell'accesso con Google),
//          SITE_URL (SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY ci sono gia').
// In Supabase: disattiva "Enforce JWT Verification" per questa funzione (le due vie si proteggono da sole, vedi sopra).

const TIME = new Intl.DateTimeFormat('it-IT', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome',
});
const when = (iso) => TIME.format(new Date(iso));

// Ore e giorni che mancano a una data, scritti per esteso ("1 g 5 h", "3 h").
export function timeLeft(iso, now = new Date()) {
  const minutes = Math.max(0, Math.round((new Date(iso).getTime() - now.getTime()) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days} g ${hours} h`;
  return hours > 0 ? `${hours} h` : `${minutes} min`;
}

export const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

// Testi scritti dagli utenti (soprannomi, nome e indirizzo del campo): su una riga sola, cosi' non possono aggiungere intestazioni
// all'email; per campo e indirizzo anche senza link, perche' l'email parte dal Gmail di un admin.
export const oneLine = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
export const noLinks = (value) => oneLine(value).replace(/(https?:\/\/|www\.)\S+/gi, '').trim();

// Testo dell'email per tipo di avviso. Come i messaggi WhatsApp del sito: nessun voto singolo, solo cio' che e' pubblico.
export function buildEmail(kind, rawMatch, { siteUrl, senderName = '', now = new Date() }) {
  const match = rawMatch && { ...rawMatch, venue: noLinks(rawMatch.venue), address: noLinks(rawMatch.address), mvp: noLinks(rawMatch.mvp) || null };
  const link = match ? `${siteUrl}#/matches/${match.id}` : `${siteUrl}#/profile`;
  const final = match && `Squadra A ${match.score_a} – ${match.score_b} Squadra B`;
  const lines = {
    new_match: match && {
      subject: `⚽ Nuova partita: ${when(match.starts_at)}`,
      body: [
        'È stata creata una nuova partita!',
        `📅 ${when(match.starts_at)}`,
        match.venue && `📍 ${match.venue}${match.address ? ` – ${match.address}` : ''}`,
        `👥 ${match.players_per_team} contro ${match.players_per_team}`,
        `Conferma la tua presenza entro ${when(match.rsvp_deadline)}.`,
      ],
      cta: 'Conferma la presenza',
    },
    result_open: match && {
      subject: `🏁 Finita! ${match.score_a}–${match.score_b} · vota i compagni`,
      body: [
        `La partita è finita: ${final}.`,
        `Le votazioni sono aperte per ${timeLeft(match.ratings_close_at, now)}: dai un voto ai compagni e scegli l'MVP.`,
      ],
      cta: 'Vota ora',
    },
    reminder: match && {
      subject: '⏰ Ultime ore per votare',
      body: [
        `Mancano ${timeLeft(match.ratings_close_at, now)} alla chiusura delle votazioni e il tuo voto non c'è ancora.`,
        `Hanno votato ${match.voters} su ${match.roster}.`,
      ],
      cta: 'Vota ora',
    },
    closed: match && {
      subject: match.mvp ? `✅ Votazioni chiuse · MVP: ${match.mvp}` : '✅ Votazioni chiuse',
      body: [
        `Votazioni chiuse: ${final}.`,
        match.mvp ? `🏆 MVP: ${match.mvp}` : '🏆 Nessun MVP (voti pari)',
        match.match_quality != null && `📊 Match Quality: ${match.match_quality}`,
        'Le valutazioni dei giocatori sono state aggiornate.',
      ],
      cta: 'Guarda la partita',
    },
    test: {
      subject: '✉️ Email di prova CalcettAgic',
      body: ['Se leggi questo messaggio, gli avvisi via email funzionano.'],
      cta: 'Apri CalcettAgic',
    },
  }[kind];
  if (!lines) return null;
  const body = lines.body.filter(Boolean);
  const from = oneLine(senderName);
  const footer = `${from ? `Inviata da ${from} per CalcettAgic. ` : ''}Non vuoi più ricevere questi avvisi? Disattivali dal tuo profilo: ${siteUrl}#/profile`;
  const greeting = (name) => (oneLine(name) ? `Ciao ${oneLine(name)},` : 'Ciao a tutti,');
  return {
    subject: oneLine(lines.subject),
    text: (name) => [greeting(name), '', ...body, '', `${lines.cta}: ${link}`, '', '— CalcettAgic', footer].join('\n'),
    html: (name) => `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#10141c">
<p>${escapeHtml(greeting(name))}</p>${body.map((line) => `<p style="margin:0 0 8px">${escapeHtml(line)}</p>`).join('')}
<p style="margin:20px 0"><a href="${escapeHtml(link)}" style="background:#24dc83;color:#04210f;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${escapeHtml(lines.cta)}</a></p>
<p style="color:#667;font-size:12px">— CalcettAgic<br>${from ? `Inviata da ${escapeHtml(from)} per CalcettAgic. ` : ''}Non vuoi più ricevere questi avvisi? <a href="${escapeHtml(`${siteUrl}#/profile`)}">Disattivali dal tuo profilo</a>.</p></div>`,
  };
}

// ---------------------------------------------------------------- cifratura del permesso (AES-GCM, chiave nei segreti della funzione)
const bytesToB64 = (bytes) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const b64ToBytes = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
const toB64Url = (bytes) => bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function aesKey(secret) {
  const raw = b64ToBytes(secret || '');
  if (raw.length !== 32) throw new Error('GRANT_KEY deve essere 32 byte in base64');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptToken(secret, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), new TextEncoder().encode(token));
  return `v1.${bytesToB64(iv)}.${bytesToB64(new Uint8Array(data))}`;
}

export async function decryptToken(secret, cipher) {
  const [version, iv, data] = String(cipher).split('.');
  if (version !== 'v1' || !iv || !data) throw new Error('Permesso cifrato non riconosciuto');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(iv) }, await aesKey(secret), b64ToBytes(data));
  return new TextDecoder().decode(plain);
}

// ---------------------------------------------------------------- Gmail
const EMAIL = /^[^\s<>,;"'()[\]\\]+@[^\s<>,;"'()[\]\\]+\.[^\s<>,;"'()[\]\\]+$/;
const word = (text) => `=?UTF-8?B?${bytesToB64(new TextEncoder().encode(oneLine(text)))}?=`;
const wrap = (b64) => b64.match(/.{1,76}/g)?.join('\r\n') ?? '';

// Messaggio MIME (testo + HTML) pronto per l'API di Gmail (base64url). A: il mittente stesso, Bcc: i colleghi (non si vedono tra loro).
export function buildRaw({ fromName, fromEmail, bcc = [], subject, text, html }) {
  const boundary = `calcettagic-${crypto.randomUUID()}`;
  const part = (type, content) => [`--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '',
    wrap(bytesToB64(new TextEncoder().encode(content)))].join('\r\n');
  const message = [
    `From: ${word(fromName || 'CalcettAgic')} <${fromEmail}>`,
    `To: ${fromEmail}`,
    bcc.length ? `Bcc: ${bcc.join(', ')}` : null,
    `Subject: ${word(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    part('text/plain', text),
    part('text/html', html),
    `--${boundary}--`,
    '',
  ].filter((line) => line !== null).join('\r\n');
  return toB64Url(new TextEncoder().encode(message));
}

const form = (values) => new URLSearchParams(values).toString();

// Scambia il permesso conservato con un token di accesso (circa un'ora). expired: Google l'ha revocato o scaduto.
export async function refreshAccess(env, doFetch, refreshToken) {
  const response = await doFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  const data = await response.json().catch(() => ({}));
  if (response.ok && data.access_token) return { ok: true, accessToken: data.access_token, scope: String(data.scope || '') };
  return { ok: false, expired: data.error === 'invalid_grant' };
}

async function sendRaw(doFetch, accessToken, raw) {
  const response = await doFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
  if (response.ok) return { ok: true };
  const data = await response.json().catch(() => ({}));
  const reason = JSON.stringify(data?.error ?? '');
  // Permesso mancante o tolto: si rinnova. Il resto (limiti, rete) e' temporaneo.
  return { ok: false, expired: response.status === 401 || (response.status === 403 && /insufficient|SCOPE_INSUFFICIENT|invalid_grant/i.test(reason)) };
}

// ---------------------------------------------------------------- funzione
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const KINDS = ['new_match', 'result_open', 'reminder', 'closed', 'test'];

// Confronto a tempo costante per il segreto condiviso.
export function sameSecret(given, expected) {
  if (!given || !expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

async function rpc(env, doFetch, name, args) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, ...(key?.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`Database ${name}: ${response.status}`);
  return response.json().catch(() => null);
}

// Un admin consegna il permesso appena concesso: lo si controlla con Google (deve poter inviare), poi si cifra e si salva.
async function grant(req, input, { env, fetch: doFetch }, cors) {
  const bearer = req.headers.get('authorization') || '';
  if (!bearer.startsWith('Bearer ') || typeof input.refresh_token !== 'string' || input.refresh_token.length < 10) {
    return json(400, { error: 'Richiesta non valida' }, cors);
  }
  const who = await doFetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: bearer, apikey: env.SUPABASE_ANON_KEY } });
  if (!who.ok) return json(401, { error: 'Accesso scaduto: esci e rientra' }, cors);
  const user = await who.json();
  if (!user?.id || !user.email || !EMAIL.test(user.email)) return json(400, { error: 'Account senza email' }, cors);

  const access = await refreshAccess(env, doFetch, input.refresh_token);
  if (!access.ok) return json(400, { error: 'Google non ha accettato il permesso: riprova' }, cors);
  if (!access.scope.includes('gmail.send')) return json(400, { error: 'Il permesso di invio email non è stato concesso' }, cors);

  const cipher = await encryptToken(env.GRANT_KEY, input.refresh_token);
  try {
    await rpc(env, doFetch, 'store_gmail_grant', { p_profile: user.id, p_email: user.email, p_cipher: cipher });
  } catch {
    return json(403, { error: 'Solo un admin può collegare il Gmail' }, cors);
  }
  return json(200, { ok: true, email: user.email }, cors);
}

// deps: { env, fetch } iniettabili per i test.
export async function handle(req, deps) {
  const { env, fetch: doFetch } = deps;
  const origin = env.SITE_URL ? new URL(env.SITE_URL).origin : '*';
  const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Metodo non consentito' }, cors);

  let input;
  try {
    input = await req.json();
  } catch {
    return json(400, { error: 'Richiesta non valida' }, cors);
  }
  if (input?.action === 'grant') return grant(req, input, deps, cors);

  if (!sameSecret(req.headers.get('x-notify-secret'), env.NOTIFY_SECRET)) return json(401, { error: 'Non autorizzato' }, cors);
  if (!KINDS.includes(input?.kind)) return json(400, { error: 'Tipo di avviso non valido' }, cors);

  const payload = await rpc(env, doFetch, 'notification_payload', { p_kind: input.kind, p_match_id: input.match_id ?? null, p_profile_id: input.profile_id ?? null })
    .catch(() => null);
  if (!payload) return json(502, { error: 'Database non raggiungibile' }, cors);
  if (payload.skip) return json(200, { sent: 0, skipped: payload.reason }, cors);

  const siteUrl = (env.SITE_URL || '').replace(/\/?$/, '/');
  const recipients = [...new Set(payload.recipients.map((r) => oneLine(r.email).toLowerCase()).filter((e) => EMAIL.test(e)))];
  const grants = await rpc(env, doFetch, 'gmail_grants_for', { p_ids: payload.senders }).catch(() => []);
  const ordered = payload.senders.map((id) => grants.find((g) => g.profile_id === id)).filter(Boolean);
  const isTest = payload.kind === 'test';

  for (const sender of ordered) {
    const fromEmail = oneLine(sender.email).toLowerCase();
    if (!EMAIL.test(fromEmail)) continue;
    const bcc = isTest ? [] : recipients.filter((e) => e !== fromEmail);
    if (!isTest && bcc.length === 0) return json(200, { sent: 0, skipped: 'nessun destinatario' }, cors);
    const email = buildEmail(payload.kind, payload.match, { siteUrl, senderName: sender.name });
    if (!email) return json(400, { error: 'Avviso senza testo' }, cors);

    let access;
    try {
      access = await refreshAccess(env, doFetch, await decryptToken(env.GRANT_KEY, sender.cipher));
    } catch {
      access = { ok: false, expired: false };
    }
    if (!access.ok) {
      if (access.expired) await rpc(env, doFetch, 'mark_gmail_grant', { p_profile: sender.profile_id, p_ok: false }).catch(() => null);
      continue;
    }

    // Un messaggio ogni 90 destinatari in copia nascosta (il limite di Gmail e' 500).
    let sent = 0;
    let lost = false;
    for (let i = 0; i === 0 || i < bcc.length; i += 90) {
      const chunk = bcc.slice(i, i + 90);
      const name = isTest ? sender.name : '';
      const raw = buildRaw({ fromName: sender.name, fromEmail, bcc: chunk, subject: email.subject, text: email.text(name), html: email.html(name) });
      const result = await sendRaw(doFetch, access.accessToken, raw);
      if (result.ok) {
        sent += isTest ? 1 : chunk.length;
      } else {
        if (result.expired) {
          await rpc(env, doFetch, 'mark_gmail_grant', { p_profile: sender.profile_id, p_ok: false }).catch(() => null);
          lost = true;
        }
        break;
      }
    }
    if (sent > 0) {
      await rpc(env, doFetch, 'mark_gmail_grant', { p_profile: sender.profile_id, p_ok: true }).catch(() => null);
      return json(200, { sent, from: sender.profile_id }, cors);
    }
    if (!lost) break;
  }

  // Nessuno e' riuscito a inviare: l'avviso torna da fare (lo riprova il controllo orario), tranne la prova.
  if (!isTest) {
    await rpc(env, doFetch, 'release_notification', { p_kind: payload.kind, p_match_id: input.match_id }).catch(() => null);
  }
  return json(200, { sent: 0, skipped: 'nessun Gmail disponibile per inviare' }, cors);
}

if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve((req) => handle(req, { env: Deno.env.toObject(), fetch }));
}
