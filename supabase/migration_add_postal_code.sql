-- Migration : ajouter la colonne postal_code à la table missions
-- Exécuter dans l'éditeur SQL de Supabase si la table existe déjà.

alter table public.missions
  add column if not exists postal_code text not null default '';

-- Mettre à jour les missions de démo existantes
update public.missions set postal_code = '75010'
  where title = 'Distribution alimentaire' and postal_code = '';

update public.missions set postal_code = '69003'
  where title = 'Collecte de vêtements' and postal_code = '';

update public.missions set postal_code = '13001'
  where title = 'Aide aux devoirs' and postal_code = '';

update public.missions set postal_code = '75020'
  where title = 'Préparation de repas' and postal_code = '';

update public.missions set postal_code = '75011'
  where title like 'Accueil lors%' and postal_code = '';
