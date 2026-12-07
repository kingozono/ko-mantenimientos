-- Encargo #31 (revisión de #120) · Entrega: si alguna fila pedida ya no es entregable, no se entrega
-- ninguna y se rechaza. Solo datos ficticios (cliente 9001).
begin;
-- Fechas fijas de diciembre de 2026: «hoy» para la fecha de entrega (#247).
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000023a1');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000023a1', 'Administración', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-01-01', id, 12, 'IDENTIFICADOS' from public.centros;
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, 'MODELO-F', s from public.centros c, (values ('F-001'), ('F-002'), ('F-003')) v(s);

create temp table k (n text primary key, v bigint);
create function pg_temp.fila(p_serie text) returns bigint language sql as $$
  select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
  where e.numero_serie = p_serie and not te.anulado $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;

insert into k values ('t', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000023b1', '9001-01-01', 'MANTENIMIENTO',
  'IDENTIFICADOS', null, null, array(select id from public.equipos order by numero_serie),
  '00000000-0000-0000-0000-0000000023a1'));
do $$ begin
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-0000000023b2', (select v from k where n='t'), date '2026-12-02',
    '00000000-0000-0000-0000-0000000023a1');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000023b3', pg_temp.fila('F-001'), date '2026-12-05',
    null, '00000000-0000-0000-0000-0000000023a1');
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-0000000023b4', pg_temp.fila('F-002'), date '2026-12-05',
    null, '00000000-0000-0000-0000-0000000023a1');
end $$;
insert into k values ('f1', pg_temp.fila('F-001')), ('f2', pg_temp.fila('F-002')), ('f3', pg_temp.fila('F-003'));

-- La copia del técnico veía F-001 y F-002 terminados; entretanto F-002 deja de serlo (se rectifica).
update public.trabajo_equipos set situacion = 'EN_TALLER', terminado_en = null where id = (select v from k where n='f2');

select ok(pg_temp.intentar(format($$select public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000023c1', %s, date '2026-12-06', array[%s, %s]::bigint[], '00000000-0000-0000-0000-0000000023a1')$$,
  (select v from k where n='t'), (select v from k where n='f1'), (select v from k where n='f2')))
  like 'P0001 Algún equipo ya no se puede entregar%', '1. una fila pedida ya no está terminada: rechazo explícito');
select is((select count(*)::int from public.trabajo_equipos where situacion = 'ENTREGADO'), 0, '2. no se entrega ninguna');
select is((select count(*)::int from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000023c1'), 0,
  '3. el rechazo no consume la clave');

select ok(pg_temp.intentar(format($$select public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000023c2', %s, date '2026-12-06', array[%s, 999999]::bigint[], '00000000-0000-0000-0000-0000000023a1')$$,
  (select v from k where n='t'), (select v from k where n='f1')))
  like 'P0001 Algún equipo ya no se puede entregar%999999%', '4. una fila de otro trabajo o inexistente: rechazo');

select is(public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000023c3', (select v from k where n='t'), date '2026-12-06',
  array[(select v from k where n='f1'), (select v from k where n='f1')], '00000000-0000-0000-0000-0000000023a1'), 1,
  '5. filas válidas (repetidas cuentan una vez): se entregan');
select is(public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000023c3', (select v from k where n='t'), date '2026-12-06',
  array[(select v from k where n='f1'), (select v from k where n='f1')], '00000000-0000-0000-0000-0000000023a1'), 1,
  '6. reintento con la misma clave: mismo resultado');
select ok(pg_temp.intentar(format($$select public.fn_trabajo_entregar('00000000-0000-0000-0000-0000000023c4', %s, date '2026-12-06', null, '00000000-0000-0000-0000-0000000023a1')$$,
  (select v from k where n='t'))) like '%No hay equipos terminados que entregar%',
  '7. sin lista: entrega las terminadas (ya no queda ninguna)');

select * from finish();
rollback;
