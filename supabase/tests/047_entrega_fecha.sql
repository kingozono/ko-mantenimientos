-- Entrega con fecha anterior a hoy (#247). Solo datos ficticios 9001. «Hoy» fijo: 20/12/2026.
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-20', true); end $$;
select plan(9);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000c001'), ('00000000-0000-0000-0000-00000000c002'),
  ('00000000-0000-0000-0000-00000000c003');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000c001','Administración ficticia','administracion'),
 ('00000000-0000-0000-0000-00000000c002','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000c003','Técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,'01' from public.clientes;
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-01-01',c.id,12,'CANTIDAD',4 from public.centros c;
insert into public.trabajos(plan_id,tipo) values ('9001-01-01','MANTENIMIENTO');
insert into public.trabajo_equipos(trabajo_id,cantidad,situacion,terminado_en)
select t.id,1,'TERMINADO',date '2026-11-01' from public.trabajos t cross join generate_series(1,4);
create temp table f as select row_number() over (order by id) n, id from public.trabajo_equipos;
create temp table t as select id from public.trabajos;

-- 1. Nunca futura (tampoco para administración)
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000005c1', (select id from t), date '2026-12-21',
  array[(select id from f where n=1)], '00000000-0000-0000-0000-00000000c001') $$, 'P0001', 'La fecha de entrega no puede ser posterior a hoy',
  '1. no se entrega con fecha futura');
-- 2. El técnico no pasa de 30 días atrás
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000005c2', (select id from t), date '2026-11-19',
  array[(select id from f where n=1)], '00000000-0000-0000-0000-00000000c003', 'MOVIL') $$, 'P0001',
  'Solo administración puede registrar una entrega de hace más de 30 días', '2. técnico: más de 30 días, no');
-- 3-4. El técnico, justo 30 días atrás, sí
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000005c3', (select id from t), date '2026-11-20',
  array[(select id from f where n=1)], '00000000-0000-0000-0000-00000000c003', 'MOVIL'), 1, '3. técnico: 30 días atrás, sí');
select is((select entregado_en from public.trabajo_equipos where id=(select id from f where n=1)), date '2026-11-20', '4. con esa fecha');
-- 5. La oficina, con una fecha de hace 10 días
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000005c4', (select id from t), date '2026-12-10',
  array[(select id from f where n=2)], '00000000-0000-0000-0000-00000000c002'), 1, '5. oficina: fecha anterior dentro de 30 días');
-- 6. La oficina, más de 30 días: no
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000005c5', (select id from t), date '2026-11-02',
  array[(select id from f where n=3)], '00000000-0000-0000-0000-00000000c002') $$, 'P0001', null, '6. oficina: más de 30 días, no');
-- 7. Administración, sin límite hacia atrás (pero no antes de terminar)
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000005c6', (select id from t), date '2026-11-02',
  array[(select id from f where n=3)], '00000000-0000-0000-0000-00000000c001'), 1, '7. administración: más de 30 días, sí');
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000005c7', (select id from t), date '2026-10-31',
  array[(select id from f where n=4)], '00000000-0000-0000-0000-00000000c001') $$, 'P0001', 'No se puede entregar antes de terminar',
  '8. ni administración antes del día en que se terminó');
-- 9. Sin fecha no se entrega
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000005c8', (select id from t), null,
  array[(select id from f where n=4)], '00000000-0000-0000-0000-00000000c001') $$, 'P0001', 'Falta la fecha de entrega', '9. sin fecha, no');
select * from finish();
rollback;
