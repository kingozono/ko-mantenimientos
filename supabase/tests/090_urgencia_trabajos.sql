-- #540 · Urgencia de los trabajos: Urgente, Alta y Normal, con caducidad opcional. La marcan Oficina y
-- Administración; el técnico la ve y no la cambia. Solo usuarios y datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000090a1'), ('00000000-0000-0000-0000-0000000090a2'),
  ('00000000-0000-0000-0000-0000000090a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000090a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000090a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000090a3', 'Técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '90' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-90-0' || n, c.id, 12 from public.centros c cross join generate_series(1, 3) n where c.numero = '90';

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.abrir(p_clave text, p_plan text) returns bigint language sql as $$
  select public.fn_trabajo_abrir(p_clave::uuid, p_plan, 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', null, 'OFICINA') $$;
create function pg_temp.urg(p_trabajo text) returns text language sql security definer as $$
  select t.urgencia || ' ' || coalesce(t.urgencia_hasta::text, '-')
  from public.trabajos t where t.id = (select v from k where n = p_trabajo)::bigint $$;
create function pg_temp.marcar(p_clave text, p_trabajo text, p_urgencia text, p_hasta date default null) returns text language sql as $$
  select pg_temp.intentar(format('select public.fn_trabajo_urgencia(%L, %s, %L, %L)', p_clave,
    (select v from k where n = p_trabajo), p_urgencia, p_hasta)) $$;
create function pg_temp.hoy() returns date language sql as $$ select (now() at time zone 'Europe/Madrid')::date $$;

-- ===== El catálogo y el valor por defecto =====
select is((select array_agg(codigo order by orden) from public.trabajo_urgencias), array['URGENTE', 'ALTA', 'NORMAL'],
  '1. el catálogo tiene Urgente, Alta y Normal, en ese orden');
select is((select admite_caducidad from public.trabajo_urgencias where codigo = 'NORMAL'), false, '2. Normal no admite caducidad');

select pg_temp.como('00000000-0000-0000-0000-0000000090a1');
set local role authenticated;
insert into k values ('w1', pg_temp.abrir('00000000-0000-0000-0000-000000090b01', '9001-90-01')::text);
insert into k values ('w2', pg_temp.abrir('00000000-0000-0000-0000-000000090b02', '9001-90-02')::text);
insert into k values ('w3', pg_temp.abrir('00000000-0000-0000-0000-000000090b03', '9001-90-03')::text);
reset role;
select is(pg_temp.urg('w1'), 'NORMAL -', '3. un trabajo nuevo nace Normal y sin fecha');

-- ===== La urgencia que vale hoy =====
select is(public.fn_urgencia_vigente('URGENTE', null), 'URGENTE', '4. sin fecha no caduca');
select is(public.fn_urgencia_vigente('ALTA', pg_temp.hoy()), 'ALTA', '5. el último día aún vale');
select is(public.fn_urgencia_vigente('ALTA', pg_temp.hoy() - 1), 'NORMAL', '6. con la fecha pasada vuelve a Normal');

-- ===== Integridad en la tabla =====
select throws_ok(format('update public.trabajos set urgencia_hasta = %L where id = %s', pg_temp.hoy() + 3, (select v from k where n = 'w1')),
  '23514', null, '7. Normal no puede llevar fecha');
select throws_ok(format('update public.trabajos set urgencia = %L where id = %s', 'MUY', (select v from k where n = 'w1')),
  '23503', null, '8. una urgencia que no está en el catálogo se rechaza');

-- ===== El técnico no la cambia =====
select pg_temp.como('00000000-0000-0000-0000-0000000090a3');
set local role authenticated;
insert into k values ('tec_fn', pg_temp.marcar('00000000-0000-0000-0000-000000090c01', 'w1', 'URGENTE'));
insert into k values ('tec_directo', pg_temp.intentar(format('update public.trabajos set urgencia = %L where id = %s', 'URGENTE', (select v from k where n = 'w1'))));
reset role;
select is((select v from k where n = 'tec_fn'), 'Solo oficina y administración marcan la urgencia de un trabajo',
  '9. el técnico no puede marcar la urgencia por la función');
select is(pg_temp.urg('w1'), 'NORMAL -', '10. ni escribiendo directamente en la tabla: el trabajo sigue Normal');

-- ===== Oficina y Administración sí =====
select pg_temp.como('00000000-0000-0000-0000-0000000090a1');
set local role authenticated;
insert into k values ('ofi', pg_temp.marcar('00000000-0000-0000-0000-000000090c02', 'w1', 'URGENTE'));
insert into k values ('ofi_reintento', pg_temp.marcar('00000000-0000-0000-0000-000000090c02', 'w1', 'URGENTE'));
reset role;
select is((select v from k where n = 'ofi'), 'ok', '11. la oficina marca un trabajo como Urgente');
select is(pg_temp.urg('w1'), 'URGENTE -', '12. queda Urgente, sin fecha');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000090c02'), 1,
  '13. deja un solo evento aunque se reintente con la misma clave');
select is((select datos -> 'antes' ->> 'urgencia' || ' > ' || (datos -> 'despues' ->> 'urgencia') || ' · ' || coalesce(autor::text, '-')
           from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000090c02'),
  'NORMAL > URGENTE · 00000000-0000-0000-0000-0000000090a1', '14. el evento guarda el antes, el después y quién');

select pg_temp.como('00000000-0000-0000-0000-0000000090a2');
set local role authenticated;
insert into k values ('adm_fecha', pg_temp.marcar('00000000-0000-0000-0000-000000090c03', 'w2', 'ALTA', pg_temp.hoy() + 5));
insert into k values ('adm_pasada', pg_temp.marcar('00000000-0000-0000-0000-000000090c04', 'w3', 'ALTA', pg_temp.hoy() - 1));
insert into k values ('adm_normal_fecha', pg_temp.marcar('00000000-0000-0000-0000-000000090c05', 'w3', 'NORMAL', pg_temp.hoy() + 5));
insert into k values ('adm_desconocida', pg_temp.marcar('00000000-0000-0000-0000-000000090c06', 'w3', 'MUY'));
insert into k values ('adm_quitar', pg_temp.marcar('00000000-0000-0000-0000-000000090c07', 'w1', 'NORMAL'));
reset role;
select is((select v from k where n = 'adm_fecha'), 'ok', '15. administración marca Alta con fecha de caducidad');
select is(pg_temp.urg('w2'), 'ALTA ' || (pg_temp.hoy() + 5)::text, '16. queda Alta hasta ese día');
select is((select v from k where n = 'adm_pasada'), 'La fecha hasta la que vale la urgencia no puede estar pasada',
  '17. una fecha ya pasada se rechaza');
select is((select v from k where n = 'adm_normal_fecha'), 'La urgencia Normal no lleva fecha', '18. Normal con fecha se rechaza');
select is((select v from k where n = 'adm_desconocida'), 'Urgencia desconocida', '19. una urgencia que no existe se rechaza');
select is(pg_temp.urg('w1'), 'NORMAL -', '20. volver a Normal quita la marca');

-- ===== Solo trabajos abiertos =====
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select v from k where n = 'w3')::bigint;
select pg_temp.como('00000000-0000-0000-0000-0000000090a1');
set local role authenticated;
insert into k values ('cerrado', pg_temp.marcar('00000000-0000-0000-0000-000000090c08', 'w3', 'URGENTE'));
reset role;
select is((select v from k where n = 'cerrado'), 'Solo se marca la urgencia de trabajos abiertos', '21. un trabajo cerrado no se marca');

-- ===== Anónimos: nada =====
select is(has_function_privilege('anon', 'public.fn_trabajo_urgencia(uuid, bigint, text, date, uuid, text)', 'execute'), false,
  '22. anon no ejecuta la función');

select * from finish();
rollback;
