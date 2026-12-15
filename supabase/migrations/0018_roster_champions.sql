-- AGIC FOOTBALL CLUB - Step 5.5: campioncino dei colleghi in elenco, prima del loro primo accesso.
-- Il profilo nasce solo al primo accesso con Google, quindi il campioncino di chi e' ancora "segnaposto" sta sull'elenco colleghi
-- (stessa regola dei profili: PNG nel bucket 'champions', solo admin, percorso {id}/{uuid}.png). Quando un admin conferma "chi sei"
-- il campioncino passa dal segnaposto al profilo; se poi il collegamento viene sciolto torna al segnaposto.

alter table public.roster_entries
  add column champion_path text check (champion_path is null or champion_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$'),
  add column champion_theme text not null default 'nerazzurro' check (champion_theme in (
    'nerazzurro', 'rossonero', 'azzurro', 'bianconero', 'giallorosso', 'biancoceleste',
    'viola', 'granata', 'rossoblu', 'gialloblu', 'neroverde', 'campo'));

-- ---------------------------------------------------------------- admin: campioncino e sfondo del segnaposto
create function public.admin_set_roster_champion(p_entry_id uuid, p_path text)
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
    raise exception 'Il collega ha già un profilo: cambia il campioncino dal suo profilo' using errcode = '22023';
  end if;
  if p_path is not null then
    if p_path !~ ('^' || p_entry_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$') then
      raise exception 'Percorso del file non valido' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'champions' and name = p_path) then
      raise exception 'File non trovato: caricalo prima' using errcode = 'P0002';
    end if;
  end if;
  update public.roster_entries set champion_path = p_path where id = p_entry_id;
end;
$$;

create function public.admin_set_roster_theme(p_entry_id uuid, p_theme text)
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
  if p_theme is null or p_theme not in (
    'nerazzurro', 'rossonero', 'azzurro', 'bianconero', 'giallorosso', 'biancoceleste',
    'viola', 'granata', 'rossoblu', 'gialloblu', 'neroverde', 'campo') then
    raise exception 'Tema non valido' using errcode = '22023';
  end if;
  select claimed_by into v_claimed from public.roster_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Collega non trovato' using errcode = 'P0002';
  end if;
  if v_claimed is not null then
    raise exception 'Il collega ha già un profilo: cambia lo sfondo dal suo profilo' using errcode = '22023';
  end if;
  update public.roster_entries set champion_theme = p_theme where id = p_entry_id;
end;
$$;

-- ---------------------------------------------------------------- elenco con campioncino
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

-- ---------------------------------------------------------------- conferma di "chi sei": il campioncino passa al profilo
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

  -- Approvazione con identità: il profilo prende nome, ruolo, piede e campioncino del collega scelto.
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
  elsif new_status in ('disabled', 'rejected') then
    update public.profiles set claim_entry_id = null where id = target;
  end if;

  if new_status in ('disabled', 'rejected') then
    perform private.free_future_seats(target);
  end if;
end;
$$;

-- Collegamento sciolto: il profilo torna in attesa e il campioncino torna al segnaposto.
create or replace function public.admin_release_roster_entry(p_entry_id uuid, p_expected_member uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed uuid;
  v_role public.app_role;
  v_path text;
  v_theme text;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  select claimed_by into v_claimed from public.roster_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Collega non trovato' using errcode = 'P0002';
  end if;
  if v_claimed is null then
    raise exception 'Questo nome non è stato preso da nessuno' using errcode = '22023';
  end if;
  if p_expected_member is not null and p_expected_member <> v_claimed then
    raise exception 'Il collegamento è cambiato: ricarica la pagina' using errcode = '40001';
  end if;
  select app_role, champion_path, champion_theme into v_role, v_path, v_theme from public.profiles where id = v_claimed for update;
  if v_role = 'admin' then
    raise exception 'Non puoi scollegare un admin' using errcode = '42501';
  end if;

  perform private.free_future_seats(v_claimed);
  -- Il profilo perde l'identità copiata dall'elenco: torna al nome dell'account Google e senza campioncino.
  update public.profiles p
  set status = 'pending',
      claim_entry_id = null,
      champion_path = null,
      full_name = left(coalesce(
        (select u.raw_user_meta_data ->> 'full_name' from auth.users u where u.id = p.id),
        (select u.raw_user_meta_data ->> 'name' from auth.users u where u.id = p.id), ''), 100)
  where p.id = v_claimed;
  update public.roster_entries
  set claimed_by = null, claimed_at = null,
      champion_path = v_path,
      champion_theme = case when v_path is not null then v_theme else champion_theme end
  where id = p_entry_id;
end;
$$;

revoke execute on function public.admin_set_roster_champion(uuid, text) from public, anon;
revoke execute on function public.admin_set_roster_theme(uuid, text) from public, anon;
grant execute on function public.admin_set_roster_champion(uuid, text) to authenticated;
grant execute on function public.admin_set_roster_theme(uuid, text) to authenticated;
