import { h } from '../lib/dom.js';
import { adminUpdateProfile, setMyTagline, updateMyProfile } from '../lib/api.js';
import { setFlash } from '../lib/flash.js';
import { profileForm } from '../components/profileForm.js';
import { championUploader, themePicker } from '../components/championAdmin.js';
import { emailPrefsCard } from '../components/emailPrefs.js';

export function profilePage({ supabase, profile, refresh }) {
  // Il nome lo cambiano solo gli admin: per gli altri il campo è bloccato.
  const isAdmin = profile.app_role === 'admin';
  const myCard = `#/players/${profile.id}`;

  async function save(values) {
    if (isAdmin) {
      await adminUpdateProfile(supabase, profile.id, values);
    } else {
      await updateMyProfile(supabase, { ...values, fullName: profile.full_name });
      // La frase ha una funzione a parte: si salva solo se è cambiata.
      if (values.tagline.trim() !== (profile.tagline || '')) {
        try {
          await setMyTagline(supabase, values.tagline);
        } catch (err) {
          throw new Error(`Il resto del profilo è stato salvato, ma la frase no: ${err.message}`);
        }
      }
    }
    // Torna alla scheda e ricarica il profilo (header e home usano i dati aggiornati).
    setFlash('Profilo salvato.');
    window.location.hash = myCard;
    refresh();
  }

  return h('section', { class: 'stack stack--narrow' },
    h('h1', {}, 'Modifica profilo'),
    profileForm({
      subject: profile,
      canEditName: isAdmin,
      nameHint: isAdmin
        ? 'Da admin puoi cambiarlo.'
        : '🔒 Lo può cambiare solo un admin. Se è sbagliato, chiedi a Gabriel o Federico.',
      cancelHref: myCard,
      save,
    }),
    // Il campioncino lo carica un admin; il giocatore sceglie solo lo sfondo della propria carta.
    isAdmin ? championUploader({ supabase, player: profile, refresh })
      : profile.champion_path && h('div', { class: 'card' }, h('h2', {}, 'La tua carta'), themePicker({ supabase, player: profile, refresh })),
    emailPrefsCard({ supabase, userId: profile.id }),
  );
}
