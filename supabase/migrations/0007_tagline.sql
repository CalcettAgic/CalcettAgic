-- AGIC FOOTBALL CLUB - Step 3.1: frase personale ("tagline") scelta dal giocatore.
-- Additiva: nuova colonna e nuova funzione, nessuna funzione esistente viene modificata.

alter table public.profiles
  add column tagline text check (tagline is null or char_length(tagline) between 2 and 40);

create function public.set_my_tagline(p_tagline text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_text text := nullif(btrim(coalesce(p_tagline, '')), '');
begin
  c := private.lock_active_caller();

  if v_text is not null and char_length(v_text) not between 2 and 40 then
    raise exception 'La frase deve avere tra 2 e 40 caratteri' using errcode = '22023';
  end if;
  -- Solo una riga: niente a capo né tabulazioni.
  if v_text is not null and v_text ~ '[\r\n\t]' then
    raise exception 'La frase deve stare su una sola riga' using errcode = '22023';
  end if;

  update public.profiles set tagline = v_text where id = c.caller_id;
end;
$$;

revoke execute on function public.set_my_tagline(text) from public, anon;
grant execute on function public.set_my_tagline(text) to authenticated;
