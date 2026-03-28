-- Message d’avertissement J-3 : version courte (remplace la fonction si déjà déployée).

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
