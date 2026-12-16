-- BD-17 · Instalar y desinstalar POR CANTIDAD, sin equipos identificados (16/12/2026). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000086a1'), ('00000000-0000-0000-0000-0000000086a2');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000086a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000086a2', 'Técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('86'), ('87')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion)
select '9001-86-01', id, 12, 'CANTIDAD', 4, 'ACTIVO' from public.centros where numero = '86';
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'Generador ficticio', 'FIC-' || c.numero || '-' || n from public.centros c, generate_series(1, 2) n;

create temp table r (n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000086' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.abre(k int, tipo text, centro text, plan text default null, equipos bigint[] default '{}')
returns bigint language sql as $$
  select public.fn_trabajo_abrir(pg_temp.k(k), plan, tipo, 'SIN_CANTIDAD', null, null, equipos, '00000000-0000-0000-0000-0000000086a1', 'OFICINA',
         (select id from public.centros where numero = centro), null) $$;
-- Termina por cantidad (o con lo que se pase en extra).
create function pg_temp.termina(k int, trabajo bigint, extra text, autor text default '00000000-0000-0000-0000-0000000086a1') returns text language sql as $$
  select pg_temp.intenta(format('select public.fn_trabajo_terminar(%L, %s, p_autor => %L, %s)', pg_temp.k(k), trabajo, autor, extra)) $$;

-- ===================== 1. Esquema y firma =====================
select has_column('public', 'trabajo_terminados', 'cantidad_sin_identificar', '1. trabajo_terminados.cantidad_sin_identificar');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_terminar(uuid,bigint,text,text,boolean,date,date,text,bigint[],uuid,text,jsonb,integer)', 'execute'), '2. anon no ejecuta fn_trabajo_terminar');
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_terminar(uuid,bigint,text,text,boolean,date,date,text,bigint[],uuid,text,jsonb,integer)', 'execute'), '3. authenticated sí');
select is((select count(*)::int from pg_proc where proname = 'fn_trabajo_terminar'), 1, '4. una sola fn_trabajo_terminar (la de 12 argumentos ya no existe: sin sobrecarga ambigua)');
select throws_ok($$insert into public.trabajo_terminados (trabajo_id, cantidad_sin_identificar) values (1, 0)$$, '23514', null, '5. cantidad_sin_identificar > 0 (a nivel de tabla)');

-- ===================== 2. Desinstalar por cantidad =====================
-- Plan sin equipos registrados (el caso real: falta registrar casi todo el parque).
insert into r values ('des', pg_temp.abre(10, 'DES', null, '9001-86-01')::text);
select is(pg_temp.termina(11, (select v::bigint from r where n = 'des'), $$p_fecha => date '2026-12-16'$$), 'error:Faltan los equipos retirados', '6. sin lista ni cantidad se sigue exigiendo (mensaje de siempre)');
select is(pg_temp.termina(11, (select v::bigint from r where n = 'des'), $$p_fecha => date '2026-12-16', p_cantidad => 0$$), 'error:La cantidad tiene que ser mayor que cero', '7. cantidad 0 no vale');
select is(pg_temp.termina(11, (select v::bigint from r where n = 'des'), $$p_fecha => date '2026-12-16', p_cantidad => -2$$), 'error:La cantidad tiene que ser mayor que cero', '8. cantidad negativa no vale');
select is(pg_temp.termina(11, (select v::bigint from r where n = 'des'), $$p_nota => 'Retirados', p_cantidad => 3$$), 'error:Falta la fecha de la desinstalación', '9. la fecha sigue siendo obligatoria');
select is(pg_temp.termina(12, (select v::bigint from r where n = 'des'), $$p_nota => 'Retirados', p_fecha => date '2026-12-16', p_cantidad => 3$$), 'ok', '10. DES por cantidad se termina sin lista de equipos');
select is((select estado from public.trabajos where id = (select v::bigint from r where n = 'des')), 'CERRADO', '11. y el trabajo queda cerrado');
select is((select cantidad_sin_identificar from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'des')), 3, '12. la cantidad retirada queda registrada en el cierre');
select is((select equipos from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'des')), '{}'::bigint[], '13. sin equipos identificados en el cierre');
select is((select (e.datos ->> 'cantidad')::int from public.eventos e where e.clave_operacion = pg_temp.k(12) and e.tipo = 'trabajo_terminar'), 3, '14. y en el evento');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'des')), 0, '15. no se inventa ninguna fila en trabajo_equipos (decisión de BD-17)');
select is((select count(*)::int from public.equipos where activo and centro_id = (select id from public.centros where numero = '86')), 2, '16. los equipos del centro no se tocan');
select is(pg_temp.termina(12, (select v::bigint from r where n = 'des'), $$p_nota => 'Retirados', p_fecha => date '2026-12-16', p_cantidad => 3$$), 'ok', '17. un reintento con la misma clave es idempotente');

