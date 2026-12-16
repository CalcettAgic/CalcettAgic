// Formazione di una partita: dai dati salvati (match_teams) ai giocatori ordinati per posto.
import { displayName } from './labels.js';
import { formationSlots } from './formations.js';
import { guestAttributes, isGuest } from './guests.js';
import { toPlayer } from './teams.js';

// Il profilo di un membro disattivato non è leggibile dagli altri: si usa un segnaposto,
// così le formazioni passate restano visibili a tutti.
export function confirmedPlayers(match, attributesById = {}) {
  return (match.attendances || [])
    .filter((a) => a.status === 'confirmed')
    .map((a) => {
      const profile = a.player || { id: a.player_id, full_name: 'Ex membro', nickname: null, preferred_role: null, secondary_roles: [] };
      const guest = isGuest(profile);
      return toPlayer({
        ...profile,
        id: a.player_id,
        // Un esterno non ha caratteristiche vere: per bilanciare le squadre vale il livello scelto da chi l'ha inserito.
        attrs: guest ? guestAttributes(profile.guest_skill) : attributesById[a.player_id] || null,
        isGuest: guest,
        name: a.player ? displayName(a.player) : 'Ex membro',
        shortName: profile.nickname || profile.full_name?.split(' ')[0] || 'Giocatore',
      });
    });
}

// Squadre salvate, solo se ancora coerenti con i confermati e con i moduli; altrimenti null.
export function savedLineup(match, players) {
  const rows = match.match_teams || [];
  if (!rows.length || !match.formation_a || !match.formation_b) return null;
  const byId = new Map(players.map((p) => [p.id, p]));
  if (rows.length !== players.length || rows.some((r) => !byId.has(r.player_id))) return null;

  const team = (side, formation) => {
    const list = rows.filter((r) => r.team === side).sort((x, y) => x.slot - y.slot);
    if (formationSlots(formation).length !== list.length) return null;
    if (list.some((r, i) => r.slot !== i)) return null;
    return list.map((r) => byId.get(r.player_id));
  };
  const rotation = (side) => rows.filter((r) => r.team === side)
    .sort((x, y) => (x.gk_order ?? x.slot + 1) - (y.gk_order ?? y.slot + 1))
    .map((r) => r.player_id);
  const a = team('A', match.formation_a);
  const b = team('B', match.formation_b);
  return a && b
    ? { a, b, formationA: match.formation_a, formationB: match.formation_b, rotationA: rotation('A'), rotationB: rotation('B') }
    : null;
}

export function toAssignments(a, b, rotationA = a.map((p) => p.id), rotationB = b.map((p) => p.id)) {
  const rows = (team, side, rotation) => team.map((p, slot) => ({
    player_id: p.id, team: side, slot, gk_order: rotation.indexOf(p.id) + 1,
  }));
  return [...rows(a, 'A', rotationA), ...rows(b, 'B', rotationB)];
}
