-- BD-14/BD-16 · D-T2 = C (15/12/2026 23:12): un equipo de un trabajo que se hace «en el centro» se recibe en el taller SIN cambiar el trabajo, y NO se pierde al cerrar.
-- Reescrita tras la revisión del 16/12/2026 (P1-1): todo el recorrido se hace con las FUNCIONES REALES (abrir, prever, recibir, identificar, terminar, resultado,
-- cerrar, entregar, rectificar, recoger, móvil); ningún equipo se lleva a TERMINADO con un UPDATE directo a la tabla. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(121);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000082a1'), ('00000000-0000-0000-0000-0000000082a2'), ('00000000-0000-0000-0000-0000000082a3');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000082a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000082a2', 'Técnico ficticio', 'tecnico', true), ('00000000-0000-0000-0000-0000000082a3', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '86', 'Centro ficticio 86' from public.clientes;
-- Planes del centro (todos «se hacen en el centro» salvo el 99, de taller)
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion, donde_se_hace)
select p, c.id, 12, 'CANTIDAD', 3, 'ACTIVO', case when p = '9001-86-99' then 'TALLER' else 'CENTRO' end
  from public.centros c, unnest(array['9001-86-01', '9001-86-02', '9001-86-03', '9001-86-04', '9001-86-05', '9001-86-06', '9001-86-07', '9001-86-08', '9001-86-99']) p where c.numero = '86';
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-86-' || n from public.centros, generate_series(1, 6) n;
-- Rehecha el 20/12 (P1-1 y P1-3 del dictamen del 16/12): otro centro, dos planes más y un equipo propio para esas pruebas.
insert into public.centros (cliente_id, numero, nombre) select id, '87', 'Centro ficticio 87' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion, donde_se_hace)
select p, c.id, 12, 'CANTIDAD', 3, 'ACTIVO', 'CENTRO' from public.centros c, (values ('9001-86-10', '86'), ('9001-86-11', '86'), ('9001-87-01', '87')) v(p, n) where c.numero = v.n;
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-86-9' from public.centros where numero = '86';
insert into public.plan_equipos (plan_id, equipo_id, alta_en) select '9001-86-10', id, current_date - 30 from public.equipos where numero_serie = 'FIC-86-9';

create temp table r (n text primary key, v text);
grant all on r to public;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000082' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.of() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000082a1'::uuid $$;
create function pg_temp.tec() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000082a2'::uuid $$;
create function pg_temp.tec2() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000082a3'::uuid $$;
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.sesion(u uuid) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create function pg_temp.sin_sesion() returns void language sql as $$ select set_config('request.jwt.claims', '', true) $$;
create function pg_temp.t(nombre text) returns bigint language sql as $$ select r.v::bigint from r where r.n = nombre $$;
-- Abre un MTO del plan (CANTIDAD 3, sin equipos identificados: un bloque de 3 en el cliente) o de un DIA con plan.
create function pg_temp.abre(k int, plan text, tipo text default 'MTO', nivel text default 'CANTIDAD', cant int default 3, equipos bigint[] default '{}') returns bigint language sql as $$
  select public.fn_trabajo_abrir(pg_temp.k(k), plan, tipo, nivel, cant, null, equipos, pg_temp.of(), 'OFICINA') $$;
create function pg_temp.eq(serie text) returns bigint language sql as $$ select id from public.equipos where numero_serie = serie $$;
-- La fila (id) del bloque sin identificar de un trabajo en una situación
create function pg_temp.bloque(t bigint, sit text) returns bigint language sql as $$
  select id from public.trabajo_equipos where trabajo_id = t and equipo_id is null and not anulado and situacion = sit order by id limit 1 $$;
create function pg_temp.unidades(t bigint) returns bigint language sql as $$ select coalesce(sum(cantidad), 0) from public.trabajo_equipos where trabajo_id = t and not anulado $$;
create function pg_temp.con_marca(t bigint) returns bigint language sql as $$ select coalesce(sum(cantidad), 0) from public.trabajo_equipos where trabajo_id = t and not anulado and recibido_en is not null $$;
create function pg_temp.cierra(k int, t bigint) returns text language sql as $$ select pg_temp.intenta(format($f$ select public.fn_trabajo_cerrar(pg_temp.k(%s), %s, null, pg_temp.of(), 'OFICINA') $f$, k, t)) $$;
create function pg_temp.termina_fila(k int, fila bigint, cant int default null) returns text language sql as $$
  select pg_temp.intenta(format($f$ select public.fn_trabajo_equipo_terminar(pg_temp.k(%s), %s, current_date, %s, pg_temp.of(), 'OFICINA') $f$, k, fila, coalesce(cant::text, 'null'))) $$;

