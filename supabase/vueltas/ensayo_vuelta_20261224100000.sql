-- Ensayo MANUAL de la vuelta atrás de la 20261224100000 (entrega por mensajería · medio de la entrega).
-- No lo ejecuta la CI. Solo en una base local desechable con la 20261224100000 aplicada, desde la raíz del repositorio:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261224100000.sql
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
--   A. Con una entrega por mensajería registrada, la vuelta SE NIEGA (se comprueba con un punto de guardado).
--   B. Sin entregas con medio, la vuelta se aplica, la entrega vuelve a ser la de antes y la migración se puede reaplicar.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1301');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000e1301', 'Oficina ficticia (ensayo)', 'oficina');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '13' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
  select '9001-13-01', id, 12, 'CANTIDAD', 2 from public.centros where numero = '13';
insert into public.trabajos (plan_id, tipo) values ('9001-13-01', 'MANTENIMIENTO');
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion, terminado_en)
  select id, 1, 'TERMINADO', current_date - 1 from public.trabajos where plan_id = '9001-13-01';

-- A. Entrega por mensajería y la vuelta tiene que negarse.
savepoint antes_de_entregar;
select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000e1310', (select id from public.trabajos where plan_id = '9001-13-01'),
  current_date, null, '00000000-0000-0000-0000-0000000e1301', 'OFICINA', 'MENSAJERIA', 'Agencia ficticia', 'SEG-ENSAYO');
-- La vuelta, tal cual, TIENE QUE FALLAR con «Ya hay entregas registradas con medio…» (los errores que siguen son de la
-- transacción abortada y se esperan); se vuelve al punto de guardado.
\set ON_ERROR_STOP 0
\i supabase/vueltas/vuelta_20261224100000_entrega_medio.sql
\set ON_ERROR_STOP 1
rollback to savepoint antes_de_entregar;

-- B. Sin entregas con medio: la vuelta se aplica y la entrega de 6 parámetros vuelve a ser la de antes.
\i supabase/vueltas/vuelta_20261224100000_entrega_medio.sql
select case when count(*) = 1 then 'B. correcto: queda una sola fn_trabajo_entregar' else 'B. FALLIDO' end
  from pg_proc where proname = 'fn_trabajo_entregar' and pronamespace = 'public'::regnamespace;
select case when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'justificantes'
                                and column_name = 'medio_entrega') then 'B. correcto: sin medio_entrega' else 'B. FALLIDO' end;
select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000e1311', (select id from public.trabajos where plan_id = '9001-13-01'),
  current_date, null, '00000000-0000-0000-0000-0000000e1301', 'OFICINA') as "B. entrega como antes (1)";
-- Y la migración se puede volver a aplicar encima.
\i supabase/migrations/20261224100000_entrega_medio.sql
select 'B. correcto: la migración se reaplica' as resultado;
rollback;
