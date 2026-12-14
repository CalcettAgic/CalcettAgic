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

export function stars(value, max = 5) {
  const n = Math.max(0, Math.min(max, Math.round(Number(value) || 0)));
  return h('span', { class: 'stars', 'aria-label': `${n} stelle su ${max}` }, '★'.repeat(n), h('span', { class: 'stars__off' }, '★'.repeat(max - n)));
}

let pickerCount = 0;

// Selettore 1-5 stelle con radio native (frecce da tastiera, un solo tab stop).
// L'elemento espone .value ed emette "input" a ogni cambio.
export function starPicker(initial, label) {
  pickerCount += 1;
  const name = `stars-${pickerCount}`;
  const el = h('fieldset', { class: 'star-picker' }, h('legend', { class: 'sr-only' }, label));
  el.value = initial;
  const items = [1, 2, 3, 4, 5].map((n) => {
    const input = h('input', { type: 'radio', name, value: n, class: 'sr-only', checked: n === initial });
    input.addEventListener('change', () => {
      el.value = n;
      paint();
      el.dispatchEvent(new Event('input'));
    });
    return h('label', { class: 'star-picker__star', title: `${n} stelle` },
      input, h('span', { 'aria-hidden': 'true' }, '★'), h('span', { class: 'sr-only' }, `${n} stelle`));
  });
  function paint() {
    items.forEach((item, i) => item.classList.toggle('is-on', i < el.value));
  }
  paint();
  el.append(...items);
  return el;
}