-- ===================== 1. Esquema y permisos =====================
select has_column('public', 'trabajo_equipos', 'recibido_en', '1. trabajo_equipos.recibido_en existe');
select is((select count(*)::int from pg_proc where proname = 'fn_trabajo_terminar' and pronamespace = 'public'::regnamespace), 1, '1b. una sola fn_trabajo_terminar (la de 13 parámetros de BD-17; esta migración no crea una sobrecarga)');
select ok((select pg_get_function_arguments(oid) from pg_proc where proname = 'fn_trabajo_terminar' and pronamespace = 'public'::regnamespace) ~ 'p_cantidad integer', '1c. y conserva p_cantidad (terminar por cantidad)');
select ok(not has_column_privilege('authenticated', 'public.trabajo_equipos', 'recibido_en', 'update'), '2. un usuario no escribe la marca a mano');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_recibir(uuid,bigint,integer,text,text,uuid,text)', 'execute'), '3. anon no recibe equipos');
select ok(not has_function_privilege('authenticated', 'public.fn_trabajo_equipos_custodia()', 'execute'), '4. la función del disparador de custodia no se llama a mano');

-- ===================== 2. El recorrido real: transporte de la agencia (AGENCIA_NUESTRA) =====================
insert into r values ('t', pg_temp.abre(1, '9001-86-01')::text);
select is((select donde_se_hace from public.trabajos where id = pg_temp.t('t')), 'CENTRO', '5. el trabajo se hace en el centro');
select is((select cantidad || '|' || situacion || '|' || (recibido_en is null)::text from public.trabajo_equipos where trabajo_id = pg_temp.t('t')), '3|EN_CLIENTE|true', '6. nace un bloque de 3 en el cliente, sin marca');
select pg_temp.sesion(pg_temp.of());
set local role authenticated;
insert into r values ('prever', pg_temp.intenta(format($$ select public.fn_transporte_prever(pg_temp.k(2), %s, 'ENTRADA', 'AGENCIA_NUESTRA', null, null, 1, null, null) $$, pg_temp.t('t'))));
insert into r values ('llega', pg_temp.intenta($$ select public.fn_transporte_llegada(pg_temp.k(3), (select id from public.transportes where clave_operacion = pg_temp.k(2)), current_date) $$));
reset role; select pg_temp.sin_sesion();
select is((select v from r where n = 'prever'), 'ok', '7. se prevé la entrada de los equipos de un trabajo del centro (antes se rechazaba)');
select is((select v from r where n = 'llega'), 'ok', '8. la llegada los recibe');
select is((select cantidad || '|' || situacion || '|' || (recibido_en is not null)::text from public.trabajo_equipos where trabajo_id = pg_temp.t('t')), '3|EN_TALLER|true', '9. el bloque de 3 está en el taller y lleva la marca');
select is((select donde_se_hace || '|' || tipo || '|' || estado from public.trabajos where id = pg_temp.t('t')), 'CENTRO|MANTENIMIENTO|ABIERTO', '10. el trabajo no cambia: sigue del centro, mismo tipo, abierto');
select is((select count(*)::int from public.trabajos where plan_id = '9001-86-01'), 1, '11. no se abre ningún otro trabajo');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_recibir' and (datos ->> 'trabajo_id')::bigint = pg_temp.t('t') and datos ->> 'origen_entrada' = 'RECOGIDA_AGENCIA'), 1, '12. la recepción deja su evento con el origen de la agencia');
-- Identificar una unidad del bloque
select is(pg_temp.intenta(format($$ select public.fn_trabajo_identificar(pg_temp.k(4), %s, 'Generador ficticio', 'NUEVO-86-1', pg_temp.of(), 'OFICINA') $$, pg_temp.t('t'))), 'ok', '13. se identifica una unidad del bloque');
select is(pg_temp.unidades(pg_temp.t('t'))::int, 3, '14. se conservan las cantidades (3 unidades)');
select is(pg_temp.con_marca(pg_temp.t('t'))::int, 3, '15. y las tres conservan la marca recibido_en (la unidad identificada también)');
-- Terminar parcialmente un bloque
select is(pg_temp.termina_fila(5, pg_temp.bloque(pg_temp.t('t'), 'EN_TALLER'), 1), 'ok', '16. se termina 1 unidad del bloque (parcial)');
select is(pg_temp.unidades(pg_temp.t('t'))::int, 3, '17. siguen siendo 3 unidades');
select is(pg_temp.con_marca(pg_temp.t('t'))::int, 3, '18. la fila partida (TERMINADO) también lleva la marca: P1-1');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('t') and situacion = 'TERMINADO' and recibido_en is not null), 1, '19. una fila terminada con marca');
select is(pg_temp.termina_fila(6, (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('t') and equipo_id is not null)), 'ok', '20. se termina la unidad identificada');
select is(pg_temp.termina_fila(7, pg_temp.bloque(pg_temp.t('t'), 'EN_TALLER')), 'ok', '21. y lo que quedaba del bloque');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('t') and not anulado and situacion = 'TERMINADO' and recibido_en is not null), 3, '22. tres filas TERMINADAS, todas con su marca');
-- Resultado por el procedimiento real
select is(pg_temp.intenta(format($$ select public.fn_trabajo_registrar_resultado(pg_temp.k(8), %s, current_date, true, null, null, pg_temp.of(), 'OFICINA') $$, pg_temp.t('t'))), 'ok', '23. se registra el resultado del trabajo por el procedimiento real');
select is(pg_temp.cierra(9, pg_temp.t('t')), 'error:Quedan 3 equipos por entregar', '24. con la custodia pendiente el trabajo del centro NO cierra');
select is((select motivo_no_cerrable from public.v_trabajos_progreso where trabajo_id = pg_temp.t('t')), 'Quedan 3 equipos por entregar', '25. la vista de progreso da el mismo motivo');
select is((select count(*)::int from public.v_equipos_situacion where trabajo_id = pg_temp.t('t') and situacion = 'EN_CLIENTE'), 0, '26. y ninguna unidad sale como EN_CLIENTE');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_entregar(pg_temp.k(10), %s, current_date, null, pg_temp.of(), 'OFICINA') $$, pg_temp.t('t'))), 'ok', '27. se entregan');
select is(pg_temp.cierra(11, pg_temp.t('t')), 'ok', '28. entregados, el trabajo cierra');
select is((select estado from public.trabajos where id = pg_temp.t('t')), 'CERRADO', '29. y queda cerrado');

