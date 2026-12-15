-- A-3 v2 · Catálogo de 13 tipos de trabajo (05_DECISIONES_20261215-1100): reglas por tipo, restricciones y fn_trabajo_abrir guiada por el
-- catálogo. Hoy solo se abren MTO y REP con plan; los otros 11 tipos y el trabajo sin plan existen pero están cerrados. Para probar sus reglas
-- se abren SOLO dentro de esta transacción (termina en ROLLBACK). Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(66);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000080a1'), ('00000000-0000-0000-0000-0000000080a2'), ('00000000-0000-0000-0000-0000000080a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000080a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000080a2', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000080a3', 'Administración ficticia', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '80', 'Centro ficticio 80' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-80-0' || n, c.id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros c, generate_series(1, 3) n where c.numero = '80';
create temp table ids as select (select id from public.clientes where codigo_erp = '9001') as cliente, (select id from public.centros where numero = '80') as centro;
grant select on ids to authenticated;

-- Intenta una inserción directa y devuelve OK o el mensaje (sin abortar la transacción).
create function pg_temp.ins(p_tipo text, p_plan text, p_cliente bigint, p_centro bigint) returns text language plpgsql as $$
begin
  insert into public.trabajos (plan_id, tipo, donde_se_hace, cliente_id, centro_id) values (p_plan, p_tipo, 'TALLER', p_cliente, p_centro);
  return 'OK';
exception when others then return sqlerrm;
end $$;
-- Resultado de las 4 variantes (con plan · sin plan con cliente · sin plan con centro · sin plan ni cliente ni centro) como OK/NO.
create function pg_temp.matriz(p_tipo text) returns text language sql as $$
  select concat_ws(',',
    case when pg_temp.ins(p_tipo, '9001-80-01', null, null) = 'OK' then 'OK' else 'NO' end,
    case when pg_temp.ins(p_tipo, null, (select cliente from ids), null) = 'OK' then 'OK' else 'NO' end,
    case when pg_temp.ins(p_tipo, null, null, (select centro from ids)) = 'OK' then 'OK' else 'NO' end,
    case when pg_temp.ins(p_tipo, null, null, null) = 'OK' then 'OK' else 'NO' end) $$;
create function pg_temp.abre(p_args text) returns text language plpgsql as $$
declare v text;
begin execute 'select public.fn_trabajo_abrir(' || p_args || ')::text' into v; return 'ok:' || v;
exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.k(n int) returns text language sql as $$ select quote_literal('00000000-0000-0000-0000-000000080' || lpad(n::text, 3, '0')) || '::uuid' $$;

-- ===== A. El catálogo =====
select is((select string_agg(codigo, ',' order by orden) from public.tipos_trabajo), 'MTO,MTP,INC,DIA,REP,REM,PRE,EST,INS,DES,FAB,ALQ,INT',
  'A1. los 13 tipos, con su código estable y en el orden del catálogo');
select is((select string_agg(codigo || '=' || tipo, ',' order by orden) from public.tipos_trabajo where codigo in ('MTO', 'REP')), 'MTO=MANTENIMIENTO,REP=REPARACION',
  'A2. MANTENIMIENTO y REPARACION de siempre son MTO y REP (no se renombra ningún dato)');
