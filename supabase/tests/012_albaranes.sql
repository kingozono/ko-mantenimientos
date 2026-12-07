-- Encargo #14 · Albaranes del ERP: vinculación (maestro §5). Solo datos ficticios (cliente 9001).
begin;
-- Fechas fijas de diciembre de 2026: «hoy» para la fecha de entrega (#247).
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(36);

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000ab01'), ('00000000-0000-0000-0000-00000000ab03');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-00000000ab01', 'Técnico uno', 'tecnico'),
  ('00000000-0000-0000-0000-00000000ab03', 'Oficina', 'administracion');

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select v, c.id, 12, 'IDENTIFICADOS' from public.centros c, (values ('9001-01-01'), ('9001-01-02'), ('9001-01-03')) as x(v);
insert into public.servicios (plan_id, tipo, resultado, fecha)
select id, 'MANTENIMIENTO', 'REALIZADO', date '2025-12-15' from public.planes;
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'CAP-600', 'A-001' from public.centros;

create temp table k (n text primary key, v bigint);

-- ===== Trabajo del plan 9001-01-01: recogida 02/12, terminado 09/12, entregado 10/12 =====
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000d0001', '9001-01-01', 'MANTENIMIENTO',
  'IDENTIFICADOS', null, null, array[(select id from public.equipos where numero_serie = 'A-001')]));
do $$ begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000d0002', (select v from k where n='t'), date '2026-12-02');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000d0003',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='t')), date '2026-12-09');
end $$;
insert into k values ('s', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000d0004',
  (select v from k where n='t'), date '2026-12-09'));
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000d0005', (select v from k where n='t'), date '2026-12-08') $$,
  'P0001', 'No se puede entregar antes de terminar', '1. no se entrega antes de terminar');
select is(public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000d0006', (select v from k where n='t'), date '2026-12-10'),
          1, '2. 10/12: se entrega el equipo terminado');
select is((select desde || ' ' || entrega || ' ' || hasta from public.v_trabajos_ventana_albaran where trabajo_id = (select v from k where n='t')),
          '2026-12-02 2026-12-10 2027-01-09', '3. ventana de propuesta: de la recogida a 30 días después de la entrega');

-- ===== Importar =====
create temp table lote as select '[
  {"serie":"2","numero":"A-0001","fecha":"2026-12-10","cliente":"9001","plan_id":"9001-01-01","unidades":1,"importe":10,"conceptos":"Mantenimiento"},
  {"serie":"2","numero":"A-0002","fecha":"2027-01-20","cliente":"9001","plan_id":"9001-01-01","unidades":1,"importe":10,"conceptos":"Mantenimiento"},
  {"serie":"2","numero":"A-0003","fecha":"2026-12-20","cliente":"9001","plan_id":"9001-01-02","unidades":1,"importe":10,"conceptos":"Mantenimiento"},
  {"serie":"1","numero":"B-0001","fecha":"2026-12-11","cliente":"9001","plan_id":"9001-01-01","unidades":1,"importe":10,"conceptos":"Otra serie"},
  {"serie":"2","numero":"A-0004","fecha":"2026-12-12","cliente":"9001","plan_id":"9001-99-99","unidades":1,"importe":10,"conceptos":"Plan desconocido"},
  {"serie":"2","numero":"A-0005","fecha":"2026-12-15","cliente":"9001","plan_id":"9001-01-01","unidades":1,"importe":10,"conceptos":"Mantenimiento"}
]'::jsonb as j;

select throws_ok($$ select public.fn_albaranes_importar('00000000-0000-0000-0000-0000000d0100', (select j from lote),
  '00000000-0000-0000-0000-00000000ab01') $$, 'P0001', 'Solo administración importa albaranes', '4. un técnico no importa');
select is(public.fn_albaranes_importar('00000000-0000-0000-0000-0000000d0101', (select j from lote), '00000000-0000-0000-0000-00000000ab03'),
          '{"nuevos": 6, "repetidos": 0, "sin_plan": 1}'::jsonb, '5. primera importación: 6 nuevos, 1 sin plan');
