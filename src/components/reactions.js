import { h } from '../lib/dom.js';
import { toggleHighlightReaction } from '../lib/api.js';

const REACTIONS = [['clap', '👏', 'Applauso'], ['fire', '🔥', 'Fuoco']];
const CHANGED = 'highlight-reactions-changed';

// Reazioni a un clip: un tocco mette o toglie la propria. Il clip è lo stesso oggetto in scheda e nel visore,
// quindi ogni barra si ridisegna quando un'altra cambia lo stesso clip.
export function reactionBar(highlight, { supabase, userId }) {
  const list = () => highlight.reactions || [];
  const error = h('span', { class: 'reactions__error small', role: 'alert' });
  const buttons = REACTIONS.map(([emoji]) => h('button', { type: 'button', class: 'reaction', 'data-emoji': emoji }));
  const root = h('div', { class: 'reactions', role: 'group', 'aria-label': 'Reazioni' }, buttons, error);

  const paint = () => buttons.forEach((button, i) => {
    const [emoji, symbol, label] = REACTIONS[i];
    const count = list().filter((r) => r.emoji === emoji).length;
    const on = list().some((r) => r.emoji === emoji && r.player_id === userId);
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', `${label}: ${count}`);
    button.replaceChildren(h('span', { 'aria-hidden': 'true' }, symbol), h('span', { class: 'reaction__n' }, count ? String(count) : ''));
  });

  buttons.forEach((button, i) => button.addEventListener('click', async () => {
    const emoji = REACTIONS[i][0];
    buttons.forEach((b) => { b.disabled = true; });
    error.textContent = '';
    try {
      const on = await toggleHighlightReaction(supabase, highlight.id, emoji);
      highlight.reactions = list().filter((r) => !(r.emoji === emoji && r.player_id === userId));
      if (on === true) highlight.reactions.push({ emoji, player_id: userId });
      document.dispatchEvent(new CustomEvent(CHANGED, { detail: highlight.id }));
    } catch (err) {
      error.textContent = err.message;
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  }));

  const onChanged = (event) => {
    if (!root.isConnected) return document.removeEventListener(CHANGED, onChanged);
    if (event.detail === highlight.id) paint();
    return undefined;
  };
  document.addEventListener(CHANGED, onChanged);
  paint();
  return root;
}
