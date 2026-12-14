-- #SEG · fn_trabajo_recoger: el autor que queda es el de la sesión aunque se pase otro p_autor (como 071, casos de autor).
-- Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000072a1'), ('00000000-0000-0000-0000-0000000072a2'),
  ('00000000-0000-0000-0000-0000000072a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000072a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000072a2', 'Técnico del trabajo', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000072a3', 'Otro técnico', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '72', 'Centro ficticio 72' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-72-01', id, 12, 'IDENTIFICADOS', 'ACTIVO' from public.centros where numero = '72';
insert into public.equipos (centro_id, modelo, numero_serie)
select id, 'Generador ficticio', 'FIC-72-' || n from public.centros, generate_series(1, 2) n where numero = '72';
insert into public.plan_equipos (plan_id, equipo_id) select '9001-72-01', id from public.equipos where numero_serie like 'FIC-72-%';
create temp table k as select public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000072b1', '9001-72-01', 'MANTENIMIENTO', 'IDENTIFICADOS',
  null, null, array(select id from public.equipos where numero_serie like 'FIC-72-%' order by id),
  '00000000-0000-0000-0000-0000000072a1', 'OFICINA') as id;
grant select on k to authenticated;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000072a2' where id = (select id from k);

-- El técnico del trabajo recoge desde su sesión pero pasa como autor a otro técnico.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000072a2","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000072b2', (select id from k), current_date,
  '00000000-0000-0000-0000-0000000072a3', 'MOVIL') $$, '1. el técnico del trabajo puede registrar la recogida');
reset role;

select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select id from k) and situacion = 'RECOGIDO'), 2,
  '2. los dos equipos quedan recogidos');
select is((select array_agg(distinct actualizado_por::text) from public.trabajo_equipos where trabajo_id = (select id from k)),
  array['00000000-0000-0000-0000-0000000072a2'], '3. los equipos llevan como autor al de la sesión, no al p_autor que se pasó');
select is((select autor::text from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000072b2'),
  '00000000-0000-0000-0000-0000000072a2', '4. el evento de la recogida lleva el autor de la sesión');

-- Otro técnico no puede recoger un trabajo que no es suyo (ya lo impide fn_trabajo_abierto).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000072a3","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000072b3', (select id from k), current_date,
  '00000000-0000-0000-0000-0000000072a2', 'MOVIL') $$, null, null, '5. otro técnico no puede recoger un trabajo ajeno, ni pasando el autor del dueño');
reset role;

select * from finish();
rollback;
