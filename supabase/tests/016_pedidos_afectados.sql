-- Encargo #51 · Pedidos afectados por una rectificación. Solo datos ficticios (cliente 9001).
-- Dentro de la prueba now() es fijo: las horas de generación se fijan a mano para ordenar los hechos.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000c1'), ('00000000-0000-0000-0000-0000000000c3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000000c1', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-0000000000c3', 'Oficina', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '01', 'Centro ficticio' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select v, c.id, 12, 'CANTIDAD', 3 from public.centros c, (values ('9001-01-01'), ('9001-01-02'), ('9001-01-03')) as x(v);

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
  -- 10/12/2026: en un trabajo de taller, el equipo se recoge antes de terminarlo.
  perform public.fn_trabajo_recoger('00000000-0000-0000-0000-00000000e029', (select v from k where n='t1'), date '2026-12-02');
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
  'P0001', 'Solo administración puede realizar esta operación del pedido', '6. el técnico no marca importaciones');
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
          'RETIRAR Y REGENERAR SIN ESE TRABAJO', '11. trabajo anulado en un fichero generado: retirar y regenerar sin él');

-- ===== Revisión de Codex =====
-- (a) Quedan otros trabajos: se retira A y se genera otro con el vigente (t1)
select throws_ok($$ select public.fn_pedidos_retirar('00000000-0000-0000-0000-00000000e060', (select v from k where n='fa'), ' ') $$,
  'P0001', 'Retirar un fichero de pedidos necesita un motivo', '14. retirar exige motivo');
do $$ begin
  perform public.fn_pedidos_retirar('00000000-0000-0000-0000-00000000e061', (select v from k where n='fa'), 'Trabajo anulado');
end $$;
select is((select count(*)::int from public.v_pedidos_afectados where fichero_id = (select v from k where n='fa')), 0,
          '15. retirado A, su aviso desaparece (estado ANULADO, con evento)');
select throws_ok($$ select public.fn_pedidos_retirar('00000000-0000-0000-0000-00000000e061', (select v from k where n='fb'), 'x') $$,
  'P0001', 'La clave 00000000-0000-0000-0000-00000000e061 ya se usó con otros datos', '16. la misma clave con otro fichero: error');
select throws_ok($$ select public.fn_pedidos_retirar('00000000-0000-0000-0000-00000000e062', (select v from k where n='fb'), 'x') $$,
  'P0001', null, '17. un fichero ya importado no se retira: se revisa en el ERP');

-- (b) Único trabajo anulado: se retira y no hay nada que regenerar
insert into k values ('t3', public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000e070', '9001-01-03', 'MANTENIMIENTO', 'CANTIDAD', 1, 'generador'));
insert into k select 'fd', fichero_id from public.fn_pedidos_generar('00000000-0000-0000-0000-00000000e071',
  array[(select v from k where n='t3')], date '2026-12-04');
update public.trabajos set estado = 'ANULADO' where id = (select v from k where n='t3');
select is((select accion from public.v_pedidos_afectados where fichero_id = (select v from k where n='fd')),
          'RETIRAR Y REGENERAR SIN ESE TRABAJO', '18. fichero con un solo trabajo anulado: retirar');
do $$ begin
  perform public.fn_pedidos_retirar('00000000-0000-0000-0000-00000000e072', (select v from k where n='fd'), 'Único trabajo anulado');
end $$;
select is((select count(*)::int from public.v_pedidos_afectados where fichero_id = (select v from k where n='fd')), 0,
          '19. retirado, sin aviso');

-- (c) Importado: generar otro fichero con el trabajo NO quita el aviso; confirmar la revisión sí
insert into k select 'fe', fichero_id from public.fn_pedidos_generar('00000000-0000-0000-0000-00000000e080',
  array[(select v from k where n='t1')], date '2026-12-05');
update public.pedidos_ficheros set generado_en = now() + interval '1 hour' where id = (select v from k where n='fe');
select is((select count(*)::int from public.v_pedidos_afectados where fichero_id = (select v from k where n='fb') and accion = 'REVISAR EN EL ERP'), 2,
          '20. el importado sigue avisando aunque haya un fichero posterior sin importar');
select throws_ok($$ select public.fn_pedidos_confirmar_revision('00000000-0000-0000-0000-00000000e090', (select v from k where n='fe'), 'x') $$,
  'P0001', null, '21. solo se confirma la revisión de un fichero importado');
do $$ begin
  perform public.fn_pedidos_confirmar_revision('00000000-0000-0000-0000-00000000e091', (select v from k where n='fb'),
    'Pedido corregido en el ERP');
end $$;
select is((select count(*)::int from public.v_pedidos_afectados where fichero_id = (select v from k where n='fb')), 0,
          '22. confirmada la revisión en el ERP, el aviso desaparece');

-- (d) Revisión de Codex: una anulación posterior a la revisión vuelve a avisar
update public.trabajos set estado = 'ANULADO' where id = (select v from k where n='t1');
select is((select string_agg(cambio || ' · ' || accion, ',') from public.v_pedidos_afectados
            where fichero_id = (select v from k where n='fb')),
          'TRABAJO ANULADO · REVISAR EN EL ERP', '23. importar → rectificar → confirmar revisión → anular: vuelve el aviso');
select ok((select anulado_en is not null from public.trabajos where id = (select v from k where n='t1')),
          '24. la anulación queda fechada');
update public.trabajos set anulado_en = null, notas = 'edición posterior' where id = (select v from k where n='t1');
select ok((select anulado_en is not null from public.trabajos where id = (select v from k where n='t1')),
          '25. el momento de la anulación no se puede borrar ni cambiar a mano');

-- La oficina anula desde la app (rol authenticated), con su función: la tabla ya no se escribe directamente (20270101190000)
insert into k values ('t4', public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000e0a0', '9001-01-03', 'MANTENIMIENTO', 'CANTIDAD', 1, 'generador'));
grant select on k to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","role":"authenticated"}', true);
select public.fn_trabajo_anular('00000000-0000-0000-0000-00000000e0a9', (select v from k where n='t4'), 'Abierto por error');
reset role;
select ok((select anulado_en is not null from public.trabajos where id = (select v from k where n='t4')),
          '26. anulado por la oficina desde la app: queda fechado');

select ok(not has_table_privilege('anon', 'public.v_pedidos_afectados', 'select')
          and not has_function_privilege('anon', 'public.fn_pedidos_marcar_importado(uuid, bigint, timestamptz, uuid, text)', 'execute')
          and has_table_privilege('authenticated', 'public.v_pedidos_afectados', 'select'),
          '12. la oficina ve el aviso; anon no');

select * from finish();
rollback;
