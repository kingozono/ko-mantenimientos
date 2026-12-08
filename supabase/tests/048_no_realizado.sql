-- Mantenimiento en el centro: «No realizado» (#245). Solo datos ficticios 9001. «Hoy» fijo: 07/12/2026.
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-07', true); end $$;
select plan(19);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000d001'), ('00000000-0000-0000-0000-00000000d002'),
  ('00000000-0000-0000-0000-00000000d003');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000d001','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000d002','Técnico ficticio','tecnico'),
 ('00000000-0000-0000-0000-00000000d003','Otro técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('01'),('02'),('03'),('04')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',2 from public.centros c;
insert into public.trabajos(plan_id,tipo,donde_se_hace,tecnico_id) values
 ('9001-01-01','MANTENIMIENTO','CENTRO',null),
 ('9001-02-01','MANTENIMIENTO','CENTRO','00000000-0000-0000-0000-00000000d003'),
 ('9001-03-01','REPARACION','CENTRO',null),
 ('9001-04-01','MANTENIMIENTO','TALLER',null);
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
-- 11. El segundo envío desde la pantalla de centro no pertenece a un trabajo.
select is(public.fn_movil_trabajo('parada_posponer',
  jsonb_build_object('parada_id', 9211, 'motivo', 'CENTRO_CERRADO', 'notas', 'Centro ficticio')),
  null::bigint, '11. el aplazamiento usa parada_id y no trabajo_id');

-- 12-14. Integración con la migración anterior #263. Esta rama no contiene esa migración:
-- en el PR aislado, se marca como omitida; al probar la base integrada se ejecuta la cola real.
create function pg_temp.comprobar_aplazamiento_centro() returns setof text
language plpgsql as $$
begin
  if to_regprocedure('public.fn_parada_posponer(uuid,bigint,text,text,uuid,text)') is null then
    return query select skip('Falta la migración previa #263 para probar ambas operaciones juntas', 3);
    return;
  end if;
  insert into public.salidas(id,fecha,estado,tecnico_id) overriding system value values
    (9201, date '2026-12-07', 'CONFIRMADA', '00000000-0000-0000-0000-00000000d002');
  insert into public.paradas(id,salida_id,plan_id,orden,accion,confirmacion) overriding system value values
    (9211, 9201, '9001-01-01', 1, 'MANTENIMIENTO_CENTRO', 'CONFIRMADA');
  return next is(public.fn_movil_enviar('00000000-0000-4000-8000-0000000006d6', 'parada_posponer',
    jsonb_build_object('parada_id', 9211, 'motivo', 'CENTRO_CERRADO', 'notas', 'Centro ficticio'),
    now(), '00000000-0000-0000-0000-00000000d002') ->> 'estado', 'APLICADA', '12. se aplica el segundo envío');
  return next is((select confirmacion from public.paradas where id=9211), 'APLAZADA', '13. la parada queda aplazada');
  return next is((select resultado || '|' || coalesce(fecha_renovacion::text,'-') from public.servicios
    where trabajo_id=(select id from t where plan_id='9001-01-01')),
    'NO REALIZADO|-', '14. queda un solo servicio sin renovar');
end $$;
select * from pg_temp.comprobar_aplazamiento_centro();
select ok(public.fn_mantenimiento_centro_disponible(false), '15. el flujo sin parada no depende de #263');
select is(public.fn_mantenimiento_centro_disponible(true),
  to_regprocedure('public.fn_parada_posponer(uuid,bigint,text,text,uuid,text)') is not null,
  '16. el flujo desde Ruta solo se habilita con la migración de aplazamiento');
select ok(not has_function_privilege('anon', 'public.fn_mantenimiento_centro_disponible(boolean)', 'execute'),
  '17. anon no puede consultar esta capacidad');
-- 18-19. Solo «Mantenimiento en el centro»: ni reparación ni mantenimiento de taller, aunque se llame por RPC directa
select throws_ok($$ select public.fn_trabajo_no_realizado('00000000-0000-4000-8000-0000000006e1', (select id from t where plan_id='9001-03-01'),
  date '2026-12-07', null, '00000000-0000-0000-0000-00000000d002', 'MOVIL') $$, 'P0001',
  format('El trabajo %s no es un mantenimiento en el centro: «No realizado» no se aplica', (select id from t where plan_id='9001-03-01')),
  '18. una reparación no admite «No realizado»');
select throws_ok($$ select public.fn_trabajo_no_realizado('00000000-0000-4000-8000-0000000006e2', (select id from t where plan_id='9001-04-01'),
  date '2026-12-07', null, '00000000-0000-0000-0000-00000000d002', 'MOVIL') $$, 'P0001',
  format('El trabajo %s no es un mantenimiento en el centro: «No realizado» no se aplica', (select id from t where plan_id='9001-04-01')),
  '19. un mantenimiento de taller no admite «No realizado»');

select * from finish();
rollback;
