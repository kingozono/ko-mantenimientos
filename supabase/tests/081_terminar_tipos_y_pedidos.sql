-- BD-14 · Terminar los tipos nuevos, crear plan desde un MTP o una INS, enlace entre trabajos y pedidos de los tipos nuevos (15/12/2026).
-- Solo datos ficticios (cliente 9001). Al final, pruebas de mutación: se rompe a propósito cada pieza y se comprueba que la prueba la detecta.
begin;
create extension if not exists pgtap with schema extensions;
select plan(193);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000081a0'), ('00000000-0000-0000-0000-0000000081a1'), ('00000000-0000-0000-0000-0000000081a2'), ('00000000-0000-0000-0000-0000000081a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000081a0', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000081a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000081a2', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000081a3', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre)
select id, n, 'Centro ficticio ' || n from public.clientes, (values ('82'), ('83'), ('84'), ('85')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-83-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros where numero = '83';
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, 'Generador ficticio', 'FIC-' || c.numero || '-' || n from public.centros c, generate_series(1, 2) n;

create temp table r (n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.como(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
-- Ejecuta una sentencia y devuelve 'ok' o 'error:<mensaje>' sin romper la transacción.
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;
grant execute on function pg_temp.intenta(text) to authenticated;
create function pg_temp.sin_sesion() returns void language sql as $$ select set_config('request.jwt.claims', '', true) $$;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000081' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.oficina() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000081a1'::uuid $$;
-- Abre un trabajo (tipo, plan, centro) y devuelve su id.
create function pg_temp.abre(k int, tipo text, centro text, plan text default null, origen bigint default null, equipos bigint[] default '{}')
returns bigint language sql as $$
  select public.fn_trabajo_abrir(pg_temp.k(k), plan, tipo, 'SIN_CANTIDAD', null, null, equipos, pg_temp.oficina(), 'OFICINA',
         (select id from public.centros where numero = centro), origen) $$;
create function pg_temp.termina(k int, trabajo bigint, extra text default '') returns text language sql as $$
  select pg_temp.intenta(format('select public.fn_trabajo_terminar(%L, %s, %s)', pg_temp.k(k), trabajo, 'p_autor => ''00000000-0000-0000-0000-0000000081a1''' || case when extra = '' then '' else ', ' || extra end)) $$;

-- ===================== 1. Esquema y permisos =====================
select has_table('public', 'trabajo_terminados', '1. existe trabajo_terminados');
select ok((select relrowsecurity from pg_class where oid = 'public.trabajo_terminados'::regclass), '2. con RLS');
select ok(not has_table_privilege('anon', 'public.trabajo_terminados', 'select'), '3. anon no la lee');
select ok(not has_table_privilege('authenticated', 'public.trabajo_terminados', 'insert'), '4. authenticated no escribe en ella: solo la función');
select has_column('public', 'trabajos', 'trabajo_origen_id', '5. trabajos.trabajo_origen_id');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_terminar(uuid,bigint,text,text,boolean,date,date,text,bigint[],uuid,text,jsonb,integer)', 'execute'), '6. anon no termina trabajos');
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_terminar(uuid,bigint,text,text,boolean,date,date,text,bigint[],uuid,text,jsonb,integer)', 'execute'), '7. authenticated sí (la función comprueba el rol)');
select ok(not has_function_privilege('anon', 'public.fn_plan_crear_desde_trabajo(uuid,bigint,smallint,uuid,text)', 'execute'), '8. anon no crea planes');
select ok(not exists (select 1 from pg_proc where proname = 'fn_trabajo_abrir' and pronargs = 10), '9. la firma de 10 parámetros de fn_trabajo_abrir ya no existe (queda la de 11)');
select ok((select bool_and(prosecdef and proconfig = array['search_path=""']) from pg_proc where proname in ('fn_trabajo_terminar', 'fn_plan_crear_desde_trabajo')),
  '10. las dos funciones nuevas son SECURITY DEFINER con search_path vacío');

-- ===================== 2. INC, DIA, REM =====================
insert into r values ('inc', pg_temp.abre(1, 'INC', '82')::text), ('dia', pg_temp.abre(2, 'DIA', '82')::text), ('rem', pg_temp.abre(3, 'REM', '82')::text),
                     ('rem2', pg_temp.abre(4, 'REM', '82')::text), ('inc2', pg_temp.abre(5, 'INC', '82')::text);
select is(pg_temp.termina(10, (select v::bigint from r where n = 'inc')), 'error:Falta la nota de cierre', '11. INC sin nota: no se termina');
select is(pg_temp.termina(10, (select v::bigint from r where n = 'inc'), $$p_nota => 'Se arregló'$$), 'error:Hay que indicar si está resuelto (RESUELTO) o pasa a otro trabajo (PASA_A_OTRO)', '12. INC sin «¿resuelto?»: no se termina');
select is(pg_temp.termina(10, (select v::bigint from r where n = 'inc'), $$p_nota => 'Se arregló', p_resuelto => 'TAL VEZ'$$), 'error:Hay que indicar si está resuelto (RESUELTO) o pasa a otro trabajo (PASA_A_OTRO)', '13. «¿resuelto?» solo admite RESUELTO o PASA_A_OTRO');
select is(pg_temp.termina(10, (select v::bigint from r where n = 'inc'), $$p_nota => 'Se arregló', p_resuelto => 'RESUELTO'$$), 'ok', '14. INC resuelto: se termina');
select is((select estado from public.trabajos where id = (select v::bigint from r where n = 'inc')), 'CERRADO', '15. y queda cerrado');
select is((select resuelto || '|' || nota from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'inc')), 'RESUELTO|Se arregló', '16. con su nota y su «resuelto»');
select is(pg_temp.termina(11, (select v::bigint from r where n = 'inc2'), $$p_nota => 'No se pudo', p_resuelto => 'PASA_A_OTRO'$$), 'ok', '17. INC que pasa a otro trabajo: se termina');
select is(pg_temp.termina(12, (select v::bigint from r where n = 'dia'), $$p_nota => 'Fallo en la bomba', p_resuelto => 'PASA_A_OTRO'$$), 'ok', '18. DIA que pasa a otro trabajo: se termina');
select is(pg_temp.termina(13, (select v::bigint from r where n = 'rem'), $$p_nota => 'Por teléfono', p_resuelto => 'RESUELTO'$$), 'ok', '19. REM: la oficina lo termina sin decidir aún si es con cargo');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_remoto_cargo(%L, %s, true, '00000000-0000-0000-0000-0000000081a1') $$, pg_temp.k(300), (select v from r where n = 'rem'))), 'ok', '20. y después marca que es CON cargo');
select is(pg_temp.termina(14, (select v::bigint from r where n = 'rem2'), $$p_nota => 'Consulta rápida', p_resuelto => 'RESUELTO', p_con_cargo => false$$), 'ok', '21. REM sin cargo: se termina');
select is((select con_cargo from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'rem')), true, '22. y se anota con cargo');

