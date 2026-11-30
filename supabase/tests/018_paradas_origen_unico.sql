-- Encargo #27 · Una parada aplazada solo tiene una visita nueva. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '01', 'Centro ficticio' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-01-01', c.id, 12, 'CANTIDAD', 1 from public.centros c;
insert into public.salidas (fecha) values (date '2026-12-01'), (date '2026-12-02'), (date '2026-12-03');

-- Parada original (aplazada) en la primera salida
insert into public.paradas (salida_id, plan_id, orden, accion, confirmacion)
select min(id), '9001-01-01', 1, 'MANTENIMIENTO_CENTRO', 'APLAZADA' from public.salidas;

select lives_ok($$
  insert into public.paradas (salida_id, plan_id, orden, accion, parada_origen_id)
  select (select id from public.salidas where fecha = date '2026-12-02'), '9001-01-01', 1, 'MANTENIMIENTO_CENTRO',
         (select id from public.paradas where confirmacion = 'APLAZADA') $$,
  '1. la parada aplazada tiene su visita nueva');

select throws_ok($$
  insert into public.paradas (salida_id, plan_id, orden, accion, parada_origen_id)
  select (select id from public.salidas where fecha = date '2026-12-03'), '9001-01-01', 1, 'MANTENIMIENTO_CENTRO',
         (select id from public.paradas where confirmacion = 'APLAZADA') $$,
  '23505', null, '2. una segunda visita nueva de la misma parada (otra salida) se rechaza');

select lives_ok($$
  insert into public.paradas (salida_id, plan_id, orden, accion)
  select (select id from public.salidas where fecha = date '2026-12-03'), '9001-01-01', 2, 'MANTENIMIENTO_CENTRO' $$,
  '3. las paradas sin origen no se ven afectadas');

select * from finish();
rollback;
