import { h } from '../lib/dom.js';
import { ROLE_LABELS, ROLE_SHORT } from '../lib/labels.js';

export function roleChip(role) {
  if (!role) return null;
  return h('span', { class: `chip role role--${role}`, title: ROLE_LABELS[role] }, ROLE_SHORT[role]);
}

export function field(label, control, hint) {
  return h('label', { class: 'field' },
    h('span', { class: 'field__label' }, label),
    control,
    hint && h('span', { class: 'muted small' }, hint),
  );
}

export function options(entries, selected) {
  return entries.map(([value, label]) => h('option', { value, selected: String(value) === String(selected ?? '') }, label));
}

export function errorBox() {
  const box = h('p', { class: 'alert', hidden: true, role: 'alert' });
  box.show = (msg) => {
    box.textContent = msg;
    box.hidden = !msg;
  };
  return box;
}
