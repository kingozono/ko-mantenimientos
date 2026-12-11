-- Encargo #306 · Técnico habitual y predeterminado. Solo usuarios y datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000054a1'), ('00000000-0000-0000-0000-0000000054a2'),
  ('00000000-0000-0000-0000-0000000054a3'), ('00000000-0000-0000-0000-0000000054a4'), ('00000000-0000-0000-0000-0000000054a5');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000054a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000054a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000054a3', 'Técnico ficticio A', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000054a4', 'Técnico ficticio B', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000054a5', 'Técnico ficticio inactivo', 'tecnico', false);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-' || lpad(n::text, 2, '0'), c.id, 12 from public.centros c cross join generate_series(1, 9) n;
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-' || (10 + n), c.id, 12 from public.centros c cross join generate_series(1, 6) n;

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.abrir(p_clave text, p_plan text) returns bigint language sql as $$
  select public.fn_trabajo_abrir(p_clave::uuid, p_plan, 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', null, 'OFICINA') $$;
create function pg_temp.tec(p_trabajo text) returns text language sql security definer as $$
  select coalesce(right(t.tecnico_id::text, 2), '-') || ' ' || coalesce(t.tecnico_origen, '-')
  from public.trabajos t where t.id = (select v from k where n = p_trabajo)::bigint $$;
create function pg_temp.tecp(p_plan text) returns text language sql security definer as $$
  select coalesce(right(t.tecnico_id::text, 2), '-') || ' ' || coalesce(t.tecnico_origen, '-')
  from public.trabajos t where t.plan_id = p_plan and t.estado = 'ABIERTO' $$;
create function pg_temp.pedido(p_plan text, p_tecnico text default null) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('plan_id', p_plan, 'lineas', jsonb_build_array(
    jsonb_build_object('referencia', 'ART-1', 'descripcion', 'Mantenimiento ficticio', 'cantidad_centesimas', 100, 'pvp_centimos', 1000)))
    || case when p_tecnico is null then '{}'::jsonb else jsonb_build_object('tecnico_id', p_tecnico) end) $$;
create function pg_temp.ofi() returns void language sql as $$ select pg_temp.como('00000000-0000-0000-0000-0000000054a1') $$;
create function pg_temp.adm() returns void language sql as $$ select pg_temp.como('00000000-0000-0000-0000-0000000054a2') $$;

set local role authenticated;

-- ===== Dos técnicos activos y nada configurado: sin técnico (como hasta ahora) =====
select pg_temp.ofi();
insert into k values ('w1', pg_temp.abrir('00000000-0000-0000-0000-000000054b01', '9001-01-01')::text);
insert into k values ('prev_ninguno', (select coalesce(tecnico_id::text, '') || origen from public.fn_tecnico_para_plan('9001-01-09')));
insert into k values ('ofi_pred', pg_temp.intentar($$ select public.fn_ajuste_tecnico_predeterminado('00000000-0000-0000-0000-000000054c01', '00000000-0000-0000-0000-0000000054a4') $$));
insert into k values ('ofi_update', pg_temp.intentar($$ update public.ajustes_empresa set tecnico_predeterminado_id = '00000000-0000-0000-0000-0000000054a4' $$));

-- ===== Administración fija el predeterminado (técnico B) =====
select pg_temp.adm();
insert into k values ('adm_pred_inactivo', pg_temp.intentar($$ select public.fn_ajuste_tecnico_predeterminado('00000000-0000-0000-0000-000000054c02', '00000000-0000-0000-0000-0000000054a5') $$));
insert into k values ('adm_pred', pg_temp.intentar($$ select public.fn_ajuste_tecnico_predeterminado('00000000-0000-0000-0000-000000054c03', '00000000-0000-0000-0000-0000000054a4') $$));
insert into k values ('adm_pred_reintento', pg_temp.intentar($$ select public.fn_ajuste_tecnico_predeterminado('00000000-0000-0000-0000-000000054c03', '00000000-0000-0000-0000-0000000054a4') $$));
select pg_temp.ofi();
insert into k values ('w2', pg_temp.abrir('00000000-0000-0000-0000-000000054b02', '9001-01-02')::text);

