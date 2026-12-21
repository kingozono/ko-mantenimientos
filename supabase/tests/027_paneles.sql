-- Encargos #49 y #36 · Vistas del panel de oficina y de la situación de cada equipo.
-- Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000027a1'), ('00000000-0000-0000-0000-0000000027a2'),
  ('00000000-0000-0000-0000-0000000027a3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000027a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000027a2', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-0000000027a3', 'Otro técnico', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('01'), ('02')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-' || numero || '-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros;
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, 'Generador ficticio', 'FIC-' || c.numero || '-' || n from public.centros c, generate_series(1, 2) n;
insert into public.plan_equipos (plan_id, equipo_id)
select p.id, e.id from public.planes p join public.equipos e on e.centro_id = p.centro_id;
-- 9001-01-01: vencido (último servicio hace más de un año); 9001-02-01: al día
insert into public.servicios (plan_id, tipo, resultado, fecha) values
  ('9001-01-01', 'MANTENIMIENTO', 'REALIZADO', current_date - 400),
  ('9001-02-01', 'MANTENIMIENTO', 'REALIZADO', current_date - 30);
-- Trabajo abierto en 9001-01-01 con sus dos equipos: uno en taller y otro terminado
create temp table t0 as select public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000027b1', '9001-01-01', 'MANTENIMIENTO', 'IDENTIFICADOS', 2, null,
  array(select e.id from public.equipos e join public.centros c on c.id = e.centro_id where c.numero = '01' order by e.id),
  '00000000-0000-0000-0000-0000000027a1', 'OFICINA');
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000027a2';
update public.trabajo_equipos set situacion = 'EN_TALLER'
 where id = (select min(id) from public.trabajo_equipos);
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = current_date
 where id = (select max(id) from public.trabajo_equipos);

-- 9001-02-01: el mismo equipo en dos trabajos abiertos (revisión de #131). Su ubicación es una.
create temp table t1 as select public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000027b2', '9001-02-01', 'MANTENIMIENTO', 'IDENTIFICADOS', 1, null,
  array(select e.id from public.equipos e where e.numero_serie = 'FIC-02-1'),
  '00000000-0000-0000-0000-0000000027a1', 'OFICINA') as id;
create temp table t2 as select public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000027b3', '9001-02-01', 'REPARACION', 'IDENTIFICADOS', 1, null,
  array(select e.id from public.equipos e where e.numero_serie = 'FIC-02-1'),
  '00000000-0000-0000-0000-0000000027a1', 'OFICINA') as id;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000027a2' where id = (select id from t1);
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000027a3' where id = (select id from t2);
-- Las dos filas del mismo equipo en EN_TALLER: el panel debe contarlo una vez.
alter table public.trabajo_equipos disable trigger trabajo_equipos_guarda_custodia;   -- 2A: datos heredados (el mismo equipo en dos trabajos), de antes de la guarda
update public.trabajo_equipos set situacion = 'EN_TALLER' where trabajo_id in ((select id from t1), (select id from t2));
alter table public.trabajo_equipos enable trigger trabajo_equipos_guarda_custodia;

create temp table r (n text primary key, v text);
grant all on r to authenticated;
grant select on t1, t2 to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000027a1');
insert into r select 'dos', (select count(*)::text || ':' || string_agg(situacion || ':' || trabajos_abiertos || ':' || trabajo_tipo, ',')
  from public.v_equipos_situacion where numero_serie = 'FIC-02-1');
insert into r select 'sit', string_agg(numero_serie || ':' || situacion || ':' || coalesce(trabajo_pendientes::text, '-') || ':' || coalesce(prioridad, '-'), ',' order by numero_serie)
  from public.v_equipos_situacion;
insert into r select 'panel', format('%s/%s/%s/%s/%s/%s/%s', p2, vencidos, planes_activos, trabajos_abiertos, equipos_en_taller, equipos_por_entregar, trabajos_sin_tecnico)
  from public.v_panel_oficina;
insert into r select 'panel_dos', equipos_en_taller || '/' || equipos_por_entregar from public.v_panel_oficina;
insert into r select 'filas_panel', count(*)::text from public.v_panel_oficina;
insert into r select 'vence', (select vencimiento::text from public.v_equipos_situacion where numero_serie = 'FIC-02-2');
select pg_temp.como('00000000-0000-0000-0000-0000000027a2');
insert into r select 'te_ve', coalesce(string_agg(numero_serie || ':' || situacion, ',' order by numero_serie), '-')
  from public.v_equipos_situacion where trabajo_id is not null;
insert into r select 'te_otro', (select situacion || ':' || coalesce(trabajo_id::text, '-') || ':' || trabajo_visible::text
  from public.v_equipos_situacion where numero_serie = 'FIC-02-1');
insert into r select 'te2_fn', count(*)::text from public.fn_equipos_ubicacion()
  where trabajo_id is not null and trabajo_visible and trabajo_id <> (select id from t2);
