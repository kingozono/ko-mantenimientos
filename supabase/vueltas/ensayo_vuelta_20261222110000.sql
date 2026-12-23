-- Ensayo MANUAL de la vuelta atrás de la 20261222110000 (plan multicentro, fase 1) con coberturas hechas por las funciones.
-- No lo ejecuta la CI. Solo en una base local desechable con la 110000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261222110000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
--
-- Parte A (P1-2 del dictamen sobre 82e8ffb): aplicada, alta, baja → la vuelta se NIEGA aunque no quede nada vigente, y
--         se conserva todo (filas, vista, funciones, disparador y eventos). Igual con una cobertura vigente.
--         Cada intento comprueba que psql recibió DE VERDAD el rechazo de la vuelta (texto con las cuentas exactas y
--         SQLSTATE 23001 en LAST_ERROR_MESSAGE / LAST_ERROR_SQLSTATE, que se vacían antes): si el \i no encontrara el
--         archivo o fallara por otra cosa, el ensayo falla en vez de dar por buena la negativa.
-- Parte B: con la tabla vacía la vuelta pasa y no deja nada; se reaplica la migración y un alta repetida con la misma
--         clave devuelve la misma fila, sin duplicados ni eventos huérfanos.
begin;
do $$ begin
  if to_regclass('public.plan_centros') is null then raise exception 'ENSAYO: falta aplicar la 20261222110000'; end if;
end $$;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1011');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e1011', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n::text, 'Estación ficticia ' || n from public.clientes, generate_series(70, 72) n where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-70-01', id, 12 from public.centros where numero = '70';
create function pg_temp.c(n text) returns bigint language sql as $$ select id from public.centros where numero = n $$;
create function pg_temp.migracion_entera() returns boolean language sql as $$
  select to_regclass('public.plan_centros') is not null and to_regclass('public.v_plan_centros') is not null
     and (select count(*) from pg_proc where proname in ('fn_plan_centro_anadir', 'fn_plan_centro_quitar', 'fn_plan_centros_coherente')) = 3
     and exists (select 1 from pg_trigger where tgname = 'plan_centros_coherente' and not tgisinternal) $$;
create function pg_temp.migracion_nada() returns boolean language sql as $$
  select to_regclass('public.plan_centros') is null and to_regclass('public.v_plan_centros') is null
     and not exists (select 1 from pg_proc where proname in ('fn_plan_centro_anadir', 'fn_plan_centro_quitar', 'fn_plan_centros_coherente')) $$;

savepoint vacia;   -- base de la parte B: migración aplicada y tabla vacía

-- ===================================================================================== Parte A
-- A1. Alta y baja: no queda nada vigente, pero hay historial.
select public.fn_plan_centro_anadir('00000000-0000-0000-0000-0000000e1021', '9001-70-01', pg_temp.c('71'), 'Nota ficticia', '00000000-0000-0000-0000-0000000e1011', 'OFICINA');
select public.fn_plan_centro_quitar('00000000-0000-0000-0000-0000000e1022', '9001-70-01', pg_temp.c('71'), 'Motivo ficticio', '00000000-0000-0000-0000-0000000e1011', 'OFICINA');

-- A2. Intento de vuelta: debe negarse. La línea ERROR que imprime psql en este paso es la esperada.
\set LAST_ERROR_MESSAGE ''
\set LAST_ERROR_SQLSTATE ''
savepoint intento1;
\set ON_ERROR_STOP 0
\i supabase/vueltas/vuelta_20261222110000_plan_centros.sql
\set ON_ERROR_STOP 1
rollback to savepoint intento1;
select set_config('ensayo.error', :'LAST_ERROR_MESSAGE', true), set_config('ensayo.sqlstate', :'LAST_ERROR_SQLSTATE', true) \g /dev/null
do $$ begin
  if current_setting('ensayo.sqlstate') <> '23001'
     or current_setting('ensayo.error') not like 'No se vuelve atrás: plan_centros tiene 1 fila(s) (0 vigente(s) y 1 de baja)%' then
    raise exception 'ENSAYO FALLA (A1): la vuelta no devolvió su rechazo; último error: [%] [%]',
      current_setting('ensayo.sqlstate'), current_setting('ensayo.error');
  end if;
  raise notice 'ENSAYO OK (A1): psql recibió el rechazo de la vuelta (23001, «1 fila(s) (0 vigente(s) y 1 de baja)»)';
end $$;

-- A3. Se conserva todo.
do $$ begin
  if not pg_temp.migracion_entera() then raise exception 'ENSAYO FALLA (A): la vuelta no se negó con solo historial'; end if;
  if (select count(*) from public.plan_centros) <> 1
     or (select count(*) from public.plan_centros where baja_en is not null and baja_motivo = 'Motivo ficticio' and nota = 'Nota ficticia') <> 1 then
    raise exception 'ENSAYO FALLA (A): el historial de plan_centros no está entero'; end if;
  if (select count(*) from public.eventos where tipo in ('plan_centro_anadir', 'plan_centro_quitar')) <> 2 then
    raise exception 'ENSAYO FALLA (A): faltan eventos'; end if;
  raise notice 'ENSAYO OK (A1): con solo una cobertura de baja la vuelta se niega y se conserva la fila, la vista, las funciones, el disparador y los 2 eventos';