create temp table antes as select md5(string_agg(a::text, '|' order by a.id)) as h from public.albaranes a;
select is(public.fn_albaranes_importar('00000000-0000-0000-0000-0000000d0102', (select j from lote), '00000000-0000-0000-0000-00000000ab03'),
          '{"nuevos": 0, "repetidos": 6, "sin_plan": 0}'::jsonb, '6. reimportar el mismo fichero: 0 nuevos');
select is((select md5(string_agg(a::text, '|' order by a.id)) from public.albaranes a), (select h from antes),
          '7. reimportar: cero cambios en los albaranes');
select is(public.fn_albaranes_importar('00000000-0000-0000-0000-0000000d0101', (select j from lote), '00000000-0000-0000-0000-00000000ab03'),
          '{"nuevos": 6, "repetidos": 0, "sin_plan": 1}'::jsonb, '8. repetir la misma clave devuelve el mismo resultado');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-20') where plan_id = '9001-01-01'), date '2027-12-09',
          '9. importar no mueve el vencimiento (09/12/2027)');

-- ===== Propuestas =====
select is((select string_agg(a.numero, ',' order by a.numero) from public.v_albaranes_propuestas p join public.albaranes a on a.id = p.albaran_id),
          'A-0001,A-0005', '10. se proponen los de serie 2 del plan dentro de la ventana (no A-0002, ni otra serie, ni otro plan)');
select is((select p.servicio_id from public.v_albaranes_propuestas p join public.albaranes a on a.id = p.albaran_id where a.numero = 'A-0001'),
          (select v from k where n='s'), '11. A-0001 se propone para el servicio ya registrado');

-- ===== Vincular =====
select throws_ok($$ select public.fn_albaran_vincular('00000000-0000-0000-0000-0000000d0200',
  (select id from public.albaranes where numero = 'A-0001'), (select v from k where n='s'), '00000000-0000-0000-0000-00000000ab01') $$,
  'P0001', 'Solo administración vincula albaranes', '12. un técnico no vincula');
do $$ begin
  perform public.fn_albaran_vincular('00000000-0000-0000-0000-0000000d0201',
    (select id from public.albaranes where numero = 'A-0001'), (select v from k where n='s'), '00000000-0000-0000-0000-00000000ab03');
end $$;
select is((select vinculo_manual::text || ' ' || coalesce(dias_retraso::text, '-') from public.albaranes where numero = 'A-0001'),
          'false -', '13. A-0001 queda vinculado como propuesta (no manual)');
select is((select count(*)::int from public.servicios where plan_id = '9001-01-01' and not anulado), 2,
          '14. vincular no crea otro servicio');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-20') where plan_id = '9001-01-01'), date '2027-12-09',
          '15. vincular no mueve el vencimiento');
select throws_ok($$ select public.fn_albaran_vincular('00000000-0000-0000-0000-0000000d0202',
  (select id from public.albaranes where numero = 'A-0001'), (select v from k where n='s')) $$,
  'P0001', null, '16. un albarán ya vinculado no se vuelve a vincular');

-- Fuera de plazo: 20/01/2027, 41 días después de la entrega → manual (no un servicio nuevo)
select throws_ok($$ select public.fn_albaran_sin_servicio('00000000-0000-0000-0000-0000000d0199',
  (select id from public.albaranes where numero = 'A-0002')) $$,
  'P0001', 'Hay un servicio del plan que puede explicarlo: vincúlalo a mano',
  '25. un albarán tardío no crea un mantenimiento nuevo (P1 de Codex)');
select throws_ok($$ select public.fn_albaran_sin_servicio('00000000-0000-0000-0000-0000000d0198',
  (select id from public.albaranes where numero = 'A-0002'), 'MANTENIMIENTO', null, true) $$,
  'P0001', 'Para crear otro servicio pese a haber uno que puede explicarlo, indica el motivo en la nota',
  '28. crear otro pese al servicio existente exige confirmación con nota');
