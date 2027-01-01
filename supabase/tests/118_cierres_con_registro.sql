-- Fase 1 de la propuesta del 01/01/2027: un trabajo o una salida no se cierran, ni cambia la urgencia, sin registro. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);
insert into auth.users(id) values ('00000000-0000-0000-0000-000000118a01'), ('00000000-0000-0000-0000-000000118a02'), ('00000000-0000-0000-0000-000000118a03');
insert into public.usuarios(id, nombre, rol) values ('00000000-0000-0000-0000-000000118a01', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-000000118a02', 'Administración ficticia', 'administracion'), ('00000000-0000-0000-0000-000000118a03', 'Técnico ficticio', 'tecnico');
insert into public.clientes(codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros(cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes(id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista) select '9001-01-01', id, 12, 'CANTIDAD', 1 from public.centros;
create temp table k(n text primary key, v bigint);
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000118001', '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 1, 'generador'));
-- Una visita cancelada antes de este cambio: su evento no lleva huella.
insert into public.salidas(id, fecha, tecnico_id, estado) overriding system value values (1180, current_date + 3, '00000000-0000-0000-0000-000000118a03', 'CONFIRMADA');
insert into public.paradas(id, salida_id, plan_id, orden, accion) overriding system value values (1181, 1180, '9001-01-01', 1, 'RECOGIDA'), (1182, 1180, '9001-01-01', 2, 'RECOGIDA');
select public.fn_evento_registrar('00000000-0000-0000-0000-000000118002', 'parada_cancelar', 'paradas', '1182', '{"motivo":"Antes"}'::jsonb, 'OFICINA', '00000000-0000-0000-0000-000000118a01');
grant select, insert on k to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000118a01","role":"authenticated"}', true);

-- 1 · Trabajos
select throws_ok($$ update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select v from k where n = 't') $$, '42501', null, '1. oficina: no cierra un trabajo escribiendo en la tabla');
select throws_ok($$ update public.trabajos set estado = 'ANULADO' where id = (select v from k where n = 't') $$, '42501', null, '2. oficina: ni lo anula');
select throws_ok($$ update public.trabajos set urgencia = 'URGENTE' where id = (select v from k where n = 't') $$, '42501', null, '3. oficina: ni le cambia la urgencia');
select throws_ok($$ insert into public.trabajos(plan_id, tipo) values ('9001-01-01', 'MANTENIMIENTO') $$, '42501', null, '4. oficina: ni lo crea sin la función');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000118a02","role":"authenticated"}', true);
select throws_ok($$ update public.trabajos set notas = 'x' where id = (select v from k where n = 't') $$, '42501', null, '5. administración: tampoco');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000118a01","role":"authenticated"}', true);
select is((select estado || ' ' || urgencia from public.trabajos where id = (select v from k where n = 't')), 'ABIERTO NORMAL', '6. el trabajo sigue como estaba, y se puede leer');
select lives_ok($$ select public.fn_trabajo_urgencia('00000000-0000-0000-0000-000000118003', (select v from k where n = 't'), 'URGENTE') $$, '7. por su función sí cambia la urgencia');
select is((select urgencia from public.trabajos where id = (select v from k where n = 't')), 'URGENTE', '8. y queda puesta');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000118a02","role":"authenticated"}', true);
select lives_ok($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000118004', (select v from k where n = 't'), 'Prueba') $$, '9. administración, por su función, sí lo anula (la oficina no puede: antes se saltaba esa regla)');
select is((select count(*)::int from public.eventos where clave_operacion in ('00000000-0000-0000-0000-000000118003', '00000000-0000-0000-0000-000000118004')), 2, '10. las dos operaciones quedan registradas');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000118a01","role":"authenticated"}', true);
-- 2 · Salidas: lo que hace la app sigue; lo demás, no
select lives_ok($$ insert into public.salidas(fecha, tecnico_id, estado) values (current_date + 5, '00000000-0000-0000-0000-000000118a03', 'PREPARADA') $$, '11. la app crea la salida preparada');
insert into k select 's', id from public.salidas where fecha = current_date + 5;
select throws_ok($$ insert into public.salidas(fecha, estado) values (current_date, 'CERRADA') $$, 'P0001', 'Una salida nueva empieza preparada', '12. no se crea ya cerrada');
select throws_ok($$ insert into public.salidas(fecha, estado) values (current_date, 'CONFIRMADA') $$, 'P0001', 'Una salida nueva empieza preparada', '13. ni ya decidida');
select lives_ok($$ update public.salidas set fecha = current_date, notas = 'Prueba' where id = (select v from k where n = 's') $$, '14. fecha y notas, como siempre');
select throws_ok($$ update public.salidas set estado = 'CERRADA' where id = (select v from k where n = 's') $$, 'P0001', 'El estado de la salida no se cambia directamente: usa «Fin de salida»', '15. preparada → cerrada, no');
select lives_ok($$ update public.salidas set estado = 'CONFIRMADA' where id = (select v from k where n = 's') and estado = 'PREPARADA' $$, '16. «Salida decidida», como siempre');
select throws_ok($$ update public.salidas set estado = 'CERRADA' where id = (select v from k where n = 's') $$, 'P0001', null, '17. decidida → cerrada, no');
select throws_ok($$ update public.salidas set estado = 'ANULADA' where id = (select v from k where n = 's') $$, 'P0001', null, '18. decidida → anulada, no');
select throws_ok($$ update public.salidas set estado = 'PREPARADA' where id = (select v from k where n = 's') $$, 'P0001', null, '19. decidida → preparada, no');
select lives_ok($$ select public.fn_salida_cerrar('00000000-0000-0000-0000-000000118005', (select v from k where n = 's')) $$, '20. «Fin de salida» sí la cierra');
select is((select estado from public.salidas where id = (select v from k where n = 's')) || ' ' || (select count(*) from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000118005'), 'CERRADA 1', '21. cerrada y registrada');
select throws_ok($$ update public.salidas set estado = 'CONFIRMADA' where id = (select v from k where n = 's') $$, 'P0001', null, '22. y no se reabre a mano');

-- 3 · Repetir la clave
select is(public.fn_parada_cancelar('00000000-0000-0000-0000-000000118002', 1182, 'Antes'), 1182::bigint, '23. un evento anterior a este cambio, sin huella: su reintento se atiende como siempre');
select is(public.fn_parada_cancelar('00000000-0000-0000-0000-000000118006', 1181, '  No están '), 1181::bigint, '24. cancela');
select is(public.fn_parada_cancelar('00000000-0000-0000-0000-000000118006', 1181, 'No están'), 1181::bigint, '25. el reintento (mismo motivo, sin contar espacios) devuelve lo mismo');
select throws_ok($$ select public.fn_parada_cancelar('00000000-0000-0000-0000-000000118006', 1181, 'Otro motivo') $$, 'P0001', null, '26. con otro motivo, se rechaza');
reset role;
select ok(not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name = 'trabajos' and grantee in ('authenticated', 'anon') and privilege_type <> 'SELECT'),
  '27. en `trabajos` con sesión solo se lee');
select * from finish();
rollback;
