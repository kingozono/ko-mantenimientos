-- Encargo #299 · Editar avisos (oficina y administración). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000053a1'), ('00000000-0000-0000-0000-0000000053a2'),
  ('00000000-0000-0000-0000-0000000053a3'), ('00000000-0000-0000-0000-0000000053a4');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000053a1', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-0000000053a2', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-0000000053a3', 'Administración ficticia', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, n from public.clientes, (values ('01'), ('02'), ('03')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-' || numero || '-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros;
insert into public.servicios (plan_id, tipo, resultado, fecha)
select id, 'MANTENIMIENTO', 'REALIZADO', date '2026-10-01' from public.planes;

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
-- Fecha simulada fija (no current_date): el resultado no depende del día en que corra la prueba.
-- Los avisos se fechan antes de ella (abajo) y el último servicio (01/10/2026, 12 meses) deja el plan AL DÍA.
create function pg_temp.prio(p_plan text) returns text language sql as $$
  select coalesce(prioridad, '-') || ' ' || reclama::text from public.fn_vencimientos(date '2026-12-15') where plan_id = p_plan $$;
create function pg_temp.ed(p_clave text, p_aviso text, p_cambios text) returns text language sql as $$
  select pg_temp.intentar(format('select public.fn_aviso_editar(%L, %s, %L::jsonb)', p_clave, (select v from k where n = p_aviso), p_cambios)) $$;

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000053a1');
insert into k values ('inc', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000053b1', 'INCIDENCIA', '9001-01-01', null,
  'Persona ficticia', '000000000', 'Hace ruido')::text);
insert into k values ('rep', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000053b2', 'REPARACION', '9001-02-01', null,
  null, null, 'No enciende')::text);
insert into k values ('pre', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000053b3', 'PRESUPUESTO', null,
  (select id from public.centros where numero = '03'), null, null, 'Quiere precio')::text);
insert into k values ('cer', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000053b4', 'INCIDENCIA', '9001-03-01', null,
  null, null, 'Olor')::text);
select public.fn_aviso_cerrar('00000000-0000-0000-0000-0000000053b5', (select v from k where n = 'cer')::bigint, 'Revisado');
-- Recepción fija, anterior a la fecha simulada.
reset role;
update public.avisos set recibido_en = timestamptz '2026-12-10 10:00:00+01';
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000053a1');
insert into k values ('p1_sin_avisos', (select coalesce(prioridad, '-') || ' ' || reclama::text
  from public.fn_vencimientos(date '2026-12-15') v where v.plan_id = '9001-03-01'));
insert into k values ('p1_antes', pg_temp.prio('9001-01-01'));

-- ===== Textos =====
insert into k values ('t1', pg_temp.ed('00000000-0000-0000-0000-0000000053c1', 'inc', '{"quien_llama":" Otra persona ficticia ","telefono":"","descripcion":"Hace mucho ruido"}'));
insert into k values ('t1_otra', pg_temp.ed('00000000-0000-0000-0000-0000000053c1', 'inc', '{"quien_llama":" Otra persona ficticia ","telefono":"","descripcion":"Hace mucho ruido"}'));
insert into k values ('t1_clave', pg_temp.ed('00000000-0000-0000-0000-0000000053c1', 'inc', '{"descripcion":"Otra cosa"}'));
insert into k values ('t_vacia', pg_temp.ed('00000000-0000-0000-0000-0000000053c2', 'inc', '{"descripcion":"  "}'));
insert into k values ('t_res_abierto', pg_temp.ed('00000000-0000-0000-0000-0000000053c3', 'inc', '{"resolucion":"x"}'));
insert into k values ('t_campo', pg_temp.ed('00000000-0000-0000-0000-0000000053c4', 'inc', '{"estado":"CERRADO"}'));
insert into k values ('t_igual', pg_temp.ed('00000000-0000-0000-0000-0000000053c5', 'inc', '{"descripcion":"Hace mucho ruido"}'));

-- ===== Cerrado: textos y resolución sí; tipo y plan no =====
insert into k values ('c_res', pg_temp.ed('00000000-0000-0000-0000-0000000053d1', 'cer', '{"resolucion":"Revisado: era el filtro","descripcion":"Olor fuerte"}'));
insert into k values ('c_tipo', pg_temp.ed('00000000-0000-0000-0000-0000000053d2', 'cer', '{"tipo":"PEDIDO_MANTENIMIENTO"}'));

-- ===== Tipo y plan con el aviso abierto =====
insert into k values ('a_tipo', pg_temp.ed('00000000-0000-0000-0000-0000000053e1', 'inc', '{"tipo":"PEDIDO_MANTENIMIENTO"}'));
insert into k values ('p1_ped', pg_temp.prio('9001-01-01'));
insert into k values ('a_plan', pg_temp.ed('00000000-0000-0000-0000-0000000053e2', 'inc', '{"plan_id":"9001-02-01"}'));
insert into k values ('p1_tras_plan', pg_temp.prio('9001-01-01'));
insert into k values ('a_sin_plan', pg_temp.ed('00000000-0000-0000-0000-0000000053e3', 'inc', '{"plan_id":null}'));
insert into k values ('a_a_rep', pg_temp.ed('00000000-0000-0000-0000-0000000053e4', 'inc', '{"tipo":"REPARACION"}'));
insert into k values ('a_rep', pg_temp.ed('00000000-0000-0000-0000-0000000053e5', 'rep', '{"tipo":"INCIDENCIA"}'));
insert into k values ('a_rep_texto', pg_temp.ed('00000000-0000-0000-0000-0000000053e6', 'rep', '{"descripcion":"No enciende nunca"}'));
insert into k values ('a_pre_plan', pg_temp.ed('00000000-0000-0000-0000-0000000053e7', 'pre', '{"tipo":"INCIDENCIA","plan_id":"9001-03-01"}'));
insert into k values ('p3_inc', pg_temp.prio('9001-03-01'));
insert into k values ('a_mal_centro', pg_temp.ed('00000000-0000-0000-0000-0000000053e8', 'inc', format('{"plan_id":"9001-01-01","centro_id":%s}', (select id from public.centros where numero = '03'))));

