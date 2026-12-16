-- CalcettAgic - Step 5.18: "Spettatore", un accesso in sola lettura approvato da un admin.
-- Chi non gioca (amici, familiari, chi vuole solo guardare le statistiche) entra con Google come tutti, ma un admin lo approva come
-- "spettatore": vede partite, squadre, risultati, classifiche e schede, e basta. Non puo' iscriversi, votare, creare partite,
-- modificare nulla, ne' vedere highlights e video; non riceve email e non compare in classifiche o elenchi dei giocatori.
-- Tutte le scritture passano gia' da private.lock_active_caller / is_admin, che richiedono lo stato 'active': lo spettatore le fallisce
-- da solo. Qui cambia solo la LETTURA: is_active_member() (usata solo da policy select e funzioni di lettura) include gli spettatori.

alter type public.member_status add value if not exists 'viewer';

-- Nota: il valore nuovo non si puo' usare come costante nella stessa transazione in cui nasce, per questo si confronta come testo.
create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and (status = 'active' or status::text = 'viewer')
  );
$$;

-- Solo i membri veri (non gli spettatori): per highlights e video.
create function public.is_full_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active'
  );
$$;

revoke execute on function public.is_full_member() from public, anon;
grant execute on function public.is_full_member() to authenticated;

drop policy highlights_select on public.highlights;
create policy highlights_select on public.highlights
  for select to authenticated using ((select public.is_full_member()));
drop policy highlight_players_select on public.highlight_players;
create policy highlight_players_select on public.highlight_players
  for select to authenticated using ((select public.is_full_member()));
drop policy highlight_reactions_select on public.highlight_reactions;
create policy highlight_reactions_select on public.highlight_reactions
  for select to authenticated using ((select public.is_full_member()));

-- ---------------------------------------------------------------- il link dei video non e' piu' una colonna di matches
-- matches e' leggibile anche dagli spettatori e la tabella non ha permessi per colonna: il link alla cartella Drive con la registrazione
-- passa in una tabella a parte, che leggono solo i membri veri (gli spettatori non vedono i video nemmeno chiamando l'API a mano).
create table public.match_videos (
  match_id  uuid primary key references public.matches (id) on delete cascade,
  folder_id text not null check (folder_id ~ '^[A-Za-z0-9_-]{10,100}$')
);
alter table public.match_videos enable row level security;
revoke all on public.match_videos from anon, authenticated;
grant select on public.match_videos to authenticated;
create policy match_videos_select on public.match_videos
  for select to authenticated using ((select public.is_full_member()));

insert into public.match_videos (match_id, folder_id)
select id, video_folder_id from public.matches where video_folder_id is not null;
alter table public.matches drop column video_folder_id;

-- admin_set_match_video e' la versione della 0013: scrive nella tabella nuova (link vuoto = rimuovi).
create or replace function public.admin_set_match_video(p_match_id uuid, p_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_folder text;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if btrim(coalesce(p_url, '')) <> '' then
    v_folder := private.drive_id(p_url, 'folder');
    if v_folder is null then
      raise exception 'Incolla il link di una cartella di Google Drive (Condividi, poi Copia link)' using errcode = '22023';
    end if;
  end if;
  perform 1 from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'Partita non trovata' using errcode = 'P0002';
  end if;
  if v_folder is null then
    delete from public.match_videos where match_id = p_match_id;
  else
    insert into public.match_videos (match_id, folder_id) values (p_match_id, v_folder)
    on conflict (match_id) do update set folder_id = excluded.folder_id;
  end if;
  update public.matches set updated_at = now() where id = p_match_id;
end;
$$;

-- admin_export_data e' la versione della 0029, con in piu' i link dei video.
create or replace function public.admin_export_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'app', 'CalcettAgic',
    'exported_at', now(),
    'note', 'Copia dei dati senza voti singoli, MVP votati, risposte sulla partita, email e permessi Gmail.',
    'profiles', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.profiles t),
    'roster_entries', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.roster_entries t),
    'venues', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.venues t),
    'matches', (select coalesce(jsonb_agg(to_jsonb(t) order by t.starts_at), '[]'::jsonb) from public.matches t),
    'match_videos', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.match_videos t),
    'attendances', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.attendances t),
    'match_teams', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.match_teams t),
    'match_player_stats', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.match_player_stats t),
    'player_attributes', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.player_attributes t),
    'attribute_history', (select coalesce(jsonb_agg(to_jsonb(t) order by t.changed_at), '[]'::jsonb) from public.attribute_history t),
    'highlights', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.highlights t),
    'highlight_players', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.highlight_players t),
    'highlight_reactions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.highlight_reactions t),
    'notification_settings', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.notification_settings t),
    'email_opt_out', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.email_opt_out t),
    'admin_acceptances', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.admin_acceptances t)
  );
end;
$$;

-- ---------------------------------------------------------------- l'admin approva come spettatore
create function public.admin_set_viewer(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_status text;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if target = auth.uid() then
    raise exception 'Non puoi cambiare il tuo stato' using errcode = '42501';
  end if;

  select app_role, status::text into v_role, v_status from public.profiles where id = target and not is_guest for update;
  if not found then
    raise exception 'Membro non trovato' using errcode = 'P0002';
  end if;
  if v_role = 'admin' then
    raise exception 'Non puoi cambiare lo stato di un admin' using errcode = '42501';
  end if;
  if v_status not in ('pending', 'rejected', 'disabled') then
    raise exception 'Si può approvare come spettatore solo chi è in attesa, rifiutato o disattivato' using errcode = '22023';
  end if;

  update public.profiles
  set status = 'viewer', approved_at = now(), approved_by = auth.uid(), claim_entry_id = null
  where id = target;
end;
$$;

revoke execute on function public.admin_set_viewer(uuid) from public, anon;
grant execute on function public.admin_set_viewer(uuid) to authenticated;

-- admin_approve_member e' la versione della 0032: ora promuove a membro anche uno spettatore.
create or replace function public.admin_approve_member(target uuid, p_entry uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  perform 1 from public.profiles where id = target and status::text in ('pending', 'viewer') and not is_guest for update;
  if not found then
    raise exception 'Questo collega non è più in attesa: ricarica la pagina' using errcode = '22023';
  end if;

  if p_entry is not null then
    perform 1 from public.roster_entries where id = p_entry and claimed_by is null for update;
    if not found then
      raise exception 'Questo nome non è disponibile: ricarica la pagina' using errcode = 'P0002';
    end if;
    update public.profiles set claim_entry_id = null where claim_entry_id = p_entry and id <> target and status = 'pending';
  end if;
  update public.profiles set claim_entry_id = p_entry where id = target;

  -- Da qui vale l'approvazione di sempre: nome, ruolo, piede, campioncino e valutazioni passano dal collega al profilo.
  perform public.admin_set_member_status(target, 'active', p_entry);
end;
$$;
