begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000035a1'), ('00000000-0000-0000-0000-0000000035a2'),
  ('00000000-0000-0000-0000-0000000035a3'), ('00000000-0000-0000-0000-0000000035a4');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000035a1', 'Administración', 'administracion'),
  ('00000000-0000-0000-0000-0000000035a2', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000035a3', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-0000000035a4', 'Otro técnico', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-0' || n, id, 12 from public.centros cross join generate_series(1, 3) n;

create temp table casos (n int primary key, id bigint not null);
grant select on casos to authenticated;
insert into casos select n, public.fn_trabajo_abrir(
  ('00000000-0000-0000-0000-0000000035b' || n)::uuid, '9001-01-0' || n,
  'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000035a2'
) from generate_series(1, 3) n;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000035a3' where id = (select id from casos where n = 1);
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000035a4' where id = (select id from casos where n = 3);

create function pg_temp.como(p_uuid text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uuid), true)
$$;
create function pg_temp.trabajo(p_n int) returns bigint language sql as $$ select id from casos where n = p_n $$;

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000035a2');
select is(public.fn_pedido_borrador_guardar('00000000-0000-0000-0000-0000000035c1', pg_temp.trabajo(1), 0,
  '[{"referencia":"ART-1","descripcion":"Servicio ficticio","cantidad_centesimas":100,"pvp_centimos":1250}]'),
  1, 'Oficina guarda el borrador');
select is((select registro_id from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000035c1'),
  pg_temp.trabajo(1)::text, 'El evento identifica el trabajo');
select is((select datos->>'revision' from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000035c1'),
  '1', 'El evento conserva la revisión');

select lives_ok($$ select * from public.fn_pedido_borrador_generar('00000000-0000-0000-0000-0000000035c2',
  pg_temp.trabajo(1), 1, date '2026-12-03') $$, 'Genera el fichero');
select is((select fichero_id from public.fn_pedido_borrador_generar('00000000-0000-0000-0000-0000000035c2',
  pg_temp.trabajo(1), 1, date '2026-12-03')),
  (select id from public.pedidos_ficheros where pg_temp.trabajo(1) = any(trabajo_ids)), 'Repetir devuelve el mismo fichero');
select throws_ok($$ select * from public.fn_pedido_borrador_generar('00000000-0000-0000-0000-0000000035c2',
  pg_temp.trabajo(1), 1, date '2026-12-04') $$,
  'P0001', 'La clave ya se usó con otros datos', 'Rechaza la misma clave con fecha distinta');

reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = '2026-12-03 14:00:00+00'
  where id = (select id from casos where n = 1);
set local role authenticated;
select is(public.fn_pedido_borrador_guardar('00000000-0000-0000-0000-0000000035c1', pg_temp.trabajo(1), 0,
  '[{"referencia":"ART-1","descripcion":"Servicio ficticio","cantidad_centesimas":100,"pvp_centimos":1250}]'),
  1, 'El mismo autor recupera la revisión tras cerrar el trabajo');
select throws_ok($$ select public.fn_pedido_borrador_guardar('00000000-0000-0000-0000-0000000035c3',
  pg_temp.trabajo(1), 1, '[{"referencia":"ART-1","cantidad_centesimas":200}]') $$,
  'P0001', 'Trabajo fuera de tu ámbito de pedidos', 'El cierre impide un guardado nuevo');
select * from finish();
rollback;