-- ===================== 3. INS y DES =====================
insert into r values ('ins', pg_temp.abre(20, 'INS', '84')::text), ('des', pg_temp.abre(21, 'DES', '84')::text);
select is(pg_temp.termina(30, (select v::bigint from r where n = 'ins'), $$p_equipos => array[(select min(id) from public.equipos)]$$), 'error:Falta la fecha de la instalación', '23. INS sin fecha: no se termina');
select is(pg_temp.termina(30, (select v::bigint from r where n = 'ins'), $$p_fecha => date '2026-12-12'$$), 'error:Faltan los equipos instalados', '24. INS sin equipos: no se termina');
select is(pg_temp.termina(30, (select v::bigint from r where n = 'ins'), $$p_fecha => date '2026-12-12', p_equipos => array[999999]$$), 'error:El equipo 999999 no existe', '25. un equipo que no existe se rechaza');
select is(pg_temp.termina(30, (select v::bigint from r where n = 'ins'), format($$p_fecha => date '2026-12-12', p_equipos => array[%s]$$, (select min(id) from public.equipos where centro_id = (select id from public.centros where numero = '84')))), 'ok', '26. INS con fecha y equipos instalados: se termina');
select is((select fecha::text from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'ins')), '2026-12-12', '27. con la fecha de la instalación');
select is(pg_temp.termina(31, (select v::bigint from r where n = 'des'), $$p_fecha => date '2026-12-13'$$), 'error:Faltan los equipos retirados', '28. DES sin equipos retirados: no se termina');
select is(pg_temp.termina(31, (select v::bigint from r where n = 'des'), format($$p_fecha => date '2026-12-13', p_equipos => array[%s]$$, (select max(e.id) from public.equipos e join public.centros c on c.id = e.centro_id where c.numero = '84'))), 'ok', '29. DES con equipos retirados y fecha: se termina');

-- ===================== 4. PRE y EST =====================
insert into r values ('pre', pg_temp.abre(40, 'PRE', '82')::text), ('est', pg_temp.abre(41, 'EST', '82')::text);
select is(pg_temp.termina(50, (select v::bigint from r where n = 'pre'), $$p_resultado => 'ACEPTADO'$$), 'error:Falta la fecha de envío', '30. PRE sin fecha de envío: no se termina');
select is(pg_temp.termina(50, (select v::bigint from r where n = 'pre'), $$p_fecha_envio => date '2026-12-14'$$), 'error:Hay que indicar el resultado: ACEPTADO, RECHAZADO o PENDIENTE', '31. PRE sin resultado: no se termina');
select is(pg_temp.termina(50, (select v::bigint from r where n = 'pre'), $$p_fecha_envio => date '2026-12-14', p_resultado => 'PENDIENTE'$$), 'ok', '32. PRE pendiente: se anotan los datos');
select is((select estado from public.trabajos where id = (select v::bigint from r where n = 'pre')), 'ABIERTO', '33. y sigue abierto hasta que haya respuesta');
select is(pg_temp.termina(51, (select v::bigint from r where n = 'pre'), $$p_fecha_envio => date '2026-12-14', p_resultado => 'ACEPTADO'$$), 'ok', '34. cuando llega la respuesta (aceptado), se cierra');
select is((select estado || '|' || resultado from public.trabajos t join public.trabajo_terminados d on d.trabajo_id = t.id where t.id = (select v::bigint from r where n = 'pre')), 'CERRADO|ACEPTADO', '35. con su resultado');
select is(pg_temp.termina(52, (select v::bigint from r where n = 'est'), $$p_fecha_envio => date '2026-12-14', p_resultado => 'RECHAZADO'$$), 'ok', '36. EST rechazado: se cierra');
select is((select estado from public.trabajos where id = (select v::bigint from r where n = 'est')), 'CERRADO', '37. cerrado');

-- ===================== 5. FAB, ALQ, INT, y lo que no se termina aquí =====================
insert into r values ('fab', pg_temp.abre(60, 'FAB', null)::text), ('alq', pg_temp.abre(61, 'ALQ', null)::text), ('int', pg_temp.abre(62, 'INT', null)::text);
select is(pg_temp.termina(70, (select v::bigint from r where n = 'fab')), 'error:Falta la nota de cierre', '38. FAB sin nota: no se cierra');
select is(pg_temp.termina(70, (select v::bigint from r where n = 'fab'), $$p_nota => 'Lote terminado'$$), 'ok', '39. FAB con nota: se cierra (sin cliente ni centro)');
select is(pg_temp.termina(71, (select v::bigint from r where n = 'alq'), $$p_nota => 'Devuelto'$$), 'ok', '40. ALQ con nota: se cierra');
select is(pg_temp.termina(72, (select v::bigint from r where n = 'int'), $$p_nota => 'Prototipo guardado'$$), 'ok', '41. INT con nota: se cierra');
select is((select count(*)::int from public.trabajos where id in (select v::bigint from r where n in ('fab', 'alq', 'int')) and estado = 'CERRADO'), 3, '42. los tres cerrados');
insert into r values ('mto', pg_temp.abre(80, 'MTO', '83', '9001-83-01')::text), ('rep', pg_temp.abre(81, 'REP', '83', '9001-83-01')::text), ('mtp', pg_temp.abre(82, 'MTP', '85')::text);
select extensions.alike(pg_temp.termina(90, (select v::bigint from r where n = 'mto'), $$p_nota => 'x'$$), 'error:Un trabajo de tipo MTO no se termina aquí%', '43. un MTO se termina con su resultado y su cierre, no aquí');
select extensions.alike(pg_temp.termina(91, (select v::bigint from r where n = 'rep'), $$p_nota => 'x'$$), 'error:Un trabajo de tipo REP no se termina aquí%', '44. una REP, igual');
select extensions.alike(pg_temp.termina(92, (select v::bigint from r where n = 'mtp'), $$p_nota => 'x'$$), 'error:Un trabajo de tipo MTP no se termina aquí%', '45. y un MTP también');
select is(pg_temp.termina(93, (select v::bigint from r where n = 'fab'), $$p_nota => 'otra vez'$$), format('error:El trabajo %s no está abierto (estado CERRADO)', (select v from r where n = 'fab')), '46. un trabajo ya cerrado no se termina otra vez');
select is(pg_temp.termina(94, 99999999, $$p_nota => 'x'$$), 'error:El trabajo 99999999 no existe', '47. un trabajo que no existe');

