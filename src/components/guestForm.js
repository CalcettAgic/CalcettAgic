import { h } from '../lib/dom.js';
import { addMatchGuest, updateMatchGuest } from '../lib/api.js';
import { ROLE_LABELS } from '../lib/labels.js';
import { options } from './ui.js';

const SKILLS = Array.from({ length: 10 }, (_, i) => i + 1);
const SKILL_HINTS = { 1: 'alle prime armi', 5: 'come un collega medio', 10: 'fenomeno' };

// Aggiunge (o modifica) un esterno: nome e cognome, ruolo/i facoltativi e bravura da 1 a 10, che serve solo a bilanciare le squadre.
// L'elemento restituito espone .edit(guest) per riempire il modulo con un esterno gia' inserito.
export function guestForm({ supabase, match, act }) {
  let editing = null;
  const name = h('input', { type: 'text', maxlength: 100, placeholder: 'Nome e cognome', autocomplete: 'off', 'aria-label': 'Nome e cognome dell\'esterno' });
  const role = h('select', { 'aria-label': 'Ruolo dell\'esterno' }, options([['', 'Ruolo (facoltativo)'], ...Object.entries(ROLE_LABELS)], ''));
  const skill = h('select', { 'aria-label': 'Bravura da 1 a 10' },
    options(SKILLS.map((n) => [n, SKILL_HINTS[n] ? `${n} – ${SKILL_HINTS[n]}` : String(n)]), 5));
  const others = Object.entries(ROLE_LABELS).map(([key, label]) => {
    const input = h('input', { type: 'checkbox', value: key });
    return h('label', { class: 'check' }, input, h('span', {}, label));
  });
  const submit = h('button', { type: 'submit', class: 'btn btn--sm btn--primary' }, 'Aggiungi esterno');
  const cancel = h('button', { type: 'button', class: 'btn btn--sm btn--ghost', hidden: true }, 'Annulla modifica');
  const error = h('p', { class: 'alert', hidden: true, role: 'alert' });

  const reset = () => {
    editing = null;
    name.value = '';
    role.value = '';
    skill.value = '5';
    others.forEach((l) => { l.querySelector('input').checked = false; });
    submit.textContent = 'Aggiungi esterno';
    cancel.hidden = true;
  };
  cancel.addEventListener('click', reset);

  const form = h('form', { class: 'guest-form stack', onSubmit: (event) => {
    event.preventDefault();
    error.hidden = true;
    const guest = {
      name: name.value,
      role: role.value || null,
      secondaryRoles: others.map((l) => l.querySelector('input')).filter((i) => i.checked && i.value !== role.value).map((i) => i.value),
      skill: Number(skill.value),
    };
    if (guest.name.trim().length < 2) {
      error.textContent = 'Scrivi nome e cognome dell\'esterno.';
      error.hidden = false;
      return;
    }
    act(() => (editing ? updateMatchGuest(supabase, editing, guest) : addMatchGuest(supabase, match.id, guest)), submit);
  } },
  h('p', { class: 'muted small' },
    'Persona senza account, vale solo per questa partita: gioca, segna e può essere votata MVP, ma non entra in classifiche, medie e schede.'),
  name,
  h('div', { class: 'grid grid--2' }, role, skill),
  h('fieldset', { class: 'guest-form__roles' }, h('legend', { class: 'muted small' }, 'Altri ruoli (facoltativi)'), others),
  h('p', { class: 'muted small' }, 'La bravura (1-10) serve solo a bilanciare le squadre: 5 è un collega nella media.'),
  error,
  h('div', { class: 'btn-row' }, submit, cancel));

  const box = h('details', { class: 'guest-panel' }, h('summary', {}, '➕ Aggiungi un esterno'), form);
  box.edit = (guest) => {
    editing = guest.id;
    name.value = guest.full_name || '';
    role.value = guest.preferred_role || '';
    skill.value = String(guest.guest_skill || 5);
    const secondary = guest.secondary_roles || [];
    others.forEach((l) => { const i = l.querySelector('input'); i.checked = secondary.includes(i.value); });
    submit.textContent = 'Salva modifiche';
    cancel.hidden = false;
    box.open = true;
    box.scrollIntoView?.({ block: 'center' });
    name.focus();
  };
  return box;
}
