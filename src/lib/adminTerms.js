// Schermata per gli admin alla prima apertura (e a ogni versione nuova): poteri, novità e responsabilità.
// Quando cambiano i poteri o ne arrivano di nuovi si alza ADMIN_TERMS_VERSION e gli admin la rivedono una volta.
export const ADMIN_TERMS_VERSION = 2;

export const ADMIN_NEWS = [
  'Email dal tuo Gmail: collega il tuo account dalla pagina Admin (permesso di sola spedizione, il sito non legge la tua posta). Le email di risultato, promemoria e chiusura partono da sole, quella di nuova partita la mandi tu dalla pagina della partita.',
  'Dalla pagina Admin accendi o spegni ogni avviso automatico. Se il permesso scade, compare un banner per rinnovarlo.',
  'Chiusura automatica delle votazioni quando hanno votato tutti.',
];

export const ADMIN_POWERS = [
  'Approvare o rifiutare le richieste di accesso, disattivare membri e nominare altri admin.',
  'Gestire l\'elenco dei colleghi e le loro valutazioni (valutazione base e dettaglio, anche prima del loro primo accesso).',
  'Caricare i campioncini e scegliere gli sfondi delle carte.',
  'Aggiungere highlights e collegare le cartelle video delle partite.',
  'Su ogni partita: iscrivere giocatori, chiudere le votazioni in anticipo, riaprire una partita chiusa, correggere il risultato o eliminarla.',
  'Modificare il profilo di chiunque (nome, soprannome, frase, ruoli).',
];

export const ADMIN_LIMITS = [
  'Non puoi leggere i voti singoli né votare al posto di altri: così nessuno può essere accusato di averli guardati.',
  'Togliere i permessi di admin si fa solo sul database, di proposito: un account compromesso non può declassare l\'altro admin.',
];

export const ADMIN_DUTIES = [
  'Usa i dati dei colleghi (nomi, email, caricature, video) solo per il calcetto. Prima di pubblicare video o caricature serve il consenso di chi è ripreso.',
  'Le valutazioni vanno trattate senza favoritismi: ogni modifica resta nello storico.',
  'Non condividere il tuo account e disconnettiti dai dispositivi che non sono tuoi.',
  'Se colleghi il tuo Gmail, le email del calcetto partono a tuo nome e restano tra i tuoi "Inviati": scrivono solo i messaggi che vedi nel sito e puoi togliere il permesso quando vuoi da myaccount.google.com → Sicurezza → Accesso di terze parti.',
];
