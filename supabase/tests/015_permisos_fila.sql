-- Encargos #16 y #17 · Permisos por fila: anónimo, técnico, oficina y administración.
-- Se entra como cada rol con «set local role» y la sesión simulada en request.jwt.claims; el resultado
-- se guarda en una tabla temporal y se comprueba después como postgres. Solo datos ficticios (9001).
begin;
-- Fechas fijas de diciembre de 2026: «hoy» para la fecha de entrega (#247).
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(51);

-- ===== Datos (como postgres) =====
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000a4');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000000a1', 'Técnico uno', 'tecnico'),
  ('00000000-0000-0000-0000-0000000000a2', 'Técnico dos', 'tecnico'),
  ('00000000-0000-0000-0000-0000000000a3', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000000a4', 'Administración', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select v, c.id, 12, 'IDENTIFICADOS' from public.centros c, (values ('9001-01-01'), ('9001-01-02')) as x(v);
insert into public.servicios (plan_id, tipo, resultado, fecha) select id, 'MANTENIMIENTO', 'REALIZADO', date '2025-12-15' from public.planes;
insert into public.albaranes (serie, numero, fecha, plan_id, origen) values
  ('2', 'H-0001', date '2026-01-10', '9001-01-02', 'HISTORICO'),
  ('2', 'I-0001', date '2026-11-10', '9001-01-01', 'IMPORTADO');
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, v.m, v.s from public.centros c, (values ('CAP-600', 'A-001'), ('CAP-300', 'B-002'), ('CAP-600', 'C-003')) as v(m, s);

create temp table r (n text primary key, v text);
grant all on r to anon, authenticated;

-- Ejecuta una sentencia con los permisos de quien llama y devuelve «ok» o el error.
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end $$;
grant execute on function pg_temp.intentar(text) to anon, authenticated;

-- ===== Anónimo: ninguna tabla =====
set local role anon;
insert into r select 'anon_' || t, pg_temp.intentar(format('select count(*) from public.%I', t))
from unnest(array['usuarios', 'zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos',
                  'plan_equipos', 'trabajos', 'trabajo_alcance', 'trabajo_equipos', 'servicios', 'albaranes',
                  'salidas', 'paradas', 'rectificaciones', 'eventos', 'conflictos', 'fotos', 'pedidos_ficheros']) t;
insert into r values ('anon_escribe', pg_temp.intentar($$insert into public.zonas (codigo, nombre, nivel) values ('99', 'x', 1)$$));
insert into r values ('anon_funcion', pg_temp.intentar($$select public.fn_vencimientos(current_date)$$));
reset role;
select is((select count(*)::int from r where n like 'anon\_%' and n not in ('anon_escribe', 'anon_funcion') and v like 'permission denied%'),
          20, '1. anónimo: no lee ninguna de las 20 tablas');
select ok((select v from r where n = 'anon_escribe') like 'permission denied%', '2. anónimo: no escribe');
select ok((select v from r where n = 'anon_funcion') like 'permission denied%', '3. anónimo: no ejecuta funciones');

-- ===== Técnico uno abre y trabaja su trabajo =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into r values ('t1_planes', (select count(*)::text from public.planes));
insert into r values ('t1_abre', public.fn_trabajo_abrir('00000000-0000-0000-0000-00000000b001', '9001-01-01', 'MANTENIMIENTO',
  'IDENTIFICADOS', null, null,
  array[(select id from public.equipos where numero_serie = 'A-001'), (select id from public.equipos where numero_serie = 'B-002')],
  -- intenta firmar como el técnico dos: no sirve
  '00000000-0000-0000-0000-0000000000a2')::text);
insert into r values ('t1_recoge', pg_temp.intentar(format($$select public.fn_trabajo_recoger('00000000-0000-0000-0000-00000000b002', %s, date '2026-12-02')$$,
  (select v from r where n = 't1_abre'))));
insert into r values ('t1_termina', pg_temp.intentar(format($$select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-00000000b003', %s, date '2026-12-03', null, '00000000-0000-0000-0000-0000000000a2')$$,
  (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'A-001'))));
insert into r values ('t1_parcial', pg_temp.intentar(format($$select public.fn_trabajo_registrar_resultado('00000000-0000-0000-0000-00000000b004', %s, date '2026-12-03')$$,
  (select v from r where n = 't1_abre'))));
insert into r values ('t1_albaranes', (select string_agg(numero, ',') from public.albaranes));
insert into r values ('t1_pedidos', pg_temp.intentar($$select public.fn_pedidos_generar('00000000-0000-0000-0000-00000000b005', '{1}', date '2026-12-03')$$));
insert into r values ('t1_cambia_plan', pg_temp.intentar($$update public.planes set notas = 'cambiado' where id = '9001-01-01'$$));
insert into r values ('t1_borra', pg_temp.intentar($$delete from public.servicios where plan_id = '9001-01-01'$$));
insert into r values ('t1_vacia', pg_temp.intentar($$truncate public.eventos$$));
insert into r values ('t1_usuarios', (select count(*)::text from public.usuarios));
insert into r values ('t1_alta_usuario', pg_temp.intentar($$update public.usuarios set rol = 'administracion' where id = '00000000-0000-0000-0000-0000000000a1'$$));
insert into r values ('t1_venc', (select vencimiento::text from public.fn_vencimientos(date '2026-12-03') where plan_id = '9001-01-02'));
-- Escrituras directas, saltándose las funciones
insert into r values ('t1_servicio_directo', pg_temp.intentar(format($$insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion) values ('9001-01-02', %s, 'MANTENIMIENTO', 'REALIZADO', date '2026-12-03', date '2026-12-03')$$,
  (select v from r where n = 't1_abre'))));
