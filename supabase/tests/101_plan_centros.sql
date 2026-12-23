-- Plan multicentro · fase 1 (propuesta del 22/12/2026): centros adicionales cubiertos por un plan. Tabla, coherencia
-- (mismo cliente, distinto del principal), vista, permisos por rol, idempotencia, quitar con motivo y bloqueo por
-- equipos vigentes. Solo datos ficticios: cliente 9001 con «estaciones» ficticias. Para el cruce entre clientes hace falta
-- un segundo cliente y solo se admite el código 9001: dentro de esta transacción (que acaba en ROLLBACK) se quita la
-- unicidad del código y se crea otro cliente ficticio también con 9001.
-- Cerrojo por clave antes del reintento (44-47, P1 del dictamen sobre 458a858; la concurrencia real con dos sesiones, en
-- scripts/ensayo_concurrencia.py, E10-E13; la vuelta con un alta en curso, E14).
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000101a1'), ('00000000-0000-0000-0000-0000000101a2'),
  ('00000000-0000-0000-0000-0000000101a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000101a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000101a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000101a3', 'Técnico ficticio', 'tecnico', true);
alter table public.clientes drop constraint clientes_codigo_erp_key;
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio'), ('9001', 'Otro cliente ficticio (cruce)');
-- Estaciones ficticias 60 (principal) a 64 del cliente ficticio; la 64, de baja. Centro 60 del otro cliente ficticio (cruce).
insert into public.centros (cliente_id, numero, nombre)
  select id, n::text, 'Estación ficticia ' || n from public.clientes, generate_series(60, 64) n where nombre = 'Cliente ficticio';
update public.centros set activo = false where numero = '64';
insert into public.centros (cliente_id, numero, nombre) select id, '60', 'Centro ajeno ficticio' from public.clientes where nombre = 'Otro cliente ficticio (cruce)';
create function pg_temp.c(n text, ajeno boolean default false) returns bigint language sql security definer as
  $$ select t.id from public.centros t join public.clientes c on c.id = t.cliente_id
      where t.numero = n and c.nombre = case when ajeno then 'Otro cliente ficticio (cruce)' else 'Cliente ficticio' end $$;
insert into public.planes (id, centro_id, periodicidad_meses) values ('9001-60-01', pg_temp.c('60'), 12);
insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.c('62'), 'Modelo ficticio 101', 'MC-101-62');

create temp table k (n text, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.vigentes(p text) returns int language sql security definer as
  $$ select count(*)::int from public.plan_centros where plan_id = p and baja_en is null $$;
create function pg_temp.anadir(p_clave text, p_centro bigint, p_nota text default null) returns text language sql as
  $$ select pg_temp.intentar(format('insert into k values (%L, public.fn_plan_centro_anadir(%L, %L, %s, %L)::text)',
       p_clave, p_clave, '9001-60-01', p_centro, p_nota)) $$;

-- Esquema -----------------------------------------------------------------------------------------------------------------
select has_table('public', 'plan_centros', '1. existe plan_centros');
select ok((select relrowsecurity from pg_class where oid = 'public.plan_centros'::regclass), '2. plan_centros con RLS');
select has_view('public', 'v_plan_centros', '3. existe la vista v_plan_centros');
select ok((select coalesce('security_invoker=true' = any(reloptions), false) from pg_class where oid = 'public.v_plan_centros'::regclass),
  '4. la vista respeta los permisos de quien la lee (security_invoker)');
select col_not_null('public', 'planes', 'centro_id', '5. planes.centro_id sigue siendo obligatorio (centro principal)');
select ok(not has_table_privilege('anon', 'public.plan_centros', 'select'), '6. sin sesión no se lee plan_centros');
select ok(not has_table_privilege('anon', 'public.v_plan_centros', 'select'), '7. sin sesión no se lee la vista');
select ok(not has_table_privilege('authenticated', 'public.plan_centros', 'insert')
          and not has_table_privilege('authenticated', 'public.plan_centros', 'update')
          and not has_table_privilege('authenticated', 'public.plan_centros', 'delete'),
  '8. con sesión nadie escribe directamente en plan_centros');
select ok(not has_function_privilege('anon', 'public.fn_plan_centro_anadir(uuid, text, bigint, text, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_plan_centro_quitar(uuid, text, bigint, text, uuid, text)', 'execute'),
  '9. sin sesión no se ejecutan las funciones');

-- Permisos por rol -----------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000101a3');
set local role authenticated;
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b01', pg_temp.c('61')),
  'Solo oficina y administración cambian los centros de un plan', '10. el técnico no añade centros');
