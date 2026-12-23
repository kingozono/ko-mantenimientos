-- Expediente SAT · fase 1 (22/12/2026): esquema, permisos por rol, creación (también desde un aviso), reintento,
-- equipos, enlace de trabajos con su guarda, estados y lectura del técnico. Técnico: crea sin quién paga ni urgencia, anota la
-- causa y añade equipos en los suyos (decisiones del 22/12/2026). Anular: oficina y administración, con motivo.
-- Negativa única del técnico en lo ajeno (87-94) y ningún trabajo abierto en un expediente cerrado (95-100).
-- Cerrojo por clave antes del reintento (101-103; la concurrencia real con dos sesiones, en scripts/ensayo_concurrencia.py,
-- E8-E9). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(104);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000100a1'), ('00000000-0000-0000-0000-0000000100a2'),
  ('00000000-0000-0000-0000-0000000100a3'), ('00000000-0000-0000-0000-0000000100a4');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000100a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000100a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000100a3', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000100a4', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '10' from public.clientes where codigo_erp = '9001';
insert into public.centros (cliente_id, numero) select id, '11' from public.clientes where codigo_erp = '9001';
create function pg_temp.ce(n text) returns bigint language sql security definer as
  $$ select c.id from public.centros c where c.numero = n $$;
insert into public.planes (id, centro_id, periodicidad_meses) values ('9001-10-01', pg_temp.ce('10'), 12);
insert into public.equipos (centro_id, modelo, numero_serie)
  select pg_temp.ce('10'), 'Modelo ficticio 1001', 'EXP-10-' || n from generate_series(1, 3) n;
insert into public.equipos (centro_id, modelo, numero_serie) values (pg_temp.ce('11'), 'Modelo ficticio 1101', 'EXP-11-1');
-- Equipo en almacén (sin centro), como tras un intercambio.
insert into public.equipos (centro_id, modelo, numero_serie) values (null, 'Modelo ficticio 1001', 'EXP-ALM-1');
create function pg_temp.eq(s text) returns bigint language sql security definer as
  $$ select id from public.equipos where numero_serie = s $$;

-- Trabajos: T1 reparación sin plan en el centro 10 (del técnico a3); T2 mantenimiento con plan en el 10, sin técnico;
-- T3 reparación sin plan en el 11; T4 reparación cerrada en el 10 (la que se reclama); T5 anulada en el 10;
-- T6 reparación sin plan en el 10, para el aviso.
insert into public.trabajos (centro_id, tipo, tecnico_id, notas) values (pg_temp.ce('10'), 'REPARACION', '00000000-0000-0000-0000-0000000100a3', 'T1');
insert into public.trabajos (plan_id, centro_id, tipo, notas) values ('9001-10-01', pg_temp.ce('10'), 'MANTENIMIENTO', 'T2');
insert into public.trabajos (centro_id, tipo, notas) values (pg_temp.ce('11'), 'REPARACION', 'T3');
insert into public.trabajos (centro_id, tipo, notas, estado, cerrado_en) values (pg_temp.ce('10'), 'REPARACION', 'T4', 'CERRADO', now());
insert into public.trabajos (centro_id, tipo, notas, estado) values (pg_temp.ce('10'), 'REPARACION', 'T5', 'ANULADO');
insert into public.trabajos (centro_id, tipo, notas) values (pg_temp.ce('10'), 'REPARACION', 'T6');
create function pg_temp.tr(n text) returns bigint language sql security definer as
  $$ select id from public.trabajos where notas = n $$;
-- Avisos: uno abierto que ya abrió T6, uno cerrado y uno abierto sin trabajo.
insert into public.avisos (tipo, centro_id, descripcion, trabajo_id) values ('PRESUPUESTO', pg_temp.ce('10'), 'Aviso ficticio A', pg_temp.tr('T6'));
insert into public.avisos (tipo, centro_id, descripcion, estado, cerrado_en) values ('PRESUPUESTO', pg_temp.ce('10'), 'Aviso ficticio B', 'CERRADO', now());
insert into public.avisos (tipo, centro_id, descripcion) values ('PRESUPUESTO', pg_temp.ce('11'), 'Aviso ficticio C');
-- Aviso D: abierto, en el centro 11, con el trabajo T3 (sin técnico): lo ve cualquier técnico.
insert into public.avisos (tipo, centro_id, descripcion, trabajo_id) values ('PRESUPUESTO', pg_temp.ce('11'), 'Aviso ficticio D', pg_temp.tr('T3'));
create function pg_temp.av(d text) returns bigint language sql security definer as
  $$ select id from public.avisos where descripcion = d $$;

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.x(n text) returns public.expedientes_sat language sql security definer as
  $$ select * from public.expedientes_sat where id = (select v from k where k.n = $1)::bigint $$;
create function pg_temp.xid(n text) returns bigint language sql security definer as
  $$ select v::bigint from k where k.n = $1 $$;
create function pg_temp.ev(p_clave text) returns public.eventos language sql security definer as
  $$ select * from public.eventos where clave_operacion = p_clave::uuid $$;

-- Esquema y permisos de tabla ----------------------------------------------------------------------------------------------
select has_table('public', 'expedientes_sat', '1. existe expedientes_sat');
select has_table('public', 'expediente_equipos', '2. existe expediente_equipos');
select has_column('public', 'trabajos', 'expediente_id', '3. trabajos.expediente_id');
select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.expedientes_sat'::regclass, 'public.expediente_equipos'::regclass)),
  '4. RLS activado en las dos tablas nuevas');
