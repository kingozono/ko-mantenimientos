begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000034a1'), ('00000000-0000-0000-0000-0000000034a2'),
  ('00000000-0000-0000-0000-0000000034a3'), ('00000000-0000-0000-0000-0000000034a4');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000034a1', 'Administración', 'administracion'),
  ('00000000-0000-0000-0000-0000000034a2', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000034a3', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-0000000034a4', 'Otro técnico', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-0' || n, id, 12 from public.centros cross join generate_series(1, 3) n;

create temp table casos (n int primary key, id bigint not null);
grant select on casos to authenticated;
insert into casos select n, public.fn_trabajo_abrir(
  ('00000000-0000-0000-0000-0000000034b' || n)::uuid, '9001-01-0' || n,
  'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000034a2'
) from generate_series(1, 3) n;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000034a3' where id = (select id from casos where n = 1);
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000034a4' where id = (select id from casos where n = 3);

create function pg_temp.como(p_uuid text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uuid), true)
$$;
create function pg_temp.trabajo(p_n int) returns bigint language sql as $$ select id from casos where n = p_n $$;

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000034a2');
select is(public.fn_pedido_borrador_guardar('00000000-0000-0000-0000-0000000034c1', pg_temp.trabajo(1), 0,
  '[{"referencia":"ART-1","descripcion":"Servicio ficticio","cantidad_centesimas":100,"pvp_centimos":1250}]'),
  1, 'Oficina fija el precio');

select pg_temp.como('00000000-0000-0000-0000-0000000034a3');
select lives_ok($$ select public.fn_pedido_borrador_abrir(pg_temp.trabajo(2)) $$, 'El técnico ve un trabajo sin asignar');
select throws_ok($$ select public.fn_pedido_borrador_abrir(pg_temp.trabajo(3)) $$,
  'P0001', 'Trabajo fuera de tu ámbito de pedidos', 'El técnico no ve un trabajo ajeno');
select throws_ok($$ select public.fn_pedido_borrador_abrir(-1) $$,
  'P0001', 'Trabajo fuera de tu ámbito de pedidos', 'No puede preparar sin trabajo');
select throws_ok($$ select public.fn_pedido_borrador_guardar('00000000-0000-0000-0000-0000000034c2',
  pg_temp.trabajo(1), 1, '[{"referencia":"ART-1","cantidad_centesimas":200,"pvp_centimos":3}]') $$,
  'P0001', 'Líneas incorrectas o cambios de precio sin permiso', 'El técnico no puede fijar el precio por RPC');
select is(public.fn_pedido_borrador_guardar('00000000-0000-0000-0000-0000000034c3', pg_temp.trabajo(1), 1,
  '[{"referencia":"ART-1","descripcion":"Servicio ficticio","cantidad_centesimas":200}]'), 2,
  'El técnico guarda cantidades en su trabajo');
-- 24/12: el técnico ya no recibe el precio; que se conserva lo comprueba también la 112.
select is(public.fn_pedido_borrador_abrir(pg_temp.trabajo(1))->'lineas'->0->>'pvp_centimos', null, 'El técnico no ve el precio fijado');
select throws_ok($$ select * from public.fn_pedido_borrador_generar('00000000-0000-0000-0000-0000000034c4',
  pg_temp.trabajo(1), 2, date '2026-12-03') $$,
  'P0001', 'Solo oficina y administración generan pedidos', 'El técnico no genera el TXT');

select pg_temp.como('00000000-0000-0000-0000-0000000034a2');
select lives_ok($$ select * from public.fn_pedido_borrador_generar('00000000-0000-0000-0000-0000000034c5',
  pg_temp.trabajo(1), 2, date '2026-12-03') $$, 'Oficina genera el TXT y conserva el trabajo');
select throws_ok($$ select public.fn_pedidos_marcar_importado('00000000-0000-0000-0000-0000000034c6', -1) $$,
  'P0001', 'Solo administración puede realizar esta operación del pedido', 'Oficina no marca importado');
select throws_ok($$ select public.fn_pedidos_retirar('00000000-0000-0000-0000-0000000034c7', -1, 'Motivo ficticio') $$,
  'P0001', 'Solo administración puede realizar esta operación del pedido', 'Oficina no retira un fichero');
select throws_ok($$ select public.fn_pedidos_confirmar_revision('00000000-0000-0000-0000-0000000034c8', -1, 'Motivo ficticio') $$,
  'P0001', 'Solo administración puede realizar esta operación del pedido', 'Oficina no confirma una revisión');

select pg_temp.como('00000000-0000-0000-0000-0000000034a1');
select lives_ok($$ select public.fn_pedidos_marcar_importado('00000000-0000-0000-0000-0000000034c9',
  (select id from public.pedidos_ficheros where pg_temp.trabajo(1) = any(trabajo_ids))) $$,
  'Administración marca importado');
select * from finish();
rollback;
