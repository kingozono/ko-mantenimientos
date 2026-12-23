-- Anular un trabajo (encargo de administración del 23/12/2026): fn_trabajo_anular. Solo datos ficticios 9001.
-- El escenario se monta con las funciones de la aplicación (abrir, terminar, resultado, cerrar, recoger, no realizado,
-- prever transporte, generar pedido). Las salidas y paradas se insertan como en 052_cambios_ruta.
begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000001050a1'), ('00000000-0000-0000-0000-0000001050a2'), ('00000000-0000-0000-0000-0000001050a3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000001050a1', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-0000001050a2', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-0000001050a3', 'Técnico ficticio', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '05' from public.clientes;
-- Planes 01–07 en el centro; el 08 en el taller.
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista, situacion, donde_se_hace)
select '9001-05-0' || n, c.id, 12, 'CANTIDAD', 2, 'ACTIVO', case when n = 8 then 'TALLER' else 'CENTRO' end
from public.centros c cross join generate_series(1, 8) n;

create temp table k (n text primary key, v bigint);
grant select on k to authenticated;
create function pg_temp.k(x text) returns bigint language sql as $$ select v from k where n = x $$;
create function pg_temp.abrir(c text, plan text, cant int) returns bigint language sql as $$
  select public.fn_trabajo_abrir(c::uuid, plan, 'MANTENIMIENTO', 'CANTIDAD', cant, null, '{}', '00000000-0000-0000-0000-0000001050a2') $$;
create function pg_temp.fila(t bigint) returns bigint language sql as $$
  select min(id) from public.trabajo_equipos where trabajo_id = t and not anulado and situacion = 'EN_CLIENTE' $$;

-- a: trabajo del centro sin actividad, con visitas en varias salidas y un pedido ya generado.
insert into k values ('a', pg_temp.abrir('00000000-0000-0000-0000-000000105001', '9001-05-01', 1));
insert into public.salidas (fecha, tecnico_id, estado) values
  ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000001050a3', 'CONFIRMADA'),
  ((now() at time zone 'Europe/Madrid')::date + 1, '00000000-0000-0000-0000-0000001050a3', 'PREPARADA'),
  ((now() at time zone 'Europe/Madrid')::date - 7, '00000000-0000-0000-0000-0000001050a3', 'CERRADA');
insert into k select 's_' || lower(estado), id from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion) values
  (pg_temp.k('s_confirmada'), '9001-05-01', pg_temp.k('a'), 1, 'MANTENIMIENTO_CENTRO', 'CONFIRMADA'),
  (pg_temp.k('s_confirmada'), '9001-05-01', pg_temp.k('a'), 2, 'MANTENIMIENTO_CENTRO', 'APLAZADA'),
  (pg_temp.k('s_preparada'),  '9001-05-01', pg_temp.k('a'), 1, 'MANTENIMIENTO_CENTRO', 'PENDIENTE'),
  (pg_temp.k('s_cerrada'),    '9001-05-01', pg_temp.k('a'), 1, 'MANTENIMIENTO_CENTRO', 'CONFIRMADA');
insert into k select 'p_conf', id from public.paradas where salida_id = pg_temp.k('s_confirmada') and orden = 1;
insert into k select 'p_apl',  id from public.paradas where salida_id = pg_temp.k('s_confirmada') and orden = 2;
insert into k select 'p_prep', id from public.paradas where salida_id = pg_temp.k('s_preparada');
insert into k select 'p_cerr', id from public.paradas where salida_id = pg_temp.k('s_cerrada');
insert into k select 'fa', fichero_id from public.fn_pedidos_generar('00000000-0000-0000-0000-000000105010',
  array[pg_temp.k('a')], date '2026-12-01');

-- b: PARCIAL vigente (1 de 2 equipos terminado en el centro, resultado no completo).
insert into k values ('b', pg_temp.abrir('00000000-0000-0000-0000-000000105020', '9001-05-02', 2));
select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000105021', pg_temp.fila(pg_temp.k('b')),
  current_date, 1, '00000000-0000-0000-0000-0000001050a2');
select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-000000105022', pg_temp.k('b'), current_date, false,
  null, null, '00000000-0000-0000-0000-0000001050a2');
insert into k select 'b_serv', id from public.servicios where trabajo_id = pg_temp.k('b') and resultado = 'PARCIAL';