select ok(not has_table_privilege('anon', 'public.expedientes_sat', 'select') and not has_table_privilege('anon', 'public.expediente_equipos', 'select'),
  '5. anónimo no lee nada');
select ok(not has_table_privilege('authenticated', 'public.expedientes_sat', 'insert') and not has_table_privilege('authenticated', 'public.expedientes_sat', 'update')
  and not has_table_privilege('authenticated', 'public.expediente_equipos', 'insert') and not has_table_privilege('authenticated', 'public.expediente_equipos', 'update'),
  '6. nadie con sesión escribe directamente en las tablas nuevas');
select ok(not has_function_privilege('authenticated', 'public.fn_expediente_insertar(bigint, bigint, text, text, text, text, bigint, jsonb, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.fn_expediente_enlazar_interno(public.expedientes_sat, bigint)', 'execute'),
  '7. los ayudantes internos no se pueden llamar con sesión');
select ok(not has_function_privilege('anon', 'public.fn_expediente_crear(uuid, bigint, text, text, text, text, bigint, jsonb, uuid, text)', 'execute'),
  '8. anónimo no crea expedientes');

-- El técnico no clasifica al crear ni escribe directamente ----------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_quien_paga => %L)', '00000000-0000-0000-0000-000000100b01', pg_temp.ce('10'), 'Síntoma ficticio', 'GARANTIA')),
  'El técnico no pone quién paga ni la urgencia: los pone la oficina', '9. el técnico no pone quién paga al crear');
select is(pg_temp.intentar(format('insert into public.expedientes_sat (cliente_id, centro_id, sintoma) select cliente_id, id, %L from public.centros where id = %s',
  'Síntoma ficticio', pg_temp.ce('10'))), 'permission denied for table expedientes_sat', '10. ni escribe directamente en la tabla');
reset role;

-- Crear (oficina) -----------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('insert into k select %L, public.fn_expediente_crear(%L, %s, %L, p_equipos => %L::jsonb)', 'x1',
  '00000000-0000-0000-0000-000000100b10', pg_temp.ce('10'), 'Síntoma ficticio uno',
  jsonb_build_array(jsonb_build_object('equipo_id', pg_temp.eq('EXP-10-1')), jsonb_build_object('descripcion', 'Bloque ficticio', 'cantidad', 3)))),
  'ok', '11. la oficina crea un expediente con un equipo identificado y un bloque sin identificar');
reset role;
select matches((pg_temp.x('x1')).codigo, '^E-[0-9]{5,}$', '12. código legible E-nnnnn');
select is(((pg_temp.x('x1')).cliente_id, (pg_temp.x('x1')).centro_id, (pg_temp.x('x1')).estado, (pg_temp.x('x1')).quien_paga,
           (pg_temp.x('x1')).urgencia, (pg_temp.x('x1')).causa, (pg_temp.x('x1')).creado_por),
  ((select id from public.clientes where codigo_erp = '9001'), pg_temp.ce('10'), 'ABIERTO'::text, 'PENDIENTE_VALORAR'::text,
   'NORMAL'::text, null::text, '00000000-0000-0000-0000-0000000100a1'::uuid),
  '13. cliente del centro, ABIERTO, pendiente de valorar, urgencia normal, sin causa y autor la oficina');
select is((select array_agg(coalesce(equipo_id::text, descripcion) || ':' || cantidad order by id) from public.expediente_equipos where expediente_id = pg_temp.xid('x1')),
  array[pg_temp.eq('EXP-10-1') || ':1', 'Bloque ficticio:3'], '14. sus dos filas de equipos');
select is(((pg_temp.ev('00000000-0000-0000-0000-000000100b10')).tipo, (pg_temp.ev('00000000-0000-0000-0000-000000100b10')).registro_id,
           (pg_temp.ev('00000000-0000-0000-0000-000000100b10')).autor),
  ('expediente_crear'::text, pg_temp.xid('x1')::text, '00000000-0000-0000-0000-0000000100a1'::uuid), '15. queda en eventos con su autor');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(public.fn_expediente_crear('00000000-0000-0000-0000-000000100b10', pg_temp.ce('10'), 'Síntoma ficticio uno',
  p_equipos => jsonb_build_array(jsonb_build_object('equipo_id', pg_temp.eq('EXP-10-1')), jsonb_build_object('descripcion', 'Bloque ficticio', 'cantidad', 3))),
  pg_temp.xid('x1'), '16. reintentar con la misma clave devuelve el mismo expediente…');
reset role;
select is((select count(*)::int from public.expedientes_sat), 1, '17. …sin duplicarlo');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select matches(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L)', '00000000-0000-0000-0000-000000100b10', pg_temp.ce('10'), 'Otro síntoma')),
  'ya se usó con otros datos', '18. la misma clave con otros datos se rechaza');
select is(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L)', '00000000-0000-0000-0000-000000100b11', pg_temp.ce('10'), '  ')),
  'Falta el síntoma', '19. sin síntoma no se crea');
select is(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_equipos => %L::jsonb)', '00000000-0000-0000-0000-000000100b12', pg_temp.ce('10'), 'Síntoma',
  jsonb_build_array(jsonb_build_object('equipo_id', pg_temp.eq('EXP-11-1'))))),
  format('El equipo %s no es del centro del expediente', pg_temp.eq('EXP-11-1')), '20. un equipo de otro centro no entra');
