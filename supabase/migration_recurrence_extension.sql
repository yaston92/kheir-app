-- Demande de prolongement de série (création différée des 12 occurrences suivantes)

create table if not exists public.recurrence_extension (
  recurrence_group_id uuid primary key,
  association_id uuid not null references public.profiles(id) on delete cascade,
  pending_extension_requested_at timestamptz,
  updated_at timestamptz default now()
);

create index if not exists recurrence_extension_assoc_idx
  on public.recurrence_extension (association_id);

alter table public.recurrence_extension enable row level security;

drop policy if exists "recurrence_extension_select" on public.recurrence_extension;
drop policy if exists "recurrence_extension_insert" on public.recurrence_extension;
drop policy if exists "recurrence_extension_update" on public.recurrence_extension;
drop policy if exists "recurrence_extension_delete" on public.recurrence_extension;

create policy "recurrence_extension_select"
  on public.recurrence_extension for select
  to authenticated
  using (association_id = auth.uid());

create policy "recurrence_extension_insert"
  on public.recurrence_extension for insert
  to authenticated
  with check (association_id = auth.uid());

create policy "recurrence_extension_update"
  on public.recurrence_extension for update
  to authenticated
  using (association_id = auth.uid())
  with check (association_id = auth.uid());

create policy "recurrence_extension_delete"
  on public.recurrence_extension for delete
  to authenticated
  using (association_id = auth.uid());
