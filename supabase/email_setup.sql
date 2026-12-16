-- CalcettAgic - configurazione una tantum degli avvisi via email. NON e' una migrazione: si esegue a mano nel SQL Editor di Supabase,
-- dopo la migrazione 0024 e dopo aver pubblicato la funzione "notify" (vedi README, sezione "Avvisi via email").
-- Sostituisci i due valori tra apici: l'indirizzo della funzione e un segreto lungo a caso (lo stesso che metti nei segreti della funzione).

create extension if not exists pg_net;
create extension if not exists pg_cron;

insert into private.app_config (key, value) values
  ('notify_url', 'https://IL-TUO-PROGETTO.supabase.co/functions/v1/notify'),
  ('notify_secret', 'METTI-QUI-UN-SEGRETO-LUNGO')
on conflict (key) do update set value = excluded.value;

-- Promemoria per votare: ogni ora controlla le partite con meno di 24 ore alla chiusura delle votazioni.
select cron.schedule('calcettagic-reminders', '0 * * * *', $$select private.send_due_reminders()$$);
