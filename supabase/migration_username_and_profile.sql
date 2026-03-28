-- Migration : username unique + RPC de disponibilité (bases déjà créées sans ces éléments)
-- À exécuter dans le SQL Editor Supabase.

-- Colonnes profil (si absentes)
alter table public.profiles add column if not exists username text not null default '';
alter table public.profiles add column if not exists user_address text not null default '';
alter table public.profiles add column if not exists user_postal_code text not null default '';
alter table public.profiles add column if not exists user_city text not null default '';

-- Index d'unicité (pseudo non vide, insensible à la casse)
create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username))
  where length(trim(username)) > 0;

-- Trigger inscription : métadonnées profil (username, adresse bénévole, etc.)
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

-- Vérification avant inscription / changement de pseudo (anon + authentifié)
create or replace function public.is_username_available(
  p_username text,
  p_exclude_user_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized text;
  cnt int;
begin
  normalized := lower(trim(coalesce(p_username, '')));
  if length(normalized) = 0 then
    return false;
  end if;
  select count(*)::int into cnt
  from public.profiles
  where lower(trim(username)) = normalized
    and (p_exclude_user_id is null or id <> p_exclude_user_id);
  return cnt = 0;
end;
$$;

grant execute on function public.is_username_available(text, uuid) to anon;
grant execute on function public.is_username_available(text, uuid) to authenticated;
