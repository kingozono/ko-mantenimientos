-- Auditoría 13/12, #359 (P0-05 y P1-02): cerrar una salida solo trae lo que ESA salida recogió (procedencia de la
-- recogida: su fecha y su técnico); lo que no se acredita queda recogido y a la vista para confirmar la llegada.
-- Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);
insert into auth.users(id) values ('00000000-0000-0000-0000-000000058a01'), ('00000000-0000-0000-0000-000000058a02'),
  ('00000000-0000-0000-0000-000000058a03'), ('00000000-0000-0000-0000-000000058a04'), ('00000000-0000-0000-0000-000000058a05'),
  ('00000000-0000-0000-0000-000000058a06');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-000000058a01','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-000000058a02','Técnico ficticio A','tecnico'),
 ('00000000-0000-0000-0000-000000058a03','Técnico ficticio B','tecnico'),
 ('00000000-0000-0000-0000-000000058a04','Administración ficticia','administracion');
-- 058a05: perfil desactivado con sesión válida. 058a06: sesión sin perfil.
insert into public.usuarios(id,nombre,rol,activo) values ('00000000-0000-0000-0000-000000058a05','Oficina ficticia de baja','oficina',false);
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('01'),('02'),('03'),('04')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',1 from public.centros c;
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('05'),('06'),('07'),('08')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',1 from public.centros c where c.numero in ('05','06','07','08');
-- Plan 01: mantenimiento y reparación a la vez, cada uno con 1 equipo recogido.
-- Plan 02: un mantenimiento recogido, con dos salidas sin trabajo asignado (ambigüedad).
-- Plan 03: recogido sin ninguna salida (taller directo). Plan 04: se recogerá después de cerrar su salida.
insert into public.trabajos(plan_id,tipo) values ('9001-01-01','MANTENIMIENTO'),('9001-01-01','REPARACION'),
  ('9001-05-01','MANTENIMIENTO'),('9001-05-01','REPARACION'),
  ('9001-02-01','MANTENIMIENTO'),('9001-03-01','MANTENIMIENTO'),('9001-04-01','MANTENIMIENTO'),('9001-06-01','MANTENIMIENTO');
insert into public.trabajo_equipos(trabajo_id,cantidad,situacion)
select t.id,1,case when t.plan_id in ('9001-04-01','9001-06-01') then 'EN_CLIENTE' else 'RECOGIDO' end from public.trabajos t;
create temp table k(n text primary key, v bigint);
insert into k select 'mant', id from public.trabajos where plan_id='9001-01-01' and tipo='MANTENIMIENTO';
insert into k select 'rep',  id from public.trabajos where plan_id='9001-01-01' and tipo='REPARACION';
insert into k select 'p2',   id from public.trabajos where plan_id='9001-02-01';
insert into k select 'p4',   id from public.trabajos where plan_id='9001-04-01';
insert into k select 'm5',   id from public.trabajos where plan_id='9001-05-01' and tipo='MANTENIMIENTO';
insert into k select 'r5',   id from public.trabajos where plan_id='9001-05-01' and tipo='REPARACION';
insert into k select 'p3',   id from public.trabajos where plan_id='9001-03-01';
insert into k select 'p6',   id from public.trabajos where plan_id='9001-06-01';
-- Procedencia: las recogidas ya registradas (su evento, como el de fn_trabajo_recoger) con su fecha, su técnico y las
-- filas exactas que recogieron (datos.equipos).
create function pg_temp.recogida(p_t text, p_fecha date, p_autor uuid) returns void language sql as $$
  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
  select gen_random_uuid(), 'trabajo_recoger', 'trabajos', (select v from k where n = p_t)::text,
         jsonb_build_object('fecha', p_fecha, 'filas', count(*),
           'equipos', jsonb_agg(jsonb_build_object('fila', te.id, 'equipo_id', te.equipo_id, 'cantidad', te.cantidad))),
         'MOVIL', p_autor
    from public.trabajo_equipos te where te.trabajo_id = (select v from k where n = p_t) and not te.anulado and te.situacion = 'RECOGIDO' $$;
