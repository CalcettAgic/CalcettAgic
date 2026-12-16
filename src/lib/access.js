import { ADMIN_TERMS_VERSION } from './adminTerms.js';

const UUID = '([0-9a-f-]{36})';

const ROUTES = [
  [/^(home)?$/, 'home'],
  [/^matches$/, 'matches'],
  [/^matches\/new$/, 'match-new'],
  [new RegExp(`^matches/${UUID}$`), 'match'],
  [new RegExp(`^matches/${UUID}/edit$`), 'match-edit'],
  [new RegExp(`^matches/${UUID}/teams$`), 'match-teams'],
  [new RegExp(`^matches/${UUID}/result$`), 'match-result'],
  [new RegExp(`^matches/${UUID}/vote$`), 'match-vote'],
  [/^players$/, 'players'],
  [/^leaderboards$/, 'leaderboards'],
  [/^highlights$/, 'highlights'],
  [/^photos$/, 'photos'],
  [new RegExp(`^players/${UUID}$`), 'player'],
  [new RegExp(`^waiting/${UUID}$`), 'waiting'],
  [new RegExp(`^players/${UUID}/ratings$`), 'player-ratings'],
  [new RegExp(`^players/${UUID}/edit$`), 'player-edit'],
  [/^profile$/, 'profile'],
  [/^admin$/, 'admin'],
  [/^admin\/ratings$/, 'admin-ratings'],
  [new RegExp(`^admin/roster/${UUID}/ratings$`), 'roster-ratings'],
];

// Pagine di sola lettura che vede uno spettatore (gli stessi nomi di ROUTES).
const VIEWER_ROUTES = new Set(['home', 'matches', 'match', 'leaderboards', 'players', 'player', 'waiting']);

export function parseRoute(hash) {
  const path = (hash || '').replace(/^#\/?/, '').split('?')[0].replace(/\/$/, '');
  for (const [pattern, name] of ROUTES) {
    const match = path.match(pattern);
    if (match) return { name, id: name === 'home' ? null : match[1] || null };
  }
  return { name: 'home', id: null };
}

// Solo UX: la sicurezza reale è nelle policy RLS e nelle RPC del database.
export function resolveView({ session, profile, route }) {
  if (!session) return 'login';
  if (!profile || profile.status === 'pending') return 'pending';
  // Lo spettatore (approvato da un admin) guarda soltanto: partite, classifiche e giocatori. Il resto lo rimanda alla home.
  if (profile.status === 'viewer') return VIEWER_ROUTES.has(route.name) ? route.name : 'home';
  if (profile.status !== 'active') return 'blocked';
  // Un admin che non ha ancora accettato la versione attuale delle regole vede solo quella schermata (undefined = non si sa: non blocca).
  if (profile.app_role === 'admin' && profile.admin_terms_version != null && profile.admin_terms_version < ADMIN_TERMS_VERSION) return 'admin-welcome';
  if (route.name === 'admin' && profile.app_role !== 'admin') return 'home';
  if (route.name === 'admin-ratings' && profile.app_role !== 'admin') return 'home';
  if (route.name === 'roster-ratings' && profile.app_role !== 'admin') return 'home';
  if (route.name === 'player-ratings' && profile.app_role !== 'admin') return 'player';
  if (route.name === 'player-edit' && profile.app_role !== 'admin') return 'player';
  return route.name;
}

export function safeAvatarUrl(url) {
  try {
    const parsed = new URL(url);
    const isGoogle = parsed.hostname.endsWith('.googleusercontent.com');
    return parsed.protocol === 'https:' && isGoogle ? parsed.href : null;
  } catch {
    return null;
  }
}

export function initials(name) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts.at(-1)[0] : (parts[0] || '?').slice(0, 2);
  return letters.toUpperCase();
}
