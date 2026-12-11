-- Historial de recogidas (#324): el evento de recogida guarda qué filas, equipos y cantidades se recogieron.
-- Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-0' || n, id, 12 from public.centros cross join generate_series(1, 2) n;
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'CAP-600', 'FIC-324' from public.centros;

create temp table k (n text primary key, v bigint);
insert into k values ('i', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000055001', '9001-01-01', 'MANTENIMIENTO', 'IDENTIFICADOS',
  null, null, array[(select id from public.equipos where numero_serie = 'FIC-324')]));
insert into k values ('c', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000055002', '9001-01-02', 'MANTENIMIENTO', 'CANTIDAD', 3, null, '{}'));

select is(public.fn_trabajo_recoger('00000000-0000-0000-0000-000000055011', (select v from k where n = 'i'), date '2026-12-11'), 1,
  'Identificado: se recoge su fila');
select is((select datos -> 'equipos' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000055011'),
  jsonb_build_array(jsonb_build_object('fila', (select id from public.trabajo_equipos where trabajo_id = (select v from k where n = 'i')),
    'equipo_id', (select id from public.equipos where numero_serie = 'FIC-324'), 'cantidad', 1)),
  'El evento guarda la fila, el equipo y la cantidad');
select is(public.fn_trabajo_recoger('00000000-0000-0000-0000-000000055012', (select v from k where n = 'c'), date '2026-12-11'), 1,
  'Por cantidad: se recoge el bloque');
select is((select (datos -> 'equipos' -> 0 ->> 'cantidad')::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000055012'), 3,
  'Bloque sin identificar: cantidad 3, sin equipo');
select is((select datos ->> 'filas' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000055012'), '1',
  'Se sigue guardando el número de filas, como antes');
select is(public.fn_trabajo_recoger('00000000-0000-0000-0000-000000055012', (select v from k where n = 'c'), date '2026-12-11'), 0,
  'Reintento con la misma clave: no duplica el evento ni mueve nada');
select * from finish();
rollback;
