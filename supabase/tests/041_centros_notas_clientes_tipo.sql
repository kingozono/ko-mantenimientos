-- #188: horario y comentarios del centro; tipo de cliente. Datos ficticios del cliente 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000ac01'), ('00000000-0000-0000-0000-00000000ac02'),
  ('00000000-0000-0000-0000-00000000ac03');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000ac01','Administración ficticia','administracion'),
 ('00000000-0000-0000-0000-00000000ac02','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000ac03','Técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,'01' from public.clientes;

select is((select tipo from public.clientes where codigo_erp='9001'), null::text, 'Un cliente existente queda sin indicar');
select is((select horario||comentario_tecnico from public.centros where numero='01'), null::text, 'Horario y comentario del técnico son opcionales');

-- Oficina guarda los tres campos
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac02","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a1',
  (select id from public.centros where numero='01'), '  L-V 8:00-14:00  ', 'Llamar al llegar', 'Cliente exigente: avisar a administración') $$,
  'Oficina guarda horario y comentarios');
select is((select horario from public.centros where numero='01'), 'L-V 8:00-14:00', 'El horario se guarda sin espacios sobrantes');
select is((select comentario_tecnico from public.centros where numero='01'), 'Llamar al llegar', 'Se guarda el comentario para el técnico');
select is((select comentario_administracion from public.centros_notas_oficina), 'Cliente exigente: avisar a administración', 'Se guarda el comentario para administración');
select is((select count(*)::int from public.centros_notas_oficina), 1, 'Oficina lee el comentario para administración');
select is((select datos->'campos'->'horario'->>'despues' from public.eventos where tipo='centro_notas_guardar'), 'L-V 8:00-14:00',
  'El historial guarda el valor nuevo');
select is((select (datos->'campos'->'horario'->'antes')::text from public.eventos where tipo='centro_notas_guardar'), 'null',
  'El historial guarda el valor anterior');

-- Reintento con la misma clave y datos: no duplica; con otros datos: se rechaza
select lives_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a1',
  (select id from public.centros where numero='01'), '  L-V 8:00-14:00  ', 'Llamar al llegar', 'Cliente exigente: avisar a administración') $$,
  'El reintento no falla');
select is((select count(*)::int from public.eventos where tipo='centro_notas_guardar'), 1, 'El reintento no duplica el evento');
select throws_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a1',
  (select id from public.centros where numero='01'), 'OTRO HORARIO') $$, 'P0001', null, 'La misma clave con otros datos se rechaza');

-- Cambios parciales: null no toca; vacío borra
select lives_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a2',
  (select id from public.centros where numero='01'), null, '', null) $$, 'Texto vacío borra el comentario del técnico');
select is((select comentario_tecnico from public.centros where numero='01'), null::text, 'El comentario del técnico queda vacío');
select is((select horario from public.centros where numero='01'), 'L-V 8:00-14:00', 'Lo que no se envía no cambia');
select throws_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a3',
  (select id from public.centros where numero='01')) $$, 'P0001', 'No hay nada que guardar', 'Sin campos no hay operación');
-- Una llamada sin cambios también deja usada su clave
select lives_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a9',
  (select id from public.centros where numero='01'), 'L-V 8:00-14:00') $$, 'Una llamada sin cambios no falla');
select throws_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a9',
  (select id from public.centros where numero='01'), 'HORARIO DISTINTO') $$, 'P0001', null, 'La clave de una llamada sin cambios no admite otros datos');
select throws_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a4',
  (select id from public.centros where numero='01'), repeat('X',1001)) $$, '23514', null, 'El horario no pasa de 1.000 caracteres');
select throws_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a5',
  (select id from public.centros where numero='01'), null, repeat('X',1001)) $$, '23514', null, 'El comentario del técnico no pasa de 1.000');
select throws_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000a6',
  (select id from public.centros where numero='01'), null, null, repeat('X',2001)) $$, '23514', null, 'El comentario de administración no pasa de 2.000');
