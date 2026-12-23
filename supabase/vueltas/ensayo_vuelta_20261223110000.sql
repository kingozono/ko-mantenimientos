-- Ensayo MANUAL de la vuelta atrás de la 20261223110000 (v_pedidos_afectados con los avisos de #585 y #604 a la vez).
-- No lo ejecuta la CI. Solo en una base local desechable con TODAS las migraciones hasta la 20261223110000 aplicadas, en
-- cualquiera de los dos órdenes (base nueva, o producción: las de #585 después de la de #604):
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261223110000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK. Solo datos ficticios (cliente 9001).
-- Las huellas son md5(pg_get_viewdef(…)): la de main (#604) se midió en una base con solo las migraciones de main.
begin;
\set vuelta585 `grep -v -x -e 'begin;' -e 'commit;' supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql`
create function pg_temp.vista() returns text language sql as $$ select pg_get_viewdef('public.v_pedidos_afectados'::regclass) $$;
create function pg_temp.lleva() returns text language sql as
  $$ select concat_ws(',', case when pg_temp.vista() like '%TRASLADO DE EQUIPOS%' then 'traslado' end,
                           case when pg_temp.vista() like '%BAJA SIN REPARAR%' then 'baja' end,
                           case when pg_temp.vista() like '%trabajo_anular%' then 'quien' end) $$;
create function pg_temp.permisos() returns boolean language sql as
  $$ select 'security_invoker=true' = any (reloptions) and has_table_privilege('authenticated', oid, 'select') and not has_table_privilege('anon', oid, 'select')
     from pg_class where oid = 'public.v_pedidos_afectados'::regclass $$;
create temp table u as select md5(pg_temp.vista()) as unida;

-- 0. De partida, la unión.
do $$ begin assert pg_temp.lleva() = 'traslado,baja,quien', 'de partida: ' || pg_temp.lleva(); assert pg_temp.permisos(), 'permisos de partida'; end $$;

-- 1. Solo la unión: queda la de #585 (la de producción justo antes). Reaplicar la recupera, y repetirla no cambia nada.
\i supabase/vueltas/vuelta_20261223110000_pedidos_afectados_union.sql
do $$ begin assert pg_temp.lleva() = 'traslado,baja', 'vuelta de la unión: ' || pg_temp.lleva(); assert pg_temp.permisos(), 'permisos tras la vuelta'; end $$;
\i supabase/migrations/20261223110000_pedidos_afectados_union.sql
\i supabase/migrations/20261223110000_pedidos_afectados_union.sql
do $$ begin assert md5(pg_temp.vista()) = (select unida from u), 'reaplicar la unión'; end $$;

-- 2. La tanda entera, en orden inverso: unión, 20261222020000 y 20261222010000. Queda EXACTAMENTE la vista de main (#604).
savepoint tanda;
\i supabase/vueltas/vuelta_20261223110000_pedidos_afectados_union.sql
\i supabase/vueltas/vuelta_20261222020000_recepcion_directa.sql
:vuelta585
do $$ begin
  assert md5(pg_temp.vista()) = '4f7ddb52010441cb46ccfcb3ecce6060', 'deshacer la tanda debe dejar la vista de main: ' || pg_temp.lleva();
  assert pg_temp.permisos(), 'permisos tras deshacer la tanda';
  assert to_regprocedure('public.fn_trabajo_anular(uuid, bigint, text, uuid, text)') is not null, 'fn_trabajo_anular sigue';
end $$;
-- …y volver a aplicar las tres recupera la unión.
\i supabase/migrations/20261222010000_custodia_traslado.sql
\i supabase/migrations/20261222020000_recepcion_directa.sql
\i supabase/migrations/20261223110000_pedidos_afectados_union.sql
do $$ begin assert md5(pg_temp.vista()) = (select unida from u), 'reaplicar la tanda'; end $$;
rollback to savepoint tanda;

-- 3. Deshacer solo #604: su vuelta deja la vista de 20261202140000, SIN los avisos de #585; reaplicar la unión los devuelve
--    aunque fn_trabajo_anular ya no exista.
\i supabase/vueltas/vuelta_20261223090000_trabajo_anular.sql
do $$ begin assert pg_temp.lleva() = '', 'vuelta de #604: ' || pg_temp.lleva(); end $$;
\i supabase/migrations/20261223110000_pedidos_afectados_union.sql
do $$ begin
  assert to_regprocedure('public.fn_trabajo_anular(uuid, bigint, text, uuid, text)') is null, 'fn_trabajo_anular quitada';
  assert md5(pg_temp.vista()) = (select unida from u), 'la unión tras deshacer #604';
end $$;
select 'ENSAYO OK' as resultado;
rollback;
