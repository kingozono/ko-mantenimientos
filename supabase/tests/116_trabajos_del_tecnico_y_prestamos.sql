-- Trabajos que abre el técnico (por confirmar) y entregar otro equipo en lugar del terminado. Solo datos ficticios 9001.
begin;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(45);

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000ae01'), ('00000000-0000-0000-0000-00000000ae02'),
  ('00000000-0000-0000-0000-00000000ae03'), ('00000000-0000-0000-0000-00000000ae04');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-00000000ae01', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-00000000ae02', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-00000000ae03', 'Otro técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-00000000ae04', 'Oficina ficticia', 'oficina');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, n from public.clientes cross join (values ('01'), ('02')) x(n) where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses)
  select '9001-' || c.numero || '-01', c.id, 12 from public.centros c join public.clientes cl on cl.id = c.cliente_id where cl.codigo_erp = '9001';
insert into public.equipos (centro_id, modelo, numero_serie)
  select case when v.centro is not null then (select c.id from public.centros c join public.clientes cl on cl.id = c.cliente_id where cl.codigo_erp = '9001' and c.numero = v.centro) end,
         'Modelo ficticio', v.serie
    from (values ('01', 'FIC-A'), ('01', 'FIC-B'), ('01', 'FIC-C'), (null, 'FIC-REPUESTO'), ('02', 'FIC-OTRO')) v(centro, serie);
insert into public.plan_equipos (plan_id, equipo_id, alta_en)
  select '9001-01-01', e.id, date '2026-01-01' from public.equipos e where e.numero_serie in ('FIC-A', 'FIC-B', 'FIC-C');

create function pg_temp.soy(p text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p is null then '' else format('{"sub":"00000000-0000-0000-0000-00000000%s","role":"authenticated"}', p) end, true) $$;
create function pg_temp.eq(p text) returns bigint language sql stable security definer as $$ select id from public.equipos where numero_serie = p $$;
create function pg_temp.centro(p text) returns bigint language sql stable security definer as $$
  select c.id from public.centros c join public.clientes cl on cl.id = c.cliente_id where cl.codigo_erp = '9001' and c.numero = p $$;
create function pg_temp.fila(p text) returns bigint language sql stable security definer as $$
  select te.id from public.trabajo_equipos te join public.equipos e on e.id = coalesce(te.retirado_equipo_id, te.equipo_id) where e.numero_serie = p and not te.anulado $$;
create function pg_temp.trab(p text) returns bigint language sql stable security definer as $$ select trabajo_id from public.trabajo_equipos where id = pg_temp.fila(p) $$;

-- A · Abrir desde el móvil ----------------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.soy('ae02');
create temp table r (que text primary key, v jsonb);
insert into r select 'abrir', public.fn_movil_enviar('00000000-0000-0000-0000-0000000ae101', 'trabajo_abrir',
  jsonb_build_object('tipo', 'REP', 'nivel_detalle', 'SIN_CANTIDAD', 'descripcion', 'No enciende', 'centro_id', pg_temp.centro('01')), now());
select is((select v ->> 'estado' from r where que = 'abrir'), 'APLICADA', '1. el técnico abre una reparación desde la cola');
select is((select count(*)::int from public.trabajos_por_confirmar where confirmado_en is null), 1, '2. queda por confirmar, y el técnico lo ve');
select is((select tecnico_id from public.trabajos where id = (select (v ->> 'resultado')::bigint from r where que = 'abrir')),
  '00000000-0000-0000-0000-00000000ae02'::uuid, '3. queda a su nombre');
select is((select public.fn_movil_enviar('00000000-0000-0000-0000-0000000ae101', 'trabajo_abrir',
  jsonb_build_object('tipo', 'REP', 'nivel_detalle', 'SIN_CANTIDAD', 'descripcion', 'No enciende', 'centro_id', pg_temp.centro('01')), now()) ->> 'resultado'),
  (select v ->> 'resultado' from r where que = 'abrir'), '4. el reenvío devuelve el mismo trabajo');
select is((select count(*)::int from public.trabajos_por_confirmar), 1, '5. y no lo duplica');
select lives_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-0000000ae102', 'trabajo_abrir',
  '{"tipo":"INT","nivel_detalle":"SIN_CANTIDAD","descripcion":"Ordenar el almacén"}', now()) $$, '6. un trabajo interno, sin centro');
select throws_ok($$ select public.fn_trabajo_confirmar(gen_random_uuid(), (select min(trabajo_id) from public.trabajos_por_confirmar)) $$,
  'Solo la oficina confirma los trabajos que abre el técnico', '7. el técnico no se confirma a sí mismo');
select throws_ok($$ insert into public.trabajos_por_confirmar (trabajo_id, abierto_por) values (1, auth.uid()) $$, '42501', null, '8. ni escribe en la tabla');
select throws_ok($$ update public.trabajos_por_confirmar set confirmado_en = now() $$, '42501', null, '9. ni la cambia');
select pg_temp.soy('ae03');
select is((select count(*)::int from public.trabajos_por_confirmar), 0, '10. otro técnico no los ve');

