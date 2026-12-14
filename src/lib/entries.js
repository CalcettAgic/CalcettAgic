import { getAttributeExtremes, getLeaderboard, listAttributes, listPlayers } from './api.js';
import { buildEntries } from './stats.js';

// Giocatori attivi con statistiche, Overall e miglioramento: base di classifiche e dashboard.
// withImprovement = false evita la lettura delle fotografie quando "Più migliorato" non serve (home).
export async function loadEntries(supabase, { withImprovement = true } = {}) {
  const [profiles, statsRows, attributes, extremes] = await Promise.all([
    listPlayers(supabase), getLeaderboard(supabase), listAttributes(supabase),
    withImprovement ? getAttributeExtremes(supabase) : Promise.resolve({}),
  ]);
  return buildEntries({ profiles, statsRows, attributes, extremes });
}
