import { h } from '../lib/dom.js';

const WEEKDAY = new Intl.DateTimeFormat('it-IT', { weekday: 'short' });
const MONTH = new Intl.DateTimeFormat('it-IT', { month: 'short' });
const clean = (text) => text.replace('.', '').toUpperCase();

// Tessera della data (GIO 17 DIC): decorativa, la data completa è già nel testo accanto.
export function dateTile(iso) {
  const date = new Date(iso);
  return h('span', { class: 'date-tile', 'aria-hidden': 'true' },
    h('span', { class: 'date-tile__wd' }, clean(WEEKDAY.format(date))),
    h('strong', { class: 'date-tile__day' }, String(date.getDate())),
    h('span', { class: 'date-tile__mo' }, clean(MONTH.format(date))));
}
