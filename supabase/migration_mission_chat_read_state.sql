-- Dernière consultation du fil de messagerie par mission (pour afficher « lu par… »)

create table if not exists public.mission_chat_read_state (
  mission_id uuid not null references public.missions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (mission_id, user_id)
);

create index if not exists mission_chat_read_state_mission_idx
  on public.mission_chat_read_state (mission_id);

alter table public.mission_chat_read_state enable row level security;

drop policy if exists "mission_chat_read_state_select" on public.mission_chat_read_state;
drop policy if exists "mission_chat_read_state_insert" on public.mission_chat_read_state;
drop policy if exists "mission_chat_read_state_update" on public.mission_chat_read_state;

create policy "mission_chat_read_state_select"
  on public.mission_chat_read_state for select
  to authenticated
  using (
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
    or mission_id in (
      select mission_id from public.candidatures
      where volunteer_id = auth.uid() and status = 'acceptee'
    )
  );

create policy "mission_chat_read_state_insert"
  on public.mission_chat_read_state for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and (
      mission_id in (
        select id from public.missions where association_id = auth.uid()
      )
      or mission_id in (
        select mission_id from public.candidatures
        where volunteer_id = auth.uid() and status = 'acceptee'
      )
    )
  );

create policy "mission_chat_read_state_update"
  on public.mission_chat_read_state for update
  to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (
      mission_id in (
        select id from public.missions where association_id = auth.uid()
      )
      or mission_id in (
        select mission_id from public.candidatures
        where volunteer_id = auth.uid() and status = 'acceptee'
      )
    )
  );
