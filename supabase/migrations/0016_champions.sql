-- AGIC FOOTBALL CLUB - Step 5.3: campioncini (caricature dei giocatori).
-- Le immagini stanno in Supabase Storage (bucket 'champions'): solo PNG, massimo 2 MB, le carica solo un admin.
-- Il bucket e' pubblico in lettura (l'immagine si usa come <img>), ma i nomi file sono UUID non indovinabili e si tratta di
-- disegni, non di foto. Nel profilo si salva solo il percorso, validato qui: {id giocatore}/{uuid}.png, e il file deve esistere.
-- Ogni giocatore sceglie il tema dello sfondo della propria carta (4 temi originali).

alter table public.profiles
  add column champion_path text check (champion_path is null or champion_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$'),
  add column champion_theme text not null default 'nerazzurro' check (champion_theme in ('nerazzurro', 'rossonero', 'azzurro', 'campo'));

-- ---------------------------------------------------------------- archivio immagini
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('champions', 'champions', true, 2097152, array['image/png'])
on conflict (id) do update
  set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/png'];

-- Lettura (serve anche a cancellare/sostituire un file), scrittura solo per gli admin.
create policy champions_select on storage.objects
  for select to authenticated using (bucket_id = 'champions' and (select public.is_active_member()));
create policy champions_admin_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'champions' and (select public.is_admin()));
create policy champions_admin_update on storage.objects
  for update to authenticated using (bucket_id = 'champions' and (select public.is_admin()))
  with check (bucket_id = 'champions' and (select public.is_admin()));
create policy champions_admin_delete on storage.objects
  for delete to authenticated using (bucket_id = 'champions' and (select public.is_admin()));

-- ---------------------------------------------------------------- RPC
-- Admin: collega al giocatore un file gia' caricato (o lo toglie con p_path nullo).
create function public.admin_set_champion(p_target uuid, p_path text)
returns void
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
  perform 1 from public.profiles where id = p_target and status = 'active' for update;
  if not found then
    raise exception 'Giocatore non trovato o non attivo' using errcode = 'P0002';
  end if;
  if p_path is not null then
    if p_path !~ ('^' || p_target::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$') then
      raise exception 'Percorso del file non valido' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'champions' and name = p_path) then
      raise exception 'File non trovato: caricalo prima' using errcode = 'P0002';
    end if;
  end if;
  update public.profiles set champion_path = p_path where id = p_target;
end;
$$;

-- Il giocatore sceglie il tema della propria carta; un admin puo' sceglierlo per chiunque.
create function public.set_champion_theme(p_target uuid, p_theme text)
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
  if p_theme is null or p_theme not in ('nerazzurro', 'rossonero', 'azzurro', 'campo') then
    raise exception 'Tema non valido' using errcode = '22023';
  end if;
  update public.profiles set champion_theme = p_theme where id = p_target and status = 'active';
  if not found then
    raise exception 'Giocatore non trovato o non attivo' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.admin_set_champion(uuid, text) from public, anon;
revoke execute on function public.set_champion_theme(uuid, text) from public, anon;
grant execute on function public.admin_set_champion(uuid, text) to authenticated;
grant execute on function public.set_champion_theme(uuid, text) to authenticated;
