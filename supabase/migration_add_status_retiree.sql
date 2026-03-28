-- Statut : retiré par l'association (sans supprimer la ligne)
-- Exécuter dans l'éditeur SQL de Supabase.

-- Supprime la contrainte CHECK sur status (nom automatique variable selon PG)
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
    'retiree_par_association'
  ));