select pg_temp.recogida('mant', '2026-12-04', '00000000-0000-0000-0000-000000058a02');   -- la hizo A (salida 9201)
select pg_temp.recogida('rep',  '2026-12-04', '00000000-0000-0000-0000-000000058a03');   -- la hizo B (salida 9202)
select pg_temp.recogida('p2',   '2026-12-05', '00000000-0000-0000-0000-000000058a03');   -- del 05/12 (salida 9204)
select pg_temp.recogida('m5',   '2026-12-08', '00000000-0000-0000-0000-000000058a02');   -- del día de 9208; r5 sin recogida registrada
create temp view sit as
select t.plan_id, t.tipo, te.situacion from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id;
grant select on sit, k to authenticated;

-- Mismo día, dos técnicos: A sin trabajo asignado (plan 01), B con la reparación vinculada (en curso).
insert into public.salidas(id,fecha,estado,tecnico_id) overriding system value values
 (9201,date '2026-12-04','CONFIRMADA','00000000-0000-0000-0000-000000058a02'),
 (9202,date '2026-12-04','EN_CURSO','00000000-0000-0000-0000-000000058a03'),
 (9203,date '2026-12-04','CONFIRMADA','00000000-0000-0000-0000-000000058a02'),
 (9204,date '2026-12-05','CONFIRMADA','00000000-0000-0000-0000-000000058a03'),
 (9205,date '2026-12-03','ANULADA',null),
 (9206,date '2026-12-06','CONFIRMADA',null),
 (9207,date '2026-12-07','PREPARADA',null),
 (9208,date '2026-12-08','CONFIRMADA',null);
insert into public.paradas(salida_id,plan_id,trabajo_id,orden,accion,confirmacion) values
 (9201,'9001-01-01',null,1,'RECOGIDA','CONFIRMADA'),
 (9202,'9001-01-01',(select v from k where n='rep'),1,'RECOGIDA','CONFIRMADA'),
 (9203,'9001-02-01',null,1,'RECOGIDA','CONFIRMADA'),
 (9204,'9001-02-01',null,1,'RECOGIDA','CONFIRMADA'),
 -- Una salida anulada y una parada aplazada no reclaman nada.
 (9205,'9001-01-01',null,1,'RECOGIDA','CONFIRMADA'),
 (9207,'9001-01-01',(select v from k where n='mant'),1,'RECOGIDA','APLAZADA'),
 (9206,'9001-04-01',null,1,'RECOGIDA','CONFIRMADA'),
 (9208,'9001-05-01',null,1,'RECOGIDA','CONFIRMADA');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a01","role":"authenticated"}',true);
set local role authenticated;

-- 1-5. P0-05 (caso de la auditoría): cerrar A solo trae el mantenimiento; la reparación de B sigue intacta.
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058b01', 9201), 1, '1. cerrar A trae 1 equipo, no 2');
select is((select situacion from sit where plan_id='9001-01-01' and tipo='MANTENIMIENTO'), 'EN_TALLER', '2. el mantenimiento de A llega al taller');
select is((select situacion from sit where plan_id='9001-01-01' and tipo='REPARACION'), 'RECOGIDO', '3. la reparación de B no se mueve');
select is((select datos->'sin_resolver' from public.eventos where tipo='salida_cerrar' and registro_id='9201'),
  jsonb_build_array((select v from k where n='rep')), '4. el evento deja constancia del trabajo que reclamaba otra salida');
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058b02', 9202), 1, '5. cerrar B trae su reparación');
select is((select situacion from sit where plan_id='9001-01-01' and tipo='REPARACION'), 'EN_TALLER', '6. la reparación llega al cerrar B');

-- 7-10. Dos salidas (días distintos) sin trabajo para el mismo plan: cada una trae solo lo que recogió ella.
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058b03', 9203), 0, '7. la recogida es de otro día (otra salida): no se mueve nada');
select is((select situacion from sit where plan_id='9001-02-01'), 'RECOGIDO', '8. sigue recogido, de camino');
select is((select datos->'sin_resolver' from public.eventos where tipo='salida_cerrar' and registro_id='9203'),
  jsonb_build_array((select v from k where n='p2')), '9. y queda escrito como sin resolver');
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058b04', 9204), 1, '10. al cerrar la salida de su recogida (05/12, técnico B), llega');

