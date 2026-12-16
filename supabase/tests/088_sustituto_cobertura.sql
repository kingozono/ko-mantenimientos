-- BD-17 · El equipo que se deja al sustituir o intercambiar HEREDA la cobertura del plan, y la cobertura se ELIGE (16/12/2026). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(65);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000088a1');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000088a1', 'Oficina ficticia', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('89'), ('90'), ('91'), ('92')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select p, c.id, 12, 'SIN_CANTIDAD', 'ACTIVO' from (values ('9001-89-01', '89'), ('9001-89-02', '89'), ('9001-90-01', '90'), ('9001-91-01', '91'), ('9001-92-01', '92')) v(p, n) join public.centros c on c.numero = v.n;
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'Generador ficticio', 'FIC-' || c.numero || '-' || n from public.centros c, generate_series(1, 4) n;
-- FIC-89-1 está en los dos planes del centro 89; el resto, en uno.
insert into public.plan_equipos (plan_id, equipo_id, alta_en)
select x.p, e.id, date '2026-11-01' from (values ('9001-89-01', 'FIC-89-1'), ('9001-89-02', 'FIC-89-1'), ('9001-89-01', 'FIC-89-2'), ('9001-89-01', 'FIC-89-3'),
  ('9001-90-01', 'FIC-90-1'), ('9001-90-01', 'FIC-90-2'), ('9001-91-01', 'FIC-91-1'), ('9001-91-01', 'FIC-91-2'), ('9001-92-01', 'FIC-92-1')) x(p, s) join public.equipos e on e.numero_serie = x.s;

create temp table r (n text primary key, v text);
grant all on r to public;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000088' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.of() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000088a1'::uuid $$;
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.eq(serie text) returns bigint language sql as $$ select id from public.equipos where numero_serie = serie $$;
create function pg_temp.enplan(plan text, serie text) returns int language sql as $$
  select count(*)::int from public.plan_equipos where plan_id = plan and equipo_id = pg_temp.eq(serie) and baja_en is null $$;
-- sustituye(k, trabajo, retirado, nuevo, cobertura): la cobertura como literal SQL ('null' para no pasarla)
create function pg_temp.sustituye(k int, trabajo bigint, retirado bigint, serie text, cob text) returns text language sql as $$
  select pg_temp.intenta(format($f$ select public.fn_trabajo_equipo_sustituir(pg_temp.k(%s), %s, (select id from public.trabajo_equipos where trabajo_id = %s and equipo_id = %s), %s, 'Generador ficticio', %L, %s, pg_temp.of(), 'OFICINA', null) $f$,
    k, trabajo, trabajo, retirado, retirado, serie, cob)) $$;
create function pg_temp.intercambia(k int, trabajo bigint, retirado bigint, serie text, cob text) returns text language sql as $$
  select pg_temp.intenta(format($f$ select public.fn_trabajo_equipo_intercambiar(pg_temp.k(%s), %s, (select id from public.trabajo_equipos where trabajo_id = %s and equipo_id = %s), %s, 'Generador ficticio', %L, date '2026-12-16', %s, pg_temp.of(), 'OFICINA', null) $f$,
    k, trabajo, trabajo, retirado, retirado, serie, cob)) $$;
create function pg_temp.abre(k int, tipo text, plan text, centro text, equipos bigint[]) returns bigint language sql as $$
  select public.fn_trabajo_abrir(pg_temp.k(k), plan, tipo, 'SIN_CANTIDAD', null, null, equipos, pg_temp.of(), 'OFICINA', (select id from public.centros where numero = centro)) $$;

