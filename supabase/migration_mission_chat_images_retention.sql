-- Images dans la messagerie mission + rétention (purge 30 jours après fin de journée mission,
-- avertissement J+27 équivalent : 3 jours avant la purge prévue).
--
-- Après application :
-- 1) Créer le bucket Storage « mission-chat » dans le dashboard si l’INSERT échoue, puis
--    le marquer privé et reprendre les policies ci-dessous si besoin.
-- 2) Planifier l’appel périodique (recommandé : quotidien) :
--      select public.run_mission_chat_retention_jobs();
--    Ex. extension pg_cron (si disponible sur ton projet) :
--      select cron.schedule(
--        'mission-chat-retention',
--        '0 4 * * *',
--        $$select public.run_mission_chat_retention_jobs();$$
--      );
-- 3) Optionnel : appeler run_mission_chat_retention_jobs depuis l’app (RPC) à l’ouverture
--    de la messagerie pour les environnements sans cron.

-- ─── messages : image + messages système ─────────────────────────────────
alter table public.messages
  add column if not exists image_storage_path text,
  add column if not exists is_system boolean not null default false;

alter table public.messages drop constraint if exists messages_content_or_image_check;
alter table public.messages add constraint messages_content_or_image_check
  check (
    coalesce(trim(content), '') <> ''
    or image_storage_path is not null
  );

comment on column public.messages.image_storage_path is
  'Chemin dans le bucket Storage mission-chat (ex. missionId/userId/fichier.jpg)';
comment on column public.messages.is_system is
  'Message automatique (rétention, annonce retirée, etc.) — n’ouvre pas la prolongation association';

-- ─── missions : échéance de purge + envoi de l’avertissement ──────────────
alter table public.missions
  add column if not exists chat_purge_at timestamptz,
  add column if not exists chat_retention_warning_sent_at timestamptz;

comment on column public.missions.chat_purge_at is
  'Suppression des messages de la mission après cette date (prolongeable par l’asso).';
comment on column public.missions.chat_retention_warning_sent_at is
  'Quand l’avertissement « suppression dans 3 jours » a été posté (une fois par période).';

-- Fin de journée calendaire (UTC) pour iso_date « YYYY-MM-DD », même logique simple que l’app.
create or replace function public.mission_calendar_day_end_utc(p_iso text)
returns timestamptz
language sql
immutable
as $$
  select ((p_iso::date + interval '1 day')::timestamp without time zone
    - interval '1 microsecond') at time zone 'UTC';
$$;

create or replace function public.mission_chat_deadline_from_iso(p_iso text)
returns timestamptz
language sql
immutable
as $$
  select public.mission_calendar_day_end_utc(p_iso) + interval '30 days';
$$;

-- Recalcule la date de purge quand la mission est créée ou que iso_date change
create or replace function public.missions_before_touch_chat_retention()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.chat_purge_at := public.mission_chat_deadline_from_iso(new.iso_date);
    new.chat_retention_warning_sent_at := null;
  elsif tg_op = 'UPDATE' and new.iso_date is distinct from old.iso_date then
    new.chat_purge_at := public.mission_chat_deadline_from_iso(new.iso_date);
    new.chat_retention_warning_sent_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists missions_chat_retention_bi on public.missions;
create trigger missions_chat_retention_bi
  before insert or update of iso_date on public.missions
  for each row
  execute function public.missions_before_touch_chat_retention();

-- Init des missions existantes
update public.missions
set
  chat_purge_at = public.mission_chat_deadline_from_iso(iso_date),
  chat_retention_warning_sent_at = null
where chat_purge_at is null;

-- ─── Blocage d’envoi après échéance (avant purge explicite, purge met chat_purge_at à null)
create or replace function public.messages_before_insert_chat_retention()
returns trigger
language plpgsql
as $$
declare
  p_at timestamptz;
begin
  select m.chat_purge_at into p_at
  from public.missions m
  where m.id = new.mission_id;

  if p_at is not null and p_at <= now() then
    raise exception 'Cette conversation est close à l''archivage ; envoi impossible.';
  end if;

  return new;
end;
$$;

drop trigger if exists messages_chat_retention_bi on public.messages;
create trigger messages_chat_retention_bi
  before insert on public.messages
  for each row
  execute function public.messages_before_insert_chat_retention();

-- Après envoi : init rétention si purge annulée + prolongation si l’asso écrit après l’avertissement
create or replace function public.messages_after_insert_chat_retention()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  mid uuid := new.mission_id;
  assoc uuid;
  iso text;
  p_at timestamptz;
  w_at timestamptz;
begin
  if new.is_system then
    return new;
  end if;

  select association_id, iso_date, chat_purge_at, chat_retention_warning_sent_at
  into assoc, iso, p_at, w_at
  from public.missions
  where id = mid;

  if not found then
    return new;
  end if;

  if p_at is null then
    update public.missions
    set chat_purge_at = greatest(
      public.mission_chat_deadline_from_iso(iso),
      now() + interval '30 days'
    )
    where id = mid;
    select chat_purge_at, chat_retention_warning_sent_at
      into p_at, w_at from public.missions where id = mid;
  end if;

  if new.sender_id = assoc
     and w_at is not null
     and p_at is not null
     and now() < p_at
  then
    update public.missions
    set
      chat_purge_at = p_at + interval '30 days',
      chat_retention_warning_sent_at = null
    where id = mid;
  end if;

  return new;
