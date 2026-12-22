import { h } from '../lib/dom.js';
import { GK_ATTRIBUTES, OUTFIELD_ATTRIBUTES, STAR_ATTRIBUTES, hasAttributes, overall, overallTier, tierLabel } from '../lib/ratings.js';
import { isCurrentMvp } from '../lib/currentMvp.js';
import { isInjured } from '../lib/injured.js';
import { injuryBadge } from './injuryBadge.js';
import { mvpFrame } from './mvpFrame.js';
import { championUrl } from '../lib/champion.js';
import { ROLE_SHORT } from '../lib/labels.js';
import { avatar } from './avatar.js';
import { stars } from './ui.js';

export function overallBadge(attrs, role, size = 'sm') {
  const value = hasAttributes(attrs) ? overall(attrs, role) : null;
  return h('span', { class: `ovr ovr--${size} ovr--${overallTier(value)}`, title: value == null ? 'Non ancora valutato' : `Overall · ${tierLabel(value)}` },
    value == null ? '–' : String(value));
}

const statRow = ([key, , short], attrs) =>
  h('div', { class: 'fut__stat' },
    h('span', { class: 'fut__stat-value' }, String(Math.round(Number(attrs[key])))),
    h('span', { class: 'fut__stat-label' }, short));

// Carta giocatore (design originale): il tipo di carta cambia con l'Overall, da bronzo a icona.
export function playerCard(player, attrs) {
  const rated = hasAttributes(attrs);
  const value = rated ? overall(attrs, player.preferred_role) : null;
  const tier = overallTier(value);
  const mvp = isCurrentMvp(player.id);
  // L'MVP del momento mostra il personaggio intero (se c'e' il campioncino), non il solo volto nel cerchio.
  const figure = mvp ? championUrl(player.champion_path) : null;
  const card = h('div', { class: `fut fut--${tier} ${mvp ? 'fut--mvp' : ''} ${figure ? 'fut--figure' : ''}`, 'data-tier': tier },
    mvp && h('span', { class: 'mvp-ribbon' }, '👑 MVP'),
    isInjured(player.id) && injuryBadge(),
    rated && h('div', { class: 'fut__tier' }, tierLabel(value)),
    h('div', { class: 'fut__top' },
      h('div', { class: 'fut__ovr' },
        h('span', { class: 'fut__ovr-value' }, value == null ? '–' : String(value)),
        h('span', { class: 'fut__ovr-role' }, ROLE_SHORT[player.preferred_role] || 'CEN')),
      figure
        ? h('img', { class: 'fut__figure', src: figure, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
        : avatar(player, 84)),
    h('div', { class: 'fut__name' }, player.nickname || player.full_name),
    player.tagline && h('div', { class: 'fut__tagline' }, `“${player.tagline}”`),
    rated
      ? [
        h('div', { class: 'fut__stats' }, OUTFIELD_ATTRIBUTES.map((a) => statRow(a, attrs))),
        h('div', { class: 'fut__stars' }, STAR_ATTRIBUTES.map(([key, label]) =>
          h('span', { class: 'fut__star' }, h('span', { class: 'fut__stat-label' }, label), stars(attrs[key] ?? 3)))),
        h('div', { class: 'fut__gk' }, h('span', { class: 'fut__gk-title' }, 'Porta'),
          h('div', { class: 'fut__stats fut__stats--gk' }, GK_ATTRIBUTES.map((a) => statRow(a, attrs)))),
      ]
      : h('p', { class: 'fut__empty' }, 'Non ancora valutato'),
  );
  return mvp ? mvpFrame(card) : card;
}
