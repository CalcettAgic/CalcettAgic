import { h } from '../lib/dom.js';
import { balanceWarnings, teamStrength } from '../lib/teams.js';

const ROWS = [
  ['avg', 'Overall medio', 1],
  ['total', 'Overall totale', 0],
  ['FWD', 'Attacco', 1],
  ['MID', 'Centrocampo', 1],
  ['DEF', 'Difesa', 1],
  ['GK', 'Porta (a turno)', 1],
];

// Confronto tra le squadre con barre proporzionali e avvisi di squilibrio.
export function teamComparison(a, b) {
  const sa = teamStrength(a);
  const sb = teamStrength(b);
  const warnings = balanceWarnings(a, b);

  const row = ([key, label, decimals]) => {
    const va = sa[key];
    const vb = sb[key];
    const sum = va + vb || 1;
    const pa = (va / sum) * 100;
    return h('div', { class: 'cmp__row' },
      h('span', { class: `cmp__value ${va > vb ? 'is-better' : ''}` }, va.toFixed(decimals)),
      h('div', { class: 'cmp__mid' },
        h('span', { class: 'cmp__label' }, label),
        h('div', { class: 'cmp__bar' },
          h('span', { class: 'cmp__fill cmp__fill--a', style: `width:${pa}%` }),
          h('span', { class: 'cmp__fill cmp__fill--b', style: `width:${100 - pa}%` }))),
      h('span', { class: `cmp__value ${vb > va ? 'is-better' : ''}` }, vb.toFixed(decimals)),
    );
  };

  return h('div', { class: 'cmp' },
    h('div', { class: 'cmp__head' },
      h('span', { class: 'cmp__team cmp__team--a' }, `Squadra A (${sa.size})`),
      h('span', { class: 'cmp__team cmp__team--b' }, `Squadra B (${sb.size})`)),
    ROWS.map(row),
    warnings.length
      ? h('ul', { class: 'cmp__warnings' }, warnings.map((w) => h('li', {}, `⚠ ${w}`)))
      : h('p', { class: 'cmp__ok' }, '✓ Squadre equilibrate'),
  );
}
