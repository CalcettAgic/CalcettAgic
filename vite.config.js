import { defineConfig } from 'vite';

// Base relativa: funziona in locale e su GitHub Pages (/CalcettAgic/) con il router hash.
export default defineConfig({
  base: './',
  test: {
    // I test SQL avviano un Postgres in WebAssembly (PGlite) per file e applicano tutte le migrazioni: con i file in parallelo
    // l'avvio può superare i 30 s, e cresce a ogni migrazione.
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
