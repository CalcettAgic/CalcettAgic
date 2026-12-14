import { h } from '../lib/dom.js';
import { avatar } from '../components/avatar.js';

const STATUS_LABELS = { pending: 'In attesa', active: 'Attivo', rejected: 'Rifiutato', disabled: 'Disattivato' };

const ACTIONS = {
  pending: [['active', 'Approva', 'btn--primary'], ['rejected', 'Rifiuta', 'btn--danger']],
  active: [['disabled', 'Disattiva', 'btn--danger']],
  rejected: [['active', 'Approva', 'btn--primary']],
  disabled: [['active', 'Riattiva', 'btn--primary']],
};

export async function adminPage({ supabase, refresh }) {
  const { data, error } = await supabase.rpc('admin_list_members');
  if (error) return h('p', { class: 'alert', role: 'alert' }, `Errore: ${error.message}`);

  const message = h('p', { class: 'alert', hidden: true, role: 'alert' });

  async function setStatus(member, status, button) {
    button.disabled = true;
    const { error: err } = await supabase.rpc('admin_set_member_status', { target: member.id, new_status: status });
    if (err) {
      message.textContent = `Errore: ${err.message}`;
      message.hidden = false;
      button.disabled = false;
      return;
    }
    refresh();
  }

  const row = (member) =>
    h('li', { class: 'member' },
      avatar(member, 40),
      h('div', { class: 'member__info' },
        h('strong', {}, member.full_name || '(senza nome)'),
        h('span', { class: 'muted small' }, member.email),
      ),
      h('span', { class: `chip chip--${member.status}` }, STATUS_LABELS[member.status]),
      member.app_role === 'admin'
        ? h('span', { class: 'chip' }, 'Admin')
        : h('div', { class: 'member__actions' },
            ACTIONS[member.status].map(([status, label, variant]) => {
              const button = h('button', { class: `btn ${variant}`, type: 'button' }, label);
              button.addEventListener('click', () => setStatus(member, status, button));
              return button;
            }),
          ),
    );

  const section = (title, members) =>
    h('div', { class: 'card' },
      h('h2', {}, `${title} (${members.length})`),
      members.length
        ? h('ul', { class: 'member-list' }, members.map(row))
        : h('p', { class: 'muted' }, 'Nessuno.'),
    );

  const by = (status) => data.filter((m) => m.status === status);

  return h('section', { class: 'stack' },
    h('h1', {}, 'Gestione membri'),
    message,
    section('Richieste in attesa', by('pending')),
    section('Membri attivi', by('active')),
    section('Disattivati', by('disabled')),
    section('Rifiutati', by('rejected')),
  );
}
