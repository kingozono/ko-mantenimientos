-- Entrega por mensajería · medio de la entrega (encargo de administración del 22/12/2026, migración 20261224100000).
-- EN_MANO y RECOGE_CLIENTE llevan justificante (firma o «Sin firma»); MENSAJERIA no: agencia y nº de seguimiento, y un
-- transporte de SALIDA «en camino». Reintento por clave y evento. Solo datos ficticios 9001. Fechas relativas a hoy (la
-- llegada de un transporte usa el día real del servidor).
begin;
set local timezone = 'Europe/Madrid';   -- «hoy» es el de España: en UTC fallaba entre las 00:00 y las 01:00 (02:00 en verano)
create extension if not exists pgtap with schema extensions;
select plan(60);

insert into auth.users(id) values ('00000000-0000-0000-0000-0000000a1031'), ('00000000-0000-0000-0000-0000000a1032'),
  ('00000000-0000-0000-0000-0000000a1033');
insert into public.usuarios(id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000a1031', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-0000000a1032', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-0000000a1033', 'Técnico ficticio', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-01-01', c.id, 12, 'CANTIDAD', 8 from public.centros c;
insert into public.trabajos(plan_id, tipo, tecnico_id) values ('9001-01-01', 'MANTENIMIENTO', '00000000-0000-0000-0000-0000000a1033');
insert into public.trabajo_equipos(trabajo_id, cantidad, situacion, terminado_en)
select t.id, 1, 'TERMINADO', current_date - 5 from public.trabajos t cross join generate_series(1, 8);
create temp table f as select row_number() over (order by id) n, id from public.trabajo_equipos;
create temp table t as select id from public.trabajos;
grant select on f, t to authenticated;
create function pg_temp.f(p int) returns bigint language sql as $$ select id from f where n = p $$;
create function pg_temp.t() returns bigint language sql as $$ select id from t $$;
grant execute on function pg_temp.f(int), pg_temp.t() to authenticated;

-- 1. La app pregunta si el servidor admite el medio
select is(public.fn_capacidad_entrega_medio(), true, '1. fn_capacidad_entrega_medio() = true');

-- 2-7. Validaciones del medio
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1001', pg_temp.t(), current_date,
  array[pg_temp.f(1)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'PALOMA', null, null) $$, 'P0001',
  'Medio de entrega no válido: PALOMA (EN_MANO, RECOGE_CLIENTE o MENSAJERIA)', '2. medio desconocido: no');
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1002', pg_temp.t(), current_date,
  array[pg_temp.f(1)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'EN_MANO', 'Agencia ficticia', null) $$, 'P0001',
  'La agencia y el nº de seguimiento solo van en una entrega por mensajería', '3. en mano con agencia: no');
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1003', pg_temp.t(), current_date,
  array[pg_temp.f(1)], '00000000-0000-0000-0000-0000000a1033', 'MOVIL', 'MENSAJERIA', 'Agencia ficticia', 'SEG-FICT-1') $$, 'P0001',
  'Solo oficina y administración registran un envío por mensajería', '4. el técnico no registra un envío por mensajería');
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1004', pg_temp.t(), current_date,
  array[pg_temp.f(1)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'MENSAJERIA', '   ', 'SEG-FICT-1') $$, 'P0001',
  'Falta la agencia o mensajería del envío', '5. por mensajería sin agencia: no');
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1005', pg_temp.t(), current_date + 1,
  array[pg_temp.f(1)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'MENSAJERIA', 'Agencia ficticia', null) $$, 'P0001',
  'La fecha de entrega no puede ser posterior a hoy', '6. por mensajería, la fecha de envío tampoco puede ser futura');
select is((select count(*)::int from public.trabajo_equipos where situacion = 'ENTREGADO'), 0, '7. los rechazos no entregan nada');

