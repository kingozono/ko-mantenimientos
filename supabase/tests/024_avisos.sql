-- Encargo #113 · Avisos (llamadas recibidas). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000024a1'), ('00000000-0000-0000-0000-0000000024a2'),
  ('00000000-0000-0000-0000-0000000024a3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000024a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000024a2', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-0000000024a3', 'Administración', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, n from public.clientes, (values ('01'), ('02'), ('03')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-' || numero || '-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros;
-- Último servicio reciente: el plan está AL DÍA (sin prioridad)
insert into public.servicios (plan_id, tipo, resultado, fecha)
select id, 'MANTENIMIENTO', 'REALIZADO', date '2026-10-01' from public.planes;

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.v(p_plan text) returns text language sql as $$
  select coalesce(prioridad, '-') || ' ' || reclama::text from public.fn_vencimientos(current_date) where plan_id = p_plan $$;

insert into k values ('antes', pg_temp.v('9001-01-01'));
select is((select v from k where n = 'antes'), '- false', '1. sin avisos: AL DÍA, sin prioridad ni reclamación');

-- ===== Oficina registra avisos =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000024a1');
insert into k values ('inc', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b1', 'INCIDENCIA', '9001-01-01', null,
  'Persona ficticia', '000 000 000', 'No funciona tras el mantenimiento')::text);
insert into k values ('inc2', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b1', 'INCIDENCIA', '9001-01-01', null,
  'Persona ficticia', '000 000 000', 'No funciona tras el mantenimiento')::text);
insert into k values ('ped', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b2', 'PEDIDO_MANTENIMIENTO', '9001-02-01', null,
  null, null, 'Quieren adelantar el mantenimiento')::text);
insert into k values ('rep', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b3', 'REPARACION', '9001-02-01', null,
  null, null, 'Equipo averiado')::text);
insert into k values ('rep2', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b3', 'REPARACION', '9001-02-01', null,
  null, null, 'Equipo averiado')::text);
insert into k values ('pre', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b4', 'PRESUPUESTO', null,
  (select id from public.centros where numero = '01'), null, null, 'Presupuesto de un equipo nuevo')::text);
