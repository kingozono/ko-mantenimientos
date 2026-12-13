-- Seguimiento de #358 (13/12): trabajos sin cantidad prevista y correspondencia entre las unidades que vio el
-- técnico y las que se recogen. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);
insert into auth.users (id) values ('00000000-0000-0000-0000-000000063a01'), ('00000000-0000-0000-0000-000000063a02');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-000000063a01', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-000000063a02', 'Administración ficticia', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-01-' || lpad(n::text, 2, '0'), id, 12, case when n <= 2 then 'SIN_CANTIDAD' else 'CANTIDAD' end, case when n <= 2 then null else 3 end
  from public.centros cross join generate_series(1, 19) n;
create temp table k (n text primary key, v bigint);
insert into k values ('s1', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000063001', '9001-01-01', 'MANTENIMIENTO', 'SIN_CANTIDAD', null, null, '{}'));
insert into k values ('s2', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000063002', '9001-01-02', 'MANTENIMIENTO', 'SIN_CANTIDAD', null, null, '{}'));
insert into k select 'c' || n, public.fn_trabajo_abrir(('00000000-0000-0000-0000-00000006300' || n)::uuid, '9001-01-' || lpad(n::text, 2, '0'), 'MANTENIMIENTO', 'CANTIDAD', 3, null, '{}')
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

-- ===== Mismos EQUIPOS, no solo el mismo número (aviso de Dot de las 03:01). La selección lleva el equipo de cada fila.
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, 'MODELO-FICTICIO', 'FIC-063' || g from public.centros c cross join generate_series(1, 4) g;
create function pg_temp.eq(p text) returns bigint language sql as $$ select id from public.equipos where numero_serie = p $$;
create function pg_temp.trabajo(p_plan text) returns bigint language sql as $$
  select public.fn_trabajo_abrir(gen_random_uuid(), p_plan, 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}') $$;
insert into k select 'e' || n, pg_temp.trabajo('9001-01-' || lpad(n::text, 2, '0')) from generate_series(8, 9) n;
-- En cada uno: un equipo identificado (FIC-0631 / FIC-0632) y un bloque de 2 sin identificar.
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad)
select (select v from k where k.n = 'e' || g), pg_temp.eq('FIC-063' || (g - 7)), 1 from generate_series(8, 9) g;
create temp table vista2 as select k.n as t, (select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', te.cantidad, 'equipo', te.equipo_id) order by te.id)
  from public.trabajo_equipos te where te.trabajo_id = k.v and not te.anulado and te.situacion = 'EN_CLIENTE') as sel
  from k where k.n in ('e8', 'e9');
create function pg_temp.recoger2(p_clave uuid, p_t text) returns jsonb language sql as $$
  select pg_temp.enviar(p_clave, 'trabajo_recoger', jsonb_build_object('trabajo_id', (select v from k where n = p_t), 'fecha', '2026-12-13',
    'filas', (select sel from vista2 where t = p_t))) $$;
create function pg_temp.en(p_t text, p_sit text) returns text language sql as $$
  select coalesce(string_agg(coalesce(e.numero_serie, 'bloque') || ':' || te.cantidad, ' ' order by te.id), '')
    from public.trabajo_equipos te left join public.equipos e on e.id = te.equipo_id
   where te.trabajo_id = (select v from k where n = p_t) and not te.anulado and te.situacion = p_sit $$;

-- e8: la oficina cambia el equipo de la fila vista (FIC-0631 → FIC-0633) en la misma fila. Mismo número de unidades.
update public.trabajo_equipos set equipo_id = pg_temp.eq('FIC-0633'), actualizado_por = '00000000-0000-0000-0000-000000063a02'
 where trabajo_id = (select v from k where n = 'e8') and equipo_id = pg_temp.eq('FIC-0631');
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c08', 'e8') ->> 'estado', 'CONFLICTO',
  '17. mismo número pero otro equipo en una fila vista: conflicto (antes se aplicaba)');
select pg_temp.aplicar('00000000-0000-4000-8000-000000063083', 'e8');
select is(pg_temp.en('e8', 'RECOGIDO'), 'bloque:2', '18. al aplicar: solo lo visto con el mismo equipo (el bloque)');
select is(pg_temp.en('e8', 'EN_CLIENTE'), 'FIC-0633:1', '19. el equipo cambiado sigue en el cliente');

