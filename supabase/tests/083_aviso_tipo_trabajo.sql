-- BD-15 · Al registrar un aviso se elige el tipo de trabajo que se abre (15/12/2026). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000083a1'), ('00000000-0000-0000-0000-0000000083a2'), ('00000000-0000-0000-0000-0000000083a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000083a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000083a2', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000083a3', 'Administración ficticia', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('87'), ('88')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-' || c.numero || '-01', c.id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros c where c.numero in ('87', '88');

create temp table r (n text primary key, v text);
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000083' || lpad(n::text, 4, '0'))::uuid $$;
-- Registra un aviso como oficina (o como el autor indicado) y devuelve su id o el error.
create function pg_temp.aviso(k int, tipo text, plan text, centro text, trabajo text default null, tecnico text default null,
                              autor text default '00000000-0000-0000-0000-0000000083a1') returns text language plpgsql as $$
declare v bigint;
begin
  v := public.fn_aviso_registrar(pg_temp.k(k), tipo, plan, (select id from public.centros where numero = centro), 'Persona ficticia', null,
                                 'Descripción ficticia ' || k, autor::uuid, 'OFICINA', tecnico::uuid, trabajo);
  return v::text;
exception when others then return 'error:' || sqlerrm; end $$;

-- ===================== 1. Firma y permisos =====================
select ok(exists (select 1 from pg_proc where proname = 'fn_aviso_registrar' and pronargs = 11), '1. fn_aviso_registrar tiene 11 parámetros');
select ok(not exists (select 1 from pg_proc where proname = 'fn_aviso_registrar' and pronargs = 10), '2. la firma de 10 parámetros ya no existe');
select ok(not has_function_privilege('anon', 'public.fn_aviso_registrar(uuid,text,text,bigint,text,text,text,uuid,text,uuid,text)', 'execute'), '3. anon no registra avisos');
select ok(has_function_privilege('authenticated', 'public.fn_aviso_registrar(uuid,text,text,bigint,text,text,text,uuid,text,uuid,text)', 'execute'), '4. authenticated sí (la función comprueba el rol)');
select ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where proname = 'fn_aviso_registrar'), '5. SECURITY DEFINER con search_path vacío');

-- ===================== 2. Sin elegir: todo como antes =====================
insert into r values ('inc', pg_temp.aviso(1, 'INCIDENCIA', '9001-87-01', '87')), ('rep', pg_temp.aviso(2, 'REPARACION', '9001-87-01', '87')),
                     ('ped', pg_temp.aviso(3, 'PEDIDO_MANTENIMIENTO', '9001-88-01', '88'));
select is((select count(*)::int from public.eventos where tipo = 'aviso_registrar' and registro_id = (select v from r where n = 'inc') and datos ->> 'trabajo_id' is not null), 0, '6. una incidencia sin elegir tipo no abre trabajo (si ya hay uno, se engancha: prueba 117)');
select is((select t.tipo from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'rep')), 'REPARACION', '7. una reparación sin elegir abre REP, enlazada al aviso');
select is((select trabajo_id from public.avisos where id = (select v::bigint from r where n = 'ped')), null, '8. un pedido de mantenimiento sin elegir tampoco abre trabajo');

-- ===================== 3. Eligiendo =====================
insert into r values ('ped_mto', pg_temp.aviso(10, 'PEDIDO_MANTENIMIENTO', '9001-87-01', '87', 'MTO')), ('inc_dia', pg_temp.aviso(11, 'INCIDENCIA', '9001-87-01', '87', 'DIA')),
                     ('inc_rem', pg_temp.aviso(12, 'INCIDENCIA', '9001-88-01', '88', 'REM')), ('rep_inc', pg_temp.aviso(13, 'REPARACION', '9001-88-01', '88', 'INC'));
select is((select t.tipo from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'ped_mto')), 'MANTENIMIENTO', '9. pedido de mantenimiento eligiendo MTO: abre un mantenimiento');
select is((select t.tipo from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'inc_dia')), 'DIA', '10. incidencia eligiendo DIA: abre un diagnóstico');
select is((select t.tipo from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'inc_rem')), 'REM', '11. incidencia eligiendo REM: abre una asistencia remota');
select is((select t.tipo from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'rep_inc')), 'INC', '12. un aviso de reparación puede abrir otro tipo si se elige (INC en vez de REP)');
select is((select t.plan_id from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'ped_mto')), '9001-87-01', '13. el trabajo es del plan del aviso');
select is((select (e.datos ->> 'tipo_trabajo') from public.eventos e where e.clave_operacion = pg_temp.k(10)), 'MTO', '14. el evento del aviso guarda el tipo de trabajo elegido');
insert into r values ('pre_centro', pg_temp.aviso(14, 'PRESUPUESTO', null, '88', 'PRE'));
select is((select t.tipo || '|' || coalesce(t.plan_id, 'sin plan') from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'pre_centro')), 'PRE|sin plan', '15. un presupuesto de un centro sin plan abre PRE sin plan (el trabajo lleva el centro)');
select is((select t.centro_id from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'pre_centro')), (select id from public.centros where numero = '88'), '16. con el centro del aviso');
-- el valor guardado también vale
insert into r values ('rep_valor', pg_temp.aviso(15, 'REPARACION', '9001-88-01', '88', 'reparacion'));
select is((select t.tipo from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'rep_valor')), 'REPARACION', '17. el tipo elegido se acepta por su código o por su valor, sin importar mayúsculas');

