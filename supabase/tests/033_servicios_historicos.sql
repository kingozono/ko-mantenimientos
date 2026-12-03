begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000033a1'),
  ('00000000-0000-0000-0000-0000000033a2');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000033a1', 'Administración', 'administracion'),
  ('00000000-0000-0000-0000-0000000033a2', 'Oficina', 'oficina');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, donde_se_hace)
select '9001-01-01', id, 12, 'TALLER' from public.centros;
insert into public.servicios (plan_id, tipo, resultado, fecha, fecha_renovacion, origen)
values ('9001-01-01', 'MANTENIMIENTO', 'REALIZADO', date '2024-01-29', date '2024-01-29', 'MIGRACION');
insert into public.planes (id, centro_id, periodicidad_meses, donde_se_hace)
select '9001-01-02', id, 12, 'TALLER' from public.centros;
select public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000033b0', '9001-01-02', 'MANTENIMIENTO',
  'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000033a1');
insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion, origen)
select plan_id, id, 'MANTENIMIENTO', 'REALIZADO', date '2024-10-24', date '2024-10-23', 'APP'
from public.trabajos where plan_id = '9001-01-02';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000033a2","role":"authenticated"}', true);
select throws_ok($$ select public.fn_servicio_historico_guardar(
  '00000000-0000-0000-0000-0000000033b1', '9001-01-01', date '2024-11-27', 'Parte comprobado') $$,
  'P0001', 'Solo administración puede corregir servicios históricos', 'Oficina no puede modificar el historial');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000033a1","role":"authenticated"}', true);
select lives_ok($$ select public.fn_servicio_historico_guardar(
  '00000000-0000-0000-0000-0000000033b2', '9001-01-01', date '2024-11-27', 'Parte comprobado',
  (select id from public.servicios where origen = 'MIGRACION')) $$, 'Rectifica un servicio importado');
select is((select fecha from public.servicios where origen = 'MIGRACION'), date '2024-11-27', 'Conserva el registro');
select is((select vencimiento from public.fn_vencimientos(date '2024-12-03') where plan_id = '9001-01-01'),
  date '2025-11-27', 'Recalcula el vencimiento');
select is((select datos->>'fecha_anterior' from public.eventos where tipo = 'servicio_historico_guardar'),
  '2024-01-29', 'El evento conserva la fecha anterior');
select is((select datos->>'fecha_nueva' from public.eventos where tipo = 'servicio_historico_guardar'),
  '2024-11-27', 'El evento conserva la fecha corregida');
select is((select count(*) from public.rectificaciones where tabla = 'servicios'), 0::bigint,
  'Cambiar la fecha de un servicio vigente no registra una anulación');

select lives_ok($$ select public.fn_servicio_historico_guardar(
  '00000000-0000-0000-0000-0000000033b3', '9001-01-01', date '2024-12-01', 'Servicio documentado') $$,
  'Registra otro servicio');
select lives_ok($$ select public.fn_servicio_historico_guardar(
  '00000000-0000-0000-0000-0000000033b3', '9001-01-01', date '2024-12-01', 'Servicio documentado') $$,
  'Admite reintentos');
select is((select count(*) from public.servicios where plan_id = '9001-01-01'), 2::bigint, 'El reintento no duplica el servicio');
select lives_ok($$ select public.fn_servicio_historico_guardar(
  '00000000-0000-0000-0000-0000000033b4', '9001-01-02', date '2024-10-25', 'Fecha del parte corregida',
  (select id from public.servicios where plan_id = '9001-01-02')) $$, 'Rectifica un servicio vinculado a trabajo');
select is((select vencimiento from public.fn_vencimientos(date '2024-12-03') where plan_id = '9001-01-02'),
  date '2025-10-23', 'Conserva la renovación derivada del último equipo');
select * from finish();
rollback;
