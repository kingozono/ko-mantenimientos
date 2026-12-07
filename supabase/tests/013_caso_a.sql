-- Encargo #15 · Caso A completo: dos equipos identificados (02/12 → 10/12/2026) y variante sin cantidad.
-- Plan ficticio 9001-01-01, anual, vence el 15/12/2026; E1 (CAP-600, A-001) y E2 (CAP-300, B-002).
-- Solo datos ficticios.
begin;
-- Fechas fijas de diciembre de 2026: «hoy» para la fecha de entrega (#247).
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000ac01'), ('00000000-0000-0000-0000-00000000ac03');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-00000000ac01', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-00000000ac03', 'Oficina', 'administracion');

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-01-01', id, 12, 'IDENTIFICADOS' from public.centros;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, descripcion_equipos)
select '9001-01-02', id, 12, 'SIN_CANTIDAD', 'mantenimiento de equipos de ozono' from public.centros;
insert into public.servicios (plan_id, tipo, resultado, fecha)
select id, 'MANTENIMIENTO', 'REALIZADO', date '2025-12-15' from public.planes;
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, v.m, v.s from public.centros c, (values ('CAP-600', 'A-001'), ('CAP-300', 'B-002')) as v(m, s);

create temp table k (n text primary key, v bigint);
create temp table y (u uuid);
insert into y values ('00000000-0000-0000-0000-00000000ac01');

-- ===== 02/12: se recogen E1 y E2 =====
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e0201', '9001-01-01', 'MANTENIMIENTO',
  'IDENTIFICADOS', null, null,
  array[(select id from public.equipos where numero_serie = 'A-001'), (select id from public.equipos where numero_serie = 'B-002')],
  '00000000-0000-0000-0000-00000000ac01'));
insert into k select 'e1', te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'A-001';
insert into k select 'e2', te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002';
do $$ begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000e0202', (select v from k where n='t'), date '2026-12-02', (select u from y));
end $$;
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v from k where n='t') and not anulado and situacion = 'RECOGIDO'),
          2, '1. 02/12: dos equipos recogidos');
select is((select estado from public.trabajos where id = (select v from k where n='t')), 'ABIERTO', '2. 02/12: trabajo abierto');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-01'), date '2026-12-15',
          '3. 02/12: vence el 15/12/2026');

-- ===== 03/12: se termina E1; E2 espera una pieza =====
do $$ begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000e0301', (select v from k where n='e1'), date '2026-12-03', null, (select u from y));
  perform public.fn_trabajo_equipo_situacion('00000000-0000-0000-0000-0000000e0302', (select v from k where n='e2'), 'PARCIAL', 'espera una pieza', (select u from y));
end $$;
insert into k values ('p', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000e0303',
  (select v from k where n='t'), date '2026-12-03', null, null, null, (select u from y)));
select is((select resultado from public.servicios where id = (select v from k where n='p')), 'PARCIAL',
          '4. 03/12: mantenimiento parcial');
select is((select situacion from public.trabajo_equipos where id = (select v from k where n='e2')), 'PARCIAL',
          '5. 03/12: E2 pendiente (espera una pieza)');
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-03') where plan_id = '9001-01-01'),
          'PARCIAL — COMPLETAR 2026-12-15', '6. 03/12: vence el 15/12/2026');

-- ===== 05/12: E2 marcado como terminado por error y rectificado =====
do $$ begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000e0501', (select v from k where n='e2'), date '2026-12-05', null, (select u from y));
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000e0502', (select v from k where n='t'), date '2026-12-05',
    null, null, null, (select u from y));
end $$;
insert into k values ('x', public.fn_rectificar('00000000-0000-0000-0000-0000000e0503', 'trabajo_equipos', (select v from k where n='e2'),
  'Marcado como terminado por error', 'PARCIAL', (select u from y)));
select is((select te.situacion from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
            where e.numero_serie = 'B-002' and not te.anulado), 'PARCIAL', '7. 05/12: E2 vuelve a pendiente');
select is((select autor_nombre || ' | ' || motivo from public.v_rectificaciones where id = (select v from k where n='x')),
          'Técnico | Marcado como terminado por error', '8. 05/12: registro anulado con autor y motivo');
