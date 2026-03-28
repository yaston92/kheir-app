-- ═══════════════════════════════════════════════════════════════════════════
-- KHEIR — Schéma de base de données Supabase
-- ═══════════════════════════════════════════════════════════════════════════
-- Exécute ce fichier dans l'éditeur SQL de Supabase :
--   https://supabase.com/dashboard → ton projet → SQL Editor → New Query
--
-- IMPORTANT : avant d'exécuter ce script, va dans :
--   Authentication → Settings → Email Auth
--   et DÉSACTIVE "Confirm email" pour simplifier le développement.
-- ═══════════════════════════════════════════════════════════════════════════


-- ─── 1. TABLE PROFILES ─────────────────────────────────────────────────────
-- Liée automatiquement à auth.users via un trigger (voir plus bas)
create table public.profiles (
  id uuid references auth.users on delete cascade primary key,
  email text not null default '',
  first_name text not null default '',
  last_name text not null default '',
  phone text not null default '',
  role text not null default 'benevole' check (role in ('benevole', 'association')),
  association_name text not null default '',
  siret text not null default '',
  association_address text not null default '',
  association_postal_code text not null default '',
  association_city text not null default '',
  username text not null default '',
  user_address text not null default '',
  user_postal_code text not null default '',
  user_city text not null default '',
  gender text not null default 'homme' check (gender in ('homme', 'femme')),
  volunteer_public_name_mode text not null default 'username'
    check (volunteer_public_name_mode in ('real_name', 'username')),
  address_scope text not null default 'france'
    check (address_scope in ('france', 'international')),
  user_country text not null default 'France',
  association_country text not null default 'France',
  created_at timestamptz default now()
);

create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username))
  where length(trim(username)) > 0;

-- Vérification disponibilité du pseudo (inscription + édition profil)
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

alter table public.profiles enable row level security;

create policy "profiles_select"
  on public.profiles for select
  to authenticated
  using (true);

create policy "profiles_update"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id);


-- ─── 2. CRÉATION AUTOMATIQUE DU PROFIL À L'INSCRIPTION ─────────────────────
-- Ce trigger crée une entrée dans profiles dès qu'un utilisateur s'inscrit.
-- Les métadonnées (first_name, last_name, role, association_name) sont
-- passées via l'option `data` de supabase.auth.signUp().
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

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ─── 3. TABLE MISSIONS ─────────────────────────────────────────────────────
create table public.missions (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  description text not null default '',
  city text not null,
  postal_code text not null default '',
  address text not null default '',
  country text not null default 'France',
  date text not null,
  iso_date text not null,
  day text not null,
  start_time text not null,
  end_time text not null,
  moment text not null check (moment in ('matin', 'apres-midi', 'soir')),
  distance int not null default 0,
  association_id uuid references public.profiles(id) on delete set null,
  association_name text not null,
  volunteers_needed int not null default 1,
  volunteer_gender text not null default 'mixte'
    check (volunteer_gender in ('mixte', 'hommes', 'femmes')),
  created_at timestamptz default now()
);

alter table public.missions enable row level security;

create policy "missions_select"
  on public.missions for select
  to authenticated
  using (true);

create policy "missions_insert"
  on public.missions for insert
  to authenticated
  with check (auth.uid() = association_id);

create policy "missions_update"
  on public.missions for update
  to authenticated
  using (auth.uid() = association_id)
  with check (auth.uid() = association_id);


-- ─── 4. TABLE CANDIDATURES ─────────────────────────────────────────────────
create table public.candidatures (
  id uuid default gen_random_uuid() primary key,
  mission_id uuid references public.missions(id) on delete cascade not null,
  volunteer_id uuid references public.profiles(id) on delete cascade,
  volunteer_name text not null,
  volunteer_phone text not null default '',
  status text not null default 'en_attente'
    check (status in ('en_attente', 'acceptee', 'refusee', 'retiree_par_association')),
  volunteer_message text not null default '',
  created_at timestamptz default now(),
  status_changed_at timestamptz not null default now(),
  unique(mission_id, volunteer_id)
);

alter table public.candidatures enable row level security;

create policy "candidatures_select"
  on public.candidatures for select
  to authenticated
  using (true);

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

create policy "candidatures_update"
  on public.candidatures for update
  to authenticated
  using (
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
  );

-- Le bénévole peut annuler sa propre candidature,
-- l'association peut retirer un bénévole de sa mission
create policy "candidatures_delete"
  on public.candidatures for delete
  to authenticated
  using (
    auth.uid() = volunteer_id
    or
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
  );


-- ─── 5. MISSIONS DE DÉMONSTRATION ──────────────────────────────────────────
-- Ces missions n'ont pas d'association_id (elles ne sont liées à aucun compte).
-- Elles sont visibles par tous et permettent de tester l'application.
insert into public.missions
  (title, description, city, postal_code, address, date, iso_date, day, start_time, end_time, moment, distance, association_name, volunteers_needed)
values
  ('Distribution alimentaire',
   'Aide à la distribution de colis alimentaires pour les familles dans le besoin.',
   'Paris', '75010', '12 rue de la Grange aux Belles', '24 mars 2026', '2026-03-24', 'Mardi', '14:00', '18:00', 'apres-midi', 5,
   'Association Espoir', 5),

  ('Collecte de vêtements',
   'Participation à une collecte, tri et rangement de vêtements.',
   'Lyon', '69003', '8 place Guichard', '26 mars 2026', '2026-03-26', 'Jeudi', '09:00', '12:00', 'matin', 12,
   'Main Tendue', 8),

  ('Aide aux devoirs',
   'Accompagnement scolaire d''enfants après l''école.',
   'Marseille', '13001', '3 cours Julien', '29 mars 2026', '2026-03-29', 'Dimanche', '18:00', '20:00', 'soir', 8,
   'Jeunesse Solidaire', 3),

  ('Préparation de repas',
   'Préparer des repas destinés à des personnes en difficulté.',
   'Paris', '75020', '45 rue de Belleville', '30 mars 2026', '2026-03-30', 'Lundi', '09:30', '12:30', 'matin', 3,
   'Solidarité Partage', 4),

  ('Accueil lors d''un événement',
   'Accueil et orientation du public lors d''un événement associatif.',
   'Paris', '75011', '1 boulevard Richard-Lenoir', '2 avril 2026', '2026-04-02', 'Jeudi', '19:00', '22:00', 'soir', 18,
   'Kheir Actions', 10);


-- ─── 6. TABLE MESSAGES (messagerie par mission) ─────────────────────────────
create table public.messages (
  id uuid default gen_random_uuid() primary key,
  mission_id uuid references public.missions(id) on delete cascade not null,
  sender_id uuid references public.profiles(id) on delete cascade not null,
  sender_name text not null,
  content text not null,
  created_at timestamptz default now()
);

alter table public.messages enable row level security;

-- Lecture : association propriétaire OU bénévole accepté
create policy "messages_select"
  on public.messages for select
  to authenticated
  using (
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
    or
    mission_id in (
      select mission_id from public.candidatures
      where volunteer_id = auth.uid() and status = 'acceptee'
    )
  );

-- Écriture : même condition + sender_id = utilisateur connecté
create policy "messages_insert"
  on public.messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and (
      mission_id in (
        select id from public.missions where association_id = auth.uid()
      )
      or
      mission_id in (
        select mission_id from public.candidatures
        where volunteer_id = auth.uid() and status = 'acceptee'
      )
    )
  );

-- Activer Realtime sur la table messages
alter publication supabase_realtime add table public.messages;
