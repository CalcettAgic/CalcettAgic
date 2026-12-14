// Messaggio breve da mostrare dopo una navigazione (es. "Profilo salvato").
// Resta valido per pochi secondi: la navigazione può causare più render ravvicinati.
const TTL_MS = 3000;
let message = null;
let expiresAt = 0;

export function setFlash(text) {
  message = text;
  expiresAt = Date.now() + TTL_MS;
}

export function peekFlash() {
  return Date.now() < expiresAt ? message : null;
}