-- ===== Técnico habitual del plan 03 = técnico A (oficina) =====
insert into k values ('hab', pg_temp.intentar($$ select public.fn_plan_tecnico_habitual('00000000-0000-0000-0000-000000054c04', '9001-01-03', '00000000-0000-0000-0000-0000000054a3') $$));
insert into k values ('hab_igual', pg_temp.intentar($$ select public.fn_plan_tecnico_habitual('00000000-0000-0000-0000-000000054c05', '9001-01-03', '00000000-0000-0000-0000-0000000054a3') $$));
insert into k values ('w3', pg_temp.abrir('00000000-0000-0000-0000-000000054b03', '9001-01-03')::text);
insert into k values ('prev_hab', (select right(tecnico_id::text, 2) || ' ' || origen from public.fn_tecnico_para_plan('9001-01-03')));

-- ===== El técnico B abre un trabajo del plan 03 (habitual A): queda suyo =====
select pg_temp.como('00000000-0000-0000-0000-0000000054a4');
insert into k values ('tec_hab', pg_temp.intentar($$ select public.fn_plan_tecnico_habitual('00000000-0000-0000-0000-000000054c06', '9001-01-04', '00000000-0000-0000-0000-0000000054a4') $$));
insert into k values ('tec_asig', pg_temp.intentar(format('select public.fn_trabajo_asignar(%L, %s, %L)', '00000000-0000-0000-0000-000000054c07', (select v from k where n = 'w1'), '00000000-0000-0000-0000-0000000054a4')));
reset role;
insert into public.planes (id, centro_id, periodicidad_meses, tecnico_habitual_id)
select '9001-01-10', c.id, 12, '00000000-0000-0000-0000-0000000054a3' from public.centros c;
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000054a4');
insert into k values ('w4', pg_temp.abrir('00000000-0000-0000-0000-000000054b04', '9001-01-10')::text);

-- ===== Asignar un trabajo abierto sin técnico (w1) =====
select pg_temp.ofi();
insert into k values ('asig_inactivo', pg_temp.intentar(format('select public.fn_trabajo_asignar(%L, %s, %L)', '00000000-0000-0000-0000-000000054c08', (select v from k where n = 'w1'), '00000000-0000-0000-0000-0000000054a5')));
insert into k values ('asig', pg_temp.intentar(format('select public.fn_trabajo_asignar(%L, %s, %L)', '00000000-0000-0000-0000-000000054c09', (select v from k where n = 'w1'), '00000000-0000-0000-0000-0000000054a3')));
insert into k values ('asig_otra_vez', pg_temp.intentar(format('select public.fn_trabajo_asignar(%L, %s, %L)', '00000000-0000-0000-0000-000000054c10', (select v from k where n = 'w1'), '00000000-0000-0000-0000-0000000054a4')));

-- ===== Habitual que deja de estar activo: se usa el predeterminado =====
reset role;
update public.usuarios set activo = false where id = '00000000-0000-0000-0000-0000000054a3';
set local role authenticated;
select pg_temp.ofi();
insert into k values ('w5', pg_temp.abrir('00000000-0000-0000-0000-000000054b05', '9001-01-05')::text);
reset role;
update public.planes set tecnico_habitual_id = '00000000-0000-0000-0000-0000000054a3' where id = '9001-01-06';
set local role authenticated;
select pg_temp.ofi();
insert into k values ('w6', pg_temp.abrir('00000000-0000-0000-0000-000000054b06', '9001-01-06')::text);

-- ===== Un único técnico activo y sin predeterminado: ese, sin configurar nada =====
select pg_temp.adm();
insert into k values ('quitar_pred', pg_temp.intentar($$ select public.fn_ajuste_tecnico_predeterminado('00000000-0000-0000-0000-000000054c11', null) $$));
select pg_temp.ofi();
insert into k values ('w7', pg_temp.abrir('00000000-0000-0000-0000-000000054b07', '9001-01-07')::text);

