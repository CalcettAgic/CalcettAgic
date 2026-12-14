// Composizione squadre: forza, bilanciamento, casuale, assegnazione posti.
// Portiere a turno: nessun ruolo portiere fisso; "Porta" = media delle doti da portiere della squadra.
import { DEFAULT_RATING, hasAttributes, roleRating } from './ratings.js';
import { formationSlots } from './formations.js';

export const SECTORS = ['DEF', 'MID', 'FWD'];
const EXHAUSTIVE_LIMIT = 16;

// Normalizza i dati del giocatore per il calcolo. attrs può mancare (giocatore non valutato).
export function toPlayer({ id, preferred_role: role, secondary_roles: secondary = [], attrs = null, ...rest }) {
  const rated = hasAttributes(attrs);
  const rate = (r) => (rated ? roleRating(attrs, r) : DEFAULT_RATING);
  return {
    ...rest,
    id,
    role: role || null,
    secondary: secondary || [],
    rated,
    overall: rate(role || 'MID'),
    gk: rate('GK'),
    ratings: { DEF: rate('DEF'), MID: rate('MID'), FWD: rate('FWD'), GK: rate('GK') },
  };
}

// Nel calcetto tutti attaccano e difendono: i reparti sono la media della squadra
// nelle doti di attacco, centrocampo e difesa (non la somma per ruolo preferito).
export function teamStrength(team) {
  const size = team.length || 1;
  const mean = (fn) => team.reduce((s, p) => s + fn(p), 0) / size;
  const total = team.reduce((s, p) => s + p.overall, 0);
  return {
    size: team.length,
    total,
    avg: total / size,
    DEF: mean((p) => p.ratings.DEF),
    MID: mean((p) => p.ratings.MID),
    FWD: mean((p) => p.ratings.FWD),
    GK: mean((p) => p.gk),
  };
}

// Costo di squilibrio: più basso = più equilibrato.
export function imbalance(a, b) {
  const sa = teamStrength(a);
  const sb = teamStrength(b);
  const sectors = SECTORS.reduce((s, k) => s + Math.abs(sa[k] - sb[k]), 0);
  return 3 * Math.abs(sa.avg - sb.avg) + sectors + 0.5 * Math.abs(sa.GK - sb.GK);
}

function sizes(n) {
  return [Math.floor(n / 2), Math.ceil(n / 2)];
}

function* combinations(items, k, start = 0, picked = []) {
  if (picked.length === k) {
    yield picked;
    return;
  }
  for (let i = start; i <= items.length - (k - picked.length); i += 1) {
    picked.push(items[i]);
    yield* combinations(items, k, i + 1, picked);
    picked.pop();
  }
}

// locks: { [playerId]: 'A' | 'B' }
function splitByLocks(players, locks) {
  const lockedA = players.filter((p) => locks[p.id] === 'A');
  const lockedB = players.filter((p) => locks[p.id] === 'B');
  const free = players.filter((p) => !locks[p.id]);
  return { lockedA, lockedB, free };
}

function exhaustive(players, locks) {
  const [sizeA, sizeB] = sizes(players.length);
  const { lockedA, lockedB, free } = splitByLocks(players, locks);
  let best = null;
  const options = sizeA === sizeB ? [[sizeA, sizeB]] : [[sizeA, sizeB], [sizeB, sizeA]];
  for (const [targetA] of options) {
    const need = targetA - lockedA.length;
    if (need < 0 || need > free.length) continue;
    // Senza vincoli le squadre sono intercambiabili: fissare il primo giocatore in A dimezza la ricerca.
    const symmetric = !lockedA.length && !lockedB.length && sizeA === sizeB;
    for (const combo of combinations(symmetric ? free.slice(1) : free, symmetric ? need - 1 : need)) {
      const teamA = [...lockedA, ...(symmetric ? [free[0]] : []), ...combo];
      const inA = new Set(teamA);
      const teamB = [...lockedB, ...free.filter((p) => !inA.has(p))];
      if (Math.abs(teamA.length - teamB.length) > 1) continue;
      const cost = imbalance(teamA, teamB);
      if (!best || cost < best.cost) best = { a: [...teamA], b: teamB, cost };
    }
  }
  return best;
}

