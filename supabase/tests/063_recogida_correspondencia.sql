-- Seguimiento de #358 (13/12): trabajos sin cantidad prevista y correspondencia entre las unidades que vio el
-- técnico y las que se recogen. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);
insert into auth.users (id) values ('00000000-0000-0000-0000-000000063a01'), ('00000000-0000-0000-0000-000000063a02');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-000000063a01', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-000000063a02', 'Administración ficticia', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-01-0' || n, id, 12, case when n <= 2 then 'SIN_CANTIDAD' else 'CANTIDAD' end, case when n <= 2 then null else 3 end
  from public.centros cross join generate_series(1, 7) n;
create temp table k (n text primary key, v bigint);
insert into k values ('s1', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000063001', '9001-01-01', 'MANTENIMIENTO', 'SIN_CANTIDAD', null, null, '{}'));
insert into k values ('s2', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000063002', '9001-01-02', 'MANTENIMIENTO', 'SIN_CANTIDAD', null, null, '{}'));
insert into k select 'c' || n, public.fn_trabajo_abrir(('00000000-0000-0000-0000-00000006300' || n)::uuid, '9001-01-0' || n, 'MANTENIMIENTO', 'CANTIDAD', 3, null, '{}')
  from generate_series(3, 7) n;
create temp table vista as select k.n as t, coalesce((select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', te.cantidad) order by te.id)
  from public.trabajo_equipos te where te.trabajo_id = k.v and not te.anulado and te.situacion = 'EN_CLIENTE'), '[]'::jsonb) as sel from k;
create function pg_temp.enviar(p_clave uuid, p_op text, p_args jsonb) returns jsonb language sql as $$
  select public.fn_movil_enviar(p_clave, p_op, p_args, now(), '00000000-0000-0000-0000-000000063a01') $$;
create function pg_temp.recoger(p_clave uuid, p_t text) returns jsonb language sql as $$
  select pg_temp.enviar(p_clave, 'trabajo_recoger', jsonb_build_object('trabajo_id', (select v from k where n = p_t), 'fecha', '2026-12-13',
    'filas', (select sel from vista where t = p_t))) $$;
create function pg_temp.uds(p_t text, p_sit text) returns int language sql as $$
  select coalesce(sum(cantidad), 0)::int from public.trabajo_equipos where trabajo_id = (select v from k where n = p_t) and not anulado and situacion = p_sit $$;
create function pg_temp.aplicar(p_clave uuid, p_t text) returns void language sql as $$
  select public.fn_conflicto_resolver(p_clave, (select id from public.conflictos where trabajo_id = (select v from k where n = p_t)),
    'APLICAR', 'Aplicar lo visto (ficticio)', '00000000-0000-0000-0000-000000063a02')::text::void $$;

-- ===== Trabajo válido sin cantidad prevista (sin filas): selección vacía =====
select is((select sel from vista where t = 's1'), '[]'::jsonb, '1. sin cantidad prevista y sin filas: el móvil ve la selección vacía');
select is(pg_temp.recoger('00000000-0000-4000-8000-000000063c01', 's1') ->> 'estado', 'APLICADA', '2. la recogida se registra (como antes)');
select is((select (datos ->> 'filas')::int from public.eventos where clave_operacion = '00000000-0000-4000-8000-000000063c01'), 0,
  '3. con 0 filas movidas');
-- Si entretanto la oficina añade equipos, la selección vacía ya no coincide: conflicto, nada se mueve solo.
insert into public.trabajo_equipos (trabajo_id, cantidad, actualizado_por)
  values ((select v from k where n = 's2'), 2, '00000000-0000-0000-0000-000000063a02');
select is(pg_temp.recoger('00000000-0000-4000-8000-000000063c02', 's2') ->> 'estado', 'CONFLICTO', '4. con equipos añadidos después: conflicto');
select is(pg_temp.uds('s2', 'EN_CLIENTE'), 2, '5. y siguen en el cliente');

-- ===== Correspondencia: sin conflicto, se recogen exactamente las unidades vistas =====
-- c3: sin cambios.
select is(pg_temp.recoger('00000000-0000-4000-8000-000000063c03', 'c3') ->> 'estado', 'APLICADA', '6. sin cambios: aplicada');
select is(pg_temp.uds('c3', 'RECOGIDO') || '/' || pg_temp.uds('c3', 'EN_CLIENTE'), '3/0', '7. 3 vistas, 3 recogidas');
-- c4: el técnico identifica 2 de su bloque de 3 sin cobertura (van antes en la cola).
select pg_temp.enviar(('00000000-0000-4000-8000-00000006304' || n)::uuid, 'trabajo_identificar',
  jsonb_build_object('trabajo_id', (select v from k where n = 'c4'), 'modelo', 'Modelo ficticio', 'numero_serie', 'FIC-0634' || n))
  from generate_series(1, 2) n;
select is(pg_temp.recoger('00000000-0000-4000-8000-000000063c04', 'c4') ->> 'estado', 'APLICADA', '8. con identificaciones propias: aplicada');
select is(pg_temp.uds('c4', 'RECOGIDO') || '/' || pg_temp.uds('c4', 'EN_CLIENTE'), '3/0', '9. 3 vistas, 3 recogidas (en 3 filas)');

-- ===== Con conflicto: al aplicar, nunca más de lo visto y nunca lo añadido por otros =====
-- c5: identificación propia + ampliación ajena de 1.
select pg_temp.enviar('00000000-0000-4000-8000-000000063051', 'trabajo_identificar',
  jsonb_build_object('trabajo_id', (select v from k where n = 'c5'), 'modelo', 'Modelo ficticio', 'numero_serie', 'FIC-06351'));
do $$ begin perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000063052', (select v from k where n='c5'), 4,
  'Ampliación ficticia', '00000000-0000-0000-0000-000000063a02'); end $$;
select is(pg_temp.recoger('00000000-0000-4000-8000-000000063c05', 'c5') ->> 'estado', 'CONFLICTO', '10. ampliación ajena: conflicto');
select pg_temp.aplicar('00000000-0000-4000-8000-000000063053', 'c5');
select is(pg_temp.uds('c5', 'RECOGIDO') || '/' || pg_temp.uds('c5', 'EN_CLIENTE'), '3/1', '11. al aplicar: las 3 vistas; la añadida, en el cliente');
-- c6: la oficina reduce el bloque de 3 a 2.
do $$ begin perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000063062', (select v from k where n='c6'), 2,
  'Reducción ficticia', '00000000-0000-0000-0000-000000063a02'); end $$;
