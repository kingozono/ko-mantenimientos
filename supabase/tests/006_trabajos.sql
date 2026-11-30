-- Encargo #10 · Trabajos, alcance y equipos. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, descripcion_equipos)
select '9001-01-04', id, 12, 'MIXTO', 3, '3 generadores de ozono' from public.centros;
insert into public.planes (id, centro_id, periodicidad_meses)
select v, id, 12 from public.centros, (values ('9001-01-60'), ('9001-01-61')) as x(v);

-- ===== Caso B: 3 previstos, 1 identificado =====
create temp table k (n text primary key, v bigint);

-- 02/12: se abre el trabajo con 3 previstos, se recogen, se identifica E3
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000b001',
  '9001-01-04', 'MANTENIMIENTO', 'MIXTO', 3, '3 generadores de ozono'));
select is((select alcance_vigente from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          3, '1. alcance inicial: 3');
select is(public.fn_trabajo_recoger('00000000-0000-0000-0000-00000000b002', (select v from k where n='t'), date '2026-12-02'),
          1, '2. recoger: el bloque de 3 pasa a recogido');
insert into k values ('e3', public.fn_trabajo_identificar('00000000-0000-0000-0000-00000000b003',
  (select v from k where n='t'), 'CAP-600', 'C-003'));
select is((select identificados || '+' || sin_identificar from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          '1+2', '3. tras identificar E3: 1 identificado y 2 sin identificar');
select is((select situacion from public.trabajo_equipos where equipo_id = (select v from k where n='e3')),
          'RECOGIDO', '4. E3 hereda la situación del bloque (recogido)');
select ok(exists (select 1 from public.plan_equipos where plan_id = '9001-01-04' and equipo_id = (select v from k where n='e3')),
          '5. E3 queda dado de alta en el plan');

-- 03/12: se termina E3 → parcial, quedan 2
do $$ begin perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-00000000b004',
  (select id from public.trabajo_equipos where equipo_id = (select v from k where n='e3')), date '2026-12-03'); end $$;
select is((select terminados || '/' || pendientes || '/' || completo from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          '1/2/false', '6. 03/12: 1 terminado, quedan 2, no completo');

-- 04/12: se terminan los 2 restantes, sin identificar
do $$ begin perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-00000000b005',
  (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='t') and equipo_id is null and not anulado),
  date '2026-12-04'); end $$;
select is((select completo from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          true, '7. 04/12: completo');
select is((select fecha_ultimo_terminado from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          date '2026-12-04', '8. la fecha que renueva es la del último equipo terminado (04/12)');

-- 05/12: el cliente solo tenía 2 → ajuste 3 → 2 con motivo
select throws_ok($$ select public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-00000000b006',
  (select v from k where n='t'), 2, '  ') $$, 'P0001', 'El ajuste de alcance necesita un motivo',
  '9. un ajuste sin motivo se rechaza');
do $$ begin perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-00000000b007',
  (select v from k where n='t'), 2, 'El cliente solo tenía 2 equipos'); end $$;
select is((select alcance_vigente || '/' || terminados || '/' || completo from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          '2/2/true', '10. 05/12: alcance 2, terminados 2, sigue completo');
select is((select fecha_ultimo_terminado from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          date '2026-12-04', '11. el ajuste no mueve la fecha del último terminado');
select is((select count(*)::int from public.trabajo_alcance where trabajo_id = (select v from k where n='t') and tipo_registro = 'AJUSTE'),
          1, '12. el ajuste queda registrado una vez, con su motivo');

-- ===== Idempotencia: repetir la misma clave no repite la operación =====
select is(public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000b001', '9001-01-04', 'MANTENIMIENTO', 'MIXTO', 3),
          (select v from k where n='t'), '13. abrir con la misma clave devuelve el mismo trabajo');
select is((select count(*)::int from public.trabajos where plan_id = '9001-01-04'), 1, '14. y no crea otro');
select is((select count(*)::int from public.eventos where tipo like 'trabajo_%'), 6, '15. cada operación deja un evento (6)');

-- ===== Otras formas de detalle =====
-- Solo cantidad sin cantidad: error
select throws_ok($$ select public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000c001', '9001-01-60', 'MANTENIMIENTO', 'CANTIDAD') $$,
  'P0001', 'El nivel CANTIDAD necesita la cantidad prevista', '16. nivel CANTIDAD sin cantidad se rechaza');
-- Sin cantidad: sin filas de equipos, alcance nulo, no "completo" por equipos
insert into k values ('s', public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000c002', '9001-01-60', 'MANTENIMIENTO', 'SIN_CANTIDAD',
  null, 'mantenimiento de equipos de ozono'));
select is((select coalesce(alcance_vigente::text, 'null') || '/' || completo from public.v_trabajos_progreso where trabajo_id = (select v from k where n='s')),
          'null/false', '17. sin cantidad: alcance nulo; lo completo lo dirá el servicio');
-- Identificados: alcance = número de equipos
insert into public.equipos (centro_id, modelo) select id, m from public.centros, (values ('CAP-600'), ('CAP-300')) as x(m);
insert into k values ('i', public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000c003', '9001-01-61', 'MANTENIMIENTO', 'IDENTIFICADOS',
  null, null, (select array_agg(id order by id) from public.equipos where modelo in ('CAP-600', 'CAP-300') and numero_serie is null)));
select is((select alcance_vigente || '/' || identificados || '/' || sin_identificar from public.v_trabajos_progreso where trabajo_id = (select v from k where n='i')),
          '2/2/0', '18. identificados: alcance 2, 2 identificados, 0 sin identificar');
select throws_ok($$ select public.fn_trabajo_identificar('00000000-0000-0000-0000-00000000c004', (select v from k where n='i'), 'CAP-900') $$,
  'P0001', null, '19. no se identifica un equipo de más sin ajustar antes el alcance');
select throws_ok($$ select public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-00000000c005', (select v from k where n='i'), 1, 'prueba') $$,
  'P0001', 'Para quitar un equipo identificado del trabajo hay que rectificar su registro',
  '20. quitar un identificado por ajuste se rechaza: se rectifica');

-- 21. El alcance vigente es el último ajuste aplicado, aunque su hora de transacción sea anterior
insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, motivo, creado_en)
values ((select v from k where n='s'), 'AJUSTE', 'SIN_CANTIDAD', 5, 'ajuste de prueba', now() - interval '1 hour');
select is((select alcance_vigente from public.v_trabajos_progreso where trabajo_id = (select v from k where n='s')),
          5, '21. manda el último ajuste aplicado (orden de registro), no la hora de la transacción');

select * from finish();
rollback;
