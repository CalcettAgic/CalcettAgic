-- AGIC FOOTBALL CLUB - Step 5.1: gli admin possono modificare il profilo di qualsiasi giocatore attivo.
-- Stesse regole di update_my_profile e set_my_tagline (nickname unico, frase 2-40 caratteri su una riga), ma per un altro giocatore
-- e con il nome modificabile. Non cambia stato, ruolo admin ne' valutazioni (hanno le loro funzioni).

create function public.admin_update_profile(
  p_target uuid,
  p_full_name text,
  p_nickname text,
  p_tagline text,
  p_preferred_role public.player_role,
  p_secondary_roles public.player_role[],
  p_foot public.preferred_foot
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_nick text := nullif(btrim(coalesce(p_nickname, '')), '');
  v_tag text := nullif(btrim(coalesce(p_tagline, '')), '');
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = p_target and status = 'active' for update;
  if not found then
    raise exception 'Giocatore non trovato o non attivo' using errcode = 'P0002';
  end if;

  if char_length(v_name) not between 2 and 100 then
    raise exception 'Il nome deve avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  if v_nick is not null and char_length(v_nick) > 30 then
    raise exception 'Il nickname può avere al massimo 30 caratteri' using errcode = '22023';
  end if;
  if v_nick is not null and exists (
    select 1 from public.profiles where id <> p_target and lower(btrim(nickname)) = lower(v_nick)
  ) then
    raise exception 'Il nickname "%" è già usato da un altro giocatore', v_nick using errcode = '23505';
  end if;
  if v_tag is not null and char_length(v_tag) not between 2 and 40 then
    raise exception 'La frase deve avere tra 2 e 40 caratteri' using errcode = '22023';
  end if;
  if v_tag is not null and v_tag ~ '[\r\n\t]' then
    raise exception 'La frase deve stare su una sola riga' using errcode = '22023';
  end if;

  begin
    update public.profiles
    set full_name = v_name,
        nickname = v_nick,
        tagline = v_tag,
        preferred_role = p_preferred_role,
        secondary_roles = coalesce((
          select array_agg(distinct r order by r)
          from unnest(coalesce(p_secondary_roles, '{}')) as r
          where r is distinct from p_preferred_role
        ), '{}'),
        foot = p_foot
    where id = p_target;
  exception when unique_violation then
    raise exception 'Il nickname "%" è già usato da un altro giocatore', v_nick using errcode = '23505';
  end;
end;
$$;

revoke execute on function public.admin_update_profile(uuid, text, text, text, public.player_role, public.player_role[], public.preferred_foot) from public, anon;
grant execute on function public.admin_update_profile(uuid, text, text, text, public.player_role, public.player_role[], public.preferred_foot) to authenticated;