select is(pg_temp.recoger('00000000-0000-4000-8000-000000063c06', 'c6') ->> 'estado', 'CONFLICTO', '12. reducción ajena: conflicto');
select pg_temp.aplicar('00000000-0000-4000-8000-000000063063', 'c6');
select is(pg_temp.uds('c6', 'RECOGIDO'), 2, '13. al aplicar: las 2 que quedan (de 3 vistas)');
-- c7: la oficina recibe 1 de 3 en el taller (división).
do $$ begin perform public.fn_trabajo_recibir('00000000-0000-0000-0000-000000063072',
  (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='c7') and not anulado), 1, 'CLIENTE_EN_PERSONA', null,
  '00000000-0000-0000-0000-000000063a02'); end $$;
select is(pg_temp.recoger('00000000-0000-4000-8000-000000063c07', 'c7') ->> 'estado', 'CONFLICTO', '14. división: conflicto');
select pg_temp.aplicar('00000000-0000-4000-8000-000000063073', 'c7');
select is(pg_temp.uds('c7', 'RECOGIDO') || '/' || pg_temp.uds('c7', 'EN_TALLER'), '2/1', '15. al aplicar: 2 recogidas, la del taller no se toca');

-- ===== Invariante en TODAS las recogidas con selección: recogidas + omitidas = vistas, y recogidas <= vistas =====
select is((select count(*)::int from public.eventos e
            where e.tipo = 'trabajo_recoger' and e.datos ? 'seleccion'
              and ((select coalesce(sum((x ->> 'cantidad')::int), 0) from jsonb_array_elements(e.datos -> 'equipos') x)
                     + (e.datos ->> 'omitidas')::int
                   is distinct from (select coalesce(sum((x ->> 'cantidad')::int), 0) from jsonb_array_elements(e.datos -> 'seleccion') x)
                or (e.datos ->> 'omitidas')::int < 0)), 0,
  '16. en todas: unidades recogidas + omitidas = unidades vistas (y nunca más de las vistas)');
select * from finish();
rollback;
