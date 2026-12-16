-- CalcettAgic - configurazione una tantum degli avvisi via email. NON e' una migrazione: si esegue a mano nel SQL Editor di Supabase,
-- dopo le migrazioni 0024 e 0026 e dopo aver pubblicato la funzione "notify" (vedi README, sezione "Avvisi via email").
-- Sostituisci i due valori tra apici: l'indirizzo della funzione e un segreto lungo a caso (lo stesso che metti nei segreti della funzione).

create extension if not exists pg_net;
create extension if not exists pg_cron;

insert into private.app_config (key, value) values
  ('notify_url', 'https://IL-TUO-PROGETTO.supabase.co/functions/v1/notify'),
  ('notify_secret', 'METTI-QUI-UN-SEGRETO-LUNGO')
on conflict (key) do update set value = excluded.value;

-- Ogni ora: promemoria per votare (meno di 24 ore alla chiusura) e nuovo tentativo per gli avvisi che non sono potuti partire
-- (per esempio perche' nessun admin aveva il Gmail collegato), per 3 giorni.
select cron.schedule('calcettagic-notifications', '0 * * * *', $$select private.send_pending_notifications()$$);