-- ===================== 3. Mensajería del cliente (MENSAJERIA_CLIENTE) =====================
insert into r values ('m', pg_temp.abre(20, '9001-86-02')::text);
select pg_temp.sesion(pg_temp.of());
set local role authenticated;
insert into r values ('m_prev', pg_temp.intenta(format($$ select public.fn_transporte_prever(pg_temp.k(21), %s, 'ENTRADA', 'MENSAJERIA_CLIENTE', 'Agencia ficticia', 'SEG-1', 1, null, null) $$, pg_temp.t('m'))));
insert into r values ('m_lleg', pg_temp.intenta($$ select public.fn_transporte_llegada(pg_temp.k(22), (select id from public.transportes where clave_operacion = pg_temp.k(21)), current_date) $$));
reset role; select pg_temp.sin_sesion();
select is((select v from r where n = 'm_prev') || '|' || (select v from r where n = 'm_lleg'), 'ok|ok', '30. por mensajería: prever y recibir');
select is(pg_temp.con_marca(pg_temp.t('m'))::int, 3, '31. los 3 llevan la marca');
select is(pg_temp.termina_fila(23, pg_temp.bloque(pg_temp.t('m'), 'EN_TALLER'), 2), 'ok', '32. se termina una parte del bloque');
select is(pg_temp.con_marca(pg_temp.t('m'))::int, 3, '33. y todo sigue marcado');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_recibir' and (datos ->> 'trabajo_id')::bigint = pg_temp.t('m') and datos ->> 'origen_entrada' = 'MENSAJERIA_CLIENTE'), 1, '34. el evento recoge el origen «mensajería del cliente»');

-- ===================== 4. Recepción directa por el técnico del trabajo y permisos =====================
insert into r values ('d', pg_temp.abre(30, '9001-86-03')::text);
select is(public.fn_trabajo_asignar(pg_temp.k(31), pg_temp.t('d'), pg_temp.tec(), pg_temp.of(), 'OFICINA'), pg_temp.t('d'), '35. el trabajo se asigna al técnico');
insert into r values ('d_cli', pg_temp.bloque(pg_temp.t('d'), 'EN_CLIENTE')::text);
select pg_temp.sesion(pg_temp.tec2());
set local role authenticated;
select ok(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(32), %s, 1, 'TECNICO', null, null, 'MOVIL') $$, pg_temp.t('d_cli'))) like 'error:%no es tuyo%',
  '36. permisos: otro técnico no recibe equipos de un trabajo que no es suyo');
reset role; select pg_temp.sin_sesion();
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(33), %s, 1, 'TECNICO', null, pg_temp.tec(), 'OFICINA') $$, pg_temp.bloque(pg_temp.t('d'), 'EN_CLIENTE'))), 'ok', '37. el técnico del trabajo recibe 1 equipo directamente');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('d') and not anulado and situacion = 'EN_TALLER' and recibido_en is not null and cantidad = 1), 1, '38. la fila partida de la recepción lleva la marca');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('d') and not anulado and situacion = 'EN_CLIENTE' and recibido_en is null and cantidad = 2), 1, '39. y el resto del bloque (2) sigue en el cliente, sin marca');
insert into r values ('d_tal', pg_temp.bloque(pg_temp.t('d'), 'EN_TALLER')::text);
select pg_temp.sesion(pg_temp.tec2());
set local role authenticated;
select ok(pg_temp.intenta(format($$ select public.fn_trabajo_equipo_terminar(pg_temp.k(34), %s, current_date, null, null, 'MOVIL') $$, pg_temp.t('d_tal'))) like 'error:%no es tuyo%', '40. permisos: otro técnico tampoco lo termina');
reset role; select pg_temp.sin_sesion();
select is(pg_temp.intenta(format($$ select public.fn_trabajo_equipo_terminar(pg_temp.k(35), %s, current_date, null, pg_temp.tec(), 'MOVIL') $$, pg_temp.bloque(pg_temp.t('d'), 'EN_TALLER'))), 'ok', '41. el técnico del trabajo lo termina');
select is(pg_temp.con_marca(pg_temp.t('d'))::int, 1, '42. la unidad terminada conserva la marca (1) y las 2 del cliente no la tienen');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('d') and not anulado and situacion = 'TERMINADO' and recibido_en is not null), 1, '43. la unidad terminada en el taller sigue bajo nuestra custodia (marca)');
select ok(pg_temp.cierra(37, pg_temp.t('d')) like 'error:%', '44. y el trabajo no cierra (aunque las otras 2 estén en el cliente)');