// Ricerca locale per gruppi grandi: partenza a serpentina, poi scambi finché migliora.
function localSearch(players, locks, rng) {
  const [sizeA, sizeB] = sizes(players.length);
  const { lockedA, lockedB, free } = splitByLocks(players, locks);
  const targetA = lockedA.length > sizeA ? sizeB : sizeA;
  let best = null;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const order = attempt === 0 ? [...free].sort((x, y) => y.overall - x.overall) : shuffle(free, rng);
    let a = [...lockedA];
    let b = [...lockedB];
    // Distribuzione a serpentina rispettando le dimensioni.
    order.forEach((p, i) => {
      const preferA = i % 4 === 0 || i % 4 === 3;
      const toA = a.length < targetA && (preferA || b.length >= players.length - targetA);
      (toA ? a : b).push(p);
    });
    let cost = imbalance(a, b);
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < a.length; i += 1) {
        for (let j = 0; j < b.length; j += 1) {
          if (locks[a[i].id] || locks[b[j].id]) continue;
          const na = [...a];
          const nb = [...b];
          [na[i], nb[j]] = [b[j], a[i]];
          const c = imbalance(na, nb);
          if (c + 1e-9 < cost) {
            a = na;
            b = nb;
            cost = c;
            improved = true;
          }
        }
      }
    }
    if (!best || cost < best.cost) best = { a, b, cost };
  }
  return best;
}

export function balanceTeams(players, { locks = {}, rng = cryptoRandom } = {}) {
  if (players.length < 4) throw new Error('Servono almeno 4 giocatori confermati.');
  const [, sizeB] = sizes(players.length);
  const lockedA = players.filter((p) => locks[p.id] === 'A').length;
  const lockedB = players.filter((p) => locks[p.id] === 'B').length;
  if (lockedA > sizeB || lockedB > sizeB) {
    throw new Error('Troppi giocatori bloccati nella stessa squadra.');
  }
  const result = players.length <= EXHAUSTIVE_LIMIT ? exhaustive(players, locks) : localSearch(players, locks, rng);
  if (!result) throw new Error('Nessuna combinazione possibile con i giocatori bloccati.');
  return result;
}

export function cryptoRandom() {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] / 2 ** 32;
}

export function shuffle(items, rng = cryptoRandom) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function randomTeams(players, { locks = {}, rng = cryptoRandom } = {}) {
  if (players.length < 4) throw new Error('Servono almeno 4 giocatori confermati.');
  const [sizeA, sizeB] = sizes(players.length);
  const { lockedA, lockedB, free } = splitByLocks(players, locks);
  // Con numero dispari la squadra più numerosa è scelta a caso tra le divisioni compatibili con i blocchi.
  const targets = [...new Set([sizeA, sizeB])]
    .filter((t) => lockedA.length <= t && lockedB.length <= players.length - t);
  if (!targets.length) throw new Error('Troppi giocatori bloccati nella stessa squadra.');
  const targetA = targets[Math.floor(rng() * targets.length)];
  const mixed = shuffle(free, rng);
  const need = targetA - lockedA.length;
  return { a: [...lockedA, ...mixed.slice(0, need)], b: [...lockedB, ...mixed.slice(need)] };
}

// Idoneità del giocatore per un settore: preferito 100%, secondario 95%, altrimenti 85%.
function fit(player, sector) {
  if (sector === 'GK') return player.gk;
  const familiar = !player.role ? 0.95 : player.role === sector ? 1 : player.secondary.includes(sector) ? 0.95 : 0.85;
  return player.ratings[sector] * familiar;
}

// Assegnazione ottima giocatori -> posti del modulo (DP su bitmask, max 11 giocatori).
export function assignSlots(team, formation) {
  const slots = formationSlots(formation);
  const n = team.length;
  if (slots.length !== n) throw new Error('Il modulo non corrisponde al numero di giocatori.');
  const size = 1 << n;
  const best = new Float64Array(size).fill(-Infinity);
  const choice = new Int8Array(size).fill(-1);
  best[0] = 0;
  for (let mask = 0; mask < size; mask += 1) {
    if (best[mask] === -Infinity) continue;
    const slot = bitCount(mask);
    if (slot >= n) continue;
    for (let p = 0; p < n; p += 1) {
      if (mask & (1 << p)) continue;
      const next = mask | (1 << p);
      const value = best[mask] + fit(team[p], slots[slot].sector);
      if (value > best[next]) {
        best[next] = value;
        choice[next] = p;
      }
    }
  }
  const result = new Array(n);
  let mask = size - 1;
  for (let slot = n - 1; slot >= 0; slot -= 1) {
    const p = choice[mask];
    result[slot] = team[p];
    mask &= ~(1 << p);
  }
  return result;
}

function bitCount(x) {
  let c = 0;
  for (let v = x; v; v &= v - 1) c += 1;
  return c;
}

// Avvisi per il confronto in tempo reale.
export function balanceWarnings(a, b) {
  const sa = teamStrength(a);
  const sb = teamStrength(b);
  const warnings = [];
  if (Math.abs(sa.size - sb.size) > 1) warnings.push('Le squadre hanno più di un giocatore di differenza.');
  const diff = Math.abs(sa.avg - sb.avg);
  if (diff >= 3) warnings.push(`Overall medio sbilanciato di ${diff.toFixed(1)} punti.`);
  const unrated = [...a, ...b].filter((p) => !p.rated).length;
  if (unrated) warnings.push(`${unrated} giocatori senza valutazione: considerati ${DEFAULT_RATING}.`);
  return warnings;
}
