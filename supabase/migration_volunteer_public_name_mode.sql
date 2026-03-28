-- Bénévole : choix d’affichage pseudo vs prénom + nom pour les associations.

alter table public.profiles
  add column if not exists volunteer_public_name_mode text not null default 'username'
  check (volunteer_public_name_mode in ('real_name', 'username'));

comment on column public.profiles.volunteer_public_name_mode is
  'Bénévole : username (pseudo, défaut) ou real_name (prénom+nom) visible par les associations.';
