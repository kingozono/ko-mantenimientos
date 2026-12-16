-- Ensayo MANUAL de la vuelta atrás de la 20261216100000 CON DATOS (BD-17). No lo ejecuta la CI. Solo en una base local desechable con la 100000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261216100000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Si algo no se cumple, falla con un mensaje.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e3001');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e3001', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '71', 'Centro ficticio 71' from public.clientes;
create temp table e (n text primary key, v bigint);
insert into e select 'des', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e3101', null, 'DES', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000e3001', 'OFICINA', (select id from public.centros where numero = '71'));
select public.fn_trabajo_terminar('00000000-0000-0000-0000-0000000e3102', (select v from e where n = 'des'), p_nota => 'Retirados', p_fecha => date '2026-12-16', p_autor => '00000000-0000-0000-0000-0000000e3001', p_cantidad => 7);
\i supabase/vueltas/vuelta_20261216100000_terminar_por_cantidad.sql
do $$ begin
  if (select count(*) from public.respaldo_vuelta_100000_cantidades where cantidad_sin_identificar = 7) <> 1 then raise exception 'ENSAYO FALLA: la vuelta no copió la cantidad'; end if;
  if (select count(*) from public.trabajo_terminados where trabajo_id = (select v from e where n = 'des')) <> 1 then raise exception 'ENSAYO FALLA: la vuelta borró el cierre'; end if;
  if exists (select 1 from information_schema.columns where table_name = 'trabajo_terminados' and column_name = 'cantidad_sin_identificar') then raise exception 'ENSAYO FALLA: la columna sigue'; end if;
  raise notice 'ENSAYO OK: la vuelta copia la cantidad (7) a respaldo y no borra el cierre';
end $$;
rollback;