-- e9: la oficina sustituye el equipo visto por otro (anula la fila y crea otra). Mismo número de unidades.
update public.trabajo_equipos set anulado = true where trabajo_id = (select v from k where n = 'e9') and equipo_id = pg_temp.eq('FIC-0632');
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
  values ((select v from k where n = 'e9'), pg_temp.eq('FIC-0634'), 1, '00000000-0000-0000-0000-000000063a02');
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c09', 'e9') ->> 'estado', 'CONFLICTO', '20. equipo visto sustituido por otro: conflicto');
select pg_temp.aplicar('00000000-0000-4000-8000-000000063093', 'e9');
select is(pg_temp.en('e9', 'RECOGIDO') || ' | ' || pg_temp.en('e9', 'EN_CLIENTE'), 'bloque:2 | FIC-0634:1',
  '21. al aplicar: el bloque visto; el equipo nuevo sigue en el cliente');

-- e10 y e11: el mismo arranque (un identificado + un bloque de 2), selección con equipo.
insert into k select 'e' || n, pg_temp.trabajo('9001-01-' || lpad(n::text, 2, '0')) from generate_series(10, 11) n;
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'MODELO-FICTICIO', 'FIC-063' || g from public.centros c cross join generate_series(5, 6) g;
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad)
select (select v from k where k.n = 'e' || g), pg_temp.eq('FIC-063' || (g - 5)), 1 from generate_series(10, 11) g;
insert into vista2 select k.n, (select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', te.cantidad, 'equipo', te.equipo_id) order by te.id)
  from public.trabajo_equipos te where te.trabajo_id = k.v and not te.anulado and te.situacion = 'EN_CLIENTE') from k where k.n in ('e10', 'e11');

-- e10: una fila suya SIN identificar que no vio (no es una identificación) y la oficina quita una del bloque: cuadra el número.
update public.trabajo_equipos set cantidad = 1, actualizado_por = '00000000-0000-0000-0000-000000063a02'
 where trabajo_id = (select v from k where n = 'e10') and equipo_id is null;
insert into public.trabajo_equipos (trabajo_id, cantidad, actualizado_por)
  values ((select v from k where n = 'e10'), 1, '00000000-0000-0000-0000-000000063a01');
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c10', 'e10') ->> 'estado', 'CONFLICTO',
  '22. un bloque que no vio, aunque sea suyo y cuadre el número: conflicto');

-- e11: identificación propia sin cobertura con la selección nueva (con equipo): se aplica y se recoge lo mismo que vio.
select pg_temp.enviar('00000000-0000-4000-8000-000000063111', 'trabajo_identificar',
  jsonb_build_object('trabajo_id', (select v from k where n = 'e11'), 'modelo', 'Modelo ficticio', 'numero_serie', 'FIC-063A'));
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c11', 'e11') ->> 'estado', 'APLICADA', '23. identificación propia: aplicada');
select is(pg_temp.en('e11', 'RECOGIDO') || ' | ' || pg_temp.en('e11', 'EN_CLIENTE'), 'bloque:1 FIC-0636:1 FIC-063A:1 | ',
  '24. recogidos: el bloque visto, el identificado visto y el que identificó él; nada queda');

-- ===== Procedencia de las identificaciones (P0 de Astra sobre 4d658c1) =====
insert into k select 'p' || g, public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-' || g, 'MANTENIMIENTO', 'CANTIDAD',
  case when g = 12 then 1 else 2 end, null, '{}') from generate_series(12, 15) g;
insert into vista2 select k.n, (select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', te.cantidad, 'equipo', te.equipo_id) order by te.id)
  from public.trabajo_equipos te where te.trabajo_id = k.v and not te.anulado and te.situacion = 'EN_CLIENTE') from k where k.n in ('p12', 'p13');
create function pg_temp.identificar(p_clave uuid, p_t text, p_serie text) returns jsonb language sql as $$
  select pg_temp.enviar(p_clave, 'trabajo_identificar',
    jsonb_build_object('trabajo_id', (select v from k where n = p_t), 'modelo', 'Modelo ficticio', 'numero_serie', p_serie)) $$;

-- p12: vio 1 (bloque X). La oficina amplía (bloque Z). Sin cobertura identifica 2: uno sale de X y otro de Z.
do $$ begin perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000063121', (select v from k where n='p12'), 2,
  'Ampliación ficticia', '00000000-0000-0000-0000-000000063a02'); end $$;
select pg_temp.identificar('00000000-0000-4000-8000-000000063122', 'p12', 'FIC-063P1');
select pg_temp.identificar('00000000-0000-4000-8000-000000063123', 'p12', 'FIC-063P2');
select is((select count(*)::int from public.trabajo_equipos te where te.trabajo_id = (select v from k where n='p12')
            and te.equipo_id is not null and te.origen_fila is not null), 2, '26. cada identificación guarda de qué bloque salió');
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c12', 'p12') ->> 'estado', 'CONFLICTO',
  '27. una identificación sale de un bloque que no vio: conflicto, no se aplica en silencio');
select is((select e.datos -> 'args' -> 'filas' from public.eventos e join public.conflictos c on c.evento_movil_id = e.id
            where c.trabajo_id = (select v from k where n='p12')), (select sel from vista2 where t = 'p12'),
  '28. lo anotado se conserva tal cual en el conflicto (no se pierde)');
