-- AGIC FOOTBALL CLUB - Step 5.9: valutazioni dei colleghi in elenco, prima del loro primo accesso.
-- Come per il campioncino (0018): gli admin possono impostare in anticipo le caratteristiche di chi non ha ancora fatto l'accesso,
-- cosi' ognuno parte da una base diversa. Quando un admin conferma "chi sei", le caratteristiche passano al profilo (con una fotografia
-- in storia) a patto che il giocatore non abbia ancora chiuso nessuna partita: dopo, i numeri sono quelli maturati sul campo.
-- Le caratteristiche restano sempre modificabili dagli admin dal profilo.

-- Stesse regole di admin_set_attributes (13 caratteristiche tra 1 e 99, 2 stelle tra 1 e 5): restituisce il json pulito.
create function private.clean_attributes(p_attributes jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  v numeric;
  v_attrs jsonb := '{}';
  v_keys constant text[] := array[
    'pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'stamina', 'vision',
    'gk_reflexes', 'gk_positioning', 'gk_handling', 'gk_diving', 'gk_kicking'];
  v_stars constant text[] := array['skill_moves', 'weak_foot'];
begin
  if p_attributes is null or jsonb_typeof(p_attributes) <> 'object' then
    raise exception 'Caratteristiche non valide' using errcode = '22023';
  end if;
  foreach k in array v_keys loop
    if jsonb_typeof(p_attributes -> k) is distinct from 'number' then
      raise exception 'Manca il valore di %', k using errcode = '22023';
    end if;
    v := round((p_attributes ->> k)::numeric, 1);
    if v < 1 or v > 99 then
      raise exception 'I valori devono essere tra 1 e 99 (%)', k using errcode = '22023';
    end if;
    v_attrs := v_attrs || jsonb_build_object(k, v);
  end loop;
  foreach k in array v_stars loop
    if jsonb_typeof(p_attributes -> k) is distinct from 'number' then
      raise exception 'Manca il valore di %', k using errcode = '22023';
    end if;
    v := (p_attributes ->> k)::numeric;
    if v <> trunc(v) or v < 1 or v > 5 then
      raise exception 'Le stelle devono essere un numero intero tra 1 e 5 (%)', k using errcode = '22023';
    end if;
    v_attrs := v_attrs || jsonb_build_object(k, v::integer);
  end loop;
  return v_attrs;
end;
$$;

revoke all on function private.clean_attributes(jsonb) from public, anon, authenticated;

alter table public.roster_entries
  add column attributes jsonb check (attributes is null or jsonb_typeof(attributes) = 'object');

-- Admin: imposta (o toglie, con null) le caratteristiche di un collega che non ha ancora un profilo.
create function public.admin_set_roster_attributes(p_entry_id uuid, p_attributes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed uuid;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  select claimed_by into v_claimed from public.roster_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Collega non trovato' using errcode = 'P0002';
  end if;
  if v_claimed is not null then
    raise exception 'Il collega ha già un profilo: cambia le valutazioni dal suo profilo' using errcode = '22023';
  end if;
  update public.roster_entries
  set attributes = case when p_attributes is null then null else private.clean_attributes(p_attributes) end
  where id = p_entry_id;
end;
$$;

revoke execute on function public.admin_set_roster_attributes(uuid, jsonb) from public, anon;
grant execute on function public.admin_set_roster_attributes(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- elenco con valutazioni
create or replace function public.admin_list_roster()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'full_name', e.full_name,
      'preferred_role', e.preferred_role,
      'foot', e.foot,
      'champion_path', e.champion_path,
      'champion_theme', e.champion_theme,
      'attributes', e.attributes,
      'state', case when e.claimed_by is not null then 'claimed' when r.id is not null then 'requested' else 'free' end,
      'member', case when e.claimed_by is not null or r.id is not null then
        jsonb_build_object('id', coalesce(c.id, r.id), 'email', coalesce(cu.email, ru.email)) end
    ) order by e.full_name)
    from public.roster_entries e
    left join public.profiles c on c.id = e.claimed_by
    left join auth.users cu on cu.id = c.id
    left join public.profiles r on r.claim_entry_id = e.id
    left join auth.users ru on ru.id = r.id
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------- conferma di "chi sei": le valutazioni passano al profilo
create or replace function public.admin_set_member_status(target uuid, new_status public.member_status, p_expected_claim uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_claim uuid;
  v_name text;
  e public.roster_entries;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  if target = auth.uid() then
    raise exception 'Non puoi cambiare il tuo stato' using errcode = '42501';
  end if;

  select app_role, claim_entry_id, btrim(full_name) into v_role, v_claim, v_name from public.profiles where id = target for update;
  if not found then
    raise exception 'Membro non trovato' using errcode = 'P0002';
  end if;
  if v_role = 'admin' then
    raise exception 'Non puoi cambiare lo stato di un admin' using errcode = '42501';
  end if;
  if new_status = 'active' then
    if v_claim is distinct from p_expected_claim then
      raise exception 'La richiesta di questo collega è cambiata: ricarica la pagina' using errcode = '40001';
    end if;
    if v_claim is null and v_name = '' then
      raise exception 'Questo profilo non ha un nome: impostalo con il pulsante Nome prima di approvare' using errcode = '22023';
    end if;
  end if;

  update public.profiles
  set status      = new_status,
      approved_at = case when new_status = 'active' then now() else approved_at end,
      approved_by = case when new_status = 'active' then auth.uid() else approved_by end
  where id = target;

  -- Approvazione con identità: il profilo prende nome, ruolo, piede, campioncino e valutazioni del collega scelto.
  if new_status = 'active' and v_claim is not null then
    select * into e from public.roster_entries where id = v_claim for update;
    if not found or e.claimed_by is not null then
      raise exception 'Il nome scelto non è più disponibile: togli la richiesta e fallo scegliere di nuovo' using errcode = '22023';
    end if;
    update public.roster_entries set claimed_by = target, claimed_at = now(), champion_path = null where id = e.id;
    update public.profiles
    set full_name = e.full_name,
        preferred_role = coalesce(e.preferred_role, preferred_role),
        foot = coalesce(e.foot, foot),
        champion_path = coalesce(e.champion_path, champion_path),
        champion_theme = case when e.champion_path is not null then e.champion_theme else champion_theme end,
        claim_entry_id = null
    where id = target;

    -- Le valutazioni impostate in anticipo valgono finche' il giocatore non ha chiuso nessuna partita.
    if e.attributes is not null
       and not exists (select 1 from public.attribute_history h where h.player_id = target and h.reason = 'match') then
      insert into public.player_attributes (
        player_id, pace, shooting, passing, dribbling, defending, physical, stamina, vision,
        gk_reflexes, gk_positioning, gk_handling, gk_diving, gk_kicking, skill_moves, weak_foot, updated_at, updated_by)
      values (
        target,
        (e.attributes ->> 'pace')::numeric, (e.attributes ->> 'shooting')::numeric, (e.attributes ->> 'passing')::numeric,
        (e.attributes ->> 'dribbling')::numeric, (e.attributes ->> 'defending')::numeric, (e.attributes ->> 'physical')::numeric,
        (e.attributes ->> 'stamina')::numeric, (e.attributes ->> 'vision')::numeric,
        (e.attributes ->> 'gk_reflexes')::numeric, (e.attributes ->> 'gk_positioning')::numeric, (e.attributes ->> 'gk_handling')::numeric,
        (e.attributes ->> 'gk_diving')::numeric, (e.attributes ->> 'gk_kicking')::numeric,
        (e.attributes ->> 'skill_moves')::smallint, (e.attributes ->> 'weak_foot')::smallint,
        now(), auth.uid())
      on conflict (player_id) do update set
        pace = excluded.pace, shooting = excluded.shooting, passing = excluded.passing,
        dribbling = excluded.dribbling, defending = excluded.defending, physical = excluded.physical,
        stamina = excluded.stamina, vision = excluded.vision,
        gk_reflexes = excluded.gk_reflexes, gk_positioning = excluded.gk_positioning, gk_handling = excluded.gk_handling,
        gk_diving = excluded.gk_diving, gk_kicking = excluded.gk_kicking,
        skill_moves = excluded.skill_moves, weak_foot = excluded.weak_foot,
        updated_at = now(), updated_by = auth.uid();
      insert into public.attribute_history (player_id, attributes, reason, changed_by)
      values (target, e.attributes, 'admin', auth.uid());
    end if;
  elsif new_status in ('disabled', 'rejected') then
    update public.profiles set claim_entry_id = null where id = target;
  end if;

  if new_status in ('disabled', 'rejected') then
    perform private.free_future_seats(target);
  end if;
end;
$$;
