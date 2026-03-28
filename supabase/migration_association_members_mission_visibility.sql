-- Membres d'association + missions réservées aux membres
-- Exécuter dans le SQL Editor Supabase.

-- ─── 1. Table association_members ───────────────────────────────────────────
create table if not exists public.association_members (
  association_id uuid not null references public.profiles (id) on delete cascade,
  volunteer_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (association_id, volunteer_id)
);

create index if not exists association_members_volunteer_idx
  on public.association_members (volunteer_id);

alter table public.association_members enable row level security;

drop policy if exists association_members_select on public.association_members;
create policy association_members_select on public.association_members
  for select to authenticated
  using (
    association_id = auth.uid()
    or volunteer_id = auth.uid()
  );

drop policy if exists association_members_insert on public.association_members;
create policy association_members_insert on public.association_members
  for insert to authenticated
  with check (
    association_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = volunteer_id and p.role = 'benevole'
    )
  );

drop policy if exists association_members_delete on public.association_members;
create policy association_members_delete on public.association_members
  for delete to authenticated
  using (association_id = auth.uid());

-- ─── 2. Colonne visibility sur missions ─────────────────────────────────────
alter table public.missions
  add column if not exists visibility text not null default 'public';

alter table public.missions
  drop constraint if exists missions_visibility_check;

alter table public.missions
  add constraint missions_visibility_check
  check (visibility in ('public', 'members_only'));

-- ─── 3. Politique missions SELECT (remplace l’ancienne ouverte) ────────────
drop policy if exists missions_select on public.missions;

create policy missions_select on public.missions
  for select to authenticated
  using (
    association_id is null
    or association_id = auth.uid()
    or coalesce(visibility, 'public') = 'public'
    or exists (
      select 1 from public.association_members am
      where am.association_id = missions.association_id
        and am.volunteer_id = auth.uid()
    )
    or exists (
      select 1 from public.candidatures c
      where c.mission_id = missions.id
        and c.volunteer_id = auth.uid()
    )
  );

-- ─── 4. Candidatures : pas de postulation aux missions members_only sans lien
drop policy if exists candidatures_insert on public.candidatures;

create policy candidatures_insert on public.candidatures
  for insert to authenticated
  with check (
    (
      auth.uid() = volunteer_id
      and mission_id in (
        select m.id from public.missions m
        where
          m.association_id is null
          or coalesce(m.visibility, 'public') = 'public'
          or exists (
            select 1 from public.association_members am
            where am.association_id = m.association_id
              and am.volunteer_id = auth.uid()
          )
      )
    )
    or mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
  );
