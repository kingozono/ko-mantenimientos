-- Encargo #34 · Conflictos oficina / móvil. Solo datos ficticios (cliente 9001).
-- Dentro de la prueba now() es fijo: la rectificación de la oficina se registra «ahora» y las
-- anotaciones del móvil llevan una hora del dispositivo anterior o posterior.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000ad01'), ('00000000-0000-0000-0000-00000000ad03');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-00000000ad01', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-00000000ad03', 'Oficina', 'administracion');

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select v, c.id, 12, 'IDENTIFICADOS' from public.centros c, (values ('9001-01-01'), ('9001-01-02')) as x(v);
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, v.m, v.s from public.centros c, (values ('CAP-600', 'A-001'), ('CAP-300', 'B-002'), ('CAP-600', 'C-003')) as v(m, s);

create temp table k (n text primary key, v bigint);
create temp table y (u uuid);
insert into y values ('00000000-0000-0000-0000-00000000ad01');

-- Apertura y recogida desde el móvil
insert into k values ('t', (public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0001', 'trabajo_abrir',
  jsonb_build_object('plan_id', '9001-01-01', 'tipo', 'MANTENIMIENTO', 'nivel_detalle', 'IDENTIFICADOS',
    'equipos', jsonb_build_array((select id from public.equipos where numero_serie = 'A-001'),
                                 (select id from public.equipos where numero_serie = 'B-002'))),
  now() - interval '3 hours', (select u from y)) ->> 'resultado')::bigint);
insert into k select 'e1', te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'A-001';
insert into k select 'e2', te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002';
select is(public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0002', 'trabajo_recoger',
            jsonb_build_object('trabajo_id', (select v from k where n='t'), 'fecha', '2026-12-02'),
            now() - interval '3 hours', (select u from y)) ->> 'estado',
          'APLICADA', '1. sin nada de por medio, la anotación del móvil se aplica');
select is((select ocurrido_en from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000f0002'),
          now() - interval '3 hours', '2. el evento guarda la hora del dispositivo');

-- Terminar E1 desde el móvil y reenviarlo (cola que reintenta)
select is(public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0003', 'trabajo_equipo_terminar',
            jsonb_build_object('trabajo_equipo_id', (select v from k where n='e1'), 'fecha', '2026-12-03'),
            now() - interval '2 hours', (select u from y)) ->> 'estado', 'APLICADA', '3. terminar E1 se aplica');
select is(public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0003', 'trabajo_equipo_terminar',
            jsonb_build_object('trabajo_equipo_id', (select v from k where n='e1'), 'fecha', '2026-12-03'),
            now() - interval '2 hours', (select u from y)) ->> 'estado', 'APLICADA', '4. reenviarlo no falla');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000f0003'), 1,
          '5. y no se repite');

-- ===== La oficina rectifica E1 mientras el técnico está sin cobertura =====
do $$ begin
  perform public.fn_rectificar('00000000-0000-0000-0000-0000000f0100', 'trabajo_equipos', (select v from k where n='e1'),
    'E1 no estaba terminado', 'EN_TALLER', '00000000-0000-0000-0000-00000000ad03');
end $$;
-- El técnico, sin cobertura desde hace una hora, había marcado E2 a la espera de pieza
insert into k values ('c', (public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0101', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_equipo_id', (select v from k where n='e2'), 'situacion', 'PARCIAL', 'nota', 'espera una pieza'),
  now() - interval '1 hour', (select u from y)) ->> 'conflicto_id')::bigint);
select ok((select v from k where n='c') is not null, '6. la anotación anterior a la rectificación abre un conflicto');
select is((select situacion from public.trabajo_equipos where id = (select v from k where n='e2')), 'RECOGIDO',
          '7. y no se aplica todavía');