do $$ begin
  perform public.fn_albaran_vincular('00000000-0000-0000-0000-0000000d0203',
    (select id from public.albaranes where numero = 'A-0002'), (select v from k where n='s'), '00000000-0000-0000-0000-00000000ab03');
end $$;
select is((select vinculo_manual::text || ' ' || dias_retraso from public.albaranes where numero = 'A-0002'),
          'true 41', '17. A-0002 fuera de plazo: vínculo manual con 41 días de retraso');
select is((select (datos ->> 'manual') || ' ' || (datos ->> 'dias_retraso') || ' ' || autor
             from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000d0203'),
          'true 41 00000000-0000-0000-0000-00000000ab03', '18. el vínculo manual queda en el historial con autor y retraso');
select is((select vencimiento from public.fn_vencimientos(date '2027-01-20') where plan_id = '9001-01-01'), date '2027-12-09',
          '19. el vínculo tardío no renueva otra vez');
select throws_ok($$ select public.fn_albaran_vincular('00000000-0000-0000-0000-0000000d0204',
  (select id from public.albaranes where numero = 'A-0003'), (select v from k where n='s')) $$,
  'P0001', null, '20. no se vincula un albarán al servicio de otro plan');

-- ===== Sin servicio que lo explique =====
select throws_ok($$ select public.fn_albaran_sin_servicio('00000000-0000-0000-0000-0000000d0300',
  (select id from public.albaranes where numero = 'A-0005')) $$,
  'P0001', 'Hay un servicio que explica este albarán: vincúlalo en lugar de crear otro',
  '21. con un servicio propuesto no se crea otro');
insert into k values ('x', public.fn_albaran_sin_servicio('00000000-0000-0000-0000-0000000d0301',
  (select id from public.albaranes where numero = 'A-0003'), 'MANTENIMIENTO', 'Hecho fuera de la app'));
select is((select resultado || ' ' || origen || ' ' || revisar from public.servicios where id = (select v from k where n='x')),
          'REALIZADO EXTERNO_REVISAR true', '22. A-0003 sin servicio: servicio nuevo marcado para revisión');
select is((select servicio_id from public.albaranes where numero = 'A-0003'), (select v from k where n='x'),
          '23. y el albarán queda unido a ese servicio');

-- ===== Trabajo sin cantidad en el centro: la ventana se cierra con el REALIZADO (P1 de Codex) =====
insert into k values ('sc', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000d0400', '9001-01-03', 'MANTENIMIENTO',
  'SIN_CANTIDAD', null, 'mantenimiento de equipos de ozono'));
update public.trabajos set donde_se_hace = 'CENTRO' where id = (select v from k where n='sc');
select is((select hasta from public.v_trabajos_ventana_albaran where trabajo_id = (select v from k where n='sc')), null::date,
          '26. sin cantidad y sin resultado: la ventana sigue abierta');
do $$ begin
  perform public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000d0401', (select v from k where n='sc'),
    date '2026-12-07', true);
end $$;
select is((select entrega || ' ' || hasta from public.v_trabajos_ventana_albaran where trabajo_id = (select v from k where n='sc')),
          '2026-12-07 2027-01-06', '27. sin cantidad y completo el 07/12: la ventana acaba el 06/01/2027');

-- Periodicidad confirmada de 6 meses (la del cálculo oficial): un albarán 7 meses después ya es de otro periodo
update public.servicios set periodicidad_confirmada = 6 where id = (select v from k where n='s');
do $$ begin
  perform public.fn_albaranes_importar('00000000-0000-0000-0000-0000000d0500',
    '[{"serie":"2","numero":"A-0006","fecha":"2027-07-15","cliente":"9001","plan_id":"9001-01-01","conceptos":"Mantenimiento externo"}]'::jsonb);
end $$;
select lives_ok($$ select public.fn_albaran_sin_servicio('00000000-0000-0000-0000-0000000d0501',
  (select id from public.albaranes where numero = 'A-0006'), 'MANTENIMIENTO', 'Hecho por otro técnico') $$,
  '29. con periodicidad confirmada de 6 meses, el albarán del 15/07/2027 entra como servicio nuevo (P0 de Codex)');

