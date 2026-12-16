// Foto delle partite: ridotte nel browser prima dell'invio (una grande e una miniatura, entrambe JPEG).
export const PHOTO_FULL_WIDTH = 1600;
export const PHOTO_THUMB_WIDTH = 480;
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_SOURCE_PHOTO_BYTES = 30 * 1024 * 1024;

// Percorsi nell'archivio: {partita}/{id}.jpg e {partita}/{id}_t.jpg.
export const photoPaths = (matchId, id) => ({ full: `${matchId}/${id}.jpg`, thumb: `${matchId}/${id}_t.jpg` });

// Controlla il file scelto prima di leggerlo. Restituisce un messaggio d'errore, oppure null se va bene.
export function checkPhotoFile(file) {
  if (!file) return 'Scegli una foto.';
  if (!/^image\//.test(file.type)) return `"${file.name}" non è un'immagine.`;
  if (file.size > MAX_SOURCE_PHOTO_BYTES) return `"${file.name}" è troppo grande (massimo 30 MB).`;
  return null;
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      // Il browser raddrizza la foto in base all'orientamento del telefono.
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Si riprova con l'elemento immagine.
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Impossibile leggere "${file.name}": è una foto valida?`)); };
    img.src = url;
  });
}

const sizeOf = (img) => [img.width || img.naturalWidth, img.height || img.naturalHeight];

function toJpeg(img, maxWidth, quality) {
  const [w, h] = sizeOf(img);
  const scale = Math.min(1, maxWidth / w);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

// Restituisce { full, thumb } (Blob JPEG). La foto grande scende di qualità finché sta nel limite del bucket.
export async function resizePhoto(file) {
  const img = await decode(file);
  const [w, h] = sizeOf(img);
  if (!w || !h) throw new Error(`"${file.name}" non è una foto valida.`);
  let full = null;
  for (const [width, quality] of [[PHOTO_FULL_WIDTH, 0.82], [PHOTO_FULL_WIDTH, 0.7], [1200, 0.7], [900, 0.65]]) {
    const blob = await toJpeg(img, width, quality).catch(() => null);
    if (blob && blob.size <= MAX_PHOTO_BYTES) { full = blob; break; }
  }
  const thumb = await toJpeg(img, PHOTO_THUMB_WIDTH, 0.75).catch(() => null);
  img.close?.();
  if (!full || !thumb) throw new Error(`Non riesco a ridurre "${file.name}": prova con un'altra foto.`);
  return { full, thumb };
}