select is((select string_agg(codigo, ',' order by orden) from public.tipos_trabajo where plan_regla = 'OBLIGATORIO'), 'MTO', 'A3. plan obligatorio: solo MTO');
select is((select string_agg(codigo, ',' order by orden) from public.tipos_trabajo where plan_regla = 'PROHIBIDO'), 'MTP,FAB,INT', 'A4. plan prohibido: MTP, FAB e INT');
select is((select string_agg(codigo, ',' order by orden) from public.tipos_trabajo where plan_regla = 'NO_REQUERIDO'), 'REM,ALQ', 'A5. plan no requerido: REM y ALQ');
select is((select string_agg(codigo, ',' order by orden) from public.tipos_trabajo where plan_regla = 'OPCIONAL'), 'INC,DIA,REP,PRE,EST,INS,DES', 'A6. plan opcional: el resto');
select is((select string_agg(codigo, ',' order by orden) from public.tipos_trabajo where destino_regla = 'NO_REQUERIDO'), 'FAB,INT', 'A7. cliente y centro no requeridos: FAB e INT');
select is((select string_agg(codigo, ',' order by orden) from public.tipos_trabajo where destino_regla = 'SEGUN_ACTUACION'), 'ALQ', 'A8. cliente y centro según la actuación: ALQ');
select is((select count(*)::int from public.tipos_trabajo where destino_regla = 'OBLIGATORIO'), 10, 'A9. cliente y centro obligatorios en los otros 10');
select is((select string_agg(codigo, ',' order by orden) from public.tipos_trabajo where alta_habilitada), 'MTO,REP', 'A10. hoy solo se pueden abrir MTO y REP');
select is((select count(*)::int from public.tipos_trabajo where alta_sin_plan_habilitada), 0, 'A11. ningún tipo se puede abrir todavía sin plan');
select ok((select bool_and(nullif(btrim(motivo_pendiente), '') is not null) from public.tipos_trabajo where not alta_habilitada), 'A12. cada tipo cerrado dice qué falta');
select ok(exists (select 1 from pg_class c where c.oid = 'public.tipos_trabajo'::regclass and c.relrowsecurity), 'A13. RLS activado en tipos_trabajo');
select ok(not has_table_privilege('anon', 'public.tipos_trabajo', 'select') and has_table_privilege('authenticated', 'public.tipos_trabajo', 'select')
      and not has_table_privilege('authenticated', 'public.tipos_trabajo', 'insert') and not has_table_privilege('authenticated', 'public.tipos_trabajo', 'update'),
  'A14. anon no lee el catálogo; authenticated solo lo lee');
select throws_ok($$ update public.tipos_trabajo set alta_habilitada = false, motivo_pendiente = null where codigo = 'MTO' $$, '23514', null,
  'A15. un tipo cerrado sin decir qué falta se rechaza');
select throws_ok($$ update public.tipos_trabajo set alta_sin_plan_habilitada = true where codigo = 'FAB' $$, '23514', null,
  'A16. un tipo con plan prohibido no tiene «alta sin plan» propia (es su única forma)');
select is((select count(*)::int from pg_constraint where conrelid = 'public.trabajos'::regclass and conname in ('trabajos_tipo_fkey', 'trabajos_destino_coherente')), 2,
  'A17. trabajos: el tipo apunta al catálogo y cliente/centro son coherentes');
select is((select count(*)::int from pg_constraint where conrelid = 'public.trabajos'::regclass and conname = 'trabajos_tipo_check'), 0, 'A18. la lista cerrada de dos tipos ya no está');
select is((select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'trabajos' and column_name = 'plan_id'), 'YES', 'A19. trabajos.plan_id admite vacío');
select ok((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'trabajos_uno_abierto_idx') like '%(plan_id, tipo)%WHERE%ABIERTO%',
  'A20. «un abierto por plan y tipo» sigue como estaba');

-- ===== B. Reglas del catálogo en la inserción (también la directa) =====
select is(pg_temp.ins('MANTENIMIENTO', null, (select cliente from ids), null), 'Mantenimiento (MTO) exige un plan', 'B1. MTO sin plan se rechaza');
select is(pg_temp.ins('XXX', '9001-80-01', null, null), 'Tipo de trabajo no válido: XXX', 'B2. un tipo que no existe se dice en español');
select is(pg_temp.ins('MANTENIMIENTO', '9001-80-01', null, (select centro from ids)), 'Un trabajo con plan no lleva cliente ni centro: salen del plan', 'B3. con plan no se repite el centro');
select is(pg_temp.ins('REPARACION', null, (select cliente from ids), (select centro from ids)), 'Indica el cliente o el centro, no los dos (el centro ya dice el cliente)', 'B4. cliente y centro a la vez se rechazan');
select is(pg_temp.ins('REPARACION', null, null, null), 'Reparación (REP) sin plan necesita el cliente o el centro', 'B5. sin plan y sin cliente ni centro se rechaza donde es obligatorio');
select is(pg_temp.ins('MTP', null, (select cliente from ids), null), 'El tipo Mantenimiento puntual (MTP) aún no se puede abrir: Pendiente: cierre sin servicio, pedidos sin plan, tarifas (MTP) y equipos sin plan',
  'B6. un tipo cerrado se rechaza con lo que falta');
