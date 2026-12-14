import { h } from '../lib/dom.js';
import { adminSetMemberName, setMyTagline, updateMyProfile } from '../lib/api.js';
import { setFlash } from '../lib/flash.js';
import { FOOT_LABELS, ROLE_LABELS } from '../lib/labels.js';
import { errorBox, field, options } from '../components/ui.js';

export function profilePage({ supabase, profile, refresh }) {
  // Il nome lo cambiano solo gli admin: per gli altri il campo è bloccato.
  const isAdmin = profile.app_role === 'admin';
  const fullName = h('input', isAdmin
    ? { type: 'text', maxlength: 100, value: profile.full_name, required: true }
    : { type: 'text', value: profile.full_name, readonly: true, 'aria-readonly': 'true', class: 'is-locked' });
  const nickname = h('input', { type: 'text', maxlength: 30, value: profile.nickname || '' });
  const tagline = h('input', { type: 'text', maxlength: 40, placeholder: 'Es. Il muro di Agic', value: profile.tagline || '' });
  const role = h('select', {}, options([['', '-'], ...Object.entries(ROLE_LABELS)], profile.preferred_role));
  const foot = h('select', {}, options([['', '-'], ...Object.entries(FOOT_LABELS)], profile.foot));
  const secondary = Object.entries(ROLE_LABELS).map(([value, label]) =>
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', value, checked: (profile.secondary_roles || []).includes(value) }), label));

  const error = errorBox();
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Salva');
  const myCard = `#/players/${profile.id}`;

  async function onSubmit(event) {
    event.preventDefault();
    submit.disabled = true;
    error.show('');
    try {
      const newName = fullName.value.trim();
      if (isAdmin && newName !== (profile.full_name || '').trim()) {
        await adminSetMemberName(supabase, profile.id, newName);
      }
      await updateMyProfile(supabase, {
        fullName: isAdmin ? newName : fullName.value,
        nickname: nickname.value,
        preferredRole: role.value,
        secondaryRoles: secondary.map((l) => l.firstChild).filter((c) => c.checked).map((c) => c.value),
        foot: foot.value,
      });
    } catch (err) {
      error.show(err.message);
      submit.disabled = false;
      return;
    }
    // La frase ha una funzione a parte: si salva solo se è cambiata.
    if (tagline.value.trim() !== (profile.tagline || '')) {
      try {
        await setMyTagline(supabase, tagline.value);
      } catch (err) {
        error.show(`Il resto del profilo è stato salvato, ma la frase no: ${err.message}`);
        submit.disabled = false;
        return;
      }
    }
    // Torna alla scheda e ricarica il profilo (header e home usano i dati aggiornati).
    setFlash('Profilo salvato.');
    window.location.hash = myCard;
    refresh();
  }

  return h('section', { class: 'stack' },
    h('h1', {}, 'Modifica profilo'),
    h('form', { class: 'card form', onSubmit },
      field('Nome e cognome', fullName, isAdmin
        ? 'Da admin puoi cambiarlo (anche dal pulsante "Nome" in Admin per gli altri).'
        : '🔒 Lo può cambiare solo un admin. Se è sbagliato, chiedi a Gabriel o Federico.'),
      field('Nickname', nickname, 'Deve essere unico: due giocatori non possono averlo uguale.'),
      field('La tua frase', tagline, 'Facoltativa, 2-40 caratteri. Compare sulla tua carta e nella tua scheda.'),
      field('Ruolo preferito', role),
      h('fieldset', { class: 'subform' }, h('legend', {}, 'Ruoli secondari'), h('div', { class: 'checks' }, secondary)),
      field('Piede preferito', foot),
      error,
      h('div', { class: 'btn-row' }, submit, h('a', { class: 'btn btn--ghost', href: myCard }, 'Annulla')),
    ),
  );
}
