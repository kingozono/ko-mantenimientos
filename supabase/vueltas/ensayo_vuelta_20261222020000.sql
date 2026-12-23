-- Ensayo MANUAL de la vuelta atrás de la 20261222020000 (recepción directa): aplicar → operar → revertir → operar →
-- reaplicar → operar → revertir. No lo ejecuta la CI. En una base local desechable con la 20261222010000 y la 20261222020000
-- aplicadas, desde la raíz del repositorio:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261222020000.sql
-- Todo en una transacción que termina en ROLLBACK. Solo datos ficticios (cliente 9001).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e9901');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e9901', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '96', 'Centro ficticio 96' from public.clientes where codigo_erp = '9001';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 96', 'ENS-96-' || n from public.centros c, generate_series(1, 3) n where c.numero = '96';
create temp table t (n text primary key, v bigint);
create function pg_temp.eq(n int) returns bigint language sql as $$ select id from public.equipos where numero_serie = 'ENS-96-' || n $$;
create function pg_temp.ce() returns bigint language sql as $$ select id from public.centros where numero = '96' $$;

-- 1. Operar.
insert into t select 'a', public.fn_recepcion_directa('00000000-0000-0000-0e96-000000000001', pg_temp.ce(), null, array[pg_temp.eq(1)], null,
  'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e9901');
-- 2. Revertir: lo recibido se queda.
\i supabase/vueltas/vuelta_20261222020000_recepcion_directa.sql
do $$ begin
  assert not exists (select 1 from pg_proc where proname = 'fn_recepcion_directa'), 'función fuera';
  assert (select situacion from public.trabajo_equipos where trabajo_id = (select v from t where n = 'a')) = 'EN_TALLER', 'recepción conservada';
  begin
    perform public.fn_movil_trabajo('recepcion_directa', '{}'::jsonb);
    raise exception 'la cola debía rechazarla';
  exception when others then
    assert sqlerrm = 'Operación del móvil desconocida: recepcion_directa', sqlerrm;
  end;
end $$;
-- 3. Operar sin ella (dos pasos, como antes).
insert into t select 'b', public.fn_trabajo_abrir('00000000-0000-0000-0e96-000000000002', null, 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq(2)],
  '00000000-0000-0000-0000-0000000e9901', 'OFICINA', pg_temp.ce());
select public.fn_trabajo_recibir('00000000-0000-0000-0e96-000000000003', (select id from public.trabajo_equipos where trabajo_id = (select v from t where n = 'b')),
  null, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e9901');
-- 4. Reaplicar y operar.
\i supabase/migrations/20261222020000_recepcion_directa.sql
insert into t select 'c', public.fn_recepcion_directa('00000000-0000-0000-0e96-000000000004', pg_temp.ce(), null, array[pg_temp.eq(3)], null,
  'MENSAJERIA_CLIENTE', null, '00000000-0000-0000-0000-0000000e9901');
do $$ begin
  assert (select situacion from public.trabajo_equipos where trabajo_id = (select v from t where n = 'c')) = 'EN_TALLER', 'tras reaplicar';
  assert public.fn_recepcion_directa('00000000-0000-0000-0e96-000000000001', pg_temp.ce(), null, array[pg_temp.eq(1)], null,
    'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-0000000e9901') = (select v from t where n = 'a'), 'reintento de antes de la vuelta';
end $$;
-- 5. Revertir otra vez.
\i supabase/vueltas/vuelta_20261222020000_recepcion_directa.sql
do $$ begin
  assert not exists (select 1 from pg_proc where proname = 'fn_recepcion_directa'), 'segunda vuelta';
  assert (select count(*) from public.eventos where tipo = 'recepcion_directa') = 2, 'eventos conservados';
end $$;
select 'ENSAYO OK' as resultado;
rollback;