select is(pg_temp.intentar(format('insert into public.plan_centros (plan_id, centro_id) values (%L, %s)', '9001-60-01', pg_temp.c('61'))),
  'permission denied for table plan_centros', '11. el técnico no escribe directamente');
reset role;

-- Añadir ----------------------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000101a1');
set local role authenticated;
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b02', pg_temp.c('61'), '  Acceso por la entrada norte  '), 'ok',
  '12. oficina añade la estación 61');
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b02', pg_temp.c('61'), '  Acceso por la entrada norte  '), 'ok',
  '13. el reintento con la misma clave y los mismos datos no falla…');
select is((select count(distinct v)::int from k where n = '00000000-0000-0000-0000-000000101b02'), 1, '14. …y devuelve la misma fila');
select is(pg_temp.vigentes('9001-60-01'), 1, '15. …sin duplicar la cobertura');
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b02', pg_temp.c('62')),
  'La clave 00000000-0000-0000-0000-000000101b02 ya se usó con otros datos', '16. la misma clave con otro centro se rechaza');
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b03', pg_temp.c('61')), 'El plan 9001-60-01 ya cubre ese centro',
  '17. el mismo centro dos veces, no');
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b04', pg_temp.c('60')), 'Ese centro ya es el principal del plan 9001-60-01',
  '18. el centro principal no se añade como adicional');
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b05', pg_temp.c('60', true)),
  'El centro no es del mismo cliente que el plan 9001-60-01', '19. un centro de otro cliente, no');
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b06', pg_temp.c('64')), 'El centro está de baja', '20. un centro de baja, no');
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b07', -1), 'El centro no existe', '21. un centro que no existe, no');
select is(pg_temp.intentar($$ select public.fn_plan_centro_anadir('00000000-0000-0000-0000-000000101b08', '9001-99-99', 1) $$),
  'El plan 9001-99-99 no existe', '22. un plan que no existe, no');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000101a2');
set local role authenticated;
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b09', pg_temp.c('62')), 'ok', '23. administración añade la estación 62');
select is((select array_agg(centro_id::text || ':' || es_principal order by centro_id) from public.v_plan_centros where plan_id = '9001-60-01'),
  array[pg_temp.c('60') || ':true', pg_temp.c('61') || ':false', pg_temp.c('62') || ':false'],
  '24. la vista da el principal y los dos adicionales');
reset role;
select is((select nota from public.plan_centros where centro_id = pg_temp.c('61')), 'Acceso por la entrada norte', '25. la nota se guarda recortada');
select is((select creado_por::text from public.plan_centros where centro_id = pg_temp.c('62')), '00000000-0000-0000-0000-0000000101a2',
  '26. queda quién la añadió');
select is((select datos ->> 'centro_id' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000101b02'),
  pg_temp.c('61')::text, '27. el alta queda en eventos');

-- El técnico lee ----------------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000101a3');
set local role authenticated;
select is((select count(*)::int from public.v_plan_centros where plan_id = '9001-60-01'), 3, '28. el técnico lee los centros del plan');
reset role;

-- Coherencia directa (como lo haría una carga) ---------------------------------------------------------------------------------
select throws_ok(format('update public.plan_centros set centro_id = %s where centro_id = %s', pg_temp.c('63'), pg_temp.c('61')),
  '23514', 'Una cobertura de centro no cambia de plan, de centro ni de alta: se da de baja y se crea otra',
  '29. una cobertura no cambia de centro');
select throws_ok(format('update public.plan_centros set baja_en = current_date where centro_id = %s', pg_temp.c('61')),
  '23514', null, '30. una baja sin motivo no vale');

-- Quitar ---------------------------------------------------------------------------------------------------------------------------
insert into public.plan_equipos (plan_id, equipo_id, alta_en)
  select '9001-60-01', id, date '2026-01-01' from public.equipos where numero_serie = 'MC-101-62';
select pg_temp.como('00000000-0000-0000-0000-0000000101a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_plan_centro_quitar(%L, %L, %s, %L)', '00000000-0000-0000-0000-000000101b10',
  '9001-60-01', pg_temp.c('62'), '  ')), 'Explica por qué el plan deja de cubrir este centro', '31. quitar exige motivo');
select is(pg_temp.intentar(format('select public.fn_plan_centro_quitar(%L, %L, %s, %L)', '00000000-0000-0000-0000-000000101b11',
  '9001-60-01', pg_temp.c('62'), 'Cierre ficticio')),
  'El plan 9001-60-01 aún tiene 1 equipo(s) de ese centro: sácalos del plan antes de quitar el centro', '32. con equipos vigentes de ese centro, no');
select is(pg_temp.intentar(format('select public.fn_plan_centro_quitar(%L, %L, %s, %L)', '00000000-0000-0000-0000-000000101b12',
  '9001-60-01', pg_temp.c('60'), 'Error')), 'El centro principal no se quita: es el del plan 9001-60-01', '33. el principal no se quita');