-- ===== P1 sobre 5d30a64 · la previsión, solo para quien ve la ficha del plan (oficina y administración) =====
reset role;
update public.usuarios set activo = true where id = '00000000-0000-0000-0000-0000000054a3';   -- dos técnicos activos otra vez
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000054a6');                   -- sin perfil
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000054a4');
insert into k values ('prev_tec', pg_temp.intentar($$ select public.fn_tecnico_para_plan('9001-01-11') $$));
select pg_temp.como('00000000-0000-0000-0000-0000000054a6');
insert into k values ('prev_sin', pg_temp.intentar($$ select public.fn_tecnico_para_plan('9001-01-11') $$));
select pg_temp.ofi();
insert into k values ('prev_ofi', pg_temp.intentar($$ select public.fn_tecnico_para_plan('9001-01-11') $$));

-- ===== Elección explícita al abrir: Pedidos y aviso de reparación =====
insert into k values ('ped_inactivo', pg_temp.intentar($$ select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-000000054d01',
  pg_temp.pedido('9001-01-11', '00000000-0000-0000-0000-0000000054a5'), date '2026-12-11') $$));
insert into k values ('ped_elegido', pg_temp.intentar($$ select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-000000054d02',
  pg_temp.pedido('9001-01-12', '00000000-0000-0000-0000-0000000054a3'), date '2026-12-11') $$));
insert into k values ('rep_elegido', pg_temp.intentar($$ select public.fn_aviso_registrar('00000000-0000-0000-0000-000000054d03', 'REPARACION',
  '9001-01-13', null, null, null, 'No enciende', null, 'OFICINA', '00000000-0000-0000-0000-0000000054a3') $$));
insert into k values ('inc_tecnico', pg_temp.intentar($$ select public.fn_aviso_registrar('00000000-0000-0000-0000-000000054d04', 'INCIDENCIA',
  '9001-01-14', null, null, null, 'Hace ruido', null, 'OFICINA', '00000000-0000-0000-0000-0000000054a3') $$));
-- Sin elegir y con UN solo técnico activo: automático, por los dos caminos.
reset role;
update public.usuarios set activo = false where id = '00000000-0000-0000-0000-0000000054a3';
set local role authenticated;
select pg_temp.ofi();
insert into k values ('ped_auto', pg_temp.intentar($$ select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-000000054d05',
  pg_temp.pedido('9001-01-15'), date '2026-12-11') $$));
insert into k values ('rep_auto', pg_temp.intentar($$ select public.fn_aviso_registrar('00000000-0000-0000-0000-000000054d06', 'REPARACION',
  '9001-01-16', null, null, null, 'No enciende') $$));
reset role;

