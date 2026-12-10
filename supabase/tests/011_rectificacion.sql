-- Encargo #13 · Rectificación (maestro §5). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- Usuarios ficticios: dos técnicos y administración
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000aa01'),
  ('00000000-0000-0000-0000-00000000aa02'),
  ('00000000-0000-0000-0000-00000000aa03');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-00000000aa01', 'Técnico uno', 'tecnico'),
  ('00000000-0000-0000-0000-00000000aa02', 'Técnico dos', 'tecnico'),
  ('00000000-0000-0000-0000-00000000aa03', 'Oficina', 'administracion');

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select v, c.id, 12, 'IDENTIFICADOS' from public.centros c, (values ('9001-01-01'), ('9001-01-02'), ('9001-01-03')) as x(v);
insert into public.servicios (plan_id, tipo, resultado, fecha)
select id, 'MANTENIMIENTO', 'REALIZADO', date '2025-12-15' from public.planes;
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, v.m, v.s from public.centros c,
  (values ('CAP-600', 'A-001'), ('CAP-300', 'B-002'), ('CAP-600', 'R-001'),
          ('CAP-600', 'M-001'), ('CAP-600', 'M-002'), ('CAP-600', 'M-003')) as v(m, s);

create temp table k (n text primary key, v bigint);
create temp table y (u uuid);
insert into y values ('00000000-0000-0000-0000-00000000aa01');

-- ===== Caso A hasta el error del 05/12 (técnico uno) =====
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000c0001', '9001-01-01', 'MANTENIMIENTO',
  'IDENTIFICADOS', null, null,
  array[(select id from public.equipos where numero_serie = 'A-001'), (select id from public.equipos where numero_serie = 'B-002')],
  '00000000-0000-0000-0000-00000000aa01'));
insert into k select 'e1', te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'A-001';
insert into k select 'e2', te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002';
do $$ declare u uuid := (select u from y); begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000c0002', (select v from k where n='t'), date '2026-12-02', u);
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000c0003', (select v from k where n='e1'), date '2026-12-03', null, u);
  perform public.fn_trabajo_equipo_situacion('00000000-0000-0000-0000-0000000c0004', (select v from k where n='e2'), 'PARCIAL', 'espera una pieza', u);
end $$;
insert into k values ('p', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000c0005',
  (select v from k where n='t'), date '2026-12-03', null, null, null, '00000000-0000-0000-0000-00000000aa01'));
-- 05/12: marca E2 como terminado por error y registra
do $$ declare u uuid := (select u from y); begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000c0006', (select v from k where n='e2'), date '2026-12-05', null, u);
end $$;
insert into k values ('r', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000c0007',
  (select v from k where n='t'), date '2026-12-05', null, null, null, '00000000-0000-0000-0000-00000000aa01'));
select is((select vencimiento from public.fn_vencimientos(date '2026-12-05') where plan_id = '9001-01-01'), date '2027-12-05',
          '1. antes de rectificar, el error renovaba el plan (05/12/2027)');

-- ===== Reglas de la rectificación =====
select throws_ok($$ select public.fn_rectificar('00000000-0000-0000-0000-0000000c0101', 'trabajo_equipos',
  (select v from k where n='e2'), '  ', 'PARCIAL', '00000000-0000-0000-0000-00000000aa01') $$,
  'P0001', 'La rectificación necesita un motivo', '2. sin motivo no se rectifica');
select throws_ok($$ select public.fn_rectificar('00000000-0000-0000-0000-0000000c0102', 'trabajo_equipos',
  (select v from k where n='e2'), 'No es mío', 'PARCIAL', '00000000-0000-0000-0000-00000000aa02') $$,
  'P0001', 'Solo puedes rectificar tus registros mientras el trabajo está abierto',
  '3. un técnico no rectifica registros de otro');
select throws_ok($$ select public.fn_rectificar('00000000-0000-0000-0000-0000000c0103', 'planes', 1, 'x') $$,
  'P0001', null, '4. solo se rectifican servicios y filas de equipos');