select pg_temp.como('00000000-0000-0000-0000-0000000027a3');
insert into r select 'te3_datos', string_agg(concat_ws(':', situacion, coalesce(plan_id, '-'), coalesce(situacion_desde::text, '-'),
    coalesce(terminado_en::text, '-'), coalesce(donde_se_hace, '-'), coalesce(trabajos_abiertos::text, '-')), ',' order by equipo_id)
  from public.fn_equipos_ubicacion() where not trabajo_visible;
insert into r select 'te3_fn', string_agg(coalesce(trabajo_id::text, '-') || ':' || trabajo_visible::text, ',' order by equipo_id)
  from public.fn_equipos_ubicacion() where trabajo_id is distinct from (select id from t2);
-- El técnico 3 tiene el trabajo que fija la ubicación de FIC-02-1; el del técnico 2 no lo ve: recuento 1
insert into r select 'te3_n', (select trabajos_abiertos::text from public.fn_equipos_ubicacion()
  where trabajo_id = (select id from t2));
insert into r select 'te3_01', string_agg(numero_serie || ':' || situacion || ':' || trabajo_visible::text, ',' order by numero_serie)
  from public.v_equipos_situacion where numero_serie like 'FIC-01-%';
reset role;

select is((select v from r where n = 'sit'),
  'FIC-01-1:EN_TALLER:1:P2,FIC-01-2:TERMINADO:1:P2,FIC-02-1:EN_TALLER:1:-,FIC-02-2:EN_CLIENTE:-:-',
  '1. cada equipo: dónde está, qué le queda a su trabajo y la prioridad de su plan (vencido sin confirmar: P2)');
select is((select v from r where n = 'vence'), (current_date - 30 + interval '12 months')::date::text,
  '2. … y cuándo vence');
select is((select v from r where n = 'filas_panel'), '1', '3. el panel es una sola fila');
select is((select v from r where n = 'panel'), '1/1/2/3/2/1/0',
  '4. panel: P2 (vencido sin periodicidad confirmada), vencidos, planes activos, trabajos abiertos, en taller, por entregar y sin técnico');
select is((select v from r where n = 'te_ve'), 'FIC-01-1:EN_TALLER,FIC-01-2:TERMINADO',
  '5. el técnico ve los equipos de su trabajo');
select is((select v from r where n = 'dos'), '1:EN_TALLER:2:REPARACION',
  '11. un equipo en dos trabajos abiertos sale una vez, donde está de verdad (en taller, en la reparación)');
select is((select v from r where n = 'te_otro'), 'EN_TALLER:-:false',
  '12. el técnico del mantenimiento ve que el equipo está en taller, sin ver la reparación de otro técnico');
select is((select v from r where n = 'te3_01'), 'FIC-01-1:EN_TALLER:false,FIC-01-2:EN_TALLER:false',
  '13. otro técnico no ve el trabajo: ve los equipos en el taller (ubicación física), no EN_CLIENTE');
select ok(not has_function_privilege('anon', 'public.fn_equipos_ubicacion()', 'execute'), '14. anon no consulta ubicaciones');
select is((select v from r where n = 'panel_dos'), '2/1',
  '16. el panel cuenta una ubicación por equipo: el que está en dos trabajos cuenta una vez en taller');
select is((select v from r where n = 'te3_fn'), '-:false,-:false',
  '17. llamada directa a la función: el técnico no recibe ids de trabajos ajenos');
select is((select v from r where n = 'te3_datos'), 'EN_TALLER:-:-:-:-:-,EN_TALLER:-:-:-:-:-',
  '21. trabajo ajeno: solo la ubicación física, sin plan, fechas, lugar ni recuento');
select is((select v from r where n = 'te3_n'), '1',
  '23. el recuento solo cuenta los trabajos que ve quien consulta (oficina ve 2, el técnico 1)');
select is((select v from r where n = 'te2_fn'), '2', '18. … y el técnico del trabajo sí recibe los suyos');
select is((select count(*)::int from public.fn_equipos_ubicacion()), 3, '15. la ubicación sale una vez por equipo en trabajo abierto');
select ok(has_table_privilege('authenticated', 'public.v_panel_oficina', 'select'), '6. authenticated lee el panel');
select ok(not has_table_privilege('anon', 'public.v_panel_oficina', 'select'), '7. anon no lee el panel');
select ok(not has_table_privilege('anon', 'public.v_equipos_situacion', 'select'), '8. anon no lee la situación de equipos');
select ok(not has_table_privilege('authenticated', 'public.v_equipos_situacion', 'insert'), '9. nadie escribe en la vista');
select is((select reloptions::text from pg_class where oid = 'public.v_equipos_situacion'::regclass)
          || (select reloptions::text from pg_class where oid = 'public.v_panel_oficina'::regclass),
  '{security_invoker=true}{security_invoker=true}', '10. las dos vistas respetan los permisos de fila');

