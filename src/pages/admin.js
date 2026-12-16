import { h } from '../lib/dom.js';
import {
  adminAddRosterEntry, adminApproveMember, adminClearClaim, adminDeleteRosterEntry, adminListRoster, adminReleaseRosterEntry,
  adminMakeAdmin, adminSetMemberName, adminSetMemberStatus, adminSetViewer, adminUpdateRosterEntry, removeChampion,
} from '../lib/api.js';
import { FOOT_LABELS, ROLE_LABELS } from '../lib/labels.js';
import { overall, overallTier } from '../lib/ratings.js';
import { avatar } from '../components/avatar.js';
import { championUploader } from '../components/championAdmin.js';
import { notificationSettingsCard, pendingEmailsCard } from '../components/emailPrefs.js';
import { backupCard } from '../components/backupCard.js';
import { peekFlash } from '../lib/flash.js';
import { errorBox, options, roleChip } from '../components/ui.js';

const STATUS_LABELS = { pending: 'In attesa', active: 'Attivo', viewer: 'Spettatore', rejected: 'Rifiutato', disabled: 'Disattivato' };
// Overall di un collega in elenco, se un admin ha già impostato le sue caratteristiche.
const overallOf = (entry) => overall(entry.attributes, entry.preferred_role);
const ROSTER_STATES = {
  free: ['Libero', 'chip--waitlist'],
  requested: ['Richiesto', 'chip--maybe'],
  claimed: ['Preso', 'chip--confirmed'],
};

const ACTIONS = {
  pending: [['active', 'Approva', 'btn--primary'], ['rejected', 'Rifiuta', 'btn--danger']],
  active: [['disabled', 'Disattiva', 'btn--danger']],
  viewer: [['disabled', 'Disattiva', 'btn--danger']],
  rejected: [['active', 'Approva', 'btn--primary']],
  disabled: [['active', 'Riattiva', 'btn--primary']],
};

