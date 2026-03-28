-- Migration : ajouter la messagerie par mission
-- Exécuter dans l'éditeur SQL de Supabase.

create table if not exists public.messages (
  id uuid default gen_random_uuid() primary key,
  mission_id uuid references public.missions(id) on delete cascade not null,
  sender_id uuid references public.profiles(id) on delete cascade not null,
  sender_name text not null,
  content text not null,
  created_at timestamptz default now()
);

alter table public.messages enable row level security;

-- Lecture : association propriétaire OU bénévole ayant postulé
create policy "messages_select"
  on public.messages for select
  to authenticated
  using (
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
    or
    mission_id in (
      select mission_id from public.candidatures where volunteer_id = auth.uid()
    )
  );

-- Écriture : même condition + sender_id = utilisateur connecté
create policy "messages_insert"
  on public.messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and (
      mission_id in (
        select id from public.missions where association_id = auth.uid()
      )
      or
      mission_id in (
        select mission_id from public.candidatures where volunteer_id = auth.uid()
      )
    )
  );

-- Activer Realtime sur la table messages
alter publication supabase_realtime add table public.messages;
