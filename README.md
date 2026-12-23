# CalcettAgic ⚽

Piattaforma web per organizzare le partite di calcetto tra colleghi Agic.

- Frontend: HTML, CSS e JavaScript (ES modules), build con [Vite](https://vite.dev), deploy su GitHub Pages.
- Backend: [Supabase](https://supabase.com) (Postgres, Auth con Google, Row Level Security).

## Stato

- **Step 0** – accesso con Google, approvazione dei membri da parte degli admin, deploy.
- **Step 1** – profilo giocatore (ruoli, piede), anagrafica campi, partite, presenze, lista d'attesa manuale, cambio modalità.
- **Step 2** – caratteristiche (1–99) e Overall per ruolo, carta giocatore, composizione squadre (equilibrate, casuali, manuale), moduli e campo grafico.
- **Step 2.5** – nickname unico, stelle Skill / Piede debole, turni in porta automatici.
- **Step 3** – risultato, marcatori e autogol, votazioni post-partita (48 ore), MVP votato, aggiornamento dell'Overall.
- **Step 4** – Match Quality, statistiche del giocatore con andamento dell'Overall, classifiche (e riconoscimenti scherzosi), home con ultima partita, MVP e mini classifica.
- **Step 4.5** – elenco colleghi creato in anticipo dagli admin ("Chi sei?" al primo accesso, conferma admin) e nome e cognome modificabili solo dagli admin.
- **Step 4.6** – a fine partita contano anche i gol fatti e subiti, oltre ai voti (anche per il portiere a turno).
- **Step 4.8** – crescita più rapida (voti più pesanti) e bonus per chi gioca.
- **Step 5** – highlights: video di gol, giocate e parate su Google Drive, taggati ai giocatori; cartella Drive con la registrazione completa di ogni partita.
- **Step 5.2** – altri poteri degli admin: iscrivere un giocatore a una partita, riaprire una partita chiusa per correggerla, eliminare una partita, nominare un admin.
- **Step 5.3** – campioncini: la caricatura di ogni giocatore su una carta con sfondo originale, caricata da un admin.
- **Step 5.5** – campioncini dei colleghi in elenco, caricabili prima del loro primo accesso.

## Campioncini

Ogni giocatore può avere una caricatura (PNG con sfondo trasparente, senza testo né loghi di terzi) che compare su una carta con sfondo originale e nel cerchio dell'avatar (ritaglio del volto).

- **Chi carica**: solo gli admin, dalla scheda del giocatore → "Modifica profilo" → "Campioncino" (si può anche sostituire o rimuovere). Il PNG viene ridotto automaticamente nel browser (larghezza massima 700 px, massimo 2 MB) e va su Supabase Storage, bucket `champions`: solo PNG, solo gli admin scrivono, i file hanno nomi UUID.
- **Prima del primo accesso**: per i colleghi creati in Admin → "Elenco colleghi" (liberi o richiesti) si apre "Campioncino · carica" sotto il nome, con le stesse regole e lo stesso sfondo. Quando un admin conferma "chi sei", il campioncino passa dall'elenco al profilo; se poi il collegamento viene sciolto ("Scollega") torna all'elenco.
- **Sfondo**: uno solo per tutti, il campo da calcio (strisce verdi con una luce morbida dall'alto), disegnato in `main.css`. Niente colori di squadre, stemmi o loghi. Il vecchio tema scelto resta nel database ma non si usa più.
- **Dove si vede**: scheda del giocatore (la carta tecnica con le caratteristiche resta sotto), liste, partite e classifiche (come avatar).
- **Privacy**: le immagini del bucket si aprono con il loro indirizzo (che non è indovinabile) e sono disegni, non foto. Prima di caricare il disegno di un collega serve il suo consenso.

## Poteri degli admin

Un admin può fare tutto, tranne leggere i voti singoli e votare al posto di altri (per scelta). Oltre alla gestione di membri, elenco colleghi, valutazioni e highlights:

- **Modificare il profilo di chiunque**: scheda del giocatore → "Modifica profilo" (nome, nickname, frase, ruoli, piede).
- **Iscrivere un giocatore** a una partita (solo admin): nel pannello "Gestione organizzatore", prima del risultato. Viene confermato subito se c'è posto, anche se aveva risposto "Non partecipo" o la scadenza è passata. Un organizzatore non admin non può farlo (nessuno può essere iscritto contro la sua volontà da chi crea una partita).
- **Riaprire una partita chiusa** (admin): le caratteristiche tornano esattamente com'erano prima di quella partita, si tolgono MVP e Match Quality, le votazioni si riaprono per 48 ore e il risultato si può correggere (i voti già dati restano). Si può fare solo se nessuno dei giocatori di quella partita ha avuto dopo altre partite chiuse o modifiche di un admin: altrimenti viene rifiutato per non cancellarle. Su una partita chiusa il pulsante "Correggi risultato" (nella scheda del risultato) chiede conferma, riapre la partita e apre il modulo; la riapertura si può fare anche dagli "Strumenti admin".
- **Elenco e pagina delle partite**: l'elenco ha le linguette Prossime / Passate (le passate sono divise per mese); ogni scheda mostra la barra dei posti e "Rispondi" se non hai ancora risposto, oppure il tabellino con la squadra vincente e l'MVP. Nella pagina della partita la testata riassume data, campo, orario e conferme; su telefono l'ordine è risultato, testata, chi gioca, squadre, video/foto e in fondo la gestione, e le schede secondarie (avviso al gruppo, video e foto vuoti, strumenti admin, Forse/Non partecipano) si aprono al tocco (`src/components/fold.js`). Il modulo partita è diviso in "Dove e quando", "Chi gioca", note, con un riepilogo che si aggiorna.
- **Eliminare una partita** (admin): cancella presenze, squadre, risultato e voti (gli highlights restano). Una partita chiusa va prima riaperta.
- **Nominare un admin** (admin): da Admin → "Rendi admin". Togliere i permessi a un admin si fa solo sul database, di proposito: così un account compromesso non può declassare l'altro admin.

## Highlights (video)

I video non stanno sul sito: restano su Google Drive. Il database salva solo l'ID del file (estratto dal link incollato), mai l'URL, quindi nessun altro dominio può finire nelle pagine.

- **Chi aggiunge**: solo gli admin, da `#/highlights` ("+ Aggiungi un highlight"): tipo (gol, giocata, parata), titolo, link del file di Drive, partita (facoltativa) e giocatori nel clip, scelti dal volto (il clip compare nella loro scheda). Si può anche modificare ed eliminare (il file su Drive non si tocca).
- **Link accettati**: `https://drive.google.com/file/d/ID/...` e `.../open?id=ID` per i clip; `https://drive.google.com/drive/folders/ID` per la cartella di una partita.
- **Dove si vedono**: voce "Highlights" nel menu, scheda del giocatore, pagina della partita, riquadro "Ultimi highlights" in home. La pagina `#/highlights` mostra in cima l'ultimo clip in grande, poi gli altri, con filtri per tipo, giocatore e partita.
- **Visione**: ogni clip ha una miniatura (la genera Drive) con il tasto Play; il tocco apre il video in grande in una finestra con "Precedente" e "Successivo" sui clip della lista.
- **Reazioni**: ogni membro può mettere 👏 e 🔥 ai clip (un tocco per metterla, uno per toglierla). Migrazione 0019.
- **Partita intera**: ogni partita può avere il link alla cartella Drive con la registrazione completa (campo nella pagina della partita, solo admin).
- **Condivisione**: su Drive condividi la **cartella** con "Chiunque abbia il link: Visualizzatore" (i nuovi clip ereditano il permesso). I colleghi guardano subito, senza chiedere l'accesso, e le miniature si vedono. Gli ID dei file sono visibili solo ai membri attivi del sito (RLS), ma chi riceve un link può inoltrarlo. Con "solo persone dell'organizzazione" funziona solo se tutti usano l'account aziendale nel browser, e le miniature possono non comparire.
- **Privacy**: riprendere i colleghi richiede il loro consenso: aggiungete una riga all'informativa.

## Elenco colleghi e identità

- Gli admin creano i colleghi in anticipo (nome, ruolo, piede) dalla pagina Admin. Non sono profili veri: un profilo nasce solo con il login Google. Prima dell'accesso si possono già caricare il campioncino e impostare le **valutazioni** ("Valutazioni" accanto al nome): ognuno parte da una base diversa. Quando un admin conferma "chi sei", campioncino e valutazioni passano al profilo (le valutazioni solo se il giocatore non ha ancora chiuso nessuna partita).
- Al primo accesso chi è in attesa **non sceglie chi è**: vede solo "Richiesta inviata". Gli admin trovano in Admin → "Richieste in attesa" la richiesta con scritto "Sta provando ad accedere" (nome del suo account Google ed email) e **decidono da soli** chi è, scegliendo il collega dal menu (oppure "Nessuno dell'elenco" per un nuovo giocatore): poi **Conferma**, oppure **Rifiuta** (o **Nome** per correggere il nome). Il sito non propone nulla e non approva mai da solo. L'approvazione (migrazione 0032, `admin_approve_member`) copia nome, ruolo e piede sul profilo e l'account resta legato per sempre a quella persona.
- Il volto nei cerchietti dei campioncini viene trovato in automatico (`src/lib/faceCrop.js`: macchia di pelle in alto nell'immagine, calcolata una volta e ricordata nel browser) così è sempre centrato e in primo piano; se non riesce resta il ritaglio standard.
- Scelta sbagliata: "Scollega" riporta il profilo in attesa (nome Google ripristinato, iscrizioni future liberate) e può scegliere di nuovo.
- Nome e cognome li cambiano solo gli admin ("Nome" nella lista membri, oppure "Modifica profilo" nella scheda del giocatore); tutto il resto lo modifica ognuno dal proprio profilo.
- **Chi deve ancora entrare**: i colleghi dell'elenco che non hanno ancora fatto il primo accesso compaiono a tutti i membri nella pagina Giocatori, in una sezione a parte "Devono ancora entrare" (senza link, perché non hanno ancora una scheda), con campioncino, ruolo e Overall se impostato (migrazione 0031, `list_waiting_roster`). Non si vedono email né chi ha chiesto un nome in attesa di conferma. Dopo la conferma di un admin passano tra i giocatori.
- **Modifica profilo da admin**: dalla scheda di un giocatore, "Modifica profilo" (`#/players/ID/edit`) permette a un admin di cambiare nome, nickname, frase, ruoli e piede di chiunque, con le stesse regole del profilo normale (nickname unico, frase 2-40 caratteri). Un admin modifica il proprio profilo con la stessa funzione.
- **Valutazione base** (Admin → ⭐): un solo numero per giocatore non ancora valutato (tutte le caratteristiche uguali, stelle a 3, quindi Overall uguale in ogni ruolo). Si compilano tutti i vuoti con un valore e si salva in blocco; poi si affina dal "Dettaglio".

## Statistiche e classifiche

- **Match Quality (1-100)**: calcolato una sola volta alla chiusura della partita. Pesi: equilibrio del risultato 20, gol 15, voti 25, fair play 10, intensità 15, divertimento 15. Le voci senza dati sufficienti (voti: almeno 3 per giocatore; feedback: almeno 3 risposte) si escludono e i pesi si ridistribuiscono.
- **Classifiche** di sempre (le stagioni arriveranno dopo): Overall, miglior attaccante / centrocampista / portiere (doti per ruolo), **portiere: meno gol subiti**, media voto, fair play, presenze, vittorie, capocannoniere, **Assistman**, MVP, più migliorato. "Miglior difensore" è stato tolto.
- **Assist e portiere** (migrazione 0030): nel modulo del risultato, accanto ai gol, ci sono gli **assist** (🅰️) e una casella 🧤 per chi ha fatto un turno in porta, con i **gol subiti in quel turno** (il portiere ruota, quindi il sito non può saperlo da solo). Tutto è facoltativo: la classifica dei portieri conta solo i turni registrati (da 2 in su) e mostra i gol subiti per turno; una porta inviolata (0) vale come dato. Gli assist di una squadra non possono superare i suoi gol; i gol subiti dai suoi portieri non possono superare quelli degli avversari. Assist e gol subiti non cambiano le valutazioni dei giocatori.
- **Riconoscimenti scherzosi**: Re dell'autogol, Il Pareggiatore, Mister Sconfitta, Il Fantasma (risposte "Non partecipo" date dal giocatore).
- Le medie voto contano solo da partite chiuse e con almeno 3 voti per giocatore: i voti singoli restano segreti.

## Risultato e votazioni

- Il risultato lo inseriscono organizzatore e admin, a partita iniziata e con le squadre salvate. Da quel momento squadre e presenze sono bloccate.
- **Marcatori**: sono facoltativi, ma senza non entrano in Capocannoniere e Assistman. Nel modulo un avviso giallo dice quanti gol del risultato non hanno ancora un marcatore (si aggiorna a ogni tocco) e, se provi a salvare così, chiede conferma ("Salvare lo stesso?"). Gli autogol valgono come gol della squadra avversaria.
- Per 48 ore chi ha giocato vota tutti gli altri: voto generale 1–10 obbligatorio; tecnica, tattica, impegno, fair play e prestazione facoltativi (se vuoti valgono come il voto generale). MVP e "com'è stata la partita" facoltativi.
- **Chiusura automatica**: appena ha votato l'ultimo giocatore della partita (tutti i giocatori hanno dato i voti agli altri) la partita si chiude da sola, senza aspettare le 48 ore: aggiorna le valutazioni, elegge l'MVP e calcola il Match Quality. Chi ha già votato può correggere il voto solo finché manca qualcuno. Se un admin riapre una partita in cui hanno votato tutti, la prima correzione di un voto la richiude.
- **Chiusura anticipata** (admin): "Chiudi le votazioni ora" nel riquadro del risultato, per quando qualcuno non vota e non si vuole aspettare. La partita si chiude subito come allo scadere delle 48 ore.
- **Avvisi per il gruppo WhatsApp**: nella pagina della partita, all'organizzatore e agli admin, il riquadro "📣 Avvisa il gruppo" propone il messaggio della fase (nuova partita, risultato e votazioni aperte, promemoria per votare, MVP e chiusura). Il testo si può ritoccare, poi si copia o si apre direttamente WhatsApp. Contiene solo dati già visibili ai membri (di chi ha votato si dice solo quanti sono). Non manda nulla da solo.
- **Locandina**: "🖼️ Crea la locandina" disegna nel browser un'immagine 1080×1350 (formato verticale per WhatsApp e storie) della fase corrente: nuova partita con i campioncini dei confermati, risultato con marcatori e stato delle votazioni, oppure risultato con l'MVP in primo piano. Su telefono si condivide con il foglio di sistema (WhatsApp tra le app), su computer si scarica il PNG da allegare. Niente server: l'immagine non viene salvata da nessuna parte. Si disegna in `src/lib/poster.js`.
- **Valutazione di partenza**: chi viene messo in squadra senza una valutazione la riceve da solo, 50 a tutto (stelle a 3), con una prima fotografia nello storico. Le caratteristiche si muovono già dalla prima partita; gli admin possono cambiarle quando vogliono (migrazione 0021). Se riapri una partita i giocatori tornano ai valori che avevano subito prima (quelli impostati dagli admin, o 50 se nessuno li ha mai impostati).
- **MVP**: vince il più votato; se i primi due hanno gli stessi voti non c'è MVP.
- Privacy: i voti singoli non li vede nessuno, nemmeno gli admin. Durante la votazione si vede solo quanti hanno votato; alla chiusura medie (con almeno 3 voti) e MVP.
- Alla chiusura l'Overall si aggiorna: servono almeno 3 voti, la media è "prudente" (pochi voti restano vicini a 6). Tecnica → tiro, passaggio, dribbling; tattica → visione, difesa. La spinta dei voti è ×1,5 e cala lentamente con le partite giocate (K = 30 / (30 + partite)); massimo ±3 punti per caratteristica a partita e ±4 ogni 30 giorni (contro partite finte). Ogni aumento si riduce man mano che la caratteristica sale sopra 60 (a 80 vale circa la metà, a 90 circa un quarto), così nessuno arriva a 99 solo con voti buoni. Esempio con una partita ogni due settimane partendo da 60: un voto medio di 7 porta a circa 76 dopo un anno e 89 dopo cinque, un 8 a circa 85 e 96, un 6 (neutro) a circa 62 per il solo bonus di presenza.
- **Bonus per chi gioca**: +0,1 a ogni partita (anch'esso calante) su tiro, passaggio, dribbling, visione e difesa, per le partite con almeno 6 giocatori; massimo +0,4 ogni 30 giorni. Gol, gol subiti e portiere mantengono il calo con le partite di prima (K = 10 / (10 + partite)).
- Oltre ai voti contano sempre un po' anche i gol, a metà peso: i voti restano il motore principale (fino a ±3 a partita contro circa +0,5 di tiro e +0,4 di difesa). Conta la posizione in campo (slot del modulo, non il ruolo preferito) e tutto è scalato come i voti (meno peso a chi ha già molte partite):
  - **Tiro**: gol sopra al previsto (attaccante 0,8, centrocampista 0,4, difensore 0,15), solo in positivo, massimo +0,5; il dribbling segue al 30%.
  - **Difesa**: gol subiti dalla squadra rispetto alla media della partita (difensore peso 1, centrocampista 0,4, attaccante 0,1), +0,3 con porta inviolata (poi dimezzato); ogni autogol −0,15.
  - **Portiere a turno**: siccome tutti fanno lo stesso tempo in porta, i gol subiti dalla squadra rispetto alla media della partita spostano un po' riflessi, posizionamento, presa e tuffo di tutti i suoi giocatori (al massimo ±0,15 a partita, nessun bonus per la porta inviolata: uno 0-0 non sposta nulla). Il portiere di partenza non ha invece bonus di tiro e difesa da giocatore di movimento.
  - Velocità, fisico e resistenza restano agli admin.
  - Protezioni: gol e marcatori li inserisce una sola persona, quindi si ignorano nelle partite con meno di 6 giocatori, il risultato non si corregge più dopo la scadenza delle votazioni e gli effetti dei soli gol su un giocatore non superano ±1,5 per caratteristica ogni 30 giorni (i voti non hanno questo tetto).
  - Le caratteristiche ora hanno 2 decimali, così le variazioni piccole non si perdono; l'app mostra comunque numeri interi.
  - Vale per le partite chiuse dopo le migrazioni 0010, 0011 e 0012; le precedenti non si ricalcolano.

## Avvisi via email

Il sito manda email a una ventina di persone **dal Gmail degli admin** (non da un account unico): ogni admin collega il proprio Gmail con un permesso di sola spedizione (il sito non legge la posta). Gli avvisi sono quattro:

- **Nuova partita**: la manda a mano un admin dalla pagina della partita ("✉️ Invia l'email al gruppo", una sola volta per partita). Va a tutti tranne chi l'ha creata.
- **Risultato inserito e votazioni aperte** (ai giocatori), **promemoria per votare** (circa 24 ore prima della chiusura, solo a chi non ha ancora votato) e **partita chiusa con MVP** (a tutti): partono da soli.

L'email esce dal Gmail di chi ha creato la partita (se è un admin con permesso valido), da chi ha chiuso le votazioni in anticipo, altrimenti dal primo admin con un permesso valido. I colleghi sono in copia nascosta (non vedono gli indirizzi degli altri) e l'email resta tra gli "Inviati" dell'admin. Ognuno può disattivare gli avvisi dal proprio profilo ("✉️ Avvisi via email"). Gli indirizzi dei colleghi li legge solo la funzione sul server.

**Se un'email non può partire** (nessun admin con permesso valido, o Google rifiuta l'invio) non viene riprovata in silenzio: resta **in attesa** (migrazione 0028). Gli admin vedono un banner "📬 N email non sono partite" e, nella pagina Admin, la scheda "Email da inviare": rinnovano il permesso e premono **Invia ora** (parte dal proprio Gmail), oppure **Non inviare**. L'invio manuale non dipende dagli interruttori. Il controllo orario (`pg_cron`) serve solo per il promemoria delle 24 ore.

Come funziona: il permesso Gmail si dà con un nuovo accesso Google che chiede anche "invia email a nome mio" (una volta); il sito lo consegna subito alla funzione `notify` ([supabase/functions/notify/index.ts](supabase/functions/notify/index.ts)), che lo verifica con Google, lo **cifra** (AES-GCM, chiave nei segreti della funzione) e lo conserva in una tabella non leggibile dal sito (migrazione 0026). I trigger del database avvisano la funzione via HTTP; lei si fa dare destinatari, testo e mittenti (`notification_payload`, riservata al service role), rinnova il token con Google e spedisce con l'API di Gmail. Quando Google revoca o fa scadere il permesso, l'admin vede un banner "Rinnova il permesso". Se nessun admin può inviare, l'avviso resta in attesa e lo invia a mano un admin (vedi sotto). Se manca la configurazione o l'invio fallisce, il resto del sito non se ne accorge.

**Controllo degli admin**: di partenza gli avvisi automatici sono **spenti**. Solo gli admin li accendono o spengono, uno per uno, da Admin → "✉️ Avvisi via email" (modificabili solo con `admin_set_notification`). Un collega non può far mandare email a nessuno. I testi scritti dagli utenti (soprannomi, campo) finiscono nelle email su una riga e senza link. Se l'app Google è "in test", il permesso scade dopo 7 giorni: il banner serve proprio a questo.

Configurazione (una volta sola):

1. **Google Cloud** (il progetto dell'accesso con Google): abilita la **Gmail API** (API e servizi → Libreria), aggiungi l'ambito `https://www.googleapis.com/auth/gmail.send` alla schermata consenso (Accesso ai dati) e inserisci gli admin tra gli **utenti di test** se l'app è in test. Al primo collegamento Google mostra "app non verificata": Avanzate → Continua.
2. **Migrazioni**: esegui nel SQL Editor, in ordine, `0023_auto_close_voting.sql`, `0024_email_notifications.sql`, `0025_admin_acceptance.sql`, `0026_gmail_grants.sql`, `0027_fix_my_gmail_grant.sql` e `0028_pending_notifications.sql`.
3. **Funzione**: in Supabase → Edge Functions → Deploy a new function → Via Editor, nome `notify`, incolla il contenuto di `supabase/functions/notify/index.ts`. Nelle impostazioni **disattiva "Enforce JWT Verification"** (la funzione si protegge da sola: segreto condiviso per il database, login per il collegamento).
4. **Segreti** (Edge Functions → Secrets): `NOTIFY_SECRET` (stringa lunga a caso), `GRANT_KEY` (32 byte in base64; in PowerShell: `[Convert]::ToBase64String((1..32 | % { Get-Random -Maximum 256 }))`), `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (gli stessi dell'accesso con Google, in Google Cloud → Client OAuth), `SITE_URL` (`https://calcettagic.github.io/CalcettAgic/`). Conserva `GRANT_KEY` in un posto sicuro: se la perdi gli admin devono ricollegare il Gmail.
5. **Collegamento**: apri `supabase/email_setup.sql`, metti l'indirizzo della funzione e lo **stesso** `NOTIFY_SECRET`, ed eseguilo nel SQL Editor (attiva anche `pg_net` e `pg_cron`).
6. **Collega il tuo Gmail**: Admin → "Collega il mio Gmail" (ogni admin il proprio). Poi "Invia un'email di prova a me": se non arriva, guarda i log della funzione (Edge Functions → notify → Logs) e lo spam.
7. **Accendi gli avvisi** che vuoi dalla stessa scheda.

Con un Gmail personale il limite è circa 500 invii al giorno: con le email in copia nascosta (un messaggio per avviso) ne servono pochissimi.

## Regole da admin

Alla prima apertura da admin (e a ogni versione nuova) il sito mostra una schermata a tutto schermo con le novità, cosa può e non può fare un admin e le sue responsabilità, e chiede di accettare prima di continuare (migrazione 0025, tabella `admin_acceptances`: chi ha accettato quale versione e quando; ognuno vede solo le proprie righe). Quando cambiano i poteri o ne arrivano di nuovi si alza `ADMIN_TERMS_VERSION` in [src/lib/adminTerms.js](src/lib/adminTerms.js) e si aggiorna l'elenco: gli admin la rivedono una volta. Se la migrazione non è stata eseguita nessuno viene bloccato.

## Copia dei dati

Dalla pagina Admin → "💾 Copia dei dati" un admin scarica un file JSON con partite, presenze, squadre, marcatori, valutazioni e storico, highlights, reazioni, impostazioni e profili (migrazione 0029, `admin_export_data`). **Non contiene** email dei colleghi, voti singoli, MVP votati, risposte "com'è stata la partita" né permessi Gmail. Il sito ricorda da quanti giorni non scarichi una copia (da questo browser): una al mese basta, da conservare fuori dal sito (per esempio sul Drive aziendale). Le immagini dei campioncini sono nello Storage di Supabase e non sono nel file.

## Installazione come app

Il sito si può aggiungere alla schermata Home del telefono (`manifest.webmanifest` e icone in `public/`): su Android da Chrome → "Installa app" o "Aggiungi a schermata Home", su iPhone da Safari → Condividi → "Aggiungi alla schermata Home". Si apre a schermo intero, con l'icona di CalcettAgic. Non c'è una versione offline: serve sempre la connessione. Le icone sono ricavate da `favicon.png` (96 px); con un logo più grande (almeno 512 px, PNG) si rigenerano più nitide.

## Overall e squadre

- Caratteristiche: velocità, tiro, passaggio, dribbling, difesa, fisico, resistenza, visione + 5 da portiere. Le imposta un admin.
- Overall = media pesata per ruolo preferito (pesi in [`src/lib/ratings.js`](src/lib/ratings.js)).
- **Doti in stile videogioco** (`src/components/pesPanel.js`): dentro la scheda del profilo di ogni giocatore valutato, anello con l'Overall (colore della fascia), radar a 6 assi (TIR, PAS, DIF, FIS, VEL, DRI) e le 8 doti con barre su due colonne. La scheda ha in testa nome e soprannome, poi etichette per ruolo preferito, ruoli secondari (+ CEN…) e piede, una riga con andamento dell'Overall e ultime partite, il pannello e l'ultima valutazione. La pagina è una griglia a due colonne (carte a sinistra, scheda e card a destra); sul telefono una colonna.
- **Presenze** (`src/components/presenceGrid.js`, `src/lib/presences.js`): nella pagina di ogni giocatore, un quadratino numerato per ognuna delle ultime 16 partite giocate dal gruppo (la numerazione conta tutte le partite). Conta **chi è davvero in squadra** quando si inserisce il risultato, non le risposte al sondaggio: verde = ha giocato, viola = ha giocato ed è uscito infortunato, grigio = non ha giocato (anche se aveva risposto "Forse"); ★ se è stato l'MVP. "Non aveva risposto" compare solo nel suggerimento al passaggio del mouse. Il tocco apre la partita. Se un "Forse" diventa "Sì" o c'è una sostituzione all'ultimo, l'organizzatore usa "Iscrivi un giocatore…" prima di salvare le squadre.
- **Infortuni** (migrazione 0036): nel modulo del risultato ogni giocatore ha la casella 🩹. Chi è segnato infortunato nell'ultima partita giocata mostra un cerotto in alto a destra della carta (al posto del logo) finché non gioca di nuovo; saltare partite non lo toglie. Se si corregge il risultato, il segno si aggiorna.
- **Tipi di carta** (design originale, come i livelli di una carta calcistica): Bronzo (sotto 60), Argento (60), Oro (70), Oro raro (80), Speciale (88), Icona (93). Cambiano colori, bordo, disegno di fondo e, dall'Oro raro in su, un riflesso che attraversa la carta. Valgono per la carta tecnica, per il campioncino e per il badge dell'Overall. Le soglie sono `CARD_TIERS` in [`src/lib/ratings.js`](src/lib/ratings.js): per spostarle basta cambiare un numero.
- **Schermi grandi**: da 1024 px il sito usa colonne (home, partita, scheda giocatore, elenco giocatori) e si allarga fino a 1560 px sui monitor; i form restano stretti e centrati.
- Portiere a turno: lo slot "porta" del modulo è coperto a turno; "Porta (a turno)" è la media della squadra nelle doti da portiere.
- Attacco, centrocampo e difesa = media della squadra nelle rispettive doti (nel calcetto tutti attaccano e difendono).
- Squadre equilibrate: ricerca esaustiva della divisione migliore fino a 16 giocatori, ricerca locale oltre. I giocatori "bloccati" restano nella loro squadra.
- Chi esce dai confermati viene tolto automaticamente dalle squadre salvate.

## Regole partite

- Ogni membro attivo può creare una partita. La gestiscono chi l'ha creata e gli admin.
- Posti = 2 × giocatori per squadra (es. 5 vs 5 = 10 posti).
- "Partecipo" prima della scadenza: confermato se c'è posto e nessuno è in lista d'attesa, altrimenti in coda.
- "Forse" non occupa posto. Dopo la scadenza ci si può solo ritirare.
- Lista d'attesa sempre manuale: l'organizzatore promuove, sposta in attesa (in testa alla coda) o rimuove.
- Con partita piena e almeno 2 in attesa, l'app propone la modalità successiva (es. 6 vs 6).

## Spettatore (sola lettura)

- Chi non gioca (amici, familiari) entra con Google come tutti e resta "in attesa". In Admin, sulla richiesta, un admin può premere **Spettatore** invece di Conferma: nessuna scelta dall'elenco.
- Lo spettatore vede **Home, Partite (e il dettaglio con squadre e risultato), Classifiche e Giocatori**, solo in lettura. Non può iscriversi, votare, creare o modificare nulla; non vede highlights e video; non riceve email; non compare in classifiche ed elenchi dei giocatori.
- È fatto dal database (migrazione 0034): tutte le scritture richiedono già lo stato "attivo", quindi lo spettatore le rifiuta da solo; cambia solo la lettura. Un admin può promuoverlo a giocatore con **Conferma** (scegliendo chi è) o disattivarlo; compare nella sezione "Spettatori" di Admin.
- Il link della cartella Drive di una partita sta in una tabella a parte (`match_videos`) che leggono solo i membri veri: lo spettatore non lo vede nemmeno chiamando l'API a mano.

## Esterni (ospiti)

- Se non si arriva a numero, chi gestisce la partita (organizzatore o admin) apre "Gestione organizzatore" → **➕ Aggiungi un esterno**: nome e cognome, ruolo/i facoltativi e una bravura da 1 a 10 (5 = un collega nella media). Ne servono pochi: al massimo 8 per partita.
- L'esterno occupa un posto, compare nei **Confermati** con il segno "Ospite", entra nelle squadre (la bravura vale per il bilanciamento: 1 → 44, 5 → 60, 10 → 80), nel tabellino (gol, assist, parate) e nella locandina con il suo nome.
- Si può **modificare** o **eliminare** finché non c'è il risultato; dopo resta nello storico di quella partita.
- Non entra mai in classifiche, medie voto, Overall, schede o elenco giocatori, non vota e non riceve voti singoli. Gli altri **possono votarlo MVP** (se vince è l'MVP di quella partita, ma non diventa l'"MVP del momento" con corona e carta).
- Tecnicamente (migrazione 0033) è una riga di `profiles` con `is_guest`, stato "disabled" e senza account: per questo presenze, squadre e tabellino funzionano senza altre tabelle.

## Struttura

```
index.html
src/
  main.js            avvio, sessione, render delle pagine
  lib/               client Supabase, accesso dati (api.js), logica pura e testata
  components/        header, avatar, card partita, risposte, campi form
  pages/             login, home, partite, giocatori, profilo, admin
  styles/            tema scuro
  assets/brand/      loghi aziendali Agic
public/              pagine statiche (privacy)
supabase/migrations/ schema SQL con policy RLS e RPC (eseguire in ordine)
tests/               test Vitest: logica pura, tests/db (SQL su PGlite) e tests/pages (le pagine si aprono con dati finti, in happy-dom)
.github/workflows/   deploy su GitHub Pages
```

## Sicurezza

- Il client usa SOLO la chiave **publishable** di Supabase. La chiave secret/service_role non deve mai stare nel repo o nel frontend.
- Tutte le regole di accesso sono nel database (RLS + funzioni SQL). Il controllo nel JavaScript serve solo a mostrare la pagina giusta.
- Le tabelle sono in sola lettura per i membri attivi: ogni scrittura passa da funzioni RPC che controllano permessi, orari e posti.
- Un utente autenticato ma non approvato non vede nessun dato.

## Setup (una volta sola)

### 1. Progetto Supabase

1. Crea un progetto su [supabase.com](https://supabase.com) (piano Free).
2. In **SQL Editor** esegui, in ordine, i file in [`supabase/migrations/`](supabase/migrations/) (`0001_...`, `0002_...`, ...). Ogni file va eseguito una sola volta. Per sapere quali sono già stati eseguiti usa la query di controllo in fondo a questo README.
3. In **Authentication → Sign In / Providers** disattiva **Email** (si usa solo Google).
4. Copia la **Project URL** (pulsante **Connect** in alto, oppure `https://<Project ID>.supabase.co` con il Project ID di **Settings → General**).
5. In **Settings → API Keys** copia la **Publishable key** (`sb_publishable_...`). La **Secret key** non va mai usata nell'app.

### 2. Google OAuth

1. Su [Google Cloud Console](https://console.cloud.google.com) crea un progetto.
2. In **Google Auth Platform**:
   - **Branding**: nome app, email di assistenza, Home page `https://calcettagic.github.io/CalcettAgic/`, privacy policy `https://calcettagic.github.io/CalcettAgic/privacy.html` (obbligatori per pubblicare). In **Domini autorizzati** servono `calcettagic.github.io` e il dominio `<project-ref>.supabase.co`.
   - **Audience**: tipo *External*, poi pubblica l'app (altrimenti entrano solo gli utenti di test).
   - **Data Access**: scope `openid`, `userinfo.email`, `userinfo.profile`.
   - **Clients → Create client** → *Web application*:
     - Authorized JavaScript origins: `https://calcettagic.github.io` e `http://localhost:5173`
     - Authorized redirect URIs: la callback mostrata in Supabase (`https://<project-ref>.supabase.co/auth/v1/callback`)
3. In Supabase → **Authentication → Sign In / Providers → Google**: abilita e incolla Client ID e Client Secret.
   Il Client Secret resta SOLO in Supabase.
4. In Supabase → **Authentication → URL Configuration**:
   - Site URL: `https://calcettagic.github.io/CalcettAgic/`
   - Redirect URLs: `https://calcettagic.github.io/CalcettAgic/` e `http://localhost:5173/`

### 3. Primi admin

Ogni creator accede una volta con Google (il profilo nasce *in attesa*). Poi in **SQL Editor**:

```sql
update public.profiles p
set status = 'active', app_role = 'admin', approved_at = now()
from auth.users u
where u.id = p.id and u.email in ('email-creator-1@...', 'email-creator-2@...');
```

Da quel momento le nuove richieste si approvano dalla pagina **Admin** dell'app.

### 4. GitHub Pages

1. Repo → **Settings → Pages** → Source: **GitHub Actions**.
2. Repo → **Settings → Secrets and variables → Actions → Variables**: crea
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
3. Ogni push su `main` esegue test, build e deploy.

## Sviluppo locale

```bash
npm install
cp .env.example .env.local   # poi inserisci URL e publishable key
npm run dev                  # http://localhost:5173
npm test
npm run build
```
## Dati di prova (giocatori finti)

Per provare voti, gol, bonus e portiere a turno senza radunare 8 persone, in [`supabase/test-data/`](supabase/test-data) ci sono due script da lanciare a mano nel SQL Editor (non sono migrazioni):

- `01_crea_partita_di_prova.sql`: crea 8 giocatori `[TEST] ...` e un admin finto (non possono fare login), una partita 4 contro 4 già giocata con risultato, voti e MVP, la chiude come fa l'app e mostra le caratteristiche. Si può rilanciare: gli effetti si sommano come nella realtà.
- `02_pulisci_dati_di_prova.sql`: elimina solo giocatori, partite e campi di prova (email `test.agic+N@example.invalid`, campi `[TEST] ...`).

Vanno eliminati prima del lancio vero.

## Quali migrazioni sono state eseguite?

Query di sola lettura da lanciare nell'SQL Editor (`true` = eseguita):

```sql
select
  to_regclass('public.profiles') is not null                                          as m0001,
  to_regclass('public.matches') is not null                                           as m0002,
  exists (select 1 from pg_proc where proname = 'create_match'
          and prosrc like '%deve essere nel futuro%')                                 as m0003,
  to_regclass('public.player_attributes') is not null                                 as m0004,
  exists (select 1 from information_schema.columns where table_schema = 'public'
          and table_name = 'match_teams' and column_name = 'gk_order')                as m0005,
  to_regclass('public.ratings') is not null                                           as m0006,
  exists (select 1 from information_schema.columns where table_schema = 'public'
          and table_name = 'profiles' and column_name = 'tagline')                    as m0007,
  exists (select 1 from information_schema.columns where table_schema = 'public'
          and table_name = 'matches' and column_name = 'match_quality')               as m0008,
  to_regclass('public.roster_entries') is not null                                    as m0009,
  exists (select 1 from pg_proc where proname = 'slot_sector')                        as m0010,
  exists (select 1 from pg_proc where proname = 'finalize_match'
          and prosrc like '%goal_keeping%')                                           as m0011,
  exists (select 1 from pg_proc where proname = 'finalize_match'
          and prosrc like '%participation%')                                          as m0012,
  to_regclass('public.highlights') is not null                                        as m0013,
  exists (select 1 from pg_proc where proname = 'admin_update_profile')               as m0014,
  exists (select 1 from pg_proc where proname = 'admin_reopen_match')                 as m0015,
  exists (select 1 from information_schema.columns where table_schema = 'public'
          and table_name = 'profiles' and column_name = 'champion_path')              as m0016,
  exists (select 1 from pg_proc where proname = 'set_champion_theme'
          and prosrc like '%neroverde%')                                              as m0017,
  exists (select 1 from pg_proc where proname = 'admin_set_roster_champion')          as m0018,
  to_regclass('public.highlight_reactions') is not null                               as m0019,
  exists (select 1 from pg_proc where proname = 'admin_close_voting')                 as m0020,
  exists (select 1 from pg_trigger where tgname = 'match_teams_default_attributes')   as m0021,
  exists (select 1 from pg_proc where proname = 'admin_set_roster_attributes')        as m0022,
  exists (select 1 from pg_proc where proname = 'submit_ratings'
          and prosrc like '%Hanno votato tutti%')                                     as m0023,
  to_regclass('public.email_opt_out') is not null                                     as m0024,
  to_regclass('public.admin_acceptances') is not null                                 as m0025,
  to_regclass('private.gmail_grants') is not null                                     as m0026,
  exists (select 1 from pg_proc where proname = 'my_gmail_grant' and provolatile = 'v') as m0027,
  to_regclass('private.notification_pending') is not null                             as m0028,
  exists (select 1 from pg_proc where proname = 'admin_export_data')                  as m0029,
  exists (select 1 from information_schema.columns where table_schema = 'public'
          and table_name = 'match_player_stats' and column_name = 'conceded')         as m0030,
  exists (select 1 from pg_proc where proname = 'list_waiting_roster')                as m0031,
  exists (select 1 from pg_proc where proname = 'admin_approve_member')               as m0032,
  exists (select 1 from pg_proc where proname = 'add_match_guest')                    as m0033,
  exists (select 1 from pg_proc where proname = 'admin_set_viewer')                   as m0034,
  to_regclass('public.match_photos') is not null                                      as m0035,
  exists (select 1 from pg_proc where proname = 'get_injured_players')                as m0036;
```