select is(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_equipos => %L::jsonb)', '00000000-0000-0000-0000-000000100b17', pg_temp.ce('10'), 'Síntoma',
  jsonb_build_array(jsonb_build_object('equipo_id', pg_temp.eq('EXP-ALM-1')))))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_equipo_anadir(%L, %s, %s)', '00000000-0000-0000-0000-000000100b18', pg_temp.xid('x1'), pg_temp.eq('EXP-ALM-1'))),
  format('El equipo %s no es del centro del expediente|El equipo %s no es del centro del expediente', pg_temp.eq('EXP-ALM-1'), pg_temp.eq('EXP-ALM-1')),
  '20b. un equipo de almacén (sin centro) tampoco, ni al crear ni al añadir');
select matches(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b13', pg_temp.ce('10'), 'Síntoma', 'MUY_URGENTE')),
  'expedientes_sat_urgencia_check', '21. una urgencia que no existe se rechaza');
select matches(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_quien_paga => %L)', '00000000-0000-0000-0000-000000100b14', pg_temp.ce('10'), 'Síntoma', 'GRATIS')),
  'expedientes_sat_quien_paga_check', '22. un «quién paga» que no existe se rechaza');
select is(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_reclamacion_trabajo_id => %s)', '00000000-0000-0000-0000-000000100b15', pg_temp.ce('10'), 'Síntoma', pg_temp.tr('T5'))),
  format('El trabajo reclamado T-%s está anulado', lpad(pg_temp.tr('T5')::text, 5, '0')), '23. no se reclama un trabajo anulado');
select is(pg_temp.intentar(format('insert into k select %L, public.fn_expediente_crear(%L, %s, %L, %L, p_reclamacion_trabajo_id => %s)', 'x2',
  '00000000-0000-0000-0000-000000100b16', pg_temp.ce('10'), 'Vuelve a fallar tras la reparación (ficticio)', 'URGENTE', pg_temp.tr('T4'))),
  'ok', '24. reclamación enlazada al trabajo anterior del mismo cliente');
reset role;
select is(((pg_temp.x('x2')).reclamacion_trabajo_id, (pg_temp.x('x2')).urgencia), (pg_temp.tr('T4'), 'URGENTE'::text), '25. guarda el trabajo reclamado y la urgencia');

-- Lectura del técnico antes de enlazar --------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is((select count(*)::int from public.expedientes_sat), 0, '26. el técnico no ve expedientes sin trabajos suyos');
reset role;

-- Enlazar trabajos ----------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_enlazar_trabajo(%L, %s, %s)', '00000000-0000-0000-0000-000000100b20', pg_temp.xid('x1'), pg_temp.tr('T3'))),
  format('El trabajo T-%s no es del centro del expediente', lpad(pg_temp.tr('T3')::text, 5, '0')), '27. no se enlaza un trabajo de otro centro');
select is(pg_temp.intentar(format('select public.fn_expediente_enlazar_trabajo(%L, %s, %s)', '00000000-0000-0000-0000-000000100b21', pg_temp.xid('x1'), pg_temp.tr('T1'))),
  'ok', '28. la oficina enlaza un trabajo del centro');
reset role;
select is(((select expediente_id from public.trabajos where id = pg_temp.tr('T1')), (pg_temp.x('x1')).estado), (pg_temp.xid('x1'), 'EN_CURSO'::text),
  '29. el trabajo queda en el expediente y este pasa solo a EN_CURSO');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_enlazar_trabajo(%L, %s, %s)', '00000000-0000-0000-0000-000000100b22', pg_temp.xid('x1'), pg_temp.tr('T1'))),
  format('El trabajo T-%s ya está en este expediente', lpad(pg_temp.tr('T1')::text, 5, '0')), '30. no se enlaza dos veces');
select is(pg_temp.intentar(format('select public.fn_expediente_enlazar_trabajo(%L, %s, %s)', '00000000-0000-0000-0000-000000100b23', pg_temp.xid('x2'), pg_temp.tr('T1'))),
  format('El trabajo T-%s ya está en otro expediente', lpad(pg_temp.tr('T1')::text, 5, '0')), '31. un trabajo está como mucho en un expediente');
select is(pg_temp.intentar(format('select public.fn_expediente_enlazar_trabajo(%L, %s, %s)', '00000000-0000-0000-0000-000000100b24', pg_temp.xid('x1'), pg_temp.tr('T2'))),
  'ok', '32. se enlaza un segundo trabajo (mantenimiento con plan, sin técnico)');
select is(pg_temp.intentar(format('update public.trabajos set expediente_id = null where id = %s', pg_temp.tr('T1'))),
  'El expediente de un trabajo solo se cambia con «Enlazar» o «Desenlazar» del expediente', '33. la oficina no cambia el enlace escribiendo directamente');
select is(pg_temp.intentar(format('update public.trabajos set centro_id = %s where id = %s', pg_temp.ce('11'), pg_temp.tr('T1'))),
  'El trabajo debe ser del mismo centro que su expediente', '34. un trabajo enlazado no cambia de centro');
select is(pg_temp.intentar(format('update public.trabajos set notas = %L where id = %s', 'T1', pg_temp.tr('T1'))),
  'ok', '35. el resto de cambios directos de la oficina en el trabajo siguen igual');
