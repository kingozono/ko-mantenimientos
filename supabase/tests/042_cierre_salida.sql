-- Cierre de salida y llegada al taller (06/12/2026). Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000ac01'), ('00000000-0000-0000-0000-00000000ac02'),
  ('00000000-0000-0000-0000-00000000ac03');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000ac01','Administración ficticia','administracion'),
 ('00000000-0000-0000-0000-00000000ac02','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000ac03','Técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('01'),('02'),('03')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',2 from public.centros c;
-- Trabajo 1: plan 9001-01-01 (parada sin trabajo_id), 2 recogidos. Trabajo 2: plan 9001-02-01 (parada aplazada), recogido.
-- Trabajo 3: plan 9001-03-01 (parada de ENTREGA, no de recogida), recogido.
insert into public.trabajos(plan_id,tipo) values ('9001-01-01','MANTENIMIENTO'),('9001-02-01','MANTENIMIENTO'),('9001-03-01','MANTENIMIENTO');
insert into public.trabajo_equipos(trabajo_id,cantidad,situacion)
select t.id,2,'RECOGIDO' from public.trabajos t;
insert into public.salidas(id,fecha,estado) overriding system value values (9001,date '2026-12-04','CONFIRMADA'),(9002,date '2026-12-05','PREPARADA');
-- #359 (auditoría): la salida trae lo que recogió ese día; las recogidas registradas (su evento, con sus filas) son de esa fecha.
insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen)
select gen_random_uuid(), 'trabajo_recoger', 'trabajos', t.id::text,
       jsonb_build_object('fecha', '2026-12-04', 'filas', 1,
         'equipos', (select jsonb_agg(jsonb_build_object('fila', te.id, 'equipo_id', te.equipo_id, 'cantidad', te.cantidad))
                       from public.trabajo_equipos te where te.trabajo_id = t.id)), 'MOVIL'
  from public.trabajos t;
insert into public.paradas(salida_id,plan_id,orden,accion,confirmacion) values
 (9001,'9001-01-01',1,'RECOGIDA','PENDIENTE'),
 (9001,'9001-02-01',2,'RECOGIDA','APLAZADA'),
 (9001,'9001-03-01',3,'ENTREGA','CONFIRMADA');

-- El técnico no puede cerrar
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac03","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-0000000000b1', 9001) $$, 'P0001', null, 'El técnico no puede cerrar una salida');

-- Oficina cierra: pasa a CERRADA y solo llega el trabajo con parada de recogida no aplazada
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac02","role":"authenticated"}',true);
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-0000000000b2', 9001), 2, 'Cierra y llegan 2 equipos al taller');
reset role;
select is((select estado from public.salidas where id=9001), 'CERRADA', 'La salida queda CERRADA');
select is((select situacion from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id where t.plan_id='9001-01-01'), 'EN_TALLER', 'Recogida sin trabajo_id: llega por el plan');
select is((select situacion from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id where t.plan_id='9001-02-01'), 'RECOGIDO', 'Parada aplazada: no llega');
select is((select situacion from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id where t.plan_id='9001-03-01'), 'RECOGIDO', 'Parada de entrega: no llega');
select is((select count(*)::int from public.eventos where tipo='salida_cerrar'), 1, 'Queda un evento de cierre');
select is((select (datos->>'equipos')::int from public.eventos where tipo='salida_cerrar'), 2, 'El evento cuenta los equipos llegados');

-- Reintento con la misma clave: no duplica ni cambia nada
set local role authenticated;
select is(public.fn_salida_cerrar('00000000-0000-4000-8000-0000000000b2', 9001), 2, 'El reintento devuelve lo mismo');
reset role;
select is((select count(*)::int from public.eventos where tipo='salida_cerrar'), 1, 'El reintento no duplica el evento');

-- Una salida sin confirmar o ya cerrada no se cierra
set local role authenticated;
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-0000000000b3', 9002) $$, 'P0001', null, 'Una salida preparada no se cierra');
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-0000000000b4', 9001) $$, 'P0001', null, 'Una salida ya cerrada no se cierra otra vez');
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-0000000000b2', 9002) $$, 'P0001', null, 'La misma clave con otra salida se rechaza');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac01","role":"authenticated"}',true);
select throws_ok($$ select public.fn_salida_cerrar('00000000-0000-4000-8000-0000000000b5', 123456) $$, 'P0001', null, 'Una salida que no existe falla');
select * from finish();
rollback;
