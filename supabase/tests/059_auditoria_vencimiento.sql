-- Auditoría 13/12, #360 (P0-01 y P1-01): el alcance no se cambia con un realizado vigente; una reparación
-- no cambia la periodicidad ni el vencimiento. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);
insert into auth.users(id) values ('00000000-0000-0000-0000-000000059a01');
insert into public.usuarios(id,nombre,rol) values ('00000000-0000-0000-0000-000000059a01','Administración ficticia','administracion');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,'01' from public.clientes;
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-01-0'||i,c.id,12,'CANTIDAD',1 from public.centros c cross join generate_series(1,5) i;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000059a01","role":"authenticated"}',true);
create temp table k(n text primary key, v bigint);
grant all on k to authenticated;
set local role authenticated;

-- ===== P0-01: caso de la auditoría (1 de 2 realizado y después ampliación) =====
insert into k values ('t1', public.fn_trabajo_abrir(gen_random_uuid(),'9001-01-01','MANTENIMIENTO','CANTIDAD',1));
select public.fn_trabajo_recoger(gen_random_uuid(),(select v from k where n='t1'),'2026-12-01');
select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
  (select id from public.trabajo_equipos where trabajo_id=(select v from k where n='t1') and not anulado limit 1),'2026-12-01');
insert into k values ('s1', public.fn_trabajo_registrar_resultado(gen_random_uuid(),(select v from k where n='t1'),'2026-12-01'));

select throws_like($$ select public.fn_trabajo_alcance_ajustar(gen_random_uuid(),(select v from k where n='t1'),2,'Extra ficticio') $$,
  '%ya tiene su servicio realizado y el ajuste%', '1. con un realizado vigente no se amplía el alcance');
select throws_like($$ select public.fn_trabajo_alcance_ajustar(gen_random_uuid(),(select v from k where n='t1'),0,'Cero ficticio') $$,
  '%ya tiene su servicio realizado y el ajuste%', '2. ni se ajusta a cero');
select is((select count(*)::int from public.trabajo_alcance where trabajo_id=(select v from k where n='t1') and tipo_registro='AJUSTE'), 0,
  '3. no queda ningún ajuste a medias');
select is((select vencimiento::text from public.fn_vencimientos('2026-12-13') where plan_id='9001-01-01'), '2027-12-01',
  '4. el vencimiento sigue el del realizado (nada cambió)');

-- Camino correcto: rectificar el realizado (con motivo), ampliar, terminar el segundo, registrar.
select lives_ok($$ select public.fn_rectificar(gen_random_uuid(),'servicios',(select v from k where n='s1'),'Se amplía el alcance (ficticio)') $$,
  '5. se rectifica el realizado con motivo');
select is((select vencimiento from public.fn_vencimientos('2026-12-13') where plan_id='9001-01-01'), null::date,
  '6. en el estado 1/2 ese trabajo no renueva');
select lives_ok($$ select public.fn_trabajo_alcance_ajustar(gen_random_uuid(),(select v from k where n='t1'),2,'Extra ficticio') $$,
  '7. sin realizado vigente, el alcance se amplía');
select public.fn_trabajo_recoger(gen_random_uuid(),(select v from k where n='t1'),'2026-12-02');
select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
  (select id from public.trabajo_equipos where trabajo_id=(select v from k where n='t1') and not anulado and situacion='RECOGIDO' limit 1),'2026-12-02');
select lives_ok($$ select public.fn_trabajo_registrar_resultado(gen_random_uuid(),(select v from k where n='t1'),'2026-12-02') $$,
  '8. con 2/2 se registra el realizado');
select is((select count(*)::int from public.servicios where trabajo_id=(select v from k where n='t1') and resultado='REALIZADO' and not anulado), 1,
  '9. un único realizado vigente');
select is((select vencimiento::text from public.fn_vencimientos('2026-12-13') where plan_id='9001-01-01'), '2027-12-02',
  '10. vence el 02/12/2027');
select is((select count(*)::int from public.servicios where trabajo_id=(select v from k where n='t1') and anulado), 1,
  '11. el realizado anterior se conserva anulado (historial)');

