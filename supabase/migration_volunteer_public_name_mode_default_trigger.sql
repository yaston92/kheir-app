-- Après migration_volunteer_public_name_mode.sql : défaut = pseudo + trigger inscription.

alter table public.profiles
  alter column volunteer_public_name_mode set default 'username';

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (
    id, email, first_name, last_name, phone, role,
    association_name, siret, association_address, association_postal_code, association_city,
    username, user_address, user_postal_code, user_city, gender,
    volunteer_public_name_mode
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
    regexp_replace(
      trim(coalesce(new.raw_user_meta_data->>'username', '')),
      '\s+',
      '_',
      'g'
    ),
    coalesce(new.raw_user_meta_data->>'user_address', ''),
    coalesce(new.raw_user_meta_data->>'user_postal_code', ''),
    coalesce(new.raw_user_meta_data->>'user_city', ''),
    case
      when coalesce(new.raw_user_meta_data->>'gender', '') in ('homme', 'femme')
      then new.raw_user_meta_data->>'gender'
      else 'homme'
    end,
    case coalesce(new.raw_user_meta_data->>'volunteer_public_name_mode', '')
      when 'real_name' then 'real_name'
      else 'username'
    end
  );
  return new;
end;
$$ language plpgsql security definer;
