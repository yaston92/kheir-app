-- Présence missions : engagement du bénévole + pointage association (présent / absent) pour le taux de présence.

alter table public.candidatures
  add column if not exists attendance_committed boolean not null default true,
  add column if not exists attendance_outcome text
    null
    check (attendance_outcome is null or attendance_outcome in ('present', 'absent')),
  add column if not exists attendance_marked_at timestamptz null;

comment on column public.candidatures.attendance_committed is
  'Bénévole accepté : indique qu’il s’engage à être présent le jour J (modifiable avant le début).';
comment on column public.candidatures.attendance_outcome is
  'Pointage association après début de mission : present ou absent.';
comment on column public.candidatures.attendance_marked_at is
  'Horodatage du dernier pointage (association).';

-- Bénévole : ne met à jour que attendance_committed sur sa candidature acceptée.
create or replace function public.set_my_attendance_committed(
  p_candidature_id uuid,
  p_committed boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.candidatures c
  set attendance_committed = p_committed
  where c.id = p_candidature_id
    and c.volunteer_id = auth.uid()
    and c.status = 'acceptee';
end;
$$;

grant execute on function public.set_my_attendance_committed(uuid, boolean) to authenticated;

-- Association : pointage présent / absent pour une candidature sur ses missions.
create or replace function public.set_participant_attendance_outcome(
  p_candidature_id uuid,
  p_outcome text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_outcome is null or p_outcome not in ('present', 'absent') then
    raise exception 'outcome invalid';
  end if;

  update public.candidatures c
  set
    attendance_outcome = p_outcome,
    attendance_marked_at = now()
  from public.missions m
  where c.id = p_candidature_id
    and c.mission_id = m.id
    and m.association_id = auth.uid()
    and c.status in ('acceptee', 'annonce_retiree_par_association')
    and c.volunteer_id is not null;
end;
$$;

grant execute on function public.set_participant_attendance_outcome(uuid, text) to authenticated;
