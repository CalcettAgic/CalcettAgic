-- AGIC FOOTBALL CLUB - Step 5.4: altri sfondi per i campioncini (colori delle squadre di Serie A, senza stemmi).
-- Aggiunge i temi bianconero, giallorosso, biancoceleste, viola, granata, rossoblu, gialloblu e neroverde a quelli della 0016.
-- L'elenco e' scritto qui e in src/lib/champion.js: un test controlla che coincidano.

alter table public.profiles drop constraint profiles_champion_theme_check;
alter table public.profiles add constraint profiles_champion_theme_check check (champion_theme in (
  'nerazzurro', 'rossonero', 'azzurro', 'bianconero', 'giallorosso', 'biancoceleste',
  'viola', 'granata', 'rossoblu', 'gialloblu', 'neroverde', 'campo'));

create or replace function public.set_champion_theme(p_target uuid, p_theme text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  c := private.lock_active_caller();
  if p_target is distinct from c.caller_id and not c.caller_is_admin then
    raise exception 'Puoi cambiare solo il tema della tua carta' using errcode = '42501';
  end if;
  if p_theme is null or p_theme not in (
    'nerazzurro', 'rossonero', 'azzurro', 'bianconero', 'giallorosso', 'biancoceleste',
    'viola', 'granata', 'rossoblu', 'gialloblu', 'neroverde', 'campo') then
    raise exception 'Tema non valido' using errcode = '22023';
  end if;
  update public.profiles set champion_theme = p_theme where id = p_target and status = 'active';
  if not found then
    raise exception 'Giocatore non trovato o non attivo' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.set_champion_theme(uuid, text) from public, anon;
grant execute on function public.set_champion_theme(uuid, text) to authenticated;