select pg_temp.soy('ae04');
select is((select count(*)::int from public.trabajos_por_confirmar where confirmado_en is null), 2, '11. la oficina ve los dos');
reset role;
select throws_ok($$ insert into public.pedidos_ficheros (nombre_fichero, trabajo_ids) values ('fic.txt', array[(select (v ->> 'resultado')::bigint from r where que = 'abrir')]) $$,
  'P0001', null, '12. sin confirmar, no entra en un fichero de pedidos');
set local role authenticated;
select is((select public.fn_trabajo_confirmar('00000000-0000-0000-0000-0000000ae103', (select (v ->> 'resultado')::bigint from r where que = 'abrir'))),
  (select (v ->> 'resultado')::bigint from r where que = 'abrir'), '13. la oficina lo confirma');
select is((select public.fn_trabajo_confirmar('00000000-0000-0000-0000-0000000ae103', (select (v ->> 'resultado')::bigint from r where que = 'abrir'))),
  (select (v ->> 'resultado')::bigint from r where que = 'abrir'), '14. repetir con la misma clave no falla');
select throws_like($$ select public.fn_trabajo_confirmar(gen_random_uuid(), (select (v ->> 'resultado')::bigint from r where que = 'abrir')) $$,
  '%ya está confirmado', '15. con otra clave, ya está confirmado');
select is((select confirmado_por from public.trabajos_por_confirmar where trabajo_id = (select (v ->> 'resultado')::bigint from r where que = 'abrir')),
  '00000000-0000-0000-0000-00000000ae04'::uuid, '16. consta quién');
reset role;
select lives_ok($$ insert into public.pedidos_ficheros (nombre_fichero, trabajo_ids) values ('fic.txt', array[(select (v ->> 'resultado')::bigint from r where que = 'abrir')]) $$,
  '17. confirmado, entra en el fichero');

-- B · Trabajo de la oficina: no queda por confirmar. Sus tres equipos, terminados en el taller.
set local role authenticated;
insert into r select 'mto', to_jsonb(public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000ae104', '9001-01-01', 'MTO', 'IDENTIFICADOS', null, null,
  array[pg_temp.eq('FIC-A'), pg_temp.eq('FIC-B'), pg_temp.eq('FIC-C')]));
