// Campioncini: immagini PNG in Supabase Storage (bucket pubblico 'champions'). Nel profilo c'è solo il percorso, validato come nel database.
// Lo sfondo della carta è uno solo per tutti: il campo da calcio. (Il database conserva ancora la vecchia scelta del tema, ma non si usa più.)
export const CHAMPION_THEME = 'campo';

const PATH = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.png$/;

export const isChampionPath = (path) => PATH.test(String(path ?? ''));

export const themeOf = () => CHAMPION_THEME;

// Indirizzo pubblico dell'immagine, oppure null se il percorso non è valido o Supabase non è configurato.
export function championUrl(path, base = import.meta.env?.VITE_SUPABASE_URL) {
  if (!isChampionPath(path) || !base) return null;
  return `${String(base).replace(/\/+$/, '')}/storage/v1/object/public/champions/${path}`;
}

export const newChampionPath = (playerId, uuid = crypto.randomUUID()) => `${playerId}/${uuid}.png`;

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
// Larghezze provate in ordine finché il PNG ridimensionato sta nel limite del bucket.
export const WIDTH_STEPS = [700, 560, 440, 340];

// Controlla il file scelto prima di leggerlo. Restituisce un messaggio di errore, oppure null se va bene.
export function checkSourceFile(file) {
  if (!file) return 'Scegli un file.';
  if (file.type !== 'image/png') return 'Serve un PNG con sfondo trasparente.';
  if (file.size > MAX_SOURCE_BYTES) return 'Il file è troppo grande (massimo 20 MB).';
  return null;
}
