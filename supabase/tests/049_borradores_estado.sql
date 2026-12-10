-- Estado del borrador por trabajo (#251). Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000049a1'), ('00000000-0000-0000-0000-0000000049a2'),
  ('00000000-0000-0000-0000-0000000049a3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000049a1', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-0000000049a2', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-0000000049a3', 'Otro técnico ficticio', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-0' || n, id, 12 from public.centros cross join generate_series(1, 4) n;

create temp table casos (n int primary key, id bigint not null);
grant select on casos to authenticated;
insert into casos select n, public.fn_trabajo_abrir(
  ('00000000-0000-0000-0000-0000000049b' || n)::uuid, '9001-01-0' || n,
  'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000049a1'
) from generate_series(1, 4) n;
-- 1: del técnico, sin borrador · 2: sin técnico, borrador guardado · 3: del técnico, pedido generado
-- 4: de otro técnico, con borrador guardado
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000049a2' where id in (select id from casos where n in (1, 3));
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000049a3' where id = (select id from casos where n = 4);

create function pg_temp.como(p_uuid text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uuid), true)
$$;
create function pg_temp.trabajo(p_n int) returns bigint language sql as $$ select id from casos where n = p_n $$;

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000049a1');
select public.fn_pedido_borrador_guardar(('00000000-0000-0000-0000-0000000049c' || n)::uuid, pg_temp.trabajo(n), 0,
  '[{"referencia":"ART-1","descripcion":"Servicio ficticio","cantidad_centesimas":100,"pvp_centimos":1250}]')
from generate_series(2, 4) n;
select * from public.fn_pedido_borrador_generar('00000000-0000-0000-0000-0000000049d1', pg_temp.trabajo(3), 1, date '2026-12-08');

select results_eq($$ select trabajo_id, revision, bloqueado from public.fn_pedido_borradores_estado()
                     where trabajo_id in (select id from casos) $$,
  $$ select id, case when n = 1 then 0 else 1 end, n = 3 from casos order by id $$,
  'Oficina ve el estado de todos los trabajos abiertos');

select pg_temp.como('00000000-0000-0000-0000-0000000049a2');
select results_eq($$ select trabajo_id from public.fn_pedido_borradores_estado() $$,
  $$ select id from casos where n in (1, 2, 3) order by id $$,
  'El técnico solo ve sus trabajos y los que no tienen técnico');
select is((select revision from public.fn_pedido_borradores_estado() where trabajo_id = pg_temp.trabajo(1)), 0,
  'Sin borrador guardado: revisión 0');
select is((select bloqueado from public.fn_pedido_borradores_estado() where trabajo_id = pg_temp.trabajo(1)), false,
  'Sin borrador guardado: no bloqueado');
select is((select revision from public.fn_pedido_borradores_estado() where trabajo_id = pg_temp.trabajo(2)), 1,
  'Borrador guardado: revisión 1');
select is((select bloqueado from public.fn_pedido_borradores_estado() where trabajo_id = pg_temp.trabajo(3)), true,
  'Pedido generado: bloqueado');

reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select id from casos where n = 2);
set local role authenticated;
select is((select count(*)::int from public.fn_pedido_borradores_estado() where trabajo_id = pg_temp.trabajo(2)), 0,
  'Un trabajo cerrado no sale');

select pg_temp.como('00000000-0000-0000-0000-000000004999');
select throws_ok($$ select * from public.fn_pedido_borradores_estado() $$,
  'P0001', 'Usuario sin perfil activo', 'Sin perfil activo no hay estado');
select * from finish();
rollback;