-- ===================== 4. Rechazos =====================
select is(pg_temp.aviso(20, 'INCIDENCIA', '9001-87-01', '87', 'XYZ'), 'error:El tipo de trabajo XYZ no existe', '18. un tipo de trabajo que no existe se rechaza');
select is(pg_temp.aviso(21, 'PEDIDO_MANTENIMIENTO', '9001-87-01', '87', 'MTO'), 'error:Este plan ya tiene abierto un mantenimiento (trabajos_uno_abierto_idx)', '19. un segundo MTO abierto en el plan se rechaza con el mensaje propio');
select is((select count(*)::int from public.avisos where descripcion = 'Descripción ficticia 21') + (select count(*)::int from public.eventos where clave_operacion = pg_temp.k(21)), 0, '20. y no deja aviso ni evento');
select is(pg_temp.aviso(22, 'INCIDENCIA', '9001-87-01', '87', 'FAB'), 'error:El trabajo FAB no admite plan', '21. las reglas del catálogo se aplican: una fabricación no admite plan');
update public.trabajo_tipos set activo = false where codigo = 'ALQ';
select is(pg_temp.aviso(23, 'PRESUPUESTO', null, '88', 'ALQ'), 'error:El tipo de trabajo ALQ no está habilitado', '22. un tipo desactivado no se puede elegir');
update public.trabajo_tipos set activo = true where codigo = 'ALQ';
select is(pg_temp.aviso(24, 'INCIDENCIA', '9001-87-01', '87', 'MTO', null, '00000000-0000-0000-0000-0000000083a2'), 'error:Solo oficina y administración registran avisos', '23. el técnico no registra avisos');
select ok(pg_temp.aviso(25, 'REPARACION', null, '87', 'REP') not like 'error:%', '24. un aviso de reparación puede ir sin plan (01/01/2027)');

-- ===================== 5. Técnico elegido =====================
select is(pg_temp.aviso(30, 'INCIDENCIA', '9001-88-01', '88', null, '00000000-0000-0000-0000-0000000083a2'), 'error:Solo una reparación abre trabajo: no se elige técnico', '25. sin trabajo que abrir no se elige técnico (igual que antes)');
insert into r values ('inc_tec', pg_temp.aviso(31, 'INCIDENCIA', '9001-88-01', '88', 'DIA', '00000000-0000-0000-0000-0000000083a2'));
select is((select t.tecnico_id::text from public.avisos a join public.trabajos t on t.id = a.trabajo_id where a.id = (select v::bigint from r where n = 'inc_tec')), '00000000-0000-0000-0000-0000000083a2', '26. eligiendo un tipo de trabajo sí se elige técnico');

-- ===================== 6. Reintentos =====================
insert into r values ('reint', pg_temp.aviso(10, 'PEDIDO_MANTENIMIENTO', '9001-87-01', '87', 'MTO'));
select is((select v from r where n = 'reint'), (select v from r where n = 'ped_mto'), '27. el mismo aviso con la misma clave devuelve el mismo aviso');
select is((select count(*)::int from public.trabajos where plan_id = '9001-87-01' and tipo = 'MANTENIMIENTO'), 1, '28. y sigue habiendo un solo mantenimiento');
select ok(pg_temp.aviso(10, 'PEDIDO_MANTENIMIENTO', '9001-87-01', '87', 'DIA') like 'error:%', '29. la misma clave con otro tipo de trabajo elegido no se acepta como el mismo aviso');

-- ===================== 7. Editar =====================
select ok(pg_temp.intenta(format($$ select public.fn_aviso_editar(%L, %s, '{"tipo": "INCIDENCIA"}'::jsonb, '00000000-0000-0000-0000-0000000083a1') $$, pg_temp.k(40), (select v from r where n = 'ped_mto')))
          like 'error:Una reparación no cambia de tipo ni de plan%', '30. un aviso que ya abrió un trabajo no cambia de tipo');
insert into r values ('ped_sin', pg_temp.aviso(41, 'PEDIDO_MANTENIMIENTO', '9001-88-01', '88'));
select is(pg_temp.intenta(format($$ select public.fn_aviso_editar(%L, %s, '{"tipo": "INCIDENCIA"}'::jsonb, '00000000-0000-0000-0000-0000000083a1') $$, pg_temp.k(42), (select v from r where n = 'ped_sin'))), 'ok', '31. uno que no abrió trabajo sí (como antes)');
select is((select tipo from public.avisos where id = (select v::bigint from r where n = 'ped_sin')), 'INCIDENCIA', '32. y cambia');
select is((select count(*)::int from public.trabajos where plan_id = '9001-88-01' and tipo = 'MANTENIMIENTO'), 0, '33. el aviso de pedido sin elegir tipo no abrió ningún mantenimiento');

select * from finish();
rollback;
