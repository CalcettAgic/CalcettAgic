import { h } from '../lib/dom.js';
import { championUrl, themeOf } from '../lib/champion.js';
import { ROLE_LABELS, ROLE_SHORT } from '../lib/labels.js';
import { hasAttributes, overall, overallTier, tierLabel } from '../lib/ratings.js';
import { isCurrentMvp } from '../lib/currentMvp.js';
import { isInjured } from '../lib/injured.js';
import { injuryBadge } from './injuryBadge.js';
import { mvpFrame } from './mvpFrame.js';

const logo = () => `${import.meta.env?.BASE_URL ?? './'}favicon.png`;

// Carta del campioncino: la caricatura esce dal bordo su uno sfondo originale scelto dal giocatore.
// Niente caratteristiche sull'immagine: restano nella carta tecnica. Mostra nome, ruolo e Overall.
export function championCard(player, attrs) {
  const src = championUrl(player.champion_path);
  if (!src) return null;
  const value = hasAttributes(attrs) ? overall(attrs, player.preferred_role) : null;
  const name = player.nickname || player.full_name;
  const tier = overallTier(value);
  const mvp = isCurrentMvp(player.id);
  const card = h('div', { class: `champion champion--${themeOf(player)} champion--tier-${tier} ${mvp ? 'champion--mvp' : ''}`, 'data-tier': tier, role: 'img', 'aria-label': `Campioncino di ${player.full_name}${mvp ? ', MVP dell\'ultima partita' : ''}` },
    h('div', { class: 'champion__bg', 'aria-hidden': 'true' }),
    mvp && h('span', { class: 'mvp-ribbon' }, '👑 MVP'),
    isInjured(player.id) ? injuryBadge() : h('img', { class: 'champion__logo', src: logo(), alt: '' }),
    h('img', { class: 'champion__figure', src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }),
    h('div', { class: 'champion__info' },
      h('span', { class: `ovr ovr--sm ovr--${tier}`, title: value == null ? 'Non ancora valutato' : `Overall · ${tierLabel(value)}` }, value == null ? '–' : String(value)),
      h('div', { class: 'champion__who' },
        h('strong', { class: 'champion__name' }, name),
        h('span', { class: 'champion__role', title: ROLE_LABELS[player.preferred_role] || '' }, ROLE_SHORT[player.preferred_role] || 'CEN'))));
  return mvp ? mvpFrame(card) : card;
}
