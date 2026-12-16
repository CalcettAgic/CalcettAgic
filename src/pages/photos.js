import { h } from '../lib/dom.js';
import { listRecentPhotos } from '../lib/api.js';
import { formatDateTime } from '../lib/labels.js';
import { mediaTabs } from '../components/mediaTabs.js';
import { photoGallery } from '../components/photoGallery.js';

const PREVIEW = 8;

// Pagina Foto: un album per partita (le più recenti per prime) con un'anteprima; il resto sta nella pagina della partita.
export async function photosPage({ supabase, profile, refresh }) {
  const photos = await listRecentPhotos(supabase, 200);
  const albums = new Map();
  for (const photo of photos) {
    if (!albums.has(photo.match_id)) albums.set(photo.match_id, { match: photo.match, items: [] });
    albums.get(photo.match_id).items.push(photo);
  }
  const ordered = [...albums.entries()]
    .sort(([, a], [, b]) => new Date(b.match?.starts_at || 0) - new Date(a.match?.starts_at || 0));

  return h('section', { class: 'stack' },
    h('h1', {}, 'Foto'),
    mediaTabs('photos'),
    h('p', { class: 'muted small' }, 'Le foto delle partite, un album per partita. Tocca una foto per vederla in grande.'),
    ordered.length === 0
      ? h('div', { class: 'card' },
        h('p', { class: 'muted' }, 'Ancora nessuna foto.'),
        profile.app_role === 'admin' && h('p', { class: 'muted small' }, 'Le carichi dalla pagina di una partita: "📸 Foto" → "Aggiungi foto".'))
      : ordered.map(([matchId, { match, items }]) => {
        const sorted = [...items].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        return h('div', { class: 'card' },
          h('div', { class: 'page-head' },
            h('h2', {}, match ? formatDateTime(match.starts_at) : 'Partita'),
            h('a', { class: 'small', href: `#/matches/${matchId}` }, `${items.length} foto · apri la partita →`)),
          match?.venue?.name && h('p', { class: 'muted small' }, match.venue.name),
          photoGallery({ supabase, photos: sorted, limit: PREVIEW, isAdmin: profile.app_role === 'admin', onChange: refresh }));
      }),
  );
}
