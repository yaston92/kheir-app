-- Adresse bénévole : rue, code postal et ville séparés
-- À exécuter dans le SQL Editor Supabase (projets déjà créés).

alter table public.profiles add column if not exists user_postal_code text not null default '';
alter table public.profiles add column if not exists user_city text not null default '';

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (
    id, email, first_name, last_name, phone, role,
    association_name, siret, association_address, association_postal_code, association_city,
    username, user_address, user_postal_code, user_city
  )
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'first_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', ''),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    coalesce(new.raw_user_meta_data->>'role', 'benevole'),
    coalesce(new.raw_user_meta_data->>'association_name', ''),
    coalesce(new.raw_user_meta_data->>'siret', ''),
    coalesce(new.raw_user_meta_data->>'association_address', ''),
    coalesce(new.raw_user_meta_data->>'association_postal_code', ''),
    coalesce(new.raw_user_meta_data->>'association_city', ''),
    lower(trim(coalesce(new.raw_user_meta_data->>'username', ''))),
    coalesce(new.raw_user_meta_data->>'user_address', ''),
    coalesce(new.raw_user_meta_data->>'user_postal_code', ''),
    coalesce(new.raw_user_meta_data->>'user_city', '')
  );
  return new;
end;
$$ language plpgsql security definer;
