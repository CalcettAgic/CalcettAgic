import { WIDTH_STEPS, MAX_UPLOAD_BYTES } from './champion.js';

// Altezza massima del canvas: un PNG molto alto e stretto non deve superare i limiti del browser.
const MAX_HEIGHT = 1400;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Impossibile leggere l\'immagine: è un PNG valido?'));
    };
    img.src = url;
  });
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

// Riduce il PNG (mantenendo la trasparenza) fino a stare nel limite del bucket; il browser fa il lavoro prima dell'invio.
// Se un tentativo non produce un'immagine (canvas troppo grande per il browser) si passa a uno più piccolo.
export async function resizeChampion(file) {
  const img = await loadImage(file);
  if (!img.naturalWidth || !img.naturalHeight) throw new Error('Immagine non valida.');
  for (const width of WIDTH_STEPS) {
    const scale = Math.min(1, width / img.naturalWidth, MAX_HEIGHT / img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await toBlob(canvas).catch(() => null);
    if (blob && blob.size <= MAX_UPLOAD_BYTES) return blob;
  }
  throw new Error('L\'immagine è troppo pesante anche ridotta: usane una più semplice.');
}
