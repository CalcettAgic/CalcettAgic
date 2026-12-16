// Esterni: persone senza account inserite a mano per una sola partita. La bravura (1-10) serve solo a bilanciare le squadre.
import { flatAttributes } from './ratings.js';

export const GUEST_MAX_PER_MATCH = 8;

// Livello di partenza usato nel bilanciamento: 1 -> 44, 5 -> 60, 10 -> 80 (il gruppo parte da 50-60).
export const guestLevel = (skill) => 40 + 4 * Math.min(10, Math.max(1, Math.round(Number(skill) || 5)));

// Caratteristiche "finte" di un esterno: tutte uguali al suo livello, quindi l'Overall e' il livello in ogni ruolo.
export const guestAttributes = (skill) => flatAttributes(guestLevel(skill));

export const isGuest = (profile) => Boolean(profile?.is_guest);
