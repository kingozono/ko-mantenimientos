-- Auditoría 13/12 · P0-04 y P0-06 (#358): la recogida del móvil recoge solo lo que vio el técnico y la entrega
-- desde la cola exige una lista de equipos. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id) values ('00000000-0000-0000-0000-000000057a01'), ('00000000-0000-0000-0000-000000057a02');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-000000057a01', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-000000057a02', 'Administración ficticia', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-01-0' || n, id, 12, 'CANTIDAD', 2 from public.centros cross join generate_series(1, 9) n;

create temp table k (n text primary key, v bigint);
insert into k values ('a', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057001', '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}'));
insert into k values ('b', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057002', '9001-01-02', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('c', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057003', '9001-01-03', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('d', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057004', '9001-01-04', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('e', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057005', '9001-01-05', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('f', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057006', '9001-01-06', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('g', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057007', '9001-01-07', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('h', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057008', '9001-01-08', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('i', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000057009', '9001-01-09', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}'));
create temp table vista (t text, sel jsonb);
insert into vista select n, (select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', te.cantidad) order by te.id)
  from public.trabajo_equipos te where te.trabajo_id = k.v and not te.anulado and te.situacion = 'EN_CLIENTE') from k;

-- ===== P0-04 · ampliación entre la anotación y la sincronización =====
do $$ begin perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000057010', (select v from k where n='a'), 2, 'Ampliación ficticia'); end $$;
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057011', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='a'), 'fecha', '2026-12-07', 'filas', (select sel from vista where t='a')),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'CONFLICTO',
  '1. P0-04: la selección ya no coincide (ampliación) → conflicto, no se aplica a ciegas');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v from k where n='a') and situacion = 'RECOGIDO'), 0,
  '2. P0-04: todavía no se ha recogido nada');
select is((select e.datos ->> 'motivo' from public.conflictos c join public.eventos e on e.id = c.evento_movil_id
           where c.trabajo_id = (select v from k where n='a')), 'SELECCION_CAMBIADA', '3. el conflicto dice por qué');
do $$ begin
  perform public.fn_conflicto_resolver('00000000-0000-0000-0000-000000057012',
    (select id from public.conflictos where trabajo_id = (select v from k where n='a')),
    'APLICAR', 'Aplicar solo lo que vio el técnico', '00000000-0000-0000-0000-000000057a02');
end $$;
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v from k where n='a') and situacion = 'RECOGIDO'), 1,
  '4. al aplicar el conflicto se recoge solo la unidad que vio el técnico');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v from k where n='a') and situacion = 'EN_CLIENTE'), 1,
  '5. la unidad añadida después sigue en el cliente');

-- ===== Sin cambios: se aplica y el evento guarda la selección =====
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057021', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='b'), 'fecha', '2026-12-07', 'filas', (select sel from vista where t='b')),
    now(), '00000000-0000-0000-0000-000000057a01') -> 'resultado', '1'::jsonb, '6. selección igual: se aplica y recoge el bloque visto');
select is((select (datos ->> 'omitidas')::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000057021'), 0,
  '7. el evento guarda la selección y 0 omitidas');
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057021', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='b'), 'fecha', '2026-12-07', 'filas', (select sel from vista where t='b')),
    now(), '00000000-0000-0000-0000-000000057a01') -> 'resultado', '1'::jsonb, '8. reintento idéntico: no duplica y devuelve lo mismo (#362)');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000057021'), 1, '9. un solo evento');

-- ===== Reducción: la fila vista se anula → conflicto =====
do $$ begin perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000057030', (select v from k where n='c'), 1, 'Reducción ficticia'); end $$;
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057031', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='c'), 'fecha', '2026-12-07', 'filas', (select sel from vista where t='c')),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'CONFLICTO', '10. reducción: conflicto');

-- ===== Compatibilidad: anotación anterior sin selección y llamada directa de la oficina =====
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057041', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='d'), 'fecha', '2026-12-07'),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'APLICADA', '11. sin selección (versión anterior): como antes');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v from k where n='d') and situacion = 'EN_CLIENTE'), 0,
  '12. y recoge todo lo que hay en el cliente');
select throws_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-000000057042', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='e'), 'fecha', '2026-12-07', 'filas', '[{"fila": "x"}]'::jsonb),
    now(), '00000000-0000-0000-0000-000000057a01') $$,
  'P0001', 'La recogida trae una selección de equipos que no se entiende', '13. selección con formato inválido: se rechaza');

-- ===== P0-06 · entrega desde la cola =====
do $$ begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-000000057050', (select v from k where n='e'), date '2026-12-01');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000057051',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='e') order by id limit 1), date '2026-12-02');
end $$;
select throws_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-000000057052', 'trabajo_entregar',
    jsonb_build_object('trabajo_id', (select v from k where n='e'), 'fecha', '2026-12-03', 'filas', '[]'::jsonb),
    now(), '00000000-0000-0000-0000-000000057a01') $$,
  'P0001', 'La entrega no indica qué equipos se entregan: no se ha entregado nada. Vuelve a registrarla eligiendo los equipos',
  '14. P0-06: lista vacía → se rechaza');
