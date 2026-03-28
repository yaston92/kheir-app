-- Colonne manquante → erreur PostgREST : « could not find the country column of missions ».
-- Exécuter dans le SQL Editor Supabase. Déjà inclus dans migration_address_scope.sql.
alter table public.missions
  add column if not exists country text not null default 'France';