insert into r values ('t1_rect_directa', pg_temp.intentar($$insert into public.rectificaciones (tabla, registro_id, motivo) values ('servicios', 1, 'x')$$));
insert into r values ('t1_evento_directo', pg_temp.intentar($$insert into public.eventos (clave_operacion, tipo, origen, datos) values (gen_random_uuid(), 'rectificar', 'MOVIL', '{"trabajo_id": 1}')$$));
insert into r values ('t1_fila_directa', pg_temp.intentar(format($$update public.trabajo_equipos set situacion = 'ENTREGADO' where trabajo_id = %s$$,
  (select v from r where n = 't1_abre'))));
insert into r values ('t1_interna', pg_temp.intentar($$select public.fn_evento_registrar(gen_random_uuid(), 'rectificar', 'x', '1', '{}', 'MOVIL', null)$$));
reset role;

select is((select v from r where n = 't1_planes'), '2', '4. técnico: ve los planes');
select ok((select v from r where n = 't1_servicio_directo') like 'new row violates row-level security%'
          or (select v from r where n = 't1_servicio_directo') like 'permission denied%',
          '31. técnico: no crea servicios directamente (solo con fn_trabajo_registrar_resultado)');
select ok((select v from r where n = 't1_rect_directa') not like 'ok' and (select v from r where n = 't1_evento_directo') not like 'ok',
          '32. técnico: no crea rectificaciones ni eventos directamente');
select is((select count(*)::int from public.trabajo_equipos where situacion = 'ENTREGADO'), 0,
          '33. técnico: no cambia filas de equipos directamente');
select ok((select v from r where n = 't1_interna') like 'permission denied%', '34. técnico: no llama a las funciones internas');
select is((select tecnico_id::text from public.trabajos where id = (select v from r where n = 't1_abre')::bigint),
          '00000000-0000-0000-0000-0000000000a1', '5. técnico: el trabajo que abre queda asignado a él');
select is((select v from r where n = 't1_recoge') || ' ' || (select v from r where n = 't1_termina') || ' ' || (select v from r where n = 't1_parcial'),
          'ok ok ok', '6. técnico: recoge, termina y registra en su trabajo abierto');
select is((select string_agg(distinct autor::text, ',') from public.eventos where clave_operacion::text like '00000000-0000-0000-0000-00000000b00%'),
          '00000000-0000-0000-0000-0000000000a1', '7. el autor es siempre el de la sesión, aunque se indique otro');
select is((select actualizado_por::text from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
            where e.numero_serie = 'A-001' and not te.anulado and te.situacion = 'TERMINADO'),
          '00000000-0000-0000-0000-0000000000a1', '8. y en la fila del equipo también');
select is((select v from r where n = 't1_albaranes'), 'H-0001', '9. técnico: solo ve albaranes históricos, no los del ERP');
select isnt((select v from r where n = 't1_pedidos'), 'ok', '10. técnico: no genera ficheros de pedidos');
select is((select coalesce(notas, '-') from public.planes where id = '9001-01-01'), '-', '11. técnico: no cambia planes');
select ok((select v from r where n = 't1_borra') like 'permission denied%', '12. técnico: no borra');
select ok((select v from r where n = 't1_vacia') like 'permission denied%', '13. técnico: no vacía tablas');
select is((select v from r where n = 't1_usuarios'), '1', '14. técnico: solo ve su cuenta');
select is((select rol from public.usuarios where id = '00000000-0000-0000-0000-0000000000a1'), 'tecnico',
          '15. técnico: no se cambia el rol');