-- Trabajo sin técnico: cualquier técnico lo ve (como tecnico_lee) y la función da su id
update public.trabajos set tecnico_id = null where id = (select id from t2);
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000027a2');
insert into r select 'sin_tec', (select coalesce(trabajo_id::text, '-') || ':' || trabajo_visible::text || ':' || coalesce(trabajo_tipo, '-')
  from public.v_equipos_situacion where numero_serie = 'FIC-02-1')
  || '/' || (select (trabajo_id = (select id from t2))::text || ':' || trabajo_visible::text
  from public.fn_equipos_ubicacion() where trabajo_id is not distinct from (select id from t2));
reset role;
select is((select v from r where n = 'sin_tec'), (select id from t2)::text || ':true:REPARACION/true:true',
  '20. un trabajo sin técnico es visible para el técnico: id, tipo y progreso');

-- Reparación de taller terminada y mantenimiento en el centro terminado más tarde: manda el taller
-- (sigue pendiente de entrega). Revisión de #131.
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = current_date where trabajo_id = (select id from t2);
update public.trabajos set donde_se_hace = 'CENTRO' where id = (select id from t1);
-- El mantenimiento del centro se hizo en el cliente: el equipo nunca estuvo en nuestro poder (sin marca recibido_en; si hubiera pasado por el taller, mandaría su custodia).
update public.trabajo_equipos set situacion = 'EN_CLIENTE' where trabajo_id = (select id from t1);
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = current_date, actualizado_en = now() + interval '1 hour'
 where trabajo_id = (select id from t1);
insert into r select 'taller_manda', (select situacion || ':' || trabajo_tipo || ':' || donde_se_hace from public.v_equipos_situacion where numero_serie = 'FIC-02-1');
select is((select v from r where n = 'taller_manda'), 'TERMINADO:REPARACION:TALLER',
  '22. un mantenimiento en el centro no sustituye la ubicación de taller pendiente de entrega');

-- Un equipo terminado en un trabajo hecho en el centro no está pendiente de entrega
update public.trabajos set donde_se_hace = 'CENTRO' where plan_id = '9001-01-01';
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000027a1');
insert into r select 'centro', equipos_en_taller || '/' || equipos_por_entregar from public.v_panel_oficina;
reset role;
select is((select v from r where n = 'centro'), '1/1', '19. por entregar: solo el terminado en la reparación de taller, no el del trabajo en el centro');
-- Terminado en dos trabajos de taller y entregado desde uno más tarde. Hasta el 2A «la entrega mandaba» (revisión de #131);
-- desde la decisión de administración del 21/12 (encargo 2A), la entrega en un trabajo NO borra la custodia del otro.
update public.trabajos set donde_se_hace = 'TALLER' where id = (select id from t1);
update public.trabajo_equipos set situacion = 'ENTREGADO', entregado_en = current_date, actualizado_en = now() + interval '2 hours'
 where trabajo_id = (select id from t1);
insert into r select 'entrega_manda', (select situacion || ':' || trabajo_tipo from public.v_equipos_situacion where numero_serie = 'FIC-02-1');
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000027a1');
insert into r select 'entrega_panel', equipos_por_entregar::text from public.v_panel_oficina;
reset role;
select is((select v from r where n = 'entrega_manda'), 'TERMINADO:REPARACION',
  '24. (2A) una entrega en un trabajo ya no anula el TERMINADO de otro trabajo de taller: sigue bajo su custodia');
select is((select v from r where n = 'entrega_panel'), '1', '25. (2A) … y el panel lo sigue contando por entregar');
-- La entrega la hizo un trabajo que ya se cerró y el otro trabajo de taller sigue con TERMINADO
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = (select id from t1);
insert into r select 'cerrado_sit', (select situacion || ':' || trabajo_tipo from public.v_equipos_situacion where numero_serie = 'FIC-02-1');
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000027a1');
insert into r select 'cerrado_panel', equipos_por_entregar::text from public.v_panel_oficina;
reset role;
select is((select v from r where n = 'cerrado_sit'), 'TERMINADO:REPARACION',
  '26. (2A) con el trabajo de la entrega ya cerrado, el otro trabajo sigue mandando: TERMINADO en su reparación');
select is((select v from r where n = 'cerrado_panel'), '1', '27. (2A) … y se sigue contando por entregar (hasta que se entregue desde la reparación)');
-- Un plan dado de baja (baja lógica) no cuenta en las cifras del panel (revisión de #131)
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000027a1');
insert into r select 'antes_baja', vencidos || '/' || planes_activos from public.v_panel_oficina;
reset role;
update public.planes set activo = false, baja_en = now() where id = '9001-01-01';
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000027a1');
insert into r select 'tras_baja', vencidos || '/' || planes_activos from public.v_panel_oficina;
reset role;
select is((select v from r where n = 'antes_baja') || ' → ' || (select v from r where n = 'tras_baja'), '1/2 → 0/1',
  '28. el plan dado de baja deja de contar como vencido y como activo');
select * from finish();
rollback;