reset role;

-- Lectura del técnico -------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is((select array_agg(id) from public.expedientes_sat), array[pg_temp.xid('x1')], '36. el técnico ve el expediente con un trabajo suyo');
select is((select count(*)::int from public.expediente_equipos), 2, '37. y sus equipos');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100b30', pg_temp.xid('x1'), 'RESUELTO')),
  'Solo oficina y administración gestionan expedientes SAT', '38. el técnico no cambia el estado');
select is(pg_temp.intentar(format('select public.fn_expediente_clasificar(%L, %s, %L, null, %L)', '00000000-0000-0000-0000-000000100b31', pg_temp.xid('x1'), 'GARANTIA', 'NORMAL')),
  'Solo oficina y administración gestionan expedientes SAT', '39. ni lo clasifica');
select pg_temp.como('00000000-0000-0000-0000-0000000100a4');
-- T2 no tiene técnico (como fn_trabajo_es_mio, lo ve cualquier técnico); se le asigna al técnico a3 para la prueba.
reset role;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000100a3' where id = pg_temp.tr('T2');
select pg_temp.como('00000000-0000-0000-0000-0000000100a4');
set local role authenticated;
select is((select count(*)::int from public.expedientes_sat) + (select count(*)::int from public.expediente_equipos), 0,
  '40. otro técnico no ve ni el expediente ni sus equipos');
reset role;

-- Estados -------------------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100b40', pg_temp.xid('x1'), 'CERRADO')),
  'Antes de cerrar, el expediente tiene que estar resuelto', '41. no se cierra sin resolver');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100b41', pg_temp.xid('x1'), 'RESUELTO')),
  'ok', '42. se resuelve');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100b42', pg_temp.xid('x1'), 'CERRADO')),
  'Antes de cerrar hay que decidir quién paga', '43. no se cierra con «quién paga» pendiente de valorar');
select is(pg_temp.intentar(format('select public.fn_expediente_clasificar(%L, %s, %L, %L, %L)', '00000000-0000-0000-0000-000000100b43', pg_temp.xid('x1'), 'GARANTIA', 'DESGASTE', 'ALTA')),
  'ok', '44. la oficina clasifica: garantía, desgaste, urgencia alta');
reset role;
select is((pg_temp.ev('00000000-0000-0000-0000-000000100b43')).datos -> 'antes' ->> 'quien_paga', 'PENDIENTE_VALORAR', '45. el evento guarda el antes y el después');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100b44', pg_temp.xid('x1'), 'CERRADO')),
  'El expediente tiene trabajos abiertos: ciérralos antes', '46. no se cierra con trabajos abiertos');
reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id in (pg_temp.tr('T1'), pg_temp.tr('T2'));
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100b45', pg_temp.xid('x1'), 'CERRADO')),
  'ok', '47. con los trabajos cerrados y quién paga decidido, se cierra');
reset role;
select is(((pg_temp.x('x1')).estado, (pg_temp.x('x1')).cerrado_por), ('CERRADO'::text, '00000000-0000-0000-0000-0000000100a1'::uuid), '48. CERRADO, con quién lo cerró');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select matches(pg_temp.intentar(format('select public.fn_expediente_clasificar(%L, %s, %L, null, %L)', '00000000-0000-0000-0000-000000100b46', pg_temp.xid('x1'), 'FACTURABLE', 'NORMAL')),
  'no admite cambios', '49. cerrado no admite cambios');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b47', pg_temp.xid('x1'), 'EN_CURSO', 'Motivo ficticio')),
  'Solo administración reabre un expediente cerrado', '50. la oficina no reabre un cerrado');
select pg_temp.como('00000000-0000-0000-0000-0000000100a2');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100b48', pg_temp.xid('x1'), 'EN_CURSO')),
  'Para reabrir un expediente cerrado hay que escribir el motivo', '51. reabrir exige motivo');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b49', pg_temp.xid('x1'), 'EN_CURSO', 'Reapertura ficticia')),
  'ok', '52. administración reabre con motivo');
reset role;
select is(((pg_temp.x('x1')).estado, (pg_temp.x('x1')).cerrado_en, (pg_temp.x('x1')).resuelto_en), ('EN_CURSO'::text, null::timestamptz, null::timestamptz),
  '53. vuelve a EN_CURSO sin fechas de cierre ni de resolución');

-- Anular y desenlazar -------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b50', pg_temp.xid('x1'), 'ANULADO', 'Motivo ficticio')),
  'El expediente tiene trabajos enlazados: desenlázalos antes de anularlo', '54. no se anula con trabajos enlazados');
select is(pg_temp.intentar(format('select public.fn_expediente_desenlazar_trabajo(%L, %s, %L)', '00000000-0000-0000-0000-000000100b51', pg_temp.tr('T1'), ' ')),
  'Para desenlazar un trabajo hay que escribir el motivo', '55. desenlazar exige motivo');
select is(pg_temp.intentar(format('select public.fn_expediente_desenlazar_trabajo(%L, %s, %L); select public.fn_expediente_desenlazar_trabajo(%L, %s, %L)',
  '00000000-0000-0000-0000-000000100b52', pg_temp.tr('T1'), 'Motivo ficticio', '00000000-0000-0000-0000-000000100b53', pg_temp.tr('T2'), 'Motivo ficticio')),
  'ok', '56. se desenlazan los dos trabajos');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b54', pg_temp.xid('x1'), 'ANULADO', 'Anulación ficticia')),
  'ok', '57. después se anula con motivo (la oficina)');