select is((select v from r where n = 't1_venc'), '2027-01-10',
          '16. técnico: el vencimiento cuenta el albarán histórico (10/01/2026 → 10/01/2027)');

-- ===== Técnico dos: no ve ni toca el trabajo del uno =====
-- Los identificadores se toman antes de cambiar de rol (con su rol no los vería).
insert into r select 'id_e2', te.id::text from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
insert into r values ('t2_trabajos', (select count(*)::text from public.trabajos));
insert into r values ('t2_filas', (select count(*)::text from public.trabajo_equipos));
insert into r values ('t2_termina', pg_temp.intentar(format($$select public.fn_trabajo_equipo_terminar('00000000-0000-0000-0000-00000000b101', %s, date '2026-12-04')$$,
  (select v from r where n = 'id_e2'))));
reset role;
select is((select v from r where n = 't2_trabajos') || '/' || (select v from r where n = 't2_filas'), '0/0',
          '17. técnico dos: no ve el trabajo ni los equipos del técnico uno');
select is((select v from r where n = 't2_termina'), 'El trabajo ' || (select v from r where n = 't1_abre') || ' no es tuyo',
          '18. técnico dos: no termina equipos del técnico uno (rechazo explícito)');
select is((select situacion from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'B-002'),
          'RECOGIDO', '19. y la fila sigue igual');

-- ===== Oficina =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
insert into r values ('of_ve', (select count(*)::text from public.trabajos) || '/' || (select count(*)::text from public.albaranes)
                                || '/' || (select count(*)::text from public.usuarios));
insert into r values ('of_plan', pg_temp.intentar($$update public.planes set notas = 'oficina' where id = '9001-01-02'$$));
insert into r values ('of_rect', pg_temp.intentar(format($$select public.fn_rectificar('00000000-0000-0000-0000-00000000b201', 'trabajo_equipos', %s, 'Revisión de oficina', 'EN_TALLER')$$,
  (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id where e.numero_serie = 'A-001' and not te.anulado))));
insert into r values ('of_usuario', pg_temp.intentar($$update public.usuarios set nombre = 'x' where id = '00000000-0000-0000-0000-0000000000a2'$$));
insert into r values ('of_borra', pg_temp.intentar($$delete from public.albaranes where numero = 'I-0001'$$));
insert into r values ('of_servicio_directo', pg_temp.intentar($$update public.servicios set fecha = date '2020-01-01' where plan_id = '9001-01-01'$$));
insert into r values ('of_equipo_autor', pg_temp.intentar($$update public.equipos set creado_por = '00000000-0000-0000-0000-0000000000a2', modelo = 'CAP-600' where numero_serie = 'A-001'$$));
reset role;
select is((select count(*)::int from public.servicios where fecha = date '2020-01-01'), 0,
          '35. oficina: tampoco cambia servicios directamente (solo con las funciones)');
select ok((select creado_por is distinct from '00000000-0000-0000-0000-0000000000a2' from public.equipos where numero_serie = 'A-001'),
          '36. la autoría de alta no se puede cambiar');
select is((select v from r where n = 'of_ve'), '1/2/4', '20. oficina: ve todos los trabajos, albaranes y cuentas');
select is((select coalesce(notas, '-') from public.planes where id = '9001-01-02'), '-',
          '21. oficina: no cambia planes (desde #108, solo administración edita datos maestros)');
select is((select v from r where n = 'of_rect'), 'ok', '22. oficina: rectifica');
select is((select nombre from public.usuarios where id = '00000000-0000-0000-0000-0000000000a2'), 'Técnico dos',
          '23. oficina: no cambia cuentas');
select ok((select v from r where n = 'of_borra') like 'permission denied%', '24. oficina: no borra');

-- ===== Conflicto: el técnico no ve los eventos de la oficina, pero la puerta del móvil sí los detecta =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into r values ('t1_conflicto', public.fn_movil_enviar('00000000-0000-0000-0000-00000000b301', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_equipo_id', (select te.id from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
                                           where e.numero_serie = 'B-002'), 'situacion', 'PARCIAL'),
  now() - interval '1 hour') ->> 'estado');
insert into r values ('t1_ve_eventos_oficina', (select count(*)::text from public.eventos where autor = '00000000-0000-0000-0000-0000000000a3'));
reset role;
select is((select v from r where n = 't1_conflicto'), 'CONFLICTO', '25. técnico: la rectificación de la oficina abre conflicto');
select is((select v from r where n = 't1_ve_eventos_oficina'), '0', '26. sin que el técnico vea los eventos de la oficina');

