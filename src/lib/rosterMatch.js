// Propone a quale collega dell'elenco corrisponde chi chiede l'accesso, usando il nome del suo account Google e la parte
// prima della @ della sua email. E' solo un suggerimento: decide sempre un admin.
const strip = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokensOf = (text) => strip(text).split(/[^a-z]+/).filter((t) => t.length > 0);

// Punteggio 0-100: quanto il nome Google e l'email assomigliano al nome del collega.
export function matchScore(member, entry) {
  const entryTokens = tokensOf(entry.full_name);
  if (entryTokens.length === 0) return { score: 0, reason: null };
  const first = entryTokens[0];
  const last = entryTokens.at(-1);
  const nameTokens = new Set(tokensOf(member.full_name));
  const local = strip(String(member.email ?? '').split('@')[0]);
  const emailTokens = new Set(tokensOf(local));
  const compact = local.replace(/[^a-z]/g, '');

  const allIn = (set) => entryTokens.length >= 2 && entryTokens.every((t) => set.has(t));
  if (allIn(nameTokens)) return { score: 100, reason: 'dal nome del suo account Google' };
  if (entryTokens.length >= 2 && (allIn(emailTokens) || compact.includes(first + last) || compact.includes(last + first))) {
    return { score: 90, reason: 'dalla sua email' };
  }
  if (entryTokens.length >= 2 && last.length >= 4 && (compact === first[0] + last || compact === last + first[0] || compact.startsWith(first[0] + last))) {
    return { score: 65, reason: 'dalla sua email (iniziale e cognome)' };
  }
  if (entryTokens.length === 1 && (nameTokens.has(first) || emailTokens.has(first)) && first.length >= 6) {
    return { score: 60, reason: 'dal suo nome' };
  }
  return { score: last.length >= 4 && nameTokens.has(last) ? 40 : 0, reason: null };
}

// Il miglior abbinamento tra i colleghi disponibili: solo se abbastanza sicuro (>= 60) e senza un secondo molto vicino.
export function suggestEntry(member, entries) {
  const ranked = entries
    .map((entry) => ({ entry, ...matchScore(member, entry) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  const [best, second] = ranked;
  if (!best || best.score < 60) return null;
  if (second && second.score >= best.score - 10) return null;
  return { entry: best.entry, reason: best.reason, score: best.score };
}
