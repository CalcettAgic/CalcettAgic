-- AGIC FOOTBALL CLUB - Step 5.6: reazioni ai clip (applauso e fuoco).
-- Ogni membro attivo puo' mettere o togliere una reazione per tipo su ogni clip. Tutti i membri attivi vedono chi ha reagito (sono
-- solo conteggi nel sito); le scritture passano da una RPC.

create table public.highlight_reactions (
  highlight_id uuid not null references public.highlights (id) on delete cascade,
  player_id    uuid not null references public.profiles (id) on delete cascade,
  emoji        text not null check (emoji in ('clap', 'fire')),
  created_at   timestamptz not null default now(),
  primary key (highlight_id, player_id, emoji)
);
create index highlight_reactions_player_idx on public.highlight_reactions (player_id);

alter table public.highlight_reactions enable row level security;
revoke all on public.highlight_reactions from anon, authenticated;
grant select on public.highlight_reactions to authenticated;
create policy highlight_reactions_select on public.highlight_reactions
  for select to authenticated using ((select public.is_active_member()));

-- Mette la reazione se non c'e', la toglie se c'e'. Restituisce true se ora e' attiva.
create function public.toggle_highlight_reaction(p_highlight_id uuid, p_emoji text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  c := private.lock_active_caller();
  if p_emoji is null or p_emoji not in ('clap', 'fire') then
    raise exception 'Reazione non valida' using errcode = '22023';
  end if;
  -- Il lock sul clip evita di reagire a un clip che un admin sta eliminando.
  perform 1 from public.highlights where id = p_highlight_id for share;
  if not found then
    raise exception 'Clip non trovato' using errcode = 'P0002';
  end if;

  delete from public.highlight_reactions
  where highlight_id = p_highlight_id and player_id = c.caller_id and emoji = p_emoji;
  if found then
    return false;
  end if;
  insert into public.highlight_reactions (highlight_id, player_id, emoji)
  values (p_highlight_id, c.caller_id, p_emoji);
  return true;
end;
$$;

revoke execute on function public.toggle_highlight_reaction(uuid, text) from public, anon;
grant execute on function public.toggle_highlight_reaction(uuid, text) to authenticated;