select matches(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100b55', pg_temp.xid('x1'), 'RESUELTO')),
  'está anulado', '58. un anulado ya no cambia de estado');

-- Equipos: añadir y quitar --------------------------------------------------------------------------------------------------
select is(pg_temp.intentar(format('insert into k select %L, public.fn_expediente_equipo_anadir(%L, %s, %s)', 'f1',
  '00000000-0000-0000-0000-000000100b60', pg_temp.xid('x2'), pg_temp.eq('EXP-10-2'))), 'ok', '59. se añade un equipo al expediente');
select is(pg_temp.intentar(format('select public.fn_expediente_equipo_quitar(%L, %s, %L)', '00000000-0000-0000-0000-000000100b61', pg_temp.xid('f1'), 'Puesto por error (ficticio)'))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_equipo_quitar(%L, %s, %L)', '00000000-0000-0000-0000-000000100b62', pg_temp.xid('f1'), 'Otra vez')),
  'ok|Ese equipo ya se quitó del expediente', '60. se quita con motivo (queda anulado, no se borra) y no dos veces');

-- Desde un aviso ------------------------------------------------------------------------------------------------------------
select is(pg_temp.intentar(format('insert into k select %L, public.fn_expediente_desde_aviso(%L, %s)', 'x3',
  '00000000-0000-0000-0000-000000100b70', pg_temp.av('Aviso ficticio A'))), 'ok', '61. se crea el expediente de un aviso abierto');
select is(pg_temp.intentar(format('select public.fn_expediente_desde_aviso(%L, %s)', '00000000-0000-0000-0000-000000100b71', pg_temp.av('Aviso ficticio A')))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_desde_aviso(%L, %s)', '00000000-0000-0000-0000-000000100b72', pg_temp.av('Aviso ficticio B'))),
  format('El aviso %s ya tiene expediente|El aviso %s está cerrado', pg_temp.av('Aviso ficticio A'), pg_temp.av('Aviso ficticio B')),
  '62. un aviso da un solo expediente vigente, y uno cerrado no da ninguno');
reset role;
select is(((pg_temp.x('x3')).aviso_id, (pg_temp.x('x3')).sintoma, (pg_temp.x('x3')).centro_id, (pg_temp.x('x3')).estado,
           (select expediente_id from public.trabajos where id = pg_temp.tr('T6'))),
  (pg_temp.av('Aviso ficticio A'), 'Aviso ficticio A'::text, pg_temp.ce('10'), 'EN_CURSO'::text, pg_temp.xid('x3')),
  '63. toma el centro y la descripción del aviso y enlaza el trabajo que el aviso ya abrió');

-- Técnico: crea con causa (sin quién paga ni urgencia), ve lo suyo, anota la causa y añade equipos a lo suyo ----------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is(pg_temp.intentar(format('insert into k select %L, public.fn_expediente_crear(%L, %s, %L, p_causa => %L, p_equipos => %L::jsonb, p_origen => %L)', 'x4',
  '00000000-0000-0000-0000-000000100b80', pg_temp.ce('11'), 'Síntoma ficticio del técnico', 'DESGASTE',
  jsonb_build_array(jsonb_build_object('equipo_id', pg_temp.eq('EXP-11-1'))), 'MOVIL')),
  'ok', '64. el técnico crea un expediente desde el móvil, con la causa anotada');
reset role;
select is(((pg_temp.x('x4')).creado_por, (pg_temp.x('x4')).estado, (pg_temp.x('x4')).quien_paga, (pg_temp.x('x4')).urgencia, (pg_temp.x('x4')).causa),
  ('00000000-0000-0000-0000-0000000100a3'::uuid, 'ABIERTO'::text, 'PENDIENTE_VALORAR'::text, 'NORMAL'::text, 'DESGASTE'::text),
  '65. queda ABIERTO, pendiente de valorar, urgencia normal, con su causa y con el técnico de autor');
select is(((pg_temp.ev('00000000-0000-0000-0000-000000100b80')).autor, (pg_temp.ev('00000000-0000-0000-0000-000000100b80')).origen),
  ('00000000-0000-0000-0000-0000000100a3'::uuid, 'MOVIL'::text), '66. el evento lleva al técnico y el origen MOVIL');
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is((select count(*)::int from public.expedientes_sat where id = pg_temp.xid('x4'))
          + (select count(*)::int from public.expediente_equipos where expediente_id = pg_temp.xid('x4')), 2,
  '67. el técnico ve el expediente que abrió y su equipo, aunque no tenga trabajos');
select is(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b81', pg_temp.ce('10'), 'Síntoma', 'URGENTE'))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_quien_paga => %L)', '00000000-0000-0000-0000-000000100b82', pg_temp.ce('10'), 'Síntoma', 'FACTURABLE')),
  'El técnico no pone quién paga ni la urgencia: los pone la oficina|El técnico no pone quién paga ni la urgencia: los pone la oficina',
  '68. el técnico no pone urgencia ni quién paga al crear');
