-- Migration : inscription de participants par l'association
-- Exécuter dans l'éditeur SQL de Supabase.

-- 1. Ajouter la colonne email à la table profiles
alter table public.profiles
  add column if not exists email text not null default '';

-- 2. Remplir les emails depuis auth.users pour les profils existants
update public.profiles
set email = u.email
from auth.users u
where public.profiles.id = u.id
  and public.profiles.email = '';

-- 3. Mettre à jour le trigger pour stocker l'email
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email, first_name, last_name, phone, role, association_name, siret)
  values (
    new.id,
    coalesce(new.email, ''),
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

-- 4. Rendre volunteer_id nullable dans candidatures
alter table public.candidatures
  alter column volunteer_id drop not null;

-- 5. Mettre à jour la policy d'insertion des candidatures
drop policy if exists "candidatures_insert" on public.candidatures;

create policy "candidatures_insert"
  on public.candidatures for insert
  to authenticated
  with check (
    auth.uid() = volunteer_id
    or
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
  );