-- Idempotencia y cerrojo por clave
insert into r values ('fab2', pg_temp.abre(95, 'FAB', null)::text);
select is(pg_temp.termina(96, (select v::bigint from r where n = 'fab2'), $$p_nota => 'Hecho'$$), 'ok', '48. primera vez');
select is(pg_temp.termina(96, (select v::bigint from r where n = 'fab2'), $$p_nota => 'Hecho'$$), 'ok', '49. con la misma clave, el reintento devuelve lo mismo y no falla');
select is((select count(*)::int from public.eventos where clave_operacion = pg_temp.k(96)), 1, '50. y solo deja un evento');
select extensions.alike(pg_temp.termina(95, (select v::bigint from r where n = 'fab2'), $$p_nota => 'Hecho'$$), 'error:La clave % ya se usó en otra operación', '51. una clave de otra operación (la de abrir) se rechaza');
select is((select datos ->> 'codigo_tipo' from public.eventos where clave_operacion = pg_temp.k(96) and tipo = 'trabajo_terminar'), 'FAB', '52. el evento trabajo_terminar lleva el código del tipo');

-- Roles
insert into r values ('fab3', pg_temp.abre(97, 'FAB', null)::text);
select pg_temp.como('00000000-0000-0000-0000-0000000081a2'); set local role authenticated;
insert into r values ('tec_fab', pg_temp.intenta(format($$ select public.fn_trabajo_abrir(%L, null, 'FAB', 'SIN_CANTIDAD') $$, pg_temp.k(98))));
insert into r values ('tec_int', pg_temp.intenta(format($$ select public.fn_trabajo_abrir(%L, null, 'INT', 'SIN_CANTIDAD') $$, pg_temp.k(99))));
insert into r values ('tec_term', pg_temp.intenta(format($$ select public.fn_trabajo_terminar(%L, %s, 'Hecho') $$, pg_temp.k(100),
  (select registro_id from public.eventos where clave_operacion = pg_temp.k(98)))));
reset role; select pg_temp.sin_sesion();
select is((select v from r where n = 'tec_fab'), 'ok', '53. el técnico crea un FAB (sin cliente ni centro)');
select is((select v from r where n = 'tec_int'), 'ok', '54. y un INT');
select is((select v from r where n = 'tec_term'), 'ok', '55. el técnico termina su FAB desde el móvil (decisión del 15/12 23:12: terminan los tres perfiles)');
select is((select estado from public.trabajos where id = (select registro_id::bigint from public.eventos where clave_operacion = pg_temp.k(98))), 'CERRADO', '55b. y queda cerrado');
-- Un trabajo asignado a otro técnico no es suyo
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000081a3' where id = (select v::bigint from r where n = 'fab3');
select pg_temp.como('00000000-0000-0000-0000-0000000081a2'); set local role authenticated;
insert into r values ('tec_ajeno2', pg_temp.intenta(format($$ select public.fn_trabajo_terminar(%L, %s, 'Hecho') $$, pg_temp.k(102), (select v from r where n = 'fab3'))));
reset role; select pg_temp.sin_sesion();
select is((select v from r where n = 'tec_ajeno2'), format('error:El trabajo %s no es tuyo', (select v from r where n = 'fab3')), '55c. pero no el de otro técnico');

-- ===================== 6. MTP: servicio realizado como mantenimiento, sin plan no mueve vencimientos =====================
create temp table vb as select plan_id, vencimiento, estado, prioridad from public.v_vencimientos;
insert into r values ('mtp2', pg_temp.abre(110, 'MTP', '85', null, null, array[(select min(id) from public.equipos where centro_id = (select id from public.centros where numero = '85'))])::text);
select public.fn_trabajo_recoger(pg_temp.k(111), (select v::bigint from r where n = 'mtp2'), date '2026-12-09', pg_temp.oficina(), 'OFICINA');
select public.fn_trabajo_equipo_terminar(pg_temp.k(112), (select id from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'mtp2')), date '2026-12-10', null, pg_temp.oficina(), 'OFICINA');
select lives_ok(format($$ select public.fn_trabajo_registrar_resultado(%L, %s, date '2026-12-10', null, null, 'Revisado', %L, 'OFICINA') $$,
  pg_temp.k(113), (select v from r where n = 'mtp2'), pg_temp.oficina()), '56. el MTP registra su resultado como el mantenimiento');
select is((select tipo || '|' || resultado || '|' || coalesce(plan_id, 'sin plan') || '|' || fecha_renovacion from public.servicios where trabajo_id = (select v::bigint from r where n = 'mtp2')),
  'MANTENIMIENTO|REALIZADO|sin plan|2026-12-10', '57. como servicio de MANTENIMIENTO sin plan, con la fecha del último equipo');
select set_eq($$ select plan_id, vencimiento, estado, prioridad from public.v_vencimientos $$, $$ select * from vb $$, '58. sin plan no mueve ningún vencimiento');
select public.fn_trabajo_entregar(pg_temp.k(114), (select v::bigint from r where n = 'mtp2'), date '2026-12-11', array[(select id from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'mtp2'))], pg_temp.oficina(), 'OFICINA');
select lives_ok(format($$ select public.fn_trabajo_cerrar(%L, %s, 'ok', %L, 'OFICINA') $$, pg_temp.k(115), (select v from r where n = 'mtp2'), pg_temp.oficina()), '59. y se cierra con el cierre de siempre');
select throws_ok($$ insert into public.servicios (plan_id, tipo, resultado, fecha) values (null, 'MANTENIMIENTO', 'REALIZADO', date '2026-12-15') $$, '23514', null, '60. un servicio sin plan y sin trabajo sigue prohibido');

-- ===================== 7. Crear plan desde un MTP o una INS =====================
select is((select count(*)::int from public.planes where centro_id = (select id from public.centros where numero = '85')), 0, '61. antes de ofrecerlo, el centro no tiene plan: no se crea solo');
select is(pg_temp.intenta(format($$ select public.fn_plan_crear_desde_trabajo(%L, %s, null, %L) $$, pg_temp.k(120), (select v from r where n = 'mtp'), pg_temp.oficina())),
  format('error:El trabajo %s todavía no está terminado', (select v from r where n = 'mtp')), '62. un trabajo sin terminar no ofrece plan');
select extensions.alike(pg_temp.intenta(format($$ select public.fn_plan_crear_desde_trabajo(%L, %s, null, %L) $$, pg_temp.k(121), (select v from r where n = 'fab'), pg_temp.oficina())),
  'error:Solo se ofrece crear el plan desde un mantenimiento puntual o una instalación', '63. solo desde MTP o INS');
select is(pg_temp.intenta(format($$ select public.fn_plan_crear_desde_trabajo(%L, %s, 0::smallint, %L) $$, pg_temp.k(122), (select v from r where n = 'mtp2'), pg_temp.oficina())),
  'error:La periodicidad tiene que estar entre 1 y 120 meses', '64. periodicidad entre 1 y 120');