-- 8-16. Por mensajería (oficina): dos equipos, con nº de seguimiento y fecha de envío de hace 2 días
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1010', pg_temp.t(), current_date - 2,
  array[pg_temp.f(1), pg_temp.f(2)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'MENSAJERIA', ' Agencia ficticia ', ' SEG-FICT-1 '),
  2, '8. por mensajería: entrega 2 equipos');
select is((select count(*)::int from public.trabajo_equipos where id in (pg_temp.f(1), pg_temp.f(2))
            and situacion = 'ENTREGADO' and entregado_en = current_date - 2), 2,
  '9. quedan ENTREGADOS con la fecha de envío (D-T3 = A: entregado al dárselo a la agencia)');
select is((select count(*)::int from public.transportes), 1, '10. se crea un transporte');
select is((select row(sentido, medio, contenido, estado, agencia, seguimiento, fecha_salida, fecha_llegada)::text from public.transportes),
  row('SALIDA', 'AGENCIA_NUESTRA', 'EQUIPOS', 'EN_CAMINO', 'Agencia ficticia', 'SEG-FICT-1', current_date - 2, null::date)::text,
  '11. de SALIDA, agencia nuestra, en camino, con agencia, nº de seguimiento y fecha de salida');
select is((select filas from public.transportes), array[pg_temp.f(1), pg_temp.f(2)], '12. con las filas entregadas');
select is((select clave_envio from public.transportes), '00000000-0000-4000-8000-0000000a1010'::uuid, '13. enlazado a la entrega por su clave');
select is((select creado_por from public.transportes), '00000000-0000-0000-0000-0000000a1032'::uuid, '14. con su autor');
select is((select datos - 'transporte_id' from public.eventos where clave_operacion = '00000000-0000-4000-8000-0000000a1010'),
  jsonb_build_object('trabajo_id', pg_temp.t(), 'fecha', current_date - 2, 'filas', 2, 'ids', jsonb_build_array(pg_temp.f(1), pg_temp.f(2)),
    'medio', 'MENSAJERIA', 'agencia', 'Agencia ficticia', 'seguimiento', 'SEG-FICT-1'),
  '15. el evento guarda el medio, la agencia y el nº de seguimiento');
select is((select (datos ->> 'transporte_id')::bigint from public.eventos where clave_operacion = '00000000-0000-4000-8000-0000000a1010'),
  (select id from public.transportes), '16. y el transporte');

-- 17-20. Reintento por clave y evento
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1010', pg_temp.t(), current_date - 2,
  array[pg_temp.f(1), pg_temp.f(2)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'MENSAJERIA', 'Agencia ficticia', 'SEG-FICT-1'),
  2, '17. reintento idéntico: devuelve lo mismo');
select is((select count(*)::int from public.transportes), 1, '18. y no duplica el transporte');
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1010', pg_temp.t(), current_date - 2,
  array[pg_temp.f(1), pg_temp.f(2)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'MENSAJERIA', 'Agencia ficticia', 'SEG-FICT-2') $$,
  'P0001', 'La clave 00000000-0000-4000-8000-0000000a1010 ya se usó con otros datos', '19. misma clave con otro nº de seguimiento: no');
select throws_ok($$ select public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1010', pg_temp.t(), current_date - 2,
  array[pg_temp.f(1), pg_temp.f(2)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'EN_MANO', null, null) $$,
  'P0001', 'La clave 00000000-0000-4000-8000-0000000a1010 ya se usó con otros datos', '20. misma clave con otro medio: no');

-- 21. Una entrega por mensajería no lleva justificante de firma
select throws_ok($$ select public.fn_justificante_registrar('00000000-0000-4000-8000-0000000a1f10', '00000000-0000-4000-8000-0000000a1010',
  array[pg_temp.f(1), pg_temp.f(2)], 2, null, 'El cliente no está', '00000000-0000-0000-0000-0000000a1032', 'OFICINA') $$, 'P0001',
  'Una entrega por mensajería no lleva justificante de firma: consta el envío (agencia y nº de seguimiento)',
  '21. justificante de una entrega por mensajería: no');