-- ===================== 1. El parámetro es obligatorio y sin valor por defecto =====================
select is((select count(*)::int from pg_proc where proname in ('fn_trabajo_equipo_sustituir', 'fn_trabajo_equipo_intercambiar')), 2, '1. una sola versión de cada función (sin sobrecargas ambiguas)');
select ok((select pg_get_function_arguments(oid) from pg_proc where proname = 'fn_trabajo_equipo_sustituir') !~ 'p_cobertura text DEFAULT', '2. sustituir: p_cobertura no tiene valor por defecto');
select ok((select pg_get_function_arguments(oid) from pg_proc where proname = 'fn_trabajo_equipo_intercambiar') !~ 'p_cobertura text DEFAULT', '3. intercambiar: p_cobertura no tiene valor por defecto');
select ok((select pg_get_function_arguments(oid) from pg_proc where proname = 'fn_trabajo_equipo_sustituir') ~ 'p_cobertura text', '4. y existe');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_equipo_sustituir(uuid,bigint,bigint,bigint,text,text,text,uuid,text,bigint)', 'execute'), '5. anon no sustituye');
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_equipo_intercambiar(uuid,bigint,bigint,bigint,text,text,date,text,uuid,text,bigint)', 'execute'), '6. authenticated sí intercambia');

-- ===================== 2. Sustituir con plan =====================
insert into r values ('rep1', pg_temp.abre(1, 'REP', '9001-89-01', null, array[pg_temp.eq('FIC-89-1')])::text),
                     ('rep2', pg_temp.abre(2, 'REP', '9001-89-01', null, array[pg_temp.eq('FIC-89-2')])::text);
select is(pg_temp.sustituye(10, (select v::bigint from r where n = 'rep1'), pg_temp.eq('FIC-89-1'), 'NUEVO-1', 'null'),
  'error:Hay que decidir la cobertura del plan: SE_QUEDA (el equipo dejado hereda los vínculos de plan del retirado) o TEMPORAL (préstamo: no los hereda)', '7. sin la decisión da error, no un valor por defecto');
select is(pg_temp.sustituye(10, (select v::bigint from r where n = 'rep1'), pg_temp.eq('FIC-89-1'), 'NUEVO-1', quote_literal('QUIZA')),
  'error:Hay que decidir la cobertura del plan: SE_QUEDA (el equipo dejado hereda los vínculos de plan del retirado) o TEMPORAL (préstamo: no los hereda)', '8. un valor que no es ninguno de los dos también');
select is((select count(*)::int from public.equipos where numero_serie = 'NUEVO-1'), 0, '9. y no se ha tocado nada');
select is(pg_temp.sustituye(11, (select v::bigint from r where n = 'rep1'), pg_temp.eq('FIC-89-1'), 'NUEVO-1', quote_literal('SE_QUEDA')), 'ok', '10. sustituir eligiendo «se queda»');
select is(pg_temp.enplan('9001-89-01', 'NUEVO-1') + pg_temp.enplan('9001-89-02', 'NUEVO-1'), 2, '11. el sustituto entra en TODOS los planes del retirado (dos)');
select is(pg_temp.enplan('9001-89-01', 'FIC-89-1') + pg_temp.enplan('9001-89-02', 'FIC-89-1'), 0, '12. y el retirado sale de ambos');
select is((select baja_en from public.plan_equipos where plan_id = '9001-89-02' and equipo_id = pg_temp.eq('FIC-89-1')), (now() at time zone 'Europe/Madrid')::date, '13. con la fecha del cambio');
select is((select alta_en from public.plan_equipos where plan_id = '9001-89-02' and equipo_id = pg_temp.eq('NUEVO-1') and baja_en is null), (now() at time zone 'Europe/Madrid')::date, '14. y el alta del sustituto, con la misma fecha');
select is((select en_alquiler from public.equipos where numero_serie = 'NUEVO-1'), false, '15. no queda marcado como préstamo');
select is((select e.datos ->> 'cobertura' from public.eventos e where e.clave_operacion = pg_temp.k(11) and e.tipo = 'trabajo_equipo_sustituir'), 'SE_QUEDA', '16. el evento registra la cobertura');
select is((select jsonb_array_length(e.datos -> 'planes_heredados') from public.eventos e where e.clave_operacion = pg_temp.k(11) and e.tipo = 'trabajo_equipo_sustituir'), 2, '17. y los planes heredados (se ve por qué está en planes en los que nadie lo dio de alta)');
select is(pg_temp.sustituye(11, (select v::bigint from r where n = 'rep1'), pg_temp.eq('FIC-89-1'), 'NUEVO-1', quote_literal('SE_QUEDA')), 'ok', '18. repetir la misma clave es idempotente');
select is(pg_temp.enplan('9001-89-01', 'NUEVO-1'), 1, '19. sin duplicar vínculos');

