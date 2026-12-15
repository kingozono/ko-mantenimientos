-- #SEG · seguimiento de #432 (parte sin decisión): fn_trabajo_recoger y fn_recogida_seleccion_valida toman el actor de la base
-- (sesión, o el técnico original al aplicar un conflicto), no de p_autor del cliente. El actor decide qué identificaciones son
-- «propias» al elegir qué filas se recogen. 072 ya comprueba el sellado del autor; esta prueba cubre la lógica de selección.
-- Cada trabajo: una fila de 3 unidades sin equipo, de la que el técnico B ya ha identificado 1 (la fila queda en 2 y la
-- identificación lleva origen_fila = la fila y actualizado_por = B). Todos ven la fila de 3.
-- Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000075a0'), ('00000000-0000-0000-0000-0000000075a2'),
  ('00000000-0000-0000-0000-0000000075a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000075a0', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000075a2', 'Técnico A', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000075a3', 'Técnico B', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '75', 'Centro ficticio 75' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-75-0' || n, c.id, 12, 'CANTIDAD', 3 from public.centros c, generate_series(1, 6) n where c.numero = '75';

create temp table j (n text primary key, trabajo bigint, fila bigint, ident bigint);
grant select on j to authenticated;
-- Monta un trabajo (sin técnico asignado: lo pueden operar los dos técnicos) con la identificación de B.
create function pg_temp.montar(k text, plan text, ident_por uuid) returns void language plpgsql as $$
declare v_t bigint; v_f bigint; v_e bigint; v_i bigint;
begin
  v_t := public.fn_trabajo_abrir(('00000000-0000-0000-0000-0000000075' || k)::uuid, plan, 'MANTENIMIENTO', 'CANTIDAD', 3, null, '{}');
  select id into v_f from public.trabajo_equipos where trabajo_id = v_t and equipo_id is null;
  insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-75-' || plan from public.centros where numero = '75'
    returning id into v_e;
  update public.trabajo_equipos set cantidad = 2 where id = v_f;
  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por, origen_fila)
    values (v_t, v_e, 1, ident_por, v_f) returning id into v_i;
  insert into j values (k, v_t, v_f, v_i);
end $$;
select pg_temp.montar('c1', '9001-75-01', '00000000-0000-0000-0000-0000000075a3');   -- suplantación
select pg_temp.montar('c2', '9001-75-02', '00000000-0000-0000-0000-0000000075a3');   -- B con p_autor = B
select pg_temp.montar('c3', '9001-75-03', '00000000-0000-0000-0000-0000000075a3');   -- B sin p_autor
select pg_temp.montar('c4', '9001-75-04', '00000000-0000-0000-0000-0000000075a3');   -- validación directa
select pg_temp.montar('c5', '9001-75-05', '00000000-0000-0000-0000-0000000075a3');   -- como al aplicar un conflicto