-- ===================== 5. Recepción desde el móvil (cola) =====================
insert into r values ('mo', pg_temp.abre(40, '9001-86-04')::text);
select pg_temp.sesion(pg_temp.tec());
set local role authenticated;
select is(pg_temp.intenta(format($$ select public.fn_movil_enviar(pg_temp.k(41), 'trabajo_recibir', %L::jsonb, now()) $$,
  json_build_object('trabajo_equipo_id', (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('mo') and equipo_id is null), 'cantidad', 2, 'origen_entrada', 'TECNICO')::text)), 'ok', '45. el técnico recibe 2 desde el móvil');
reset role; select pg_temp.sin_sesion();
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('mo') and not anulado and situacion = 'EN_TALLER' and recibido_en is not null and cantidad = 2), 1, '46. la fila recibida desde el móvil lleva la marca');
select is(pg_temp.termina_fila(42, pg_temp.bloque(pg_temp.t('mo'), 'EN_TALLER'), 1), 'ok', '47. se termina 1 de las 2');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('mo') and not anulado and recibido_en is not null), 2, '48. las dos filas (1 terminada y 1 en el taller) llevan la marca');

-- ===================== 6. Rectificaciones =====================
insert into r values ('rc', pg_temp.abre(50, '9001-86-05', 'MTO', 'CANTIDAD', 1)::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(51), %s, null, 'CLIENTE_EN_PERSONA', null, pg_temp.of(), 'OFICINA') $$, pg_temp.bloque(pg_temp.t('rc'), 'EN_CLIENTE'))), 'ok', '49. recepción directa (el cliente lo trae en persona)');
select is(pg_temp.termina_fila(52, pg_temp.bloque(pg_temp.t('rc'), 'EN_TALLER')), 'ok', '50. se termina');
select is(pg_temp.intenta(format($$ select public.fn_rectificar(pg_temp.k(53), 'trabajo_equipos', %s, 'Faltaba un accesorio', 'PARCIAL', pg_temp.of(), 'OFICINA') $$, pg_temp.bloque(pg_temp.t('rc'), 'TERMINADO'))), 'ok', '51. se rectifica a PARCIAL');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('rc') and not anulado and situacion = 'PARCIAL' and recibido_en is not null), 1, '52. la fila sustituta conserva la marca (custodia)');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_registrar_resultado(pg_temp.k(54), %s, current_date, false, null, null, pg_temp.of(), 'OFICINA') $$, pg_temp.t('rc'))), 'ok', '53. resultado (no completo: queda un PARCIAL)');
select ok(pg_temp.cierra(55, pg_temp.t('rc')) like 'error:%' and (select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('rc') and not anulado and situacion = 'PARCIAL' and recibido_en is not null) = 1, '54. un PARCIAL rectificado en el taller conserva la custodia y no deja cerrar');
select is(pg_temp.intenta(format($$ select public.fn_rectificar(pg_temp.k(56), 'trabajo_equipos', %s, 'No había llegado', 'EN_CLIENTE', pg_temp.of(), 'OFICINA') $$,
  (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('rc') and not anulado and situacion = 'PARCIAL'))), 'ok', '55. se rectifica de nuevo a «en el cliente»');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('rc') and not anulado and situacion = 'EN_CLIENTE' and recibido_en is null), 1, '56. a «en el cliente» se le quita la marca: ya no está bajo nuestra custodia');
select is(pg_temp.intenta(format($$ select public.fn_rectificar(pg_temp.k(57), 'trabajo_equipos', %s, 'Intento ajeno', 'PARCIAL', pg_temp.tec2(), 'MOVIL') $$,
  (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('rc') and not anulado))), 'error:Solo puedes rectificar tus registros mientras el trabajo está abierto', '57. permisos: un técnico ajeno no rectifica');

-- ===================== 7. Recogido por nosotros y terminado: la custodia también cuenta =====================
insert into r values ('rg', pg_temp.abre(60, '9001-86-06', 'MTO', 'SIN_CANTIDAD', null, array[pg_temp.eq('FIC-86-1'), pg_temp.eq('FIC-86-2')])::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recoger(pg_temp.k(61), %s, current_date, pg_temp.of(), 'OFICINA', null) $$, pg_temp.t('rg'))), 'ok', '58. se recogen los equipos de un trabajo del centro');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('rg') and situacion = 'RECOGIDO' and recibido_en is null), 2, '59. quedan RECOGIDOS (sin marca: siempre bloquean)');
select is(pg_temp.termina_fila(62, (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('rg') and equipo_id = pg_temp.eq('FIC-86-1'))), 'ok', '60. se termina uno que estaba RECOGIDO');
select is((select (situacion = 'TERMINADO' and recibido_en is not null)::text from public.trabajo_equipos where trabajo_id = pg_temp.t('rg') and equipo_id = pg_temp.eq('FIC-86-1')), 'true', '61. al pasar de RECOGIDO a TERMINADO recibe la marca de custodia (disparador)');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_equipo_situacion(pg_temp.k(63), %s, 'PARCIAL', null, pg_temp.of(), 'OFICINA') $$,
  (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('rg') and equipo_id = pg_temp.eq('FIC-86-2')))), 'ok', '62. y otro pasa de RECOGIDO a PARCIAL');
