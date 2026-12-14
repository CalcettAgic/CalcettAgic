// Moduli tattici. La porta (slot 0) è coperta a turno; il modulo indica i giocatori di movimento,
// dalla difesa all'attacco (es. "2-2" = 2 dietro, 2 avanti).
const FORMATIONS = {
  1: ['1'],
  2: ['2', '1-1'],
  3: ['2-1', '1-2', '1-1-1'],
  4: ['2-2', '1-2-1', '3-1', '2-1-1'],
  5: ['2-2-1', '2-1-2', '3-2', '1-2-2'],
  6: ['2-3-1', '3-2-1', '2-2-2', '3-3'],
  7: ['3-3-1', '2-3-2', '3-2-2', '4-2-1'],
  8: ['3-3-2', '4-3-1', '3-4-1', '4-2-2'],
  9: ['4-3-2', '3-4-2', '4-4-1', '3-5-1'],
  10: ['4-4-2', '4-3-3', '3-5-2', '4-2-3-1'],
};

export function formationsFor(teamSize) {
  return FORMATIONS[teamSize - 1] || [];
}

export function defaultFormation(teamSize) {
  return formationsFor(teamSize)[0] || null;
}

export function parseFormation(formation) {
  return String(formation || '').split('-').map(Number).filter((n) => Number.isInteger(n) && n > 0);
}

function lineSectors(count) {
  if (count === 1) return ['MID'];
  if (count === 2) return ['DEF', 'FWD'];
  return ['DEF', ...Array(count - 2).fill('MID'), 'FWD'];
}

// Posizioni: slot 0 = porta, poi le linee. x/y in percentuale della metà campo (y: 0 = porta, 100 = metà campo).
export function formationSlots(formation) {
  const lines = parseFormation(formation);
  const sectors = lineSectors(lines.length);
  const slots = [{ sector: 'GK', x: 50, y: 0 }];
  lines.forEach((count, lineIndex) => {
    const y = lines.length === 1 ? 60 : 30 + (lineIndex * 62) / (lines.length - 1);
    for (let i = 0; i < count; i += 1) {
      slots.push({ sector: sectors[lineIndex], x: ((i + 1) * 100) / (count + 1), y });
    }
  });
  return slots;
}

export function isValidFormation(formation, teamSize) {
  return formationsFor(teamSize).includes(formation);
}
