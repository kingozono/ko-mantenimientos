-- #151. Cierre del trabajo con fechas simuladas y cliente ficticio 9001.
begin;
-- Fechas fijas de diciembre de 2026: «hoy» para la fecha de entrega (#247).
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000032a1'),
  ('00000000-0000-0000-0000-0000000032a2'),
  ('00000000-0000-0000-0000-0000000032a3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000032a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000032a2', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-0000000032a3', 'Administración', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, donde_se_hace)
select '9001-01-01', id, 12, 'CANTIDAD', 2, 'TALLER' from public.centros
union all
select '9001-01-02', id, 12, 'CANTIDAD', 1, 'CENTRO' from public.centros;

create temp table casos (nombre text primary key, id bigint not null);
grant select, insert on casos to authenticated;
create function pg_temp.como(p_usuario text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_usuario), true)
$$;
create function pg_temp.id(p_nombre text) returns bigint language sql as $$
  select id from casos where nombre = p_nombre
$$;

insert into casos values
  ('taller', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000032b1', '9001-01-01', 'MANTENIMIENTO',
    'CANTIDAD', 2, null, '{}', '00000000-0000-0000-0000-0000000032a1')),
  ('centro', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000032b2', '9001-01-02', 'MANTENIMIENTO',
    'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000032a3'));
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000032a2'
where id = pg_temp.id('taller');
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = date '2026-12-01';
with parcial as (
  insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, creado_por)
  values ('9001-01-01', pg_temp.id('taller'), 'MANTENIMIENTO', 'PARCIAL', date '2026-11-30',
          '00000000-0000-0000-0000-0000000032a2')
  returning id
)
insert into casos select 'parcial', id from parcial;

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000032a2');
select lives_ok($$ select public.fn_rectificar('00000000-0000-0000-0000-0000000032c1',
  'servicios', pg_temp.id('parcial'), 'Rectificación ficticia') $$, 'El técnico rectifica mientras está abierto');
select is((select motivo_no_cerrable from public.v_trabajos_progreso where trabajo_id = pg_temp.id('taller')),
  'Solo oficina y administración cierran trabajos', 'La vista informa del permiso del técnico');
select throws_ok($$ select public.fn_trabajo_cerrar('00000000-0000-0000-0000-0000000032c2',
  pg_temp.id('taller'), null, '00000000-0000-0000-0000-0000000032a1') $$,
  'P0001', 'Solo oficina y administración cierran trabajos', 'El técnico no puede cerrar pasando otro autor');

select pg_temp.como('00000000-0000-0000-0000-0000000032a1');
select is((select motivo_no_cerrable from public.v_trabajos_progreso where trabajo_id = pg_temp.id('taller')),
  'Falta registrar el resultado REALIZADO', 'La vista exige un resultado vigente');
select throws_ok($$ select public.fn_trabajo_cerrar('00000000-0000-0000-0000-0000000032c2', pg_temp.id('taller')) $$,
  'P0001', 'Falta registrar el resultado REALIZADO', 'El cierre requiere el resultado');
select throws_ok($$ select public.fn_trabajo_cerrar('00000000-0000-0000-0000-0000000032c2', -1) $$,
  'P0001', 'El trabajo no existe', 'Un trabajo inexistente se distingue');

reset role;
select set_config('request.jwt.claims', '{}', true);
insert into casos values ('realizado', public.fn_trabajo_registrar_resultado(
  '00000000-0000-0000-0000-0000000032c3', pg_temp.id('taller'), date '2026-12-01',
  true, null, null, '00000000-0000-0000-0000-0000000032a2'));

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000032a1');
select is((select motivo_no_cerrable from public.v_trabajos_progreso where trabajo_id = pg_temp.id('taller')),
  'Quedan 2 equipos por entregar', 'La vista cuenta unidades en una fila agrupada');
select throws_ok($$ select public.fn_trabajo_cerrar('00000000-0000-0000-0000-0000000032c2', pg_temp.id('taller')) $$,
  'P0001', 'Quedan 2 equipos por entregar', 'El cierre de taller exige la entrega');
select public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000032c4', pg_temp.id('taller'), date '2026-12-02', null);
select is((select se_puede_cerrar from public.v_trabajos_progreso where trabajo_id = pg_temp.id('taller')),
  true, 'La vista habilita el cierre tras la entrega');
select is((select motivo_no_cerrable from public.v_trabajos_progreso where trabajo_id = pg_temp.id('taller')),
  null::text, 'Un cierre permitido no tiene motivo de bloqueo');
select is(public.fn_trabajo_cerrar('00000000-0000-0000-0000-0000000032c2', pg_temp.id('taller'), 'Nota ficticia'),
  pg_temp.id('taller'), 'Oficina cierra y recibe el identificador');
select is(public.fn_trabajo_cerrar('00000000-0000-0000-0000-0000000032c2', pg_temp.id('taller'), 'Nota ficticia'),
  pg_temp.id('taller'), 'El mismo reintento devuelve el mismo identificador');
select throws_ok($$ select public.fn_trabajo_cerrar('00000000-0000-0000-0000-0000000032c5', pg_temp.id('taller')) $$,
  'P0001', 'El trabajo ya está cerrado', 'Una clave nueva no cierra otra vez');
select is((select motivo_no_cerrable from public.v_trabajos_progreso where trabajo_id = pg_temp.id('taller')),
  'El trabajo ya está cerrado', 'La vista refleja el cierre');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_cerrar' and registro_id = pg_temp.id('taller')::text),
  1, 'Hay un solo evento de cierre');

select pg_temp.como('00000000-0000-0000-0000-0000000032a2');
select throws_ok($$ select public.fn_rectificar('00000000-0000-0000-0000-0000000032c6',
  'servicios', pg_temp.id('realizado'), 'Rectificación ficticia') $$, 'P0001',
  'Solo puedes rectificar tus registros mientras el trabajo está abierto', 'El técnico no rectifica después del cierre');

select pg_temp.como('00000000-0000-0000-0000-0000000032a3');
select lives_ok($pedido$ select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000032c7',
  '[{"plan_id":"9001-01-01","lineas":[{"referencia":"ART-1","cantidad_centesimas":200,"pvp_centimos":1000}]}]',
  date '2027-12-01') $pedido$, 'El mismo plan admite el siguiente pedido tras el cierre');
select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-0000000032c8', pg_temp.id('centro'),
  date '2026-12-01', true);
select is(public.fn_trabajo_cerrar('00000000-0000-0000-0000-0000000032c9', pg_temp.id('centro')),
  pg_temp.id('centro'), 'Administración cierra el trabajo en centro sin devolución de taller');

select * from finish();
rollback;
