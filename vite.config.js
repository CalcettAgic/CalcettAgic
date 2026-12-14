import { defineConfig } from 'vite';

// Base relativa: funziona in locale e su GitHub Pages (/CalcettAgic/) con il router hash.
export default defineConfig({
  base: './',
  test: {
    // I test SQL avviano un Postgres in WebAssembly (PGlite) per file: l'avvio può superare i 5 s di default.
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
