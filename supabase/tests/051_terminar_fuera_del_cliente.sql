-- Terminar en un trabajo de taller solo lo que ya salió del cliente (decisión 10/12/2026). Datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses)
select '9001-01-0' || n, id, 12 from public.centros cross join generate_series(1, 3) n;
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'CAP-600', s from public.centros, (values ('T-1'), ('C-1')) x(s);

create temp table k (n text primary key, v bigint);
insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000051001', '9001-01-01', 'MANTENIMIENTO', 'IDENTIFICADOS',
  null, null, array[(select id from public.equipos where numero_serie = 'T-1')]));
insert into k values ('b', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000051002', '9001-01-02', 'MANTENIMIENTO', 'CANTIDAD', 3, null, '{}'));
insert into k values ('c', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000051003', '9001-01-03', 'MANTENIMIENTO', 'IDENTIFICADOS',
  null, null, array[(select id from public.equipos where numero_serie = 'C-1')]));
update public.trabajos set donde_se_hace = 'CENTRO' where id = (select v from k where n = 'c');
create function pg_temp.fila(p text) returns bigint language sql as $$
  select id from public.trabajo_equipos where trabajo_id = (select v from k where n = p) and not anulado order by id limit 1 $$;

select throws_ok($$ select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000051010', pg_temp.fila('t'), date '2026-12-10') $$,
  'P0001', 'El equipo sigue en el cliente: en un trabajo de taller, primero se recoge o se recibe en el taller',
  'Taller: no se termina un equipo que sigue en el cliente');
select throws_ok($$ select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000051011', pg_temp.fila('b'), date '2026-12-10', 1) $$,
  'P0001', null, 'Taller: tampoco una parte de un bloque que sigue en el cliente');
select is((select count(*)::int from public.eventos where tipo = 'trabajo_equipo_terminar'), 0, 'Los rechazos no dejan evento');

select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000051012', (select v from k where n = 't'), date '2026-12-10');
select lives_ok($$ select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000051013', pg_temp.fila('t'), date '2026-12-10') $$,
  'Taller: recogido (de camino) sí se termina, como decidió administración el 06/12');
select is((select situacion from public.trabajo_equipos where id = pg_temp.fila('t')), 'TERMINADO', 'Queda terminado');
select lives_ok($$ select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000051014', pg_temp.fila('c'), date '2026-12-10') $$,
  'Mantenimiento en el centro: se termina en el cliente, como siempre');
select * from finish();
rollback;
