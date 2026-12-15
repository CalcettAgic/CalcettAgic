import { championUrl } from './champion.js';
import { formatDateTime, formatTime } from './labels.js';
import { capacity, modeLabel } from './matches.js';
import { matchPhase, timeLeft } from './results.js';
import { initials } from './access.js';

// Locandina della partita come immagine (PNG) da condividere nel gruppo. Si disegna nel browser su una tela: niente server.
// Mostra solo dati che il sito rivela già a tutti i membri.
export const POSTER_SIZE = { width: 1080, height: 1350 };

const WEEKDAY = new Intl.DateTimeFormat('it-IT', { weekday: 'short' });
const MONTH = new Intl.DateTimeFormat('it-IT', { month: 'short' });
const clean = (value) => value.replace('.', '').toUpperCase();
const dateParts = (iso) => {
  const date = new Date(iso);
  return { weekday: clean(WEEKDAY.format(date)), day: String(date.getDate()), month: clean(MONTH.format(date)) };
};

const MAX_SHOWN = 10;
const MAX_SCORERS = 5;

// Dati da disegnare, oppure null se in questa fase non c'è nulla da mostrare (risultato mancante, partita annullata).
export function posterModel({ match, players = [], summary = null, now = new Date() }) {
  const phase = matchPhase(match, now);
  const byId = new Map(players.map((p) => [p.id, p]));
  const asPlayer = (p) => ({ id: p.id, name: p.shortName || p.name || 'Giocatore', championPath: p.champion_path || null });
  const day = new Date(match.starts_at).toISOString().slice(0, 10);

  if (phase === 'upcoming') {
    return {
      kind: 'upcoming', file: `agic-partita-${day}.png`,
      date: dateParts(match.starts_at), time: formatTime(match.starts_at), venue: match.venue?.name || 'Campo',
      mode: `${modeLabel(match.players_per_team)} · ${capacity(match.players_per_team)} posti`,
      deadline: `Conferme entro ${formatDateTime(match.rsvp_deadline)}`,
      total: capacity(match.players_per_team),
      players: players.map(asPlayer),
    };
  }

  if (phase === 'voting' || phase === 'finalized') {
    const teamOf = (id) => (match.match_teams || []).find((t) => t.player_id === id)?.team;
    const scorers = (side) => (match.match_player_stats || [])
      .filter((s) => s.goals > 0 && teamOf(s.player_id) === side)
      .sort((x, y) => y.goals - x.goals)
      .map((s) => `${asPlayer(byId.get(s.player_id) || { id: s.player_id, name: 'Ex membro' }).name}${s.goals > 1 ? ` ×${s.goals}` : ''}`);
    const final = phase === 'finalized';
    const mvp = final && match.mvp_id ? asPlayer(byId.get(match.mvp_id) || { id: match.mvp_id, name: 'Ex membro' }) : null;
    return {
      kind: 'result', final, file: `agic-risultato-${day}.png`,
      date: dateParts(match.starts_at), venue: match.venue?.name || 'Campo',
      scoreA: match.score_a, scoreB: match.score_b,
      scorers: { A: scorers('A').slice(0, MAX_SCORERS), B: scorers('B').slice(0, MAX_SCORERS) },
      voting: final ? null : { left: timeLeft(match.ratings_close_at, now), voted: summary?.voters ?? 0, roster: summary?.roster ?? 0 },
      mvp, quality: final ? match.match_quality : null,
    };
  }

  return null;
}

// ---------------------------------------------------------------- disegno
const W = POSTER_SIZE.width;
const H = POSTER_SIZE.height;
const C = {
  bg: '#070d1a', surface: '#0f1829', border: '#31456d', text: '#ebf1fc', muted: '#9db0cf', green: '#24dc83', blue: '#5aa9ff', gold: '#f5c84c',
};
const DISPLAY = '"Barlow Condensed", "Arial Narrow", system-ui, sans-serif';
const BODY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function text(ctx, value, x, y, {
  size, weight = 800, color = C.text, align = 'left', family = DISPLAY, maxWidth, spacing = 0,
}) {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  // Un nome lungo si rimpicciolisce invece di uscire dal bordo.
  while (maxWidth && s > 14 && ctx.measureText(value).width > maxWidth) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(value, x, y);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function glow(ctx, cx, cy, radius, color) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function background(ctx) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  glow(ctx, 120, -60, 950, 'rgba(36,220,131,0.24)');
  glow(ctx, W + 60, 140, 820, 'rgba(90,169,255,0.17)');
  glow(ctx, W / 2, H + 120, 950, 'rgba(36,220,131,0.13)');
  // Linee di campo appena visibili.
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.58, 250, 0, Math.PI * 2);
  ctx.moveTo(0, H * 0.58);
  ctx.lineTo(W, H * 0.58);
  ctx.stroke();
}

