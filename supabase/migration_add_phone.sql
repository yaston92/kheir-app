-- Migration : ajouter le téléphone aux profils et candidatures
-- Exécuter dans l'éditeur SQL de Supabase si les tables existent déjà.

-- 1. Ajouter la colonne phone à la table profiles
alter table public.profiles
  add column if not exists phone text not null default '';

-- 2. Mettre à jour le trigger handle_new_user pour inclure le téléphone
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, first_name, last_name, phone, role, association_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'first_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', ''),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    coalesce(new.raw_user_meta_data->>'role', 'benevole'),
    coalesce(new.raw_user_meta_data->>'association_name', '')
  );
  return new;
end;
$$ language plpgsql security definer;

-- 3. Ajouter la colonne volunteer_phone à la table candidatures
alter table public.candidatures
  add column if not exists volunteer_phone text not null default '';