end;
$$;

drop trigger if exists messages_chat_retention_ai on public.messages;
create trigger messages_chat_retention_ai
  after insert on public.messages
  for each row
  execute function public.messages_after_insert_chat_retention();

-- ─── Lecture messagerie : inclure annonce retirée (aligné app) ───────────
-- Reprise des politiques existantes pour garder annonce_retiree_par_association
drop policy if exists "messages_select" on public.messages;
drop policy if exists "messages_insert" on public.messages;

create policy "messages_select"
  on public.messages for select
  to authenticated
  using (
    mission_id in (
      select id from public.missions where association_id = auth.uid()
    )
    or mission_id in (
      select mission_id from public.candidatures
      where volunteer_id = auth.uid()
        and status in ('acceptee', 'annonce_retiree_par_association')
    )
  );

create policy "messages_insert"
  on public.messages for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and (
      mission_id in (
        select id from public.missions where association_id = auth.uid()
      )
      or mission_id in (
        select mission_id from public.candidatures
        where volunteer_id = auth.uid()
          and status in ('acceptee', 'annonce_retiree_par_association')
      )
    )
  );

-- Job : avertissement puis purge
create or replace function public.run_mission_chat_retention_jobs()
returns void
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  m record;
  warn_body text :=
    'Suppression dans 3 jours. Un message de l''association repousse la date.';
  assoc_name text;
begin
  -- Avertissement 3 jours avant la purge
  for m in
    select mi.id as mission_id,
      mi.association_id,
      mi.title,
      mi.chat_purge_at
    from public.missions mi
    where mi.chat_purge_at is not null
      and mi.chat_purge_at > now()
      and mi.chat_retention_warning_sent_at is null
      and mi.chat_purge_at - interval '3 days' <= now()
      and exists (select 1 from public.messages x where x.mission_id = mi.id)
  loop
    select coalesce(
      nullif(trim(p.association_name), ''),
      trim(p.first_name || ' ' || p.last_name)
    ) into assoc_name
    from public.profiles p
    where p.id = m.association_id;

    if assoc_name is null or assoc_name = '' then
      assoc_name := 'Association';
    end if;

    insert into public.messages (
      mission_id,
      sender_id,
      sender_name,
      content,
      is_system
    )
    values (
      m.mission_id,
      m.association_id,
      assoc_name,
      warn_body,
      true
    );

    update public.missions
    set chat_retention_warning_sent_at = now()
    where id = m.mission_id;
  end loop;

  -- Purge
  for m in
    select id as mission_id
    from public.missions
    where chat_purge_at is not null
      and chat_purge_at <= now()
  loop
    delete from storage.objects
    where bucket_id = 'mission-chat'
      and split_part(name, '/', 1) = m.mission_id::text;

    delete from public.messages
    where mission_id = m.mission_id;

    delete from public.mission_chat_read_state
    where mission_id = m.mission_id;

    update public.missions
    set
      chat_purge_at = null,
      chat_retention_warning_sent_at = null
    where id = m.mission_id;
  end loop;
end;
$$;

revoke all on function public.run_mission_chat_retention_jobs() from public;
grant execute on function public.run_mission_chat_retention_jobs() to authenticated;
grant execute on function public.run_mission_chat_retention_jobs() to service_role;

-- ─── Bucket Storage ─────────────────────────────────────────────────────
insert into storage.buckets (id, name, public)
values ('mission-chat', 'mission-chat', false)
on conflict (id) do nothing;

drop policy if exists "mission_chat_storage_select" on storage.objects;
drop policy if exists "mission_chat_storage_insert" on storage.objects;
drop policy if exists "mission_chat_storage_delete" on storage.objects;
drop policy if exists "mission_chat_storage_update" on storage.objects;

create policy "mission_chat_storage_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'mission-chat'
    and split_part(name, '/', 1) in (
      select id::text from public.missions where association_id = auth.uid()
      union
      select mission_id::text from public.candidatures
      where volunteer_id = auth.uid()
        and status in ('acceptee', 'annonce_retiree_par_association')
    )
  );

create policy "mission_chat_storage_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'mission-chat'
    and split_part(name, '/', 1) in (
      select id::text from public.missions where association_id = auth.uid()
      union
      select mission_id::text from public.candidatures
      where volunteer_id = auth.uid()
        and status in ('acceptee', 'annonce_retiree_par_association')
    )
    and split_part(name, '/', 2) = auth.uid()::text
  );

create policy "mission_chat_storage_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'mission-chat'
    and split_part(name, '/', 2) = auth.uid()::text
  );

create policy "mission_chat_storage_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'mission-chat'
    and split_part(name, '/', 2) = auth.uid()::text
  );
