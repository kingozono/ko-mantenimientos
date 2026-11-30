-- Encargo #51 · Pedidos afectados por una rectificación. Solo datos ficticios (cliente 9001).
-- Dentro de la prueba now() es fijo: las horas de generación se fijan a mano para ordenar los hechos.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000c1'), ('00000000-0000-0000-0000-0000000000c3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000000c1', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-0000000000c3', 'Oficina', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '01', 'Centro ficticio' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select v, c.id, 12, 'CANTIDAD', 3 from public.centros c, (values ('9001-01-01'), ('9001-01-02')) as x(v);

create temp table k (n text primary key, v bigint);
insert into k values ('t1', public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000e001', '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 3, 'generadores'));
insert into k values ('t2', public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000e002', '9001-01-02', 'MANTENIMIENTO', 'CANTIDAD', 2, 'generadores'));

-- Fichero A con los dos trabajos, generado «hace dos días»
insert into k select 'fa', fichero_id from public.fn_pedidos_generar('00000000-0000-0000-0000-00000000e010',
  array[(select v from k where n='t1'), (select v from k where n='t2')], date '2026-12-01');
update public.pedidos_ficheros set generado_en = now() - interval '2 days' where id = (select v from k where n='fa');

select is((select count(*)::int from public.v_pedidos_afectados), 0, '1. sin cambios, ningún fichero afectado');

-- Se rectifica un equipo del trabajo 1 («ahora», después de generar)
do $$ begin
  perform public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-00000000e020',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='t1')), date '2026-12-02', 1);
  perform public.fn_rectificar('00000000-0000-0000-0000-00000000e021', 'trabajo_equipos',
    (select id from public.trabajo_equipos where trabajo_id = (select v from k where n='t1') and situacion = 'TERMINADO' and not anulado),
    'No estaba terminado', 'EN_TALLER');
end $$;
select is((select string_agg(cambio || ' · ' || accion || ' · ' || trabajo_id, ',') from public.v_pedidos_afectados
            where fichero_id = (select v from k where n='fa')),
          'RECTIFICACION · REGENERAR · ' || (select v from k where n='t1'),
          '2. generado y rectificado después: REGENERAR, solo el trabajo afectado');
select is((select motivo from public.v_pedidos_afectados where fichero_id = (select v from k where n='fa')),
          'No estaba terminado', '3. con el motivo de la rectificación');

-- Una rectificación anterior a la generación no afecta
update public.pedidos_ficheros set generado_en = now() + interval '1 minute' where id = (select v from k where n='fa');
select is((select count(*)::int from public.v_pedidos_afectados), 0, '4. un cambio anterior a la generación no afecta');
update public.pedidos_ficheros set generado_en = now() - interval '2 days' where id = (select v from k where n='fa');

-- Se regenera el trabajo 1 en un fichero B posterior al cambio → el aviso de A desaparece
insert into k select 'fb', fichero_id from public.fn_pedidos_generar('00000000-0000-0000-0000-00000000e030',
  array[(select v from k where n='t1')], date '2026-12-03');
update public.pedidos_ficheros set generado_en = now() + interval '1 hour' where id = (select v from k where n='fb');
select is((select count(*)::int from public.v_pedidos_afectados), 0, '5. regenerado después del cambio: ya no hay aviso');

-- B se importa en el ERP y luego se ajusta el alcance del trabajo 1
select throws_ok($$ select public.fn_pedidos_marcar_importado('00000000-0000-0000-0000-00000000e040', (select v from k where n='fb'),
  now() + interval '2 hours', '00000000-0000-0000-0000-0000000000c1') $$,
  'P0001', 'Solo la oficina marca ficheros de pedidos como importados', '6. el técnico no marca importaciones');
select throws_ok($$ select public.fn_pedidos_marcar_importado('00000000-0000-0000-0000-00000000e041', (select v from k where n='fb'),
  now()) $$,
  'P0001', 'La fecha de importación no puede ser anterior a la de generación', '7. no se importa antes de generar');
do $$ begin
  perform public.fn_pedidos_marcar_importado('00000000-0000-0000-0000-00000000e042', (select v from k where n='fb'),
    now() + interval '2 hours', '00000000-0000-0000-0000-0000000000c3');
end $$;
select is((select estado from public.pedidos_ficheros where id = (select v from k where n='fb')), 'IMPORTADO_LIDER',
          '8. la oficina marca el fichero como importado');
select is(public.fn_pedidos_marcar_importado('00000000-0000-0000-0000-00000000e042', (select v from k where n='fb'), now()),
          (select v from k where n='fb'), '9. repetir la misma clave no falla');
select throws_ok($$ select public.fn_pedidos_marcar_importado('00000000-0000-0000-0000-00000000e042', (select v from k where n='fa'), now()) $$,
  'P0001', 'La clave 00000000-0000-0000-0000-00000000e042 ya se usó con otros datos', '13. la misma clave con otro fichero: error');
update public.pedidos_ficheros set generado_en = now() - interval '1 hour', importado_en = now() - interval '30 minutes'
 where id = (select v from k where n='fb');
do $$ begin
  perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-00000000e050', (select v from k where n='t1'), 2,
    'El cliente solo tenía 2');
end $$;
select is((select string_agg(cambio || ' · ' || accion, ',' order by cambio) from public.v_pedidos_afectados
            where fichero_id = (select v from k where n='fb')),
          'AJUSTE DE ALCANCE · REVISAR EN EL ERP,RECTIFICACION · REVISAR EN EL ERP',
          '10. importado y cambiado después: REVISAR EN EL ERP');

-- Trabajo anulado: afecta a todo fichero que lo incluya
update public.trabajos set estado = 'ANULADO', cerrado_en = null where id = (select v from k where n='t2');
select is((select accion from public.v_pedidos_afectados where trabajo_id = (select v from k where n='t2') and cambio = 'TRABAJO ANULADO'),
          'REGENERAR', '11. trabajo anulado en un fichero generado: REGENERAR');

select ok(not has_table_privilege('anon', 'public.v_pedidos_afectados', 'select')
          and not has_function_privilege('anon', 'public.fn_pedidos_marcar_importado(uuid, bigint, timestamptz, uuid, text)', 'execute')
          and has_table_privilege('authenticated', 'public.v_pedidos_afectados', 'select'),
          '12. la oficina ve el aviso; anon no');

select * from finish();
rollback;