-- 22-23. Sin nº de seguimiento también vale (opcional) y queda vacío
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1011', pg_temp.t(), current_date,
  array[pg_temp.f(3)], '00000000-0000-0000-0000-0000000a1031', 'OFICINA', 'MENSAJERIA', 'Agencia ficticia', '  '),
  1, '22. administración, por mensajería sin nº de seguimiento: sí');
select ok((select seguimiento is null from public.transportes where clave_envio = '00000000-0000-4000-8000-0000000a1011')
  and not (select datos ? 'seguimiento' from public.eventos where clave_operacion = '00000000-0000-4000-8000-0000000a1011'),
  '23. sin nº de seguimiento: vacío en el transporte y fuera del evento');

-- 24-25. La llegada del envío se confirma después como cualquier transporte (oficina)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a1032","role":"authenticated"}', true);
select is(public.fn_transporte_llegada('00000000-0000-4000-8000-0000000a1020',
  (select id from public.transportes where clave_envio = '00000000-0000-4000-8000-0000000a1010'), current_date), 2,
  '24. la llegada del envío confirma 2 unidades');
reset role;
select is((select estado from public.transportes where clave_envio = '00000000-0000-4000-8000-0000000a1010'), 'RECIBIDO',
  '25. el transporte queda RECIBIDO');

-- 26-29. En mano (técnico): el evento guarda el medio y el justificante «Sin firma» lo copia
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1012', pg_temp.t(), current_date,
  array[pg_temp.f(4)], '00000000-0000-0000-0000-0000000a1033', 'MOVIL', 'EN_MANO', null, null), 1, '26. en mano (técnico): sí');
select is((select datos ->> 'medio' from public.eventos where clave_operacion = '00000000-0000-4000-8000-0000000a1012'), 'EN_MANO',
  '27. el evento guarda EN_MANO');
select ok(public.fn_justificante_registrar('00000000-0000-4000-8000-0000000a1f12', '00000000-0000-4000-8000-0000000a1012',
  array[pg_temp.f(4)], 1, null, 'El cliente no está', '00000000-0000-0000-0000-0000000a1033', 'MOVIL') > 0, '28. justificante sin firma: sí');
select is((select medio_entrega from public.justificantes where operacion_clave = '00000000-0000-4000-8000-0000000a1012'), 'EN_MANO',
  '29. el justificante dice EN_MANO');

-- 30-32. Lo recoge el cliente en el taller (oficina)
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1013', pg_temp.t(), current_date,
  array[pg_temp.f(5)], '00000000-0000-0000-0000-0000000a1032', 'OFICINA', 'RECOGE_CLIENTE', null, null), 1, '30. lo recoge el cliente: sí');
select ok(public.fn_justificante_registrar('00000000-0000-4000-8000-0000000a1f13', '00000000-0000-4000-8000-0000000a1013',
  array[pg_temp.f(5)], 1, null, 'No quiere firmar', '00000000-0000-0000-0000-0000000a1032', 'OFICINA') > 0, '31. su justificante: sí');
select is((select medio_entrega from public.justificantes where operacion_clave = '00000000-0000-4000-8000-0000000a1013'), 'RECOGE_CLIENTE',
  '32. su justificante dice RECOGE_CLIENTE');

-- 33-37. Sin medio (llamada de 6 parámetros, la de las apps anteriores y la de fn_transporte_enviar): como antes
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1014', pg_temp.t(), current_date,
  array[pg_temp.f(6)], '00000000-0000-0000-0000-0000000a1033', 'MOVIL'), 1, '33. sin medio: entrega como siempre');
