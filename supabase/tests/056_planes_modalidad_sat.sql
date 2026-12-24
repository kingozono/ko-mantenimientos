-- #325: «Tipo de SAT» del plan (modalidad habitual). Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000ad01'), ('00000000-0000-0000-0000-00000000ad02'),
  ('00000000-0000-0000-0000-00000000ad03');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000ad01','Administración ficticia','administracion'),
 ('00000000-0000-0000-0000-00000000ad02','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000ad03','Técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,'01' from public.clientes;
insert into public.planes(id,centro_id,periodicidad_meses) select '9001-01-0' || n, id, 12 from public.centros cross join generate_series(1, 2) n;
create temp table k (n text primary key, v bigint);
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000056001', '9001-01-02', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}'));
grant select on k to authenticated;

select is((select count(*)::int from public.planes where modalidad_sat is not null), 0, '1. Los planes existentes quedan «Sin definir» (nulo)');
select ok('modalidad_sat' = any (public.fn_dato_columnas('planes', false)), '2. Es un campo editable del plan en datos maestros');

-- Administración la pone, la cambia y la quita (con evento)
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad01","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000056011','planes','9001-01-01',
  '{"modalidad_sat":"RUTA_TALLER"}','{"modalidad_sat":null}') $$, '3. Administración elige «SAT Ruta Taller»');
select is((select modalidad_sat from public.planes where id = '9001-01-01'), 'RUTA_TALLER', '4. Se guarda');
select lives_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000056012','planes','9001-01-01',
  '{"modalidad_sat":"MENSAJERIA"}','{"modalidad_sat":"RUTA_TALLER"}') $$, '5. Administración la cambia a «SAT Mensajería»');
select throws_ok($$ select public.fn_dato_editar('00000000-0000-0000-0000-000000056013','planes','9001-01-01',
  '{"modalidad_sat":"DIRECT"}','{"modalidad_sat":"MENSAJERIA"}') $$, '23503', null, '6. Un tipo que no existe se rechaza (desde 20261224120000, clave ajena a tipos_servicio)');
reset role;
select is((select count(*)::int from public.eventos where registro_id = '9001-01-01'
  and clave_operacion in ('00000000-0000-0000-0000-000000056011', '00000000-0000-0000-0000-000000056012')), 2,
  '7. Cada cambio deja su evento (autor y fecha)');

-- Oficina y técnico no la cambian
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad02","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.fn_dato_editar(gen_random_uuid(),'planes','9001-01-01',
  '{"modalidad_sat":"REMOTO"}','{"modalidad_sat":"MENSAJERIA"}') $$, 'P0001', 'Solo administración cambia datos maestros', '8. Oficina no la cambia');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad03","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.fn_dato_editar(gen_random_uuid(),'planes','9001-01-01',
  '{"modalidad_sat":"REMOTO"}','{"modalidad_sat":"MENSAJERIA"}') $$, 'P0001', 'Solo administración cambia datos maestros', '9. El técnico no la cambia');
select throws_ok($$ update public.planes set modalidad_sat = 'REMOTO' where id = '9001-01-01' $$, '42501', null,
  '10. El técnico tampoco escribe directamente');
reset role;
select is((select modalidad_sat from public.planes where id = '9001-01-01'), 'MENSAJERIA', '11. Sigue la de administración');

-- Es la modalidad del plan: no toca los trabajos
create temp table antes as select to_jsonb(t) as j from public.trabajos t where t.id = (select v from k where n = 't');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad01","role":"authenticated"}',true);
set local role authenticated;
select public.fn_dato_editar('00000000-0000-0000-0000-000000056014','planes','9001-01-02','{"modalidad_sat":"REMOTO"}','{"modalidad_sat":null}');
reset role;
select is((select to_jsonb(t) from public.trabajos t where t.id = (select v from k where n = 't')), (select j from antes),
  '12. Cambiar la modalidad del plan no toca su trabajo abierto');
select * from finish();
rollback;