-- ===================== 3. Con equipos identificados se siguen exigiendo =====================
insert into r values ('des_id', pg_temp.abre(20, 'DES', '87', null, array[(select id from public.equipos where numero_serie = 'FIC-87-1')])::text);
select is(pg_temp.termina(21, (select v::bigint from r where n = 'des_id'), $$p_nota => 'Retirados', p_fecha => date '2026-12-16', p_cantidad => 1$$),
  'error:El trabajo tiene equipos identificados: hay que indicarlos al terminar, no solo la cantidad', '18. con un equipo identificado en el trabajo, la cantidad sola no vale');
select is((select estado from public.trabajos where id = (select v::bigint from r where n = 'des_id')), 'ABIERTO', '19. y el trabajo sigue abierto');
select is(pg_temp.termina(22, (select v::bigint from r where n = 'des_id'), $$p_nota => 'Retirados', p_fecha => date '2026-12-16', p_equipos => array[(select id from public.equipos where numero_serie = 'FIC-87-1')]$$), 'ok', '20. indicando el equipo identificado, se termina como siempre');
select is((select cantidad_sin_identificar from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'des_id')), null, '21. y no lleva cantidad sin identificar');
select is((select activo from public.equipos where numero_serie = 'FIC-87-1'), false, '22. el equipo identificado se da de baja (sin cambios)');

-- ===================== 4. Lista y cantidad a la vez; cantidad en otros tipos =====================
insert into r values ('des_mix', pg_temp.abre(30, 'DES', '86')::text), ('inc', pg_temp.abre(31, 'INC', '86')::text), ('ins', pg_temp.abre(32, 'INS', '86')::text);
select is(pg_temp.termina(33, (select v::bigint from r where n = 'des_mix'), $$p_nota => 'x', p_fecha => date '2026-12-16', p_cantidad => 2, p_equipos => array[(select id from public.equipos where numero_serie = 'FIC-86-1')]$$),
  'error:O se indican los equipos o se indica la cantidad, no las dos cosas', '23. lista y cantidad a la vez: error');
select is(pg_temp.termina(34, (select v::bigint from r where n = 'inc'), $$p_nota => 'x', p_resuelto => 'RESUELTO', p_cantidad => 2$$), 'error:La cantidad solo se indica al instalar o desinstalar', '24. una incidencia no lleva cantidad');

-- ===================== 5. Instalar por cantidad =====================
select is(pg_temp.termina(35, (select v::bigint from r where n = 'ins'), $$p_fecha => date '2026-12-16'$$), 'error:Faltan los equipos instalados', '25. INS sin lista ni cantidad: se sigue exigiendo');
select is(pg_temp.termina(36, (select v::bigint from r where n = 'ins'), $$p_nota => 'Instalados', p_fecha => date '2026-12-16', p_cantidad => 2$$), 'ok', '26. INS por cantidad se termina sin identificar');
select is((select cantidad_sin_identificar from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'ins')), 2, '27. la cantidad instalada queda registrada');
select is((select count(*)::int from public.equipos where centro_id = (select id from public.centros where numero = '86')), 2, '28. y no se inventan equipos');
select is((select count(*)::int from public.plan_equipos where plan_id = '9001-86-01'), 0, '29. ni vínculos de plan');

-- ===================== 6. Permisos y cola del móvil =====================
insert into r values ('des_tec', pg_temp.abre(40, 'DES', '86')::text);
select is(pg_temp.termina(41, (select v::bigint from r where n = 'des_tec'), $$p_nota => 'x', p_fecha => date '2026-12-16', p_cantidad => 4$$, '00000000-0000-0000-0000-0000000086a2'), 'ok', '30. el técnico también termina por cantidad');
select is((select cantidad_sin_identificar from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'des_tec')), 4, '31. con su cantidad');
insert into r values ('des_cola', pg_temp.abre(50, 'DES', '86')::text);
select is(pg_temp.intenta(format($$ select public.fn_movil_ejecutar(%L, 'trabajo_terminar', %L::jsonb, '00000000-0000-0000-0000-0000000086a2', 'MOVIL') $$, pg_temp.k(51),
  json_build_object('trabajo_id', (select v::bigint from r where n = 'des_cola'), 'nota', 'x', 'fecha', '2026-12-16', 'cantidad', 5)::text)), 'ok', '32. la cola del móvil acepta la cantidad');
select is((select cantidad_sin_identificar from public.trabajo_terminados where trabajo_id = (select v::bigint from r where n = 'des_cola')), 5, '33. y la guarda');
select * from finish();
rollback;
