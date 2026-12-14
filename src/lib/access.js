export const ROUTES = ['home', 'admin'];

export function parseRoute(hash) {
  const name = (hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
  return ROUTES.includes(name) ? name : 'home';
}

// Solo UX: la sicurezza reale è nelle policy RLS e nelle RPC del database.
export function resolveView({ session, profile, route }) {
  if (!session) return 'login';
  if (!profile || profile.status === 'pending') return 'pending';
  if (profile.status !== 'active') return 'blocked';
  if (route === 'admin' && profile.app_role !== 'admin') return 'home';
  return route;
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
