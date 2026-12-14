import { h } from '../lib/dom.js';
import { updateMyProfile } from '../lib/api.js';
import { setFlash } from '../lib/flash.js';
import { FOOT_LABELS, ROLE_LABELS } from '../lib/labels.js';
import { errorBox, field, options } from '../components/ui.js';

export function profilePage({ supabase, profile, refresh }) {
  const fullName = h('input', { type: 'text', required: true, minlength: 2, maxlength: 100, value: profile.full_name });
  const nickname = h('input', { type: 'text', maxlength: 30, value: profile.nickname || '' });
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
      await updateMyProfile(supabase, {
        fullName: fullName.value,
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
    // Torna alla scheda e ricarica il profilo (header e home usano i dati aggiornati).
    setFlash('Profilo salvato.');
    window.location.hash = myCard;
    refresh();
  }

  return h('section', { class: 'stack' },
    h('h1', {}, 'Modifica profilo'),
    h('form', { class: 'card form', onSubmit },
      field('Nome e cognome', fullName),
      field('Nickname', nickname),
      field('Ruolo preferito', role),
      h('fieldset', { class: 'subform' }, h('legend', {}, 'Ruoli secondari'), h('div', { class: 'checks' }, secondary)),
      field('Piede preferito', foot),
      error,
      h('div', { class: 'btn-row' }, submit, h('a', { class: 'btn btn--ghost', href: myCard }, 'Annulla')),
    ),
  );
}