-- c: REALIZADO y abierto. d: REALIZADO y cerrado.
insert into k values ('c', pg_temp.abrir('00000000-0000-0000-0000-000000105030', '9001-05-03', 1));
select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000105031', pg_temp.fila(pg_temp.k('c')),
  current_date, 1, '00000000-0000-0000-0000-0000001050a2');
select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-000000105032', pg_temp.k('c'), current_date, true,
  null, null, '00000000-0000-0000-0000-0000001050a2');
insert into k values ('d', pg_temp.abrir('00000000-0000-0000-0000-000000105040', '9001-05-04', 1));
select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-000000105041', pg_temp.fila(pg_temp.k('d')),
  current_date, 1, '00000000-0000-0000-0000-0000001050a2');
select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-000000105042', pg_temp.k('d'), current_date, true,
  null, null, '00000000-0000-0000-0000-0000001050a2');
select public.fn_trabajo_cerrar('00000000-0000-0000-0000-000000105043', pg_temp.k('d'), null, '00000000-0000-0000-0000-0000001050a2');

-- e: visita ya empezada a registrar hoy (no realizado). f: transporte previsto. g: equipos recogidos (taller).
insert into k values ('e', pg_temp.abrir('00000000-0000-0000-0000-000000105050', '9001-05-05', 1));
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
values (pg_temp.k('s_confirmada'), '9001-05-05', pg_temp.k('e'), 3, 'MANTENIMIENTO_CENTRO', 'CONFIRMADA');
select public.fn_trabajo_no_realizado('00000000-0000-0000-0000-000000105051', pg_temp.k('e'), current_date, 'Centro cerrado',
  '00000000-0000-0000-0000-0000001050a1');
insert into k values ('f', pg_temp.abrir('00000000-0000-0000-0000-000000105060', '9001-05-06', 1));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000001050a2","role":"authenticated"}', true);
select public.fn_transporte_prever('00000000-0000-0000-0000-000000105061', pg_temp.k('f'), 'ENTRADA', 'AGENCIA_NUESTRA',
  'Agencia ficticia', null, 1, current_date, null);
select set_config('request.jwt.claims', '', true);
insert into k values ('g', pg_temp.abrir('00000000-0000-0000-0000-000000105070', '9001-05-08', 2));
select public.fn_trabajo_recoger('00000000-0000-0000-0000-000000105071', pg_temp.k('g'), current_date,
  '00000000-0000-0000-0000-0000001050a2');

-- ===== safeupdate, como en la API de Supabase (si este Postgres lo trae; la imagen de la CI sí): todo UPDATE con WHERE =====
create temp table su (estado text);
do $$
declare v_ruta text; v_error text := '';
begin
  foreach v_ruta in array array['safeupdate', '$libdir/plugins/safeupdate'] loop
    begin
      execute format('load %L', v_ruta);
      insert into su values ('cargado');
      return;
    exception when others then
      v_error := v_error || v_ruta || ': ' || sqlerrm || '; ';
    end;
  end loop;
  insert into su values ('no disponible (' || v_error || ')');
end $$;
select diag('safeupdate: ' || (select estado from su));

-- ===== Permisos =====
select ok(not has_function_privilege('anon', 'public.fn_trabajo_anular(uuid, bigint, text, uuid, text)', 'execute'),
  '1. anon no puede ejecutar fn_trabajo_anular');
select ok(has_function_privilege('authenticated', 'public.fn_trabajo_anular(uuid, bigint, text, uuid, text)', 'execute'),
  '2. authenticated sí (la propia función exige administración)');
select is((select prosecdef and proconfig @> array['search_path=""'] from pg_proc
            where oid = 'public.fn_trabajo_anular(uuid, bigint, text, uuid, text)'::regprocedure), true,
  '3. SECURITY DEFINER con search_path vacío');

-- ===== Quién y con qué =====
select throws_ok($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105100', pg_temp.k('a'), 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a2') $$, 'P0001', 'Solo administración anula trabajos', '4. la oficina no anula');
select throws_ok($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105101', pg_temp.k('a'), 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a3') $$, 'P0001', 'Solo administración anula trabajos', '5. el técnico no anula');
select throws_ok($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105102', pg_temp.k('a'), 'Motivo largo') $$,
  'P0001', 'Solo administración anula trabajos', '6. sin autor no se anula');
