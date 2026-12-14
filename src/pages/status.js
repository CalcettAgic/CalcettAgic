import { h } from '../lib/dom.js';
import { cancelRosterClaim, claimRosterEntry, getFreeRoster } from '../lib/api.js';
import { errorBox, options } from '../components/ui.js';

// Chi è in attesa: può dire chi è scegliendo il proprio nome dall'elenco creato dagli admin.
export async function pendingPage({ supabase, refresh }) {
  let roster = null;
  try {
    roster = await getFreeRoster(supabase);
  } catch {
    roster = null;
  }

  const error = errorBox();
  const reload = h('button', { class: 'btn btn--ghost', type: 'button', onClick: refresh }, 'Controlla di nuovo');

  async function run(action) {
    error.show('');
    try {
      await action();
      refresh();
    } catch (err) {
      error.show(err.message);
    }
  }

  const chosen = roster?.mine
    ? [
      h('h1', {}, 'Richiesta inviata'),
      h('p', {}, 'Hai scelto: ', h('strong', {}, roster.mine.full_name)),
      h('p', { class: 'muted' }, 'Un admin deve confermare che sei tu. Appena fatto, potrai entrare.'),
      h('div', { class: 'btn-row' }, reload,
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => run(() => cancelRosterClaim(supabase)) }, 'Cambia scelta')),
    ]
    : null;

  const picker = !chosen && roster?.entries?.length
    ? (() => {
      const select = h('select', { 'aria-label': 'Chi sei?' },
        options([['', 'Scegli il tuo nome'], ...roster.entries.map((e) => [e.id, e.full_name])], ''));
      const confirm = h('button', { class: 'btn btn--primary', type: 'button' }, 'Sono io');
      confirm.addEventListener('click', () => {
        const entry = roster.entries.find((e) => e.id === select.value);
        if (!entry) return error.show('Scegli il tuo nome dall\'elenco.');
        if (window.confirm(`Confermi di essere ${entry.full_name}? Un admin controllerà la tua scelta.`)) {
          run(() => claimRosterEntry(supabase, entry.id));
        }
      });
      return [
        h('h1', {}, 'Chi sei?'),
        h('p', { class: 'muted' }, 'I tuoi colleghi sono già in elenco: scegli il tuo nome. Un admin confermerà la scelta.'),
        select,
        confirm,
        h('p', { class: 'muted small' }, 'Non ti trovi in elenco? Non serve fare altro: un admin ti approverà come nuovo membro.'),
        h('div', { class: 'btn-row' }, reload),
      ];
    })()
    : null;

  const waiting = chosen || picker || [
    h('h1', {}, 'Richiesta inviata'),
    h('p', { class: 'muted' }, 'Il tuo accesso è in attesa di approvazione da parte di un admin. Torna più tardi.'),
    reload,
  ];

  return h('section', { class: 'center' }, h('div', { class: 'card card--hero' }, waiting, error));
}

export function blockedPage() {
  return h('section', { class: 'center' },
    h('div', { class: 'card' },
      h('h1', {}, 'Accesso non disponibile'),
      h('p', { class: 'muted' }, 'Il tuo account non è abilitato. Contatta un admin per maggiori informazioni.'),
    ),
  );
}

export function setupPage() {
  return h('section', { class: 'center' },
    h('div', { class: 'card' },
      h('h1', {}, 'Configurazione mancante'),
      h('p', { class: 'muted' }, 'Imposta VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (vedi README).'),
    ),
  );
}
