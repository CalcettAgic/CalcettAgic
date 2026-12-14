import { h } from '../lib/dom.js';
import { cancelMatch, getMatch, organizerAction, setPlayersPerTeam } from '../lib/api.js';
import { displayName, formatDateTime, formatTime } from '../lib/labels.js';
import { canManage, capacity, groupAttendances, modeLabel, upgradeSuggestion } from '../lib/matches.js';
import { avatar } from '../components/avatar.js';
import { myAttendance, rsvpControls } from '../components/rsvp.js';
import { errorBox, roleChip } from '../components/ui.js';

const ROW_ACTIONS = {
  confirmed: [['demote', 'In attesa'], ['remove', 'Rimuovi']],
  waitlist: [['promote', 'Promuovi'], ['remove', 'Rimuovi']],
  maybe: [['remove', 'Rimuovi']],
  declined: [],
};

export async function matchDetailPage({ supabase, profile, params, refresh }) {
  const match = await getMatch(supabase, params.id);
  if (!match) return h('p', { class: 'alert' }, 'Partita non trovata.');

  const groups = groupAttendances(match.attendances);
  const manager = canManage(match, profile);
  const error = errorBox();

  async function act(fn, button) {
    button.disabled = true;
    try {
      await fn();
      refresh();
    } catch (err) {
      error.show(err.message);
      button.disabled = false;
    }
  }

  const playerRow = (attendance, index) => {
    const p = attendance.player;
    return h('li', { class: 'member' },
      attendance.status === 'waitlist' && h('span', { class: 'queue-pos' }, `${index + 1}°`),
      avatar(p, 36),
      h('div', { class: 'member__info' },
        p ? h('a', { href: `#/players/${p.id}` }, displayName(p)) : h('span', { class: 'muted' }, 'Ex membro')),
      roleChip(p?.preferred_role),
      manager && h('div', { class: 'member__actions' }, ROW_ACTIONS[attendance.status].map(([action, label]) => {
        const button = h('button', { type: 'button', class: `btn btn--sm ${action === 'promote' ? 'btn--primary' : 'btn--ghost'}` }, label);
        button.addEventListener('click', () => act(() => organizerAction(supabase, match.id, attendance.player_id, action), button));
        return button;
      })),
    );
  };

  const section = (title, items, empty) => h('div', { class: 'card' },
    h('h2', {}, title),
    items.length ? h('ul', { class: 'member-list' }, items.map(playerRow)) : h('p', { class: 'muted' }, empty));

  const mapsUrl = match.venue?.maps_url?.startsWith('https://') ? match.venue.maps_url : null;

  return h('section', { class: 'stack' },
    h('a', { class: 'muted small', href: '#/matches' }, '← Partite'),
    h('div', { class: `card card--rsvp is-${match.status === 'cancelled' ? 'cancelled' : myAttendance(match, profile.id) || 'none'}` },
      h('h1', {}, formatDateTime(match.starts_at)),
      match.status === 'cancelled' && h('p', {}, h('span', { class: 'chip chip--declined' }, 'Partita annullata')),
      h('dl', { class: 'facts' },
        h('dt', {}, 'Campo'), h('dd', {}, match.venue?.name || '-',
          match.venue?.address && h('span', { class: 'muted' }, ` – ${match.venue.address}`),
          mapsUrl && h('a', { href: mapsUrl, target: '_blank', rel: 'noopener noreferrer', class: 'maps-link' }, 'Apri in Maps')),
        h('dt', {}, 'Orario'), h('dd', {}, `${formatTime(match.starts_at)} – ${formatTime(match.ends_at)}`),
        h('dt', {}, 'Modalità'), h('dd', {}, `${modeLabel(match.players_per_team)} (${capacity(match.players_per_team)} posti)`),
        h('dt', {}, 'Scadenza conferme'), h('dd', {}, formatDateTime(match.rsvp_deadline)),
        h('dt', {}, 'Organizzatore'), h('dd', {}, displayName(match.creator)),
        match.notes && h('dt', {}, 'Note'), match.notes && h('dd', { class: 'pre' }, match.notes),
      ),
      rsvpControls({ supabase, match, userId: profile.id, onChange: refresh }),
    ),
    manager && organizerPanel({ supabase, match, groups, act }),
    error,
    section(`Confermati (${groups.confirmed.length}/${capacity(match.players_per_team)})`, groups.confirmed, 'Ancora nessuno.'),
    section(`Lista d'attesa (${groups.waitlist.length})`, groups.waitlist, 'Nessuno in attesa.'),
    section(`Forse (${groups.maybe.length})`, groups.maybe, 'Nessuno.'),
    section(`Non partecipano (${groups.declined.length})`, groups.declined, 'Nessuno.'),
  );
}

function organizerPanel({ supabase, match, groups, act }) {
  const next = upgradeSuggestion(match.players_per_team, groups.confirmed.length, groups.waitlist.length);

  const upgrade = next && h('button', { type: 'button', class: 'btn btn--primary' }, `Passa a ${modeLabel(next)}`);
  upgrade?.addEventListener('click', () => act(() => setPlayersPerTeam(supabase, match.id, next), upgrade));

  const cancel = h('button', { type: 'button', class: 'btn btn--danger' }, 'Annulla partita');
  cancel.addEventListener('click', () => {
    if (window.confirm('Annullare la partita? L\'operazione non si può annullare.')) act(() => cancelMatch(supabase, match.id), cancel);
  });

  return h('div', { class: 'card card--accent' },
    h('h2', {}, 'Gestione organizzatore'),
    next && h('p', { class: 'notice' },
      `Ci sono ${groups.waitlist.length} giocatori in lista d'attesa: potete passare a ${modeLabel(next)}. `,
      'Dopo il cambio, promuovi tu chi entra.'),
    h('div', { class: 'btn-row' },
      upgrade,
      h('a', { class: 'btn', href: `#/matches/${match.id}/edit` }, 'Modifica'),
      cancel),
  );
}