select is((select motivo || ' | ' || operacion_movil || ' | ' || (datos_movil ->> 'situacion') || ' | ' || motivo_rectificacion
             from public.v_conflictos_abiertos where conflicto_id = (select v from k where n='c')),
          'RECTIFICADO | trabajo_equipo_situacion | PARCIAL | E1 no estaba terminado',
          '8. la oficina ve las dos actuaciones');
-- #362 (P1-03): el reenvío es el MISMO contenido (con otro contenido, la misma clave se rechaza: prueba 062).
select is(public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0101', 'trabajo_equipo_situacion',
            jsonb_build_object('trabajo_equipo_id', (select v from k where n='e2'), 'situacion', 'PARCIAL', 'nota', 'espera una pieza'),
            now() - interval '1 hour', (select u from y)),
          jsonb_build_object('estado', 'CONFLICTO', 'resultado', null, 'conflicto_id', (select v from k where n='c')),
          '9. reenviarla devuelve el mismo conflicto');
select is((select count(*)::int from public.conflictos), 1, '10. sin duplicar el conflicto');

-- Una anotación hecha después de la rectificación se aplica con normalidad
select is(public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0102', 'trabajo_equipo_situacion',
            jsonb_build_object('trabajo_equipo_id', (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
                                                     where e.numero_serie = 'A-001' and not te.anulado),
                               'situacion', 'PARCIAL', 'nota', 'falta una pieza'),
            now() + interval '1 minute', (select u from y)) ->> 'estado',
          'APLICADA', '11. lo hecho después de la rectificación no es conflicto');

-- ===== Decide la oficina =====
select throws_ok($$ select public.fn_conflicto_resolver('00000000-0000-0000-0000-0000000f0200', (select v from k where n='c'),
  'APLICAR', 'Lo aplico', '00000000-0000-0000-0000-00000000ad01') $$,
  'P0001', 'Solo administración resuelve conflictos', '12. el técnico no resuelve conflictos');
select throws_ok($$ select public.fn_conflicto_resolver('00000000-0000-0000-0000-0000000f0201', (select v from k where n='c'),
  'APLICAR', ' ', '00000000-0000-0000-0000-00000000ad03') $$,
  'P0001', 'Resolver un conflicto necesita una explicación', '13. resolver exige explicación');
do $$ begin
  perform public.fn_conflicto_resolver('00000000-0000-0000-0000-0000000f0202', (select v from k where n='c'),
    'APLICAR', 'La pieza sigue pendiente: vale lo del técnico', '00000000-0000-0000-0000-00000000ad03');
end $$;
select is((select situacion from public.trabajo_equipos where id = (select v from k where n='e2')), 'PARCIAL',
          '14. APLICAR: la anotación del técnico se aplica ahora');
select is((select estado || ' | ' || resolucion from public.conflictos where id = (select v from k where n='c')),
          'RESUELTO | APLICAR: La pieza sigue pendiente: vale lo del técnico', '15. el conflicto queda resuelto con su explicación');
select is((select count(*)::int from public.v_conflictos_abiertos), 0, '16. y desaparece del aviso');

-- ===== Trabajo cerrado por la oficina mientras tanto: DESCARTAR =====
insert into k values ('t2', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000f0300', '9001-01-02', 'REPARACION',
  'SIN_CANTIDAD', null, 'reparación', '{}', (select u from y)));
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select v from k where n='t2');
insert into k values ('c2', (public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0301', 'trabajo_registrar_resultado',
  jsonb_build_object('trabajo_id', (select v from k where n='t2'), 'fecha', '2026-12-04', 'completo', true),
  now() - interval '1 hour', (select u from y)) ->> 'conflicto_id')::bigint);
select is((select motivo from public.v_conflictos_abiertos where conflicto_id = (select v from k where n='c2')), 'CERRADO',
          '17. una anotación anterior al cierre de la oficina también es conflicto');
do $$ begin
  perform public.fn_conflicto_resolver('00000000-0000-0000-0000-0000000f0302', (select v from k where n='c2'),
    'DESCARTAR', 'Ya se registró por otra vía', '00000000-0000-0000-0000-00000000ad03');
