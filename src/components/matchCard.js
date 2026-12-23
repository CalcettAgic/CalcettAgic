import { h } from '../lib/dom.js';
import { ATTENDANCE_LABELS, formatDateTime } from '../lib/labels.js';
import { capacity, groupAttendances, modeLabel, myStatus, rsvpState } from '../lib/matches.js';
import { matchPhase } from '../lib/results.js';
import { dateTile } from './dateTile.js';

const PHASE_CHIPS = {
  awaiting_result: ['⏱️ Risultato da inserire', 'chip--waitlist'],
  voting: ['🗳️ Votazioni aperte', 'chip--maybe'],
  closing: ['🗳️ Votazioni chiuse', 'chip--maybe'],
  finalized: ['✅ Chiusa', 'chip--confirmed'],
};

// Riga del tabellino: "A 4 – 2 B", con la squadra vincente in evidenza.
function scoreLine(match) {
  const winner = match.score_a > match.score_b ? 'a' : match.score_b > match.score_a ? 'b' : null;
  return h('div', { class: 'match-card__score' },
    h('span', { class: `match-card__team match-card__team--a ${winner === 'a' ? 'is-winner' : ''}` }, 'A'),
    h('strong', {}, `${match.score_a} – ${match.score_b}`),
    h('span', { class: `match-card__team match-card__team--b ${winner === 'b' ? 'is-winner' : ''}` }, 'B'));
}

// Barra dei posti: quanti confermati sul totale, per capire a colpo d'occhio se manca gente.
function seatsBar(confirmed, seats) {
  const percent = Math.min(100, Math.round((confirmed / seats) * 100));
  return h('div', { class: `seats ${confirmed >= seats ? 'is-full' : ''}` },
    h('div', { class: 'seats__bar', role: 'presentation' }, h('span', { style: `width: ${percent}%` })),
    h('span', { class: 'seats__label' }, `${confirmed}/${seats} confermati`));
}

export function matchCard(match, userId, { viewer = false } = {}) {
  const groups = groupAttendances(match.attendances);
  const status = myStatus(match.attendances, userId);
  const cancelled = match.status === 'cancelled';
  const phase = matchPhase(match);
  const phaseChip = PHASE_CHIPS[phase];
  const played = match.score_a != null;
  const seats = capacity(match.players_per_team);
  const awaitingAnswer = !viewer && !status && !cancelled && !played && rsvpState(match) === 'open';

  return h('a', {
    class: `card match-card ${cancelled ? 'is-cancelled' : `is-${status || 'none'}`} ${played ? 'match-card--played' : ''} ${phase === 'awaiting_result' ? 'match-card--todo' : ''}`,
    href: `#/matches/${match.id}`,
  },
  dateTile(match.starts_at),
  h('div', { class: 'match-card__body' },
    h('div', { class: 'match-card__when' }, formatDateTime(match.starts_at)),
    h('div', { class: 'match-card__where' }, `📍 ${match.venue?.name || 'Campo'}`),
    played ? scoreLine(match) : phase === 'upcoming' && !cancelled && seatsBar(groups.confirmed.length, seats),
    h('div', { class: 'match-card__meta' },
      h('span', { class: 'chip' }, modeLabel(match.players_per_team)),
      !played && groups.waitlist.length > 0 && h('span', { class: 'chip chip--waitlist' }, `${groups.waitlist.length} in attesa`),
      cancelled && h('span', { class: 'chip chip--declined' }, 'Annullata'),
      phaseChip && h('span', { class: `chip ${phaseChip[1]}` }, phaseChip[0]),
      phase === 'finalized' && match.mvp && h('span', { class: 'chip chip--mvp' }, `🏆 ${match.mvp.full_name}`),
      status && !cancelled && !played && h('span', { class: `chip chip--${status}` }, ATTENDANCE_LABELS[status]),
      awaitingAnswer && h('span', { class: 'chip chip--todo' }, 'Rispondi'),
    )),
  );
}
