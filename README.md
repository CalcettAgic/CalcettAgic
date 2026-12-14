# AGIC FOOTBALL CLUB ⚽

Piattaforma web per organizzare le partite di calcetto tra colleghi Agic.

- Frontend: HTML, CSS e JavaScript (ES modules), build con [Vite](https://vite.dev), deploy su GitHub Pages.
- Backend: [Supabase](https://supabase.com) (Postgres, Auth con Google, Row Level Security).

## Stato

**Step 0** – accesso con Google, approvazione dei membri da parte degli admin, deploy.

## Struttura

```
index.html
src/
  main.js            avvio, sessione, render delle pagine
  lib/               client Supabase, helper DOM, logica di accesso (pura, testata)
  components/        header, avatar, brand
  pages/             login, attesa, home, admin
  styles/            tema scuro
  assets/brand/      loghi aziendali Agic
supabase/migrations/ schema SQL con policy RLS
tests/               test Vitest
.github/workflows/   deploy su GitHub Pages
```

## Sicurezza

- Il client usa SOLO la chiave **publishable** di Supabase. La chiave secret/service_role non deve mai stare nel repo o nel frontend.
- Tutte le regole di accesso sono nel database (RLS + funzioni SQL). Il controllo nel JavaScript serve solo a mostrare la pagina giusta.
- Un utente autenticato ma non approvato non vede nessun dato.

## Setup (una volta sola)

### 1. Progetto Supabase

1. Crea un progetto su [supabase.com](https://supabase.com) (piano Free).
2. In **SQL Editor** esegui il contenuto di [`supabase/migrations/0001_auth_profiles.sql`](supabase/migrations/0001_auth_profiles.sql).
3. In **Authentication → Sign In / Providers** disattiva **Email** (si usa solo Google).
4. Copia la **Project URL** (pulsante **Connect** in alto, oppure `https://<Project ID>.supabase.co` con il Project ID di **Settings → General**).
5. In **Settings → API Keys** copia la **Publishable key** (`sb_publishable_...`). La **Secret key** non va mai usata nell'app.

### 2. Google OAuth

1. Su [Google Cloud Console](https://console.cloud.google.com) crea un progetto.
2. In **Google Auth Platform**:
   - **Branding**: nome app, email di assistenza, Home page `https://gabrielschifoneagic.github.io/CalcettAgic/`, privacy policy `https://gabrielschifoneagic.github.io/CalcettAgic/privacy.html` (obbligatori per pubblicare).
   - **Audience**: tipo *External*, poi pubblica l'app (altrimenti entrano solo gli utenti di test).
   - **Data Access**: scope `openid`, `userinfo.email`, `userinfo.profile`.
   - **Clients → Create client** → *Web application*:
     - Authorized JavaScript origins: `https://gabrielschifoneagic.github.io` e `http://localhost:5173`
     - Authorized redirect URIs: la callback mostrata in Supabase (`https://<project-ref>.supabase.co/auth/v1/callback`)
3. In Supabase → **Authentication → Sign In / Providers → Google**: abilita e incolla Client ID e Client Secret.
   Il Client Secret resta SOLO in Supabase.
4. In Supabase → **Authentication → URL Configuration**:
   - Site URL: `https://gabrielschifoneagic.github.io/CalcettAgic/`
   - Redirect URLs: `https://gabrielschifoneagic.github.io/CalcettAgic/` e `http://localhost:5173/`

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