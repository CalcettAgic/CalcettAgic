import { h } from '../lib/dom.js';
import { PRESENCE_LABELS, presenceCells, presenceSummary } from '../lib/presences.js';

const RESULT_TEXT = { win: 'vittoria', draw: 'pareggio', loss: 'sconfitta' };
const day = (iso) => new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });

// Quadratini numerati, uno per partita: verde ha giocato, viola ha giocato e si è fatto male, grigio non ha giocato; ★ se è stato l'MVP.
// Contano le squadre salvate col risultato, non le risposte al sondaggio (chi non aveva risposto lo si vede solo passando sopra).
// Il tocco apre la partita. rows: vedi lib/presences.js.
export function presenceGrid({ rows, playerId, limit = 16 }) {
  const cells = presenceCells(rows, playerId, limit);
  if (!cells.length) return h('p', { class: 'muted' }, 'Ancora nessuna partita giocata.');
  const { played, total } = presenceSummary(cells);
  return h('div', { class: 'presences' },
    h('p', { class: 'muted small' }, `Ha giocato ${played} delle ultime ${total} partite.`),
    h('div', { class: 'presence-grid' }, cells.map((cell) => {
      const detail = [
        PRESENCE_LABELS[cell.state], cell.unanswered && 'non aveva risposto',
        cell.score && `${cell.score}${cell.result ? ` (${RESULT_TEXT[cell.result]})` : ''}`, cell.mvp && 'MVP',
      ].filter(Boolean).join(' · ');
      return h('a', {
        class: `presence presence--${cell.state} ${cell.mvp ? 'presence--mvp' : ''}`, href: `#/matches/${cell.id}`,
        title: `Partita ${cell.number} · ${day(cell.startsAt)} · ${detail}`, 'aria-label': `Partita ${cell.number} del ${day(cell.startsAt)}: ${detail}`,
      }, String(cell.number));
    })),
    h('ul', { class: 'presence-legend' },
      ['played', 'injured', 'skipped'].map((state) => h('li', {}, h('span', { class: `presence-dot presence-dot--${state}` }), PRESENCE_LABELS[state])),
      h('li', {}, h('span', { class: 'presence-star', 'aria-hidden': 'true' }, '★'), 'MVP')));
}
