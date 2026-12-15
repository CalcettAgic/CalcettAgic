// Finto client Supabase per provare le pagine senza rete: le tabelle restituiscono righe fisse, le rpc dati fissi.
// Non simula i filtri: serve a verificare che la pagina si costruisca e mostri i controlli giusti, non la logica del database.
export function fakeSupabase({ tables = {}, rpc = {} } = {}) {
  const query = (rows) => {
    const q = {};
    for (const method of ['select', 'eq', 'neq', 'in', 'is', 'not', 'or', 'lt', 'lte', 'gt', 'gte', 'order', 'range', 'limit', 'filter']) {
      q[method] = () => q;
    }
    q.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null });
    q.single = q.maybeSingle;
    q.then = (resolve, reject) => Promise.resolve({ data: rows, error: null }).then(resolve, reject);
    return q;
  };
  return {
    from: (table) => query(tables[table] ?? []),
    rpc: (name) => Promise.resolve({ data: rpc[name] ?? [], error: null }),
    auth: { signOut: () => Promise.resolve({ error: null }) },
  };
}

const hours = (n) => new Date(Date.now() + n * 3600e3).toISOString();

export const player = (id, name, extra = {}) => ({
  id, full_name: name, nickname: null, tagline: null, avatar_url: null, preferred_role: 'MID', secondary_roles: [], foot: 'right',
  app_role: 'user', status: 'active', ...extra,
});

export function match(extra = {}) {
  return {
    id: 'm1', starts_at: hours(48), ends_at: hours(49), rsvp_deadline: hours(24), players_per_team: 4, notes: null, status: 'scheduled',
    created_by: 'u1', result_at: null, finalized_at: null, ratings_close_at: null, mvp_id: null, match_quality: null,
    video_folder_id: null, score_a: null, score_b: null, formation_a: null, formation_b: null, teams_updated_at: null,
    venue: { id: 'v1', name: 'Campo Prova', address: null, maps_url: null }, creator: player('u1', 'Organizzatore'), mvp: null,
    attendances: [{ player_id: 'u2', status: 'confirmed', waitlist_pos: null, player: player('u2', 'Mario Rossi') }],
    match_teams: [], match_player_stats: [],
    ...extra,
  };
}

export const closedMatch = (extra = {}) => match({
  starts_at: hours(-72), ends_at: hours(-71), rsvp_deadline: hours(-96), result_at: hours(-70), ratings_close_at: hours(-22),
  finalized_at: hours(-20), score_a: 3, score_b: 1, match_quality: 70, ...extra,
});

export const buttonsOf = (root) => [...root.querySelectorAll('button')].map((b) => b.textContent.trim());
export const linksOf = (root) => [...root.querySelectorAll('a')].map((a) => a.textContent.trim());