select is((select (situacion = 'PARCIAL' and recibido_en is not null)::text from public.trabajo_equipos where trabajo_id = pg_temp.t('rg') and equipo_id = pg_temp.eq('FIC-86-2')), 'true', '63. también recibe la marca');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_registrar_resultado(pg_temp.k(64), %s, current_date, false, null, null, pg_temp.of(), 'OFICINA') $$, pg_temp.t('rg'))), 'ok', '64. resultado (no completo: hay un PARCIAL)');
select ok(pg_temp.cierra(65, pg_temp.t('rg')) like 'error:%' and (select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('rg') and not anulado and situacion in ('TERMINADO', 'PARCIAL') and recibido_en is not null) = 2, '65. no cierra: TERMINADO y PARCIAL con custodia pendiente (2 filas con marca)');

-- Rectificar una fila RECOGIDA (sin marca) a PARCIAL: la sustituta recibe la marca, porque ya está bajo nuestra custodia
insert into r values ('rr', pg_temp.abre(66, '9001-86-08', 'MTO', 'SIN_CANTIDAD', null, array[pg_temp.eq('FIC-86-6')])::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recoger(pg_temp.k(67), %s, current_date, pg_temp.of(), 'OFICINA', null) $$, pg_temp.t('rr'))), 'ok', '65b. se recoge el equipo');
select is(pg_temp.intenta(format($$ select public.fn_rectificar(pg_temp.k(68), 'trabajo_equipos', %s, 'Quedó a medias', 'PARCIAL', pg_temp.of(), 'OFICINA') $$,
  (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('rr') and not anulado))), 'ok', '65c. se rectifica a PARCIAL la fila recogida');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.t('rr') and not anulado and situacion = 'PARCIAL' and recibido_en is not null), 1, '65d. la sustituta PARCIAL, que venía de RECOGIDO, recibe la marca de custodia');

-- ===================== 8. fn_trabajo_terminar (DIA del centro) con funciones reales =====================
insert into r values ('di', pg_temp.abre(70, '9001-86-07', 'DIA', 'SIN_CANTIDAD', null, array[pg_temp.eq('FIC-86-3')])::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_terminar(pg_temp.k(71), %s, p_nota => 'Mira', p_resuelto => 'RESUELTO', p_autor => pg_temp.of()) $$, pg_temp.t('di'))), 'ok',
  '66. un DIA del centro con el equipo en el cliente (nunca recogido) se termina sin inventar una recogida');
insert into r values ('di2', pg_temp.abre(72, '9001-86-07', 'DIA', 'SIN_CANTIDAD', null, array[pg_temp.eq('FIC-86-4')])::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(73), (select id from public.trabajo_equipos where trabajo_id = %s), null, 'TECNICO', null, pg_temp.of(), 'OFICINA') $$, pg_temp.t('di2'))), 'ok', '67. otro DIA: su equipo se recibe en el taller');
select is(pg_temp.termina_fila(74, (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('di2'))), 'ok', '68. se termina');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_terminar(pg_temp.k(75), %s, p_nota => 'Mira', p_resuelto => 'PASA_A_OTRO', p_autor => pg_temp.of()) $$, pg_temp.t('di2'))), 'error:Quedan 1 equipos por entregar',
  '69. P1: terminar un DIA del centro con un equipo recibido en el taller y sin entregar se rechaza');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_entregar(pg_temp.k(76), %s, current_date, null, pg_temp.of(), 'OFICINA') $$, pg_temp.t('di2'))), 'ok', '70. se entrega');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_terminar(pg_temp.k(77), %s, p_nota => 'Mira', p_resuelto => 'PASA_A_OTRO', p_autor => pg_temp.of()) $$, pg_temp.t('di2'))), 'ok', '71. entregado, el DIA se termina');

-- ===================== 9. P2: coherencia entre el cierre normal (vista) y fn_trabajo_terminar =====================
-- Decisión de BD-16 (documentada en la migración): fn_trabajo_cerrar sigue exigiendo entrega de todo lo no entregado en un trabajo del TALLER (comportamiento de
-- main, sin tocar); fn_trabajo_terminar bloquea solo por la situación física del equipo. Diferencia: un equipo EN_CLIENTE en un trabajo del taller.
insert into r values ('ta', pg_temp.abre(80, '9001-86-99', 'MTO', 'CANTIDAD', 1)::text);
select is((select motivo_no_cerrable from public.v_trabajos_progreso where trabajo_id = pg_temp.t('ta')), 'Falta registrar el resultado REALIZADO', '72. un trabajo del taller con un equipo EN_CLIENTE no se puede cerrar (cierre normal sin cambios respecto a main); terminar (siguiente prueba) mira solo la situación física');
insert into r values ('ti', public.fn_trabajo_abrir(pg_temp.k(81), null, 'DIA', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('FIC-86-5')], pg_temp.of(), 'OFICINA', (select id from public.centros where numero = '86'))::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_terminar(pg_temp.k(82), %s, p_nota => 'Mira', p_resuelto => 'RESUELTO', p_autor => pg_temp.of()) $$, pg_temp.t('ti'))), 'ok',
  '73. mientras que terminar un DIA (sin plan, nace en el taller) con el equipo EN_CLIENTE no lo bloquea: el criterio de terminar es la situación física');