end $$;

-- A4. Con una cobertura vigente, también se niega.
select public.fn_plan_centro_anadir('00000000-0000-0000-0000-0000000e1023', '9001-70-01', pg_temp.c('72'), null, '00000000-0000-0000-0000-0000000e1011', 'OFICINA');
\set LAST_ERROR_MESSAGE ''
\set LAST_ERROR_SQLSTATE ''
savepoint intento2;
\set ON_ERROR_STOP 0
\i supabase/vueltas/vuelta_20261222110000_plan_centros.sql
\set ON_ERROR_STOP 1
rollback to savepoint intento2;
select set_config('ensayo.error', :'LAST_ERROR_MESSAGE', true), set_config('ensayo.sqlstate', :'LAST_ERROR_SQLSTATE', true) \g /dev/null
do $$ begin
  if current_setting('ensayo.sqlstate') <> '23001'
     or current_setting('ensayo.error') not like 'No se vuelve atrás: plan_centros tiene 2 fila(s) (1 vigente(s) y 1 de baja)%' then
    raise exception 'ENSAYO FALLA (A2): la vuelta no devolvió su rechazo; último error: [%] [%]',
      current_setting('ensayo.sqlstate'), current_setting('ensayo.error');
  end if;
  if not pg_temp.migracion_entera() or (select count(*) from public.plan_centros) <> 2
     or (select count(*) from public.eventos where tipo in ('plan_centro_anadir', 'plan_centro_quitar')) <> 3 then
    raise exception 'ENSAYO FALLA (A): la vuelta no se negó con una cobertura vigente'; end if;
  raise notice 'ENSAYO OK (A2): con una cobertura vigente y otra de baja la vuelta se niega y se conservan las 2 filas y los 3 eventos';
end $$;

-- ===================================================================================== Parte B
rollback to savepoint vacia;
do $$ begin
  if (select count(*) from public.plan_centros) <> 0 then raise exception 'ENSAYO: la tabla no está vacía'; end if;
end $$;

-- B1. Tabla vacía: la vuelta pasa y no deja nada.
\i supabase/vueltas/vuelta_20261222110000_plan_centros.sql
do $$ begin
  if not pg_temp.migracion_nada() then raise exception 'ENSAYO FALLA (B): queda algo de la migración'; end if;
  if (select centro_id from public.planes where id = '9001-70-01') <> (select id from public.centros where numero = '70') then
    raise exception 'ENSAYO FALLA (B): la vuelta tocó el plan'; end if;
  raise notice 'ENSAYO OK (B1): con la tabla vacía la vuelta pasa y no queda nada de la migración; el plan no cambia';
end $$;

-- B2. Se reaplica la migración.
\i supabase/migrations/20261222110000_plan_centros.sql
do $$ begin
  if not pg_temp.migracion_entera() or (select count(*) from public.plan_centros) <> 0 then
    raise exception 'ENSAYO FALLA (B): la migración no se reaplicó entera'; end if;
end $$;

-- B3. Alta y reintento con la MISMA clave: misma fila, un solo evento, nada huérfano.
create temp table ids (id bigint);
insert into ids select public.fn_plan_centro_anadir('00000000-0000-0000-0000-0000000e1031', '9001-70-01', pg_temp.c('71'), null, '00000000-0000-0000-0000-0000000e1011', 'OFICINA');
insert into ids select public.fn_plan_centro_anadir('00000000-0000-0000-0000-0000000e1031', '9001-70-01', pg_temp.c('71'), null, '00000000-0000-0000-0000-0000000e1011', 'OFICINA');
do $$ begin
  if (select count(distinct id) from ids) <> 1 then raise exception 'ENSAYO FALLA (B): el reintento devolvió otra fila'; end if;
  if (select count(*) from public.plan_centros) <> 1 then raise exception 'ENSAYO FALLA (B): el reintento duplicó la cobertura'; end if;
  if (select count(*) from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000e1031') <> 1 then
    raise exception 'ENSAYO FALLA (B): el reintento duplicó el evento'; end if;
  if exists (select 1 from public.eventos e
              where e.tipo in ('plan_centro_anadir', 'plan_centro_quitar')
                and not exists (select 1 from public.plan_centros pc where pc.id::text = e.registro_id)) then
    raise exception 'ENSAYO FALLA (B): hay eventos de plan_centros sin su fila (huérfanos)'; end if;
  raise notice 'ENSAYO OK (B2): reaplicada; el reintento con la misma clave da la misma fila, 1 evento y ningún huérfano';
end $$;
rollback;
