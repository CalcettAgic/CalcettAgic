import { h } from '../lib/dom.js';
import { getMatch, getMatchSummary, getMyVotes, listAttributes, submitRatings } from '../lib/api.js';
import { setFlash } from '../lib/flash.js';
import { confirmedPlayers } from '../lib/lineup.js';
import { RATING_FIELDS, isInRoster, matchPhase, timeLeft } from '../lib/results.js';
import { avatar } from '../components/avatar.js';
import { miniCard } from '../components/miniCard.js';
import { errorBox, starPicker } from '../components/ui.js';

const VOTES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// Pulsanti 1-10 come radio native: tastiera con le frecce, un solo tab stop per giocatore.
function voteScale(name, initial, label, onChange) {
  return h('fieldset', { class: 'vote-scale' },
    h('legend', { class: 'sr-only' }, label),
    VOTES.map((v) => {
      const input = h('input', { type: 'radio', name, value: v, class: 'sr-only', checked: v === initial });
      input.addEventListener('change', () => onChange(v));
      return h('label', { class: `vote-scale__item vote-scale__item--${v < 6 ? 'low' : v < 8 ? 'mid' : 'high'}` },
        input, h('span', {}, String(v)));
    }));
}

export async function matchVotePage({ supabase, profile, params }) {
  const [match, attributes, mine] = await Promise.all([
    getMatch(supabase, params.id), listAttributes(supabase), getMyVotes(supabase, params.id),
  ]);
  if (!match) return h('p', { class: 'alert' }, 'Partita non trovata.');
  const back = h('a', { class: 'muted small', href: `#/matches/${match.id}` }, '← Partita');
  if (matchPhase(match) !== 'voting') return h('section', { class: 'stack' }, back, h('p', { class: 'alert' }, 'Le votazioni non sono aperte.'));
  if (!isInRoster(match, profile.id)) return h('section', { class: 'stack' }, back, h('p', { class: 'alert' }, 'Può votare solo chi ha giocato.'));

  const teamOf = (id) => (match.match_teams || []).find((t) => t.player_id === id)?.team;
  const candidates = confirmedPlayers(match, attributes).filter((p) => p.id !== profile.id && teamOf(p.id));
  // Gli esterni non si votano (non hanno medie): si possono solo scegliere come MVP.
  const others = candidates.filter((p) => !p.isGuest);
  const previous = new Map(mine.ratings.map((r) => [r.ratee_id, r]));

  // Stato per giocatore: voto generale + sotto-voti. Un sotto-voto non toccato resta null
  // (= uguale al generale) e segue il generale anche dopo una riapertura.
  const votes = new Map(others.map((p) => {
    const old = previous.get(p.id);
    return [p.id, {
      overall: old?.overall ?? null,
      details: Object.fromEntries(RATING_FIELDS.map(([k]) => [k, old?.[k] ?? null])),
    }];
  }));
  let mvp = mine.mvp;
  let intensity = mine.feedback?.intensity ?? null;
  let fun = mine.feedback?.fun ?? null;
  const progress = h('p', { class: 'vote-progress', 'aria-live': 'polite' });
  const updateProgress = () => {
    const done = [...votes.values()].filter((v) => v.overall).length;
    progress.textContent = `Hai votato ${done} giocatori su ${others.length}`;
  };

  const playerBlock = (p) => {
    const state = votes.get(p.id);
    const detailOutputs = {};
    const customCount = () => RATING_FIELDS.filter(([k]) => state.details[k] != null).length;
    const toggle = h('button', { type: 'button', class: 'btn btn--sm btn--ghost vote-details__toggle', 'aria-expanded': 'false' });
    const paintToggle = () => {
      const n = customCount();
      toggle.disabled = !state.overall;
      toggle.textContent = !state.overall
        ? 'Dettagli (facoltativi) – prima scegli il voto generale'
        : `Dettagli (facoltativi)${n ? ` · ${n} ritoccati` : ''} ${details.hidden ? '▾' : '▴'}`;
    };
    const details = h('div', { class: 'vote-details', hidden: true },
      h('p', { class: 'muted small' },
        'Facoltativi: partono dal voto generale. Ritocca solo se serve; se poi cambi il voto generale, i dettagli che hai ritoccato restano come li hai messi.'),
      RATING_FIELDS.map(([key, label]) => {
        const value = state.details[key] ?? state.overall ?? 6;
        const output = h('output', { class: 'slider__value' }, String(value));
        const input = h('input', { type: 'range', min: 1, max: 10, step: 1, value, 'aria-label': `${label} di ${p.name}` });
        input.addEventListener('input', () => {
          state.details[key] = Number(input.value);
          output.textContent = input.value;
          paintToggle();
        });
        detailOutputs[key] = { input, output };
        return h('label', { class: 'slider' }, h('span', { class: 'slider__label' }, label), input, output);
      }));
    toggle.addEventListener('click', () => {
      details.hidden = !details.hidden;
      toggle.setAttribute('aria-expanded', String(!details.hidden));
      paintToggle();
    });
    paintToggle();

    const onOverall = (v) => {
      state.overall = v;
      for (const [key] of RATING_FIELDS) {
        if (state.details[key] != null) continue;
        detailOutputs[key].input.value = v;
        detailOutputs[key].output.textContent = String(v);
      }
      card.classList.remove('is-missing');
      paintToggle();
      updateProgress();
    };

    const card = h('li', { class: `vote-card vote-card--${teamOf(p.id)}`, 'data-player': p.id },
      h('div', { class: 'vote-card__head' },
        avatar(p, 40),
        h('strong', { class: 'vote-card__name' }, p.name)),
      h('p', { class: 'vote-step' }, h('span', { class: 'vote-step__n' }, '1'), 'Voto generale ', h('span', { class: 'vote-step__tag vote-step__tag--req' }, 'obbligatorio')),
      voteScale(`vote-${p.id}`, state.overall, `Voto a ${p.name}`, onOverall),
      toggle,
      details,
    );
    return card;
  };

  const error = errorBox();
  const submit = h('button', { type: 'submit', class: 'btn btn--primary' }, 'Salva voti');

  async function onSubmit(event) {
    event.preventDefault();
    const missing = [...votes.entries()].filter(([, v]) => !v.overall).map(([id]) => id);
    if (missing.length) {
      for (const id of missing) form.querySelector(`[data-player="${CSS.escape(id)}"]`)?.classList.add('is-missing');
      form.querySelector(`[data-player="${CSS.escape(missing[0])}"] input`)?.focus();
      return error.show(`Manca il voto generale per ${missing.length} giocatori (evidenziati in rosso).`);
    }
    const ratings = [...votes.entries()].map(([id, v]) => ({
      player_id: id,
      overall: v.overall,
      ...Object.fromEntries(RATING_FIELDS.map(([k]) => [k, v.details[k]])),
    }));
    submit.disabled = true;
    error.show('');
    try {
      await submitRatings(supabase, match.id, { ratings, mvp, intensity, fun });
    } catch (err) {
      error.show(err.message);
      submit.disabled = false;
      return;
    }
    // Se questo era l'ultimo voto mancante la partita si è già chiusa: lo si dice, perché non si può più correggere.
    const closed = await getMatchSummary(supabase, match.id).then((s) => s?.closed === true).catch(() => false);
    setFlash(closed
      ? 'Voti salvati. Avete votato tutti: la partita è chiusa e le valutazioni sono aggiornate.'
      : 'Voti salvati. Puoi correggerli fino alla chiusura.');
    window.location.hash = `#/matches/${match.id}`;
  }

  const intensityPicker = starPicker(intensity || 0, 'Intensità');
  intensityPicker.addEventListener('input', () => { intensity = intensityPicker.value; });
  const funPicker = starPicker(fun || 0, 'Divertimento');
  funPicker.addEventListener('input', () => { fun = funPicker.value; });

  const section = (side) => {
    const list = others.filter((p) => teamOf(p.id) === side);
    return list.length ? [h('h2', {}, `Squadra ${side}`), h('ul', { class: 'vote-list' }, list.map(playerBlock))] : null;
  };

  updateProgress();
  const mvpTile = (value, label, content, side) => {
    const input = h('input', { type: 'radio', name: 'mvp', value, class: 'sr-only', checked: (mvp || '') === value });
    input.addEventListener('change', () => { mvp = value || null; });
    return h('label', { class: `mvp-tile ${side ? `mvp-tile--${side}` : 'mvp-tile--none'}`, title: label }, input, content,
      h('span', { class: 'mvp-tile__name' }, label));
  };
  const mvpTiles = [
    ...candidates.map((p) => mvpTile(p.id, p.shortName,
      miniCard(p, h('span', { class: 'mvp-tile__badge', 'aria-hidden': 'true' }, '🏆')), teamOf(p.id))),
    mvpTile('', 'Nessuno', h('span', { class: 'mini mvp-tile__none', 'aria-hidden': 'true' }, '–'), null),
  ];
  const form = h('form', { class: 'stack', onSubmit },
    progress,
    h('fieldset', { class: 'card mvp-fieldset' },
      h('legend', {}, '🏆 MVP della partita'),
      h('p', { class: 'muted small' },
        'Chi è stato il migliore in campo? Tocca la carta di un solo giocatore (facoltativo, non puoi votare te stesso). Alla chiusura delle votazioni l\'MVP è il più votato; se due giocatori hanno gli stessi voti non c\'è MVP.'),
      h('div', { class: 'mvp-grid', role: 'presentation' }, mvpTiles)),
    section('A'), section('B'),
    h('div', { class: 'card' },
      h('h2', {}, 'Com\'è stata la partita? (facoltativo)'),
      h('div', { class: 'grid grid--2' },
        h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'Intensità'), intensityPicker),
        h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'Divertimento'), funPicker))),
    error,
    h('div', { class: 'btn-row sticky-actions' }, submit, h('a', { class: 'btn btn--ghost', href: `#/matches/${match.id}` }, 'Annulla')),
  );

  return h('section', { class: 'stack stack--narrow' },
    back,
    h('h1', {}, 'Vota la partita'),
    h('p', { class: 'muted' }, `Chiusura tra ${timeLeft(match.ratings_close_at)}. Voto generale obbligatorio per tutti; i dettagli sono facoltativi. I voti singoli restano segreti.`),
    form,
  );
}