-- ===== Revisión 2 de Codex =====
-- (a) La oficina aplica el conflicto: el registro queda a nombre del técnico; quién autorizó, en el conflicto
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
insert into r values ('of_aplica', pg_temp.intentar($$select public.fn_conflicto_resolver('00000000-0000-0000-0000-00000000b601',
  (select id from public.conflictos order by id desc limit 1), 'APLICAR', 'Vale lo del técnico')$$));
reset role;
select is((select v from r where n = 'of_aplica'), 'ok', '39. la oficina aplica el conflicto');
select is((select te.situacion || ' ' || te.actualizado_por from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
            where e.numero_serie = 'B-002' and not te.anulado),
          'PARCIAL 00000000-0000-0000-0000-0000000000a1', '40. lo aplicado queda a nombre del técnico que lo anotó');
select is((select c.resuelto_por::text || ' ' || (e.autor = '00000000-0000-0000-0000-0000000000a3') || ' '
                  || (select e2.autor::text from public.eventos e2 where e2.clave_operacion = (e.datos ->> 'clave_aplicada')::uuid)
             from public.conflictos c, public.eventos e
            where c.id = (select id from public.conflictos order by id desc limit 1)
              and e.clave_operacion = '00000000-0000-0000-0000-00000000b601'),
          '00000000-0000-0000-0000-0000000000a3 true 00000000-0000-0000-0000-0000000000a1',
          '41. y queda enlazado: autoriza la oficina, la anotación aplicada es del técnico');

-- (b) Reenvío con la clave de otra persona
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
insert into r values ('t2_clave_ajena', pg_temp.intentar($$select public.fn_movil_enviar('00000000-0000-0000-0000-00000000b301',
  'trabajo_equipo_situacion', '{}'::jsonb, now())$$));
reset role;
select is((select v from r where n = 't2_clave_ajena'), 'La clave 00000000-0000-0000-0000-00000000b301 ya se usó en otra operación',
          '42. no se reutiliza la clave de otra persona');

-- (c) y (d) Reenvío sin reescribir la hora; argumentos incompatibles
insert into r select 'id_e1v', te.id::text from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
 where e.numero_serie = 'A-001' and not te.anulado;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into r values ('t1_envia', public.fn_movil_enviar('00000000-0000-0000-0000-00000000b701', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_equipo_id', (select v from r where n = 'id_e1v')::bigint, 'situacion', 'PARCIAL'),
  now() + interval '1 minute') ->> 'estado');
insert into r values ('t1_reenvia', public.fn_movil_enviar('00000000-0000-0000-0000-00000000b701', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_equipo_id', (select v from r where n = 'id_e1v')::bigint, 'situacion', 'PARCIAL'),
  now() + interval '9 minutes') ->> 'estado');
insert into r values ('t1_incompatible', pg_temp.intentar(format($$select public.fn_movil_enviar('00000000-0000-0000-0000-00000000b702',
  'trabajo_equipo_situacion', '{"trabajo_equipo_id": %s, "trabajo_id": 999999, "situacion": "EN_TALLER"}'::jsonb, now())$$,
  (select v from r where n = 'id_e1v'))));
reset role;
select is((select ocurrido_en from public.eventos where clave_operacion = '00000000-0000-0000-0000-00000000b701'),
          now() + interval '1 minute', '43. un reenvío no reescribe la hora del dispositivo');
select is((select v from r where n = 't1_incompatible'), 'Argumentos incompatibles: el trabajo indicado no es el del registro',
          '44. se rechazan argumentos que señalan trabajos distintos');

-- (e) Trabajo reasignado por la oficina: el técnico anterior ya no rectifica
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000000a2' where id = (select v from r where n = 't1_abre')::bigint;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into r values ('t1_reasignado', pg_temp.intentar(format($$select public.fn_rectificar('00000000-0000-0000-0000-00000000b801',
  'trabajo_equipos', %s, 'Lo cambio', 'EN_TALLER')$$, (select v from r where n = 'id_e1v'))));
reset role;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000000a1' where id = (select v from r where n = 't1_abre')::bigint;
select is((select v from r where n = 't1_reasignado'), 'El trabajo ' || (select v from r where n = 't1_abre') || ' no es tuyo',
          '45. trabajo reasignado: el técnico anterior no rectifica');
select is((select anulado::text || ' ' || situacion from public.trabajo_equipos where id = (select v from r where n = 'id_e1v')::bigint),
          'false PARCIAL', '46. y el registro sigue intacto');

