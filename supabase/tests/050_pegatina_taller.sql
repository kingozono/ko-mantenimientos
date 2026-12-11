-- Pegatina del taller (#282): KO- y 5 cifras, única entre todos los equipos. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, n from public.clientes, (values ('01'), ('02')) x(n);
create function pg_temp.centro(p text) returns bigint language sql as $$ select id from public.centros where numero = p $$;

select lives_ok($$ insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.centro('01'), 'CAP-600', 'KO-00001') $$,
  'Un equipo con la pegatina KO-00001');
select throws_ok($$ insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.centro('02'), 'CAP-300', 'KO-00001') $$,
  'P0001', 'Esa pegatina ya está en otro equipo. Comprueba el número o usa otra pegatina.',
  'La misma pegatina en otro equipo, aunque sea de otro modelo y otro centro, no; aviso genérico');
-- El aviso no lleva datos del otro equipo: ni su id, ni su centro, ni su modelo, ni su cliente.
create function pg_temp.aviso_duplicado() returns text language plpgsql as $$
begin
  insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.centro('02'), 'CAP-300', 'KO-00001');
  return null;
exception when others then return sqlerrm;
end $$;
select ok((select a !~ (select id::text from public.equipos where numero_serie = 'KO-00001')
                and a !~* 'CAP-600|Cliente ficticio|9001|centro 01|equipo [0-9]'
           from (select pg_temp.aviso_duplicado() a) x),
  'El aviso de pegatina repetida no contiene datos del otro equipo');
select throws_ok($$ insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.centro('01'), 'CAP-600', 'KO-1') $$,
  '23514', null, 'KO con otro formato, no');
select throws_ok($$ insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.centro('01'), 'CAP-600', 'ko-00002') $$,
  '23514', null, 'En minúsculas, no: la app la guarda como KO-');
select lives_ok($$ insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.centro('01'), 'CAP-600', '00001'),
                                                                       (pg_temp.centro('01'), 'CAP-300', 'So-99') $$,
  'Números de fábrica, aunque tengan 5 cifras, siguen valiendo');

insert into public.equipos (centro_id, modelo, numero_serie, activo, baja_en) values (pg_temp.centro('02'), 'CAP-600', 'KO-00003', false, now());
select throws_ok($$ insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.centro('01'), 'CAP-600', 'KO-00003') $$,
  'P0001', null, 'Una pegatina de un equipo de baja no se reutiliza');
select throws_ok($$ update public.equipos set numero_serie = 'KO-00001' where numero_serie = '00001' $$,
  'P0001', null, 'Cambiar el número a una pegatina ya usada, no');
select lives_ok($$ update public.equipos set numero_serie = 'KO-00004' where numero_serie = '00001' $$,
  'Pasar un número a una pegatina libre, sí');
select is((select count(*)::int from public.equipos where numero_serie ~ '^KO-'), 3, 'Quedan tres pegatinas: 00001, 00003 y 00004');
select * from finish();
rollback;
