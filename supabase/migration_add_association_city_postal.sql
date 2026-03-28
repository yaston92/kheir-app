-- Ville + code postal du siège association (profil)
-- Exécuter dans l'éditeur SQL de Supabase.

alter table public.profiles
  add column if not exists association_postal_code text not null default '';

alter table public.profiles
  add column if not exists association_city text not null default '';

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email, first_name, last_name, phone, role, association_name, siret, association_address, association_postal_code, association_city)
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
    coalesce(new.raw_user_meta_data->>'association_city', '')
  );
  return new;
end;
$$ language plpgsql security definer;
