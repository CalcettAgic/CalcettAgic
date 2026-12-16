// Trova il volto in un campioncino (figura intera su fondo trasparente) cercando la macchia di pelle in alto: nessun servizio esterno.
// Il risultato serve a centrare il cerchio dell'avatar sul volto, qualunque sia la posa del personaggio.
const ANALYSIS_WIDTH = 216;
const FACE_SPAN = 1.9; // il cerchio copre 1,9 volte la larghezza del volto: restano visibili spazio sopra i capelli e un po' di maglia
const CACHE_KEY = 'calcettagic-face-v4:';

const isSkin = (r, g, b, a) => {
  if (a <= 128 || r <= 90 || g <= 40 || b <= 20 || r <= g || r <= b) return false;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cr = (r - y) * 0.713 + 128;
  const cb = (b - y) * 0.564 + 128;
  // Soglie strette: capelli castani, biondi o rossi non devono sembrare pelle.
  return y >= 125 && cr >= 148 && cr <= 178 && cb >= 93 && cb <= 115;
};

// Minimo o massimo su una finestra 5x5, in due passate (orizzontale e verticale).
function windowFilter(mask, w, h, pickMax) {
  const pass = (src, horizontal) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let value = pickMax ? 0 : 1;
        for (let d = -2; d <= 2; d += 1) {
          const xx = horizontal ? x + d : x;
          const yy = horizontal ? y : y + d;
          const v = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[yy * w + xx];
          if (pickMax ? v > value : v < value) value = v;
        }
        out[y * w + x] = value;
      }
    }
    return out;
  };
  return pass(pass(mask, true), false);
}

function components(mask, w, h) {
  const label = new Int32Array(w * h);
  const found = [];
  const stack = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || label[start]) continue;
    const id = found.length + 1;
    const pixels = [];
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop();
      pixels.push(p);
      const x = p % w;
      const y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          if (mask[n] && !label[n]) { label[n] = id; stack.push(n); }
        }
      }
    }
    found.push(pixels);
  }
  return found;
}

// `data` sono i pixel RGBA (come in ImageData). Restituisce centro e larghezza del volto in frazioni dell'immagine, oppure null.
export function findFace(data, w, h) {
  let mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i += 1) {
    mask[i] = isSkin(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]) ? 1 : 0;
  }
  mask = windowFilter(windowFilter(mask, w, h, true), w, h, false); // chiusura: ricuce occhi e bocca
  mask = windowFilter(windowFilter(mask, w, h, false), w, h, true); // apertura: stacca collo e mani

  const blobs = components(mask, w, h);
  if (!blobs.length) return null;
  const biggest = Math.max(...blobs.map((b) => b.length));
  const topOf = (blob) => Math.floor(Math.min(...blob) / w);
  // Tra le macchie grandi vince la più alta: il volto sta sopra sassi, mani e oggetti color pelle.
  const blob = blobs
    .filter((b) => b.length >= biggest * 0.5)
    .reduce((best, b) => (topOf(b) < topOf(best) ? b : best));

  const top = topOf(blob);
  const spans = new Map();
  for (const p of blob) {
    const x = p % w;
    const y = (p - x) / w;
    const s = spans.get(y);
    if (!s) spans.set(y, [x, x]);
    else { if (x < s[0]) s[0] = x; if (x > s[1]) s[1] = x; }
  }
  const widths = [...spans.values()].map(([a, b]) => b - a).sort((a, b) => a - b);
  const faceWidth = widths[Math.min(widths.length - 1, Math.floor(widths.length * 0.9))];
  if (!(faceWidth >= w * 0.08)) return null;

  // Il centro del volto è dove la macchia è più larga (guance e orecchie): non dipende da capelli o collo che si confondono con la pelle.
  const widest = widths[widths.length - 1];
  let rowSum = 0;
  let centreSum = 0;
  let rows = 0;
  for (const [y, [a, b]] of spans) {
    if (b - a >= widest * 0.92 && y < top + faceWidth * 1.6) { rowSum += y; centreSum += (a + b) / 2; rows += 1; }
  }
  return {
    cx: centreSum / rows / w,
    cy: (rowSum / rows - faceWidth * 0.05) / h, // un po' più su: resta spazio sopra i capelli
    size: faceWidth / w,
    aspect: h / w,
  };
}

// Posizione e dimensione dell'immagine dentro il cerchio (in % del cerchio) perché il volto sia al centro in primo piano.
export function faceFrame({ cx, cy, size, aspect }) {
  const width = 100 / (size * FACE_SPAN);
  return { width, left: 50 - cx * width, top: 50 - cy * aspect * width };
}

const memory = new Map();
const failed = new Set();

// Risultato già calcolato (memoria o localStorage): serve a disegnare l'avatar subito, senza salti.
export function cachedFace(url) {
  if (memory.has(url) && !(memory.get(url) instanceof Promise)) return memory.get(url);
  try {
    const raw = globalThis.localStorage?.getItem(CACHE_KEY + url);
    if (raw) { const face = JSON.parse(raw); memory.set(url, face); return face; }
  } catch { /* localStorage non disponibile: si ricalcola */ }
  return null;
}

function loadFace(url) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        const w = ANALYSIS_WIDTH;
        const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(findFace(ctx.getImageData(0, 0, w, h).data, w, h));
      } catch { resolve(null); }
    };
    img.src = url;
  });
}

// Una sola analisi per immagine: il risultato resta in memoria e in localStorage. Se non riesce, null (resta il ritaglio standard).
export function faceOf(url) {
  const known = cachedFace(url);
  if (known) return Promise.resolve(known);
  if (failed.has(url)) return Promise.resolve(null);
  if (!(memory.get(url) instanceof Promise)) {
    const job = loadFace(url).then((face) => {
      if (face) {
        memory.set(url, face);
        try { globalThis.localStorage?.setItem(CACHE_KEY + url, JSON.stringify(face)); } catch { /* pieno o bloccato */ }
      } else {
        memory.delete(url);
        failed.add(url);
      }
      return face;
    });
    memory.set(url, job);
  }
  return memory.get(url);
}