-- ===== Revisión 3 de Codex: reintentos con clave ajena, de otra operación o de un rol sin permiso =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
insert into r values ('t2_clave_recoger', pg_temp.intentar(format($$select public.fn_trabajo_recoger('00000000-0000-0000-0000-00000000b002', %s, date '2026-12-02')$$,
  (select v from r where n = 't1_abre'))));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into r values ('t1_otra_op', pg_temp.intentar(format($$select public.fn_trabajo_entregar('00000000-0000-0000-0000-00000000b002', %s, date '2026-12-02')$$,
  (select v from r where n = 't1_abre'))));
insert into r values ('t1_clave_oficina', pg_temp.intentar($$select public.fn_conflicto_resolver('00000000-0000-0000-0000-00000000b601', 1, 'APLICAR', 'x')$$));
insert into r values ('t1_misma', pg_temp.intentar(format($$select public.fn_trabajo_recoger('00000000-0000-0000-0000-00000000b002', %s, date '2026-12-02')$$,
  (select v from r where n = 't1_abre'))));
reset role;
select is((select v from r where n = 't2_clave_recoger'), 'La clave 00000000-0000-0000-0000-00000000b002 ya se usó en otra operación',
          '47. con la clave de otra persona no se obtiene su resultado');
select is((select v from r where n = 't1_otra_op'), 'La clave 00000000-0000-0000-0000-00000000b002 ya se usó en otra operación',
          '48. con una clave propia de otra operación tampoco');
select is((select v from r where n = 't1_clave_oficina'), 'Solo administración resuelve conflictos',
          '49. el rol se comprueba antes de mirar la clave');
select is((select v from r where n = 't1_misma'), 'ok', '50. el reintento legítimo (misma persona y operación) sigue funcionando');

-- ===== Trabajo cerrado: el técnico ya no rectifica =====
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select v from r where n = 't1_abre')::bigint;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into r values ('t1_rect_cerrado', pg_temp.intentar(format($$select public.fn_rectificar('00000000-0000-0000-0000-00000000b401', 'servicios', %s, 'Me equivoqué')$$,
  (select id from public.servicios where resultado = 'PARCIAL'))));
insert into r values ('t1_ve_cerrado', (select count(*)::text from public.trabajos));
reset role;
select is((select v from r where n = 't1_rect_cerrado'), 'Solo puedes rectificar tus registros mientras el trabajo está abierto',
          '27. técnico: no rectifica un trabajo cerrado');
select is((select v from r where n = 't1_ve_cerrado'), '1', '28. pero sigue viendo su trabajo cerrado');

-- ===== Administración: gestiona cuentas =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
insert into r values ('ad_usuario', pg_temp.intentar($$update public.usuarios set activo = false where id = '00000000-0000-0000-0000-0000000000a2'$$));
reset role;
select is((select activo from public.usuarios where id = '00000000-0000-0000-0000-0000000000a2'), false,
          '29. administración: da de baja una cuenta');

-- ===== Perfil inactivo: con sesión todavía válida, no hace nada =====
insert into r select 'id_e1', te.id::text from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
 where e.numero_serie = 'A-001' and not te.anulado;
update public.trabajos set estado = 'ABIERTO', cerrado_en = null where id = (select v from r where n = 't1_abre')::bigint;
update public.usuarios set activo = false where id = '00000000-0000-0000-0000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into r values ('in_ve', (select count(*)::text from public.trabajos) || '/' || public.fn_trabajo_es_mio((select v from r where n = 't1_abre')::bigint)::text);
insert into r values ('in_reintento', pg_temp.intentar(format($$select public.fn_trabajo_recoger('00000000-0000-0000-0000-00000000b002', %s, date '2026-12-02')$$,
  (select v from r where n = 't1_abre'))));
insert into r values ('in_opera', pg_temp.intentar(format($$select public.fn_trabajo_equipo_situacion('00000000-0000-0000-0000-00000000b501', %s, 'PARCIAL')$$,
  (select v from r where n = 'id_e1'))));
reset role;
select is((select v from r where n = 'in_ve'), '0/false', '37. perfil inactivo: no ve trabajos ni obtiene metadatos');
select is((select v from r where n = 'in_opera'), 'Usuario sin perfil activo', '38. perfil inactivo: no opera');
select is((select v from r where n = 'in_reintento'), 'Usuario sin perfil activo', '51. perfil inactivo: tampoco reutiliza sus claves');

-- Ninguna política para anónimos y RLS en todas las tablas
select is((select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity), 0,
          '30. RLS activado en todas las tablas');

select * from finish();
rollback;