-- Con sesión manda la sesión: una oficina con sesión no se hace pasar por administración con p_autor.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000001050a2","role":"authenticated"}', true);
select throws_ok($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105103', pg_temp.k('a'), 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a1') $$, 'P0001', 'Solo administración anula trabajos', '7. con sesión de oficina, p_autor no cuenta');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105104', pg_temp.k('a'), '  abc  ',
  '00000000-0000-0000-0000-0000001050a1') $$, 'P0001',
  'Para anular un trabajo hay que escribir el motivo (mínimo 5 caracteres)', '8. motivo de menos de 5 caracteres (tras recortar)');
select throws_ok($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105105', pg_temp.k('a'), null,
  '00000000-0000-0000-0000-0000001050a1') $$, 'P0001',
  'Para anular un trabajo hay que escribir el motivo (mínimo 5 caracteres)', '9. sin motivo');
select throws_ok($$ select public.fn_trabajo_anular(null, pg_temp.k('a'), 'Motivo largo', '00000000-0000-0000-0000-0000001050a1') $$,
  'P0001', 'Falta la clave de la operación', '10. sin clave');
select throws_ok($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105106', -1, 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a1') $$, 'P0001', 'El trabajo -1 no existe', '11. trabajo inexistente');

-- ===== Lo que impide anular =====
select throws_ok(format($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105110', %s, 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a1') $$, pg_temp.k('d')), 'P0001',
  format('El trabajo T-%s está cerrado: se rectifica, no se anula', lpad(pg_temp.k('d')::text, 5, '0')), '12. cerrado: se rectifica, no se anula');
select throws_ok(format($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105111', %s, 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a1') $$, pg_temp.k('c')), 'P0001',
  'No se puede anular: el trabajo tiene registrado su servicio REALIZADO. Rectifícalo antes o cierra el trabajo',
  '13. con servicio REALIZADO vigente no se anula');
select throws_ok(format($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105112', %s, 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a1') $$, pg_temp.k('g')), 'P0001',
  'No se puede anular: el trabajo tiene 2 equipo(s) fuera del cliente (recogidos, en el taller o terminados sin entregar). Entrégalos o rectifica antes de anular',
  '14. con equipos recogidos no se anula, y dice cuántos');
select throws_ok(format($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105113', %s, 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a1') $$, pg_temp.k('f')), 'P0001',
  'No se puede anular: el trabajo tiene 1 transporte(s) previsto(s) o en camino. Anúlalos o recíbelos antes',
  '15. con un transporte previsto no se anula');
select throws_like(format($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105114', %s, 'Motivo largo',
  '00000000-0000-0000-0000-0000001050a1') $$, pg_temp.k('e')),
  'No se puede anular: la visita 3 de la salida del % ya se ha empezado a registrar', '16. con una visita ya empezada no se anula');
select is((select string_agg(estado, ',' order by id) from public.trabajos where id in (pg_temp.k('c'), pg_temp.k('d'), pg_temp.k('e'),
  pg_temp.k('f'), pg_temp.k('g'))), 'ABIERTO,CERRADO,ABIERTO,ABIERTO,ABIERTO', '17. los rechazos no cambian nada');
select is((select count(*)::int from public.eventos where tipo in ('trabajo_anular', 'parada_cancelar')), 0, '18. ni dejan eventos');

-- ===== Anular a: visitas, evento y pedido =====
select is(public.fn_trabajo_anular('00000000-0000-0000-0000-000000105120', pg_temp.k('a'), '  Abierto por error  ',
  '00000000-0000-0000-0000-0000001050a1'), pg_temp.k('a'), '19. devuelve el id del trabajo');
select is((select estado from public.trabajos where id = pg_temp.k('a')), 'ANULADO', '20. el trabajo queda ANULADO');
select isnt((select anulado_en from public.trabajos where id = pg_temp.k('a')), null, '21. con su momento (disparador)');
select is((select cancelada_motivo from public.paradas where id = pg_temp.k('p_conf')), 'Trabajo anulado: Abierto por error',
  '22. la visita de la salida confirmada queda cancelada con el motivo');
select is((select cancelada_por from public.paradas where id = pg_temp.k('p_conf')), '00000000-0000-0000-0000-0000001050a1'::uuid,
  '23. y con quién la canceló');
select is((select cancelada_motivo from public.paradas where id = pg_temp.k('p_prep')), 'Trabajo anulado: Abierto por error',
  '24. la visita de la salida preparada también');
select is((select count(*)::int from public.paradas where id in (pg_temp.k('p_apl'), pg_temp.k('p_cerr')) and cancelada_en is not null), 0,
  '25. la aplazada y la de la salida cerrada no se tocan');
