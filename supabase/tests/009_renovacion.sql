-- Encargo #11 · Renovación con el último equipo terminado. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select v.id, c.id, 12, v.nivel
from public.centros c,
     (values ('9001-01-01', 'IDENTIFICADOS'), ('9001-01-02', 'IDENTIFICADOS'), ('9001-01-03', 'SIN_CANTIDAD'), ('9001-01-04', 'IDENTIFICADOS')) as v(id, nivel);
-- Todos vencen el 15/12/2026
insert into public.servicios (plan_id, tipo, resultado, fecha)
select id, 'MANTENIMIENTO', 'REALIZADO', date '2025-12-15' from public.planes;
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, v.m, v.s from public.centros c, (values ('CAP-600', 'A-001'), ('CAP-300', 'B-002'), ('CAP-600', 'R-001'), ('CAP-600', 'R-002'), ('CAP-300', 'R-003')) as v(m, s);

create temp table k (n text primary key, v bigint);

-- ===== Plan 9001-01-01: dos equipos identificados (caso A sin rectificación) =====
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000a1001', '9001-01-01', 'MANTENIMIENTO',
  'IDENTIFICADOS', null, null,
  array[(select id from public.equipos where numero_serie = 'A-001'), (select id from public.equipos where numero_serie = 'B-002')]));
do $$ begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000a1002', (select v from k where n='t'), date '2026-12-02');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000a1003',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'A-001'),
    date '2026-12-03');
end $$;

-- 03/12: E1 terminado, E2 espera pieza → PARCIAL
insert into k values ('p1', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a1004',
  (select v from k where n='t'), date '2026-12-03'));
select is((select resultado from public.servicios where id = (select v from k where n='p1')), 'PARCIAL',
          '1. 03/12: con un equipo pendiente el resultado es PARCIAL');
select is((select estado from public.fn_vencimientos(date '2026-12-03') where plan_id = '9001-01-01'), 'PARCIAL — COMPLETAR',
          '2. el plan queda en PARCIAL — COMPLETAR');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-03') where plan_id = '9001-01-01'), date '2026-12-15',
          '3. y conserva el vencimiento (15/12/2026)');
select is((select prioridad from public.fn_vencimientos(date '2026-12-03') where plan_id = '9001-01-01'), 'P1',
          '4. PARCIAL — COMPLETAR tiene prioridad P1');

-- 05/12: se vuelve a registrar sin completar → mismo parcial, no se duplica
select is(public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a1005', (select v from k where n='t'), date '2026-12-05'),
          (select v from k where n='p1'), '5. un segundo parcial del mismo trabajo reutiliza el primero');
select is((select count(*)::int from public.servicios where trabajo_id = (select v from k where n='t') and resultado = 'PARCIAL'), 1,
          '6. sigue habiendo un solo parcial');

-- 09/12: se termina E2; 10/12 se registra → REALIZADO con renovación 09/12
do $$ begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000a1006',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002'),
    date '2026-12-09');
end $$;
insert into k values ('r1', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a1007',
  (select v from k where n='t'), date '2026-12-10'));
select is((select resultado || ' ' || fecha_renovacion from public.servicios where id = (select v from k where n='r1')),
          'REALIZADO 2026-12-09', '7. completo: REALIZADO y renueva el día del último equipo terminado (09/12)');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-10') where plan_id = '9001-01-01'), date '2027-12-09',
          '8. vence el 09/12/2027');
select is((select estado from public.fn_vencimientos(date '2026-12-10') where plan_id = '9001-01-01'), 'AL DÍA',
          '9. y el plan pasa a AL DÍA (el parcial anterior ya no cuenta)');
select throws_ok($$ select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a1008', (select v from k where n='t'), date '2026-12-11') $$,
  'P0001', null, '10. no se registra dos veces el realizado del mismo trabajo');
select is(public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a1007', (select v from k where n='t'), date '2026-12-10'),
          (select v from k where n='r1'), '11. repetir la misma clave devuelve el mismo servicio');

-- ===== Plan 9001-01-02: una reparación no renueva =====
insert into k values ('rep', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000a2001', '9001-01-02', 'REPARACION',
  'IDENTIFICADOS', null, null, array[(select id from public.equipos where numero_serie = 'R-001')]));
do $$ begin
  -- 10/12/2026: en un trabajo de taller, el equipo se recoge antes de terminarlo.
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000a2009', (select v from k where n='rep'), date '2026-12-04');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000a2002',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='rep')), date '2026-12-04');
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a2003', (select v from k where n='rep'), date '2026-12-04');
end $$;
select is((select vencimiento from public.fn_vencimientos(date '2026-12-05') where plan_id = '9001-01-02'), date '2026-12-15',
          '12. REALIZADO + REPARACIÓN no renueva: sigue venciendo el 15/12/2026');

-- ===== Plan 9001-01-03: sin cantidad, lo indica el técnico =====
insert into k values ('s', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000a3001', '9001-01-03', 'MANTENIMIENTO',
  'SIN_CANTIDAD', null, 'mantenimiento de equipos de ozono'));
select throws_ok($$ select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a3002', (select v from k where n='s'), date '2026-12-03') $$,
  'P0001', 'Trabajo sin cantidad: hay que indicar si está completo', '13. sin cantidad hay que decir si está completo');
do $$ begin
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a3003', (select v from k where n='s'), date '2026-12-03', false, null, 'falta un equipo');
end $$;
select is((select estado from public.fn_vencimientos(date '2026-12-03') where plan_id = '9001-01-03'), 'PARCIAL — COMPLETAR',
          '14. sin cantidad y no completo (03/12) → PARCIAL — COMPLETAR');
do $$ begin
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a3004', (select v from k where n='s'), date '2026-12-09', true);
end $$;
select is((select vencimiento from public.fn_vencimientos(date '2026-12-09') where plan_id = '9001-01-03'), date '2027-12-09',
          '15. sin cantidad y completo el 09/12 → vence el 09/12/2027');

-- ===== Plan 9001-01-04: reparación parcial y luego completada → deja de estar PARCIAL (P1 de Codex) =====
insert into k values ('rp', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000a4001', '9001-01-04', 'REPARACION',
  'IDENTIFICADOS', null, null,
  array[(select id from public.equipos where numero_serie = 'R-002'), (select id from public.equipos where numero_serie = 'R-003')]));
do $$ begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000a4009', (select v from k where n='rp'), date '2026-12-04');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000a4002',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'R-002'), date '2026-12-04');
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a4003', (select v from k where n='rp'), date '2026-12-04');
end $$;
select is((select estado from public.fn_vencimientos(date '2026-12-04') where plan_id = '9001-01-04'), 'PARCIAL — COMPLETAR',
          '17. reparación a medias → PARCIAL — COMPLETAR');
do $$ begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000a4004',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'R-003'), date '2026-12-05');
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000a4005', (select v from k where n='rp'), date '2026-12-05');
end $$;
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-05') where plan_id = '9001-01-04'), 'PRÓXIMO 2026-12-15',
          '18. completada la reparación, el parcial se cierra y el plan vuelve a su estado sin renovar');

-- Permisos
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_registrar_resultado(uuid, bigint, date, boolean, smallint, text, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_trabajo_registrar_resultado(uuid, bigint, date, boolean, smallint, text, uuid, text)', 'execute'),
          '16. la app (authenticated) puede registrar resultados; anon no');

select * from finish();
rollback;
