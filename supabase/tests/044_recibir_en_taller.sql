-- Recibir en taller (#238) con la operación existente trabajo_equipo_situacion: sin migración.
-- Fija el comportamiento en el que se apoya la pantalla. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000ae01'), ('00000000-0000-0000-0000-00000000ae02');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000ae01','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000ae02','Técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('01'),('02')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',2 from public.centros c;
-- Trabajo del plan 01: lo trae el cliente (sigue EN_CLIENTE). Trabajo del plan 02: recogido en una salida aún abierta.
insert into public.trabajos(plan_id,tipo) values ('9001-01-01','MANTENIMIENTO'),('9001-02-01','MANTENIMIENTO');
insert into public.trabajo_equipos(trabajo_id,cantidad,situacion)
select t.id,2,case t.plan_id when '9001-01-01' then 'EN_CLIENTE' else 'RECOGIDO' end from public.trabajos t;
insert into public.salidas(id,fecha,estado) overriding system value values (9101,date '2026-12-04','CONFIRMADA');
insert into public.paradas(salida_id,plan_id,orden,accion,confirmacion) values (9101,'9001-02-01',1,'RECOGIDA','CONFIRMADA');

create temp table k(n text primary key, v bigint);
insert into k select 'f1', te.id from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id where t.plan_id='9001-01-01';
insert into k select 'f2', te.id from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id where t.plan_id='9001-02-01';
insert into k select 't1', id from public.trabajos where plan_id='9001-01-01';

-- 1-3. Lo trae el cliente: el técnico anota la recepción desde el móvil (con trabajo_id, como la pantalla)
select is(public.fn_movil_enviar('00000000-0000-4000-8000-0000000002e1', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_id', (select v from k where n='t1'), 'trabajo_equipo_id', (select v from k where n='f1'),
    'situacion', 'EN_TALLER', 'nota', 'Recibido en taller · Lo trae el cliente'),
  now(), '00000000-0000-0000-0000-00000000ae02') ->> 'estado', 'REGISTRADA', '1. EN_CLIENTE se recibe en el taller');
select is((select situacion from public.trabajo_equipos where id=(select v from k where n='f1')), 'EN_TALLER', '2. la fila queda EN_TALLER');
select is((select datos->>'nota' from public.eventos where tipo='trabajo_equipo_situacion' and registro_id=(select v from k where n='f1')::text),
  'Recibido en taller · Lo trae el cliente', '3. el evento guarda cómo llegó');

-- 4. Reintento con la misma clave: no duplica el evento
select public.fn_movil_enviar('00000000-0000-4000-8000-0000000002e1', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_id', (select v from k where n='t1'), 'trabajo_equipo_id', (select v from k where n='f1'),
    'situacion', 'EN_TALLER', 'nota', 'Recibido en taller · Lo trae el cliente'),
  now(), '00000000-0000-0000-0000-00000000ae02');
select is((select count(*)::int from public.eventos where tipo='trabajo_equipo_situacion' and registro_id=(select v from k where n='f1')::text),
  1, '4. el reintento no duplica');

-- 5. Un trabajo_id que no es el de la fila se rechaza (no se recibe en otro trabajo)
select throws_ok($$ select public.fn_movil_enviar('00000000-0000-4000-8000-0000000002e2', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_id', (select v from k where n='t1'), 'trabajo_equipo_id', (select v from k where n='f2'),
    'situacion', 'EN_TALLER'), now(), '00000000-0000-0000-0000-00000000ae02') $$,
  'P0001', null, '5. no se recibe una fila de otro trabajo');

-- 6-8. Recogido que llega antes del cierre: se recibe y el cierre posterior no lo mueve otra vez
select is(public.fn_movil_enviar('00000000-0000-4000-8000-0000000002e3', 'trabajo_equipo_situacion',
  jsonb_build_object('trabajo_equipo_id', (select v from k where n='f2'), 'situacion', 'EN_TALLER', 'nota', 'Recibido en taller · Lo trae el técnico'),
  now(), '00000000-0000-0000-0000-00000000ae02') ->> 'estado', 'REGISTRADA', '6. RECOGIDO se recibe antes del cierre');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ae01","role":"authenticated"}',true);
set local role authenticated;
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-0000000002e4', 9101), 0, '7. el cierre ya no mueve equipos (no hay doble llegada)');
reset role;
select is((select situacion from public.trabajo_equipos where id=(select v from k where n='f2')), 'EN_TALLER', '8. sigue EN_TALLER');

-- 9. Terminado no se «recibe»: hay que rectificar
update public.trabajo_equipos set situacion='TERMINADO', terminado_en=date '2026-12-05' where id=(select v from k where n='f2');
select throws_ok($$ select public.fn_trabajo_equipo_situacion('00000000-0000-4000-8000-0000000002e5', (select v from k where n='f2'),
  'EN_TALLER', null, '00000000-0000-0000-0000-00000000ae02', 'MOVIL') $$, 'P0001', null, '9. un equipo terminado no se vuelve a recibir');
select * from finish();
rollback;
