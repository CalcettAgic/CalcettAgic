import { h } from '../lib/dom.js';
import { updateMyProfile } from '../lib/api.js';
import { FOOT_LABELS, ROLE_LABELS } from '../lib/labels.js';
import { errorBox, field, options } from '../components/ui.js';

let justSaved = false;

export function profilePage({ supabase, profile, refresh }) {
  const fullName = h('input', { type: 'text', required: true, minlength: 2, maxlength: 100, value: profile.full_name });
  const nickname = h('input', { type: 'text', maxlength: 30, value: profile.nickname || '' });
  const role = h('select', {}, options([['', '-'], ...Object.entries(ROLE_LABELS)], profile.preferred_role));
  const foot = h('select', {}, options([['', '-'], ...Object.entries(FOOT_LABELS)], profile.foot));
  const secondary = Object.entries(ROLE_LABELS).map(([value, label]) =>
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', value, checked: (profile.secondary_roles || []).includes(value) }), label));

  const error = errorBox();
  // refresh() ridisegna la pagina: il flag mostra la conferma nel nuovo render.
  const saved = h('p', { class: 'notice', hidden: !justSaved }, 'Profilo salvato.');
  justSaved = false;
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Salva');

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
    justSaved = true;
    refresh();
  }

  return h('section', { class: 'stack' },
    h('h1', {}, 'Il mio profilo'),
    h('form', { class: 'card form', onSubmit },
      field('Nome e cognome', fullName),
      field('Nickname', nickname),
      field('Ruolo preferito', role),
      h('fieldset', { class: 'subform' }, h('legend', {}, 'Ruoli secondari'), h('div', { class: 'checks' }, secondary)),
      field('Piede preferito', foot),
      error,
      saved,
      submit,
    ),
  );
}
