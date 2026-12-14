import { h } from '../lib/dom.js';
import { ATTENDANCE_LABELS, formatDateTime } from '../lib/labels.js';
import { capacity, groupAttendances, modeLabel, myStatus } from '../lib/matches.js';

export function matchCard(match, userId) {
  const groups = groupAttendances(match.attendances);
  const status = myStatus(match.attendances, userId);
  const cancelled = match.status === 'cancelled';

  return h('a', { class: `card match-card ${cancelled ? 'is-cancelled' : `is-${status || 'none'}`}`, href: `#/matches/${match.id}` },
    h('div', { class: 'match-card__when' }, formatDateTime(match.starts_at)),
    h('div', { class: 'match-card__where' }, match.venue?.name || 'Campo'),
    h('div', { class: 'match-card__meta' },
      h('span', { class: 'chip' }, modeLabel(match.players_per_team)),
      h('span', { class: 'chip' }, `${groups.confirmed.length}/${capacity(match.players_per_team)} confermati`),
      groups.waitlist.length > 0 && h('span', { class: 'chip chip--waitlist' }, `${groups.waitlist.length} in attesa`),
      cancelled && h('span', { class: 'chip chip--declined' }, 'Annullata'),
      status && !cancelled && h('span', { class: `chip chip--${status}` }, ATTENDANCE_LABELS[status]),
    ),
  );
}