insert into k values ('otra', pg_temp.intentar($$select public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b1', 'INCIDENCIA', '9001-02-01', null, null, null, 'Otra')$$));
insert into k values ('mal_centro', pg_temp.intentar(format($$select public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b5', 'INCIDENCIA', '9001-01-01', %s, null, null, 'x')$$,
  (select id from public.centros where numero = '02'))));
insert into k values ('rep_sin_plan', pg_temp.intentar(format($$select public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b6', 'REPARACION', null, %s, null, null, 'x')$$,
  (select id from public.centros where numero = '01'))));
insert into k values ('pre3', public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b7', 'PRESUPUESTO', '9001-03-01', null,
  null, null, 'Presupuesto de ampliación')::text);
insert into k values ('inc_sin_plan', pg_temp.intentar(format($$select public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b8', 'INCIDENCIA', null, %s, null, null, 'x')$$,
  (select id from public.centros where numero = '01'))));
insert into k values ('ped_sin_plan', pg_temp.intentar(format($$select public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024b9', 'PEDIDO_MANTENIMIENTO', null, %s, null, null, 'x')$$,
  (select id from public.centros where numero = '01'))));
insert into k values ('directo', pg_temp.intentar($$insert into public.avisos (tipo, centro_id, descripcion) select 'INCIDENCIA', id, 'x' from public.centros limit 1$$));
reset role;

select is((select v from k where n = 'inc2'), (select v from k where n = 'inc'), '2. reintento con la misma clave: mismo aviso');
select is((select count(*)::int from public.avisos), 5, '3. cinco avisos, sin duplicados');
select is((select v from k where n = 'otra'), 'La clave 00000000-0000-0000-0000-0000000024b1 ya se usó con otros datos',
  '4. la misma clave con otro aviso se rechaza');
select is((select v from k where n = 'mal_centro'), 'El plan 9001-01-01 no es de ese centro', '5. plan y centro tienen que cuadrar');
select is((select v from k where n = 'rep_sin_plan'), 'Una reparación necesita el plan', '6. una reparación necesita plan');
select is((select v from k where n = 'inc_sin_plan'), 'Una incidencia o un pedido de mantenimiento necesitan el plan',
  '6b. una incidencia sin plan se rechaza (no tendría efecto en vencimientos)');
select is((select v from k where n = 'ped_sin_plan'), 'Una incidencia o un pedido de mantenimiento necesitan el plan',
  '6c. un pedido de mantenimiento sin plan se rechaza');
select ok((select v from k where n = 'directo') like 'permission denied%', '7. nadie escribe directamente en avisos');

-- Efectos
select is(pg_temp.v('9001-01-01'), 'P1 true', '8. incidencia abierta: el plan reclama y queda en P1');
select is(pg_temp.v('9001-02-01'), 'P1 false', '9. pedido de mantenimiento abierto: P1 sin reclamar');
select is((select tipo || ' ' || estado from public.trabajos where id = (select trabajo_id from public.avisos where id = (select v from k where n = 'rep')::bigint)),
  'REPARACION ABIERTO', '10. reparación: abre un trabajo de reparación enlazado');
select is((select count(*)::int from public.trabajos), 1, '11. el reintento no abre otro trabajo');
select is((select coalesce(plan_id, '-') || ' ' || centro_numero from public.v_avisos where id = (select v from k where n = 'pre')::bigint),
  '- 01', '12. presupuesto sin plan: se registra con su centro');

-- ===== Técnico: no registra; ve los avisos de sus trabajos =====
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000024a2';
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000024a2');
insert into k values ('te_reg', pg_temp.intentar($$select public.fn_aviso_registrar('00000000-0000-0000-0000-0000000024c1', 'INCIDENCIA', '9001-01-01', null, null, null, 'x')$$));
insert into k values ('te_ve', (select string_agg(tipo, ',') from public.avisos));
insert into k values ('te_v1', pg_temp.v('9001-01-01'));
insert into k values ('te_v2', pg_temp.v('9001-02-01'));
insert into k values ('te_pre3', (select count(*)::text from public.fn_avisos_efecto(current_date) where plan_id = '9001-03-01'));
reset role;
-- La misma consulta como oficina
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000024a1');
insert into k values ('of_v1', pg_temp.v('9001-01-01'));
insert into k values ('of_v2', pg_temp.v('9001-02-01'));
reset role;
-- Sin perfil activo, el efecto no devuelve nada
update public.usuarios set activo = false where id = '00000000-0000-0000-0000-0000000024a2';
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000024a2');
insert into k values ('inactivo', (select count(*)::text from public.fn_avisos_efecto(current_date)));
reset role;
update public.usuarios set activo = true where id = '00000000-0000-0000-0000-0000000024a2';
select is((select v from k where n = 'te_reg'), 'Solo oficina y administración registran avisos', '13. el técnico no registra avisos');
select is((select v from k where n = 'te_ve'), 'REPARACION', '14. el técnico solo ve los avisos de sus trabajos');
select is((select v from k where n = 'te_v1'), (select v from k where n = 'of_v1'),
  '14b. incidencia sin trabajo: el técnico ve la misma prioridad que oficina');
select is((select v from k where n = 'te_v1'), 'P1 true', '14c. … que es P1 y reclama');
select is((select v from k where n = 'te_v2'), 'P1 false', '14d. pedido de mantenimiento sin trabajo: también P1 para el técnico');
select is((select v from k where n = 'te_pre3'), '0',
  '14f. un plan cuyo único aviso es un presupuesto no aparece en el efecto (el técnico no sabe que existe)');
select is((select v from k where n = 'inactivo'), '0', '14e. sin perfil activo, el efecto de los avisos no devuelve nada');

-- ===== Presupuesto enviado y cierre =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000024a3');
insert into k values ('pe', public.fn_aviso_presupuesto_enviado('00000000-0000-0000-0000-0000000024d1', (select v from k where n = 'pre')::bigint, date '2026-12-01')::text);
insert into k values ('pre_mal', pg_temp.intentar(format($$select public.fn_aviso_presupuesto_enviado('00000000-0000-0000-0000-0000000024d2', %s, date '2026-12-01')$$,
  (select v from k where n = 'inc'))));
insert into k values ('c1', public.fn_aviso_cerrar('00000000-0000-0000-0000-0000000024d3', (select v from k where n = 'inc')::bigint, 'Revisado, era el enchufe')::text);
insert into k values ('c_otra_vez', pg_temp.intentar(format($$select public.fn_aviso_cerrar('00000000-0000-0000-0000-0000000024d4', %s, 'Otra vez')$$,
  (select v from k where n = 'inc'))));
insert into k values ('c_sin', pg_temp.intentar(format($$select public.fn_aviso_cerrar('00000000-0000-0000-0000-0000000024d5', %s, '  ')$$,
  (select v from k where n = 'ped'))));
reset role;
select is((select presupuesto_enviado_en from public.avisos where id = (select v from k where n = 'pre')::bigint), date '2026-12-01',
  '15. presupuesto: se apunta la fecha de envío');
select is((select v from k where n = 'pre_mal'), 'El aviso no existe o no es de presupuesto', '16. la fecha de envío solo en presupuestos');
select is(pg_temp.v('9001-01-01'), '- false', '17. al cerrar la incidencia se retira su efecto');
select is((select v from k where n = 'c_otra_vez'), 'El aviso ya está cerrado', '18. un aviso cerrado no se vuelve a cerrar');
select is((select v from k where n = 'c_sin'), 'Falta la resolución', '19. cerrar exige resolución');
select is((select count(*)::int from public.eventos where tipo like 'aviso_%'), 7, '20. cada operación deja su evento');

select * from finish();
rollback;
