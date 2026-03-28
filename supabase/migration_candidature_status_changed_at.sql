-- Horodatage du dernier changement de statut (refus, retrait par l’asso, etc.)
-- pour masquer côté bénévole les entrées « refusées / retirées » 48h après l’événement.

alter table public.candidatures
  add column if not exists status_changed_at timestamptz;

update public.candidatures
set status_changed_at = created_at
where status_changed_at is null;

alter table public.candidatures
  alter column status_changed_at set default now();

alter table public.candidatures
  alter column status_changed_at set not null;

create or replace function public.candidatures_set_status_changed_at()
returns trigger
language plpgsql
as $fn$
begin
  if tg_op = 'INSERT' then
    if new.status_changed_at is null then
      new.status_changed_at := now();
    end if;
    return new;
  end if;
  if old.status is distinct from new.status then
    new.status_changed_at := now();
  end if;
  return new;
end;
$fn$;

drop trigger if exists candidatures_status_changed_at on public.candidatures;
create trigger candidatures_status_changed_at
  before insert or update on public.candidatures
  for each row
  execute function public.candidatures_set_status_changed_at();

comment on column public.candidatures.status_changed_at is
  'Dernier changement de statut (UTC). Liste bénévole refus/retraits : fenêtre 48h.';