select is(pg_temp.intentar(format('insert into k select %L, public.fn_expediente_equipo_anadir(%L, %s, p_descripcion => %L, p_cantidad => 2)', 'f2',
  '00000000-0000-0000-0000-000000100b83', pg_temp.xid('x4'), 'Bloque ficticio del técnico')),
  'ok', '69. el técnico añade equipos a su propio expediente');
select is(pg_temp.intentar(format('select public.fn_expediente_equipo_anadir(%L, %s, %s)', '00000000-0000-0000-0000-000000100b84', pg_temp.xid('x2'), pg_temp.eq('EXP-10-3'))),
  'No puedes modificar este expediente', '70. pero no a uno que abrió la oficina');
select is(pg_temp.intentar(format('select public.fn_expediente_equipo_quitar(%L, %s, %L)', '00000000-0000-0000-0000-000000100b85', pg_temp.xid('f2'), 'Motivo ficticio'))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b86', pg_temp.xid('x4'), 'ANULADO', 'Motivo ficticio'))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_clasificar(%L, %s, %L, null, %L)', '00000000-0000-0000-0000-000000100b87', pg_temp.xid('x4'), 'FACTURABLE', 'NORMAL'))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_enlazar_trabajo(%L, %s, %s)', '00000000-0000-0000-0000-000000100b88', pg_temp.xid('x4'), pg_temp.tr('T3'))),
  'Solo oficina y administración gestionan expedientes SAT|Solo oficina y administración gestionan expedientes SAT|Solo oficina y administración gestionan expedientes SAT|Solo oficina y administración gestionan expedientes SAT',
  '71. ni en el suyo quita equipos, anula, clasifica ni enlaza trabajos');
select is(pg_temp.intentar(format('select public.fn_expediente_desde_aviso(%L, %s)', '00000000-0000-0000-0000-000000100b89', pg_temp.av('Aviso ficticio C'))),
  'No puedes crear un expediente desde este aviso', '72. desde un aviso que no ve (sin trabajo), no');
select is(pg_temp.intentar(format('insert into k select %L, public.fn_expediente_desde_aviso(%L, %s, p_origen => %L)', 'x5',
  '00000000-0000-0000-0000-000000100b90', pg_temp.av('Aviso ficticio D'), 'MOVIL')), 'ok', '73. desde un aviso que ve (trabajo sin asignar), sí');
reset role;
select is(((pg_temp.x('x5')).creado_por, (pg_temp.x('x5')).estado, (select expediente_id from public.trabajos where id = pg_temp.tr('T3'))),
  ('00000000-0000-0000-0000-0000000100a3'::uuid, 'EN_CURSO'::text, pg_temp.xid('x5')), '74. y enlaza el trabajo del aviso, como con la oficina');
select pg_temp.como('00000000-0000-0000-0000-0000000100a4');
set local role authenticated;
select is((select count(*)::int from public.expedientes_sat where id = pg_temp.xid('x4')), 0, '75. otro técnico no ve el expediente que abrió el primero');
select is(pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_reclamacion_trabajo_id => %s)', '00000000-0000-0000-0000-000000100b91', pg_temp.ce('10'), 'Síntoma', pg_temp.tr('T1')))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_equipo_anadir(%L, %s, p_descripcion => %L)', '00000000-0000-0000-0000-000000100b92', pg_temp.xid('x4'), 'Bloque')),
  'No puedes reclamar ese trabajo|No puedes modificar este expediente',
  '76. otro técnico no reclama un trabajo ajeno ni añade equipos a un expediente que no abrió');
reset role;

-- Causa: el técnico la anota en lo suyo (abierto o en curso); la oficina en cualquiera vivo -------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_causa(%L, %s, %L, p_origen => %L)', '00000000-0000-0000-0000-000000100c01', pg_temp.xid('x4'), 'FABRICACION', 'MOVIL')),
  'ok', '81. el técnico cambia la causa de su expediente');
reset role;
select is(((pg_temp.x('x4')).causa, (pg_temp.ev('00000000-0000-0000-0000-000000100c01')).datos ->> 'antes',
           (pg_temp.ev('00000000-0000-0000-0000-000000100c01')).autor, (pg_temp.x('x4')).urgencia, (pg_temp.x('x4')).quien_paga),
  ('FABRICACION'::text, 'DESGASTE'::text, '00000000-0000-0000-0000-0000000100a3'::uuid, 'NORMAL'::text, 'PENDIENTE_VALORAR'::text),
  '82. queda la causa nueva, el evento guarda la anterior y no toca urgencia ni quién paga');
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_causa(%L, %s, %L)', '00000000-0000-0000-0000-000000100c02', pg_temp.xid('x2'), 'DESGASTE'))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_causa(%L, %s, %L)', '00000000-0000-0000-0000-000000100c03', pg_temp.xid('x4'), 'NO_EXISTE')),
  'No puedes modificar este expediente|new row for relation "expedientes_sat" violates check constraint "expedientes_sat_causa_check"',
  '83. no en uno que abrió la oficina, ni una causa que no existe');
select pg_temp.como('00000000-0000-0000-0000-0000000100a4');
select is(pg_temp.intentar(format('select public.fn_expediente_causa(%L, %s, %L)', '00000000-0000-0000-0000-000000100c04', pg_temp.xid('x4'), 'DESGASTE')),
  'No puedes modificar este expediente', '84. otro técnico tampoco en el del primero');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