create temp table r (n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.como(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create function pg_temp.sin_sesion() returns void language sql as $$ select set_config('request.jwt.claims', '', true) $$;
-- La selección que vio el técnico: la fila de 3 unidades (antes de que B identificara una).
create function pg_temp.vio(k text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('fila', fila, 'cantidad', 3)) from j where n = k $$;
-- Recoge y devuelve 'ok:<filas>' o 'error:<mensaje>' sin romper la transacción.
create function pg_temp.recoger(k text, clave text, autor uuid) returns text language plpgsql as $$
declare v integer;
begin
  v := public.fn_trabajo_recoger(('00000000-0000-0000-0000-0000000075' || clave)::uuid, (select trabajo from j where n = k), current_date,
         autor, 'MOVIL', pg_temp.vio(k));
  return 'ok:' || v;
exception when others then
  return 'error:' || sqlerrm;
end $$;
grant execute on function pg_temp.vio(text), pg_temp.recoger(text, text, uuid) to authenticated;

-- ===== 1. El técnico A recoge desde su sesión pero pasa como autor a B =====
select pg_temp.como('00000000-0000-0000-0000-0000000075a2'); set local role authenticated;
insert into r values ('suplanta', pg_temp.recoger('c1', 'd1', '00000000-0000-0000-0000-0000000075a3')); reset role;
select is((select v from r where n = 'suplanta'), 'ok:1',
  '1. A con p_autor = B: solo se recoge la fila de A; la identificación de B no cuenta como suya');
select is((select situacion from public.trabajo_equipos where id = (select ident from j where n = 'c1')), 'EN_CLIENTE',
  '2. la identificación de B sigue en el cliente');
select is((select (datos ->> 'omitidas')::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000075d1'), 1,
  '3. el evento anota 1 unidad omitida');

-- ===== 2. B recoge desde su sesión: su identificación sí es suya =====
select pg_temp.como('00000000-0000-0000-0000-0000000075a3'); set local role authenticated;
insert into r values ('b_con_autor', pg_temp.recoger('c2', 'd2', '00000000-0000-0000-0000-0000000075a3')); reset role;
select is((select v from r where n = 'b_con_autor'), 'ok:2', '4. B con p_autor = B: se recogen la fila y su identificación');
select is((select situacion from public.trabajo_equipos where id = (select ident from j where n = 'c2')), 'RECOGIDO',
  '5. la identificación de B queda recogida');

-- ===== 3. B sin p_autor: manda la sesión =====
select pg_temp.como('00000000-0000-0000-0000-0000000075a3'); set local role authenticated;
insert into r values ('b_sin_autor', pg_temp.recoger('c3', 'd3', null)); reset role;
select is((select v from r where n = 'b_sin_autor'), 'ok:2', '6. B sin p_autor: manda la sesión y se recoge también su identificación');

-- ===== 4. fn_recogida_seleccion_valida (solo la ejecuta el propietario): mismo actor que fn_trabajo_recoger =====
select pg_temp.sin_sesion();
select is(public.fn_recogida_seleccion_valida((select trabajo from j where n = 'c4'), pg_temp.vio('c4'), '00000000-0000-0000-0000-0000000075a3'),
  true, '7. sin sesión, p_autor = B: la identificación de B es suya y la selección es válida');
select pg_temp.como('00000000-0000-0000-0000-0000000075a2');
select is(public.fn_recogida_seleccion_valida((select trabajo from j where n = 'c4'), pg_temp.vio('c4'), '00000000-0000-0000-0000-0000000075a3'),
  false, '8. con la sesión de A y p_autor = B: manda A, la identificación de B no es suya y la selección no vale');
select pg_temp.como('00000000-0000-0000-0000-0000000075a0');
select set_config('komto.autor_aplicado', '00000000-0000-0000-0000-0000000075a3', true);
select is(public.fn_recogida_seleccion_valida((select trabajo from j where n = 'c4'), pg_temp.vio('c4'), '00000000-0000-0000-0000-0000000075a3'),
  true, '9. sesión de administración aplicando un conflicto de B (komto.autor_aplicado): el actor es B y la selección vale');
select set_config('komto.autor_aplicado', '', true);
select is(public.fn_recogida_seleccion_valida((select trabajo from j where n = 'c4'), pg_temp.vio('c4'), '00000000-0000-0000-0000-0000000075a3'),
  false, '10. la misma sesión de administración sin komto.autor_aplicado: el actor es administración, no B');

-- ===== 5. Como lo hace fn_conflicto_resolver: sesión de administración + autor aplicado = el técnico original =====
select pg_temp.como('00000000-0000-0000-0000-0000000075a0');
select set_config('komto.autor_aplicado', '00000000-0000-0000-0000-0000000075a3', true);
insert into r values ('aplica_conflicto', pg_temp.recoger('c5', 'd5', '00000000-0000-0000-0000-0000000075a3'));
select set_config('komto.autor_aplicado', '', true);
select is((select v from r where n = 'aplica_conflicto'), 'ok:2',
  '11. aplicar un conflicto con sesión de administración recoge la fila y la identificación del técnico original');

-- ===== 6. Sin sesión y sin perfil, y permisos =====
select pg_temp.sin_sesion();
select is(pg_temp.recoger('c1', 'd9', '00000000-0000-0000-0000-0000000075ff'), 'error:Usuario sin perfil activo',
  '12. sin sesión, un p_autor sin perfil activo se rechaza');
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_recoger(uuid,bigint,date,uuid,text,jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.fn_trabajo_recoger(uuid,bigint,date,uuid,text,jsonb)', 'execute'),
  '13. fn_trabajo_recoger: authenticated sí, anon no (sin cambios)');
select ok(not has_function_privilege('authenticated', 'public.fn_recogida_seleccion_valida(bigint,jsonb,uuid)', 'execute')
          and not has_function_privilege('anon', 'public.fn_recogida_seleccion_valida(bigint,jsonb,uuid)', 'execute')
          and (select bool_and(prosecdef and 'search_path=""' = any(proconfig)) from pg_proc
                where proname in ('fn_trabajo_recoger', 'fn_recogida_seleccion_valida') and pronamespace = 'public'::regnamespace),
  '14. fn_recogida_seleccion_valida sigue sin ejecución externa y las dos siguen SECURITY DEFINER con search_path vacío');

select * from finish();
rollback;