-- 11. Reintento con la misma clave: devuelve lo mismo, sin otro evento.
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058b01', 9201), 1, '11. el reintento devuelve lo mismo');
reset role;
select is((select count(*)::int from public.eventos where tipo='salida_cerrar'), 4, '12. un evento por cierre, sin duplicados');

-- 21-24. Una salida sin trabajo y DOS trabajos abiertos del mismo plan: solo llega el que tiene su recogida de ese día;
-- el otro (sin recogida acreditada) no se mueve.
set local role authenticated;
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058b06', 9208), 1, '21. solo llega el trabajo con la recogida de esa salida');
reset role;
select is((select string_agg(tipo || ':' || situacion, ' ' order by tipo) from sit where plan_id='9001-05-01'),
  'MANTENIMIENTO:EN_TALLER REPARACION:RECOGIDO', '22. la reparación (sin recogida acreditada) sigue recogida, de camino');
select is((select datos->'sin_resolver' from public.eventos where tipo='salida_cerrar' and registro_id='9208'),
  jsonb_build_array((select v from k where n='r5')), '23. y queda escrita como sin resolver');
select is((select count(*)::int from public.v_recogidos_sin_salida where plan_id='9001-05-01'), 1,
  '24. y a la vista en el taller para confirmar la llegada');

-- 13-20. P1-02: lo recogido sin salida en curso se ve para confirmar la llegada.
select is((select count(*)::int from public.v_recogidos_sin_salida where plan_id='9001-03-01' and not tras_cierre), 1,
  '13. recogido sin ninguna salida: a la vista');
-- Cerrar la salida del plan 04 con su equipo aún en el cliente (cero equipos); la recogida llega después.
set local role authenticated;
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058b05', 9206), 0, '14. la salida se cierra con cero equipos');
reset role;
select is(public.fn_movil_enviar('00000000-0000-4000-8000-000000058c01', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', (select v from k where n='p4'), 'fecha', '2026-12-06'),
  now(), '00000000-0000-0000-0000-000000058a02') ->> 'estado', 'APLICADA', '15. la recogida tardía se acepta (no se pierde)');
select is((select situacion from sit where plan_id='9001-04-01'), 'RECOGIDO', '16. queda recogida, no llega sola al taller');
select is((select tras_cierre from public.v_recogidos_sin_salida where plan_id='9001-04-01'), true,
  '17. a la vista, marcada como recogida tras el cierre');
select is((select count(*)::int from public.v_recogidos_sin_salida where plan_id in ('9001-01-01','9001-02-01')), 0,
  '18. lo que ya llegó no aparece');
-- Confirmar la llegada física con la operación existente: deja de aparecer.
select is(public.fn_movil_enviar('00000000-0000-4000-8000-000000058c02', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_id', (select v from k where n='p4'),
    'trabajo_equipo_id', (select te.id from public.trabajo_equipos te where te.trabajo_id=(select v from k where n='p4')),
    'situacion', 'EN_TALLER', 'nota', 'Recibido en taller'),
  now(), '00000000-0000-0000-0000-000000058a02') ->> 'estado', 'APLICADA', '19. el taller confirma la llegada');
select is((select count(*)::int from public.v_recogidos_sin_salida where plan_id='9001-04-01'), 0, '20. y deja de aparecer');
-- 25-31. Permisos por rol y dos cierres (dos dispositivos) de la misma salida con claves distintas.
insert into public.salidas(id,fecha,estado) overriding system value values (9209,date '2026-12-09','CONFIRMADA');
insert into public.paradas(salida_id,plan_id,trabajo_id,orden,accion,confirmacion) values (9209,'9001-03-01',null,1,'RECOGIDA','CONFIRMADA');
select pg_temp.recogida('p3', '2026-12-09', '00000000-0000-0000-0000-000000058a02');
set local role anon;
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-000000058d01', 9209) $$, '42501', null,
  '25. sin sesión (anónimo): sin permiso');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a06","role":"authenticated"}',true);
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-000000058d02', 9209) $$, 'P0001', null,
  '26. sesión sin perfil: no cierra');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a05","role":"authenticated"}',true);
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-000000058d03', 9209) $$, 'P0001', null,
  '27. perfil desactivado con sesión válida: no cierra');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a02","role":"authenticated"}',true);
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-000000058d04', 9209) $$, 'P0001', 'Perfil sin permiso para cerrar una salida',
  '28. técnico: no cierra');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a04","role":"authenticated"}',true);
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058d05', 9209), 1, '29. administración cierra (llega el único trabajo del plan)');
-- Otro dispositivo (oficina) cierra la misma salida con otra clave: la fila de la salida está bloqueada y ya CERRADA.
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a01","role":"authenticated"}',true);
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-000000058d06', 9209) $$, 'P0001',
  'Solo se puede cerrar una salida confirmada (estado actual: CERRADA)', '30. el segundo cierre (otra clave) se rechaza');