select pg_temp.aplicar('00000000-0000-4000-8000-000000063124', 'p12');
select is(pg_temp.en('p12', 'RECOGIDO') || ' | ' || pg_temp.en('p12', 'EN_CLIENTE'), 'FIC-063P1:1 | FIC-063P2:1',
  '29. al aplicar: solo la que salió del bloque visto; la del bloque añadido sigue en el cliente');

-- p13: vio un bloque de 2; identifica uno, pero la fila no tiene procedencia (como las anteriores a esta migración).
select pg_temp.identificar('00000000-0000-4000-8000-000000063131', 'p13', 'FIC-063P3');
update public.trabajo_equipos set origen_fila = null where trabajo_id = (select v from k where n='p13') and equipo_id is not null;
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c13', 'p13') ->> 'estado', 'CONFLICTO',
  '30. identificación sin procedencia: conflicto (no se da por buena)');
select pg_temp.aplicar('00000000-0000-4000-8000-000000063132', 'p13');
select is(pg_temp.en('p13', 'RECOGIDO') || ' | ' || pg_temp.en('p13', 'EN_CLIENTE'), 'bloque:1 | FIC-063P3:1',
  '31. al aplicar: lo que queda del bloque visto; la identificada sin procedencia sigue en el cliente');

-- p14: selección de un móvil de #365 (sin equipo) e identificación propia con procedencia: se aplica.
select pg_temp.identificar('00000000-0000-4000-8000-000000063141', 'p14', 'FIC-063P4');
select is(pg_temp.enviar('00000000-0000-4000-8000-000000063c14', 'trabajo_recoger', jsonb_build_object('trabajo_id', (select v from k where n='p14'),
    'fecha', '2026-12-13', 'filas', (select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', 2)) from public.trabajo_equipos te
      where te.trabajo_id = (select v from k where n='p14') and te.equipo_id is null and te.origen_fila is null))) ->> 'estado', 'APLICADA',
  '32. móvil de #365 (sin equipo en la selección) con identificación propia trazable: aplicada');
select is(pg_temp.en('p14', 'EN_CLIENTE'), '', '33. y no queda nada en el cliente');

-- p15: cola antigua SIN selección: no se inventa ninguna; se recoge como antes y el evento no trae «seleccion».
select pg_temp.identificar('00000000-0000-4000-8000-000000063151', 'p15', 'FIC-063P5');
select is(pg_temp.enviar('00000000-0000-4000-8000-000000063c15', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='p15'), 'fecha', '2026-12-13')) ->> 'estado', 'APLICADA',
  '34. cola antigua sin selección: aplicada como antes');
select is((select datos ? 'seleccion' from public.eventos where clave_operacion = '00000000-0000-4000-8000-000000063c15'), false,
  '35. sin selección inventada en el evento');

-- ===== Identificación parcial ya sincronizada y ya en la selección (P1 de Astra sobre 13ced50) =====
insert into k select 'q' || g, public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-' || g, 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}')
  from generate_series(16, 17) g;
-- En los dos: identifica 1 del bloque de 2 con cobertura (aplicada y releída) ANTES de ver la lista de la recogida.
select pg_temp.identificar('00000000-0000-4000-8000-000000063161', 'q16', 'FIC-063Q1');
select pg_temp.identificar('00000000-0000-4000-8000-000000063171', 'q17', 'FIC-063Q2');
insert into vista2 select k.n, (select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', te.cantidad, 'equipo', te.equipo_id) order by te.id)
  from public.trabajo_equipos te where te.trabajo_id = k.v and not te.anulado and te.situacion = 'EN_CLIENTE') from k where k.n in ('q16', 'q17');
select is((select jsonb_array_length(sel) from vista2 where t = 'q16'), 2, '37. la selección ya incluye la identificada (bloque 1 + identificada 1)');
-- q16: recogida normal, sin nada más: no es conflicto ni se cuenta dos veces.
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c16', 'q16') ->> 'estado', 'APLICADA',
  '38. identificación ya en la selección: recogida normal, sin conflicto (antes: conflicto)');
select is(pg_temp.en('q16', 'RECOGIDO') || ' | ' || pg_temp.en('q16', 'EN_CLIENTE'), 'bloque:1 FIC-063Q1:1 | ',
  '39. se recogen las 2 unidades vistas, una sola vez cada una');
-- q17: después de ver la lista identifica sin cobertura la otra unidad del bloque (incorporada después).
select pg_temp.identificar('00000000-0000-4000-8000-000000063172', 'q17', 'FIC-063Q3');
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c17', 'q17') ->> 'estado', 'APLICADA',
  '40. lo ya visto (identificada antes) + lo incorporado después desde el bloque visto: aplicada');
