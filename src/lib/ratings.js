// Caratteristiche e calcolo Overall (stile EA FC). Valori 1-99.
export const OUTFIELD_ATTRIBUTES = [
  ['pace', 'Velocità', 'VEL'],
  ['shooting', 'Tiro', 'TIR'],
  ['passing', 'Passaggio', 'PAS'],
  ['dribbling', 'Dribbling', 'DRI'],
  ['defending', 'Difesa', 'DIF'],
  ['physical', 'Fisico', 'FIS'],
  ['stamina', 'Resistenza', 'RES'],
  ['vision', 'Visione di gioco', 'VIS'],
];

export const GK_ATTRIBUTES = [
  ['gk_reflexes', 'Riflessi', 'RIF'],
  ['gk_positioning', 'Posizionamento', 'POS'],
  ['gk_handling', 'Presa', 'PRE'],
  ['gk_diving', 'Tuffo', 'TUF'],
  ['gk_kicking', 'Rinvio', 'RIN'],
];

export const ALL_ATTRIBUTES = [...OUTFIELD_ATTRIBUTES, ...GK_ATTRIBUTES];

// Stelle 1-5 stile FIFA: non incidono sull'Overall.
export const STAR_ATTRIBUTES = [
  ['skill_moves', 'Skill'],
  ['weak_foot', 'Piede debole'],
];

// Pesi per ruolo (somma = 1).
export const ROLE_WEIGHTS = {
  FWD: { shooting: 0.25, dribbling: 0.2, pace: 0.15, passing: 0.1, vision: 0.1, physical: 0.1, stamina: 0.05, defending: 0.05 },
  MID: { passing: 0.25, vision: 0.2, dribbling: 0.15, stamina: 0.15, shooting: 0.1, defending: 0.05, pace: 0.05, physical: 0.05 },
  DEF: { defending: 0.35, physical: 0.2, pace: 0.15, stamina: 0.1, passing: 0.1, vision: 0.05, dribbling: 0.05 },
  GK: { gk_reflexes: 0.25, gk_positioning: 0.2, gk_handling: 0.2, gk_diving: 0.2, gk_kicking: 0.15 },
};

// Valore usato nel bilanciamento per chi non è ancora stato valutato.
export const DEFAULT_RATING = 50;

export function hasAttributes(attrs) {
  return Boolean(attrs) && ALL_ATTRIBUTES.every(([key]) => Number.isFinite(Number(attrs[key])));
}

// Valutazione (non arrotondata) di un giocatore in un ruolo.
export function roleRating(attrs, role) {
  if (!hasAttributes(attrs)) return null;
  const weights = ROLE_WEIGHTS[role] || ROLE_WEIGHTS.MID;
  return Object.entries(weights).reduce((sum, [key, w]) => sum + Number(attrs[key]) * w, 0);
}

// Overall mostrato: ruolo preferito (centrocampo se non indicato), arrotondato.
export function overall(attrs, preferredRole) {
  const value = roleRating(attrs, preferredRole || 'MID');
  return value == null ? null : Math.round(value);
}

// Valutazione di partenza: tutte le caratteristiche uguali al livello dato (quindi Overall = livello per ogni ruolo), stelle a 3.
// Restituisce null se il livello non è un intero tra 1 e 99.
export function flatAttributes(level) {
  const n = Number(level);
  if (!Number.isInteger(n) || n < 1 || n > 99) return null;
  return { ...Object.fromEntries(ALL_ATTRIBUTES.map(([key]) => [key, n])), skill_moves: 3, weak_foot: 3 };
}

// Tipi di carta come in FIFA, in base all'Overall. La scala del gruppo parte da 50-60 e cresce piano: le soglie stanno qui sotto,
// basta cambiare un numero per spostarle. Il valore minimo è incluso.
export const CARD_TIERS = [
  { key: 'bronze', min: 0, label: 'Bronzo' },
  { key: 'silver', min: 60, label: 'Argento' },
  { key: 'gold', min: 70, label: 'Oro' },
  { key: 'rare', min: 80, label: 'Oro raro' },
  { key: 'elite', min: 88, label: 'Speciale' },
  { key: 'icon', min: 93, label: 'Icona' },
];

// Fascia della carta ('none' se il giocatore non ha ancora una valutazione).
export function overallTier(value) {
  if (value == null) return 'none';
  return [...CARD_TIERS].reverse().find((tier) => value >= tier.min).key;
}

export const tierLabel = (value) => CARD_TIERS.find((tier) => tier.key === overallTier(value))?.label || 'Non valutato';
