-- Inscription : périmètre « international » + métadonnées BAN.
-- Exécuter dans le SQL Editor Supabase (une seule fois, idempotent sur les colonnes).
--
-- En cas d’erreur « database error saving new user », cause fréquente : fonction sans
-- SET search_path = public, ou colonnes address_scope / *_country absentes.

alter table public.profiles
  add column if not exists address_scope text not null default 'france';

alter table public.profiles
  add column if not exists user_country text not null default 'France';

alter table public.profiles
  add column if not exists association_country text not null default 'France';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  scope_raw text;
  meta jsonb;
begin
  meta := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  scope_raw := coalesce(
    nullif(trim(meta->>'address_scope'), ''),
    nullif(trim(meta->>'addressScope'), '')
  );

  insert into public.profiles (
    id, email, first_name, last_name, phone, role,
    association_name, siret, association_address, association_postal_code, association_city,
    username, user_address, user_postal_code, user_city, gender,
    volunteer_public_name_mode,
    address_scope, user_country, association_country
  )
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(meta->>'first_name', ''),
    coalesce(meta->>'last_name', ''),
    coalesce(meta->>'phone', ''),
    coalesce(meta->>'role', 'benevole'),
    coalesce(meta->>'association_name', ''),
    coalesce(meta->>'siret', ''),
    coalesce(meta->>'association_address', ''),
    coalesce(meta->>'association_postal_code', ''),
    coalesce(meta->>'association_city', ''),
    regexp_replace(
      trim(coalesce(meta->>'username', '')),
      '[[:space:]]+',
      '_',
      'g'
    ),
    coalesce(meta->>'user_address', ''),
    coalesce(meta->>'user_postal_code', ''),
    coalesce(meta->>'user_city', ''),
    case
      when coalesce(meta->>'gender', '') in ('homme', 'femme')
      then meta->>'gender'
      else 'homme'
    end,
    case coalesce(meta->>'volunteer_public_name_mode', '')
      when 'real_name' then 'real_name'
      else 'username'
    end,
    case lower(coalesce(scope_raw, ''))
      when 'international' then 'international'
      else 'france'
    end,
    coalesce(nullif(trim(meta->>'user_country'), ''), 'France'),
    coalesce(nullif(trim(meta->>'association_country'), ''), 'France')
  );
  return new;
end;
$$;
