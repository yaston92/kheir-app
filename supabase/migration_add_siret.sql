-- Migration : ajouter le SIRET aux profils
-- Exécuter dans l'éditeur SQL de Supabase.

-- 1. Ajouter la colonne siret à la table profiles
alter table public.profiles
  add column if not exists siret text not null default '';

-- 2. Mettre à jour le trigger handle_new_user pour inclure le SIRET
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, first_name, last_name, phone, role, association_name, siret)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'first_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', ''),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    coalesce(new.raw_user_meta_data->>'role', 'benevole'),
    coalesce(new.raw_user_meta_data->>'association_name', ''),
    coalesce(new.raw_user_meta_data->>'siret', '')
  );
  return new;
end;
$$ language plpgsql security definer;
