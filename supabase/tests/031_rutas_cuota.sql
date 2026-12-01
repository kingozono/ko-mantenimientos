-- #47 · Cuota mensual de consultas a Google para rutas. Solo datos ficticios.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000031a1'), ('00000000-0000-0000-0000-0000000031a2');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000031a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000031a2', 'Técnico', 'tecnico');
create temp table r (n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000031a1","role":"authenticated"}', true);
insert into r values ('1', public.fn_ruta_cuota_consumir(2)::text);
insert into r values ('2', public.fn_ruta_cuota_consumir(2)::text);
insert into r values ('3', public.fn_ruta_cuota_consumir(2)::text);
insert into r values ('cero', public.fn_ruta_cuota_consumir(0)::text);
insert into r values ('mal', pg_temp.intentar('select public.fn_ruta_cuota_consumir(5001)'));
insert into r values ('directo', pg_temp.intentar($$insert into public.rutas_consultas (mes) values (date_trunc('month', now())::date)$$));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000031a2","role":"authenticated"}', true);
insert into r values ('tecnico', pg_temp.intentar('select public.fn_ruta_cuota_consumir()'));
reset role;

select is((select string_agg(v, ',' order by n) from r where n in ('1', '2', '3')), 'true,true,false',
  '1. con tope 2: dos consultas sí, la tercera no');
select is((select consultas from public.rutas_consultas), 2, '2. el contador del mes se queda en el tope');
select is((select v from r where n = 'cero'), 'false', '3. tope 0: nunca se llama a Google');
select is((select v from r where n = 'mal'), 'Tope de consultas no válido (0 a 5.000)', '4. el tope no pasa de las 5.000 gratuitas');
select ok((select v from r where n = 'directo') like 'permission denied%', '5. nadie escribe el contador directamente');
select is((select v from r where n = 'tecnico'), 'Solo oficina y administración piden rutas', '6. el técnico no pide rutas');
select ok(not has_function_privilege('anon', 'public.fn_ruta_cuota_consumir(integer)', 'execute'), '7. anon no');

select * from finish();
rollback;