select is(pg_temp.ins('REPARACION', null, null, (select centro from ids)), 'El tipo Reparación (REP) aún no se puede abrir sin plan: Sin plan pendiente: cierre sin servicio, pedidos con T-xxxxx y equipos sin plan',
  'B7. REP sin plan sigue cerrado');
select is(pg_temp.ins('MANTENIMIENTO', '9001-80-01', null, null) || '|' || pg_temp.ins('REPARACION', '9001-80-02', null, null), 'OK|OK', 'B8. lo de siempre (MTO y REP con plan) se inserta igual');

-- Se abren los 11 tipos nuevos y el trabajo sin plan SOLO dentro de esta transacción, para probar las reglas de cada uno.
update public.tipos_trabajo set alta_habilitada = true, alta_sin_plan_habilitada = (plan_regla in ('OPCIONAL', 'NO_REQUERIDO')) where not alta_habilitada or codigo = 'REP';
delete from public.trabajos;
select is(pg_temp.matriz('MANTENIMIENTO'), 'OK,NO,NO,NO', 'C1. MTO: plan obligatorio');
select is(pg_temp.matriz('MTP'), 'NO,OK,OK,NO', 'C2. MTP: plan prohibido, cliente o centro obligatorio');
select is(pg_temp.matriz('INC') || '|' || pg_temp.matriz('DIA') || '|' || pg_temp.matriz('PRE') || '|' || pg_temp.matriz('EST'), 'OK,OK,OK,NO|OK,OK,OK,NO|OK,OK,OK,NO|OK,OK,OK,NO',
  'C3. INC, DIA, PRE y EST: plan opcional, cliente o centro obligatorio sin plan');
select is(pg_temp.matriz('REPARACION') || '|' || pg_temp.matriz('INS') || '|' || pg_temp.matriz('DES'), 'OK,OK,OK,NO|OK,OK,OK,NO|OK,OK,OK,NO', 'C4. REP, INS y DES: igual');
select is(pg_temp.matriz('REM'), 'OK,OK,OK,NO', 'C5. REM: plan no requerido, cliente o centro obligatorio');
select is(pg_temp.matriz('FAB') || '|' || pg_temp.matriz('INT'), 'NO,OK,OK,OK|NO,OK,OK,OK', 'C6. FAB e INT: plan prohibido y sin inventar cliente (ni cliente ni centro es válido)');
select is(pg_temp.matriz('ALQ'), 'OK,OK,OK,OK', 'C7. ALQ: plan no requerido; cliente o centro según la actuación (hoy sin exigirlo)');
select is(pg_temp.matriz('REM') = pg_temp.matriz('INC'), true, 'C8. el servidor trata igual «opcional» y «no requerido» (cambia la pantalla, no la base)');
delete from public.trabajos;