-- ===== 05/12: el técnico uno rectifica su error =====
insert into k values ('x', public.fn_rectificar('00000000-0000-0000-0000-0000000c0104', 'trabajo_equipos',
  (select v from k where n='e2'), 'Marcado como terminado por error', 'PARCIAL', '00000000-0000-0000-0000-00000000aa01'));
select is((select anulado from public.trabajo_equipos where id = (select v from k where n='e2')), true,
          '5. la fila errónea queda anulada, no borrada');
select is((select te.situacion || ' ' || coalesce(te.terminado_en::text, '-') from public.trabajo_equipos te
            join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002' and not te.anulado),
          'PARCIAL -', '6. E2 vuelve a pendiente (espera la pieza)');
select is((select anulado from public.servicios where id = (select v from k where n='r')), true,
          '7. el REALIZADO del error queda anulado');
select is((select string_agg(id::text, ',') from public.servicios
            where trabajo_id = (select v from k where n='t') and resultado = 'PARCIAL' and not anulado),
          (select v from k where n='p')::text, '8. se recupera el parcial del 03/12: uno solo, el mismo');
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-05') where plan_id = '9001-01-01'),
          'PARCIAL — COMPLETAR 2026-12-15', '9. 05/12 tras rectificar: PARCIAL — COMPLETAR y vence el 15/12/2026');
select is((select motivo || ' | ' || autor_nombre || ' | ' || (original ->> 'terminado_en')
             from public.v_rectificaciones where id = (select v from k where n='x')),
          'Marcado como terminado por error | Técnico uno | 2026-12-05',
          '10. se ven el original, el autor y el motivo');
select ok((select creado_en is not null from public.v_rectificaciones where id = (select v from k where n='x')),
          '11. y la fecha de la rectificación');
select is((select count(*)::int from public.rectificaciones), 2,
          '12. quedan dos rectificaciones: la fila y, como consecuencia, el servicio');
select is(public.fn_rectificar('00000000-0000-0000-0000-0000000c0104', 'trabajo_equipos',
  (select v from k where n='e2'), 'Marcado como terminado por error', 'PARCIAL', '00000000-0000-0000-0000-00000000aa01'),
  (select v from k where n='x'), '13. repetir la misma clave no repite la rectificación');

-- ===== 09/12: se termina E2 de verdad =====
do $$ declare u uuid := (select u from y); begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000c0201',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002' and not te.anulado),
    date '2026-12-09', null, u);
end $$;
insert into k values ('r2', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000c0202',
  (select v from k where n='t'), date '2026-12-09', null, null, null, '00000000-0000-0000-0000-00000000aa01'));
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-09') where plan_id = '9001-01-01'),
          'AL DÍA 2027-12-09', '14. 09/12: completo; vence el 09/12/2027');
select is((select count(*)::int from public.servicios where trabajo_id = (select v from k where n='t') and resultado = 'REALIZADO' and not anulado),
          1, '15. un único REALIZADO vigente');

-- ===== Trabajo cerrado: el técnico ya no rectifica; administración sí =====
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select v from k where n='t');
select throws_ok($$ select public.fn_rectificar('00000000-0000-0000-0000-0000000c0301', 'servicios',
  (select v from k where n='r2'), 'Me equivoqué', null, '00000000-0000-0000-0000-00000000aa01') $$,
  'P0001', 'Solo puedes rectificar tus registros mientras el trabajo está abierto',
  '16. con el trabajo cerrado, el técnico no rectifica ni sus registros');
do $$ begin
  perform public.fn_rectificar('00000000-0000-0000-0000-0000000c0302', 'servicios', (select v from k where n='r2'),
    'El mantenimiento no se llegó a completar', null, '00000000-0000-0000-0000-00000000aa03');
end $$;
select is((select vencimiento from public.fn_vencimientos(date '2026-12-10') where plan_id = '9001-01-01'), date '2026-12-15',
          '17. administración anula el REALIZADO y vuelve el vencimiento anterior (15/12/2026)');

-- ===== Con sesión manda el usuario de la sesión, no p_autor =====
insert into k values ('t2', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000c0401', '9001-01-02', 'REPARACION',
  'IDENTIFICADOS', null, null, array[(select id from public.equipos where numero_serie = 'R-001')],
  '00000000-0000-0000-0000-00000000aa01'));
