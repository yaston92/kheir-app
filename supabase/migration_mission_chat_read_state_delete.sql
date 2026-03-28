-- Permettre à chaque utilisateur de supprimer sa propre ligne mission_chat_read_state
-- (ex. bénévole qui annule après acceptation : la ligne ne serait plus sélectionnable sans DELETE).

drop policy if exists "mission_chat_read_state_delete" on public.mission_chat_read_state;

create policy "mission_chat_read_state_delete"
  on public.mission_chat_read_state for delete
  to authenticated
  using (user_id = auth.uid());