select is((select v from k where n = 'prev_ninguno'), 'NINGUNO', '1. dos técnicos activos y nada configurado: el plan no tiene técnico propuesto (w1 queda sin técnico)');
select is((select v from k where n = 'ofi_pred'), 'Solo administración cambia el técnico predeterminado', '2. la oficina no cambia el predeterminado');
select ok((select v from k where n = 'ofi_update') ~ 'permission denied', '3. ni directamente en la tabla');
select is((select v from k where n = 'adm_pred_inactivo'), 'Elige un técnico activo', '4. un técnico inactivo no puede ser el predeterminado');
select is((select v from k where n = 'adm_pred') || '/' || (select v from k where n = 'adm_pred_reintento'), 'ok/ok', '5. administración lo fija; un reintento con la misma clave no falla');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000054c03'), 1, '6. … y deja un solo evento');
select is((select datos ->> 'despues' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000054c03'),
  '00000000-0000-0000-0000-0000000054a4', '7. el evento guarda el después (y el antes, nulo)');
select is(pg_temp.tec('w2'), 'a4 PREDETERMINADO', '8. trabajo nuevo de la oficina: el predeterminado');
select is((select v from k where n = 'hab'), 'ok', '9. la oficina fija el técnico habitual de un plan');
select is((select v from k where n = 'hab_igual'), 'No hay cambios', '10. el mismo habitual otra vez: sin cambios');
select is(pg_temp.tec('w3'), 'a3 HABITUAL', '11. trabajo nuevo de ese plan: el habitual, antes que el predeterminado');
select is((select v from k where n = 'prev_hab'), 'a3 HABITUAL', '12. la app puede saber antes a quién se asignará y por qué');
select is((select v from k where n = 'tec_hab'), 'Solo oficina y administración cambian el técnico habitual', '13. el técnico no cambia el habitual');
select is((select v from k where n = 'tec_asig'), 'Solo oficina y administración asignan trabajos', '14. el técnico no asigna trabajos');
select is(pg_temp.tec('w4'), 'a4 PROPIO', '15. lo que abre el propio técnico es suyo, aunque el plan tenga otro habitual');
select is((select v from k where n = 'asig_inactivo'), 'Elige un técnico activo', '16. no se asigna a un técnico inactivo');
select is(pg_temp.tec('w1'), 'a3 ASIGNADO', '17. un trabajo abierto sin técnico se asigna a mano (origen ASIGNADO)');
select is((select v from k where n = 'asig_otra_vez'), 'El trabajo ya tiene técnico: no se reasigna desde aquí', '18. uno con técnico no se reasigna');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_asignar'), 1, '19. la asignación deja su evento');
select is(pg_temp.tec('w5'), 'a4 PREDETERMINADO', '20. plan sin habitual: el predeterminado');
select is(pg_temp.tec('w6'), 'a4 PREDETERMINADO', '21. habitual inactivo: se usa el predeterminado');
select is((select v from k where n = 'quitar_pred'), 'ok', '22. administración quita el predeterminado');
select is(pg_temp.tec('w7'), 'a4 UNICO_ACTIVO', '23. un único técnico activo y sin predeterminado: ese, sin configurar nada');
select is(pg_temp.tec('w2') || ' / ' || pg_temp.tec('w3'), 'a4 PREDETERMINADO / a3 HABITUAL',
  '24. nada retroactivo: quitar el predeterminado o desactivar al habitual no cambia los trabajos ya abiertos (y w1 seguía sin técnico hasta asignarlo, prueba 17)');

select is((select v from k where n = 'prev_tec'), 'Solo oficina y administración consultan el técnico previsto', '25. el técnico no consulta la previsión');
select is((select v from k where n = 'prev_sin'), 'Solo oficina y administración consultan el técnico previsto', '26. sin perfil activo, tampoco');
select is((select v from k where n = 'prev_ofi'), 'ok', '27. la oficina sí (la asignación automática no depende de esto: pruebas 8, 11 y 23)');
select is((select v from k where n = 'ped_inactivo') || ' / ' || coalesce(pg_temp.tecp('9001-01-11'), 'ningún trabajo'), 'Elige un técnico activo / ningún trabajo',
  '28. Pedidos con un técnico inactivo: se rechaza y no abre nada') ;
select is(pg_temp.tecp('9001-01-12'), 'a3 ELEGIDO', '29. Pedidos con técnico elegido: manda sobre la regla automática');
select is(pg_temp.tecp('9001-01-13'), 'a3 ELEGIDO', '30. aviso de reparación con técnico elegido');
select is((select v from k where n = 'inc_tecnico'), 'Solo una reparación abre trabajo: no se elige técnico', '31. una incidencia no lleva técnico');
select is(pg_temp.tecp('9001-01-15'), 'a4 UNICO_ACTIVO', '32. Pedidos sin elegir, con un único técnico activo: ese, automático');
select is(pg_temp.tecp('9001-01-16'), 'a4 UNICO_ACTIVO', '33. aviso de reparación sin elegir, con un único técnico activo: ese, automático');

select * from finish();
rollback;