select pg_temp.como('00000000-0000-0000-0000-0000000081a2'); set local role authenticated;
insert into r values ('tec_plan', pg_temp.intenta(format($$ select public.fn_plan_crear_desde_trabajo(%L, %s) $$, pg_temp.k(123), (select v from r where n = 'mtp2'))));
reset role; select pg_temp.sin_sesion();
select is((select v from r where n = 'tec_plan'), 'error:Solo oficina y administración crean planes', '65. el técnico no crea planes');
insert into r values ('plan_mtp', public.fn_plan_crear_desde_trabajo(pg_temp.k(124), (select v::bigint from r where n = 'mtp2'), null, pg_temp.oficina(), 'OFICINA')::text);
select is((select v from r where n = 'plan_mtp'), '{"creado": true, "plan_id": "9001-85-01"}', '66. desde el MTP terminado se crea el plan con código cccc-cc-pp');
select is((select periodicidad_meses::int from public.planes where id = '9001-85-01'), 12, '67. con 12 meses por defecto');
select is((select count(*)::int from public.plan_equipos where plan_id = '9001-85-01'), 1, '68. y los equipos revisados en el plan');
select is((select plan_id from public.servicios where trabajo_id = (select v::bigint from r where n = 'mtp2') and tipo = 'MANTENIMIENTO'), '9001-85-01', '69. el servicio del MTP es ahora el último mantenimiento del plan');
select is((select ultimo_servicio_vigente::text || '|' || vencimiento::text from public.v_vencimientos where plan_id = '9001-85-01'), '2026-12-10|2027-12-10', '70. el próximo vencimiento cuenta desde ese trabajo (+12 meses)');
select is(public.fn_plan_crear_desde_trabajo(pg_temp.k(124), (select v::bigint from r where n = 'mtp2'), null, pg_temp.oficina(), 'OFICINA')::text, '{"creado": true, "plan_id": "9001-85-01"}', '71. con la misma clave devuelve lo mismo (idempotente)');
select is((select count(*)::int from public.planes where centro_id = (select id from public.centros where numero = '85')), 1, '72. y no duplica el plan');
select is(public.fn_plan_crear_desde_trabajo(pg_temp.k(125), (select v::bigint from r where n = 'mtp2'), 6::smallint, pg_temp.oficina(), 'OFICINA')::text, '{"creado": false, "plan_id": "9001-85-01"}',
  '73. con otra clave, el centro ya tiene plan: se dice y no se duplica');
select is((select periodicidad_meses::int from public.planes where id = '9001-85-01'), 12, '74. y no se toca su periodicidad');
select is((select datos ->> 'creado' from public.eventos where clave_operacion = pg_temp.k(125)), 'false', '75. el aviso queda en el evento');
-- INS
insert into r values ('plan_ins', public.fn_plan_crear_desde_trabajo(pg_temp.k(126), (select v::bigint from r where n = 'ins'), 6::smallint, pg_temp.oficina(), 'OFICINA')::text);
select is((select v from r where n = 'plan_ins'), '{"creado": true, "plan_id": "9001-84-01"}', '76. desde una INS terminada también, con la periodicidad elegida');
select is((select periodicidad_meses::int || '|' || nivel_periodicidad from public.planes where id = '9001-84-01'), '6|CONFIRMADO', '77. 6 meses, confirmada porque se eligió');
select is((select ultimo_servicio_vigente::text || '|' || vencimiento::text from public.v_vencimientos where plan_id = '9001-84-01'), '2026-12-12|2027-06-12', '78. cuenta desde la fecha de la instalación');
select is((select count(*)::int from public.servicios where trabajo_id = (select v::bigint from r where n = 'ins') and plan_id = '9001-84-01' and resultado = 'REALIZADO'), 1, '79. con un servicio nuevo colgado de la instalación');
select is((select count(*)::int from public.plan_equipos where plan_id = '9001-84-01'), 1, '80. y los equipos instalados en el plan');
-- Centro que ya tenía plan antes
insert into r values ('ins83', pg_temp.abre(130, 'INS', '83')::text);
insert into r select 'ter83', pg_temp.termina(131, (select v::bigint from r where n = 'ins83'), format($$p_fecha => date '2026-12-12', p_equipos => array[%s]$$, (select min(id) from public.equipos where centro_id = (select id from public.centros where numero = '83'))));
select is(public.fn_plan_crear_desde_trabajo(pg_temp.k(132), (select v::bigint from r where n = 'ins83'), null, pg_temp.oficina(), 'OFICINA')::text, '{"creado": false, "plan_id": "9001-83-01"}', '81. un centro con plan de antes: se dice cuál y no se crea otro');

-- ===================== 8. Enlace entre trabajos =====================
insert into r values ('rep_de_inc', pg_temp.abre(140, 'REP', '82', null, (select v::bigint from r where n = 'inc2'))::text);
select is((select trabajo_origen_id from public.trabajos where id = (select v::bigint from r where n = 'rep_de_inc')), (select v::bigint from r where n = 'inc2'), '82. una REP abierta desde una INC que pasa a otro trabajo queda enlazada');
select is((select (datos ->> 'trabajo_origen_id')::bigint from public.eventos where clave_operacion = pg_temp.k(140)), (select v::bigint from r where n = 'inc2'), '83. y el evento lo cuenta');
insert into r values ('ins_de_pre', pg_temp.abre(141, 'INS', '82', null, (select v::bigint from r where n = 'pre'))::text);
select is((select trabajo_origen_id from public.trabajos where id = (select v::bigint from r where n = 'ins_de_pre')), (select v::bigint from r where n = 'pre'), '84. una INS abierta desde un PRE aceptado, igual');
select is(pg_temp.intenta(format($$ select pg_temp.abre(142, 'REP', '83', null, %s) $$, (select v from r where n = 'inc2'))), format('error:El trabajo de origen %s no es del mismo centro', (select v from r where n = 'inc2')), '85. el origen tiene que ser del mismo centro');
select is(pg_temp.intenta($$ select pg_temp.abre(143, 'REP', '82', null, 99999999) $$), 'error:El trabajo de origen 99999999 no existe', '86. y existir');
select throws_ok($$ update public.trabajos set trabajo_origen_id = id where id = (select v::bigint from r where n = 'inc2') $$, '23514', null, '87. un trabajo no puede ser su propio origen');
select is((select trabajo_origen_id from public.trabajos where id = (select v::bigint from r where n = 'inc')), null, '88. sin origen, queda vacío');
-- La cola del móvil pasa centro y origen
select is((select public.fn_movil_ejecutar(pg_temp.k(144), 'trabajo_abrir',
  jsonb_build_object('plan_id', null, 'tipo', 'REP', 'nivel_detalle', 'SIN_CANTIDAD', 'centro_id', (select id from public.centros where numero = '82'),
                     'trabajo_origen_id', (select v::bigint from r where n = 'dia')), pg_temp.oficina(), 'MOVIL') is not null), true, '89. la cola del móvil abre un trabajo sin plan con centro y origen');
select is((select trabajo_origen_id from public.trabajos where id = (select registro_id::bigint from public.eventos where clave_operacion = pg_temp.k(144))), (select v::bigint from r where n = 'dia'),
  '90. fn_movil_ejecutar pasa el centro y el origen a fn_trabajo_abrir');

