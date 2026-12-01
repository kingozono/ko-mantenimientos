-- #118 (revisión de #130) · Qué ficheros de pedidos se pueden importar. Solo datos ficticios (9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000029a1'), ('00000000-0000-0000-0000-0000000029a2');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000029a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000029a2', 'Técnico', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, lpad(n::text, 2, '0') from public.clientes, generate_series(1, 6) n;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-' || numero || '-01', id, 12, 'SIN_CANTIDAD' from public.centros;

create temp table t (n int primary key, id bigint);
insert into t select n, public.fn_trabajo_abrir(('00000000-0000-0000-0000-0000000029' || lpad(n::text, 2, '0'))::uuid,
  '9001-0' || n || '-01', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000029a1', 'OFICINA')
from generate_series(1, 6) n;

create function pg_temp.gen(p_clave text, p_trabajos int[]) returns bigint language sql as $$
  select fichero_id from public.fn_pedidos_generar(p_clave::uuid,
    array(select id from t where n = any (p_trabajos)), date '2026-12-03', 'ART-1', 100, '00000000-0000-0000-0000-0000000029a1') $$;
create temp table f (n text primary key, id bigint);
insert into f values ('f1', pg_temp.gen('00000000-0000-0000-0000-0000000029f1', '{1,2}'));
insert into f values ('f2', pg_temp.gen('00000000-0000-0000-0000-0000000029f2', '{2}'));
insert into f values ('f3', pg_temp.gen('00000000-0000-0000-0000-0000000029f3', '{3}'));
insert into f values ('f4', pg_temp.gen('00000000-0000-0000-0000-0000000029f4', '{4}'));
insert into f values ('f5', pg_temp.gen('00000000-0000-0000-0000-0000000029f5', '{5}'));
-- f3 retirado y regenerado (f6): el retirado no sustituye a nadie
create temp table x1 as select public.fn_pedidos_retirar('00000000-0000-0000-0000-0000000029e1', (select id from f where n = 'f3'), 'Prueba',
  '00000000-0000-0000-0000-0000000029a1', 'OFICINA');
insert into f values ('f6', pg_temp.gen('00000000-0000-0000-0000-0000000029f6', '{3}'));
-- f4 importado en el ERP
create temp table x2 as select public.fn_pedidos_marcar_importado('00000000-0000-0000-0000-0000000029e2', (select id from f where n = 'f4'), now(),
  '00000000-0000-0000-0000-0000000029a1', 'OFICINA');
-- f5 con un cambio de alcance posterior a su generación
update public.pedidos_ficheros set generado_en = generado_en - interval '1 hour' where id = (select id from f where n = 'f5');
create temp table x3 as select public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-0000000029e3', (select id from t where n = 5), 2,
  'Prueba', '00000000-0000-0000-0000-0000000029a1', 'OFICINA');

create temp table r as
select f.n, v.importable, coalesce(v.motivo, '-') as motivo, coalesce((select n from f g where g.id = v.sustituido_por_id), '-') as por
from f join public.v_pedidos_ficheros_importables v on v.fichero_id = f.id;

select is((select importable::text || ':' || motivo || ':' || por from r where n = 'f1'), 'false:SUSTITUIDO:f2',
  '1. un fichero con un trabajo que va en otro posterior está sustituido');
select is((select importable::text || ':' || motivo from r where n = 'f2'), 'true:-', '2. el posterior es importable');
select is((select importable::text || ':' || motivo from r where n = 'f3'), 'false:RETIRADO', '3. retirado: no');
select is((select importable::text || ':' || motivo from r where n = 'f6'), 'true:-', '4. el retirado no sustituye al nuevo');
select is((select importable::text || ':' || motivo from r where n = 'f4'), 'false:YA_IMPORTADO', '5. ya importado: no');
select is((select importable::text || ':' || motivo from r where n = 'f5'), 'false:CON_AVISOS', '6. con avisos de cambios: no');

-- Permisos
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000029a2","role":"authenticated"}', true);
create temp table te as select count(*)::int as n from public.v_pedidos_ficheros_importables;
reset role;
select is((select n from te), 0, '7. el técnico no ve ficheros de pedidos');
select ok(not has_table_privilege('anon', 'public.v_pedidos_ficheros_importables', 'select'), '8. anon no lee la vista');

select * from finish();
rollback;
