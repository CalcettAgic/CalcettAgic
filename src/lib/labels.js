export const ROLE_LABELS = { GK: 'Portiere', DEF: 'Difensore', MID: 'Centrocampista', FWD: 'Attaccante' };
export const ROLE_SHORT = { GK: 'POR', DEF: 'DIF', MID: 'CEN', FWD: 'ATT' };
export const FOOT_LABELS = { right: 'Destro', left: 'Sinistro', both: 'Ambidestro' };
export const ATTENDANCE_LABELS = {
  confirmed: 'Confermato',
  waitlist: "In lista d'attesa",
  maybe: 'Forse',
  declined: 'Non partecipa',
};

export function displayName(player) {
  if (!player) return 'Ex membro';
  return player.nickname ? `${player.full_name} "${player.nickname}"` : player.full_name || 'Giocatore';
}

const dateTimeFormat = new Intl.DateTimeFormat('it-IT', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});
const timeFormat = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });

export const formatDateTime = (iso) => dateTimeFormat.format(new Date(iso));
export const formatTime = (iso) => timeFormat.format(new Date(iso));
