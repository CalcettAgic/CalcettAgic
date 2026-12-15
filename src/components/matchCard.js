import { h } from '../lib/dom.js';
import { ATTENDANCE_LABELS, formatDateTime } from '../lib/labels.js';
import { capacity, groupAttendances, modeLabel, myStatus } from '../lib/matches.js';
import { matchPhase } from '../lib/results.js';
import { dateTile } from './dateTile.js';

const PHASE_CHIPS = {
  awaiting_result: ['⏱️ Risultato da inserire', 'chip--waitlist'],
  voting: ['🗳️ Votazioni aperte', 'chip--maybe'],
  closing: ['🗳️ Votazioni chiuse', 'chip--maybe'],
  finalized: ['✅ Chiusa', 'chip--confirmed'],
};

export function matchCard(match, userId) {
  const groups = groupAttendances(match.attendances);
  const status = myStatus(match.attendances, userId);
  const cancelled = match.status === 'cancelled';
  const phase = matchPhase(match);
  const phaseChip = PHASE_CHIPS[phase];
  const played = match.score_a != null;

  return h('a', { class: `card match-card ${cancelled ? 'is-cancelled' : `is-${status || 'none'}`}`, href: `#/matches/${match.id}` },
    dateTile(match.starts_at),
    h('div', { class: 'match-card__body' },
      h('div', { class: 'match-card__when' }, formatDateTime(match.starts_at)),
      h('div', { class: 'match-card__where' }, match.venue?.name || 'Campo'),
      played && h('div', { class: 'match-card__score' }, `A ${match.score_a} – ${match.score_b} B`),
      h('div', { class: 'match-card__meta' },
        h('span', { class: 'chip' }, modeLabel(match.players_per_team)),
        !played && h('span', { class: 'chip' }, `${groups.confirmed.length}/${capacity(match.players_per_team)} confermati`),
        !played && groups.waitlist.length > 0 && h('span', { class: 'chip chip--waitlist' }, `${groups.waitlist.length} in attesa`),
        cancelled && h('span', { class: 'chip chip--declined' }, 'Annullata'),
        phaseChip && h('span', { class: `chip ${phaseChip[1]}` }, phaseChip[0]),
        status && !cancelled && !played && h('span', { class: `chip chip--${status}` }, ATTENDANCE_LABELS[status]),
      )),
  );
}
