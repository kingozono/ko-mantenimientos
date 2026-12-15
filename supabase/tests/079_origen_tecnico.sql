-- Origen de entrada «Lo trae el técnico» (20261215180000_origen_tecnico). Decisión del administrador (15/12, 09:44): va aparte de la
-- migración de transportes. Aquí van las pruebas que dependen de esa migración: el origen TECNICO en fn_trabajo_recibir y su uso
-- por la llegada de un transporte con medio TECNICO. (Antes: caso 20 de 046 y J17 de 077.) Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000079a1');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000079a1', 'Oficina ficticia', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '01', 'Centro ficticio 01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, modalidad_sat)
  select '9001-01-01', id, 12, 'IDENTIFICADOS', 'ACTIVO', 'TALLER' from public.centros;
insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-01-01', 'REPARACION', 'TALLER'), ('9001-01-01', 'MANTENIMIENTO', 'TALLER');
create temp table tj as select row_number() over (order by id) n, id from public.trabajos;
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion)
select id, 1, 'EN_CLIENTE' from tj;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000079a1","role":"authenticated"}';

-- fn_trabajo_recibir
select is(public.fn_trabajo_recibir('00000000-0000-4000-8000-000000079001', (select min(id) from public.trabajo_equipos), null,
  'TECNICO', null, '00000000-0000-0000-0000-0000000079a1') is not null, true, '1. fn_trabajo_recibir acepta el origen TECNICO');
select is((select datos ->> 'origen_entrada' from public.eventos where clave_operacion = '00000000-0000-4000-8000-000000079001'), 'TECNICO',
  '2. el evento guarda el origen TECNICO');
select throws_ok($$ select public.fn_trabajo_recibir('00000000-0000-4000-8000-000000079002', (select max(id) from public.trabajo_equipos), null,
  'DRON', null, '00000000-0000-0000-0000-0000000079a1') $$, 'P0001', 'Origen de la entrada no válido: DRON',
  '3. un origen fuera de la lista sigue rechazado (antes, caso 20 de 046)');
select throws_ok($$ select public.fn_trabajo_recibir('00000000-0000-4000-8000-000000079003', (select max(id) from public.trabajo_equipos), null,
  'OTRO', ' ', '00000000-0000-0000-0000-0000000079a1') $$, 'P0001', 'Con el origen «Otro» hay que escribir una nota',
  '4. «Otro» sigue exigiendo nota');
select throws_ok($$ select public.fn_trabajo_recibir('00000000-0000-4000-8000-000000079004', (select max(id) from public.trabajo_equipos), null,
  null, null, '00000000-0000-0000-0000-0000000079a1') $$, 'P0001', 'Origen de la entrada no válido: (vacío)', '5. sin origen se rechaza');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_recibir(uuid, bigint, integer, text, text, uuid, text)', 'execute'),
  '6. anon sigue sin poder recibir');
select ok((select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
           where oid = 'public.fn_trabajo_recibir(uuid, bigint, integer, text, text, uuid, text)'::regprocedure),
  '7. sigue siendo SECURITY DEFINER con search_path vacío');

-- la auxiliar de la 170000 y su uso por la llegada
select is(public.fn_transporte_origen_entrada('TECNICO') || '|' || public.fn_transporte_origen_entrada('AGENCIA_NUESTRA') || '|'
       || public.fn_transporte_origen_entrada('MENSAJERIA_CLIENTE') || '|' || public.fn_transporte_origen_entrada('CLIENTE_EN_PERSONA') || '|'
       || public.fn_transporte_origen_entrada('OTRO'),
  'TECNICO|RECOGIDA_AGENCIA|MENSAJERIA_CLIENTE|CLIENTE_EN_PERSONA|OTRO', '8. el medio TECNICO da el origen TECNICO y los demás no cambian');
select ok(not has_function_privilege('authenticated', 'public.fn_transporte_origen_entrada(text)', 'execute')
      and not has_function_privilege('anon', 'public.fn_transporte_origen_entrada(text)', 'execute'), '9. la auxiliar no es ejecutable desde fuera');
select ok(public.fn_transporte_prever('00000000-0000-4000-8000-000000079010', (select id from tj where n = 2), 'ENTRADA', 'TECNICO') is not null,
  '10. se prevé la entrada con medio TECNICO');
select is(public.fn_transporte_llegada('00000000-0000-4000-8000-000000079011',
  (select id from public.transportes where clave_operacion = '00000000-0000-4000-8000-000000079010'), current_date), 1,
  '11. la llegada de un transporte con medio TECNICO recibe el equipo');
select is((select datos ->> 'origen_entrada' || '|' || (datos ->> 'notas' like 'Lo trae el técnico.%')::text from public.eventos
           where tipo = 'trabajo_recibir' and (datos ->> 'trabajo_id')::bigint = (select id from tj where n = 2)), 'TECNICO|true',
  '12. y la recepción queda con origen TECNICO (antes J17 de 077) y la nota «Lo trae el técnico»');

select * from finish();
rollback;