select is(pg_temp.intentar(format('select public.fn_expediente_causa(%L, %s, %L)', '00000000-0000-0000-0000-000000100c05', pg_temp.xid('x2'), 'INDETERMINADA')),
  'ok', '85. la oficina anota la causa en cualquier expediente vivo');
reset role;

-- Anular: la oficina, con motivo ----------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b93', pg_temp.xid('x4'), 'ANULADO', '  ')),
  'Para anular hay que escribir el motivo', '77. anular exige motivo');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000100b94', pg_temp.xid('x4'), 'ANULADO', 'Anulación ficticia de la oficina')),
  'ok', '78. la oficina anula el expediente del técnico con motivo');
reset role;
select is(((pg_temp.x('x4')).estado, (pg_temp.x('x4')).anulado_por, (pg_temp.x('x4')).anulado_motivo),
  ('ANULADO'::text, '00000000-0000-0000-0000-0000000100a1'::uuid, 'Anulación ficticia de la oficina'::text), '79. ANULADO, con quién y por qué');
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_equipo_anadir(%L, %s, p_descripcion => %L)', '00000000-0000-0000-0000-000000100b95', pg_temp.xid('x4'), 'Bloque')),
  'No puedes modificar este expediente', '80. el técnico ya no añade equipos a su expediente anulado');
select is(pg_temp.intentar(format('select public.fn_expediente_causa(%L, %s, %L)', '00000000-0000-0000-0000-000000100c06', pg_temp.xid('x4'), 'DESGASTE')),
  'No puedes modificar este expediente', '86. ni cambia la causa de un expediente anulado');
reset role;

-- Expediente cerrado x6: lo abre el técnico a3 en el centro 10; la oficina enlaza T7, lo clasifica, lo resuelve y lo cierra.
insert into public.trabajos (centro_id, tipo, notas) values (pg_temp.ce('10'), 'REPARACION', 'T7');
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is(pg_temp.intentar(format('insert into k select %L, public.fn_expediente_crear(%L, %s, %L)', 'x6',
  '00000000-0000-0000-0000-000000100d01', pg_temp.ce('10'), 'Síntoma ficticio seis')), 'ok', '87. el técnico abre otro expediente (x6)');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_enlazar_trabajo(%L, %s, %s)', '00000000-0000-0000-0000-000000100d02', pg_temp.xid('x6'), pg_temp.tr('T7'))),
  'ok', '88. la oficina le enlaza el trabajo T7');
reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.tr('T7');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_clasificar(%L, %s, %L, null, %L)', '00000000-0000-0000-0000-000000100d03', pg_temp.xid('x6'), 'FACTURABLE', 'NORMAL'))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100d04', pg_temp.xid('x6'), 'RESUELTO'))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L)', '00000000-0000-0000-0000-000000100d05', pg_temp.xid('x6'), 'CERRADO')),
  'ok|ok|ok', '89. con T7 cerrado, la oficina clasifica, resuelve y cierra x6');
reset role;
select is((pg_temp.x('x6')).estado, 'CERRADO', '90. x6 queda CERRADO');

-- P1-1 · Negativa única del técnico: autorización antes que el estado; ajeno abierto, cerrado, anulado o inexistente,
-- y lo suyo cerrado o anulado, dan el mismo mensaje con causa y con añadir equipo.
create function pg_temp.negativas(p_ids bigint[], p_base int) returns text language plpgsql as $$
declare r text := ''; i int := 0; v bigint;
begin
  foreach v in array p_ids loop
    i := i + 1;
    r := r || pg_temp.intentar(format('select public.fn_expediente_causa(%L, %s, %L)',
           format('00000000-0000-0000-0000-000000%s', lpad((p_base + i)::text, 6, '0')), v, 'DESGASTE')) || '|'
           || pg_temp.intentar(format('select public.fn_expediente_equipo_anadir(%L, %s, p_descripcion => %L)',
           format('00000000-0000-0000-0000-000000%s', lpad((p_base + 50 + i)::text, 6, '0')), v, 'Bloque ficticio')) || '|';
  end loop;
  return r;
end $$;
grant execute on function pg_temp.negativas(bigint[], int) to authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000100a4');
set local role authenticated;
select is(pg_temp.negativas(array[pg_temp.xid('x5'), pg_temp.xid('x6'), pg_temp.xid('x4'), -1], 200100),
  repeat('No puedes modificar este expediente|', 8), '91. otro técnico: ajeno EN_CURSO, CERRADO, ANULADO o inexistente, la misma negativa');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000100a3');
set local role authenticated;
select is(pg_temp.negativas(array[pg_temp.xid('x2'), pg_temp.xid('x1'), pg_temp.xid('x6'), pg_temp.xid('x4'), -1], 200200),
  repeat('No puedes modificar este expediente|', 10), '92. el técnico: de la oficina abierto o anulado, suyo cerrado o anulado, o inexistente, la misma negativa');
