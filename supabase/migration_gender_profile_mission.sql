-- Genre du compte (inscription) + cible bénévoles sur les missions

alter table public.profiles
  add column if not exists gender text not null default 'homme'
  check (gender in ('homme', 'femme'));

alter table public.missions
  add column if not exists volunteer_gender text not null default 'mixte'
  check (volunteer_gender in ('mixte', 'hommes', 'femmes'));

-- Trigger : inclure gender depuis les métadonnées d'inscription
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (
    id, email, first_name, last_name, phone, role,
    association_name, siret, association_address, association_postal_code, association_city,
    username, user_address, user_postal_code, user_city, gender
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
    coalesce(new.raw_user_meta_data->>'user_city', ''),
    case
      when coalesce(new.raw_user_meta_data->>'gender', '') in ('homme', 'femme')
      then new.raw_user_meta_data->>'gender'
      else 'homme'
    end
  );
  return new;
end;
$$ language plpgsql security definer;
