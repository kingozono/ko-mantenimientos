-- 20261223110000: v_pedidos_afectados lleva A LA VEZ los avisos de #585 («TRASLADO DE EQUIPOS» y «BAJA SIN REPARAR») y quién
-- anuló un trabajo y por qué (#604). Las dos migraciones redefinen la vista y la última en aplicarse se quedaba sola; esta
-- prueba fija la unión con un único fichero de pedidos afectado por las tres cosas. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000001070a1');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000001070a1', 'Administración ficticia', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '07', 'Centro ficticio 07' from public.clientes where codigo_erp = '9001';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 107', 'UN-107-' || n from public.centros c, generate_series(1, 5) n where c.numero = '07';

create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
create function pg_temp.c(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0107-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.v(p text) returns bigint language sql security definer as $$ select v from k where n = p $$;
create function pg_temp.eq(n int) returns bigint language sql security definer as $$ select id from public.equipos where numero_serie = 'UN-107-' || n $$;
create function pg_temp.t(n bigint) returns text language sql immutable as $$ select 'T-' || lpad(n::text, 5, '0') $$;
create function pg_temp.abrir(p_n int, p_tipo text, p_eq int) returns bigint language sql as
  $$ select public.fn_trabajo_abrir(pg_temp.c(p_n), null, p_tipo, 'IDENTIFICADOS', null, 'ficticio', array[pg_temp.eq(p_eq)], null, 'OFICINA',
                                    (select id from public.centros where numero = '07')) $$;
create function pg_temp.recibir(p_n int, p_t bigint) returns bigint language sql as
  $$ select public.fn_trabajo_recibir(pg_temp.c(p_n), (select id from public.trabajo_equipos where trabajo_id = p_t and not anulado), null, 'MENSAJERIA_CLIENTE', null) $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000001070a1","role":"authenticated"}', true);
set local role authenticated;
insert into k values ('origen', pg_temp.abrir(1, 'REP', 1));
select pg_temp.recibir(2, pg_temp.v('origen'));
insert into k values ('destino', pg_temp.abrir(3, 'MTP', 2));
insert into k values ('baja', pg_temp.abrir(4, 'REP', 3));
select pg_temp.recibir(5, pg_temp.v('baja'));
insert into k values ('anulado', pg_temp.abrir(6, 'REP', 4)), ('a_mano', pg_temp.abrir(7, 'REP', 5));
reset role;
insert into public.pedidos_ficheros (nombre_fichero, trabajo_ids, generado_en) values
  ('PEDIDOS_FICTICIO_9001_U.TXT', array[pg_temp.v('origen'), pg_temp.v('destino'), pg_temp.v('baja'), pg_temp.v('anulado'), pg_temp.v('a_mano')],
   now() - interval '1 hour');
select is((select count(*)::int from public.v_pedidos_afectados), 0, '1. antes de cambiar nada, el fichero no sale');

set local role authenticated;
select public.fn_trabajo_trasladar(pg_temp.c(10), pg_temp.v('origen'), pg_temp.v('destino'), array[pg_temp.eq(1)]);
select public.fn_equipo_baja(pg_temp.c(11), pg_temp.eq(3), 'RECICLAJE', 'El cliente acepta el reciclaje (ficticio)');
select public.fn_trabajo_anular(pg_temp.c(12), pg_temp.v('anulado'), 'Abierto por error (ficticio)');
reset role;
-- Anulado a mano, sin la función (como antes de #604): sale el aviso, sin autor ni motivo.
update public.trabajos set estado = 'ANULADO' where id = pg_temp.v('a_mano');
set local role authenticated;

create temp table av as select * from public.v_pedidos_afectados where nombre_fichero = 'PEDIDOS_FICTICIO_9001_U.TXT';
select is((select array_agg(cambio || ' ' || n order by cambio) from (select cambio, count(*) n from av group by cambio) x),
  array['BAJA SIN REPARAR 1', 'TRABAJO ANULADO 2', 'TRASLADO DE EQUIPOS 2'], '2. los tres avisos salen a la vez en el mismo fichero');
select is((select array_agg(trabajo_id order by trabajo_id) from av where cambio = 'TRASLADO DE EQUIPOS'),
  (select array_agg(x order by x) from unnest(array[pg_temp.v('origen'), pg_temp.v('destino')]) x), '3. TRASLADO DE EQUIPOS: origen y destino');
select is((select array_agg(distinct accion || '|' || autor || '|' || motivo) from av where cambio = 'TRASLADO DE EQUIPOS'),
  array[format('REGENERAR|00000000-0000-0000-0000-0000001070a1|Equipos trasladados de %s a %s', pg_temp.t(pg_temp.v('origen')), pg_temp.t(pg_temp.v('destino')))],
  '4. …con su acción, quién y de dónde a dónde');
select is((select trabajo_id || '|' || accion || '|' || autor || '|' || (motivo is not null) from av where cambio = 'BAJA SIN REPARAR'),
  pg_temp.v('baja') || '|REGENERAR|00000000-0000-0000-0000-0000001070a1|true', '5. BAJA SIN REPARAR: su reparación, acción, quién y motivo');
select is((select accion || '|' || autor || '|' || motivo from av where cambio = 'TRABAJO ANULADO' and trabajo_id = pg_temp.v('anulado')),
  'RETIRAR Y REGENERAR SIN ESE TRABAJO|00000000-0000-0000-0000-0000001070a1|Abierto por error (ficticio)', '6. TRABAJO ANULADO: quién lo anuló y por qué');
select is((select row(accion, autor, motivo)::text from av where cambio = 'TRABAJO ANULADO' and trabajo_id = pg_temp.v('a_mano')),
  row('RETIRAR Y REGENERAR SIN ESE TRABAJO'::text, null::uuid, null::text)::text, '7. anulado a mano, sin evento: sigue saliendo, sin autor ni motivo');
reset role;
select ok((select 'security_invoker=true' = any (reloptions) from pg_class where oid = 'public.v_pedidos_afectados'::regclass),
  '8. la vista respeta los permisos de quien consulta (security_invoker)');
select ok(has_table_privilege('authenticated', 'public.v_pedidos_afectados', 'select')
  and not has_table_privilege('anon', 'public.v_pedidos_afectados', 'select'), '9. la leen los usuarios con sesión, no los anónimos');

select * from finish();
rollback;
