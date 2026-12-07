-- Mantenimiento en el centro: «No realizado» (#245). Solo datos ficticios 9001. «Hoy» fijo: 07/12/2026.
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-07', true); end $$;
select plan(10);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000d001'), ('00000000-0000-0000-0000-00000000d002'),
  ('00000000-0000-0000-0000-00000000d003');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000d001','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000d002','Técnico ficticio','tecnico'),
 ('00000000-0000-0000-0000-00000000d003','Otro técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('01'),('02')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',2 from public.centros c;
insert into public.trabajos(plan_id,tipo,donde_se_hace,tecnico_id) values
 ('9001-01-01','MANTENIMIENTO','CENTRO',null),
 ('9001-02-01','MANTENIMIENTO','CENTRO','00000000-0000-0000-0000-00000000d003');
create temp table t as select plan_id, id from public.trabajos;

-- 1-4. El técnico, desde el móvil: no se pudo hacer (centro cerrado)
select is(public.fn_movil_enviar('00000000-0000-4000-8000-0000000006d1', 'trabajo_no_realizado',
  jsonb_build_object('trabajo_id', (select id from t where plan_id='9001-01-01'), 'fecha', '2026-12-07', 'notas', 'Centro cerrado · ficticio'),
  now(), '00000000-0000-0000-0000-00000000d002') ->> 'estado', 'APLICADA', '1. el técnico registra «No realizado»');
select is((select resultado||'|'||fecha||'|'||coalesce(fecha_renovacion::text,'-') from public.servicios
  where trabajo_id=(select id from t where plan_id='9001-01-01')), 'NO REALIZADO|2026-12-07|-', '2. servicio NO REALIZADO, sin renovación');
select is((select estado from public.trabajos where plan_id='9001-01-01'), 'ABIERTO', '3. el trabajo sigue abierto');
select is((select origen||'|'||tabla from public.eventos where tipo='trabajo_no_realizado'), 'MOVIL|servicios', '4. con su evento del móvil');

-- 5. Reintento: no duplica
select public.fn_movil_enviar('00000000-0000-4000-8000-0000000006d1', 'trabajo_no_realizado',
  jsonb_build_object('trabajo_id', (select id from t where plan_id='9001-01-01'), 'fecha', '2026-12-07', 'notas', 'Centro cerrado · ficticio'),
  now(), '00000000-0000-0000-0000-00000000d002');
select is((select count(*)::int from public.servicios where trabajo_id=(select id from t where plan_id='9001-01-01')), 1, '5. el reintento no duplica');

-- 6. La oficina no lo registra
select throws_ok($$ select public.fn_trabajo_no_realizado('00000000-0000-4000-8000-0000000006d2', (select id from t where plan_id='9001-01-01'),
  date '2026-12-07', null, '00000000-0000-0000-0000-00000000d001') $$, 'P0001', null, '6. la oficina no registra «No realizado»');
-- 7. Un técnico no lo registra en el trabajo de otro
select throws_ok($$ select public.fn_trabajo_no_realizado('00000000-0000-4000-8000-0000000006d3', (select id from t where plan_id='9001-02-01'),
  date '2026-12-07', null, '00000000-0000-0000-0000-00000000d002', 'MOVIL') $$, 'P0001', null, '7. no en el trabajo de otro técnico');
-- 8. Fecha futura no vale
select throws_ok($$ select public.fn_trabajo_no_realizado('00000000-0000-4000-8000-0000000006d4', (select id from t where plan_id='9001-01-01'),
  date '2026-12-08', null, '00000000-0000-0000-0000-00000000d002', 'MOVIL') $$, 'P0001', null, '8. fecha futura, no');
-- 9-10. Con el servicio ya realizado, no
insert into public.servicios(plan_id,trabajo_id,tipo,resultado,fecha) select '9001-02-01', id, 'MANTENIMIENTO', 'PARCIAL', date '2026-12-01' from t where plan_id='9001-02-01';
select ok(public.fn_trabajo_no_realizado('00000000-0000-4000-8000-0000000006d5', (select id from t where plan_id='9001-02-01'),
  date '2026-12-07', 'Cliente ausente', '00000000-0000-0000-0000-00000000d003', 'MOVIL') is not null, '9. tras un parcial, sí');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_no_realizado(uuid, bigint, date, text, uuid, text)', 'execute'),
  '10. anon no puede');
select * from finish();
rollback;
