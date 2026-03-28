-- Migration : restreindre la messagerie aux bénévoles acceptés uniquement
-- Exécuter dans l'éditeur SQL de Supabase si tu as déjà créé la table messages.

-- Supprimer les anciennes policies
drop policy if exists "messages_select" on public.messages;
drop policy if exists "messages_insert" on public.messages;

-- Lecture : association propriétaire OU bénévole accepté
create policy "messages_select"
  on public.messages for select
  to authenticated
  using (
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
    or
    mission_id in (
      select mission_id from public.candidatures
      where volunteer_id = auth.uid() and status = 'acceptee'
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
        select mission_id from public.candidatures
        where volunteer_id = auth.uid() and status = 'acceptee'
      )
    )
  );