end $$;
select is((select count(*)::int from public.servicios where trabajo_id = (select v from k where n='t2')), 0,
          '18. DESCARTAR: no se aplica nada');

-- ===== P1 de Codex: conflicto sobre el mismo equipo rectificado → se aplica a su fila vigente =====
-- E2 (ya en PARCIAL) lo rectifica la oficina; el técnico lo había terminado una hora antes
do $$ begin
  perform public.fn_rectificar('00000000-0000-0000-0000-0000000f0500', 'trabajo_equipos', (select v from k where n='e2'),
    'Revisión de la oficina', 'EN_TALLER', '00000000-0000-0000-0000-00000000ad03');
end $$;
insert into k values ('c3', (public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0501', 'trabajo_equipo_terminar',
  jsonb_build_object('trabajo_equipo_id', (select v from k where n='e2'), 'fecha', '2026-12-05'),
  now() - interval '1 hour', (select u from y)) ->> 'conflicto_id')::bigint);
do $$ begin
  perform public.fn_conflicto_resolver('00000000-0000-0000-0000-0000000f0502', (select v from k where n='c3'),
    'APLICAR', 'El técnico sí lo terminó', '00000000-0000-0000-0000-00000000ad03');
end $$;
select is((select te.situacion || ' ' || te.terminado_en from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
            where e.numero_serie = 'B-002' and not te.anulado),
          'TERMINADO 2026-12-05', '21. APLICAR sobre un equipo rectificado termina su fila vigente');

-- ===== P1 de Codex: APLICAR sobre un trabajo que la oficina cerró =====
insert into k values ('t3', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000f0600', '9001-01-02', 'MANTENIMIENTO',
  'SIN_CANTIDAD', null, 'mantenimiento', '{}', (select u from y)));
update public.trabajos set estado = 'CERRADO', cerrado_en = now(), cerrado_por = '00000000-0000-0000-0000-00000000ad03'
 where id = (select v from k where n='t3');
insert into k values ('c4', (public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0601', 'trabajo_registrar_resultado',
  jsonb_build_object('trabajo_id', (select v from k where n='t3'), 'fecha', '2026-12-06', 'completo', true),
  now() - interval '1 hour', (select u from y)) ->> 'conflicto_id')::bigint);
do $$ begin
  perform public.fn_conflicto_resolver('00000000-0000-0000-0000-0000000f0602', (select v from k where n='c4'),
    'APLICAR', 'El resultado del técnico es correcto', '00000000-0000-0000-0000-00000000ad03');
end $$;
select is((select resultado from public.servicios where trabajo_id = (select v from k where n='t3') and not anulado),
          'REALIZADO', '22. APLICAR sobre un trabajo cerrado registra la anotación');
select is((select estado || ' ' || (cerrado_en = now()) || ' ' || cerrado_por from public.trabajos where id = (select v from k where n='t3')),
          'CERRADO true 00000000-0000-0000-0000-00000000ad03', '23. y el trabajo vuelve a quedar cerrado con su cierre original');
select is((select (datos ->> 'reabierto_para_aplicar') from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000f0602'),
          'true', '24. el historial anota que se reabrió solo para aplicar');

select throws_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-0000000f0400', 'borrar_todo', '{}', now()) $$,
  'P0001', 'Operación del móvil desconocida: borrar_todo', '19. solo se aceptan operaciones conocidas');

select ok(not has_function_privilege('anon', 'public.fn_movil_enviar(uuid, text, jsonb, timestamptz, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.fn_conflicto_resolver(uuid, bigint, text, text, uuid, text)', 'execute')
          and not has_table_privilege('anon', 'public.v_conflictos_abiertos', 'select')
          and has_function_privilege('authenticated', 'public.fn_movil_enviar(uuid, text, jsonb, timestamptz, uuid)', 'execute'),
          '20. la app usa la puerta del móvil y el aviso; anon no');

select * from finish();
rollback;