-- ===== D. fn_trabajo_abrir guiada por el catálogo =====
create temp table res (n int primary key, v text);
insert into res select 1, pg_temp.abre(pg_temp.k(1) || ', ''9001-80-01'', ''MANTENIMIENTO'', ''CANTIDAD'', 2, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1''');
select is((select v from res where n = 1), 'ok:' || (select max(id) from public.trabajos), 'D1. abre un MANTENIMIENTO con plan, como siempre');
select is((select tipo || '|' || plan_id || '|' || coalesce(cliente_id::text, '-') || '|' || coalesce(centro_id::text, '-') from public.trabajos order by id desc limit 1), 'MANTENIMIENTO|9001-80-01|-|-', 'D2. con plan no guarda cliente ni centro');
select is((select datos ->> 'tipo' || '|' || (datos ->> 'codigo') from public.eventos where tipo = 'trabajo_abrir' order by id desc limit 1), 'MANTENIMIENTO|MTO', 'D3. el evento guarda el tipo y su código');
insert into res select 4, pg_temp.abre(pg_temp.k(1) || ', ''9001-80-01'', ''MANTENIMIENTO'', ''CANTIDAD'', 2, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1''');
select is((select v from res where n = 4), (select v from res where n = 1), 'D4. el reintento con la misma clave devuelve el mismo trabajo');
insert into res select 5, pg_temp.abre(pg_temp.k(2) || ', ''9001-80-02'', ''REP'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1''');
select is((select v from res where n = 5), 'ok:' || (select max(id) from public.trabajos), 'D5. acepta el tipo por su código (REP)');
select is((select tipo from public.trabajos order by id desc limit 1), 'REPARACION', 'D6. y guarda el valor de siempre (REPARACION)');
select is(pg_temp.abre(pg_temp.k(3) || ', ''9001-80-03'', ''XXX'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1'''), 'error:Tipo de trabajo no válido: XXX', 'D7. un tipo que no existe');
select is(pg_temp.abre(pg_temp.k(4) || ', null, ''MANTENIMIENTO'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1'''), 'error:Mantenimiento (MTO) exige un plan', 'D8. MTO sin plan, en español');

-- Con los tipos nuevos abiertos (solo en esta transacción):
update public.tipos_trabajo set alta_habilitada = true, alta_sin_plan_habilitada = (plan_regla in ('OPCIONAL', 'NO_REQUERIDO')) where not alta_habilitada or codigo = 'REP';
insert into res select 9, pg_temp.abre(pg_temp.k(5) || ', null, ''MTP'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1'', ''OFICINA'', null, ' || (select cliente from ids) || ', ''TALLER''');
select is((select v from res where n = 9), 'ok:' || (select max(id) from public.trabajos), 'D9. MTP sin plan con cliente: lo abre oficina');
select is((select plan_id is null and cliente_id is not null and centro_id is null and donde_se_hace = 'TALLER' from public.trabajos order by id desc limit 1), true, 'D10. guarda el cliente y dónde se hace, sin plan');
insert into res select 11, pg_temp.abre(pg_temp.k(6) || ', null, ''INT'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a3''');
select is((select v from res where n = 11), 'ok:' || (select max(id) from public.trabajos), 'D11. INT sin plan, sin cliente ni centro y sin decir dónde: lo abre administración (el taller por defecto)');
select is((select tipo || '|' || donde_se_hace || '|' || coalesce(cliente_id::text, '-') from public.trabajos order by id desc limit 1), 'INT|TALLER|-', 'D12. INT queda en el taller y sin cliente inventado');
select is(pg_temp.abre(pg_temp.k(7) || ', null, ''MTP'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1'', ''OFICINA'', null, ' || (select cliente from ids)),
  'error:Indica dónde se hace el trabajo: TALLER o CENTRO', 'D13. sin plan y sin dónde por defecto hay que decirlo');
select is(pg_temp.abre(pg_temp.k(8) || ', null, ''MTP'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1'', ''OFICINA'', 987654321, null, ''TALLER'''),
  'error:El centro 987654321 no existe', 'D14. un centro que no existe');
select is(pg_temp.abre(pg_temp.k(9) || ', null, ''MTP'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1'', ''OFICINA'', null, 987654321, ''TALLER'''),
  'error:El cliente 987654321 no existe', 'D15. un cliente que no existe');
select is(pg_temp.abre(pg_temp.k(10) || ', null, ''MTP'', ''IDENTIFICADOS'', null, null, ''{1}'', ''00000000-0000-0000-0000-0000000080a1'', ''OFICINA'', null, ' || (select cliente from ids) || ', ''TALLER'''),
  'error:Un trabajo sin plan ni centro no lleva equipos identificados', 'D16. con solo cliente no hay equipos identificados');
