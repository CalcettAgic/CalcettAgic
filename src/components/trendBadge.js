import { h } from '../lib/dom.js';

const SIGN = { up: '▲', down: '▼', same: '＝' };

// Freccia di andamento dell'Overall: verde in su, rossa in giù, grigia "uguale" se stabile.
export function trendBadge(trend) {
  if (!trend) return null;
  const amount = trend.dir === 'same' ? '' : ` ${trend.delta > 0 ? '+' : '−'}${Math.abs(trend.delta)}`;
  const since = trend.since === 'month' ? 'rispetto a 30 giorni fa' : 'dalla prima valutazione';
  const word = { up: 'in crescita', down: 'in calo', same: 'stabile' }[trend.dir];
  return h('span', { class: `trend trend--${trend.dir}`, title: `Overall ${word} ${since}`, 'aria-label': `Overall ${word} ${since}` },
    `${SIGN[trend.dir]}${amount}`);
}
