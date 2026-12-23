-- Ensayo MANUAL de la vuelta atrás de la 20261222100000 (Expediente SAT). No lo ejecuta la CI. Solo en una base local
-- desechable con la 100000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261222100000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
-- Comprueba: 1) con un expediente, la vuelta SE NIEGA y no cambia nada; 2) sin expedientes, quita todo lo añadido.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000ea001');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000ea001', 'Oficina ficticia (ensayo)', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '96', 'Centro ficticio 96' from public.clientes where codigo_erp = '9001';
select public.fn_expediente_crear('00000000-0000-0000-0000-0000000ea101', (select id from public.centros where numero = '96'),
  'Síntoma ficticio', p_autor => '00000000-0000-0000-0000-0000000ea001');

savepoint con_datos;
-- La vuelta debe fallar en su primera orden (la comprobación); el resto no llega a ejecutarse (transacción abortada).
\set ON_ERROR_STOP 0
\i supabase/vueltas/vuelta_20261222100000_expediente_sat.sql
\set ON_ERROR_STOP 1
rollback to savepoint con_datos;
do $$ begin
  if (select count(*) from public.expedientes_sat) <> 1 then raise exception 'ENSAYO FALLA: la vuelta tocó los expedientes'; end if;
end $$;

-- Sin expedientes (se quitan solo dentro de esta transacción de ensayo).
delete from public.expediente_equipos where id is not null;
delete from public.expedientes_sat where id is not null;
\i supabase/vueltas/vuelta_20261222100000_expediente_sat.sql
do $$ begin
  if to_regclass('public.expedientes_sat') is not null or to_regclass('public.expediente_equipos') is not null then
    raise exception 'ENSAYO FALLA: quedan tablas'; end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'trabajos' and column_name = 'expediente_id') then
    raise exception 'ENSAYO FALLA: queda trabajos.expediente_id'; end if;
  if exists (select 1 from pg_proc where proname like 'fn_expediente%'
             or proname in ('fn_trabajos_expediente_guarda', 'fn_trabajos_expediente_cerrado')) then
    raise exception 'ENSAYO FALLA: quedan funciones'; end if;
  if exists (select 1 from pg_trigger where tgrelid = 'public.trabajos'::regclass
             and tgname in ('trabajos_expediente_guarda', 'trabajos_expediente_cerrado')) then
    raise exception 'ENSAYO FALLA: quedan disparadores en trabajos'; end if;
  raise notice 'ENSAYO OK: la vuelta se niega con datos y, sin ellos, quita todo lo añadido';
end $$;
rollback;