select is(pg_temp.intentar(format('select public.fn_expediente_causa(%L, %s, %L)', '00000000-0000-0000-0000-000000200300', pg_temp.xid('x5'), 'INDETERMINADA')),
  'ok', '93. y en el suyo EN_CURSO sí anota la causa');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000100a4');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_expediente_desde_aviso(%L, %s)', '00000000-0000-0000-0000-000000200301', pg_temp.av('Aviso ficticio C')))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_desde_aviso(%L, %s)', '00000000-0000-0000-0000-000000200302', -1))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_reclamacion_trabajo_id => %s)', '00000000-0000-0000-0000-000000200303', pg_temp.ce('10'), 'Síntoma', pg_temp.tr('T1')))
       || '|' || pg_temp.intentar(format('select public.fn_expediente_crear(%L, %s, %L, p_reclamacion_trabajo_id => %s)', '00000000-0000-0000-0000-000000200304', pg_temp.ce('10'), 'Síntoma', -1)),
  'No puedes crear un expediente desde este aviso|No puedes crear un expediente desde este aviso|No puedes reclamar ese trabajo|No puedes reclamar ese trabajo',
  '94. avisos y trabajos reclamados: ajeno o inexistente, la misma negativa');
reset role;

-- P1-2 · Ningún trabajo ABIERTO en un expediente CERRADO, venga de donde venga la reapertura ---------------------------
select ok((select tgdeferrable and tginitdeferred from pg_trigger
            where tgrelid = 'public.trabajos'::regclass and tgname = 'trabajos_expediente_cerrado'),
  '95. el disparador trabajos_expediente_cerrado es diferido (mira el estado final de la transacción)');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('update public.trabajos set estado = %L, cerrado_en = null where id = %s; set constraints public.trabajos_expediente_cerrado immediate',
  'ABIERTO', pg_temp.tr('T7'))),
  format('El trabajo T-%s está en el expediente %s, que está cerrado: pide a Administración que reabra antes el expediente',
         lpad(pg_temp.tr('T7')::text, 5, '0'), (pg_temp.x('x6')).codigo),
  '96. la oficina no reabre directamente un trabajo de un expediente cerrado');
reset role;
select is((select estado from public.trabajos where id = pg_temp.tr('T7')), 'CERRADO', '97. y el trabajo sigue CERRADO');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
select is(pg_temp.intentar(format('update public.trabajos set estado = %L, cerrado_en = null where id = %s; '
                                  'update public.trabajos set estado = %L, cerrado_en = now() where id = %s; '
                                  'set constraints public.trabajos_expediente_cerrado immediate; set constraints public.trabajos_expediente_cerrado deferred',
  'ABIERTO', pg_temp.tr('T7'), 'CERRADO', pg_temp.tr('T7'))),
  'ok', '98. reabrir y volver a cerrar en la misma operación (como fn_conflicto_resolver) sí se admite');
select pg_temp.como('00000000-0000-0000-0000-0000000100a2');
select is(pg_temp.intentar(format('select public.fn_expediente_estado(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000200400', pg_temp.xid('x6'), 'EN_CURSO', 'Reapertura ficticia'))
       || '|' || pg_temp.intentar(format('update public.trabajos set estado = %L, cerrado_en = null where id = %s; set constraints public.trabajos_expediente_cerrado immediate; set constraints public.trabajos_expediente_cerrado deferred',
                                         'ABIERTO', pg_temp.tr('T7'))),
  'ok|ok', '99. reabierto el expediente por administración, el trabajo sí se reabre');
reset role;
select is(((pg_temp.x('x6')).estado, (select estado from public.trabajos where id = pg_temp.tr('T7'))), ('EN_CURSO'::text, 'ABIERTO'::text),
  '100. expediente EN_CURSO con su trabajo ABIERTO');

-- Cerrojo por clave (P1 del dictamen sobre 82216ed). pgTAP no abre dos sesiones: aquí se comprueba que TODAS las
-- funciones de expediente con clave toman el cerrojo de 20261215130000 antes de leer el reintento, que lo toman de verdad
-- y que el reintento secuencial devuelve el mismo expediente con un solo evento. La concurrencia real: E8-E9 del ensayo.
select is((select (count(*) filter (where strpos(p.prosrc, 'perform pg_advisory_xact_lock(hashtextextended(''sat-ko:'' || p_clave::text, 0));') between 1
                                         and strpos(p.prosrc, 'public.fn_dato_reintento(p_clave') - 1))::int || '/' || count(*)
             from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname like 'fn\_expediente\_%'
              and 'p_clave' = any(p.proargnames)),
  '9/9', '101. las 9 funciones de expediente con clave toman el cerrojo por clave ANTES de leer el reintento');
select ok(exists (select 1 from pg_locks l
                   where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.granted and l.objsubid = 1
                     and ((l.classid::bigint << 32) | l.objid::bigint)
                         = hashtextextended('sat-ko:' || '00000000-0000-0000-0000-000000100b10', 0)),
  '102. crear el expediente x1 tomó de verdad el cerrojo de su clave (sigue tomado hasta el final de la transacción)');
select pg_temp.como('00000000-0000-0000-0000-0000000100a1');
set local role authenticated;
insert into k values ('x1r', public.fn_expediente_crear('00000000-0000-0000-0000-000000100b10', pg_temp.ce('10'), 'Síntoma ficticio uno',
  p_equipos => jsonb_build_array(jsonb_build_object('equipo_id', pg_temp.eq('EXP-10-1')), jsonb_build_object('descripcion', 'Bloque ficticio', 'cantidad', 3)))::text);
reset role;
select is((pg_temp.xid('x1r'), (select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000100b10'),
           (select count(*)::int from public.expedientes_sat where sintoma = 'Síntoma ficticio uno')),
  (pg_temp.xid('x1'), 1, 1), '103. con el cerrojo, el reintento secuencial devuelve el mismo expediente, con un solo expediente y un solo evento');

select * from finish();
rollback;
