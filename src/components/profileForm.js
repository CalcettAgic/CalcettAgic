import { h } from '../lib/dom.js';
import { FOOT_LABELS, ROLE_LABELS } from '../lib/labels.js';
import { errorBox, field, options } from './ui.js';

// Form del profilo condiviso da "Modifica il mio profilo" e dalla modifica fatta da un admin.
// subject: dati attuali del giocatore. canEditName: false = campo bloccato.
// save(values): salva e, se serve, naviga; deve lanciare un errore con messaggio leggibile se fallisce.
export function profileForm({ subject, canEditName, nameHint, cancelHref, save }) {
  const fullName = h('input', canEditName
    ? { type: 'text', maxlength: 100, value: subject.full_name || '', required: true }
    : { type: 'text', value: subject.full_name || '', readonly: true, 'aria-readonly': 'true', class: 'is-locked' });
  const nickname = h('input', { type: 'text', maxlength: 30, value: subject.nickname || '' });
  const tagline = h('input', { type: 'text', maxlength: 40, placeholder: 'Es. Il muro di Agic', value: subject.tagline || '' });
  const role = h('select', {}, options([['', '-'], ...Object.entries(ROLE_LABELS)], subject.preferred_role));
  const foot = h('select', {}, options([['', '-'], ...Object.entries(FOOT_LABELS)], subject.foot));
  const secondary = Object.entries(ROLE_LABELS).map(([value, label]) =>
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', value, checked: (subject.secondary_roles || []).includes(value) }), label));

  const error = errorBox();
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Salva');

  async function onSubmit(event) {
    event.preventDefault();
    submit.disabled = true;
    error.show('');
    try {
      await save({
        fullName: fullName.value.trim(),
        nickname: nickname.value,
        tagline: tagline.value,
        preferredRole: role.value,
        secondaryRoles: secondary.map((l) => l.firstChild).filter((c) => c.checked).map((c) => c.value),
        foot: foot.value,
      });
    } catch (err) {
      error.show(err.message);
      submit.disabled = false;
    }
  }

  return h('form', { class: 'card form', onSubmit },
    field('Nome e cognome', fullName, nameHint),
    field('Nickname', nickname, 'Deve essere unico: due giocatori non possono averlo uguale.'),
    field('La frase', tagline, 'Facoltativa, 2-40 caratteri. Compare sulla carta e nella scheda.'),
    field('Ruolo preferito', role),
    h('fieldset', { class: 'subform' }, h('legend', {}, 'Ruoli secondari'), h('div', { class: 'checks' }, secondary)),
    field('Piede preferito', foot),
    error,
    h('div', { class: 'btn-row' }, submit, h('a', { class: 'btn btn--ghost', href: cancelHref }, 'Annulla')),
  );
}
