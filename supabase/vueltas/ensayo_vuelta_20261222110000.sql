-- Ensayo MANUAL de la vuelta atrás de la 20261222110000 (plan multicentro, fase 1) con coberturas hechas por las funciones.
-- No lo ejecuta la CI. Solo en una base local desechable con la 110000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261222110000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1011');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e1011', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n::text, 'Estación ficticia ' || n from public.clientes, generate_series(70, 72) n where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-70-01', id, 12 from public.centros where numero = '70';
create function pg_temp.c(n text) returns bigint language sql as $$ select id from public.centros where numero = n $$;
-- Operaciones reales: dos altas y una baja.
select public.fn_plan_centro_anadir('00000000-0000-0000-0000-0000000e1021', '9001-70-01', pg_temp.c('71'), null, '00000000-0000-0000-0000-0000000e1011', 'OFICINA');
select public.fn_plan_centro_anadir('00000000-0000-0000-0000-0000000e1022', '9001-70-01', pg_temp.c('72'), 'Nota ficticia', '00000000-0000-0000-0000-0000000e1011', 'OFICINA');
select public.fn_plan_centro_quitar('00000000-0000-0000-0000-0000000e1023', '9001-70-01', pg_temp.c('71'), 'Motivo ficticio', '00000000-0000-0000-0000-0000000e1011', 'OFICINA');

-- 1. Con una cobertura vigente (la 72), la vuelta rehúsa. Las líneas ERROR que imprime psql en este paso son las esperadas.
savepoint antes;
\set ON_ERROR_STOP 0
\i supabase/vueltas/vuelta_20261222110000_plan_centros.sql
\set ON_ERROR_STOP 1
rollback to savepoint antes;
do $$ begin
  if to_regclass('public.plan_centros') is null then raise exception 'ENSAYO FALLA: la vuelta no rehusó con una cobertura vigente'; end if;
  raise notice 'ENSAYO OK (1/2): con una cobertura vigente la vuelta rehúsa';
end $$;

-- 2. Se quita la última y la vuelta pasa; los eventos siguen.
select public.fn_plan_centro_quitar('00000000-0000-0000-0000-0000000e1024', '9001-70-01', pg_temp.c('72'), 'Motivo ficticio', '00000000-0000-0000-0000-0000000e1011', 'OFICINA');
\i supabase/vueltas/vuelta_20261222110000_plan_centros.sql
do $$ begin
  if to_regclass('public.plan_centros') is not null or to_regclass('public.v_plan_centros') is not null
     or exists (select 1 from pg_proc where proname in ('fn_plan_centro_anadir', 'fn_plan_centro_quitar', 'fn_plan_centros_coherente')) then
    raise exception 'ENSAYO FALLA: queda algo de la migración'; end if;
  if (select count(*) from public.eventos where tipo in ('plan_centro_anadir', 'plan_centro_quitar')) <> 4 then
    raise exception 'ENSAYO FALLA: se perdieron eventos'; end if;
  if (select centro_id from public.planes where id = '9001-70-01') <> (select id from public.centros where numero = '70') then
    raise exception 'ENSAYO FALLA: la vuelta tocó el plan'; end if;
  raise notice 'ENSAYO OK (2/2): tras la vuelta no queda nada de la migración, los 4 eventos siguen y el plan no cambia';
end $$;
rollback;