select is((select count(*)::int from public.trabajos_por_confirmar where trabajo_id = (select (v #>> '{}')::bigint from r where que = 'mto')), 0,
  '18. lo que abre la oficina no queda por confirmar');
select throws_like($$ select public.fn_trabajo_confirmar(gen_random_uuid(), (select (v #>> '{}')::bigint from r where que = 'mto')) $$,
  '%no lo abrió un técnico%', '19. ni hay nada que confirmar');
reset role;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-00000000ae02' where id = pg_temp.trab('FIC-A');
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = '2026-12-28', recibido_en = '2026-12-27' where trabajo_id = pg_temp.trab('FIC-A') and id <> pg_temp.fila('FIC-C');

create function pg_temp.otro(p_clave text, p_original text, p_serie text, p_cob text, p_fecha date default '2026-12-30') returns text language plpgsql as $$
begin
  return public.fn_movil_enviar(('00000000-0000-0000-0000-0000000' || p_clave)::uuid, 'trabajo_entregar_otro', jsonb_build_object('trabajo_id', pg_temp.trab(p_original),
    'trabajo_equipo_id', pg_temp.fila(p_original), 'equipo_retirado_id', pg_temp.eq(p_original), 'modelo', 'Modelo ficticio', 'numero_serie', p_serie,
    'fecha', p_fecha, 'cobertura', p_cob), now()) ->> 'estado';
exception when others then return sqlerrm; end $$;

-- C · Préstamo ------------------------------------------------------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.soy('ae03');
select matches(pg_temp.otro('ae110', 'FIC-A', 'FIC-REPUESTO', 'TEMPORAL'), 'no es tuyo', '20. otro técnico no puede');
select pg_temp.soy('ae02');
select matches(pg_temp.otro('ae111', 'FIC-A', 'FIC-REPUESTO', null), 'Hay que decidir', '21. sin decidir si se queda, no');
select matches(pg_temp.otro('ae112', 'FIC-C', 'FIC-REPUESTO', 'TEMPORAL'), 'terminado en el taller', '22. el original tiene que estar terminado en el taller');
select matches(pg_temp.otro('ae113', 'FIC-A', 'FIC-REPUESTO', 'TEMPORAL', '2027-01-15'), 'posterior a hoy', '23. no en el futuro');
select matches(pg_temp.otro('ae114', 'FIC-A', 'FIC-REPUESTO', 'TEMPORAL', '2026-12-27'), 'antes de terminar', '24. ni antes de terminarlo');
select matches(pg_temp.otro('ae115', 'FIC-A', 'FIC-A', 'TEMPORAL'), 'distinto del original|otro trabajo', '25. ni el mismo equipo');
select is(pg_temp.otro('ae116', 'FIC-A', 'FIC-REPUESTO', 'TEMPORAL'), 'APLICADA', '26. se deja uno prestado');
select is(pg_temp.otro('ae116', 'FIC-A', 'FIC-REPUESTO', 'TEMPORAL'), 'APLICADA', '27. el reenvío no falla');
select is((select count(*)::int from public.equipos_prestamos), 1, '28. ni lo duplica, y el técnico lo ve');
reset role;
select is((select situacion || '/' || (equipo_id = pg_temp.eq('FIC-A')) from public.trabajo_equipos where id = pg_temp.fila('FIC-A')), 'TERMINADO/true',
  '29. el original sigue terminado y por entregar');
select ok(exists (select 1 from public.plan_equipos where equipo_id = pg_temp.eq('FIC-A') and baja_en is null), '30. y conserva su plan');
select is((select en_alquiler || '/' || (centro_id = pg_temp.centro('01')) from public.equipos where id = pg_temp.eq('FIC-REPUESTO')), 'true/true',
  '31. el prestado está en el centro, marcado como préstamo');
select ok(not exists (select 1 from public.plan_equipos where equipo_id = pg_temp.eq('FIC-REPUESTO')), '32. y sin plan');
set local role authenticated;
select matches(pg_temp.otro('ae117', 'FIC-A', 'FIC-NUEVO-X', 'TEMPORAL'), 'Ya hay un equipo prestado', '33. no se dejan dos en lugar del mismo');
select matches(pg_temp.otro('ae118', 'FIC-B', 'FIC-REPUESTO', 'TEMPORAL'), 'prestado en otro centro|ya está', '34. ni el mismo dos veces');
select is((select public.fn_movil_enviar('00000000-0000-0000-0000-0000000ae120', 'trabajo_entregar', jsonb_build_object('trabajo_id', pg_temp.trab('FIC-A'),
  'fecha', '2026-12-31', 'filas', jsonb_build_array(pg_temp.fila('FIC-A'))), now()) ->> 'estado'), 'APLICADA', '35. después se entrega el original');
select is((select public.fn_movil_enviar('00000000-0000-0000-0000-0000000ae121', 'prestamo_recoger', jsonb_build_object('trabajo_id', pg_temp.trab('FIC-A'),
  'prestamo_id', (select id from public.equipos_prestamos), 'fecha', '2026-12-31'), now()) ->> 'estado'), 'APLICADA', '36. y se recoge el prestado');
select throws_like($$ select public.fn_prestamo_recoger(gen_random_uuid(), pg_temp.trab('FIC-A'), (select id from public.equipos_prestamos), '2026-12-31') $$,
  '%ya está recogido', '37. una sola vez');
reset role;
select is((select en_alquiler || '/' || coalesce(centro_id::text, 'almacén') from public.equipos where id = pg_temp.eq('FIC-REPUESTO')), 'false/almacén',
  '38. el prestado vuelve al almacén');

-- D · Se queda -------------------------------------------------------------------------------------------------------------------------------
set local role authenticated;
select is(pg_temp.otro('ae130', 'FIC-B', 'FIC-NUEVO-B', 'SE_QUEDA'), 'APLICADA', '39. se deja otro para siempre');
reset role;
select is((select situacion || '/' || terminado_en || '/' || entregado_en from public.trabajo_equipos where id = pg_temp.fila('FIC-B')),
  'ENTREGADO/2026-12-28/2026-12-30', '40. la fila queda entregada y conserva el día en que se terminó');
select ok(exists (select 1 from public.plan_equipos where plan_id = '9001-01-01' and equipo_id = pg_temp.eq('FIC-NUEVO-B') and baja_en is null),
  '41. el nuevo entra en el plan');
select ok(not exists (select 1 from public.plan_equipos where equipo_id = pg_temp.eq('FIC-B') and baja_en is null)
  and (select centro_id is null from public.equipos where id = pg_temp.eq('FIC-B')), '42. el original sale del plan y pasa al almacén');

-- E · Permisos -------------------------------------------------------------------------------------------------------------------------------
select ok(not has_table_privilege('anon', 'public.trabajos_por_confirmar', 'select') and not has_table_privilege('anon', 'public.equipos_prestamos', 'select'),
  '43. sin acceso anónimo a las tablas');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_confirmar(uuid,bigint,uuid,text)', 'execute')
  and not has_function_privilege('anon', 'public.fn_prestamo_recoger(uuid,bigint,bigint,date,uuid,text)', 'execute'), '44. ni a las funciones');
select ok(not has_table_privilege('authenticated', 'public.equipos_prestamos', 'insert, update, delete'), '45. los préstamos solo se escriben con sus funciones');
select * from finish();
rollback;
