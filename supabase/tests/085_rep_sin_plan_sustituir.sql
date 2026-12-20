-- BD-14 · Sustituir un equipo en una reparación SIN plan (16/12/2026). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000085a1');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000085a1', 'Oficina ficticia', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('87'), ('88')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-88-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros where numero = '88';
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, 'Generador ficticio', 'FIC-' || c.numero || '-' || n from public.centros c, generate_series(1, 2) n;
insert into public.plan_equipos (plan_id, equipo_id, alta_en) select '9001-88-01', e.id, current_date from public.equipos e join public.centros c on c.id = e.centro_id where c.numero = '88';

create temp table r (n text primary key, v text);
grant all on r to public;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000085' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.of() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000085a1'::uuid $$;
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.eq(serie text) returns bigint language sql as $$ select id from public.equipos where numero_serie = serie $$;
create function pg_temp.sustituye(k int, trabajo bigint, retirado bigint, serie text) returns text language sql as $$
  select pg_temp.intenta(format($f$ select public.fn_trabajo_equipo_sustituir(pg_temp.k(%s), %s, (select id from public.trabajo_equipos where trabajo_id = %s and equipo_id = %s), %s, 'Generador ficticio', %L, 'SE_QUEDA', pg_temp.of(), 'OFICINA', null) $f$,
    k, trabajo, trabajo, retirado, retirado, serie)) $$;

-- REP sin plan en el centro 87
insert into r values ('rep', public.fn_trabajo_abrir(pg_temp.k(1), null, 'REP', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('FIC-87-1')], pg_temp.of(), 'OFICINA', (select id from public.centros where numero = '87'))::text);
select is((select plan_id from public.trabajos where id = (select v::bigint from r where n = 'rep')), null, '1. la reparación no tiene plan');
select is(pg_temp.sustituye(2, (select v::bigint from r where n = 'rep'), pg_temp.eq('FIC-87-1'), 'NUEVO-87-1'), 'ok', '2. se sustituye el equipo averiado (antes: «ya no pertenece al centro y plan»)');
select is((select centro_id from public.equipos where numero_serie = 'NUEVO-87-1'), (select id from public.centros where numero = '87'), '3. el equipo dejado queda en el centro');
select is((select centro_id from public.equipos where numero_serie = 'FIC-87-1'), null, '4. el averiado sale del centro');
select is((select count(*)::int from public.plan_equipos where equipo_id in (pg_temp.eq('NUEVO-87-1'), pg_temp.eq('FIC-87-1'))), 0, '5. sin plan: ningún vínculo con planes');
select is((select situacion from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 'rep') and not anulado limit 1), 'EN_TALLER', '6. la fila del averiado queda EN_TALLER');
select is((select donde_se_hace from public.trabajos where id = (select v::bigint from r where n = 'rep')), 'TALLER', '7. y el trabajo pasa al taller');
select is(pg_temp.sustituye(2, (select v::bigint from r where n = 'rep'), pg_temp.eq('FIC-87-1'), 'NUEVO-87-1'), 'ok', '8. repetir la misma clave es idempotente');
select is((select count(*)::int from public.equipos where numero_serie = 'NUEVO-87-1'), 1, '9. sin crear el equipo dos veces');

-- Averiado de otro centro: se rechaza con un mensaje claro
insert into r values ('rep2', public.fn_trabajo_abrir(pg_temp.k(3), null, 'REP', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('FIC-87-2')], pg_temp.of(), 'OFICINA', (select id from public.centros where numero = '87'))::text);
update public.equipos set centro_id = (select id from public.centros where numero = '88') where numero_serie = 'FIC-87-2';
select is(pg_temp.sustituye(4, (select v::bigint from r where n = 'rep2'), pg_temp.eq('FIC-87-2'), 'NUEVO-87-2'), 'error:El equipo averiado ya no pertenece al centro del trabajo', '10. un equipo que ya no está en el centro del trabajo se rechaza');

-- Mismo rechazo aunque se intente dejar el mismo equipo
select is(pg_temp.sustituye(5, (select v::bigint from r where n = 'rep2'), pg_temp.eq('FIC-87-2'), 'FIC-87-2'), 'error:El equipo averiado ya no pertenece al centro del trabajo', '11. el rechazo es el mismo aunque se intente dejar el mismo equipo');

-- Con plan: sin regresión (vínculos del plan como siempre)
insert into r values ('conplan', public.fn_trabajo_abrir(pg_temp.k(6), '9001-88-01', 'REP', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('FIC-88-1')], pg_temp.of(), 'OFICINA')::text);
select is(pg_temp.sustituye(7, (select v::bigint from r where n = 'conplan'), pg_temp.eq('FIC-88-1'), 'NUEVO-88-1'), 'ok', '12. con plan se sustituye como siempre');
select is((select count(*)::int from public.plan_equipos where plan_id = '9001-88-01' and equipo_id = pg_temp.eq('NUEVO-88-1') and baja_en is null), 1, '13. el equipo dejado entra en el plan');
select is((select count(*)::int from public.plan_equipos where plan_id = '9001-88-01' and equipo_id = pg_temp.eq('FIC-88-1') and baja_en is null), 0, '14. y el averiado sale del plan');
insert into r values ('conplan2', public.fn_trabajo_abrir(pg_temp.k(8), '9001-88-01', 'REP', 'SIN_CANTIDAD', null, null, array[pg_temp.eq('FIC-88-2')], pg_temp.of(), 'OFICINA')::text);
update public.plan_equipos set baja_en = current_date where plan_id = '9001-88-01' and equipo_id = pg_temp.eq('FIC-88-2');
select is(pg_temp.sustituye(9, (select v::bigint from r where n = 'conplan2'), pg_temp.eq('FIC-88-2'), 'NUEVO-88-2'), 'error:El equipo averiado ya no pertenece al centro y plan', '15. con plan, un equipo que ya no está en el plan se rechaza con el mensaje de siempre');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_equipo_sustituir(uuid,bigint,bigint,bigint,text,text,text,uuid,text,bigint)', 'execute'), '16. anon no sustituye equipos');

select * from finish();
rollback;