select is(pg_temp.sustituye(12, (select v::bigint from r where n = 'rep2'), pg_temp.eq('FIC-89-2'), 'PRESTADO-1', quote_literal('TEMPORAL')), 'ok', '20. sustituir eligiendo «temporal»');
select is(pg_temp.enplan('9001-89-01', 'PRESTADO-1'), 0, '21. el sustituto NO entra en el plan');
select is((select en_alquiler from public.equipos where numero_serie = 'PRESTADO-1'), true, '22. queda marcado como préstamo (en_alquiler)');
select is(pg_temp.enplan('9001-89-01', 'FIC-89-2'), 0, '23. y el retirado sale del plan igual');
select is((select e.datos ->> 'cobertura' from public.eventos e where e.clave_operacion = pg_temp.k(12)), 'TEMPORAL', '24. el evento dice «temporal»');
select is((select (e.datos ->> 'en_alquiler')::boolean from public.eventos e where e.clave_operacion = pg_temp.k(12)), true, '25. y que quedó en alquiler');

-- ===================== 3. Reparación SIN plan: el P1 de #510 =====================
insert into r values ('sp1', pg_temp.abre(20, 'REP', null, '90', array[pg_temp.eq('FIC-90-1')])::text),
                     ('sp2', pg_temp.abre(21, 'REP', null, '90', array[pg_temp.eq('FIC-90-2')])::text);
select is(pg_temp.sustituye(22, (select v::bigint from r where n = 'sp1'), pg_temp.eq('FIC-90-1'), 'NUEVO-90-1', quote_literal('SE_QUEDA')), 'ok', '26. sin plan, eligiendo «se queda»');
select is(pg_temp.enplan('9001-90-01', 'NUEVO-90-1'), 1, '27. el sustituto hereda el plan del retirado (antes: el centro perdía la cobertura sin enterarse)');
select is(pg_temp.enplan('9001-90-01', 'FIC-90-1'), 0, '28. y el retirado sale');
select is(pg_temp.sustituye(23, (select v::bigint from r where n = 'sp2'), pg_temp.eq('FIC-90-2'), 'PRESTADO-90-2', quote_literal('TEMPORAL')), 'ok', '29. sin plan, eligiendo «temporal»');
select is(pg_temp.enplan('9001-90-01', 'PRESTADO-90-2'), 0, '30. no hereda');

-- ===================== 4. Intercambiar =====================
insert into r values ('mto', pg_temp.abre(30, 'MTO', '9001-91-01', null, array[pg_temp.eq('FIC-91-1'), pg_temp.eq('FIC-91-2')])::text);
select is(pg_temp.intercambia(31, (select v::bigint from r where n = 'mto'), pg_temp.eq('FIC-91-1'), 'CAMBIO-1', 'null'),
  'error:Hay que decidir la cobertura del plan: SE_QUEDA (el equipo dejado hereda los vínculos de plan del retirado) o TEMPORAL (préstamo: no los hereda)', '31. intercambiar sin la decisión da error');
