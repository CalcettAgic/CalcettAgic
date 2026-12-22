import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './styles/main.css';
import { supabase, isConfigured } from './lib/supabase.js';
import { h } from './lib/dom.js';
import { parseRoute, resolveView } from './lib/access.js';
import { renderHeader } from './components/header.js';
import { loginPage } from './pages/login.js';
import { pendingPage, blockedPage, setupPage } from './pages/status.js';
import { homePage } from './pages/home.js';
import { adminPage } from './pages/admin.js';
import { adminRatingsPage } from './pages/adminRatings.js';
import { matchesPage } from './pages/matches.js';
import { matchFormPage } from './pages/matchForm.js';
import { matchDetailPage } from './pages/matchDetail.js';
import { playerPage, playersPage, waitingPage } from './pages/players.js';
import { profilePage } from './pages/profile.js';
import { ratingsPage } from './pages/ratings.js';
import { playerEditPage } from './pages/playerEdit.js';
import { teamsEditorPage } from './pages/teamsEditor.js';
import { matchResultPage } from './pages/matchResult.js';
import { matchVotePage } from './pages/matchVote.js';
import { leaderboardsPage } from './pages/leaderboards.js';
import { highlightsPage } from './pages/highlights.js';
import { photosPage } from './pages/photos.js';
import { adminWelcomePage } from './pages/adminWelcome.js';
import { getAdminTermsVersion, getCurrentMvp, getInjuredPlayers, getMyGmailGrant, listNotificationSettings, listPendingNotifications, saveGmailGrant } from './lib/api.js';
import { setCurrentMvp } from './lib/currentMvp.js';
import { setInjuredPlayers } from './lib/injured.js';
import { finishGmailConnect } from './lib/gmail.js';
import { setFlash } from './lib/flash.js';
import { gmailBanner } from './components/gmailBanner.js';

const PAGES = {
  login: loginPage,
  pending: pendingPage,
  blocked: blockedPage,
  'admin-welcome': adminWelcomePage,
  home: homePage,
  admin: adminPage,
  'admin-ratings': adminRatingsPage,
  matches: matchesPage,
  'match-new': matchFormPage,
  match: matchDetailPage,
  'match-edit': matchFormPage,
  'match-teams': teamsEditorPage,
  'match-result': matchResultPage,
  'match-vote': matchVotePage,
  leaderboards: leaderboardsPage,
  highlights: highlightsPage,
  photos: photosPage,
  players: playersPage,
  player: playerPage,
  waiting: waitingPage,
  'player-ratings': ratingsPage,
  'roster-ratings': ratingsPage,
  'player-edit': playerEditPage,
  profile: profilePage,
};

const app = document.getElementById('app');
const state = { session: null, profile: null, authError: null };
let renderId = 0;
let loadId = 0;

async function fetchProfile(session) {
  if (!session) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url, status, app_role, approved_at, nickname, tagline, preferred_role, secondary_roles, foot, champion_path, champion_theme')
    .eq('id', session.user.id)
    .maybeSingle();
  if (error) throw error;
  // Gli admin devono aver accettato le regole attuali; se la tabella non c'è ancora (migrazione non eseguita) non si blocca nessuno.
  if (data?.app_role === 'admin') {
    data.admin_terms_version = await getAdminTermsVersion(supabase, data.id).catch(() => undefined);
    // Per il banner del permesso Gmail: se le funzioni non ci sono ancora (migrazione non eseguita) il banner non compare.
    data.gmail_status = (await getMyGmailGrant(supabase).catch(() => null))?.status;
    const notices = await listNotificationSettings(supabase).catch(() => []);
    data.notices_on = notices.some((row) => row.enabled && row.kind !== 'new_match');
    data.pending_emails = (await listPendingNotifications(supabase).catch(() => [])).length;
  }
  return data;
}

// L'MVP del momento e gli infortunati servono a molti componenti: si leggono una volta ogni mezzo minuto (e dopo ogni refresh) solo per chi e' dentro.
const mvpCache = { at: 0 };
async function loadCurrentMvp(view) {
  if (['login', 'pending', 'blocked', 'admin-welcome'].includes(view)) return;
  if (Date.now() - mvpCache.at > 30000) {
    const [mvp, injured] = await Promise.all([getCurrentMvp(supabase).catch(() => null), getInjuredPlayers(supabase).catch(() => [])]);
    setCurrentMvp(mvp);
    setInjuredPlayers(injured);
    mvpCache.at = Date.now();
  }
}

async function render() {
  const id = ++renderId;
  const route = parseRoute(window.location.hash);
  const view = resolveView({ session: state.session, profile: state.profile, route });
  const ctx = { supabase, profile: state.profile, route: view, params: { id: route.id }, refresh, authError: state.authError };
  await loadCurrentMvp(view);
  const content = await PAGES[view](ctx);
  if (id !== renderId) return;
  const bare = view === 'login' || view === 'admin-welcome';
  app.replaceChildren(...(bare ? [] : [renderHeader(ctx)]), h('div', { class: 'content' }, bare ? null : gmailBanner({ supabase, profile: state.profile }), content));
}

function showError(err) {
  app.replaceChildren(h('section', { class: 'center' },
    h('p', { class: 'alert', role: 'alert' }, `Errore: ${err.message || err}`)));
}

// Solo l'ultima richiesta conta: evita che il profilo di una sessione precedente sovrascriva quello attuale.
async function refresh() {
  const id = ++loadId;
  mvpCache.at = 0;
  try {
    const profile = await fetchProfile(state.session);
    if (id !== loadId) return;
    state.profile = profile;
    await render();
  } catch (err) {
    if (id === loadId) showError(err);
  }
}

const OAUTH_PARAMS = ['code', 'error', 'error_code', 'error_description', 'sb_flow_id'];

async function start() {
  if (!isConfigured) {
    app.replaceChildren(setupPage());
    return;
  }

  // initialize() completa lo scambio del ?code= OAuth (PKCE) e ne restituisce l'eventuale errore.
  const { error: initError } = await supabase.auth.initialize();
  const params = new URLSearchParams(window.location.search);
  state.authError = initError?.message || params.get('error_description') || null;
  if (OAUTH_PARAMS.some((p) => params.has(p))) {
    OAUTH_PARAMS.forEach((p) => params.delete(p));
    const query = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);
  }

  const { data } = await supabase.auth.getSession();
  state.session = data.session;

  // Ritorno dal login con il permesso Gmail: lo si consegna alla funzione del server subito, perche' il browser non lo conserva.
  const connected = await finishGmailConnect(data.session, (token) => saveGmailGrant(supabase, token));
  if (connected) {
    setFlash(connected.message);
    window.location.hash = '#/admin';
  }

  // Callback non async (come da documentazione supabase-js); il lavoro asincrono è rinviato.
  // SIGNED_IN per lo stesso utente (es. ritorno sulla scheda) non ridisegna: si perderebbero i form.
  supabase.auth.onAuthStateChange((event, session) => {
    const sameUser = state.session?.user?.id === session?.user?.id;
    state.session = session;
    if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return;
    if (event === 'SIGNED_IN' && sameUser) return;
    state.authError = null;
    setTimeout(refresh, 0);
  });

  // Cambiando pagina si riparte dall'alto (altrimenti resta la posizione di scorrimento della pagina precedente); i refresh no.
  window.addEventListener('hashchange', () => render().then(() => window.scrollTo(0, 0)).catch(showError));
  await refresh();
}

start().catch(showError);