select is((select datos from public.eventos where clave_operacion = '00000000-0000-4000-8000-0000000a1014'),
  jsonb_build_object('trabajo_id', pg_temp.t(), 'fecha', current_date, 'filas', 1, 'ids', jsonb_build_array(pg_temp.f(6))),
  '34. el evento queda exactamente como antes (sin medio)');
select is(public.fn_trabajo_entregar('00000000-0000-4000-8000-0000000a1014', pg_temp.t(), current_date,
  array[pg_temp.f(6)], '00000000-0000-0000-0000-0000000a1033', 'MOVIL'), 1, '35. su reintento devuelve lo mismo');
select ok(public.fn_justificante_registrar('00000000-0000-4000-8000-0000000a1f14', '00000000-0000-4000-8000-0000000a1014',
  array[pg_temp.f(6)], 1, null, 'El cliente no está', '00000000-0000-0000-0000-0000000a1033', 'MOVIL') > 0, '36. su justificante: sí');
select ok((select medio_entrega is null from public.justificantes where operacion_clave = '00000000-0000-4000-8000-0000000a1014'),
  '37. su justificante, sin medio (null)');

-- 38-40. Cola del móvil (fn_movil_ejecutar): pasa medio, agencia y nº de seguimiento; sin ellos, como antes
select is(public.fn_movil_ejecutar('00000000-0000-4000-8000-0000000a1015', 'trabajo_entregar',
  jsonb_build_object('trabajo_id', pg_temp.t(), 'fecha', current_date, 'filas', jsonb_build_array(pg_temp.f(7)),
    'medio', 'MENSAJERIA', 'agencia', 'Agencia ficticia', 'seguimiento', 'SEG-FICT-3'),
  '00000000-0000-0000-0000-0000000a1032', 'OFICINA'), to_jsonb(1), '38. la cola entrega por mensajería');
select is((select seguimiento from public.transportes where clave_envio = '00000000-0000-4000-8000-0000000a1015'), 'SEG-FICT-3',
  '39. con su nº de seguimiento en el transporte');
select is(public.fn_movil_ejecutar('00000000-0000-4000-8000-0000000a1016', 'trabajo_entregar',
  jsonb_build_object('trabajo_id', pg_temp.t(), 'fecha', current_date, 'filas', jsonb_build_array(pg_temp.f(8))),
  '00000000-0000-0000-0000-0000000a1033', 'MOVIL'), to_jsonb(1), '40. la cola sin medio (app anterior): entrega como siempre');

-- 41-42. Permisos y restricción del justificante
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text, text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text, text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.fn_capacidad_entrega_medio()', 'execute'),
  '41. la entrega con medio: authenticated sí, anon no');
select throws_ok($$ insert into public.justificantes (clave_operacion, operacion_clave, tipo, trabajo_id, fecha, firmado,
    motivo_sin_firma, cantidad_firmada, creado_por, medio_entrega)
  values (gen_random_uuid(), gen_random_uuid(), 'RECOGIDA', pg_temp.t(), current_date, false, 'Motivo ficticio', 1,
    '00000000-0000-0000-0000-0000000a1032', 'EN_MANO') $$, '23514', null, '42. una recogida no lleva medio de entrega');