-- ===== Administración también; el técnico no =====
select pg_temp.como('00000000-0000-0000-0000-0000000053a3');
insert into k values ('adm', pg_temp.ed('00000000-0000-0000-0000-0000000053f1', 'pre', '{"telefono":"000000001"}'));
select pg_temp.como('00000000-0000-0000-0000-0000000053a2');
insert into k values ('tec', pg_temp.ed('00000000-0000-0000-0000-0000000053f2', 'pre', '{"telefono":"000000002"}'));
insert into k values ('tec_update', pg_temp.intentar(format('update public.avisos set telefono = %L where id = %s', '1', (select v from k where n = 'pre'))));
select pg_temp.como('00000000-0000-0000-0000-0000000053a4');
insert into k values ('sin_perfil', pg_temp.ed('00000000-0000-0000-0000-0000000053f3', 'pre', '{"telefono":"000000003"}'));
reset role;

select is((select v from k where n = 't1'), 'ok', '1. oficina corrige quién llama, teléfono y descripción');
select is((select concat_ws('|', quien_llama, coalesce(telefono, '∅'), descripcion) from public.avisos where id = (select v from k where n = 'inc')::bigint),
  'Otra persona ficticia|∅|Hace mucho ruido', '2. se guarda recortado y el teléfono vacío queda sin dato');
select is((select v from k where n = 't1_otra'), 'ok', '3. reintento con la misma clave: no falla');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000053c1'), 1, '4. … y no duplica el evento');
select matches((select v from k where n = 't1_clave'), 'ya se usó con otros datos', '5. la misma clave con otros datos se rechaza');
select matches((select v from k where n = 't_vacia'), 'Falta la descripción', '6. la descripción no se deja vacía');
select matches((select v from k where n = 't_res_abierto'), 'solo se edita en un aviso cerrado', '7. resolución solo en cerrado');
select matches((select v from k where n = 't_campo'), 'no se edita: estado', '8. el estado no se edita (se cierra con su función)');
select matches((select v from k where n = 't_igual'), 'No hay cambios', '9. sin cambios reales no deja evento');
select is((select v from k where n = 'c_res'), 'ok', '10. en un cerrado se corrigen resolución y textos');
select matches((select v from k where n = 'c_tipo'), 'solo se cambian con el aviso abierto', '11. en un cerrado no cambia el tipo');
select is((select v from k where n = 'a_tipo') || ' ' || (select v from k where n = 'p1_antes') || ' → ' || (select v from k where n = 'p1_ped'),
  'ok P1 true → P1 false', '12. incidencia → pedido de mantenimiento: sigue P1 pero deja de reclamar');
select is((select v from k where n = 'a_plan') || ' ' || (select v from k where n = 'p1_tras_plan'), 'ok - false',
  '13. cambiar el plan retira el efecto del plan anterior');
select is((select centro_id from public.avisos where id = (select v from k where n = 'inc')::bigint),
  (select centro_id from public.planes where id = '9001-02-01'), '14. … y el centro pasa a ser el del plan nuevo');
select matches((select v from k where n = 'a_sin_plan'), 'necesitan el plan', '15. un pedido de mantenimiento sin plan no se admite');
select matches((select v from k where n = 'a_a_rep'), 'solo puede pasar a incidencia, pedido de mantenimiento o presupuesto', '16. no se convierte en reparación');
select matches((select v from k where n = 'a_rep'), 'Una reparación no cambia de tipo ni de plan', '17. una reparación no cambia de tipo');
select is((select v from k where n = 'a_rep_texto'), 'ok', '18. … pero sí su descripción');
select is((select v from k where n = 'a_pre_plan') || ' ' || (select v from k where n = 'p3_inc'), 'ok P1 true', '19. presupuesto → incidencia con plan: el plan reclama y P1');
select matches((select v from k where n = 'a_mal_centro'), 'no es de ese centro', '20. plan y centro tienen que cuadrar');
select is((select v from k where n = 'adm'), 'ok', '21. administración también edita');
select ok((select v from k where n = 'tec') ~ 'Solo oficina y administración editan avisos'
          and (select v from k where n = 'tec_update') ~ 'permission denied', '22. el técnico no edita, ni por la función ni directamente');
select matches((select v from k where n = 'sin_perfil'), 'sin perfil|Solo oficina', '23. sin perfil activo, tampoco');
select is((select (datos -> 'antes')::text || ' → ' || (datos -> 'despues')::text from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000053e1'),
  '{"tipo": "INCIDENCIA"} → {"tipo": "PEDIDO_MANTENIMIENTO"}', '24. el evento guarda antes y después solo de lo que cambió');

select ok((select count(*) = 4 and bool_and(recibido_en = timestamptz '2026-12-10 10:00:00+01') from public.avisos),
  '25. fixture: todos los avisos recibidos el 10/12/2026, antes de la fecha simulada');
select is((select v from k where n = 'p1_sin_avisos'), '- false',
  '26. fixture: con la fecha simulada fija, un plan sin avisos con efecto (solo cerrado o sin plan) está AL DÍA: sin prioridad ni reclamación');
select * from finish();
rollback;