-- ===================== 9. Pedidos =====================
select extensions.alike(public.fn_pedidos_contenido(array[(select v::bigint from r where n = 'ins')], date '2026-12-16'), '%Instalación equipos de ozono%', '91. la línea de la INS dice «Instalación»');
select ok(public.fn_pedidos_contenido(array[(select v::bigint from r where n = 'mto')], date '2026-12-16') like '%;9001-83-01;0;0;ES;%', '92. MTO: campo 19 = el plan');
select ok(public.fn_pedidos_contenido(array[(select v::bigint from r where n = 'ins')], date '2026-12-16') ~ (';T-' || lpad((select v from r where n = 'ins'), 5, '0') || ';0;0;ES;.*;2\r\n'), '93. INS sin plan: campo 19 = T-nnnnn y el campo 24 sigue con «2»');
select is((select count(*)::int from (select unnest(array['rep_de_inc', 'des', 'pre', 'rem']) n) x
           where public.fn_pedidos_contenido(array[(select v::bigint from r where r.n = x.n)], date '2026-12-16') ~ ';T-'), 4, '94. llevan pedido REP, DES, PRE y REM con cargo (BD-17: el estudio ya no)');
select is((select count(*)::int from (select unnest(array['inc', 'dia', 'fab', 'alq', 'int', 'rem2', 'est']) n) x
           where pg_temp.intenta(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-16') $$, (select v from r where r.n = x.n))) like 'error:%no lleva pedido%'), 7,
  '95. no llevan pedido INC, DIA, FAB, ALQ, INT, EST ni REM sin cargo');
select is(public.fn_pedidos_contenido(array[(select v::bigint from r where n = 'ins')], date '2026-12-16'), public.fn_pedidos_contenido(array[(select v::bigint from r where n = 'ins')], date '2026-12-16'),
  '96. sin freno de duplicados: el mismo trabajo se puede volver a preparar');

-- ===================== 9. Equipos al terminar, REM con cargo, PRE y cola del móvil (decisiones 15/12 23:20) =====================
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-OTRO-1' from public.centros where numero = '85';
insert into public.centros (cliente_id, numero, nombre) select id, '86', 'Centro ficticio 86' from public.clientes;
insert into public.plan_equipos (plan_id, equipo_id) select '9001-83-01', id from public.equipos where numero_serie = 'FIC-83-1' on conflict (plan_id, equipo_id) where baja_en is null do nothing;
insert into r values ('fab_q', pg_temp.abre(310, 'FAB', null)::text), ('fab_x', pg_temp.abre(311, 'FAB', null)::text),
  ('ins_84', pg_temp.abre(312, 'INS', '86')::text), ('ins_83', pg_temp.abre(313, 'INS', '83')::text), ('ins_ot', pg_temp.abre(314, 'INS', '86')::text),
  ('des_83', pg_temp.abre(315, 'DES', '83')::text), ('des_ot', pg_temp.abre(316, 'DES', '83')::text),
  ('alq_85', pg_temp.abre(317, 'ALQ', '85')::text), ('alq_ex', pg_temp.abre(318, 'ALQ', '85')::text), ('int_q', pg_temp.abre(319, 'INT', null)::text);
-- FAB: solo se dan de alta los que SE QUEDAN
select is(pg_temp.termina(320, (select v::bigint from r where n = 'fab_x'), $$p_nota => 'Vendido', p_equipos => array[(select id from public.equipos where numero_serie = 'FIC-82-1')]$$),
  'error:En una fabricación se dan de alta equipos nuevos (los que se quedan), no equipos que ya existen', '97. FAB: no se dan de alta equipos que ya existen');
select is(pg_temp.termina(321, (select v::bigint from r where n = 'fab_x'), $$p_nota => 'Vendidos a distribuidor, ninguno se queda'$$), 'ok', '98. FAB que se vende fuera: se cierra con nota y no se da de alta nada');
select is((select count(*)::int from public.equipos where numero_serie like 'FAB-%'), 0, '99. y no aparece ningún equipo');
select is(pg_temp.termina(322, (select v::bigint from r where n = 'fab_q'), $$p_nota => 'Uno va a instalación, otro a alquiler', p_equipos_nuevos => '[{"modelo":"Generador ficticio","numero_serie":"FAB-1"},{"modelo":"Generador ficticio","numero_serie":"FAB-2"}]'::jsonb$$), 'ok', '100. FAB con dos equipos que se quedan: se terminan');
select is((select count(*)::int from public.equipos where numero_serie in ('FAB-1', 'FAB-2') and centro_id is null and activo and not en_alquiler), 2, '101. los dos quedan de alta, propios (sin centro) y sin marca de alquiler');
select is((select cardinality(equipos) from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'fab_q')), 2, '102. y el trabajo anota cuáles son');
select is(pg_temp.termina(323, (select v::bigint from r where n = 'int_q'), $$p_nota => 'Orden interna', p_equipos => array[1::bigint]$$), 'error:Un trabajo de este tipo no lleva equipos al terminar', '103. INT: no lleva equipos');
select is(pg_temp.termina(324, (select v::bigint from r where n = 'int_q'), $$p_nota => 'Orden interna', p_equipos_nuevos => '[{"modelo":"X","numero_serie":"Y"}]'::jsonb$$), 'error:Un trabajo de este tipo no lleva equipos al terminar', '104. INT: tampoco equipos nuevos');
select is(pg_temp.termina(325, (select v::bigint from r where n = 'ins_ot'), $$p_fecha => date '2026-12-15', p_equipos_nuevos => '[{"modelo":"Generador ficticio"}]'::jsonb$$), 'error:Cada equipo nuevo necesita modelo y número de serie', '105. equipo nuevo sin número de serie: se rechaza');
-- INS: alta en el centro
select is(pg_temp.termina(326, (select v::bigint from r where n = 'ins_84'), $$p_fecha => date '2026-12-15', p_equipos => array[(select id from public.equipos where numero_serie = 'FAB-1')], p_equipos_nuevos => '[{"modelo":"Generador ficticio","numero_serie":"INS-84-1"}]'::jsonb$$), 'ok', '106. INS: un equipo de la fábrica y uno nuevo');
select is((select count(*)::int from public.equipos e join public.centros c on c.id = e.centro_id where c.numero = '86' and e.numero_serie in ('FAB-1', 'INS-84-1') and e.activo and not e.en_alquiler), 2, '107. los dos se dan de ALTA en el centro de la instalación');
select is((select count(*)::int from public.plan_equipos where equipo_id in (select id from public.equipos where numero_serie in ('FAB-1', 'INS-84-1'))), 0, '108. el centro 86 no tiene plan: quedan en el centro, listos para el plan que se cree');
select is(pg_temp.termina(327, (select v::bigint from r where n = 'ins_83'), $$p_fecha => date '2026-12-15', p_equipos_nuevos => '[{"modelo":"Generador ficticio","numero_serie":"INS-83-1"}]'::jsonb$$), 'ok', '109. INS en un centro con un solo plan activo');
select is((select count(*)::int from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id where e.numero_serie = 'INS-83-1' and pe.plan_id = '9001-83-01' and pe.baja_en is null), 1, '110. el equipo entra en ese plan: listo para su mantenimiento');
select is(pg_temp.termina(328, (select v::bigint from r where n = 'ins_ot'), $$p_fecha => date '2026-12-15', p_equipos => array[(select id from public.equipos where numero_serie = 'FIC-OTRO-1')]$$), 'error:El equipo ' || (select id from public.equipos where numero_serie = 'FIC-OTRO-1') || ' está en otro centro', '111. INS: un equipo que está en otro centro no se mueve a escondidas');
-- DES: baja en el centro y fuera de su plan
select is(pg_temp.termina(329, (select v::bigint from r where n = 'des_ot'), $$p_fecha => date '2026-12-15', p_equipos => array[(select id from public.equipos where numero_serie = 'FIC-OTRO-1')]$$), 'error:El equipo ' || (select id from public.equipos where numero_serie = 'FIC-OTRO-1') || ' no está en el centro del trabajo', '112. DES: un equipo de otro centro no se retira');
select is(pg_temp.termina(330, (select v::bigint from r where n = 'des_83'), $$p_fecha => date '2026-12-16', p_equipos => array[(select id from public.equipos where numero_serie = 'FIC-83-1')]$$), 'ok', '113. DES: se retira un equipo del plan');
select is((select activo::text || '|' || (baja_en is not null)::text from public.equipos where numero_serie = 'FIC-83-1'), 'false|true', '114. el equipo queda de BAJA');
select is((select pe.baja_en from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id where e.numero_serie = 'FIC-83-1'), date '2026-12-16', '115. y sale de su plan en la fecha de la desinstalación');
select is(pg_temp.termina(331, (select v::bigint from r where n = 'des_ot'), $$p_fecha => date '2026-12-16', p_equipos => array[(select id from public.equipos where numero_serie = 'FIC-83-1')]$$), 'error:El equipo ' || (select id from public.equipos where numero_serie = 'FIC-83-1') || ' ya está de baja', '116. DES: un equipo ya de baja no se vuelve a retirar');
-- ALQ: en el centro del cliente, marcado de alquiler
select is(pg_temp.termina(332, (select v::bigint from r where n = 'alq_85'), $$p_nota => 'Alquiler a un cliente', p_equipos_nuevos => '[{"modelo":"Generador ficticio","numero_serie":"ALQ-85-1"}]'::jsonb$$), 'ok', '117. ALQ con un equipo nuevo');
select is((select c.numero || '|' || e.en_alquiler::text from public.equipos e join public.centros c on c.id = e.centro_id where e.numero_serie = 'ALQ-85-1'), '85|true', '118. figura en el centro del cliente, marcado de alquiler');
select is(pg_temp.termina(333, (select v::bigint from r where n = 'alq_ex'), $$p_nota => 'Alquiler de uno de la fábrica', p_equipos => array[(select id from public.equipos where numero_serie = 'FAB-2')]$$), 'ok', '119. ALQ con un equipo de la fábrica');
select is((select c.numero || '|' || e.en_alquiler::text from public.equipos e join public.centros c on c.id = e.centro_id where e.numero_serie = 'FAB-2'), '85|true', '120. pasa al centro del cliente, marcado de alquiler');
select is((select count(*)::int from public.plan_equipos where equipo_id in (select id from public.equipos where en_alquiler)), 0, '121. los equipos de alquiler no entran en ningún plan');
-- REM con cargo: solo la oficina
insert into r values ('rem_t', pg_temp.abre(340, 'REM', '84')::text), ('rem_t2', pg_temp.abre(341, 'REM', '84')::text);
select pg_temp.como('00000000-0000-0000-0000-0000000081a2'); set local role authenticated;
insert into r values ('t_rem_cargo', pg_temp.intenta(format($$ select public.fn_trabajo_terminar(%L, %s, 'Por teléfono', 'RESUELTO', true) $$, pg_temp.k(342), (select v from r where n = 'rem_t'))));
insert into r values ('t_rem_ok', pg_temp.intenta(format($$ select public.fn_trabajo_terminar(%L, %s, 'Por teléfono', 'RESUELTO') $$, pg_temp.k(343), (select v from r where n = 'rem_t'))));
insert into r values ('t_rem_marca', pg_temp.intenta(format($$ select public.fn_trabajo_remoto_cargo(%L, %s, true) $$, pg_temp.k(344), (select v from r where n = 'rem_t'))));
reset role; select pg_temp.sin_sesion();
select is((select v from r where n = 't_rem_cargo'), 'error:Solo la oficina marca si la asistencia remota es con cargo', '122. el técnico no marca «con cargo» al terminar una REM');
select is((select v from r where n = 't_rem_ok'), 'ok', '123. pero sí la termina, sin marcarla');
select is((select con_cargo::text from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'rem_t')), null, '124. queda sin decidir');
select is((select v from r where n = 't_rem_marca'), 'error:Solo la oficina marca si la asistencia remota es con cargo', '125. el técnico tampoco la marca después');
select ok(pg_temp.intenta(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-16') $$, (select v from r where n = 'rem_t'))) like 'error:%no lleva pedido%', '126. mientras no se marque con cargo, no lleva pedido');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_remoto_cargo(%L, %s, true, '00000000-0000-0000-0000-0000000081a1') $$, pg_temp.k(345), (select v from r where n = 'rem_t'))), 'ok', '127. la oficina la marca con cargo');
select ok(pg_temp.intenta(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-16') $$, (select v from r where n = 'rem_t'))) = 'ok', '128. y entonces sí lleva pedido');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_remoto_cargo(%L, %s, true, '00000000-0000-0000-0000-0000000081a1') $$, pg_temp.k(346), (select v from r where n = 'ins_84'))), 'error:Solo una asistencia remota se marca con o sin cargo', '129. solo una REM se marca');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_remoto_cargo(%L, %s, true, '00000000-0000-0000-0000-0000000081a1') $$, pg_temp.k(347), (select v from r where n = 'rem_t2'))), 'error:El trabajo ' || (select v from r where n = 'rem_t2') || ' todavía no está terminado', '130. y solo cuando ya está terminada');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_remoto_cargo(uuid,bigint,boolean,uuid,text)', 'execute'), '131. anon no marca con cargo');
-- PRESUPUESTO: el pedido se genera al ACEPTAR
insert into r values ('pre_r', pg_temp.abre(350, 'PRE', '84')::text), ('pre_p', pg_temp.abre(351, 'PRE', '84')::text);
select is(pg_temp.termina(352, (select v::bigint from r where n = 'pre_r'), $$p_fecha_envio => date '2026-12-14', p_resultado => 'RECHAZADO'$$), 'ok', '132. PRE rechazado');
select is(pg_temp.termina(353, (select v::bigint from r where n = 'pre_p'), $$p_fecha_envio => date '2026-12-14', p_resultado => 'PENDIENTE'$$), 'ok', '133. PRE pendiente');
select is((select count(*)::int from (select unnest(array['pre_r', 'pre_p']) n) x
           where pg_temp.intenta(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-16') $$, (select v from r where r.n = x.n))) like 'error:%presupuesto aceptado%'), 2, '134. ni el rechazado ni el pendiente llevan pedido');
select is(pg_temp.termina(354, (select v::bigint from r where n = 'pre_p'), $$p_fecha_envio => date '2026-12-14', p_resultado => 'ACEPTADO'$$), 'ok', '135. el pendiente se acepta');
select ok(pg_temp.intenta(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-16') $$, (select v from r where n = 'pre_p'))) = 'ok', '136. y entonces sí lleva pedido');
-- Cola del móvil: el técnico termina desde el móvil
insert into r values ('fab_m', pg_temp.abre(360, 'FAB', null)::text);
select is(public.fn_movil_trabajo('trabajo_terminar', jsonb_build_object('trabajo_id', (select v::bigint from r where n = 'fab_m'))), (select v::bigint from r where n = 'fab_m'), '137. la cola reconoce trabajo_terminar como operación de un trabajo');
select pg_temp.como('00000000-0000-0000-0000-0000000081a2'); set local role authenticated;
insert into r values ('movil', pg_temp.intenta(format($$ select public.fn_movil_enviar(%L, 'trabajo_terminar', jsonb_build_object('trabajo_id', %s, 'nota', 'Hecho desde el móvil', 'equipos_nuevos', jsonb_build_array(jsonb_build_object('modelo', 'Generador ficticio', 'numero_serie', 'FAB-M-1'))), now()) $$, pg_temp.k(361), (select v from r where n = 'fab_m'))));
reset role; select pg_temp.sin_sesion();
select is((select v from r where n = 'movil'), 'ok', '138. el técnico termina un trabajo nuevo desde la cola del móvil');
select is((select estado from public.trabajos where id = (select v::bigint from r where n = 'fab_m')), 'CERRADO', '139. y queda cerrado');
select is((select count(*)::int from public.equipos where numero_serie = 'FAB-M-1' and centro_id is null and activo), 1, '140. con el equipo que se queda de alta');

-- ===================== 10. R-067: equipos sin entregar y nota de PRE/EST (P1-1 y P1-2) =====================
insert into r values ('dia_eq', pg_temp.abre(370, 'DIA', '82', null, null, array[(select id from public.equipos where numero_serie = 'FIC-82-1')])::text),
                     ('inc_eq', pg_temp.abre(371, 'INC', '82', null, null, array[(select id from public.equipos where numero_serie = 'FIC-82-2')])::text),
                     ('rem_eq', pg_temp.abre(372, 'REM', '84', null, null, array[(select id from public.equipos where numero_serie = 'FIC-84-1')])::text);
update public.trabajo_equipos set situacion = 'RECOGIDO' where trabajo_id = (select v::bigint from r where n = 'dia_eq');
select is(pg_temp.termina(373, (select v::bigint from r where n = 'dia_eq'), $$p_nota => 'Pasa a reparación', p_resuelto => 'PASA_A_OTRO'$$), 'error:Quedan 1 equipos por entregar',
  '141. un DIA con un equipo recogido no se cierra «pasa a otro»: el equipo quedaría sin trabajo que lo gestione');
select is((select estado from public.trabajos where id = (select v::bigint from r where n = 'dia_eq')), 'ABIERTO', '142. y el trabajo sigue abierto');
select is(pg_temp.termina(374, (select v::bigint from r where n = 'inc_eq'), $$p_nota => 'Pasa a reparación', p_resuelto => 'PASA_A_OTRO'$$), 'ok', '143. R-059: un INC cuyo equipo sigue EN_CLIENTE (nunca se recogió) se termina sin inventar una recogida');
update public.trabajos set donde_se_hace = 'CENTRO' where id = (select v::bigint from r where n = 'rem_eq');
select is(pg_temp.termina(375, (select v::bigint from r where n = 'rem_eq'), $$p_nota => 'Por teléfono', p_resuelto => 'RESUELTO'$$), 'ok', '144. un trabajo que se hace en el centro no queda bloqueado por equipos sin entregar (igual que el cierre de siempre)');
update public.trabajo_equipos set situacion = 'ENTREGADO', terminado_en = date '2026-12-15', entregado_en = date '2026-12-15' where trabajo_id = (select v::bigint from r where n = 'dia_eq');
select is(pg_temp.termina(376, (select v::bigint from r where n = 'dia_eq'), $$p_nota => 'Pasa a reparación', p_resuelto => 'PASA_A_OTRO'$$), 'ok', '145. entregado el equipo, el DIA se cierra');
-- La nota de un PRE pendiente no se pisa al resolver
insert into r values ('pre_n', pg_temp.abre(380, 'PRE', '84')::text), ('est_n', pg_temp.abre(381, 'EST', '84')::text);
select is(pg_temp.termina(382, (select v::bigint from r where n = 'pre_n'), $$p_nota => 'Enviado por correo', p_fecha_envio => date '2026-12-14', p_resultado => 'PENDIENTE'$$), 'ok', '146. PRE pendiente con nota');
select is(pg_temp.termina(383, (select v::bigint from r where n = 'pre_n'), $$p_fecha_envio => date '2026-12-14', p_resultado => 'ACEPTADO'$$), 'ok', '147. se acepta sin nota nueva');
select is((select nota from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'pre_n')), 'Enviado por correo', '148. la nota anterior se conserva');
select is(pg_temp.termina(384, (select v::bigint from r where n = 'est_n'), $$p_nota => 'Primera nota', p_fecha_envio => date '2026-12-14', p_resultado => 'PENDIENTE'$$), 'ok', '149. EST pendiente con nota');
select is(pg_temp.termina(385, (select v::bigint from r where n = 'est_n'), $$p_nota => 'Aceptado por teléfono', p_fecha_envio => date '2026-12-14', p_resultado => 'ACEPTADO'$$), 'ok', '150. se resuelve con una nota nueva');
select is((select nota from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'est_n')), 'Aceptado por teléfono', '151. la nota nueva sustituye a la anterior');
select is((select e.datos ->> 'nota' from public.eventos e where e.clave_operacion = pg_temp.k(384)), 'Primera nota', '152. y la nota anterior queda en el evento (nada se borra)');
select is((select e.datos ->> 'nota' from public.eventos e where e.clave_operacion = pg_temp.k(385)), 'Aceptado por teléfono', '153. cada evento guarda su nota');

-- ===================== 11. R-059: se bloquea por la SITUACIÓN FÍSICA del equipo, no por donde_se_hace =====================
-- Un trabajo sin plan nace en el taller y sus equipos pueden no haberse movido nunca: los 10 tipos sin plan y los 6 con plan de taller se terminan con un
-- equipo EN_CLIENTE (con cantidad o identificado). RECOGIDO y EN_TALLER siempre bloquean; TERMINADO y PARCIAL bloquean si el trabajo es del taller.
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, donde_se_hace)
select '9001-82-90', id, 12, 'SIN_CANTIDAD', 'ACTIVO', 'TALLER' from public.centros where numero = '82';
create function pg_temp.args(tipo text) returns text language sql as $$
  select case when tipo in ('PRE', 'EST') then $q$p_nota => 'Enviado', p_fecha_envio => date '2026-12-14', p_resultado => 'ACEPTADO'$q$
              when tipo in ('INC', 'DIA', 'REM') then $q$p_nota => 'Hecho', p_resuelto => 'RESUELTO'$q$
              else $q$p_nota => 'Hecho'$q$ end $$;
-- Abre un trabajo del tipo (con plan o sin él), le deja un equipo en la situación indicada y lo termina. ident = equipo identificado o solo cantidad.
create function pg_temp.caso(k int, tipo text, con_plan boolean, ident boolean, situacion text default 'EN_CLIENTE', donde text default null) returns text language plpgsql as $$
declare v_t bigint; v_eq bigint;
begin
  v_t := pg_temp.abre(k, tipo, case when con_plan then null else '82' end, case when con_plan then '9001-82-90' end);
  if donde is not null then update public.trabajos set donde_se_hace = donde where id = v_t; end if;
  if ident then
    insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'R059-' || k from public.centros where numero = '82' returning id into v_eq;
  end if;
  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, terminado_en, entregado_en)
  values (v_t, v_eq, 1, situacion, case when situacion in ('TERMINADO', 'PARCIAL', 'ENTREGADO') then current_date end, case when situacion = 'ENTREGADO' then current_date end);
  if tipo in ('INS', 'DES') then   -- estos tipos terminan con los equipos instalados o retirados (distintos de la fila del trabajo)
    insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'R059X-' || k from public.centros where numero = '82' returning id into v_eq;
    return pg_temp.termina(k + 1, v_t, format($q$p_fecha => date '2026-12-12', p_equipos => array[%s]$q$, v_eq));
  end if;
  return pg_temp.termina(k + 1, v_t, pg_temp.args(tipo));
end $$;
select is(pg_temp.caso(400, 'INC', false, false), 'ok', 'R059-01. sin plan, INC, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(402, 'INC', false, true), 'ok', 'R059-02. sin plan, INC, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(404, 'DIA', false, false), 'ok', 'R059-03. sin plan, DIA, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(406, 'DIA', false, true), 'ok', 'R059-04. sin plan, DIA, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(408, 'REM', false, false), 'ok', 'R059-05. sin plan, REM, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(410, 'REM', false, true), 'ok', 'R059-06. sin plan, REM, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(412, 'INS', false, false), 'ok', 'R059-07. sin plan, INS, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(414, 'INS', false, true), 'ok', 'R059-08. sin plan, INS, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(416, 'DES', false, false), 'ok', 'R059-09. sin plan, DES, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(418, 'DES', false, true), 'ok', 'R059-10. sin plan, DES, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(420, 'PRE', false, false), 'ok', 'R059-11. sin plan, PRE, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(422, 'PRE', false, true), 'ok', 'R059-12. sin plan, PRE, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(424, 'EST', false, false), 'ok', 'R059-13. sin plan, EST, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(426, 'EST', false, true), 'ok', 'R059-14. sin plan, EST, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(428, 'FAB', false, false), 'ok', 'R059-15. sin plan, FAB, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(430, 'FAB', false, true), 'ok', 'R059-16. sin plan, FAB, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(432, 'ALQ', false, false), 'ok', 'R059-17. sin plan, ALQ, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(434, 'ALQ', false, true), 'ok', 'R059-18. sin plan, ALQ, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(436, 'INT', false, false), 'ok', 'R059-19. sin plan, INT, por cantidad con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(438, 'INT', false, true), 'ok', 'R059-20. sin plan, INT, identificado con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(440, 'INC', true, false), 'ok', 'R059-21. con plan de taller, INC con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(442, 'INC', true, true), 'ok', 'R059-22. con plan de taller, INC, equipo identificado EN_CLIENTE: se termina');
select is(pg_temp.caso(444, 'DIA', true, false), 'ok', 'R059-23. con plan de taller, DIA con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(446, 'DIA', true, true), 'ok', 'R059-24. con plan de taller, DIA, equipo identificado EN_CLIENTE: se termina');
select is(pg_temp.caso(448, 'INS', true, false), 'ok', 'R059-25. con plan de taller, INS con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(450, 'INS', true, true), 'ok', 'R059-26. con plan de taller, INS, equipo identificado EN_CLIENTE: se termina');
select is(pg_temp.caso(452, 'DES', true, false), 'ok', 'R059-27. con plan de taller, DES con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(454, 'DES', true, true), 'ok', 'R059-28. con plan de taller, DES, equipo identificado EN_CLIENTE: se termina');
select is(pg_temp.caso(456, 'PRE', true, false), 'ok', 'R059-29. con plan de taller, PRE con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(458, 'PRE', true, true), 'ok', 'R059-30. con plan de taller, PRE, equipo identificado EN_CLIENTE: se termina');
select is(pg_temp.caso(460, 'EST', true, false), 'ok', 'R059-31. con plan de taller, EST con el equipo EN_CLIENTE: se termina');
select is(pg_temp.caso(462, 'EST', true, true), 'ok', 'R059-32. con plan de taller, EST, equipo identificado EN_CLIENTE: se termina');
-- RECOGIDO y EN_TALLER bloquean siempre, también en un trabajo del centro; TERMINADO y PARCIAL solo en el taller
select is(pg_temp.caso(464, 'INC', false, false, 'RECOGIDO', 'CENTRO'), 'error:Quedan 1 equipos por entregar', 'R059-a. RECOGIDO bloquea aunque el trabajo sea del centro');
select is(pg_temp.caso(466, 'DIA', false, true, 'EN_TALLER', 'CENTRO'), 'error:Quedan 1 equipos por entregar', 'R059-b. EN_TALLER bloquea aunque el trabajo sea del centro');
select is(pg_temp.caso(468, 'INC', false, false, 'TERMINADO', 'TALLER'), 'error:Quedan 1 equipos por entregar', 'R059-c. TERMINADO en un trabajo del taller bloquea hasta la entrega');
select is(pg_temp.caso(470, 'DIA', false, true, 'PARCIAL', 'TALLER'), 'error:Quedan 1 equipos por entregar', 'R059-d. PARCIAL en un trabajo del taller bloquea hasta la entrega');
select is(pg_temp.caso(472, 'REM', false, false, 'TERMINADO', 'CENTRO'), 'ok', 'R059-e. TERMINADO en un trabajo del centro (hecho allí) no bloquea');
select is(pg_temp.caso(474, 'INC', false, false, 'ENTREGADO', 'TALLER'), 'ok', 'R059-f. ENTREGADO no bloquea');

select * from finish();
rollback;
