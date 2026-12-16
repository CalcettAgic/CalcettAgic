-- CalcettAgic - Step 5.16: chi entra non sceglie piu' "chi sei": lo abbina un admin (con una proposta calcolata dal sito).
-- admin_approve_member: l'admin approva un profilo in attesa scegliendo (o confermando) il collega dell'elenco a cui corrisponde,
-- in un'unica operazione. Se un altro profilo in attesa aveva chiesto lo stesso nome, quella richiesta viene tolta: decide l'admin.
-- claim_roster_entry e get_free_roster restano disponibili ma la pagina di attesa non li usa piu'.

create function public.admin_approve_member(target uuid, p_entry uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  perform 1 from public.profiles where id = target and status = 'pending' for update;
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

revoke execute on function public.admin_approve_member(uuid, uuid) from public, anon;
grant execute on function public.admin_approve_member(uuid, uuid) to authenticated;
