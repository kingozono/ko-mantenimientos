-- BD-13 · Catálogo de 13 tipos de trabajo, trabajos sin plan y «un solo mantenimiento abierto por plan» (opción A, 15/12/2026).
-- Solo datos ficticios (cliente 9001). Incluye pruebas de mutación: al final se rompe a propósito cada pieza (disparador, índice,
-- regla del catálogo, guardas de las funciones) y se comprueba que la prueba correspondiente lo detecta; todo se deshace con el rollback.
begin;
create extension if not exists pgtap with schema extensions;
select plan(96);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000080a0'), ('00000000-0000-0000-0000-0000000080a1'),
  ('00000000-0000-0000-0000-0000000080a2'), ('00000000-0000-0000-0000-0000000080a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000080a0', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000080a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000080a2', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000080a3', 'Técnico de baja', 'tecnico', false);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre)
select id, n, 'Centro ficticio ' || n from public.clientes, (values ('80'), ('81')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select v.p, c.id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros c
  join (values ('9001-80-01', '80'), ('9001-80-02', '80'), ('9001-81-01', '81')) v(p, n) on v.n = c.numero;
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, 'Generador ficticio', 'FIC-' || c.numero || '-' || n from public.centros c, generate_series(1, 2) n;

create temp table r (n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.como(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
-- Abre y devuelve 'ok:<id>' o 'error:<mensaje>' sin romper la transacción. centro: número del centro (o null).
create function pg_temp.abrir(k text, plan text, tipo text, centro text default null, autor text default '00000000-0000-0000-0000-0000000080a1')
returns text language plpgsql as $$
declare v bigint;
begin
  v := public.fn_trabajo_abrir(('00000000-0000-0000-0000-00000080' || k)::uuid, plan, tipo, 'SIN_CANTIDAD', null, null, '{}', autor::uuid, 'OFICINA',
         (select id from public.centros where numero = centro));
  return 'ok:' || v;
exception when others then
  return 'error:' || sqlerrm;
end $$;
grant execute on function pg_temp.abrir(text, text, text, text, text) to authenticated;
-- Cierra todos los abiertos entre llamadas.
create function pg_temp.cerrar_todo() returns void language sql as $$
  update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO' $$;

-- ===================== 1. Catálogo =====================
select set_eq($$ select codigo from public.trabajo_tipos $$,
  $$ values ('MTO'),('MTP'),('INC'),('DIA'),('REP'),('REM'),('PRE'),('INS'),('DES'),('EST'),('FAB'),('ALQ'),('INT') $$,
  '1. el catálogo tiene exactamente los 13 códigos aprobados');
select is((select string_agg(codigo, ',' order by orden) from public.trabajo_tipos), 'MTO,MTP,INC,DIA,REP,REM,PRE,INS,DES,EST,FAB,ALQ,INT',
  '2. y en el orden del paquete');
select set_eq($$ select codigo, tipo_valor from public.trabajo_tipos where codigo <> tipo_valor $$,
  $$ values ('MTO', 'MANTENIMIENTO'), ('REP', 'REPARACION') $$,
  '3. equivalencias de compatibilidad: MANTENIMIENTO = MTO y REPARACION = REP; el resto guarda su código');
select set_eq($$ select codigo, plan_regla, centro_regla from public.trabajo_tipos $$,
  $$ values ('MTO','OBLIGATORIO','OBLIGATORIO'), ('MTP','PROHIBIDO','OBLIGATORIO'), ('INC','OPCIONAL','OBLIGATORIO'),
            ('DIA','OPCIONAL','OBLIGATORIO'), ('REP','OPCIONAL','OBLIGATORIO'), ('REM','NO_REQUERIDO','OBLIGATORIO'),
            ('PRE','OPCIONAL','OBLIGATORIO'), ('INS','OPCIONAL','OBLIGATORIO'), ('DES','OPCIONAL','OBLIGATORIO'),
            ('EST','OPCIONAL','OBLIGATORIO'), ('FAB','PROHIBIDO','NO_REQUERIDO'), ('ALQ','NO_REQUERIDO','NO_REQUERIDO'),
            ('INT','PROHIBIDO','NO_REQUERIDO') $$,
  '4. reglas de plan y centro por tipo: las del paquete (MTO obligatorio; MTP, FAB e INT prohibido; REM y ALQ no requerido; resto opcional)');
select ok((select relrowsecurity from pg_class where oid = 'public.trabajo_tipos'::regclass), '5. el catálogo tiene RLS');
select ok(not has_table_privilege('anon', 'public.trabajo_tipos', 'select'), '6. anon no lee el catálogo');
select pg_temp.como('00000000-0000-0000-0000-0000000080a1');
set local role authenticated;
select is((select count(*)::int from public.trabajo_tipos), 13, '7. authenticated lee los 13 tipos');
select throws_ok($$ update public.trabajo_tipos set plan_regla = 'OPCIONAL' where codigo = 'MTO' $$, '42501', null, '8. authenticated no cambia las reglas');
reset role;

-- ===================== 2. Apertura de cada tipo (oficina) =====================
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
-- MTO
insert into r values ('mto', pg_temp.abrir('0001', '9001-80-01', 'MTO'));
insert into r values ('mto_sin_plan', pg_temp.abrir('0002', null, 'MTO', '80'));
-- MTP
insert into r values ('mtp', pg_temp.abrir('0003', null, 'MTP', '80'));
insert into r values ('mtp_con_plan', pg_temp.abrir('0004', '9001-80-02', 'MTP'));
insert into r values ('mtp_sin_centro', pg_temp.abrir('0005', null, 'MTP'));
-- REP / INC con plan y sin plan
insert into r values ('rep_plan', pg_temp.abrir('0006', '9001-80-01', 'REP'));
insert into r values ('rep_sin_plan', pg_temp.abrir('0007', null, 'REP', '81'));
insert into r values ('rep_sin_nada', pg_temp.abrir('0008', null, 'REP'));
insert into r values ('inc_sin_plan', pg_temp.abrir('0009', null, 'INC', '80'));
-- FAB / INT / ALQ
insert into r values ('fab', pg_temp.abrir('0010', null, 'FAB'));
insert into r values ('fab_plan', pg_temp.abrir('0011', '9001-80-01', 'FAB'));
insert into r values ('int', pg_temp.abrir('0012', null, 'INT'));
insert into r values ('int_plan', pg_temp.abrir('0013', '9001-80-01', 'INT'));
insert into r values ('alq', pg_temp.abrir('0014', null, 'ALQ'));
insert into r values ('alq_plan', pg_temp.abrir('0015', '9001-80-01', 'ALQ'));
-- REM
insert into r values ('rem_sin_plan', pg_temp.abrir('0016', null, 'REM', '81'));
insert into r values ('rem_plan', pg_temp.abrir('0017', '9001-81-01', 'REM'));
-- Compatibilidad de nombres y errores de tipo
insert into r values ('legado_mant', pg_temp.abrir('0018', '9001-81-01', 'MANTENIMIENTO'));
insert into r values ('legado_rep', pg_temp.abrir('0019', '9001-81-01', 'REPARACION'));
insert into r values ('minusculas', pg_temp.abrir('0020', '9001-80-02', ' rep '));
insert into r values ('tipo_raro', pg_temp.abrir('0021', '9001-80-01', 'XXX'));
insert into r values ('tipo_nulo', pg_temp.abrir('0022', '9001-80-01', null));
reset role;

select extensions.alike((select v from r where n = 'mto'), 'ok:%', '9. MTO con plan se abre');
select is((select t.tipo || '/' || t.plan_id || '/' || (t.centro_id = c.id)::text from public.trabajos t join public.centros c on c.numero = '80'
            where t.id = substr((select v from r where n = 'mto'), 4)::bigint),
  'MANTENIMIENTO/9001-80-01/true', '10. y guarda el valor histórico MANTENIMIENTO, su plan y el centro del plan');
select is((select v from r where n = 'mto_sin_plan'), 'error:El trabajo MTO necesita un plan', '11. MTO sin plan: rechazado');
select extensions.alike((select v from r where n = 'mtp'), 'ok:%', '12. MTP sin plan y con centro se abre');
select is((select v from r where n = 'mtp_con_plan'), 'error:El trabajo MTP no admite plan', '13. MTP con plan: rechazado (plan prohibido)');
select is((select v from r where n = 'mtp_sin_centro'), 'error:El trabajo MTP necesita un centro', '14. MTP sin centro: rechazado');
select extensions.alike((select v from r where n = 'rep_plan'), 'ok:%', '15. REP con plan se abre');
select is((select t.tipo || '/' || coalesce(t.plan_id, 'sin plan') from public.trabajos t where t.id = substr((select v from r where n = 'rep_sin_plan'), 4)::bigint),
  'REPARACION/sin plan', '16. REP sin plan (con centro) se abre: trabajos.plan_id admite vacío');
select is((select v from r where n = 'rep_sin_nada'), 'error:El trabajo REP necesita un centro', '17. REP sin plan ni centro: rechazado');
select extensions.alike((select v from r where n = 'inc_sin_plan'), 'ok:%', '18. INC sin plan y con centro se abre');
select is((select t.tipo || '/' || coalesce(t.centro_id::text, 'sin centro') from public.trabajos t where t.id = substr((select v from r where n = 'fab'), 4)::bigint),
  'FAB/sin centro', '19. FAB sin plan ni centro se abre (D13: sin cliente ni centro)');
select is((select v from r where n = 'fab_plan'), 'error:El trabajo FAB no admite plan', '20. FAB con plan: rechazado');
select extensions.alike((select v from r where n = 'int'), 'ok:%', '21. INT sin plan ni centro se abre');
select is((select v from r where n = 'int_plan'), 'error:El trabajo INT no admite plan', '22. INT con plan: rechazado');
select ok((select v from r where n = 'alq') like 'ok:%' and (select v from r where n = 'alq_plan') like 'ok:%', '23. ALQ se abre con y sin plan y sin centro (no requerido)');
select ok((select v from r where n = 'rem_sin_plan') like 'ok:%' and (select v from r where n = 'rem_plan') like 'ok:%', '24. REM se abre con y sin plan (no requerido)');
select is((select t.tipo from public.trabajos t where t.id = substr((select v from r where n = 'legado_mant'), 4)::bigint), 'MANTENIMIENTO', '25. el nombre histórico MANTENIMIENTO sigue valiendo');
select is((select t.tipo from public.trabajos t where t.id = substr((select v from r where n = 'legado_rep'), 4)::bigint), 'REPARACION', '26. y REPARACION');
select is((select t.tipo from public.trabajos t where t.id = substr((select v from r where n = 'minusculas'), 4)::bigint), 'REPARACION', '27. el código se acepta sin importar mayúsculas ni espacios y REP guarda REPARACION');
select is((select v from r where n = 'tipo_raro'), 'error:El tipo de trabajo XXX no existe', '28. un tipo que no existe tiene su propio mensaje');
select is((select v from r where n = 'tipo_nulo'), 'error:El tipo de trabajo (vacío) no existe', '29. un tipo vacío también');
select is((select count(*)::int from public.trabajos where tipo not in ('MANTENIMIENTO', 'REPARACION')), 8,
  '30. los tipos nuevos se guardan con su código (MTP, INC, FAB, INT, ALQ ×2, REM ×2)');

-- Tipo, plan y centro: coherencia
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('centro_ajeno', pg_temp.abrir('0030', '9001-80-01', 'REP', '81'));
insert into r values ('centro_igual', pg_temp.abrir('0031', '9001-81-01', 'INC', '81'));
insert into r values ('plan_inexistente', pg_temp.abrir('0032', '9001-99-99', 'REP'));
reset role;
select is((select v from r where n = 'centro_ajeno'), 'error:El centro indicado no es el del plan 9001-80-01', '31. centro distinto del plan: rechazado');
select extensions.alike((select v from r where n = 'centro_igual'), 'ok:%', '32. centro igual al del plan: vale');
select is((select v from r where n = 'plan_inexistente'), 'error:El plan 9001-99-99 no existe', '33. plan inexistente: mismo mensaje de siempre');

-- ===================== 3. Opción A: un solo mantenimiento abierto por plan =====================
select is((select indexdef from pg_indexes where indexname = 'trabajos_uno_abierto_idx'),
  'CREATE UNIQUE INDEX trabajos_uno_abierto_idx ON public.trabajos USING btree (plan_id) WHERE ((estado = ''ABIERTO''::text) AND (tipo = ''MANTENIMIENTO''::text))',
  '34. índice parcial solo del mantenimiento abierto, por plan');
select ok(not exists (select 1 from pg_indexes where indexname = 'trabajos_uno_abierto_idx' and indexdef like '%(plan_id, tipo)%'), '35. el índice antiguo (plan y tipo) ya no existe: el mismo nombre ahora es solo del mantenimiento');
select pg_temp.cerrar_todo();
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('a_mto1', pg_temp.abrir('0040', '9001-80-01', 'MTO'));
insert into r values ('a_mto2', pg_temp.abrir('0041', '9001-80-01', 'MTO'));
insert into r values ('a_rep1', pg_temp.abrir('0042', '9001-80-01', 'REP'));
insert into r values ('a_rep2', pg_temp.abrir('0043', '9001-80-01', 'REP'));
insert into r values ('a_inc', pg_temp.abrir('0044', '9001-80-01', 'INC'));
insert into r values ('a_dia', pg_temp.abrir('0045', '9001-80-01', 'DIA'));
insert into r values ('a_pre', pg_temp.abrir('0046', '9001-80-01', 'PRE'));
insert into r values ('a_mto_otro', pg_temp.abrir('0047', '9001-80-02', 'MTO'));
reset role;
select extensions.alike((select v from r where n = 'a_mto1'), 'ok:%', '36. primer MTO abierto del plan: vale');
select extensions.alike((select v from r where n = 'a_mto2'), 'error:%', '37. segundo MTO abierto del mismo plan: rechazado');
select is((select v from r where n = 'a_mto2'), 'error:Este plan ya tiene abierto un mantenimiento (trabajos_uno_abierto_idx)', '38. con mensaje propio en castellano y el nombre del índice que reconoce la app');
select ok((select v from r where n = 'a_rep1') like 'ok:%' and (select v from r where n = 'a_rep2') like 'ok:%'
          and (select v from r where n = 'a_rep1') <> (select v from r where n = 'a_rep2'), '39. dos REP abiertos en el mismo plan: dos trabajos (dos averías = dos T)');
select ok((select v from r where n = 'a_inc') like 'ok:%' and (select v from r where n = 'a_dia') like 'ok:%' and (select v from r where n = 'a_pre') like 'ok:%',
  '40. INC, DIA y PRE abiertos a la vez en el mismo plan');
select is((select count(*)::int from public.trabajos where plan_id = '9001-80-01' and estado = 'ABIERTO'), 6, '41. el plan tiene 6 trabajos abiertos (1 MTO, 2 REP, INC, DIA y PRE)');
select extensions.alike((select v from r where n = 'a_mto_otro'), 'ok:%', '42. otro plan puede tener su propio MTO abierto');
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = substr((select v from r where n = 'a_mto1'), 4)::bigint;
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('a_mto3', pg_temp.abrir('0048', '9001-80-01', 'MTO'));
reset role;
select extensions.alike((select v from r where n = 'a_mto3'), 'ok:%', '43. cerrado el MTO, se puede abrir otro');
select throws_ok($$ insert into public.trabajos (plan_id, tipo) values ('9001-80-02', 'MANTENIMIENTO') $$, '23505', null,
  '44. el insert directo de un segundo mantenimiento abierto también choca');
select lives_ok($$ insert into public.trabajos (plan_id, tipo) values ('9001-80-02', 'REPARACION'), ('9001-80-02', 'REPARACION') $$,
  '45. y el insert directo de dos reparaciones abiertas, no');
-- C-054 parte B: el rechazo sale con el código 23505 (la app lo reconoce) y no deja rastro que impida reintentar.
select throws_ok($$ select public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800049'::uuid, '9001-80-01', 'MTO', 'SIN_CANTIDAD', null, null, '{}',
    '00000000-0000-0000-0000-0000000080a1'::uuid, 'OFICINA') $$, '23505', 'Este plan ya tiene abierto un mantenimiento (trabajos_uno_abierto_idx)',
  '45b. el segundo MTO abierto por fn_trabajo_abrir sale con SQLSTATE 23505 y el mensaje propio');
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where plan_id = '9001-80-01' and tipo = 'MANTENIMIENTO' and estado = 'ABIERTO';
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('a_mto_reintento', pg_temp.abrir('0041', '9001-80-01', 'MTO'));
reset role;
select ok((select v from r where n = 'a_mto_reintento') like 'ok:%'
          and (select count(*) from public.trabajos where plan_id = '9001-80-01' and tipo = 'MANTENIMIENTO' and estado = 'ABIERTO') = 1,
  '45c. la clave rechazada (0041) se reintenta cuando el MTO se cierra: el rechazo no dejó evento, y queda un solo MTO abierto');

-- ===================== 4. Reintentos, roles y permisos de fn_trabajo_abrir =====================
select pg_temp.cerrar_todo();
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('rt1', pg_temp.abrir('0050', '9001-80-01', 'REP'));
insert into r values ('rt2', pg_temp.abrir('0050', '9001-80-01', 'REP'));
insert into r values ('rt_sinplan1', pg_temp.abrir('0051', null, 'INC', '80'));
insert into r values ('rt_sinplan2', pg_temp.abrir('0051', null, 'INC', '80'));
reset role;
select is((select v from r where n = 'rt2'), (select v from r where n = 'rt1'), '46. reintento con la misma clave: el mismo trabajo, sin duplicar');
select is((select v from r where n = 'rt_sinplan2'), (select v from r where n = 'rt_sinplan1'), '47. también en un trabajo sin plan');
select is((select count(*)::int from public.trabajos where id in (substr((select v from r where n = 'rt1'), 4)::bigint, substr((select v from r where n = 'rt_sinplan1'), 4)::bigint)), 2,
  '48. cada clave deja un solo trabajo');
select pg_temp.como('00000000-0000-0000-0000-0000000080a2'); set local role authenticated;
insert into r values ('otro_usuario', pg_temp.abrir('0050', '9001-80-01', 'REP', null, '00000000-0000-0000-0000-0000000080a2'));
insert into r values ('tecnico_abre', pg_temp.abrir('0052', null, 'INC', '80', '00000000-0000-0000-0000-0000000080a2'));
reset role;
select extensions.alike((select v from r where n = 'otro_usuario'), 'error:%ya se usó%', '49. la misma clave de otro usuario se rechaza (cerrojo por clave)');
select extensions.alike((select v from r where n = 'tecnico_abre'), 'ok:%', '50. el técnico abre un trabajo (como hasta ahora), también sin plan');
select pg_temp.como('00000000-0000-0000-0000-0000000080a3'); set local role authenticated;
insert into r values ('inactivo', pg_temp.abrir('0053', '9001-80-01', 'REP', null, '00000000-0000-0000-0000-0000000080a3'));
reset role;
select is((select v from r where n = 'inactivo'), 'error:Usuario sin perfil activo', '51. un usuario sin perfil activo no abre trabajos');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_abrir(uuid,text,text,text,integer,text,bigint[],uuid,text,bigint)', 'execute'), '52. anon no ejecuta fn_trabajo_abrir');
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_abrir(uuid,text,text,text,integer,text,bigint[],uuid,text,bigint)', 'execute'), '53. authenticated sí');
select is((select count(*)::int from pg_proc where proname = 'fn_trabajo_abrir'), 1, '54. una sola fn_trabajo_abrir (la de 9 parámetros se retiró: sin llamadas ambiguas)');
select is((select prosecdef and proconfig = array['search_path=""'] from pg_proc where proname = 'fn_trabajo_abrir'), true, '55. sigue siendo SECURITY DEFINER con search_path vacío');
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
select is(public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800060', '9001-80-01', 'REP', 'SIN_CANTIDAD') > 0, true,
  '56. las llamadas de 4 y 9 argumentos (fn_aviso_registrar, fn_pedidos_preparar, el móvil) siguen valiendo: p_centro_id es opcional');
reset role;
select is((select datos ->> 'codigo_tipo' || '/' || (datos ->> 'tipo') from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000800060'),
  'REP/REPARACION', '57. el evento guarda el código y el valor del tipo');

-- Matriz de equipos de la 150000 y equipos del centro (sin plan)
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
create function pg_temp.abrir_eq(k text, plan text, tipo text, centro text, eq text) returns text language plpgsql as $$
declare v bigint;
begin
  v := public.fn_trabajo_abrir(('00000000-0000-0000-0000-00000080' || k)::uuid, plan, tipo, 'IDENTIFICADOS', null, null,
         case when eq like '{%' then eq::bigint[] else array(select id from public.equipos where numero_serie = eq) end, null, 'OFICINA',
         (select id from public.centros where numero = centro));
  return 'ok:' || v;
exception when others then return 'error:' || sqlerrm; end $$;
insert into r values ('eq_centro', pg_temp.abrir_eq('0070', null, 'REP', '80', 'FIC-80-1'));
insert into r values ('eq_otro_centro', pg_temp.abrir_eq('0071', null, 'REP', '80', 'FIC-81-1'));
insert into r values ('eq_matriz', pg_temp.abrir_eq('0072', '9001-80-01', 'REP', null, '{{1,2},{3,4}}'));
insert into r values ('eq_sin_centro', pg_temp.abrir_eq('0073', null, 'FAB', null, 'FIC-80-1'));
reset role;
select extensions.alike((select v from r where n = 'eq_centro'), 'ok:%', '58. sin plan, un equipo del centro del trabajo se admite');
select is((select v from r where n = 'eq_otro_centro'), 'error:Hay equipos que no son del centro del trabajo', '59. sin plan, un equipo de otro centro se rechaza');
select is((select v from r where n = 'eq_matriz'), 'error:La lista de equipos tiene que ser una lista simple, no una matriz', '60. se conserva el rechazo de la lista multidimensional (150000)');
select is((select v from r where n = 'eq_sin_centro'), 'error:Hay equipos que no son del centro del trabajo', '61. un trabajo sin centro no admite equipos (pendiente de decisión para FAB e INT)');

-- ===================== 5. Disparador de reglas (INSERT/UPDATE directos de oficina) =====================
select pg_temp.cerrar_todo();
-- Como propietario: las reglas valen para cualquier insert, también el de oficina por la política (RLS no es lo que se prueba aquí).
select throws_ok($$ insert into public.trabajos (plan_id, tipo) values (null, 'MANTENIMIENTO') $$, 'P0001', 'El trabajo MTO necesita un plan', '62. insert directo: MTO sin plan, rechazado');
select throws_ok($$ insert into public.trabajos (plan_id, tipo) values ('9001-80-01', 'FAB') $$, 'P0001', 'El trabajo FAB no admite plan', '63. insert directo: FAB con plan, rechazado');
select throws_ok($$ insert into public.trabajos (plan_id, centro_id, tipo) select '9001-80-01', id, 'REPARACION' from public.centros where numero = '81' $$,
  'P0001', 'El centro del trabajo no es el del plan 9001-80-01', '64. insert directo: centro distinto del plan, rechazado');
select throws_ok($$ insert into public.trabajos (plan_id, tipo) values ('9001-80-01', 'NOEXISTE') $$, 'P0001', 'El tipo de trabajo NOEXISTE no existe', '65. insert directo: tipo fuera del catálogo, rechazado (y además hay clave foránea al catálogo)');
select lives_ok($$ insert into public.trabajos (plan_id, tipo) values ('9001-80-01', 'REPARACION') $$, '66. insert directo con plan sin centro: se rellena con el del plan');
select is((select centro_id = (select id from public.centros where numero = '80') from public.trabajos where plan_id = '9001-80-01' order by id desc limit 1), true,
  '67. y el centro queda el del plan');
select lives_ok($$ update public.trabajos set plan_id = null where id = (select max(id) from public.trabajos where plan_id = '9001-80-01') $$,
  '68. quitar el plan a una reparación (plan opcional) conservando su centro: vale');
insert into public.trabajos (plan_id, tipo) values ('9001-80-02', 'MANTENIMIENTO');
select throws_ok($$ update public.trabajos set plan_id = null where tipo = 'MANTENIMIENTO' and estado = 'ABIERTO' $$, 'P0001', 'El trabajo MTO necesita un plan',
  '69. pero un mantenimiento abierto no puede quedarse sin plan (update directo)');

-- ===================== 6. Reglas editables sin migración =====================
select pg_temp.cerrar_todo();
update public.trabajo_tipos set plan_regla = 'PROHIBIDO' where codigo = 'INC';
update public.trabajo_tipos set activo = false where codigo = 'DES';
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('regla_inc', pg_temp.abrir('0080', '9001-80-01', 'INC'));
insert into r values ('regla_des', pg_temp.abrir('0081', '9001-80-01', 'DES'));
reset role;
select is((select v from r where n = 'regla_inc'), 'error:El trabajo INC no admite plan', '70. cambiar plan_regla en el catálogo (UPDATE de datos) cambia la regla sin migración');
select is((select v from r where n = 'regla_des'), 'error:El tipo de trabajo DES no está habilitado', '71. un tipo desactivado en el catálogo no se abre');
update public.trabajo_tipos set plan_regla = 'OPCIONAL' where codigo = 'INC';
update public.trabajo_tipos set activo = true where codigo = 'DES';
-- Cambiar una regla no revalida lo antiguo: un trabajo existente se cierra aunque ya no cumpla la regla nueva.
insert into public.trabajos (plan_id, tipo) values ('9001-80-01', 'INC');
update public.trabajo_tipos set plan_regla = 'PROHIBIDO' where codigo = 'INC';
select lives_ok($$ update public.trabajos set estado = 'CERRADO', cerrado_en = now() where tipo = 'INC' and plan_id = '9001-80-01' $$,
  '72. cerrar un trabajo existente no revalida las reglas (solo se validan al crear o al cambiar tipo, plan o centro)');
update public.trabajo_tipos set plan_regla = 'OPCIONAL' where codigo = 'INC';

-- ===================== 7. Funciones repasadas =====================
select pg_temp.cerrar_todo();
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('f_inc', pg_temp.abrir('0090', '9001-80-01', 'INC'));
insert into r values ('f_rep_sin_plan', pg_temp.abrir('0091', null, 'REP', '80'));
insert into r values ('f_rep_plan', pg_temp.abrir('0092', '9001-81-01', 'REP'));
reset role;
create temp table vb as select plan_id, vencimiento, estado, prioridad from public.v_vencimientos where plan_id like '9001-8%';
grant select on vb to authenticated;

-- 7.1 Resultado
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
select throws_ok(format($$ select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-000000800100', %s, date '2026-12-15', true, null, null, null, 'OFICINA') $$,
    substr((select v from r where n = 'f_inc'), 4)),
  'P0001', 'El registro del resultado de un trabajo de tipo INC aún no está habilitado', '73. un INC no simula guardar un resultado: error explícito');
select lives_ok(format($$ select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-000000800101', %s, date '2026-12-15', true, null, null, null, 'OFICINA') $$,
    substr((select v from r where n = 'f_rep_sin_plan'), 4)), '74. una reparación sin plan registra su resultado');
reset role;
select is((select s.tipo || '/' || s.resultado || '/' || coalesce(s.plan_id, 'sin plan') from public.servicios s where s.trabajo_id = substr((select v from r where n = 'f_rep_sin_plan'), 4)::bigint),
  'REPARACION/REALIZADO/sin plan', '75. y el servicio queda sin plan');
select set_eq($$ select plan_id, vencimiento, estado, prioridad from public.v_vencimientos where plan_id like '9001-8%' $$, $$ select * from vb $$,
  '76. los vencimientos de los planes no cambian (un servicio sin plan no renueva nada)');
select throws_ok($$ insert into public.servicios (plan_id, tipo, resultado, fecha) values (null, 'MANTENIMIENTO', 'REALIZADO', date '2026-12-15') $$, '23514', null,
  '77. un servicio de mantenimiento sigue exigiendo plan');

-- 7.2 Pedidos
select throws_ok(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-15') $$, substr((select v from r where n = 'f_rep_sin_plan'), 4)),
  'P0001', format('El trabajo %s no lleva pedido: solo los de mantenimiento y reparación con plan (el pedido sin plan está pendiente de decisión)', substr((select v from r where n = 'f_rep_sin_plan'), 4)),
  '78. un trabajo sin plan no lleva pedido (antes el join con planes lo descartaba en silencio)');
select throws_ok(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-15') $$, substr((select v from r where n = 'f_inc'), 4)),
  'P0001', null, '79. un INC con plan tampoco lleva pedido');
select extensions.alike(public.fn_pedidos_contenido(array[substr((select v from r where n = 'f_rep_plan'), 4)::bigint], date '2026-12-15'), '%Reparación equipos de ozono%',
  '80. una reparación con plan sigue llevando su pedido de siempre');

-- 7.3 Identificar un equipo en un trabajo sin plan (bloque por cantidad)
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('f_bloque', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800110', null, 'REP', 'CANTIDAD', 2, null, '{}', null, 'OFICINA',
  (select id from public.centros where numero = '80'))::text);
insert into r values ('f_ident', public.fn_trabajo_identificar('00000000-0000-0000-0000-000000800111', (select v from r where n = 'f_bloque')::bigint,
  'Generador ficticio', 'FIC-80-9', null, 'OFICINA')::text);
insert into r values ('f_sin_centro', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800112', null, 'FAB', 'CANTIDAD', 1, null, '{}', null, 'OFICINA')::text);
create function pg_temp.ident_sin_centro() returns text language plpgsql as $$
begin
  perform public.fn_trabajo_identificar('00000000-0000-0000-0000-000000800113', (select v from r where n = 'f_sin_centro')::bigint, 'Generador ficticio', 'FIC-80-8', null, 'OFICINA');
  return 'ok';
exception when others then return sqlerrm; end $$;
insert into r values ('f_ident_fab', pg_temp.ident_sin_centro());
reset role;
select is((select e.centro_id = (select id from public.centros where numero = '80') from public.equipos e where e.numero_serie = 'FIC-80-9'), true,
  '81. identificar en un trabajo sin plan da de alta el equipo en el centro del trabajo');
select is((select count(*)::int from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id where e.numero_serie = 'FIC-80-9'), 0,
  '82. y sin plan no se crea ningún vínculo en plan_equipos');
select is((select v from r where n = 'f_ident_fab'), 'El trabajo no tiene centro: no se pueden identificar equipos', '83. un trabajo sin centro no identifica equipos: error explícito');

-- 7.4 Equipos que se pueden recoger y vista de situación
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
select is((select count(*)::int from public.fn_equipos_para_recogida((select v from r where n = 'f_bloque')::bigint)), 2,
  '84. un trabajo sin plan ofrece para recoger los equipos de su centro que aún no están en el trabajo (2 de 3)');
select is((select v.centro from public.v_equipos_situacion v where v.trabajo_id = (select v from r where n = 'f_bloque')::bigint and v.equipo_id is null),
  'Centro ficticio 80', '85. la fila por cantidad de un trabajo sin plan lleva el centro del trabajo en la vista de equipos');
reset role;

-- 7.5 Enlazar la visita de la ruta con el trabajo: con varias averías abiertas en el plan no se adivina cuál es
select pg_temp.cerrar_todo();
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
insert into r values ('p_r1', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800120', '9001-80-02', 'REP', 'CANTIDAD', 1, null, '{}', null, 'OFICINA')::text);
insert into r values ('p_r2', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800121', '9001-80-02', 'REP', 'CANTIDAD', 1, null, '{}', null, 'OFICINA')::text);
insert into r values ('p_unico', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800122', '9001-81-01', 'REP', 'CANTIDAD', 1, null, '{}', null, 'OFICINA')::text);
reset role;
insert into public.salidas (fecha, tecnico_id, estado) values (current_date, '00000000-0000-0000-0000-0000000080a2', 'CONFIRMADA');
insert into public.paradas (salida_id, plan_id, orden, accion)
select max(id), v.p, v.o, 'RECOGIDA' from public.salidas, (values ('9001-80-02', 1), ('9001-81-01', 2)) v(p, o) group by v.p, v.o;
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000800123', (select v from r where n = 'p_r1')::bigint, current_date, null, 'OFICINA');
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000800124', (select v from r where n = 'p_unico')::bigint, current_date, null, 'OFICINA');
reset role;
select is((select trabajo_id from public.paradas where plan_id = '9001-80-02'), null,
  '86. dos reparaciones abiertas en el plan: la visita sin trabajo no se enlaza por coincidencia con ninguna (no se adivina la avería)');
select is((select trabajo_id from public.paradas where plan_id = '9001-81-01'), (select v from r where n = 'p_unico')::bigint,
  '87. con un único trabajo abierto en el plan, la visita se enlaza como siempre');

-- 7.6 Aplicar un conflicto sobre un trabajo cerrado: solo el mantenimiento choca con «otro abierto del mismo plan»
select pg_temp.cerrar_todo();
create temp table k (n text primary key, v bigint);
insert into k select 'rep_cerrado', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800130', '9001-80-01', 'REP', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a2');
insert into k select 'mto_cerrado', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800131', '9001-80-02', 'MTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a2');
update public.trabajos set estado = 'CERRADO', cerrado_en = now(), cerrado_por = '00000000-0000-0000-0000-0000000080a0' where id in (select v from k);
-- Después de cerrarlos, el plan abre otro del mismo tipo.
select public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800132', '9001-80-01', 'REP', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a2');
select public.fn_trabajo_abrir('00000000-0000-0000-0000-000000800133', '9001-80-02', 'MTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a2');
insert into k select 'c_rep', (public.fn_movil_enviar('00000000-0000-0000-0000-000000800140', 'trabajo_registrar_resultado',
  jsonb_build_object('trabajo_id', (select v from k where n = 'rep_cerrado'), 'fecha', '2026-12-15', 'completo', true),
  now() - interval '1 hour', '00000000-0000-0000-0000-0000000080a2') ->> 'conflicto_id')::bigint;
insert into k select 'c_mto', (public.fn_movil_enviar('00000000-0000-0000-0000-000000800141', 'trabajo_registrar_resultado',
  jsonb_build_object('trabajo_id', (select v from k where n = 'mto_cerrado'), 'fecha', '2026-12-15', 'completo', true),
  now() - interval '1 hour', '00000000-0000-0000-0000-0000000080a2') ->> 'conflicto_id')::bigint;
select lives_ok($$ select public.fn_conflicto_resolver('00000000-0000-0000-0000-000000800142', (select v from k where n = 'c_rep'), 'APLICAR', 'El resultado es correcto', '00000000-0000-0000-0000-0000000080a0') $$,
  '88. aplicar un conflicto sobre una reparación cerrada vale aunque el plan tenga otra reparación abierta (ya no hay «un abierto por plan y tipo»)');
select is((select estado from public.trabajos where id = (select v from k where n = 'rep_cerrado')), 'CERRADO', '89. y la reparación vuelve a quedar cerrada');
select throws_ok($$ select public.fn_conflicto_resolver('00000000-0000-0000-0000-000000800143', (select v from k where n = 'c_mto'), 'APLICAR', 'El resultado es correcto', '00000000-0000-0000-0000-0000000080a0') $$,
  'P0001', 'Hay otro trabajo abierto del mismo plan y tipo: no se puede aplicar sobre el cerrado', '90. con un mantenimiento cerrado y otro abierto en el plan, sigue rechazándose');

-- ===================== 8. Pruebas de mutación: cada pieza rota a propósito se nota =====================
-- M1 · sin el disparador, un MTO sin plan se colaría (lo detectan las pruebas 62, 63 y 64).
alter table public.trabajos disable trigger trabajos_reglas_tipo;
select lives_ok($$ insert into public.trabajos (plan_id, tipo) values (null, 'MANTENIMIENTO') $$, '91. MUTACIÓN 1: sin el disparador de reglas, un MTO sin plan se cuela (la prueba 62 lo detecta)');
delete from public.trabajos where plan_id is null and tipo = 'MANTENIMIENTO';
alter table public.trabajos enable trigger trabajos_reglas_tipo;
-- M2 · con el índice antiguo (plan y tipo) dos reparaciones abiertas del mismo plan chocarían (lo detectan las pruebas 39 y 45).
create unique index m2_antiguo on public.trabajos (plan_id, tipo) where estado = 'ABIERTO';
select throws_ok($$ insert into public.trabajos (plan_id, tipo) values ('9001-80-01', 'REPARACION') $$, '23505', null,
  '92. MUTACIÓN 2: con el índice antiguo (plan y tipo) la segunda reparación abierta choca (la prueba 45 lo detecta)');
drop index public.m2_antiguo;
-- M3 · si FAB admitiera plan en el catálogo, se abriría con plan (lo detecta la prueba 20).
update public.trabajo_tipos set plan_regla = 'OPCIONAL' where codigo = 'FAB';
select pg_temp.como('00000000-0000-0000-0000-0000000080a1'); set local role authenticated;
select extensions.alike(pg_temp.abrir('0200', '9001-80-01', 'FAB'), 'ok:%', '93. MUTACIÓN 3: con la regla del catálogo cambiada, FAB con plan se abre (la prueba 20 lo detecta)');
reset role;
update public.trabajo_tipos set plan_regla = 'PROHIBIDO' where codigo = 'FAB';
select is(pg_temp.abrir('0201', '9001-80-01', 'FAB'), 'error:El trabajo FAB no admite plan', '94. y restituida la regla, vuelve a rechazarse');

select * from finish();
rollback;
