-- Suppression logique des missions : l’historique (messages, candidatures) reste lié à la ligne mission.

alter table public.missions
  add column if not exists deleted_at timestamptz null;

create index if not exists missions_deleted_at_idx
  on public.missions (deleted_at)
  where deleted_at is not null;

comment on column public.missions.deleted_at is
  'Renseigné lorsque l’association retire la mission des annonces ; la ligne reste pour la messagerie.';