-- ===================== 10. P1-1 (dictamen del 16/12): identificar con el criterio de custodia común =====================
-- Equipo del centro 86, recibido en el taller desde un trabajo del CENTRO y terminado sin entregar: identificarlo por modelo y serie
-- desde un trabajo del centro 87 se rechaza, y el equipo conserva su centro, su vínculo con el plan y su custodia.
insert into r values ('cu', pg_temp.abre(90, '9001-86-10', 'MTO', 'SIN_CANTIDAD', null, array[pg_temp.eq('FIC-86-9')])::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(91), (select id from public.trabajo_equipos where trabajo_id = %s), null, 'TECNICO', null, pg_temp.of(), 'OFICINA') $$, pg_temp.t('cu'))), 'ok', '74. el equipo del centro 86 se recibe en el taller');
select is(pg_temp.termina_fila(92, (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('cu') and not anulado)), 'ok', '75. y se termina, sin entregar');
insert into r values ('otro', pg_temp.abre(93, '9001-87-01', 'MTO', 'CANTIDAD', 1)::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_identificar(pg_temp.k(94), %s, 'Generador ficticio', 'FIC-86-9', pg_temp.of(), 'OFICINA') $$, pg_temp.t('otro'))),
  'error:El equipo está fuera del centro en otro trabajo abierto. Administración debe revisar el movimiento', '76. P1-1: identificarlo desde otro centro se rechaza');
select is((select c.numero from public.equipos e join public.centros c on c.id = e.centro_id where e.id = pg_temp.eq('FIC-86-9')), '86', '77. conserva su centro');
select is((select count(*)::int from public.plan_equipos where equipo_id = pg_temp.eq('FIC-86-9') and plan_id = '9001-86-10' and baja_en is null), 1, '78. conserva su vínculo con el plan');
select is((select (situacion = 'TERMINADO' and recibido_en is not null)::text from public.trabajo_equipos where trabajo_id = pg_temp.t('cu') and not anulado), 'true', '79. y su custodia');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_entregar(pg_temp.k(95), %s, current_date, null, pg_temp.of(), 'OFICINA') $$, pg_temp.t('cu'))), 'ok', '80. se entrega al cliente');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_identificar(pg_temp.k(96), %s, 'Generador ficticio', 'FIC-86-9', pg_temp.of(), 'OFICINA') $$, pg_temp.t('otro'))), 'ok',
  '81. entregado, ya no está bajo nuestra custodia: se puede identificar en el otro centro (el caso pasa a revisión de administración, como siempre)');

-- ===================== 11. P1-3 (dictamen del 16/12): bloques con la misma situación y distinta custodia =====================
insert into r values ('bl', pg_temp.abre(100, '9001-86-11', 'MTO', 'CANTIDAD', 3)::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(101), %s, 1, 'TECNICO', null, pg_temp.of(), 'OFICINA') $$, pg_temp.bloque(pg_temp.t('bl'), 'EN_CLIENTE'))), 'ok', '82. se recibe en el taller 1 de los 3');
select is(pg_temp.termina_fila(102, pg_temp.bloque(pg_temp.t('bl'), 'EN_TALLER')), 'ok', '83. se termina el del taller');
select is(pg_temp.termina_fila(103, pg_temp.bloque(pg_temp.t('bl'), 'EN_CLIENTE')), 'ok', '84. y los dos mantenidos en el cliente');
select is((select string_agg(cantidad || ':' || situacion || ':' || (recibido_en is not null)::text, ',' order by recibido_en is not null) from public.trabajo_equipos
           where trabajo_id = pg_temp.t('bl') and not anulado), '2:TERMINADO:false,1:TERMINADO:true', '85. dos bloques TERMINADOS: uno en el cliente y otro en el taller');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_identificar(pg_temp.k(104), %s, 'Generador ficticio', 'NUEVO-86-11', pg_temp.of(), 'OFICINA') $$, pg_temp.t('bl'))),
  'error:Hay equipos sin identificar en sitios distintos (en el cliente, en el taller…): no se sabe cuál es. Vuelve a abrir el trabajo y elige el equipo',
  '86. P1-3: sin elegir la fila, no se identifica una unidad cuando los bloques tienen distinta custodia');
select is(pg_temp.intenta(format($$ select public.fn_trabajo_identificar(pg_temp.k(105), %s, 'Generador ficticio', 'NUEVO-86-11', pg_temp.of(), 'OFICINA', null, null, %s) $$,
  pg_temp.t('bl'), (select id from public.trabajo_equipos where trabajo_id = pg_temp.t('bl') and not anulado and recibido_en is not null))), 'ok', '87. eligiendo la fila del taller, sí');
select is((select (recibido_en is not null)::text from public.trabajo_equipos where trabajo_id = pg_temp.t('bl') and not anulado and equipo_id is not null), 'true',
  '88. y la unidad identificada se queda con la custodia del bloque del taller');

