-- Statut : l’association a retiré l’annonce (toute la mission), distinct du retrait d’un bénévole seul.

do $$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_class t on c.conrelid = t.oid
    where t.relname = 'candidatures'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%status%'
  loop
    execute format('alter table public.candidatures drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.candidatures
  add constraint candidatures_status_check
  check (status in (
    'en_attente',
    'acceptee',
    'refusee',
    'retiree_par_association',
    'annonce_retiree_par_association'
  ));

-- Aligner les candidatures déjà acceptées si la mission était déjà en suppression logique.
update public.candidatures c
set status = 'annonce_retiree_par_association'
from public.missions m
where c.mission_id = m.id
  and m.deleted_at is not null
  and c.status = 'acceptee';

-- Messagerie : les bénévoles concernés par une annonce retirée gardent l’accès au fil.
drop policy if exists "messages_select" on public.messages;
drop policy if exists "messages_insert" on public.messages;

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
      or
      mission_id in (
        select mission_id from public.candidatures
        where volunteer_id = auth.uid()
          and status in ('acceptee', 'annonce_retiree_par_association')
      )
    )
  );

-- États lecture chat (lu par…)
drop policy if exists "mission_chat_read_state_select" on public.mission_chat_read_state;
drop policy if exists "mission_chat_read_state_insert" on public.mission_chat_read_state;
drop policy if exists "mission_chat_read_state_update" on public.mission_chat_read_state;

create policy "mission_chat_read_state_select"
  on public.mission_chat_read_state for select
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

create policy "mission_chat_read_state_insert"
  on public.mission_chat_read_state for insert
  to authenticated
  with check (
    user_id = auth.uid()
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

create policy "mission_chat_read_state_update"
  on public.mission_chat_read_state for update
  to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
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
