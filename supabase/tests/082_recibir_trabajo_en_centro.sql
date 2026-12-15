-- BD-14 · D-T2 = C (15/12/2026 23:12): un equipo de un trabajo que se hace «en el centro» se recibe en el taller SIN cambiar el trabajo.
-- Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000082a1');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000082a1', 'Oficina ficticia', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '86', 'Centro ficticio 86' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, donde_se_hace)
select '9001-86-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO', 'CENTRO' from public.centros where numero = '86';
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-86-' || n from public.centros, generate_series(1, 2) n;

create temp table r (n text primary key, v text);
grant all on r to public;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000082' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;

insert into r values ('t', public.fn_trabajo_abrir(pg_temp.k(1), '9001-86-01', 'MTO', 'SIN_CANTIDAD', null, null,
  array(select id from public.equipos order by id), '00000000-0000-0000-0000-0000000082a1', 'OFICINA')::text);
select is((select donde_se_hace from public.trabajos where id = (select v::bigint from r where n = 't')), 'CENTRO', '1. el trabajo se hace en el centro');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000082a1', 'role', 'authenticated')::text, true);
set local role authenticated;
insert into r values ('prever', pg_temp.intenta(format($$ select public.fn_transporte_prever(pg_temp.k(2), %s, 'ENTRADA', 'AGENCIA_NUESTRA', null, null, 1, null, null) $$, (select v from r where n = 't'))));
select is((select v from r where n = 'prever'), 'ok', '2. se prevé la entrada de sus equipos al taller (antes se rechazaba)');
insert into r values ('llega', pg_temp.intenta($$ select public.fn_transporte_llegada(pg_temp.k(3), (select id from public.transportes where clave_operacion = pg_temp.k(2)), current_date) $$));
reset role; select set_config('request.jwt.claims', '', true);
select is((select v from r where n = 'llega'), 'ok', '3. la llegada recibe los equipos');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = (select v::bigint from r where n = 't') and situacion = 'EN_TALLER'), 2, '4. los dos equipos quedan en el taller');
select is((select donde_se_hace || '|' || tipo || '|' || estado from public.trabajos where id = (select v::bigint from r where n = 't')), 'CENTRO|MANTENIMIENTO|ABIERTO',
  '5. y el trabajo no cambia: sigue siendo del centro, el mismo tipo y abierto');
select is((select count(*)::int from public.trabajos where plan_id = '9001-86-01'), 1, '6. no se abre ningún otro trabajo');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_recibir' and (datos ->> 'trabajo_id')::bigint = (select v::bigint from r where n = 't')), 2, '7. cada equipo deja su evento de recepción');
-- recibir directo, por el técnico del trabajo
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-86-3' from public.centros where numero = '86';
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion) select (select v::bigint from r where n = 't'), max(id), 1, 'EN_CLIENTE' from public.equipos;
select ok(public.fn_trabajo_recibir(pg_temp.k(4), (select max(id) from public.trabajo_equipos), null, 'TECNICO', null, '00000000-0000-0000-0000-0000000082a1') is not null,
  '8. fn_trabajo_recibir recibe un equipo de un trabajo del centro');
select is((select situacion from public.trabajo_equipos where id = (select max(id) from public.trabajo_equipos)), 'EN_TALLER', '9. y queda en el taller');

select * from finish();
rollback;
