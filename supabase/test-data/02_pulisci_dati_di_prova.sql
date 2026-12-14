-- AGIC FOOTBALL CLUB - Elimina i giocatori, le partite e i campi di prova creati da 01_crea_partita_di_prova.sql.
-- Cancella solo cio' che e' marcato come prova: utenti con email test.agic+N@example.invalid, le partite create da loro
-- e i campi che iniziano con "[TEST]". I profili e le partite veri non si toccano.

delete from public.matches
where created_by in (select id from auth.users where email like 'test.agic+%@example.invalid');

delete from public.venues
where name like '[TEST] %'
  and not exists (select 1 from public.matches m where m.venue_id = venues.id);

-- Elimina anche profili, caratteristiche, storia, iscrizioni e voti collegati (a cascata).
delete from auth.users where email like 'test.agic+%@example.invalid';

select
  (select count(*) from auth.users where email like 'test.agic+%@example.invalid') as utenti_di_prova_rimasti,
  (select count(*) from public.venues where name like '[TEST] %') as campi_di_prova_rimasti;
