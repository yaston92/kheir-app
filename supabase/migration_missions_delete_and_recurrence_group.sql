-- Suppression des missions par l'association + regroupement des publications récurrentes

alter table public.missions
  add column if not exists recurrence_group_id uuid;

create index if not exists missions_recurrence_group_id_idx
  on public.missions (recurrence_group_id)
  where recurrence_group_id is not null;

drop policy if exists "missions_delete" on public.missions;

create policy "missions_delete"
  on public.missions for delete
  to authenticated
  using (auth.uid() = association_id);