-- ===================== 12. P1 residual (dictamen sobre c7f7b3f): solo se entrega lo que está bajo custodia del taller =====================
-- Trabajo del CENTRO con 3 equipos identificados: 2 mantenidos en el cliente y 1 recibido y terminado en el taller; los 3 TERMINADO.
-- Solo el del taller se entrega (con selección explícita, sin ella, desde el móvil y en el justificante). Los otros 2 siguen TERMINADO.
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion, donde_se_hace)
select p, c.id, 12, 'CANTIDAD', 3, 'ACTIVO', 'CENTRO' from public.centros c, unnest(array['9001-86-12', '9001-86-13', '9001-86-14']) p where c.numero = '86';
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-86-2' || n from public.centros, generate_series(1, 3) n where numero = '86';
create function pg_temp.fila(t bigint, serie text) returns bigint language sql as $$
  select id from public.trabajo_equipos where trabajo_id = t and not anulado and equipo_id = pg_temp.eq(serie) $$;
create function pg_temp.entrega(k int, t bigint, filas bigint[] default null) returns text language sql as $$
  select pg_temp.intenta(format($f$ insert into r values (%L, public.fn_trabajo_entregar(pg_temp.k(%s), %s, current_date, %L::bigint[], pg_temp.of(), 'OFICINA')::text) $f$,
    'ent' || k, k, t, filas)) $$;
create function pg_temp.foto(t bigint) returns text language sql as $$
  select string_agg(coalesce(e.numero_serie, 'bloque') || ':' || te.cantidad || ':' || te.situacion || ':' || (te.recibido_en is not null)::text, ',' order by coalesce(e.numero_serie, 'bloque'), te.situacion)
  from public.trabajo_equipos te left join public.equipos e on e.id = te.equipo_id where te.trabajo_id = t and not te.anulado $$;
insert into r values ('cx', pg_temp.abre(110, '9001-86-12', 'MTO', 'SIN_CANTIDAD', null, array[pg_temp.eq('FIC-86-21'), pg_temp.eq('FIC-86-22'), pg_temp.eq('FIC-86-23')])::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(111), %s, null, 'TECNICO', null, pg_temp.of(), 'OFICINA') $$, pg_temp.fila(pg_temp.t('cx'), 'FIC-86-23'))), 'ok', '89. el FIC-86-23 se recibe en el taller');
select is(pg_temp.termina_fila(112, pg_temp.fila(pg_temp.t('cx'), 'FIC-86-21')), 'ok', '90. el FIC-86-21 se mantiene en el cliente y se termina');
select is(pg_temp.termina_fila(113, pg_temp.fila(pg_temp.t('cx'), 'FIC-86-22')), 'ok', '91. el FIC-86-22 también');
select is(pg_temp.termina_fila(114, pg_temp.fila(pg_temp.t('cx'), 'FIC-86-23')), 'ok', '92. y el del taller se termina allí');
select is(pg_temp.foto(pg_temp.t('cx')), 'FIC-86-21:1:TERMINADO:false,FIC-86-22:1:TERMINADO:false,FIC-86-23:1:TERMINADO:true', '93. los 3 TERMINADO; solo el del taller con custodia');
-- Con selección explícita: los del cliente se rechazan, solos o junto al del taller, y no se toca nada.
select is(pg_temp.entrega(115, pg_temp.t('cx'), array[pg_temp.fila(pg_temp.t('cx'), 'FIC-86-21')]),
  format('error:Algún equipo se ha mantenido en el centro y no está en el taller: no se entrega (%s)', pg_temp.fila(pg_temp.t('cx'), 'FIC-86-21')), '94. entregar uno mantenido en el cliente se rechaza');
select is(pg_temp.entrega(116, pg_temp.t('cx'), array[pg_temp.fila(pg_temp.t('cx'), 'FIC-86-21'), pg_temp.fila(pg_temp.t('cx'), 'FIC-86-22'), pg_temp.fila(pg_temp.t('cx'), 'FIC-86-23')]),
  format('error:Algún equipo se ha mantenido en el centro y no está en el taller: no se entrega (%s, %s)', pg_temp.fila(pg_temp.t('cx'), 'FIC-86-21'), pg_temp.fila(pg_temp.t('cx'), 'FIC-86-22')),
  '95. entregar los 3 se rechaza entero (nombra los 2 del cliente)');
select is(pg_temp.foto(pg_temp.t('cx')), 'FIC-86-21:1:TERMINADO:false,FIC-86-22:1:TERMINADO:false,FIC-86-23:1:TERMINADO:true', '96. tras los rechazos no ha cambiado nada');
-- Desde el móvil (cola): el mismo rechazo, visible (P0001).
select pg_temp.sesion(pg_temp.tec());
set local role authenticated;
select is(pg_temp.intenta(format($$ select public.fn_movil_enviar(pg_temp.k(117), 'trabajo_entregar', %L::jsonb, now()) $$,
  json_build_object('trabajo_id', pg_temp.t('cx'), 'fecha', current_date, 'filas', array[pg_temp.fila(pg_temp.t('cx'), 'FIC-86-22')])::text)) like 'error:Algún equipo se ha mantenido en el centro%', true,
  '97. desde el móvil, entregar uno mantenido en el cliente también se rechaza');
