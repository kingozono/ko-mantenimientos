-- Auditoría 13/12, #362 (P1-03): un reintento idéntico devuelve el resultado original; la misma clave con otro
-- contenido se rechaza. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
insert into auth.users (id) values ('00000000-0000-0000-0000-000000062a01');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-000000062a01', 'Técnico ficticio', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-01-0' || n, id, 12, 'CANTIDAD', 1 from public.centros cross join generate_series(1, 3) n;
create temp table k (n text primary key, v bigint);
insert into k select 'a', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000062001', '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}');
insert into k select 'b', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000062002', '9001-01-02', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}');
create function pg_temp.recoger(p_clave uuid, p_t text) returns jsonb language sql as $$
  select public.fn_movil_enviar(p_clave, 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n = p_t), 'fecha', '2026-12-07'), now(), '00000000-0000-0000-0000-000000062a01') $$;

select is(pg_temp.recoger('00000000-0000-4000-8000-000000062c01', 'a') -> 'resultado', '1'::jsonb, '1. la primera recogida devuelve 1 fila');
select is(pg_temp.recoger('00000000-0000-4000-8000-000000062c01', 'a'),
  jsonb_build_object('estado', 'APLICADA', 'resultado', 1, 'conflicto_id', null), '2. el reintento idéntico devuelve lo mismo (1, no 0)');
select throws_like($$ select pg_temp.recoger('00000000-0000-4000-8000-000000062c01', 'b') $$,
  '%ya se usó con otros datos%', '3. la misma clave con otro trabajo se rechaza');
select is((select situacion from public.trabajo_equipos where trabajo_id = (select v from k where n='b')), 'EN_CLIENTE',
  '4. y no se ha hecho nada en el otro trabajo');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-4000-8000-000000062c01'), 1, '5. un solo evento');
select throws_like($$ select public.fn_movil_enviar('00000000-0000-4000-8000-000000062c01', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='a'), 'fecha', '2026-12-08'), now(), '00000000-0000-0000-0000-000000062a01') $$,
  '%ya se usó con otros datos%', '6. ni con otra fecha');

-- En conflicto (la oficina amplió el trabajo, #358): el reintento idéntico devuelve el conflicto; otro contenido, no.
insert into k select 'c', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000062003', '9001-01-03', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}');
create temp table sel as select jsonb_agg(jsonb_build_object('fila', id, 'cantidad', cantidad)) s
  from public.trabajo_equipos where trabajo_id = (select v from k where n='c');
do $$ begin perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000062004', (select v from k where n='c'), 2, 'Ampliación ficticia'); end $$;
select is(public.fn_movil_enviar('00000000-0000-4000-8000-000000062c02', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='c'), 'fecha', '2026-12-07', 'filas', (select s from sel)), now(),
    '00000000-0000-0000-0000-000000062a01') ->> 'estado', 'CONFLICTO', '7. selección cambiada: conflicto');
select throws_like($$ select public.fn_movil_enviar('00000000-0000-4000-8000-000000062c02', 'trabajo_recoger',
    jsonb_build_object('trabajo_id', (select v from k where n='c'), 'fecha', '2026-12-09', 'filas', (select s from sel)), now(),
    '00000000-0000-0000-0000-000000062a01') $$,
  '%ya se usó con otros datos%', '8. el mismo conflicto con otro contenido se rechaza');
select * from finish();
rollback;