-- Reducción que cambia el día del último terminado: misma regla. (Una que lo deja igual sigue valiendo: 010, caso B.)
insert into k values ('t2', public.fn_trabajo_abrir(gen_random_uuid(),'9001-01-02','MANTENIMIENTO','CANTIDAD',2));
select public.fn_trabajo_recoger(gen_random_uuid(),(select v from k where n='t2'),'2026-12-01');
select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
  (select id from public.trabajo_equipos where trabajo_id=(select v from k where n='t2') and not anulado limit 1),'2026-12-02',1);
select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
  (select id from public.trabajo_equipos where trabajo_id=(select v from k where n='t2') and not anulado and situacion<>'TERMINADO' limit 1),'2026-12-01');
select public.fn_trabajo_registrar_resultado(gen_random_uuid(),(select v from k where n='t2'),'2026-12-02');
select throws_like($$ select public.fn_trabajo_alcance_ajustar(gen_random_uuid(),(select v from k where n='t2'),1,'Menos ficticio') $$,
  '%ya tiene su servicio realizado y el ajuste%', '12. una reducción que cambia la renovación tampoco se hace');
-- Sin realizado, el ajuste sigue funcionando como antes.
insert into k values ('t3', public.fn_trabajo_abrir(gen_random_uuid(),'9001-01-03','MANTENIMIENTO','CANTIDAD',1));
select lives_ok($$ select public.fn_trabajo_alcance_ajustar(gen_random_uuid(),(select v from k where n='t3'),3,'Ampliación ficticia') $$,
  '13. sin resultado, el alcance se ajusta como siempre');

-- ===== P1-01: la reparación no cambia la periodicidad =====
insert into k values ('m4', public.fn_trabajo_abrir(gen_random_uuid(),'9001-01-04','MANTENIMIENTO','CANTIDAD',1));
select public.fn_trabajo_recoger(gen_random_uuid(),(select v from k where n='m4'),'2026-01-31');
select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
  (select id from public.trabajo_equipos where trabajo_id=(select v from k where n='m4') and not anulado limit 1),'2026-01-31');
select public.fn_trabajo_registrar_resultado(gen_random_uuid(),(select v from k where n='m4'),'2026-01-31');
select is((select vencimiento::text from public.fn_vencimientos('2026-12-13') where plan_id='9001-01-04'), '2027-01-31',
  '14. antes de la reparación vence el 31/01/2027');
insert into k values ('r4', public.fn_trabajo_abrir(gen_random_uuid(),'9001-01-04','REPARACION','CANTIDAD',1));
select public.fn_trabajo_recoger(gen_random_uuid(),(select v from k where n='r4'),'2026-02-28');
select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
  (select id from public.trabajo_equipos where trabajo_id=(select v from k where n='r4') and not anulado limit 1),'2026-02-28');
select lives_ok($$ select public.fn_trabajo_registrar_resultado(gen_random_uuid(),(select v from k where n='r4'),'2026-02-28',null,6::smallint) $$,
  '15. una reparación con meses se registra (compatibilidad con anotaciones antiguas)');
select is((select vencimiento::text from public.fn_vencimientos('2026-12-13') where plan_id='9001-01-04'), '2027-01-31',
  '16. y no cambia el vencimiento');
select is((select periodicidad_origen from public.fn_vencimientos('2026-12-13') where plan_id='9001-01-04'), 'PLAN',
  '17. ni la periodicidad aplicada (sigue la del plan)');
-- Un mantenimiento realizado con meses sí la confirma.
insert into k values ('m5', public.fn_trabajo_abrir(gen_random_uuid(),'9001-01-05','MANTENIMIENTO','CANTIDAD',1));
select public.fn_trabajo_recoger(gen_random_uuid(),(select v from k where n='m5'),'2026-02-28');
select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
  (select id from public.trabajo_equipos where trabajo_id=(select v from k where n='m5') and not anulado limit 1),'2026-02-28');
select public.fn_trabajo_registrar_resultado(gen_random_uuid(),(select v from k where n='m5'),'2026-02-28',null,6::smallint);
select is((select vencimiento::text || ' ' || periodicidad_origen from public.fn_vencimientos('2026-12-13') where plan_id='9001-01-05'),
  '2026-08-28 SERVICIO', '18. un mantenimiento realizado con 6 meses sí confirma la periodicidad');
select * from finish();
rollback;