reset role;

-- El técnico: ve horario y comentario del técnico; nunca el de administración; no escribe
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac03","role":"authenticated"}',true);
set local role authenticated;
select is((select horario from public.centros where numero='01'), 'L-V 8:00-14:00', 'El técnico ve el horario');
select is((select count(*)::int from public.centros_notas_oficina), 0, 'El técnico no lee el comentario para administración');
select is((select count(*)::int from public.eventos where tipo='centro_notas_guardar'), 0, 'El técnico no lee el historial de esos cambios');
select throws_ok($$ select public.fn_centro_notas_guardar(gen_random_uuid(),
  (select id from public.centros where numero='01'), 'HORARIO DEL TECNICO') $$, 'P0001', 'Perfil sin permiso para guardar las notas del centro',
  'El técnico no guarda las notas');
select throws_ok($$ insert into public.centros_notas_oficina(centro_id, comentario_administracion)
  values ((select id from public.centros where numero='01'), 'X') $$, '42501', null, 'El técnico no escribe directamente en la tabla');
reset role;

-- Administración: datos maestros (horario, comentario del técnico, tipo de cliente)
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac01","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ select public.fn_dato_editar(gen_random_uuid(),'centros',
 (select id::text from public.centros where numero='01'),
 '{"horario":"Cerrado en agosto"}','{"horario":"L-V 8:00-14:00"}') $$, 'Administración edita el horario desde datos maestros');
-- Administración también guarda los tres campos con fn_centro_notas_guardar
select lives_ok($$ select public.fn_centro_notas_guardar('00000000-0000-4000-8000-0000000000b1',
  (select id from public.centros where numero='01'), 'Horario de administración', 'Comentario técnico de administración',
  'Comentario de administración') $$, 'Administración guarda horario y comentarios con fn_centro_notas_guardar');
select is((select horario from public.centros where numero='01'), 'Horario de administración', 'Administración guarda el horario');
select is((select comentario_tecnico from public.centros where numero='01'), 'Comentario técnico de administración',
  'Administración guarda el comentario para el técnico');
select is((select comentario_administracion from public.centros_notas_oficina), 'Comentario de administración',
  'Administración guarda el comentario para administración');

-- El alta se prueba con el mismo código ficticio 9001: se retira antes la fila inicial (la prueba es una transacción).
reset role;
delete from public.centros_notas_oficina;
delete from public.centros where cliente_id = (select id from public.clientes where codigo_erp='9001');
delete from public.clientes where codigo_erp='9001';
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac01","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.fn_dato_crear(gen_random_uuid(),'clientes', '{"codigo_erp":"9001","nombre":"Cliente ficticio"}') $$,
  'P0001', 'Indica si el cliente es Particular o Empresa', 'El alta de un cliente exige el tipo');
select lives_ok($$ select public.fn_dato_crear(gen_random_uuid(),'clientes',
 '{"codigo_erp":"9001","nombre":"Cliente ficticio","tipo":"EMPRESA"}') $$, 'El alta con tipo se admite');
select lives_ok($$ select public.fn_dato_editar(gen_random_uuid(),'clientes',
 (select id::text from public.clientes where codigo_erp='9001'), '{"tipo":"PARTICULAR"}', '{"tipo":"EMPRESA"}') $$,
 'Se puede cambiar el tipo');
select throws_ok($$ select public.fn_dato_editar(gen_random_uuid(),'clientes',
 (select id::text from public.clientes where codigo_erp='9001'), '{"tipo":"OTRO"}', '{"tipo":"PARTICULAR"}') $$,
 '23514', null, 'Un tipo distinto de Particular o Empresa se rechaza');
reset role;

-- anon: nada
set local role anon;
select throws_ok($$ select public.fn_centro_notas_guardar(gen_random_uuid(), 1, 'X') $$, '42501', null, 'anon no ejecuta la función');
reset role;

select * from finish();
rollback;