-- ===== Albarán importado sin plan: la oficina le asigna uno y después crea el servicio (P1 de Codex) =====
select throws_ok($$ select public.fn_albaran_asignar_plan('00000000-0000-0000-0000-0000000d0600',
  (select id from public.albaranes where numero = 'A-0004'), '9001-01-02', 'Su Ref. mal escrita', '00000000-0000-0000-0000-00000000ab01') $$,
  'P0001', 'Solo administración asigna planes a albaranes', '30. un técnico no asigna planes a albaranes');
do $$ begin
  perform public.fn_albaran_asignar_plan('00000000-0000-0000-0000-0000000d0601',
    (select id from public.albaranes where numero = 'A-0004'), '9001-01-02', 'Su Ref. mal escrita', '00000000-0000-0000-0000-00000000ab03');
end $$;
select is((select a.plan_id || ' | ' || (e.datos ->> 'motivo') from public.albaranes a, public.eventos e
            where a.numero = 'A-0004' and e.clave_operacion = '00000000-0000-0000-0000-0000000d0601'),
          '9001-01-02 | Su Ref. mal escrita', '31. la oficina asigna el plan, con motivo en el historial');
select throws_ok($$ select public.fn_albaran_asignar_plan('00000000-0000-0000-0000-0000000d0601',
  (select id from public.albaranes where numero = 'A-0003'), '9001-01-02', 'Otro albarán', '00000000-0000-0000-0000-00000000ab03') $$,
  'P0001', 'La clave 00000000-0000-0000-0000-0000000d0601 ya se usó con otros datos', '33. la misma clave con otro albarán: error, no un falso éxito');
select throws_ok($$ select public.fn_albaran_asignar_plan('00000000-0000-0000-0000-0000000d0601',
  (select id from public.albaranes where numero = 'A-0004'), '9001-01-01', 'Otro plan', '00000000-0000-0000-0000-00000000ab03') $$,
  'P0001', 'La clave 00000000-0000-0000-0000-0000000d0601 ya se usó con otros datos', '34. la misma clave con otro plan: error');
select is(public.fn_albaran_asignar_plan('00000000-0000-0000-0000-0000000d0601',
  (select id from public.albaranes where numero = 'A-0004'), '9001-01-02', 'Su Ref. mal escrita', '00000000-0000-0000-0000-00000000ab03'),
  (select id from public.albaranes where numero = 'A-0004'), '35. el reintento idéntico devuelve lo mismo');
select throws_ok($$ select public.fn_albaran_vincular('00000000-0000-0000-0000-0000000d0201',
  (select id from public.albaranes where numero = 'A-0005'), (select v from k where n='s'), '00000000-0000-0000-0000-00000000ab03') $$,
  'P0001', 'La clave 00000000-0000-0000-0000-0000000d0201 ya se usó con otros datos', '36. vincular: la misma clave con otro albarán: error');
select lives_ok($$ select public.fn_albaran_sin_servicio('00000000-0000-0000-0000-0000000d0602',
  (select id from public.albaranes where numero = 'A-0004'), 'MANTENIMIENTO', 'Hecho fuera de la app') $$,
  '32. y después ya puede crear el servicio para revisión');

-- Permisos
select ok(not has_function_privilege('anon', 'public.fn_albaranes_importar(uuid, jsonb, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_albaran_vincular(uuid, bigint, bigint, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_albaran_sin_servicio(uuid, bigint, text, text, boolean, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text)', 'execute')
          and not has_table_privilege('anon', 'public.v_albaranes_propuestas', 'select')
          and has_function_privilege('authenticated', 'public.fn_albaran_vincular(uuid, bigint, bigint, uuid, text)', 'execute')
          and has_table_privilege('authenticated', 'public.v_albaranes_propuestas', 'select'),
          '24. la app usa albaranes y propuestas; anon no');

select * from finish();
rollback;
