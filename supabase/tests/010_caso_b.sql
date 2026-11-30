-- Encargo #12 · Caso B completo: tres previstos, uno identificado (02/12 → 05/12/2026).
-- Plan ficticio 9001-01-04, «3 generadores de ozono», anual, vence el 15/12/2026. Solo datos ficticios.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, descripcion_equipos)
select '9001-01-04', id, 12, 'MIXTO', 3, '3 generadores de ozono' from public.centros;
insert into public.servicios (plan_id, tipo, resultado, fecha)
values ('9001-01-04', 'MANTENIMIENTO', 'REALIZADO', date '2025-12-15');

create temp table k (n text primary key, v bigint);

-- Situación de partida
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-01') where plan_id = '9001-01-04'),
          'PRÓXIMO 2026-12-15', '1. 01/12: el plan vence el 15/12/2026');

-- ===== 02/12: se abre el trabajo, se recogen los 3 y se identifica E3 =====
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000b1201',
  '9001-01-04', 'MANTENIMIENTO', 'MIXTO', 3, '3 generadores de ozono'));
do $$ begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000b1202', (select v from k where n='t'), date '2026-12-02');
end $$;
insert into k values ('e3', public.fn_trabajo_identificar('00000000-0000-0000-0000-0000000b1203',
  (select v from k where n='t'), 'CAP-600', 'C-003'));
select is((select identificados || '+' || sin_identificar || ' de ' || alcance_vigente
             from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          '1+2 de 3', '2. 02/12: 3 recogidos, 1 identificado y 2 sin identificar');
select is((select count(*)::int from public.trabajo_equipos
            where trabajo_id = (select v from k where n='t') and not anulado and situacion = 'RECOGIDO'),
          2, '3. 02/12: E3 y el bloque de 2 están recogidos');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-04'),
          date '2026-12-15', '4. 02/12: vence el 15/12/2026');

-- ===== 03/12: se termina E3 y se registra → parcial, quedan 2 =====
do $$ begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000b1301',
    (select id from public.trabajo_equipos where equipo_id = (select v from k where n='e3')), date '2026-12-03');
end $$;
insert into k values ('p', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000b1302',
  (select v from k where n='t'), date '2026-12-03'));
select is((select resultado from public.servicios where id = (select v from k where n='p')),
          'PARCIAL', '5. 03/12: el resultado es PARCIAL');
select is((select pendientes from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          2, '6. 03/12: quedan 2');
select is((select estado || ' ' || vencimiento || ' ' || prioridad from public.fn_vencimientos(date '2026-12-03') where plan_id = '9001-01-04'),
          'PARCIAL — COMPLETAR 2026-12-15 P1', '7. 03/12: PARCIAL — COMPLETAR (P1) y vence el 15/12/2026');

-- ===== 04/12: se terminan los 2 restantes (sin identificar) y se registra → completo =====
do $$ begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000b1401',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='t') and equipo_id is null and not anulado),
    date '2026-12-04');
end $$;
insert into k values ('r', public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000b1402',
  (select v from k where n='t'), date '2026-12-04'));
select is((select resultado || ' ' || fecha_renovacion from public.servicios where id = (select v from k where n='r')),
          'REALIZADO 2026-12-04', '8. 04/12: REALIZADO, renueva el 04/12');
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-04') where plan_id = '9001-01-04'),
          'AL DÍA 2027-12-04', '9. 04/12: completo; vence el 04/12/2027');
select is((select prioridad from public.fn_vencimientos(date '2026-12-04') where plan_id = '9001-01-04'),
          null::text, '10. 04/12: sin prioridad (AL DÍA)');

-- ===== 05/12: el cliente solo tenía 2 → alcance 3 → 2 con motivo =====
do $$ begin
  perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-0000000b1501',
    (select v from k where n='t'), 2, 'El cliente solo tenía 2 equipos');
end $$;
select is((select alcance_vigente || '/' || terminados || '/' || completo
             from public.v_trabajos_progreso where trabajo_id = (select v from k where n='t')),
          '2/2/true', '11. 05/12: alcance 2, terminados 2, sigue completo');
select is((select motivo from public.trabajo_alcance
            where trabajo_id = (select v from k where n='t') and tipo_registro = 'AJUSTE'),
          'El cliente solo tenía 2 equipos', '12. 05/12: el ajuste queda con su motivo');
select is((select estado || ' ' || vencimiento from public.fn_vencimientos(date '2026-12-05') where plan_id = '9001-01-04'),
          'AL DÍA 2027-12-04', '13. 05/12: sigue venciendo el 04/12/2027');

-- ===== Coherencia final =====
select is((select count(*)::int from public.servicios where trabajo_id = (select v from k where n='t') and not anulado),
          2, '14. el trabajo deja un parcial y un realizado');
select ok(exists (select 1 from public.plan_equipos where plan_id = '9001-01-04' and equipo_id = (select v from k where n='e3')),
          '15. E3 queda dado de alta en el plan');
select is((select count(*)::int from public.eventos where tipo like 'trabajo_%'),
          8, '16. cada operación deja su evento (8)');

select * from finish();
rollback;
