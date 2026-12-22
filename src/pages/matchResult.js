import { h } from '../lib/dom.js';
import { getMatch, listAttributes, setMatchResult } from '../lib/api.js';
import { setFlash } from '../lib/flash.js';
import { confirmedPlayers, savedLineup } from '../lib/lineup.js';
import { canEnterResult, missingScorersMessage, validateResult } from '../lib/results.js';
import { errorBox } from '../components/ui.js';

function stepper(value, label, onChange) {
  const output = h('output', { class: 'stepper__value', 'aria-live': 'polite' }, String(value));
  const set = (v) => {
    const next = Math.max(0, Math.min(50, v));
    output.textContent = String(next);
    onChange(next);
  };
  return h('div', { class: 'stepper', role: 'group', 'aria-label': label },
    h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `${label}: meno uno`,
      onClick: () => set(Number(output.textContent) - 1) }, '−'),
    output,
    h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `${label}: più uno`,
      onClick: () => set(Number(output.textContent) + 1) }, '+'));
}

export async function matchResultPage({ supabase, profile, params }) {
  const [match, attributes] = await Promise.all([getMatch(supabase, params.id), listAttributes(supabase)]);
  if (!match) return h('p', { class: 'alert' }, 'Partita non trovata.');
  const back = h('a', { class: 'muted small', href: `#/matches/${match.id}` }, '← Partita');
  if (!canEnterResult(match, profile)) {
    return h('section', { class: 'stack stack--narrow' }, back, h('p', { class: 'alert' },
      'Il risultato lo inseriscono organizzatore o admin, a partita iniziata e non ancora chiusa.'));
  }

  const players = confirmedPlayers(match, attributes);
  const lineup = match.result_at
    ? { a: players.filter((p) => teamOf(p.id) === 'A'), b: players.filter((p) => teamOf(p.id) === 'B') }
    : savedLineup(match, players);
  function teamOf(id) {
    return (match.match_teams || []).find((t) => t.player_id === id)?.team || null;
  }
  if (!lineup) {
    return h('section', { class: 'stack stack--narrow' }, back, h('p', { class: 'notice' },
      'Prima di inserire il risultato salva le squadre con tutti i confermati.'),
      h('a', { class: 'btn btn--primary', href: `#/matches/${match.id}/teams` }, 'Componi squadre'));
  }

  const stats = new Map((match.match_player_stats || []).map((s) => [s.player_id, {
    goals: s.goals, own_goals: s.own_goals, assists: s.assists ?? 0, conceded: s.conceded ?? null, injured: Boolean(s.injured),
  }]));
  const statOf = (id) => stats.get(id) || stats.set(id, { goals: 0, own_goals: 0, assists: 0, conceded: null, injured: false }).get(id);

  const score = (value, label) => h('input', {
    type: 'number', min: 0, max: 99, step: 1, required: true, inputmode: 'numeric', class: 'score-input',
    value: value ?? '', 'aria-label': label,
  });
  const scoreA = score(match.score_a, 'Gol squadra A');
  const scoreB = score(match.score_b, 'Gol squadra B');

  // Gol subiti dal portiere di turno: solo per chi ha fatto un turno in porta (casella), cosi' la maggior parte non ha niente da compilare.
  function goalkeeperControl(p) {
    const turn = statOf(p.id);
    const box = h('input', { type: 'checkbox', 'aria-label': `${p.name} ha fatto un turno in porta` });
    box.checked = turn.conceded != null;
    const counter = stepper(turn.conceded ?? 0, `Gol subiti da ${p.name} in porta`, (v) => { turn.conceded = v; });
    counter.hidden = !box.checked;
    box.addEventListener('change', () => {
      turn.conceded = box.checked ? Number(counter.querySelector('output').textContent) : null;
      counter.hidden = !box.checked;
    });
    return h('span', { class: 'result-row__gk' },
      h('label', { class: 'result-row__label', title: 'Ha fatto un turno in porta' }, box, '🧤'), counter);
  }

  // Infortunio: una casella 🩹 per chi si è fatto male in questa partita (la carta mostra il cerotto finché non torna in campo).
  function injuryControl(p) {
    const turn = statOf(p.id);
    const box = h('input', { type: 'checkbox', 'aria-label': `${p.name} si è fatto male` });
    box.checked = turn.injured;
    box.addEventListener('change', () => { turn.injured = box.checked; });
    return h('label', { class: 'result-row__label result-row__injury', title: 'Si è fatto male in questa partita' }, box, '🩹');
  }

  const playerRow = (p) => h('li', { class: 'result-row' },
    h('span', { class: 'result-row__name' }, p.name),
    h('span', { class: 'result-row__label' }, '⚽'),
    stepper(statOf(p.id).goals, `Gol di ${p.name}`, (v) => { statOf(p.id).goals = v; }),
    h('span', { class: 'result-row__label', title: 'Assist' }, '🅰️'),
    stepper(statOf(p.id).assists, `Assist di ${p.name}`, (v) => { statOf(p.id).assists = v; }),
    h('span', { class: 'result-row__label', title: 'Autogol' }, 'AG'),
    stepper(statOf(p.id).own_goals, `Autogol di ${p.name}`, (v) => { statOf(p.id).own_goals = v; }),
    goalkeeperControl(p),
    injuryControl(p));

  const error = errorBox();
  const submit = h('button', { type: 'submit', class: 'btn btn--primary' }, match.result_at ? 'Salva correzione' : 'Salva risultato');

  const statList = () => [...stats.entries()].map(([player_id, s]) => ({ player_id, ...s }))
    .filter((s) => s.goals > 0 || s.own_goals > 0 || s.assists > 0 || s.conceded != null || s.injured);
  const missingNow = () => missingScorersMessage(Number(scoreA.value), Number(scoreB.value), statList(), teamOf);
  // Avviso sempre aggiornato (non blocca): i gol senza marcatore non entrano in Capocannoniere e Assistman.
  const hint = h('p', { class: 'notice', role: 'status', hidden: true });
  const updateHint = () => {
    const message = scoreA.value === '' || scoreB.value === '' ? null : missingNow();
    hint.textContent = message || '';
    hint.hidden = !message;
  };

  async function onSubmit(event) {
    event.preventDefault();
    const a = Number(scoreA.value);
    const b = Number(scoreB.value);
    const list = statList();
    const invalid = validateResult(a, b, list, teamOf);
    if (invalid) return error.show(invalid);
    const missing = missingNow();
    if (missing && !window.confirm(`${missing}\n\nSalvare lo stesso?`)) return;
    submit.disabled = true;
    error.show('');
    try {
      await setMatchResult(supabase, match.id, { teamsVersion: match.teams_updated_at, scoreA: a, scoreB: b, stats: list });
    } catch (err) {
      error.show(err.message);
      submit.disabled = false;
      return;
    }
    setFlash(match.result_at ? 'Risultato corretto.' : 'Risultato salvato: votazioni aperte per 48 ore.');
    window.location.hash = `#/matches/${match.id}`;
  }

  const form = h('form', { class: 'card form form--wide', onSubmit },
      h('div', { class: 'scoreboard scoreboard--edit' },
        h('span', { class: 'scoreboard__team scoreboard__team--a' }, 'Squadra A'), scoreA,
        h('span', { class: 'scoreboard__sep' }, '–'),
        scoreB, h('span', { class: 'scoreboard__team scoreboard__team--b' }, 'Squadra B')),
      hint,
      h('p', { class: 'muted small' }, 'I marcatori sono facoltativi, ma senza non entrano in Capocannoniere e Assistman: i gol valgono per la propria squadra, gli autogol (AG) per gli avversari. 🅰️ sono gli assist. Con 🧤 segni chi ha fatto un turno in porta e quanti gol ha subito in quel turno. Con 🩹 segni chi si è fatto male: sulla sua carta comparirà un cerotto finché non torna in campo.'),
      h('h2', {}, 'Squadra A'), h('ul', { class: 'result-list' }, lineup.a.map(playerRow)),
      h('h2', {}, 'Squadra B'), h('ul', { class: 'result-list' }, lineup.b.map(playerRow)),
      !match.result_at && h('p', { class: 'notice' }, 'Dopo il salvataggio squadre e presenze si bloccano e si aprono le votazioni per 48 ore.'),
      error,
      h('div', { class: 'btn-row' }, submit, h('a', { class: 'btn btn--ghost', href: `#/matches/${match.id}` }, 'Annulla')),
    );
  // I pulsanti + e − e i punteggi cambiano i dati: l'avviso si rinfresca a ogni tocco o digitazione.
  form.addEventListener('click', updateHint);
  form.addEventListener('input', updateHint);
  updateHint();

  return h('section', { class: 'stack stack--narrow' },
    back,
    h('h1', {}, match.result_at ? 'Correggi risultato' : 'Inserisci risultato'),
    form,
  );
}
