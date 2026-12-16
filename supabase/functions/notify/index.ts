// CalcettAgic - Edge Function "notify": invia via Gmail gli avvisi email del sito.
// Il database la chiama (pg_net) con l'intestazione x-notify-secret; lei chiede a Postgres chi avvisare (notification_payload,
// riservata al service role) e manda un messaggio a testa. Segreti da impostare nella funzione:
//   NOTIFY_SECRET, GMAIL_USER, GMAIL_APP_PASSWORD, SITE_URL (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY ci sono gia').
// In Supabase: disattiva "Enforce JWT Verification" per questa funzione (l'accesso e' protetto dal segreto).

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
// all'email; per campo e indirizzo anche senza link, perche' l'email parte dal mittente ufficiale.
export const oneLine = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
export const noLinks = (value) => oneLine(value).replace(/(https?:\/\/|www\.)\S+/gi, '').trim();

// Testo dell'email per tipo di avviso. Come i messaggi WhatsApp del sito: nessun voto singolo, solo cio' che e' pubblico.
export function buildEmail(kind, rawMatch, { siteUrl, now = new Date() }) {
  const match = rawMatch && { ...rawMatch, venue: noLinks(rawMatch.venue), address: noLinks(rawMatch.address), mvp: oneLine(rawMatch.mvp) || null };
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
  const footer = `Non vuoi più ricevere questi avvisi? Disattivali dal tuo profilo: ${siteUrl}#/profile`;
  return {
    subject: lines.subject,
    text: (name) => [`Ciao ${name || ''}`.trim() + ',', '', ...body, '', `${lines.cta}: ${link}`, '', '— CalcettAgic', footer].join('\n'),
    html: (name) => `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#10141c">
<p>Ciao ${escapeHtml(name)},</p>${body.map((line) => `<p style="margin:0 0 8px">${escapeHtml(line)}</p>`).join('')}
<p style="margin:20px 0"><a href="${escapeHtml(link)}" style="background:#24dc83;color:#04210f;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${escapeHtml(lines.cta)}</a></p>
<p style="color:#667;font-size:12px">— CalcettAgic<br>Non vuoi più ricevere questi avvisi? <a href="${escapeHtml(`${siteUrl}#/profile`)}">Disattivali dal tuo profilo</a>.</p></div>`,
  };
}

// Confronto a tempo costante per il segreto condiviso.
export function sameSecret(given, expected) {
  if (!given || !expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const KINDS = ['new_match', 'result_open', 'reminder', 'closed', 'test'];

// deps: { env, fetch, send(messages) } iniettabili per i test.
export async function handle(req, deps) {
  const { env, fetch: doFetch, send } = deps;
  if (req.method !== 'POST') return json(405, { error: 'Metodo non consentito' });
  if (!sameSecret(req.headers.get('x-notify-secret'), env.NOTIFY_SECRET)) return json(401, { error: 'Non autorizzato' });

  let input;
  try {
    input = await req.json();
  } catch {
    return json(400, { error: 'Richiesta non valida' });
  }
  if (!KINDS.includes(input?.kind)) return json(400, { error: 'Tipo di avviso non valido' });

  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { 'Content-Type': 'application/json', apikey: key, ...(key?.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
  const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/notification_payload`, {
    method: 'POST', headers,
    body: JSON.stringify({ p_kind: input.kind, p_match_id: input.match_id ?? null, p_profile_id: input.profile_id ?? null }),
  });
  if (!response.ok) return json(502, { error: `Database: ${response.status}` });
  const payload = await response.json();
  if (payload.skip) return json(200, { sent: 0, skipped: payload.reason });
  if (!payload.recipients.length) return json(200, { sent: 0 });

  const siteUrl = (env.SITE_URL || '').replace(/\/?$/, '/');
  const email = buildEmail(payload.kind, payload.match, { siteUrl });
  if (!email) return json(400, { error: 'Avviso senza testo' });

  const messages = payload.recipients.map((r) => ({
    to: r.email, subject: oneLine(email.subject), text: email.text(oneLine(r.name)), html: email.html(oneLine(r.name)),
  }));
  const failed = await send(messages);
  return json(200, { sent: messages.length - failed.length, failed: failed.length });
}

// Invio con Gmail (SMTP sicuro sulla porta 465). Restituisce gli indirizzi non raggiunti.
async function sendWithGmail(env, messages) {
  const url = 'https://deno.land/x/denomailer@1.6.0/mod.ts';
  const { SMTPClient } = await import(/* @vite-ignore */ url);
  const client = new SMTPClient({
    connection: { hostname: 'smtp.gmail.com', port: 465, tls: true, auth: { username: env.GMAIL_USER, password: env.GMAIL_APP_PASSWORD } },
  });
  const failed = [];
  try {
    for (const message of messages) {
      try {
        await client.send({ from: `CalcettAgic <${env.GMAIL_USER}>`, to: message.to, subject: message.subject, content: message.text, html: message.html });
      } catch (err) {
        console.error('Invio fallito:', err instanceof Error ? err.message : err);
        failed.push(message.to);
      }
    }
  } finally {
    await client.close();
  }
  return failed;
}

if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve((req) => {
    const env = Deno.env.toObject();
    return handle(req, { env, fetch, send: (messages) => sendWithGmail(env, messages) });
  });
}
