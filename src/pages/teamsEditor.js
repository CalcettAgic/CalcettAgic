import { h } from '../lib/dom.js';
import { getMatch, listAttributes, saveTeams } from '../lib/api.js';
import { setFlash } from '../lib/flash.js';
import { defaultFormation, formationsFor, isValidFormation } from '../lib/formations.js';
import { canManage } from '../lib/matches.js';
import { confirmedPlayers, savedLineup, toAssignments } from '../lib/lineup.js';
import { applyRotation, moveInRotation, normalizeRotation } from '../lib/rotation.js';
import { assignSlots, balanceTeams, randomTeams, shuffle } from '../lib/teams.js';
import { gkRotation } from '../components/gkRotation.js';
import { pitch } from '../components/pitch.js';
import { openPlayerSheet } from '../components/playerSheet.js';
import { teamComparison } from '../components/teamComparison.js';
import { errorBox, options } from '../components/ui.js';

export async function teamsEditorPage({ supabase, profile, params }) {
  const [match, attributes] = await Promise.all([getMatch(supabase, params.id), listAttributes(supabase)]);
  if (!match) return h('p', { class: 'alert' }, 'Partita non trovata.');
  if (!canManage(match, profile)) return h('p', { class: 'alert' }, 'Solo l\'organizzatore o un admin può comporre le squadre.');

  const players = confirmedPlayers(match, attributes);
  const back = h('a', { class: 'muted small', href: `#/matches/${match.id}` }, '← Partita');
  if (players.length < 4) {
    return h('section', { class: 'stack' }, back, h('h1', {}, 'Squadre'),
      h('p', { class: 'notice' }, `Servono almeno 4 confermati per comporre le squadre (ora ${players.length}).`));
  }

  const state = {
    a: [], b: [], formationA: null, formationB: null, rotationA: [], rotationB: [],
    locks: {}, selected: null, dirty: false,
  };
  const error = errorBox();
  const view = h('div', { class: 'stack' });

  // Mantiene il modulo se valido per la nuova dimensione, altrimenti usa il primo disponibile.
  function arrange(a, b, keepSlots = false) {
    state.formationA = isValidFormation(state.formationA, a.length) ? state.formationA : defaultFormation(a.length);
    state.formationB = isValidFormation(state.formationB, b.length) ? state.formationB : defaultFormation(b.length);
    state.a = keepSlots ? a : assignSlots(a, state.formationA);
    state.b = keepSlots ? b : assignSlots(b, state.formationB);
  }

  const saved = savedLineup(match, players);
  if (saved) {
    state.formationA = saved.formationA;
    state.formationB = saved.formationB;
    state.rotationA = saved.rotationA;
    state.rotationB = saved.rotationB;
    arrange(saved.a, saved.b, true);
  } else {
    const { a, b } = balanceTeams(players);
    arrange(a, b);
    state.dirty = true;
  }
  syncRotations();

  // Il primo del turno in porta è sempre chi occupa il posto "porta" del modulo.
  function syncRotations() {
    state.rotationA = normalizeRotation(state.a, state.rotationA);
    state.rotationB = normalizeRotation(state.b, state.rotationB);
  }

  function setRotation(side, rotation) {
    run(() => {
      const key = side === 'A' ? 'a' : 'b';
      const result = applyRotation(state[key], rotation);
      state[key] = result.team;
      state[side === 'A' ? 'rotationA' : 'rotationB'] = result.rotation;
    });
  }

  // Dopo il ridisegno il focus resta sul pulsante del giocatore spostato (o sull'altro se agli estremi).
  function restoreFocus(playerId, dir) {
    const find = (d) => view.querySelector(`[data-rot-player="${CSS.escape(playerId)}"][data-dir="${d}"]`);
    const target = [find(dir), find(dir === 'up' ? 'down' : 'up')].find((b) => b && !b.disabled);
    target?.focus();
  }

  // Un giocatore bloccato resta bloccato nella squadra in cui si trova ora.
  function syncLocks() {
    const next = {};
    for (const id of Object.keys(state.locks)) next[id] = state.a.some((p) => p.id === id) ? 'A' : 'B';
    state.locks = next;
  }

  function run(fn) {
    try {
      error.show('');
      fn();
      syncLocks();
      syncRotations();
      state.selected = null;
      state.dirty = true;
    } catch (err) {
      error.show(err.message);
    }
    render();
  }

  // Tocca un giocatore, poi un altro: stessa squadra = scambio di posizione; squadre diverse = scambio di squadra.
  function onSelect(id) {
    if (!state.selected || state.selected === id) {
      state.selected = state.selected === id ? null : id;
      return render();
    }
    const find = (pid) => (state.a.some((p) => p.id === pid) ? ['a', state.a.findIndex((p) => p.id === pid)]
      : ['b', state.b.findIndex((p) => p.id === pid)]);
    const [t1, i1] = find(state.selected);
    const [t2, i2] = find(id);
    run(() => {
      const first = state[t1][i1];
      state[t1][i1] = state[t2][i2];
      state[t2][i2] = first;
    });
  }

  function move(id) {
    const fromA = state.a.some((p) => p.id === id);
    const [from, to] = fromA ? [state.a, state.b] : [state.b, state.a];
    if (from.length - 1 < to.length) return error.show('Le squadre non possono avere più di un giocatore di differenza.');
    if (from.length - 1 < 2) return error.show('Ogni squadra deve avere almeno 2 giocatori.');
    run(() => {
      const player = from.find((p) => p.id === id);
      const nextFrom = from.filter((p) => p.id !== id);
      const nextTo = [...to, player];
      arrange(fromA ? nextFrom : nextTo, fromA ? nextTo : nextFrom);
    });
  }

  function toggleLock(id) {
    const team = state.a.some((p) => p.id === id) ? 'A' : 'B';
    state.locks = { ...state.locks };
    if (state.locks[id]) delete state.locks[id];
    else state.locks[id] = team;
    render();
  }

  const formationSelect = (side) => {
    const team = side === 'A' ? state.a : state.b;
    const key = side === 'A' ? 'formationA' : 'formationB';
    const select = h('select', { 'aria-label': `Modulo squadra ${side}` },
      options(formationsFor(team.length).map((f) => [f, f]), state[key]));
    select.addEventListener('change', () => run(() => {
      state[key] = select.value;
      if (side === 'A') state.a = assignSlots(state.a, select.value);
      else state.b = assignSlots(state.b, select.value);
    }));
    return h('label', { class: 'field' }, h('span', { class: 'field__label' }, `Modulo squadra ${side}`), select);
  };

  const rosterItem = (p, side) => h('li', { class: 'roster__item' },
    h('span', { class: `roster__dot roster__dot--${side}` }),
    h('span', { class: 'roster__name' }, p.name, p.rated ? '' : ' (non valutato)'),
    h('span', { class: 'roster__ovr' }, String(Math.round(p.overall))),
    h('button', { type: 'button', class: `btn btn--sm ${state.locks[p.id] ? 'btn--primary' : 'btn--ghost'}`,
      'aria-pressed': String(Boolean(state.locks[p.id])), onClick: () => toggleLock(p.id) }, state.locks[p.id] ? '📌 Bloccato' : 'Blocca'),
    h('button', { type: 'button', class: 'btn btn--sm btn--ghost', onClick: () => move(p.id) }, side === 'A' ? '→ B' : '→ A'),
  );

  const submit = h('button', { type: 'button', class: 'btn btn--primary' }, 'Salva squadre');
  submit.addEventListener('click', async () => {
    // Durante il salvataggio l'editor è bloccato: nessuna modifica può andare persa.
    view.inert = true;
    submit.disabled = true;
    error.show('');
    try {
      await saveTeams(supabase, match.id, {
        formationA: state.formationA,
        formationB: state.formationB,
        assignments: toAssignments(state.a, state.b, state.rotationA, state.rotationB),
      });
    } catch (err) {
      view.inert = false;
      error.show(err.message);
      submit.disabled = false;
      return;
    }
    setFlash('Squadre salvate.');
    window.location.hash = `#/matches/${match.id}`;
  });

  function render() {
    const selectedName = [...state.a, ...state.b].find((p) => p.id === state.selected)?.name;
    const selectedIsGuest = [...state.a, ...state.b].find((p) => p.id === state.selected)?.isGuest;
    view.replaceChildren(
      h('div', { class: 'card' },
        h('h2', {}, 'Genera'),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn btn--primary',
            onClick: () => run(() => { const r = balanceTeams(players, { locks: state.locks }); arrange(r.a, r.b); }) }, '⚖️ Equilibrate'),
          h('button', { type: 'button', class: 'btn',
            onClick: () => run(() => { const r = randomTeams(players, { locks: state.locks }); arrange(r.a, r.b); }) }, '🎲 Casuali')),
        h('p', { class: 'muted small' }, 'I giocatori bloccati restano nella loro squadra quando rigeneri.')),
      error,
      h('div', { class: 'teams-layout' },
        h('div', { class: 'stack' },
          h('div', { class: 'grid grid--2' }, formationSelect('A'), formationSelect('B')),
          h('p', { class: 'muted small' }, selectedName
            ? [`Selezionato: ${selectedName}. Tocca un altro giocatore per scambiarli. `,
              !selectedIsGuest && h('button', { type: 'button', class: 'btn btn--sm btn--ghost', onClick: () => openPlayerSheet({ supabase, profile, playerId: state.selected }) }, '📋 Apri la scheda')]
            : 'Tocca due giocatori per scambiarli (posizione o squadra).'),
          pitch({ ...state, selectedId: state.selected, onSelect })),
        h('div', { class: 'stack' },
          h('div', { class: 'card' }, teamComparison(state.a, state.b)),
          h('div', { class: 'card grid grid--2' },
            ['A', 'B'].map((side) => {
              const rotation = side === 'A' ? state.rotationA : state.rotationB;
              return gkRotation({
                side,
                team: side === 'A' ? state.a : state.b,
                rotation,
                onMove: (i, delta) => {
                  setRotation(side, moveInRotation(rotation, i, delta));
                  restoreFocus(rotation[i], delta < 0 ? 'up' : 'down');
                },
                onShuffle: () => setRotation(side, shuffle(rotation)),
              });
            })),
          h('div', { class: 'card' },
            h('h2', {}, 'Squadra A'), h('ul', { class: 'roster' }, state.a.map((p) => rosterItem(p, 'A'))),
            h('h2', {}, 'Squadra B'), h('ul', { class: 'roster' }, state.b.map((p) => rosterItem(p, 'B')))))),
      h('div', { class: 'btn-row sticky-actions' },
        submit,
        state.dirty && h('span', { class: 'muted small' }, 'Modifiche non salvate'),
        h('a', { class: 'btn btn--ghost', href: `#/matches/${match.id}` }, 'Annulla')),
    );
  }

  render();
  return h('section', { class: 'stack' }, back, h('h1', {}, 'Componi squadre'), view);
}
