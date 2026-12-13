-- Propuesta para #310 (P0 de R13 sobre e8d73d3): una visita CANCELADA no cuenta para el cierre de salida
-- (ni atribuye ni compite) y lo recogido sigue a la vista para confirmar la llegada. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);
insert into auth.users(id) values ('00000000-0000-0000-0000-000000064a01'),('00000000-0000-0000-0000-000000064a02');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-000000064a01','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-000000064a02','Técnico ficticio A','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('41'),('42'),('43')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',1 from public.centros c;
insert into public.trabajos(plan_id,tipo) values ('9001-41-01','MANTENIMIENTO'),('9001-42-01','MANTENIMIENTO'),('9001-43-01','MANTENIMIENTO');
insert into public.trabajo_equipos(trabajo_id,cantidad,situacion) select id,1,'RECOGIDO' from public.trabajos;
create function pg_temp.recogida(p_plan text, p_fecha date) returns void language sql as $$
  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
  select gen_random_uuid(), 'trabajo_recoger', 'trabajos', t.id::text,
         jsonb_build_object('fecha', p_fecha, 'filas', 1, 'equipos', jsonb_build_array(jsonb_build_object('fila', te.id, 'cantidad', 1))),
         'MOVIL', '00000000-0000-0000-0000-000000064a02'
    from public.trabajos t join public.trabajo_equipos te on te.trabajo_id = t.id where t.plan_id = p_plan $$;
select pg_temp.recogida('9001-41-01','2026-12-04');
select pg_temp.recogida('9001-42-01','2026-12-05');
select pg_temp.recogida('9001-43-01','2026-12-06');
insert into public.salidas(id,fecha,estado,tecnico_id) overriding system value values
 (9641,date '2026-12-04','CONFIRMADA','00000000-0000-0000-0000-000000064a02'),  -- solo una visita cancelada
 (9642,date '2026-12-05','CONFIRMADA','00000000-0000-0000-0000-000000064a02'),  -- la visita buena
 (9643,date '2026-12-05','CONFIRMADA','00000000-0000-0000-0000-000000064a02'),  -- la misma, cancelada (no compite)
 (9644,date '2026-12-06','EN_CURSO','00000000-0000-0000-0000-000000064a02');    -- en curso, solo cancelada
insert into public.paradas(salida_id,plan_id,orden,accion,confirmacion,cancelada_en,cancelada_por,cancelada_motivo) values
 (9641,'9001-41-01',1,'RECOGIDA','CONFIRMADA',now(),'00000000-0000-0000-0000-000000064a01','Cancelada por el cliente (ficticio)'),
 (9642,'9001-42-01',1,'RECOGIDA','CONFIRMADA',null,null,null),
 (9643,'9001-42-01',1,'RECOGIDA','CONFIRMADA',now(),'00000000-0000-0000-0000-000000064a01','Duplicada (ficticio)'),
 (9644,'9001-43-01',1,'RECOGIDA','CONFIRMADA',now(),'00000000-0000-0000-0000-000000064a01','Cancelada (ficticio)');
create temp view sit as select t.plan_id, te.id, te.situacion from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id;
grant select on sit to authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000064a01","role":"authenticated"}',true);
set local role authenticated;

-- 1–2. Atribución: una salida cuya única visita está cancelada no trae nada al cerrar.
select is(public.fn_salida_cerrar(gen_random_uuid(), 9641), 0, '1. cerrar una salida con la visita cancelada no trae equipos');
select is((select situacion from sit where plan_id='9001-41-01'), 'RECOGIDO', '2. el equipo sigue recogido (de camino)');
-- 3. ...y queda a la vista para confirmar la llegada.
select ok(exists (select 1 from public.v_recogidos_sin_salida v join sit on sit.id = v.trabajo_equipo_id where sit.plan_id='9001-41-01'),
  '3. lo recogido sigue en «recogidos sin salida»');
-- 4–5. Competencia: la cancelada del mismo día no convierte en dudosa la buena.
select is(public.fn_salida_cerrar(gen_random_uuid(), 9642), 1, '4. la salida con la visita buena trae su equipo');
select is((select situacion from sit where plan_id='9001-42-01'), 'EN_TALLER', '5. el equipo llega al taller');
-- 6–7. Una salida en curso con la visita cancelada no esconde lo recogido.
select ok(exists (select 1 from public.v_recogidos_sin_salida v join sit on sit.id = v.trabajo_equipo_id where sit.plan_id='9001-43-01'),
  '6. una visita cancelada de una salida en curso no oculta el recogido');
select is((select situacion from sit where plan_id='9001-43-01'), 'RECOGIDO', '7. sin cierre, sigue recogido');
reset role;
select * from finish();
rollback;