select is(pg_temp.intercambia(31, (select v::bigint from r where n = 'mto'), pg_temp.eq('FIC-91-1'), 'CAMBIO-1', quote_literal('SE_QUEDA')), 'ok', '32. intercambiar eligiendo «se queda»');
select is(pg_temp.enplan('9001-91-01', 'CAMBIO-1'), 1, '33. el equipo dejado queda en el plan');
select is(pg_temp.intercambia(32, (select v::bigint from r where n = 'mto'), pg_temp.eq('FIC-91-2'), 'CAMBIO-2', quote_literal('TEMPORAL')), 'ok', '34. intercambiar eligiendo «temporal»');
select is(pg_temp.enplan('9001-91-01', 'CAMBIO-2'), 0, '35. el temporal no entra en el plan');
select is((select en_alquiler from public.equipos where numero_serie = 'CAMBIO-2'), true, '36. y queda en alquiler');
select is((select e.datos ->> 'cobertura' from public.eventos e where e.clave_operacion = pg_temp.k(31) and e.tipo = 'trabajo_equipo_intercambiar'), 'SE_QUEDA', '37. el evento del intercambio registra la cobertura');

-- ===================== 5. La cola del móvil =====================
insert into r values ('cola', pg_temp.abre(40, 'REP', '9001-89-01', null, array[pg_temp.eq('FIC-89-3')])::text);
select is(pg_temp.intenta(format($$ select public.fn_movil_ejecutar(%L, 'trabajo_equipo_sustituir', %L::jsonb, %L, 'MOVIL') $$, pg_temp.k(41),
  json_build_object('trabajo_id', (select v::bigint from r where n = 'cola'), 'trabajo_equipo_id', (select id from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'cola') and equipo_id = pg_temp.eq('FIC-89-3')),
    'equipo_retirado_id', pg_temp.eq('FIC-89-3'), 'modelo', 'Generador ficticio', 'numero_serie', 'COLA-1')::text, pg_temp.of())),
  'error:Hay que decidir la cobertura del plan: SE_QUEDA (el equipo dejado hereda los vínculos de plan del retirado) o TEMPORAL (préstamo: no los hereda)', '38. una operación de la cola sin «cobertura» falla pidiendo la decisión');
select is(pg_temp.intenta(format($$ select public.fn_movil_ejecutar(%L, 'trabajo_equipo_sustituir', %L::jsonb, %L, 'MOVIL') $$, pg_temp.k(42),
  json_build_object('trabajo_id', (select v::bigint from r where n = 'cola'), 'trabajo_equipo_id', (select id from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'cola') and equipo_id = pg_temp.eq('FIC-89-3')),
    'equipo_retirado_id', pg_temp.eq('FIC-89-3'), 'modelo', 'Generador ficticio', 'numero_serie', 'COLA-1', 'cobertura', 'SE_QUEDA')::text, pg_temp.of())), 'ok', '39. con «cobertura» la cola lo aplica');
select is(pg_temp.enplan('9001-89-01', 'COLA-1'), 1, '40. y el equipo dejado queda en el plan');
insert into r values ('mto2', pg_temp.abre(50, 'MTO', '9001-92-01', null, array[pg_temp.eq('FIC-92-1')])::text);
select is(pg_temp.intenta(format($$ select public.fn_movil_ejecutar(%L, 'trabajo_equipo_intercambiar', %L::jsonb, %L, 'MOVIL') $$, pg_temp.k(51),
  json_build_object('trabajo_id', (select v::bigint from r where n = 'mto2'), 'trabajo_equipo_id', (select id from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'mto2') and equipo_id = pg_temp.eq('FIC-92-1')),
    'equipo_retirado_id', pg_temp.eq('FIC-92-1'), 'modelo', 'Generador ficticio', 'numero_serie', 'COLA-2', 'fecha', '2026-12-16', 'cobertura', 'SE_QUEDA')::text, pg_temp.of())), 'ok', '41. el intercambio por la cola lleva la cobertura');
select is(pg_temp.enplan('9001-92-01', 'COLA-2'), 1, '42. y el equipo dejado queda en el plan');

