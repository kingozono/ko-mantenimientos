-- #47 · Cuota mensual de consultas a Google para rutas. Solo datos ficticios.
-- Solo el servidor (service_role) consume cuota; oficina solo lee el contador.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000031a1'), ('00000000-0000-0000-0000-0000000031a2');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000031a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000031a2', 'Técnico', 'tecnico');
create temp table r (n text primary key, v text);
grant all on r to authenticated, service_role;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.intentar(text) to authenticated, service_role;

-- El servidor: primera consulta del mes
set local role service_role;
insert into r values ('primera', public.fn_ruta_cuota_consumir()::text);
reset role;
select is((select consultas from public.rutas_consultas), 1, '1. el servidor suma una consulta');

-- Oficina: no puede consumir, sí leer
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000031a1","role":"authenticated"}', true);
insert into r values ('oficina', pg_temp.intentar('select public.fn_ruta_cuota_consumir()'));
insert into r values ('directo', pg_temp.intentar($$update public.rutas_consultas set consultas = 4900$$));
insert into r values ('lee', (select consultas from public.rutas_consultas)::text);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000031a2","role":"authenticated"}', true);
insert into r values ('tecnico_lee', (select count(*) from public.rutas_consultas)::text);
reset role;

select ok((select v from r where n = 'oficina') like 'permission denied%', '2. oficina no consume cuota directamente');
select is((select consultas from public.rutas_consultas), 1, '3. el contador no cambia por la llamada de oficina');
select ok((select v from r where n = 'directo') like 'permission denied%', '4. nadie escribe el contador directamente');
select is((select v from r where n = 'lee'), '1', '5. oficina lee el contador');
select is((select v from r where n = 'tecnico_lee'), '0', '6. el técnico no ve el contador');

-- Tope 4.900: la 4.900 sí, la 4.901 no
update public.rutas_consultas set consultas = 4899;
set local role service_role;
insert into r values ('4900', public.fn_ruta_cuota_consumir()::text);
insert into r values ('4901', public.fn_ruta_cuota_consumir()::text);
reset role;
select is((select v from r where n = '4900') || ',' || (select v from r where n = '4901'), 'true,false',
  '7. tope 4.900: la consulta 4.900 sí, la siguiente no');
select is((select consultas from public.rutas_consultas), 4900, '8. el contador se queda en 4.900');
select ok(not has_function_privilege('anon', 'public.fn_ruta_cuota_consumir()', 'execute')
  and not has_function_privilege('authenticated', 'public.fn_ruta_cuota_consumir()', 'execute'),
  '9. ni anon ni authenticated ejecutan la función');

select * from finish();
rollback;