select is(pg_temp.en('q17', 'RECOGIDO') || ' | ' || pg_temp.en('q17', 'EN_CLIENTE'), 'FIC-063Q2:1 FIC-063Q3:1 | ',
  '41. las 2 recogidas; nada queda en el cliente');
-- ===== Una fila vista que CRECE en la misma fila (dictamen R13 sobre 2478a0a) =====
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'MODELO-FICTICIO', 'FIC-063' || g from public.centros c cross join generate_series(7, 8) g;
insert into k select 'g' || g, public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-' || g, 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}')
  from generate_series(18, 19) g;
-- g18: bloque X de 2 + identificado Y. g19: lo mismo + un bloque W de 1 sin tocar.
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad)
select (select v from k where k.n = 'g' || g), pg_temp.eq('FIC-063' || (g - 11)), 1 from generate_series(18, 19) g;
insert into public.trabajo_equipos (trabajo_id, cantidad) values ((select v from k where n = 'g19'), 1);
insert into vista2 select k.n, (select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', te.cantidad, 'equipo', te.equipo_id) order by te.id)
  from public.trabajo_equipos te where te.trabajo_id = k.v and not te.anulado and te.situacion = 'EN_CLIENTE') from k where k.n in ('g18', 'g19');
-- Tras ver la lista: Y se anula y X pasa de 2 a 3 en la misma fila (sigue sin identificar). Mismo total visto (3).
update public.trabajo_equipos set anulado = true where trabajo_id in (select v from k where n in ('g18', 'g19')) and equipo_id is not null;
update public.trabajo_equipos te set cantidad = 3, actualizado_por = '00000000-0000-0000-0000-000000063a02'
 where te.trabajo_id in (select v from k where n in ('g18', 'g19')) and te.equipo_id is null and te.cantidad = 2;
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c18', 'g18') ->> 'estado', 'CONFLICTO', '42. fila vista que creció: conflicto');
select throws_like($$ select pg_temp.aplicar('00000000-0000-4000-8000-000000063181', 'g18') $$, '%no se ha recogido nada%',
  '43. al aplicar no se recoge la fila crecida (no se sabe qué unidades vio): nada que recoger, no se aplica');
select is(pg_temp.en('g18', 'EN_CLIENTE') || ' | ' || pg_temp.en('g18', 'RECOGIDO'), 'bloque:3 | ',
  '44. las 3 unidades de X siguen en el cliente; ninguna recogida');
select is(pg_temp.recoger2('00000000-0000-4000-8000-000000063c19', 'g19') ->> 'estado', 'CONFLICTO', '45. con otra fila vista sin cambios: conflicto');
select pg_temp.aplicar('00000000-0000-4000-8000-000000063191', 'g19');
select is(pg_temp.en('g19', 'RECOGIDO') || ' | ' || pg_temp.en('g19', 'EN_CLIENTE'), 'bloque:1 | bloque:3',
  '46. al aplicar: solo la fila W sin cambios; X (crecida) sigue entera en el cliente');
select is((select (datos ->> 'omitidas')::int from public.eventos where tipo = 'trabajo_recoger'
            and registro_id = (select v from k where n = 'g19')::text), 3, '47. y el evento anota 3 omitidas (las 2 de X y la de Y)');

-- Invariante de PROCEDENCIA en todas las recogidas con selección: toda fila recogida que no se vio sale de una fila vista.
select is((select count(*)::int from public.eventos e
             cross join jsonb_array_elements(e.datos -> 'equipos') m
             join public.trabajo_equipos te on te.id = (m ->> 'fila')::bigint
            where e.tipo = 'trabajo_recoger' and e.datos ? 'seleccion'
              and not exists (select 1 from jsonb_array_elements(e.datos -> 'seleccion') x where (x ->> 'fila')::bigint = te.id)
              and not exists (select 1 from jsonb_array_elements(e.datos -> 'seleccion') x where (x ->> 'fila')::bigint = te.origen_fila)), 0,
  '36. en todas: lo recogido que no se vio sale de un bloque que sí se vio');

-- Invariante de EQUIPOS en todas las recogidas cuya selección dice el equipo: cada fila vista recogida tiene ese equipo.
select is((select count(*)::int from public.eventos e
             cross join jsonb_array_elements(e.datos -> 'equipos') m
             join jsonb_array_elements(e.datos -> 'seleccion') x on (x ->> 'fila')::bigint = (m ->> 'fila')::bigint
            where e.tipo = 'trabajo_recoger' and x ? 'equipo'
              and (m ->> 'equipo_id') is distinct from (x ->> 'equipo')), 0,
  '25. en todas: una fila vista solo se recoge con el mismo equipo que vio el técnico');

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
