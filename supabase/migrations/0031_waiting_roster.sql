-- CalcettAgic - Step 5.15: i colleghi dell'elenco che non hanno ancora fatto il primo accesso, visibili a tutti i membri.
-- Prima l'elenco (roster_entries) lo vedevano solo gli admin; nella pagina Giocatori comparivano solo i profili gia' entrati.
-- Qui si espone solo cio' che gia' mostra la scheda di un collega: nome, ruolo, campioncino e valutazioni. Mai email ne' chi sta chiedendo
-- quel nome (una richiesta in attesa non si vede). Dopo la conferma di "chi sei" il collega esce da questo elenco ed entra tra i giocatori.

create function public.list_waiting_roster()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_active_member() then
    raise exception 'Accesso riservato ai membri attivi' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'full_name', e.full_name,
      'preferred_role', e.preferred_role,
      'foot', e.foot,
      'champion_path', e.champion_path,
      'champion_theme', e.champion_theme,
      'attributes', e.attributes
    ) order by e.full_name)
    from public.roster_entries e
    where e.claimed_by is null
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.list_waiting_roster() from public, anon;
grant execute on function public.list_waiting_roster() to authenticated;