-- ===================== 4. Cola del móvil con operaciones antiguas (P1-3 del dictamen) =====================
-- Una operación guardada en un móvil ANTES de esta migración no lleva «cobertura». Condición de compatibilidad antes del despliegue: la app que envía «cobertura» tiene que estar
-- desplegada antes de aplicar la migración, y las colas de los móviles vaciadas; si aun así llega una antigua, el servidor la rechaza SIN dejar rastro (ni evento ni cambios) y la
-- clave queda libre: la operación se recupera con la MISMA clave y los mismos datos más la decisión de cobertura (la identidad es la clave), aplicándose una sola vez.
insert into public.plan_equipos (plan_id, equipo_id, alta_en) values ('9001-89-01', pg_temp.eq('FIC-89-4'), date '2026-11-01');
insert into r values ('vieja', pg_temp.abre(60, 'REP', '9001-89-01', null, array[pg_temp.eq('FIC-89-4')])::text) on conflict (n) do nothing;
create function pg_temp.args_vieja(cob text) returns jsonb language sql as $$
  select json_build_object('trabajo_id', (select v::bigint from r where n = 'vieja'),
    'trabajo_equipo_id', (select id from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'vieja') and equipo_id = pg_temp.eq('FIC-89-4') and not anulado),
    'equipo_retirado_id', pg_temp.eq('FIC-89-4'), 'modelo', 'Generador ficticio', 'numero_serie', 'VIEJA-1')::jsonb
    || case when cob is null then '{}'::jsonb else jsonb_build_object('cobertura', cob) end $$;
select is(pg_temp.intenta(format($$ select public.fn_movil_enviar(pg_temp.k(61), 'trabajo_equipo_sustituir', %L::jsonb, now(), pg_temp.of()) $$, pg_temp.args_vieja(null)::text)),
  'error:Hay que decidir la cobertura del plan: SE_QUEDA (el equipo dejado hereda los vínculos de plan del retirado) o TEMPORAL (préstamo: no los hereda)', '43. la operación antigua de la cola (sin cobertura) se rechaza pidiendo la decisión');
select is((select count(*)::int from public.eventos where clave_operacion = pg_temp.k(61)) + (select count(*)::int from public.equipos where numero_serie = 'VIEJA-1'), 0, '44. y no deja rastro: ni evento ni equipo; la clave sigue libre');
select is(pg_temp.intenta(format($$ select public.fn_movil_enviar(pg_temp.k(61), 'trabajo_equipo_sustituir', %L::jsonb, now(), pg_temp.of()) $$, pg_temp.args_vieja('SE_QUEDA')::text)), 'ok', '45. recuperada: la misma clave con los mismos datos más la cobertura se aplica');
select is((select count(*)::int from public.eventos where clave_operacion = pg_temp.k(61) and tipo = 'trabajo_equipo_sustituir'), 1, '46. con su identidad (la clave original): un solo evento');
select is((public.fn_movil_enviar(pg_temp.k(61), 'trabajo_equipo_sustituir', pg_temp.args_vieja('SE_QUEDA'), now(), pg_temp.of())) ->> 'estado', 'APLICADA', '47. reenviarla otra vez devuelve «aplicada» y no repite nada');
select is((select count(*)::int from public.equipos where numero_serie = 'VIEJA-1') || '/' || pg_temp.enplan('9001-89-01', 'VIEJA-1'), '1/1', '48. un solo equipo dejado, en el plan');
select is(pg_temp.intenta(format($$ select public.fn_movil_enviar(pg_temp.k(61), 'trabajo_equipo_sustituir', %L::jsonb, now(), pg_temp.of()) $$, pg_temp.args_vieja('TEMPORAL')::text)),
  'error:La clave ' || pg_temp.k(61) || ' ya se usó con otros datos', '49. con la misma clave no se puede cambiar la decisión después de aplicada');