function header(ctx, logo) {
  if (logo) ctx.drawImage(logo, 60, 52, 86, 86);
  text(ctx, 'Calcett', 168, 116, { size: 76, spacing: 1 });
  ctx.font = `800 76px ${DISPLAY}`;
  const calcett = ctx.measureText('Calcett').width + 1;
  text(ctx, 'Agic', 168 + calcett, 116, { size: 76, color: C.green, spacing: 1 });
}

function footer(ctx, address) {
  text(ctx, address, W / 2, 1312, { size: 34, weight: 700, color: C.muted, align: 'center', family: BODY, spacing: 1 });
}

// Figura intera dentro il riquadro, appoggiata in basso e centrata, con un'ombra morbida.
function figure(ctx, img, x, y, w, h) {
  const s = Math.min(w / img.width, h / img.height);
  const dw = img.width * s;
  const dh = img.height * s;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(img, x + (w - dw) / 2, y + h - dh, dw, dh);
  ctx.restore();
}

function badge(ctx, label, cx, bottom, size, color) {
  const d = Math.min(size * 0.62, 150);
  ctx.beginPath();
  ctx.arc(cx, bottom - d / 2, d / 2, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  text(ctx, label, cx, bottom - d / 2 + d * 0.17, { size: d * 0.46, color: '#0b1220', align: 'center' });
}

function drawUpcoming(ctx, model, images, logo, address) {
  header(ctx, logo);
  text(ctx, 'NUOVA PARTITA', W / 2, 232, { size: 46, color: C.green, align: 'center', spacing: 10 });
  text(ctx, `${model.date.weekday} ${model.date.day} ${model.date.month}`, W / 2, 420, { size: 230, align: 'center', maxWidth: W - 120 });
  text(ctx, `ORE ${model.time}`, W / 2, 540, { size: 130, color: C.green, align: 'center' });
  text(ctx, model.venue.toUpperCase(), W / 2, 625, { size: 58, align: 'center', maxWidth: W - 140, spacing: 2 });
  text(ctx, model.mode, W / 2, 680, { size: 40, weight: 700, color: C.muted, align: 'center', family: BODY });
  text(ctx, model.deadline, W / 2, 730, { size: 34, weight: 600, color: C.muted, align: 'center', family: BODY });

  const shown = model.players.slice(0, MAX_SHOWN);
  const extra = model.players.length - shown.length;
  text(ctx, `CONFERMATI ${model.players.length}/${model.total}${extra > 0 ? ` · +${extra}` : ''}`, W / 2, 800, { size: 46, weight: 700, align: 'center', spacing: 6 });

  if (shown.length === 0) {
    text(ctx, 'Sii il primo a confermare!', W / 2, 1010, { size: 52, weight: 700, color: C.muted, align: 'center', family: BODY });
    return footer(ctx, address);
  }
  const perRow = 5;
  const rows = Math.ceil(shown.length / perRow);
  const figH = rows === 1 ? 330 : 168;
  const cellW = (W - 80) / perRow;
  const top = rows === 1 ? 900 : 826;
  shown.forEach((p, i) => {
    const row = Math.floor(i / perRow);
    const inRow = row === rows - 1 ? shown.length - row * perRow : perRow;
    const col = i % perRow;
    const cx = W / 2 + (col - (inRow - 1) / 2) * cellW;
    const y = top + row * (figH + 50);
    const img = images.get(p.championPath);
    if (img) figure(ctx, img, cx - cellW / 2 + 6, y, cellW - 12, figH);
    else badge(ctx, initials(p.name), cx, y + figH, figH, C.green);
    text(ctx, p.name.toUpperCase(), cx, y + figH + 36, { size: 34, weight: 700, align: 'center', maxWidth: cellW - 14 });
  });
  return footer(ctx, address);
}

function drawResult(ctx, model, images, logo, address) {
  header(ctx, logo);
  text(ctx, model.final ? 'RISULTATO FINALE' : 'FINITA!', W / 2, 222, { size: 46, color: C.green, align: 'center', spacing: 10 });
  text(ctx, `${model.date.weekday} ${model.date.day} ${model.date.month} · ${model.venue}`.toUpperCase(), W / 2, 276, {
    size: 36, weight: 700, color: C.muted, align: 'center', spacing: 2, maxWidth: W - 140,
  });

  text(ctx, 'SQUADRA A', 270, 372, { size: 50, color: C.green, align: 'center', spacing: 4 });
  text(ctx, 'SQUADRA B', 810, 372, { size: 50, color: C.blue, align: 'center', spacing: 4 });
  const winner = model.scoreA > model.scoreB ? 'A' : model.scoreB > model.scoreA ? 'B' : null;
  const pick = (side, color) => (winner === side || winner === null ? color : 'rgba(235,241,252,0.55)');
  text(ctx, String(model.scoreA), 478, 622, { size: 330, color: pick('A', C.green), align: 'right' });
  text(ctx, '–', 540, 592, { size: 200, color: C.muted, align: 'center' });
  text(ctx, String(model.scoreB), 602, 622, { size: 330, color: pick('B', C.blue), align: 'left' });

  ['A', 'B'].forEach((side) => {
    model.scorers[side].forEach((line, i) => {
      text(ctx, `⚽ ${line}`, side === 'A' ? 270 : 810, 698 + i * 44, { size: 38, weight: 700, align: 'center', family: BODY, maxWidth: 480 });
    });
  });

  const top = 920;
  if (model.voting) {
    roundRect(ctx, 60, top, W - 120, 300, 36);
    ctx.fillStyle = C.surface;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = C.border;
    ctx.stroke();
    text(ctx, 'VOTAZIONI APERTE', W / 2, top + 105, { size: 96, color: C.green, align: 'center', spacing: 3 });
    text(ctx, `Chiusura tra ${model.voting.left}`, W / 2, top + 175, { size: 48, weight: 700, align: 'center', family: BODY });
    text(ctx, `Hanno votato ${model.voting.voted} su ${model.voting.roster} · vota i compagni e scegli l'MVP`, W / 2, top + 235, { size: 34, weight: 600, color: C.muted, align: 'center', family: BODY, maxWidth: W - 160 });
    return footer(ctx, address);
  }

  if (model.mvp) {
    glow(ctx, 300, top + 160, 330, 'rgba(245,200,76,0.30)');
    const img = images.get(model.mvp.championPath);
    if (img) figure(ctx, img, 90, top - 30, 420, 370);
    else badge(ctx, initials(model.mvp.name), 300, top + 340, 420, C.gold);
    text(ctx, 'MVP DELLA PARTITA', 560, top + 70, { size: 40, color: C.gold, spacing: 6 });
    text(ctx, model.mvp.name.toUpperCase(), 560, top + 190, { size: 128, maxWidth: W - 600 });
    if (model.quality != null) text(ctx, `Match Quality ${model.quality}`, 560, top + 255, { size: 40, weight: 700, color: C.muted, family: BODY });
  } else {
    roundRect(ctx, 60, top, W - 120, 260, 36);
    ctx.fillStyle = C.surface;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = C.border;
    ctx.stroke();
    text(ctx, 'NESSUN MVP', W / 2, top + 125, { size: 110, color: C.gold, align: 'center', spacing: 3 });
    text(ctx, 'Voti pari: nessuno è stato eletto', W / 2, top + 195, { size: 40, weight: 600, color: C.muted, align: 'center', family: BODY });
  }
  return footer(ctx, address);
}

export function drawPoster(ctx, model, images = new Map(), logo = null, address = '') {
  background(ctx);
  if (model.kind === 'upcoming') drawUpcoming(ctx, model, images, logo, address);
  else drawResult(ctx, model, images, logo, address);
}

// ---------------------------------------------------------------- creazione dell'immagine
export function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function ensureFonts() {
  if (!document.fonts) return;
  await Promise.all([700, 800].map((weight) => document.fonts.load(`${weight} 100px "Barlow Condensed"`).catch(() => null)));
}

const championPathsOf = (model) => [...new Set([
  ...(model.players || []).map((p) => p.championPath),
  model.mvp?.championPath,
].filter(Boolean))];

// withPhotos false: disegna senza i campioncini (serve come ripiego se il browser non permette di leggerli).
export async function renderPoster(model, { load = loadImage, withPhotos = true, logoUrl, address } = {}) {
  await ensureFonts();
  const images = new Map();
  if (withPhotos) {
    await Promise.all(championPathsOf(model).map(async (path) => {
      const url = championUrl(path);
      if (url) images.set(path, await load(url));
    }));
  }
  const logo = await load(logoUrl || `${import.meta.env?.BASE_URL ?? './'}favicon.png`);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Il browser non riesce a disegnare l\'immagine.');
  drawPoster(ctx, model, images, logo, address ?? `${window.location.host}${window.location.pathname}`.replace(/\/$/, ''));
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Non sono riuscito a creare l\'immagine.');
  return blob;
}