reset role;
select is((select count(*)::int from public.eventos where tipo='salida_cerrar' and registro_id='9209')
            || '/' || (select count(*)::int from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id
                        where t.plan_id='9001-03-01' and te.situacion='EN_TALLER' and not te.anulado), '1/1',
  '31. un solo evento y el equipo movido una sola vez');

-- 32-37. Regresión cruzada (dictamen R13 sobre e7a5bf6): A (con el trabajo enlazado) se cierra a cero; la recogida de A
-- se sincroniza después; B, del día siguiente y sin trabajo en el mismo plan, se cierra sin haber recogido nada.
insert into public.salidas(id,fecha,estado,tecnico_id) overriding system value values
 (9210,date '2026-12-10','CONFIRMADA','00000000-0000-0000-0000-000000058a02'),
 (9211,date '2026-12-11','CONFIRMADA',null);
insert into public.paradas(salida_id,plan_id,trabajo_id,orden,accion,confirmacion) values
 (9210,'9001-06-01',(select v from k where n='p6'),1,'RECOGIDA','CONFIRMADA'),
 (9211,'9001-06-01',null,1,'RECOGIDA','CONFIRMADA');
set local role authenticated;
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058e01', 9210), 0, '32. A se cierra a cero (el equipo sigue en el cliente)');
reset role;
-- La sincroniza el técnico de A desde su móvil (su sesión).
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a02","role":"authenticated"}',true);
select is(public.fn_movil_enviar('00000000-0000-4000-8000-000000058e02', 'trabajo_recoger',
  jsonb_build_object('trabajo_id', (select v from k where n='p6'), 'fecha', '2026-12-10'),
  now(), '00000000-0000-0000-0000-000000058a02') ->> 'estado', 'APLICADA', '33. la recogida de A (su fecha y su técnico) se sincroniza después');
select is((select tras_cierre from public.v_recogidos_sin_salida where plan_id='9001-06-01'), true,
  '34. a la vista para la oficina aunque B esté en curso (no es de B), marcada como tras el cierre');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a01","role":"authenticated"}',true);
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058e03', 9211), 0, '35. cerrar B: cero entradas (B no recogió nada)');
reset role;
select is((select situacion from sit where plan_id='9001-06-01'), 'RECOGIDO', '36. el equipo de A sigue recogido, pendiente de confirmar la llegada');
select is((select datos->'sin_resolver' from public.eventos where tipo='salida_cerrar' and registro_id='9211'),
  jsonb_build_array((select v from k where n='p6')), '37. el cierre de B lo deja escrito como sin resolver');

-- 38-45. Dos recogidas parciales del MISMO trabajo (dictamen R13 sobre c65e9d2): cada fila llega con la salida de SU recogida.
insert into public.trabajos(plan_id,tipo) values ('9001-07-01','MANTENIMIENTO'),('9001-08-01','MANTENIMIENTO');
insert into k select 'p7', id from public.trabajos where plan_id='9001-07-01';
insert into k select 'p8', id from public.trabajos where plan_id='9001-08-01';
insert into public.trabajo_equipos(trabajo_id,cantidad,situacion) select v,1,'EN_CLIENTE' from k where n in ('p7','p8');
insert into public.salidas(id,fecha,estado,tecnico_id) overriding system value values
 (9212,date '2026-12-12','CONFIRMADA','00000000-0000-0000-0000-000000058a02'),
 (9213,date '2026-12-12','CONFIRMADA','00000000-0000-0000-0000-000000058a02');