select is(pg_temp.abre(pg_temp.k(11) || ', ''9001-80-03'', ''PRE'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a1'', ''OFICINA'', null, ' || (select cliente from ids)),
  'error:Un trabajo con plan no lleva cliente ni centro: salen del plan', 'D17. con plan no se pasa cliente');
select is(pg_temp.abre(pg_temp.k(12) || ', null, ''MTP'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a2'', ''MOVIL'', null, ' || (select cliente from ids) || ', ''TALLER'''),
  'error:Solo oficina y administración abren este tipo de trabajo o un trabajo sin plan', 'D18. el técnico no abre un tipo de oficina ni uno sin plan (tampoco por la cola del móvil)');
insert into res select 19, pg_temp.abre(pg_temp.k(13) || ', ''9001-80-03'', ''MANTENIMIENTO'', ''SIN_CANTIDAD'', null, null, ''{}'', ''00000000-0000-0000-0000-0000000080a2'', ''MOVIL''');
select is((select v from res where n = 19), 'ok:' || (select max(id) from public.trabajos), 'D19. el técnico sigue abriendo un MANTENIMIENTO con plan (como siempre)');
select throws_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-80-03', 'MANTENIMIENTO', 'TALLER') $$, '23505', null,
  'D20. «un abierto por plan y tipo» sigue: un segundo MANTENIMIENTO abierto en el mismo plan se rechaza');
select is(pg_temp.ins('MTP', null, (select cliente from ids), null) || '|' || pg_temp.ins('MTP', null, (select cliente from ids), null), 'OK|OK', 'D21. varios sin plan del mismo cliente no chocan (no hay clave de plan)');

-- ===== E. Cambiar el tipo de un trabajo que ya existe =====
select throws_ok($$ update public.trabajos set tipo = 'REPARACION' where id = (select max(id) from public.trabajos where tipo = 'MANTENIMIENTO') $$, 'P0001',
  'Cambiar el tipo de un trabajo que ya existe está pendiente de decisión (transiciones del catálogo)', 'E1. el cambio de tipo sigue pendiente (INC→DIA→PRE→REP)');
select throws_ok($$ update public.trabajos set plan_id = null where id = (select max(id) from public.trabajos where tipo = 'MANTENIMIENTO') $$, 'P0001',
  'Mantenimiento (MTO) exige un plan', 'E2. quitarle el plan a un MTO se rechaza');
select lives_ok($$ update public.trabajos set notas = 'ficticia' where id = (select max(id) from public.trabajos where tipo = 'MANTENIMIENTO') $$, 'E3. cambiar otra cosa de un trabajo no se toca');

-- ===== F. Permisos de las funciones =====
select ok(not has_function_privilege('anon', 'public.fn_trabajo_abrir(uuid,text,text,text,integer,text,bigint[],uuid,text,bigint,bigint,text)', 'execute')
      and has_function_privilege('authenticated', 'public.fn_trabajo_abrir(uuid,text,text,text,integer,text,bigint[],uuid,text,bigint,bigint,text)', 'execute'),
  'F1. fn_trabajo_abrir: anon no, authenticated sí');
select ok(not has_function_privilege('authenticated', 'public.fn_trabajo_reglas_tipo(text,text,bigint,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public.fn_trabajo_validar_tipo()', 'execute')
      and not has_function_privilege('anon', 'public.fn_trabajo_alta_motivo(public.tipos_trabajo,text)', 'execute'), 'F2. las ayudas del catálogo son internas');
select is((select count(*)::int from pg_proc where proname = 'fn_trabajo_abrir'), 1, 'F3. solo queda la firma de 12 argumentos (la de 9 se sustituye)');
select is((select count(*)::int from public.servicios), 0, 'F4. los trabajos nuevos no dejan servicios ni tocan vencimientos');
select is((select count(*)::int from public.v_vencimientos where plan_id = '9001-80-01'), 1, 'F5. el plan sigue saliendo una sola vez en vencimientos');
-- Lo que sigue pendiente, documentado: un trabajo sin servicio no se puede cerrar todavía.
select throws_ok(format($$ select public.fn_trabajo_cerrar(%s, %s, null, '00000000-0000-0000-0000-0000000080a1', 'OFICINA') $$, pg_temp.k(14),
  (select max(id) from public.trabajos where plan_id is null)), 'P0001', null, 'F6. (pendiente) un trabajo sin plan no se puede cerrar todavía');

select * from finish();
rollback;