select is((select count(*)::int from public.eventos where tipo = 'parada_cancelar' and datos ->> 'trabajo_id' = pg_temp.k('a')::text), 2,
  '26. un evento parada_cancelar por cada visita cancelada');
select is((select datos - 'peticion' - 'paradas_canceladas' from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000105120'),
  jsonb_build_object('motivo', 'Abierto por error', 'estado_anterior', 'ABIERTO', 'plan_id', '9001-05-01', 'tipo', 'MANTENIMIENTO',
                     'n_paradas_canceladas', 2, 'servicio_parcial_anulado', null, 'rectificacion_id', null),
  '27. evento trabajo_anular con motivo, estado anterior y recuentos');
select is((select tipo || '|' || tabla || '|' || registro_id || '|' || autor || '|' || origen from public.eventos
            where clave_operacion = '00000000-0000-0000-0000-000000105120'),
  'trabajo_anular|trabajos|' || pg_temp.k('a') || '|00000000-0000-0000-0000-0000001050a1|OFICINA', '28. evento del trabajo, con autor y origen');
select is((select cambio || '|' || accion || '|' || motivo || '|' || autor from public.v_pedidos_afectados where fichero_id = pg_temp.k('fa')),
  'TRABAJO ANULADO|RETIRAR Y REGENERAR SIN ESE TRABAJO|Abierto por error|00000000-0000-0000-0000-0000001050a1',
  '29. el pedido generado sale en pedidos afectados, con quién y por qué');

-- Reintentos
select is(public.fn_trabajo_anular('00000000-0000-0000-0000-000000105120', pg_temp.k('a'), 'Abierto por error',
  '00000000-0000-0000-0000-0000001050a1'), pg_temp.k('a'), '30. reintento con la misma clave: mismo resultado');
select is((select count(*)::int from public.eventos where tipo in ('trabajo_anular', 'parada_cancelar')), 3, '31. sin repetir nada');
select throws_like($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105120', pg_temp.k('a'), 'Otro motivo distinto',
  '00000000-0000-0000-0000-0000001050a1') $$, 'La clave % ya se usó con otros datos', '32. misma clave con otros datos: se rechaza');
select throws_ok(format($$ select public.fn_trabajo_anular('00000000-0000-0000-0000-000000105121', %s, 'Abierto por error',
  '00000000-0000-0000-0000-0000001050a1') $$, pg_temp.k('a')), 'P0001',
  format('El trabajo T-%s ya está anulado', lpad(pg_temp.k('a')::text, 5, '0')), '33. otra clave sobre el ya anulado: se rechaza');

-- El plan queda libre: se puede abrir otro mantenimiento.
select lives_ok($$ insert into k values ('a2', pg_temp.abrir('00000000-0000-0000-0000-000000105122', '9001-05-01', 1)) $$,
  '34. el plan queda sin trabajo abierto y admite uno nuevo');
select ok(pg_temp.k('a2') > pg_temp.k('a'), '35. el número nuevo sigue la numeración (no reutiliza el anulado)');

-- ===== Anular b: el PARCIAL vigente se anula con su rectificación =====
select is((select estado from public.v_vencimientos where plan_id = '9001-05-02'), 'PARCIAL — COMPLETAR', '36. antes: PARCIAL — COMPLETAR');
select is(public.fn_trabajo_anular('00000000-0000-0000-0000-000000105130', pg_temp.k('b'), 'Cliente da de baja el servicio',
  '00000000-0000-0000-0000-0000001050a1'), pg_temp.k('b'), '37. con un PARCIAL vigente se anula');
select is((select anulado from public.servicios where id = pg_temp.k('b_serv')), true, '38. el PARCIAL queda anulado');
select is((select motivo || '|' || autor from public.rectificaciones where tabla = 'servicios' and registro_id = pg_temp.k('b_serv')),
  'Trabajo anulado: Cliente da de baja el servicio|00000000-0000-0000-0000-0000001050a1', '39. con su rectificación (autor y motivo)');
select isnt((select estado from public.v_vencimientos where plan_id = '9001-05-02'), 'PARCIAL — COMPLETAR',
  '40. el plan deja de estar en PARCIAL — COMPLETAR');
select is((select (datos ->> 'servicio_parcial_anulado')::bigint from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000105130'),
  pg_temp.k('b_serv'), '41. el evento dice qué servicio anuló');
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.k('b') and anulado), 0,
  '42. las filas de equipos no se tocan');

select * from finish();
rollback;
