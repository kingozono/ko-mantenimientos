-- Permisos de ejecución: lo que usa la app lo puede ejecutar `authenticated`,
-- incluidas las funciones auxiliares que llaman las operaciones; `anon`, nada.
begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

select is(
  (select count(*)::int
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'fn\_%'
     and not has_function_privilege('authenticated', p.oid, 'execute')),
  0, '1. authenticated puede ejecutar todas las funciones fn_ de public (incluidas las auxiliares)');

select is(
  (select count(*)::int
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'fn\_%'
     and has_function_privilege('anon', p.oid, 'execute')),
  0, '2. anon no puede ejecutar ninguna función fn_ de public');

select * from finish();
rollback;