-- ===================== 5. Un equipo que estuvo de préstamo y ahora se queda deja de ser préstamo (P1-1) =====================
insert into public.plan_equipos (plan_id, equipo_id, alta_en) select '9001-91-01', pg_temp.eq(x), date '2026-11-01' from unnest(array['FIC-91-3', 'FIC-91-4']) x;
insert into public.equipos (centro_id, modelo, numero_serie, en_alquiler) select c.id, 'Generador ficticio', 'PRESTAMO-ANTES', true from public.centros c where c.numero = '91';
insert into r values ('pa', pg_temp.abre(70, 'REP', '9001-91-01', null, array[pg_temp.eq('FIC-91-3')])::text);
select is(pg_temp.sustituye(71, (select v::bigint from r where n = 'pa'), pg_temp.eq('FIC-91-3'), 'PRESTAMO-ANTES', quote_literal('SE_QUEDA')), 'ok', '50. se deja un equipo que estaba marcado como préstamo y se elige «se queda»');
select is((select en_alquiler from public.equipos where numero_serie = 'PRESTAMO-ANTES'), false, '51. deja de ser préstamo (en_alquiler = false)');
insert into public.equipos (centro_id, modelo, numero_serie, en_alquiler) select c.id, 'Generador ficticio', 'PRESTAMO-SIGUE', true from public.centros c where c.numero = '91';
insert into r values ('ps', pg_temp.abre(72, 'REP', '9001-91-01', null, array[pg_temp.eq('FIC-91-4')])::text);
select is(pg_temp.sustituye(73, (select v::bigint from r where n = 'ps'), pg_temp.eq('FIC-91-4'), 'PRESTAMO-SIGUE', quote_literal('TEMPORAL')), 'ok', '52. y con «temporal» sigue siendo préstamo');
select is((select en_alquiler from public.equipos where numero_serie = 'PRESTAMO-SIGUE'), true, '53. marcado como préstamo');

-- ===================== 6. Fecha efectiva única (P1-2) =====================
-- El vínculo del retirado se dio de alta DESPUÉS de la fecha del cambio: entrada incoherente, se rechaza sin tocar nada (no se arregla por detrás).
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'Generador ficticio', 'FIC-92-FUT' from public.centros c where c.numero = '92';
insert into public.plan_equipos (plan_id, equipo_id, alta_en) values ('9001-92-01', pg_temp.eq('FIC-92-FUT'), current_date + 5);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion) select '9001-92-02', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros where numero = '92';
insert into public.plan_equipos (plan_id, equipo_id, alta_en) values ('9001-92-02', pg_temp.eq('FIC-92-FUT'), date '2026-11-01');
insert into r values ('fu', pg_temp.abre(80, 'REP', '9001-92-01', null, array[pg_temp.eq('FIC-92-FUT')])::text);
select ok(pg_temp.sustituye(81, (select v::bigint from r where n = 'fu'), pg_temp.eq('FIC-92-FUT'), 'DEJADO-FUT', quote_literal('SE_QUEDA')) like 'error:La fecha del cambio (%) es anterior al alta del equipo retirado en un plan (%): corrige la fecha', '54. si el alta del retirado es posterior a la fecha del cambio, se rechaza');
select is((select count(*)::int from public.equipos where numero_serie = 'DEJADO-FUT') + (select count(*)::int from public.plan_equipos where equipo_id = pg_temp.eq('FIC-92-FUT') and baja_en is not null), 0, '55. y no se toca nada: ni equipo dejado ni bajas');
select is((select count(*)::int from public.eventos where clave_operacion = pg_temp.k(81)), 0, '56. ni evento');