select throws_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-000000057053', 'trabajo_entregar',
    jsonb_build_object('trabajo_id', (select v from k where n='e'), 'fecha', '2026-12-03'),
    now(), '00000000-0000-0000-0000-000000057a01') $$,
  'P0001', 'La entrega no indica qué equipos se entregan: no se ha entregado nada. Vuelve a registrarla eligiendo los equipos',
  '15. P0-06: sin lista (versión anterior) → se rechaza');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v from k where n='e') and situacion = 'ENTREGADO'), 0,
  '16. no se ha entregado nada');
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057054', 'trabajo_entregar',
    jsonb_build_object('trabajo_id', (select v from k where n='e'), 'fecha', '2026-12-03',
      'filas', jsonb_build_array((select id from public.trabajo_equipos where trabajo_id = (select v from k where n='e') and situacion = 'TERMINADO'))),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'APLICADA', '17. con su lista, la entrega sigue funcionando');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v from k where n='e') and situacion = 'ENTREGADO'), 1,
  '18. y entrega solo lo elegido');
-- ===== Identificación propia anotada sin cobertura antes de la recogida (dictamen sobre 39e121a) =====
create temp view uds as select t.plan_id, te.situacion, sum(te.cantidad)::int as n
  from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id where not te.anulado group by 1, 2;
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057061', 'trabajo_identificar',
    jsonb_build_object('trabajo_id', (select v from k where n='f'), 'modelo', 'Modelo ficticio', 'numero_serie', 'FIC-05761'),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'APLICADA', '19. identificación propia (va antes en la cola)');
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057062', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='f'), 'fecha', '2026-12-07', 'filas', (select sel from vista where t='f')),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'APLICADA', '20. su propia identificación no es un conflicto');
select is((select coalesce(sum(n) filter (where situacion='RECOGIDO'),0) || '/' || coalesce(sum(n) filter (where situacion='EN_CLIENTE'),0)
             from uds where plan_id='9001-01-06'), '2/0', '21. se recogen las 2 unidades, también la fila nueva identificada');

-- Identificación propia + ampliación de la oficina: conflicto; al aplicar, lo visto (con su identificación), no lo añadido.
do $$ begin perform public.fn_movil_enviar('00000000-0000-0000-0000-000000057071', 'trabajo_identificar',
    jsonb_build_object('trabajo_id', (select v from k where n='g'), 'modelo', 'Modelo ficticio', 'numero_serie', 'FIC-05771'),
    now(), '00000000-0000-0000-0000-000000057a01');
  perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000057072', (select v from k where n='g'), 3, 'Ampliación ficticia'); end $$;
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057073', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='g'), 'fecha', '2026-12-07', 'filas', (select sel from vista where t='g')),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'CONFLICTO', '22. con una ampliación ajena sí hay conflicto');
do $$ begin perform public.fn_conflicto_resolver('00000000-0000-0000-0000-000000057074',
    (select id from public.conflictos where trabajo_id = (select v from k where n='g')), 'APLICAR', 'Aplicar lo visto', '00000000-0000-0000-0000-000000057a02'); end $$;
select is((select coalesce(sum(n) filter (where situacion='RECOGIDO'),0) || '/' || coalesce(sum(n) filter (where situacion='EN_CLIENTE'),0)
             from uds where plan_id='9001-01-07'), '2/1', '23. al aplicar: 2 recogidas (con la identificada) y la añadida sigue en el cliente');

-- División: la oficina recibe en el taller 1 de las 2 unidades vistas antes de sincronizar.
do $$ begin perform public.fn_trabajo_recibir('00000000-0000-0000-0000-000000057081',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='h') and not anulado), 1, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-000000057a02'); end $$;
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057082', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='h'), 'fecha', '2026-12-07', 'filas', (select sel from vista where t='h')),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'CONFLICTO', '24. división: conflicto');
do $$ begin perform public.fn_conflicto_resolver('00000000-0000-0000-0000-000000057083',
    (select id from public.conflictos where trabajo_id = (select v from k where n='h')), 'APLICAR', 'Aplicar lo que queda', '00000000-0000-0000-0000-000000057a02'); end $$;
select is((select string_agg(situacion || ':' || n, ' ' order by situacion) from uds where plan_id='9001-01-08'),
  'EN_TALLER:1 RECOGIDO:1', '25. al aplicar: se recoge la unidad que seguía en el cliente; la del taller no se toca');
select is((select (datos ->> 'omitidas')::int from public.eventos where tipo = 'trabajo_recoger'
            and registro_id = (select v from k where n='h')::text), 1, '26. el evento dice que 1 de las vistas ya no estaba');

-- No queda nada de lo visto: aplicar no registra una recogida vacía.
do $$ begin perform public.fn_trabajo_recibir('00000000-0000-0000-0000-000000057091',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='i') and not anulado), 1, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-000000057a02'); end $$;
select is(public.fn_movil_enviar('00000000-0000-0000-0000-000000057092', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='i'), 'fecha', '2026-12-07', 'filas', (select sel from vista where t='i')),
    now(), '00000000-0000-0000-0000-000000057a01') ->> 'estado', 'CONFLICTO', '27. todo lo visto ya está en el taller: conflicto');
select throws_like($$ select public.fn_conflicto_resolver('00000000-0000-0000-0000-000000057093',
    (select id from public.conflictos where trabajo_id = (select v from k where n='i')), 'APLICAR', 'Aplicar', '00000000-0000-0000-0000-000000057a02') $$,
  '%no se ha recogido nada%', '28. aplicar no registra una recogida vacía');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_recoger' and registro_id = (select v from k where n='i')::text), 0,
  '29. y no queda ningún evento de recogida');
select * from finish();
rollback;
