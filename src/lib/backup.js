export const backupFileName = (now = new Date()) => `calcettagic-copia-${now.toISOString().slice(0, 10)}.json`;

// Giorni dall'ultima copia scaricata (null se mai, o se la data non e' valida).
export function backupAgeDays(iso, now = new Date()) {
  const then = Date.parse(iso || '');
  if (Number.isNaN(then)) return null;
  return Math.max(0, Math.floor((now.getTime() - then) / 86400e3));
}
