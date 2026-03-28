-- Supprime les candidatures toujours « en attente » lorsque la fin de la mission
-- (Europe/Paris) est dépassée.
-- Si end_time ≤ start_time le jour iso_date, la fin est le lendemain (créneau après minuit),
-- comme en application (missionEndTimestampMs).
--
-- Optionnel (pg_cron) :
--   select cron.schedule(
--     'purge_pending_candidatures_after_mission_end',
--     '15 * * * *',
--     $$ select public.delete_candidatures_pending_after_mission_end(); $$
--   );

create or replace function public.delete_candidatures_pending_after_mission_end()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  delete from public.candidatures c
  where c.id in (
    select c2.id
    from public.candidatures c2
    inner join public.missions m on m.id = c2.mission_id
    where c2.status = 'en_attente'
      and m.iso_date is not null
      and trim(m.iso_date) <> ''
      and m.end_time is not null
      and trim(m.end_time) <> ''
      and left(trim(m.iso_date), 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and split_part(trim(m.end_time::text), '.', 1)
        ~ '^[0-9]{1,2}:[0-9]{2}(:[0-9]{2})?$'
      and (
        case
          when m.start_time is null
            or trim(m.start_time) = ''
            or split_part(trim(m.start_time::text), '.', 1)
              !~ '^[0-9]{1,2}:[0-9]{2}(:[0-9]{2})?$'
          then (
            (left(trim(m.iso_date), 10)::date
              + split_part(trim(m.end_time::text), '.', 1)::time)
            at time zone 'Europe/Paris'
          ) < now()
          when (
            (left(trim(m.iso_date), 10)::date
              + split_part(trim(m.end_time::text), '.', 1)::time)
            <= (
              left(trim(m.iso_date), 10)::date
              + split_part(trim(m.start_time::text), '.', 1)::time
            )
          )
          then (
            ((left(trim(m.iso_date), 10)::date + 1)
              + split_part(trim(m.end_time::text), '.', 1)::time)
            at time zone 'Europe/Paris'
          ) < now()
          else (
            (left(trim(m.iso_date), 10)::date
              + split_part(trim(m.end_time::text), '.', 1)::time)
            at time zone 'Europe/Paris'
          ) < now()
        end
      )
  );

  get diagnostics n = row_count;
  return coalesce(n, 0);
end;
$$;

comment on function public.delete_candidatures_pending_after_mission_end() is
  'Supprime les candidatures en_attente dont la fin de mission (Paris) est passée. '
  'Fin = iso_date + end_time, ou lendemain si end ≤ start sur le jour iso.';

revoke all on function public.delete_candidatures_pending_after_mission_end() from public;
grant execute on function public.delete_candidatures_pending_after_mission_end() to authenticated;
grant execute on function public.delete_candidatures_pending_after_mission_end() to service_role;

select public.delete_candidatures_pending_after_mission_end();
