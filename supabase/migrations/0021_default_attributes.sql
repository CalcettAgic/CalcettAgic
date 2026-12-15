-- AGIC FOOTBALL CLUB - Step 5.8: valutazione di partenza automatica (50 a tutto).
-- Prima, un giocatore senza valutazione base non cambiava mai le sue caratteristiche alla chiusura di una partita (non c'era una riga da
-- aggiornare) e un admin doveva impostarla a mano per primo. Ora chi viene messo in squadra riceve da solo la valutazione 50 (stelle a 3)
-- se non ce l'ha ancora, con una prima fotografia in storia ('baseline') da cui parte l'andamento e a cui si torna se la partita
-- viene riaperta. Gli admin possono sempre cambiarla dopo, come prima.

create function private.ensure_default_attributes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb;
begin
  insert into public.player_attributes as pa (
    player_id, pace, shooting, passing, dribbling, defending, physical, stamina, vision,
    gk_reflexes, gk_positioning, gk_handling, gk_diving, gk_kicking)
  values (new.player_id, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50)
  on conflict (player_id) do nothing
  returning to_jsonb(pa.*) - 'player_id' - 'updated_at' - 'updated_by' into v_new;

  if v_new is not null then
    insert into public.attribute_history (player_id, attributes, reason, changed_by)
    values (new.player_id, v_new, 'baseline', null);
  end if;
  return new;
end;
$$;

revoke all on function private.ensure_default_attributes() from public, anon, authenticated;

create trigger match_teams_default_attributes
  after insert on public.match_teams
  for each row execute function private.ensure_default_attributes();

-- Chi e' gia' in squadra in una partita da giocare o da chiudere riceve ora la valutazione di partenza.
with created as (
  insert into public.player_attributes as pa (
    player_id, pace, shooting, passing, dribbling, defending, physical, stamina, vision,
    gk_reflexes, gk_positioning, gk_handling, gk_diving, gk_kicking)
  select distinct t.player_id, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50
  from public.match_teams t
  join public.matches m on m.id = t.match_id
  where m.finalized_at is null
  on conflict (player_id) do nothing
  returning pa.player_id, to_jsonb(pa.*) - 'player_id' - 'updated_at' - 'updated_by' as attrs
)
insert into public.attribute_history (player_id, attributes, reason, changed_by)
select player_id, attrs, 'baseline', null from created;