-- Con fecha coherente, la baja y el alta son la misma fecha en TODOS los planes (sustituir)
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'Generador ficticio', 'FIC-92-OK' from public.centros c where c.numero = '92';
insert into public.plan_equipos (plan_id, equipo_id, alta_en) values ('9001-92-01', pg_temp.eq('FIC-92-OK'), date '2026-11-01'), ('9001-92-02', pg_temp.eq('FIC-92-OK'), date '2026-11-15');
insert into r values ('ok2', pg_temp.abre(82, 'REP', '9001-92-01', null, array[pg_temp.eq('FIC-92-OK')])::text);
select is(pg_temp.sustituye(83, (select v::bigint from r where n = 'ok2'), pg_temp.eq('FIC-92-OK'), 'DEJADO-OK', quote_literal('SE_QUEDA')), 'ok', '57. con fecha coherente se sustituye');
select is((select count(distinct baja_en)::int from public.plan_equipos where equipo_id = pg_temp.eq('FIC-92-OK')) || '/' || (select count(distinct alta_en)::int from public.plan_equipos where equipo_id = pg_temp.eq('DEJADO-OK') and baja_en is null), '1/1', '58. una sola fecha de baja y una sola de alta');
select is((select baja_en from public.plan_equipos where equipo_id = pg_temp.eq('FIC-92-OK') and plan_id = '9001-92-02'), (select alta_en from public.plan_equipos where equipo_id = pg_temp.eq('DEJADO-OK') and plan_id = '9001-92-02'), '59. y es la misma: el retirado sale el día en que entra el sustituto');
select is((select (e.datos ->> 'fecha_efectiva')::date from public.eventos e where e.clave_operacion = pg_temp.k(83)), (select baja_en from public.plan_equipos where equipo_id = pg_temp.eq('FIC-92-OK') and plan_id = '9001-92-02'), '60. y queda en el evento');

-- ===================== 7. Lo mismo en el intercambio =====================
insert into public.centros (cliente_id, numero, nombre) select id, '93', 'Centro ficticio 93' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion) select p, c.id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros c, unnest(array['9001-93-01', '9001-93-02']) p where c.numero = '93';
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'Generador ficticio', 'FIC-93-' || n from public.centros c, generate_series(1, 2) n where c.numero = '93';
insert into public.plan_equipos (plan_id, equipo_id, alta_en) select p, pg_temp.eq('FIC-93-1'), d from (values ('9001-93-01', date '2026-12-20'), ('9001-93-02', date '2026-11-01')) v(p, d);
insert into public.plan_equipos (plan_id, equipo_id, alta_en) values ('9001-93-01', pg_temp.eq('FIC-93-2'), date '2026-11-01');
insert into public.equipos (centro_id, modelo, numero_serie, en_alquiler) select c.id, 'Generador ficticio', 'PRESTAMO-ANTES-93', true from public.centros c where c.numero = '93';
insert into r values ('in93', pg_temp.abre(90, 'MTO', '9001-93-01', null, array[pg_temp.eq('FIC-93-1')])::text);
select ok(pg_temp.intercambia(91, (select v::bigint from r where n = 'in93'), pg_temp.eq('FIC-93-1'), 'PRESTAMO-ANTES-93', quote_literal('SE_QUEDA')) like 'error:La fecha del cambio (%) es anterior al alta del equipo retirado en un plan (%): corrige la fecha', '61. intercambio con el alta del retirado posterior a la fecha: se rechaza');
select is((select en_alquiler from public.equipos where numero_serie = 'PRESTAMO-ANTES-93'), true, '62. y no se toca nada (sigue siendo préstamo)');
update public.plan_equipos set alta_en = date '2026-11-01' where equipo_id = pg_temp.eq('FIC-93-1');
select is(pg_temp.intercambia(92, (select v::bigint from r where n = 'in93'), pg_temp.eq('FIC-93-1'), 'PRESTAMO-ANTES-93', quote_literal('SE_QUEDA')), 'ok', '63. corregida la fecha, el intercambio se hace');
select is((select en_alquiler from public.equipos where numero_serie = 'PRESTAMO-ANTES-93'), false, '64. el equipo que estaba de préstamo y se queda deja de serlo');
select is((select baja_en from public.plan_equipos where equipo_id = pg_temp.eq('FIC-93-1') and plan_id = '9001-93-02'), (select alta_en from public.plan_equipos where equipo_id = pg_temp.eq('PRESTAMO-ANTES-93') and plan_id = '9001-93-02'), '65. baja y alta, la misma fecha');

select * from finish();
rollback;