reset role; select pg_temp.sin_sesion();
-- El del taller sí se entrega, solo él; los del cliente siguen TERMINADO, con su identidad y sin custodia.
select is(pg_temp.entrega(118, pg_temp.t('cx'), array[pg_temp.fila(pg_temp.t('cx'), 'FIC-86-23')]), 'ok', '98. entregar el del taller, sí');
select is(pg_temp.t('ent118')::int, 1, '99. se entrega 1 equipo');
select is(pg_temp.foto(pg_temp.t('cx')), 'FIC-86-21:1:TERMINADO:false,FIC-86-22:1:TERMINADO:false,FIC-86-23:1:ENTREGADO:true',
  '100. los 2 del cliente siguen TERMINADO; el del taller ENTREGADO y conserva su marca; identidad y cantidades intactas');
select is((select (datos -> 'ids')::text from public.eventos where clave_operacion = pg_temp.k(118)), format('[%s]', pg_temp.fila(pg_temp.t('cx'), 'FIC-86-23')), '101. la entrega acredita solo el del taller');
-- Justificante: solo puede llevar el equipo entregado (los del cliente no coinciden con la entrega).
select is(pg_temp.intenta(format($$ select public.fn_justificante_registrar(pg_temp.k(119), pg_temp.k(118), %L::bigint[], 3, null, 'Cliente ausente', pg_temp.of(), 'OFICINA') $$,
  array[pg_temp.fila(pg_temp.t('cx'), 'FIC-86-21'), pg_temp.fila(pg_temp.t('cx'), 'FIC-86-22'), pg_temp.fila(pg_temp.t('cx'), 'FIC-86-23')])),
  'error:Los equipos del justificante no coinciden con los de esa entrega', '102. un justificante con los 3 no se acepta');
select is(pg_temp.intenta(format($$ select public.fn_justificante_registrar(pg_temp.k(120), pg_temp.k(118), %L::bigint[], 1, null, 'Cliente ausente', pg_temp.of(), 'OFICINA') $$,
  array[pg_temp.fila(pg_temp.t('cx'), 'FIC-86-23')])), 'ok', '103. el justificante lleva solo el del taller');
-- Sin nada más bajo custodia, «entregar todo» no entrega los del cliente.
select is(pg_temp.entrega(121, pg_temp.t('cx')), 'error:No hay equipos terminados que entregar', '104. sin selección, no queda nada que entregar: los del cliente no se entregan');
select is(pg_temp.foto(pg_temp.t('cx')), 'FIC-86-21:1:TERMINADO:false,FIC-86-22:1:TERMINADO:false,FIC-86-23:1:ENTREGADO:true', '105. y siguen TERMINADO');

-- Sin selección (null = todo lo entregable) en un bloque por cantidad: solo la unidad del taller.
insert into r values ('cy', pg_temp.abre(130, '9001-86-13', 'MTO', 'CANTIDAD', 3)::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(131), %s, 1, 'TECNICO', null, pg_temp.of(), 'OFICINA') $$, pg_temp.bloque(pg_temp.t('cy'), 'EN_CLIENTE'))), 'ok', '106. se recibe 1 de 3 en el taller');
select is(pg_temp.termina_fila(132, pg_temp.bloque(pg_temp.t('cy'), 'EN_TALLER')), 'ok', '107. se termina en el taller');
select is(pg_temp.termina_fila(133, pg_temp.bloque(pg_temp.t('cy'), 'EN_CLIENTE')), 'ok', '108. y las 2 del cliente allí');
select is(pg_temp.entrega(134, pg_temp.t('cy')), 'ok', '109. entregar sin selección');
select is(pg_temp.t('ent134')::int, 1, '110. entrega 1 (la del taller), no 3');
select is(pg_temp.foto(pg_temp.t('cy')), 'bloque:1:ENTREGADO:true,bloque:2:TERMINADO:false', '111. el bloque de 2 sigue TERMINADO en el cliente; cantidades intactas');
select is(pg_temp.unidades(pg_temp.t('cy'))::int, 3, '112. siguen siendo 3 unidades');

-- Trabajo del TALLER: como hasta ahora (sin selección, se entrega todo lo terminado, sin mirar la marca).
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion, donde_se_hace)
select '9001-86-98', id, 12, 'CANTIDAD', 2, 'ACTIVO', 'TALLER' from public.centros where numero = '86';
insert into r values ('tz', pg_temp.abre(140, '9001-86-98', 'MTO', 'CANTIDAD', 2)::text);
select is(pg_temp.intenta(format($$ select public.fn_trabajo_recibir(pg_temp.k(141), %s, null, 'TECNICO', null, pg_temp.of(), 'OFICINA') $$, pg_temp.bloque(pg_temp.t('tz'), 'EN_CLIENTE'))), 'ok', '113. taller: se reciben las 2');
select is(pg_temp.termina_fila(142, pg_temp.bloque(pg_temp.t('tz'), 'EN_TALLER')), 'ok', '114. y se terminan');
select is(pg_temp.entrega(143, pg_temp.t('tz')), 'ok', '115. taller: entregar sin selección');
select is(pg_temp.foto(pg_temp.t('tz')), 'bloque:2:ENTREGADO:true', '116. entrega las 2 unidades, como siempre');

select * from finish();
rollback;
