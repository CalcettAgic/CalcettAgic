// Permesso Gmail degli admin: si concede con un nuovo accesso Google che chiede anche "invia email a nome mio" (e un permesso
// duraturo). Al ritorno dal login il permesso arriva nella sessione una volta sola: lo si consegna subito alla funzione del server,
// che lo cifra e lo conserva. Nel browser non resta nulla.
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const FLAG = 'calcettagic.connectGmail';

export async function startGmailConnect(supabase, storage = window.sessionStorage, location = window.location) {
  storage.setItem(FLAG, '1');
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: location.origin + location.pathname,
      scopes: GMAIL_SCOPE,
      queryParams: { access_type: 'offline', prompt: 'consent' },
    },
  });
  if (error) {
    storage.removeItem(FLAG);
    throw new Error(error.message);
  }
}

// Da chiamare appena c'e' la sessione. Restituisce null se non c'era nessun collegamento in corso, altrimenti un messaggio.
export async function finishGmailConnect(session, save, storage = window.sessionStorage) {
  if (storage.getItem(FLAG) !== '1') return null;
  storage.removeItem(FLAG);
  if (!session?.provider_refresh_token) {
    return { ok: false, message: 'Google non ha consegnato il permesso: riprova e spunta anche l\'invio delle email.' };
  }
  try {
    const result = await save(session.provider_refresh_token);
    return { ok: true, message: `Gmail collegato${result?.email ? ` (${result.email})` : ''}: le email possono partire da te.` };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}
