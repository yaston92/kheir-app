-- Message du bénévole sur la candidature + droit de modifier ses missions
-- À exécuter dans le SQL Editor Supabase.

-- Message optionnel avec la demande (ex : dispo 1h seulement)
alter table public.candidatures
  add column if not exists volunteer_message text not null default '';

-- L'association peut mettre à jour ses propres missions
drop policy if exists "missions_update" on public.missions;
create policy "missions_update"
  on public.missions for update
  to authenticated
  using (auth.uid() = association_id)
  with check (auth.uid() = association_id);