do $$ declare u uuid := (select u from y); begin
  -- 10/12/2026: en un trabajo de taller, el equipo se recoge antes de terminarlo.
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000c0409', (select v from k where n='t2'), date '2026-12-04', u);
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000c0402',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='t2')), date '2026-12-04', null, u);
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000aa02","role":"authenticated"}', true);
select throws_ok($$ select public.fn_rectificar('00000000-0000-0000-0000-0000000c0403', 'trabajo_equipos',
  (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='t2') and not anulado), 'Suplantación',
  'EN_TALLER', '00000000-0000-0000-0000-00000000aa01') $$,
  'P0001', 'Solo puedes rectificar tus registros mientras el trabajo está abierto',
  '18. con sesión del técnico dos, indicar como autor al técnico uno no sirve');
select set_config('request.jwt.claims', '', true);

-- ===== Sin parcial previo: al dejar de estar completo se crea uno =====
insert into k values ('t3', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000c0501', '9001-01-03', 'MANTENIMIENTO',
  'IDENTIFICADOS', null, null,
  array[(select id from public.equipos where numero_serie = 'M-001'), (select id from public.equipos where numero_serie = 'M-002'),
        (select id from public.equipos where numero_serie = 'M-003')]));
do $$ begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000c0509', (select v from k where n='t3'), date '2026-12-04');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000c0502',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'M-001'), date '2026-12-04');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000c0503',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'M-002'), date '2026-12-05');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000c0504',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'M-003'), date '2026-12-06');
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000c0505', (select v from k where n='t3'), date '2026-12-06');
end $$;
select is((select vencimiento from public.fn_vencimientos(date '2026-12-06') where plan_id = '9001-01-03'), date '2027-12-06',
          '19. tres equipos terminados: vence el 06/12/2027');

-- Sigue completo con otra fecha. Las operaciones no dejan más terminados que alcance (un identificado
-- solo se quita rectificando), así que el estado se prepara a mano: alcance 2 con 3 terminados.
insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, motivo)
values ((select v from k where n='t3'), 'AJUSTE', 'IDENTIFICADOS', 2, 'Preparación de la prueba');
do $$ begin
  perform public.fn_rectificar('00000000-0000-0000-0000-0000000c0507', 'trabajo_equipos',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'M-003' and not te.anulado),
    'No se terminó el 06/12', 'EN_TALLER');
end $$;
select is((select resultado || ' ' || fecha_renovacion from public.servicios
            where trabajo_id = (select v from k where n='t3') and not anulado),
          'REALIZADO 2026-12-05', '20. sigue completo: el REALIZADO se sustituye con la nueva fecha (05/12)');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-06') where plan_id = '9001-01-03'), date '2027-12-05',
          '21. y el plan vence el 05/12/2027');
select ok((select sustituto_id is not null from public.rectificaciones
            where tabla = 'servicios' and registro_id = (select id from public.servicios
              where trabajo_id = (select v from k where n='t3') and anulado and resultado = 'REALIZADO')),
          '22. la rectificación del servicio apunta a su sustituto');

-- Deja de estar completo: se anula el REALIZADO y se crea el parcial que no existía
do $$ begin
  perform public.fn_rectificar('00000000-0000-0000-0000-0000000c0508', 'trabajo_equipos',
    (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'M-002' and not te.anulado),
    'Tampoco se terminó el 05/12', 'EN_TALLER');
end $$;
select is((select string_agg(resultado || ' ' || fecha, ',') from public.servicios
            where trabajo_id = (select v from k where n='t3') and not anulado),
          'PARCIAL 2026-12-04', '23. sin parcial previo: queda un PARCIAL con el último terminado (04/12)');

-- Permisos
select ok(has_function_privilege('authenticated', 'public.fn_rectificar(uuid, text, bigint, text, text, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_rectificar(uuid, text, bigint, text, text, uuid, text)', 'execute')
          and not has_table_privilege('anon', 'public.v_rectificaciones', 'select'),
          '24. la app puede rectificar y ver el historial; anon no');

select * from finish();
rollback;
