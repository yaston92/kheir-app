-- Migration : adresse exacte des missions
-- Exécuter dans l'éditeur SQL de Supabase.

alter table public.missions
  add column if not exists address text not null default '';
