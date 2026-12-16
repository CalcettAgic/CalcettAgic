import { h } from '../lib/dom.js';
import { adminUpdateProfile, getPlayer } from '../lib/api.js';
import { setFlash } from '../lib/flash.js';
import { displayName } from '../lib/labels.js';
import { profileForm } from '../components/profileForm.js';
import { championUploader } from '../components/championAdmin.js';

// Solo admin: modifica del profilo di un altro giocatore (nome, nickname, frase, ruoli, piede).
export async function playerEditPage({ supabase, profile, params, refresh }) {
  if (profile.app_role !== 'admin') return h('p', { class: 'alert' }, 'Solo gli admin possono modificare il profilo degli altri.');
  const player = await getPlayer(supabase, params.id);
  if (!player) return h('p', { class: 'alert' }, 'Giocatore non trovato.');
  const back = `#/players/${player.id}`;

  async function save(values) {
    await adminUpdateProfile(supabase, player.id, values);
    setFlash('Profilo salvato.');
    window.location.hash = back;
    refresh();
  }

  return h('section', { class: 'stack stack--narrow' },
    h('a', { class: 'muted small', href: back }, `← ${displayName(player)}`),
    h('h1', {}, `Modifica il profilo di ${player.full_name}`),
    h('p', { class: 'notice' }, 'Stai modificando il profilo di un altro giocatore: il cambio vale subito per tutti.'),
    profileForm({
      subject: player,
      canEditName: true,
      nameHint: 'Da admin puoi cambiarlo.',
      cancelHref: back,
      save,
    }),
    championUploader({ supabase, player, refresh }),
  );
}