-- 43-60. Con lo que ya hay en main (#585 custodia, #597 paradas resueltas, cola del móvil con conflictos), con las funciones
-- reales: el envío por mensajería solo mueve lo TERMINADO; no toca lo TRASLADADO ni lo dado de baja sin reparar.
create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
create function pg_temp.c(n int) returns uuid language sql immutable as
  $$ select ('00000000-0000-4000-8103-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.v(p text) returns bigint language sql security definer as $$ select v from k where n = p $$;
create function pg_temp.fila(p_trabajo text, p_equipo text) returns public.trabajo_equipos language sql security definer as
  $$ select * from public.trabajo_equipos where trabajo_id = pg_temp.v(p_trabajo) and equipo_id = pg_temp.v(p_equipo) and not anulado $$;
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 103', 'EM-103-' || n from public.centros c, generate_series(1, 4) n;
insert into k select 'e' || right(numero_serie, 1), id from public.equipos where numero_serie like 'EM-103-%';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a1032","role":"authenticated"}', true);
set local role authenticated;

-- Reparación con dos equipos: uno se da de baja sin reparar y el otro se termina y se envía.
insert into k values ('rep1', public.fn_trabajo_abrir(pg_temp.c(1), null, 'REP', 'IDENTIFICADOS', null, 'ficticio',
  array[pg_temp.v('e1'), pg_temp.v('e2')], null, 'OFICINA', (select min(id) from public.centros)));
select lives_ok($$ select public.fn_trabajo_recibir(pg_temp.c(2), (pg_temp.fila('rep1', 'e1')).id, null, 'MENSAJERIA_CLIENTE', null);
                   select public.fn_trabajo_recibir(pg_temp.c(3), (pg_temp.fila('rep1', 'e2')).id, null, 'MENSAJERIA_CLIENTE', null) $$,
  '43. la reparación recibe sus dos equipos en el taller');
select lives_ok($$ select public.fn_equipo_baja(pg_temp.c(4), pg_temp.v('e1'), 'RECICLAJE', 'El cliente acepta el reciclaje (ficticio)') $$,
  '44. uno se da de baja en el taller sin reparar');
select lives_ok($$ select public.fn_trabajo_equipo_terminar(pg_temp.c(5), (pg_temp.fila('rep1', 'e2')).id, current_date) $$, '45. el otro se termina');
select is(public.fn_trabajo_entregar(pg_temp.c(6), pg_temp.v('rep1'), current_date, null, null, 'OFICINA', 'MENSAJERIA', 'Agencia ficticia', 'SEG-FICT-4'),
  1, '46. por mensajería, todo lo entregable: solo sale el terminado');
reset role;
select ok((pg_temp.fila('rep1', 'e1')).baja_sin_reparar_en is not null and (pg_temp.fila('rep1', 'e1')).entregado_en is null
  and (pg_temp.fila('rep1', 'e1')).situacion <> 'ENTREGADO', '47. la baja sin reparar no se entrega ni pierde su marca');
select is((select filas from public.transportes where clave_envio = pg_temp.c(6)), array[(pg_temp.fila('rep1', 'e2')).id],
  '48. y no va en el transporte');

-- Reparación con dos equipos: uno pasa al mantenimiento (TRASLADADO) y el otro se envía.
set local role authenticated;
insert into k values ('rep2', public.fn_trabajo_abrir(pg_temp.c(10), null, 'REP', 'IDENTIFICADOS', null, 'ficticio',
  array[pg_temp.v('e3'), pg_temp.v('e4')], null, 'OFICINA', (select min(id) from public.centros)));
select lives_ok($$ select public.fn_trabajo_recibir(pg_temp.c(11), (pg_temp.fila('rep2', 'e3')).id, null, 'MENSAJERIA_CLIENTE', null);
                   select public.fn_trabajo_recibir(pg_temp.c(12), (pg_temp.fila('rep2', 'e4')).id, null, 'MENSAJERIA_CLIENTE', null) $$,
  '49. otra reparación recibe sus dos equipos');
insert into k values ('mtp', public.fn_trabajo_abrir(pg_temp.c(13), null, 'MTP', 'IDENTIFICADOS', null, 'ficticio',
  array[pg_temp.v('e3')], null, 'OFICINA', (select min(id) from public.centros), pg_temp.v('rep2')));
select is((pg_temp.fila('rep2', 'e3')).situacion, 'TRASLADADO', '50. uno pasa al mantenimiento: TRASLADADO en la reparación');
select lives_ok($$ select public.fn_trabajo_equipo_terminar(pg_temp.c(14), (pg_temp.fila('rep2', 'e4')).id, current_date) $$, '51. el otro se termina');
reset role;
insert into public.salidas (id, fecha, estado, tecnico_id) overriding system value
  values (910301, current_date, 'CONFIRMADA', '00000000-0000-0000-0000-0000000a1033');
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
  values (910301, '9001-01-01', pg_temp.v('rep2'), 1, 'ENTREGA', 'PENDIENTE');
set local role authenticated;
select is(public.fn_trabajo_entregar(pg_temp.c(15), pg_temp.v('rep2'), current_date, null, null, 'OFICINA', 'MENSAJERIA', 'Agencia ficticia', null),
  1, '52. por mensajería solo sale el terminado');
reset role;
select is((select row(resuelta_como, resuelta_por)::text from public.paradas where salida_id = 910301),
  row('HECHA'::text, '00000000-0000-0000-0000-0000000a1032'::uuid)::text, '53. la parada de entrega pendiente queda HECHA, por la oficina (#597)');
set local role authenticated;
select is(row((pg_temp.fila('rep2', 'e3')).situacion, (pg_temp.fila('mtp', 'e3')).situacion)::text, row('TRASLADADO'::text, 'EN_TALLER'::text)::text,
  '54. lo trasladado sigue TRASLADADO y bajo custodia del mantenimiento');
select throws_ok($$ select public.fn_trabajo_entregar(pg_temp.c(16), pg_temp.v('rep2'), current_date, array[(pg_temp.fila('rep2', 'e3')).id], null,
  'OFICINA', 'MENSAJERIA', 'Agencia ficticia', null) $$, 'P0001', null, '55. ni se puede enviar pidiéndolo por su fila');

-- Cola del móvil de verdad (fn_movil_enviar): en conflicto no se aplica, y administración la aplica después con su medio.
select lives_ok($$ select public.fn_trabajo_equipo_terminar(pg_temp.c(20), (pg_temp.fila('mtp', 'e3')).id, current_date) $$, '56. el mantenimiento termina el suyo');
-- Administración rectifica (y se vuelve a terminar) después de lo que la oficina dejó anotado.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a1031","role":"authenticated"}', true);
select public.fn_rectificar(pg_temp.c(21), 'trabajo_equipos', (pg_temp.fila('mtp', 'e3')).id, 'Prueba ficticia', 'EN_TALLER');
select public.fn_trabajo_equipo_terminar(pg_temp.c(24), (pg_temp.fila('mtp', 'e3')).id, current_date);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a1032","role":"authenticated"}', true);
select is(public.fn_movil_enviar(pg_temp.c(22), 'trabajo_entregar', jsonb_build_object('trabajo_id', pg_temp.v('mtp'), 'fecha', current_date,
  'filas', jsonb_build_array((pg_temp.fila('mtp', 'e3')).id), 'medio', 'MENSAJERIA', 'agencia', 'Agencia ficticia', 'seguimiento', 'SEG-FICT-5'),
  now() - interval '1 hour') ->> 'estado', 'CONFLICTO', '57. anotada antes de la rectificación: queda en CONFLICTO');
select is((select count(*)::int from public.transportes where trabajo_id = pg_temp.v('mtp')), 0, '58. sin transporte todavía');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a1031","role":"authenticated"}', true);
select is(public.fn_conflicto_resolver(pg_temp.c(23), (select max(id) from public.conflictos where trabajo_id = pg_temp.v('mtp')), 'APLICAR',
  'Se envió de verdad (ficticio)'), to_jsonb(1), '59. administración la aplica: se entrega');
select is((select row(agencia, seguimiento, estado, creado_por)::text from public.transportes where trabajo_id = pg_temp.v('mtp')),
  row('Agencia ficticia'::text, 'SEG-FICT-5'::text, 'EN_CAMINO'::text, '00000000-0000-0000-0000-0000000a1032'::uuid)::text,
  '60. con su agencia, su nº de seguimiento y el autor de la anotación');
reset role;

select * from finish();
rollback;