select is((select count(*)::int from public.servicios where trabajo_id = (select v from k where n='t') and resultado = 'PARCIAL' and not anulado),
          1, '9. 05/12: un solo parcial (no se duplica)');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-05') where plan_id = '9001-01-01'), date '2026-12-15',
          '10. 05/12: vence el 15/12/2026 tras rectificar');

-- ===== 09/12: se termina E2 =====
do $$ begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000e0901',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002' and not te.anulado),
    date '2026-12-09', null, (select u from y));
end $$;
insert into k values ('r', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000e0902',
  (select v from k where n='t'), date '2026-12-09', null, null, null, (select u from y)));
select is((select resultado || ' ' || fecha_renovacion from public.servicios where id = (select v from k where n='r')),
          'REALIZADO 2026-12-09', '11. 09/12: mantenimiento completo');
select is((select pendientes_entrega from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          2, '12. 09/12: dos equipos pendientes de entrega');
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-09') where plan_id = '9001-01-01'),
          'AL DÍA 2027-12-09', '13. 09/12: vence el 09/12/2027');

-- ===== 10/12: se entregan los equipos y se vincula el albarán del ERP =====
do $$ begin
  perform public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000e1001', (select v from k where n='t'), date '2026-12-10', null, (select u from y));
  perform public.fn_albaranes_importar('00000000-0000-0000-0000-0000000e1002',
    '[{"serie":"2","numero":"A-0001","fecha":"2026-12-10","cliente":"9001","plan_id":"9001-01-01","unidades":2,"conceptos":"Mantenimiento"}]'::jsonb,
    '00000000-0000-0000-0000-00000000ac03');
end $$;
select is((select p.servicio_id from public.v_albaranes_propuestas p join public.albaranes a on a.id = p.albaran_id where a.numero = 'A-0001'),
          (select v from k where n='r'), '14. 10/12: el albarán se propone para el mantenimiento registrado');
do $$ begin
  perform public.fn_albaran_vincular('00000000-0000-0000-0000-0000000e1003', (select id from public.albaranes where numero = 'A-0001'),
    (select v from k where n='r'), '00000000-0000-0000-0000-00000000ac03');
end $$;
select is((select entregados from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          2, '15. 10/12: equipos entregados');
select is((select count(*)::int from public.servicios where trabajo_id = (select v from k where n='t') and resultado = 'REALIZADO' and not anulado),
          1, '16. 10/12: un único mantenimiento completo');
select is((select a.servicio_id from public.albaranes a where a.numero = 'A-0001'), (select v from k where n='r'),
          '17. 10/12: con su albarán');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-10') where plan_id = '9001-01-01'), date '2027-12-09',
          '18. 10/12: vence el 09/12/2027');

-- ===== Variante sin cantidad («mantenimiento de equipos de ozono») =====
insert into k values ('s', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e2001', '9001-01-02', 'MANTENIMIENTO',
  'SIN_CANTIDAD', null, 'mantenimiento de equipos de ozono', '{}', (select u from y)));
insert into k values ('sp', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000e2002', (select v from k where n='s'),
  date '2026-12-03', false, null, 'falta un equipo', (select u from y)));
select is((select resultado || ' | ' || notas from public.servicios where id = (select v from k where n='sp')),
          'PARCIAL | falta un equipo', '19. variante 03/12: PARCIAL con nota «falta un equipo»');
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-03') where plan_id = '9001-01-02'),
          'PARCIAL — COMPLETAR 2026-12-15', '20. variante 03/12: vence el 15/12/2026');
do $$ begin
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000e2003', (select v from k where n='s'),
    date '2026-12-09', true, null, null, (select u from y));
end $$;
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-09') where plan_id = '9001-01-02'),
          'AL DÍA 2027-12-09', '21. variante 09/12: completo; mismo vencimiento que el caso A (09/12/2027)');
select is((select count(*)::int from public.servicios where trabajo_id = (select v from k where n='s') and not anulado),
          2, '22. variante: un parcial y un realizado');

select * from finish();
rollback;