export async function adminPage({ supabase, profile, refresh }) {
  const { data, error } = await supabase.rpc('admin_list_members');
  if (error) return h('p', { class: 'alert', role: 'alert' }, `Errore: ${error.message}`);
  const roster = await adminListRoster(supabase).catch((err) => ({ error: err.message }));

  const message = errorBox();

  // Esegue un'azione, poi ricarica la pagina; mostra l'errore in alto se fallisce.
  async function act(button, action) {
    if (button) button.disabled = true;
    message.show('');
    try {
      await action();
      refresh();
    } catch (err) {
      message.show(err.message);
      if (button) button.disabled = false;
    }
  }

  const setStatus = (member, status, button) => act(button, () =>
    adminSetMemberStatus(supabase, member.id, status, member.claim_entry_id || null));

  const button = (label, variant, onClick) => {
    const el = h('button', { class: `btn btn--sm ${variant}`, type: 'button' }, label);
    el.addEventListener('click', () => onClick(el));
    return el;
  };

  // Colleghi dell'elenco ancora liberi (non presi): a uno di loro si abbina chi chiede l'accesso.
  const freeEntries = Array.isArray(roster) ? roster.filter((e) => e.state !== 'claimed') : [];

  // Richiesta di accesso: gli admin decidono da soli chi è la persona (scegliendo dall'elenco) e confermano, oppure rifiutano.
  const NEW_PLAYER = '__new';
  const pendingRow = (member) => {
    const select = h('select', { 'aria-label': `Chi è ${member.full_name || member.email}?` },
      options([['', 'Scegli chi è…'], ...freeEntries.map((e) => [e.id, e.full_name]), [NEW_PLAYER, 'Nessuno dell\'elenco (nuovo giocatore)']],
        member.claim_entry_id || ''));
    const chosen = () => freeEntries.find((e) => e.id === select.value);
    const confirm = button('Conferma', 'btn--primary', (el) => {
      if (!select.value) { window.alert('Scegli prima chi è, oppure "Nessuno dell\'elenco".'); return; }
      const entry = chosen();
      const who = member.full_name || member.email;
      const question = entry
        ? `Confermi che ${who} è ${entry.full_name}?`
        : `Approvare ${who} come nuovo giocatore, senza collegarlo a nessuno dell'elenco?`;
      if (window.confirm(question)) act(el, () => adminApproveMember(supabase, member.id, entry ? entry.id : null));
    });
    const isViewer = member.status === 'viewer';
    // Uno spettatore ha già la sua risposta: la scelta di "chi è" resta bloccata finché non si preme "Rendi giocatore", così non si promuove per sbaglio.
    const promote = isViewer && button('Rendi giocatore', 'btn--ghost', (el) => {
      select.hidden = false;
      confirm.hidden = false;
      el.hidden = true;
    });
    if (isViewer) {
      select.hidden = true;
      confirm.hidden = true;
    }
    // Una richiesta si approva come giocatore (Conferma) o come spettatore in sola lettura; uno spettatore si promuove o si disattiva.
    const reject = isViewer
      ? button('Disattiva', 'btn--danger', (el) => setStatus(member, 'disabled', el))
      : button('Rifiuta', 'btn--danger', (el) => setStatus(member, 'rejected', el));
    const watcher = !isViewer && button('Spettatore', 'btn--ghost', (el) => {
      if (window.confirm(`Approvare ${member.full_name || member.email} come spettatore? Vedrà partite, classifiche e giocatori in sola lettura, senza highlights.`)) {
        act(el, () => adminSetViewer(supabase, member.id));
      }
    });
    const rename = button('Nome', 'btn--ghost', (el) => {
      const name = window.prompt('Nome e cognome:', member.full_name || '');
      if (name != null && name.trim() && name.trim() !== member.full_name) act(el, () => adminSetMemberName(supabase, member.id, name));
    });
    return h('li', { class: 'member member--request' },
      avatar(member, 40),
      h('div', { class: 'member__info' },
        h('span', { class: 'claim-note' }, isViewer ? '👀 Spettatore (sola lettura)' : '🙋 Sta provando ad accedere'),
        h('strong', {}, member.full_name || '(senza nome)'),
        h('span', { class: 'muted small' }, member.email)),
      h('div', { class: 'request__choose' }, select, h('div', { class: 'member__actions' }, confirm, watcher, promote, reject, rename)));
  };

  const row = (member) =>
    member.status === 'pending' || member.status === 'viewer' ? pendingRow(member) : h('li', { class: 'member' },
      avatar(member, 40),
      h('div', { class: 'member__info' },
        h('strong', {}, member.full_name || '(senza nome)'),
        h('span', { class: 'muted small' }, member.email),
        member.status === 'pending' && member.claim_name
          && h('span', { class: 'claim-note' }, `🙋 Dice di essere: ${member.claim_name}`),
      ),
      h('span', { class: `chip chip--${member.status}` }, STATUS_LABELS[member.status]),
      h('div', { class: 'member__actions' },
        button('Nome', 'btn--ghost', (el) => {
          const name = window.prompt('Nome e cognome:', member.full_name || '');
          if (name != null && name.trim() && name.trim() !== member.full_name) {
            act(el, () => adminSetMemberName(supabase, member.id, name));
          }
        }),
        member.status === 'pending' && member.claim_entry_id
          && button('Togli richiesta', 'btn--ghost', (el) => act(el, () => adminClearClaim(supabase, member.id))),
        member.app_role === 'admin'
          ? h('span', { class: 'chip' }, 'Admin')
          : [
            member.status === 'active' && button('Rendi admin', 'btn--ghost', (el) => {
              if (window.confirm(`Rendere ${member.full_name} admin? Potrà fare tutto quello che fai tu. Per togliere i permessi serve intervenire sul database.`)) {
                act(el, () => adminMakeAdmin(supabase, member.id));
              }
            }),
            ...ACTIONS[member.status].map(([status, label, variant]) => button(label, variant, (el) => setStatus(member, status, el))),
          ]),
    );

  const section = (title, members) =>
    h('div', { class: 'card' },
      h('h2', {}, `${title} (${members.length})`),
      members.length
        ? h('ul', { class: 'member-list' }, members.map(row))
        : h('p', { class: 'muted' }, 'Nessuno.'),
    );

  const by = (status) => data.filter((m) => m.status === status);

  // Sezioni poco usate (disattivati, rifiutati) e strumenti: chiusi di partenza, si aprono con un tocco.
  const fold = (title, content, { open = false } = {}) =>
    h('details', { class: 'card admin-fold', open }, h('summary', {}, title), h('div', { class: 'admin-fold__body' }, content));
  const foldedMembers = (title, members) => fold(`${title} (${members.length})`,
    members.length ? h('ul', { class: 'member-list' }, members.map(row)) : h('p', { class: 'muted' }, 'Nessuno.'));

  const tile = (label, value, { alert = false } = {}) => h('div', { class: `admin-tile ${alert ? 'is-alert' : ''}` },
    h('strong', {}, String(value)), h('span', {}, label));

  return h('section', { class: 'stack' },
    h('h1', {}, 'Gestione membri'),
    peekFlash() && h('p', { class: 'notice', role: 'status' }, peekFlash()),
    h('div', { class: 'admin-tiles' },
      tile('Membri attivi', by('active').length),
      tile('Richieste in attesa', by('pending').length, { alert: by('pending').length > 0 }),
      tile('Admin', data.filter((m) => m.app_role === 'admin' && m.status === 'active').length)),
    h('div', { class: 'btn-row' },
      h('a', { class: 'btn btn--ghost', href: '#/admin/ratings' }, '⭐ Valutazione base dei giocatori'),
      h('a', { class: 'btn btn--ghost', href: '#/highlights' }, '🎬 Highlights')),
    pendingEmailsCard({ supabase, profile, refresh }),
    message,
    section('Richieste in attesa', by('pending')),
    rosterCard({ supabase, roster, act, button }),
    section('Membri attivi', by('active')),
    by('viewer').length > 0 && section('Spettatori', by('viewer')),
    foldedMembers('Disattivati', by('disabled')),
    foldedMembers('Rifiutati', by('rejected')),
    fold('✉️ Avvisi via email', notificationSettingsCard({ supabase })),
    fold('💾 Copia dei dati', backupCard({ supabase })),
  );
}