insert into public.paradas(salida_id,plan_id,trabajo_id,orden,accion,confirmacion) values
 (9212,'9001-07-01',(select v from k where n='p7'),1,'RECOGIDA','CONFIRMADA'),
 (9213,'9001-08-01',(select v from k where n='p8'),1,'RECOGIDA','CONFIRMADA');
create function pg_temp.recoger_movil(p_clave uuid, p_t text, p_fecha text, p_tecnico uuid) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_tecnico, 'role', 'authenticated')::text, true);
  return public.fn_movil_enviar(p_clave, 'trabajo_recoger', jsonb_build_object('trabajo_id', (select v from k where n = p_t), 'fecha', p_fecha,
    'filas', (select jsonb_agg(jsonb_build_object('fila', te.id, 'cantidad', te.cantidad)) from public.trabajo_equipos te
               where te.trabajo_id = (select v from k where n = p_t) and not te.anulado and te.situacion = 'EN_CLIENTE')),
    now(), p_tecnico) ->> 'estado';
end $$;
-- p7: la salida A (técnico A, 12/12) recoge X. Después la oficina amplía (Y) y otro técnico (B) recoge Y el mismo día.
select is(pg_temp.recoger_movil('00000000-0000-4000-8000-000000058f01', 'p7', '2026-12-12', '00000000-0000-0000-0000-000000058a02'),
  'APLICADA', '38. A recoge X (su recogida registra la fila X)');
do $$ begin perform public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000058f02', (select v from k where n='p7'), 2,
  'Ampliación ficticia', '00000000-0000-0000-0000-000000058a04'); end $$;
select is(pg_temp.recoger_movil('00000000-0000-4000-8000-000000058f03', 'p7', '2026-12-12', '00000000-0000-0000-0000-000000058a03'),
  'APLICADA', '39. otra recogida (técnico B) recoge Y en el mismo trabajo');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a01","role":"authenticated"}',true);
set local role authenticated;
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058f04', 9212), 1, '40. cerrar A trae 1 equipo (X), no 2');
reset role;
select is((select string_agg(te.situacion || ':' || te.cantidad, ' ' order by te.id) from public.trabajo_equipos te
            where te.trabajo_id = (select v from k where n='p7') and not te.anulado), 'EN_TALLER:1 RECOGIDO:1',
  '41. X en el taller; Y (de otra recogida) sigue recogida');
select is((select datos->'filas_sin_resolver' from public.eventos where tipo='salida_cerrar' and registro_id='9212'),
  (select jsonb_agg(te.id) from public.trabajo_equipos te where te.trabajo_id = (select v from k where n='p7') and te.situacion='RECOGIDO'),
  '42. el cierre deja escrita Y como fila sin resolver');
select is((select count(*)::int from public.v_recogidos_sin_salida where plan_id='9001-07-01' and not tras_cierre), 1,
  '43. Y queda a la vista para confirmar la llegada');
-- p8 (flujo normal): dos recogidas parciales del mismo trabajo, las dos de la salida (mismo técnico y día): llegan las dos.
select is(pg_temp.recoger_movil('00000000-0000-4000-8000-000000058f05', 'p8', '2026-12-12', '00000000-0000-0000-0000-000000058a02')
  || '/' || (select 'ampliado' from (select public.fn_trabajo_alcance_ajustar('00000000-0000-0000-0000-000000058f06', (select v from k where n='p8'), 2,
       'Ampliación ficticia', '00000000-0000-0000-0000-000000058a04')) x)
  || '/' || pg_temp.recoger_movil('00000000-0000-4000-8000-000000058f07', 'p8', '2026-12-12', '00000000-0000-0000-0000-000000058a02'),
  'APLICADA/ampliado/APLICADA', '44. dos recogidas parciales de la misma salida');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000058a01","role":"authenticated"}',true);
set local role authenticated;
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-000000058f08', 9213), 2, '45. cerrar su salida trae las 2 filas (las dos son suyas)');
reset role;
select * from finish();
rollback;