select is(pg_temp.intentar(format('select public.fn_plan_centro_quitar(%L, %L, %s, %L)', '00000000-0000-0000-0000-000000101b13',
  '9001-60-01', pg_temp.c('63'), 'Error')), 'El plan 9001-60-01 no cubre ese centro', '34. un centro no cubierto, no');
select is(pg_temp.intentar(format('select public.fn_plan_centro_quitar(%L, %L, %s, %L)', '00000000-0000-0000-0000-000000101b14',
  '9001-60-01', pg_temp.c('61'), 'Estación cerrada (ficticio)')), 'ok', '35. oficina quita la estación 61 con motivo');
reset role;
select is((select baja_motivo || ':' || (baja_por = '00000000-0000-0000-0000-0000000101a1') from public.plan_centros where centro_id = pg_temp.c('61')),
  'Estación cerrada (ficticio):true', '36. queda la baja con motivo y quién; la fila no se borra');
select pg_temp.como('00000000-0000-0000-0000-0000000101a1');
set local role authenticated;
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b15', pg_temp.c('61')), 'ok', '37. se puede volver a cubrir (fila nueva)');
reset role;
select is((select count(*)::int from public.plan_centros where centro_id = pg_temp.c('61')), 2, '38. historial: una baja y una vigente');

-- Solo planes ACTIVOS (decisión de administración del 22/12/2026; regresión del P1-1 del dictamen sobre 82e8ffb) ----------------
insert into public.planes (id, centro_id, periodicidad_meses, situacion) values ('9001-63-01', pg_temp.c('63'), 12, 'A RECUPERAR');
select pg_temp.como('00000000-0000-0000-0000-0000000101a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_plan_centro_anadir(%L, %L, %s)', '00000000-0000-0000-0000-000000101b16',
  '9001-63-01', pg_temp.c('61'))),
  'Solo se añaden centros a planes en situación ACTIVO: el plan 9001-63-01 está en «A RECUPERAR»',
  '39. a un plan A RECUPERAR (de alta) no se le añaden centros');
reset role;
select is((select count(*)::int from public.plan_centros where plan_id = '9001-63-01'), 0, '40. …y no queda ninguna fila');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000101b16'), 0, '41. …ni evento');
-- Quitar SÍ se permite en un plan que ya no está ACTIVO (para poder limpiar).
update public.planes set situacion = 'A RECUPERAR' where id = '9001-60-01';
select pg_temp.como('00000000-0000-0000-0000-0000000101a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_plan_centro_quitar(%L, %L, %s, %L)', '00000000-0000-0000-0000-000000101b17',
  '9001-60-01', pg_temp.c('61'), 'Limpieza ficticia')), 'ok', '42. de un plan A RECUPERAR sí se quita un centro');
select is(pg_temp.anadir('00000000-0000-0000-0000-000000101b18', pg_temp.c('63')),
  'Solo se añaden centros a planes en situación ACTIVO: el plan 9001-60-01 está en «A RECUPERAR»',
  '43. …pero ya no se le añaden');
reset role;

-- Cerrojo por clave (P1 del dictamen sobre 458a858). pgTAP no abre dos sesiones: aquí se comprueba que las dos funciones
-- toman el cerrojo de 20261215130000 ANTES de leer el reintento y que lo toman de verdad. La concurrencia real: E10-E13.
select is((select (count(*) filter (where strpos(p.prosrc, 'perform pg_advisory_xact_lock(hashtextextended(''sat-ko:'' || p_clave::text, 0));') between 1
                                         and strpos(p.prosrc, 'public.fn_dato_reintento(p_clave') - 1))::int || '/' || count(*)
             from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('fn_plan_centro_anadir', 'fn_plan_centro_quitar')),
  '2/2', '44. añadir y quitar toman el cerrojo por clave ANTES de leer el reintento');
create function pg_temp.cerrojo(p_clave text) returns boolean language sql as
  $$ select exists (select 1 from pg_locks l
                     where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.granted and l.objsubid = 1
                       and ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended('sat-ko:' || p_clave, 0)) $$;
select ok(pg_temp.cerrojo('00000000-0000-0000-0000-000000101b02'),
  '45. añadir la estación 61 tomó de verdad el cerrojo de su clave (sigue tomado hasta el final de la transacción)');
select ok(pg_temp.cerrojo('00000000-0000-0000-0000-000000101b14'), '46. quitarla también tomó el cerrojo de su clave');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000101b02'), 1,
  '47. con el cerrojo, el reintento secuencial del alta dejó un solo evento');

select * from finish();
rollback;
