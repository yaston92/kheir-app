-- Migration : permettre la suppression de candidatures
-- Le bénévole peut annuler sa propre candidature,
-- l'association peut retirer un bénévole de sa mission.
-- Exécuter dans l'éditeur SQL de Supabase.

create policy "candidatures_delete"
  on public.candidatures for delete
  to authenticated
  using (
    auth.uid() = volunteer_id
    or
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
  );
