-- CalcettAgic - Step 5.19: galleria foto delle partite.
-- Le foto stanno in Supabase Storage (bucket 'photos', PRIVATO): solo JPEG, le carica solo un admin, le vedono solo i membri veri
-- (non gli spettatori) tramite indirizzi temporanei. Ogni foto e' un file grande ({partita}/{id}.jpg) e una miniatura ({partita}/{id}_t.jpg),
-- ridotti nel browser prima dell'invio. Nel database resta solo la riga con id, partita e didascalia.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'];

-- Lettura solo per i membri veri; scrittura solo per gli admin e solo con nomi file validi.
create policy photos_select on storage.objects
  for select to authenticated using (bucket_id = 'photos' and (select public.is_full_member()));
create policy photos_admin_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'photos' and (select public.is_admin())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(_t)?\.jpg$');
create policy photos_admin_update on storage.objects
  for update to authenticated using (bucket_id = 'photos' and (select public.is_admin()))
  with check (bucket_id = 'photos' and (select public.is_admin()));
create policy photos_admin_delete on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and (select public.is_admin()));

create table public.match_photos (
  id         uuid primary key,
  match_id   uuid not null references public.matches (id) on delete cascade,
  caption    text check (caption is null or char_length(caption) <= 140),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index match_photos_match_idx on public.match_photos (match_id, created_at);
create index match_photos_created_idx on public.match_photos (created_at desc);

alter table public.match_photos enable row level security;
revoke all on public.match_photos from anon, authenticated;
grant select on public.match_photos to authenticated;
create policy match_photos_select on public.match_photos
  for select to authenticated using ((select public.is_full_member()));

-- ---------------------------------------------------------------- RPC (solo admin)
-- Collega alla partita una foto gia' caricata: devono esistere sia il file grande sia la miniatura.
create function public.admin_add_match_photo(p_id uuid, p_match_id uuid, p_caption text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_caption text := nullif(btrim(coalesce(p_caption, '')), '');
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'Foto non valida' using errcode = '22023';
  end if;
  if v_caption is not null and char_length(v_caption) > 140 then
    raise exception 'La didascalia può avere al massimo 140 caratteri' using errcode = '22023';
  end if;
  perform 1 from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'Partita non trovata' using errcode = 'P0002';
  end if;
  if (select count(*) from public.match_photos where match_id = p_match_id) >= 150 then
    raise exception 'Troppe foto per questa partita (massimo 150)' using errcode = '22023';
  end if;
  if (select count(*) from storage.objects where bucket_id = 'photos'
        and name in (p_match_id::text || '/' || p_id::text || '.jpg', p_match_id::text || '/' || p_id::text || '_t.jpg')) <> 2 then
    raise exception 'File non trovati: carica prima la foto' using errcode = 'P0002';
  end if;
  insert into public.match_photos (id, match_id, caption, created_by) values (p_id, p_match_id, v_caption, c.caller_id);
end;
$$;

create function public.admin_set_photo_caption(p_id uuid, p_caption text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_caption text := nullif(btrim(coalesce(p_caption, '')), '');
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if v_caption is not null and char_length(v_caption) > 140 then
    raise exception 'La didascalia può avere al massimo 140 caratteri' using errcode = '22023';
  end if;
  update public.match_photos set caption = v_caption where id = p_id;
  if not found then
    raise exception 'Foto non trovata' using errcode = 'P0002';
  end if;
end;
$$;

-- Toglie la riga e restituisce la partita: i due file li cancella poi il sito dall'archivio.
create function public.admin_delete_match_photo(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_match uuid;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  delete from public.match_photos where id = p_id returning match_id into v_match;
  if not found then
    raise exception 'Foto non trovata' using errcode = 'P0002';
  end if;
  return v_match;
end;
$$;

revoke execute on function public.admin_add_match_photo(uuid, uuid, text) from public, anon;
revoke execute on function public.admin_set_photo_caption(uuid, text) from public, anon;
revoke execute on function public.admin_delete_match_photo(uuid) from public, anon;
grant execute on function public.admin_add_match_photo(uuid, uuid, text) to authenticated;
grant execute on function public.admin_set_photo_caption(uuid, text) to authenticated;
grant execute on function public.admin_delete_match_photo(uuid) to authenticated;

-- admin_export_data e' la versione della 0034, con in piu' l'elenco delle foto (i file restano nell'archivio).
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
    'note', 'Copia dei dati senza voti singoli, MVP votati, risposte sulla partita, email, permessi Gmail e file delle foto.',
    'profiles', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.profiles t),
    'roster_entries', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.roster_entries t),
    'venues', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.venues t),
    'matches', (select coalesce(jsonb_agg(to_jsonb(t) order by t.starts_at), '[]'::jsonb) from public.matches t),
    'match_videos', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.match_videos t),
    'match_photos', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.match_photos t),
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