// La pagina si ricarica dopo ogni azione: la bozza del form vive fuori, così non si perde per azioni non correlate.
const EMPTY_DRAFT = { editing: null, name: '', role: '', foot: '' };
let draft = { ...EMPTY_DRAFT };

// Elenco dei colleghi creati in anticipo: al primo accesso ognuno sceglie il proprio nome e un admin conferma.
function rosterCard({ supabase, roster, act, button }) {
  if (roster?.error) return h('p', { class: 'alert' }, `Elenco colleghi non disponibile: ${roster.error}`);

  const name = h('input', { type: 'text', maxlength: 100, placeholder: 'Nome e cognome', 'aria-label': 'Nome e cognome', required: true });
  const role = h('select', { 'aria-label': 'Ruolo preferito' }, options([['', 'Ruolo (facoltativo)'], ...Object.entries(ROLE_LABELS)], ''));
  const foot = h('select', { 'aria-label': 'Piede preferito' }, options([['', 'Piede (facoltativo)'], ...Object.entries(FOOT_LABELS)], ''));
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Aggiungi');
  const cancel = h('button', { class: 'btn btn--ghost', type: 'button', hidden: true }, 'Annulla modifica');

  function show() {
    name.value = draft.name;
    role.value = draft.role;
    foot.value = draft.foot;
    submit.textContent = draft.editing ? 'Salva modifica' : 'Aggiungi';
    cancel.hidden = !draft.editing;
  }
  const remember = () => { draft = { ...draft, name: name.value, role: role.value, foot: foot.value }; };
  for (const field of [name, role, foot]) field.addEventListener('input', remember);

  function reset() {
    draft = { ...EMPTY_DRAFT };
    show();
  }
  cancel.addEventListener('click', reset);
  show();

  const form = h('form', { class: 'roster-form', onSubmit: (event) => {
    event.preventDefault();
    const values = { fullName: name.value, role: role.value, foot: foot.value };
    const editing = draft.editing;
    act(submit, async () => {
      await (editing ? adminUpdateRosterEntry(supabase, editing, values) : adminAddRosterEntry(supabase, values));
      draft = { ...EMPTY_DRAFT };
    });
  } }, name, role, foot, h('div', { class: 'btn-row' }, submit, cancel));

  const item = (entry) => {
    const [label, tone] = ROSTER_STATES[entry.state];
    // Il campioncino del collega si carica prima del suo accesso; dopo la conferma passa al profilo e si gestisce da lì.
    const champion = entry.state !== 'claimed' && h('details', { class: 'member__champion' },
      h('summary', {}, entry.champion_path ? 'Campioncino caricato · modifica' : 'Campioncino · carica'),
      championUploader({ supabase, player: entry, kind: 'roster' }));
    return h('li', { class: 'member' },
      avatar({ full_name: entry.full_name, champion_path: entry.champion_path }, 40),
      h('div', { class: 'member__info' },
        h('strong', {}, entry.full_name),
        entry.member?.email && h('span', { class: 'muted small' }, entry.member.email)),
      roleChip(entry.preferred_role),
      h('span', { class: `chip ${tone}` }, label),
      entry.state !== 'claimed' && h('span', { class: `ovr ovr--sm ovr--${overallTier(overallOf(entry))}`, title: entry.attributes ? 'Overall impostato' : 'Valutazione non ancora impostata' },
        overallOf(entry) == null ? '–' : String(overallOf(entry))),
      h('div', { class: 'member__actions' },
        entry.state !== 'claimed' && h('a', { class: 'btn btn--sm btn--ghost', href: `#/admin/roster/${entry.id}/ratings` }, 'Valutazioni'),
        entry.state === 'free' && button('Modifica', 'btn--ghost', () => {
          draft = { editing: entry.id, name: entry.full_name, role: entry.preferred_role || '', foot: entry.foot || '' };
          show();
          name.focus();
        }),
        entry.state === 'free' && button('Elimina', 'btn--danger', (el) => {
          if (window.confirm(`Eliminare ${entry.full_name} dall'elenco?`)) {
            act(el, async () => {
              // Il file del campioncino non resta nell'archivio: si toglie prima, e se non riesce si elimina comunque il collega.
              if (entry.champion_path) await removeChampion(supabase, entry.id, 'roster').catch(() => {});
              await adminDeleteRosterEntry(supabase, entry.id);
            });
          }
        }),
        entry.state === 'claimed' && button('Scollega', 'btn--danger', (el) => {
          if (window.confirm(`${entry.full_name} è stato preso da ${entry.member?.email || 'un account'}. Scollegarlo? Quell'account tornerà in attesa e dovrà scegliere di nuovo.`)) {
            act(el, () => adminReleaseRosterEntry(supabase, entry.id, entry.member?.id));
          }
        })),
      champion || null,
    );
  };

  const free = roster.filter((e) => e.state === 'free').length;
  return h('div', { class: 'card' },
    h('h2', {}, `Elenco colleghi (${roster.length})`),
    h('p', { class: 'muted small' },
      'Crea qui i colleghi in anticipo. Al primo accesso ognuno sceglie il proprio nome e voi confermate; poi il suo account resta legato a quel profilo. Nome e cognome li cambiano solo gli admin.'),
    form,
    roster.length
      ? h('ul', { class: 'member-list' }, roster.map(item))
      : h('p', { class: 'muted' }, 'Nessun collega in elenco.'),
    roster.length > 0 && h('p', { class: 'muted small' }, `${free} ancora liberi.`));
}
