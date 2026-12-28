-- #173: baja efectiva y reactivación con datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users(id) values ('00000000-0000-0000-0000-00000000ab01');
insert into public.usuarios(id,nombre,rol)
values ('00000000-0000-0000-0000-00000000ab01','Administración ficticia','administracion');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero)
select id,n from public.clientes cross join (values ('01'),('02')) as x(n) where codigo_erp='9001';
insert into public.planes(id,centro_id, periodicidad_meses)
select '9001-'||numero||'-01', id, 12 from public.centros;
insert into public.salidas(fecha) values (date '2026-12-03');
select public.fn_trabajo_abrir(gen_random_uuid(),'9001-01-01','MANTENIMIENTO','CANTIDAD',1);
insert into public.paradas(salida_id,plan_id,trabajo_id,orden,accion)
select s.id,w.plan_id,w.id,1,'RECOGIDA' from public.salidas s cross join public.trabajos w;

select ok((select activo_efectivo from public.fn_vencimientos(date '2026-12-03')
 where plan_id='9001-01-01'), 'La función devuelve la actividad efectiva');
select is((select count(*) from public.v_vencimientos), 2::bigint,'Los dos planes activos están en vencimientos');

update public.centros set activo=false where numero='01';
select is((select activo_efectivo from public.fn_vencimientos(date '2026-12-03') where plan_id='9001-01-01'),
 false, 'La función sigue devolviendo la ficha y marca la baja heredada');
select is((select array_agg(plan_id order by plan_id) from public.v_vencimientos),
 array['9001-02-01'], 'La baja del centro no afecta a los demás centros');
select is((select estado from public.trabajos where plan_id='9001-01-01'), 'ABIERTO', 'El trabajo previo sigue abierto');
select ok((select not activo and baja_por_centro from public.planes where id='9001-01-01'), 'El plan se da de baja con su centro (28/12/2026)');
select throws_ok($$ select * from public.fn_pedidos_preparar(gen_random_uuid(),
 '[{"plan_id":"9001-01-01","lineas":[{"referencia":"FICTICIO","cantidad_centesimas":100,"pvp_centimos":100}]}]',
 date '2026-12-03','00000000-0000-0000-0000-00000000ab01') $$, 'P0001',
 'El plan 9001-01-01 está de baja por el plan, su centro o su cliente', 'No se prepara un pedido nuevo para un plan de baja');
select throws_ok($$ insert into public.paradas(salida_id,plan_id,orden,accion)
 select id,'9001-01-01',2,'RECOGIDA' from public.salidas $$, 'P0001',
 'El plan 9001-01-01 está de baja por el plan, su centro o su cliente', 'No se incorpora el plan a una salida');
select lives_ok($$ update public.paradas set plan_id=plan_id, confirmacion='CONFIRMADA' $$,
 'Se puede continuar con una parada existente');
insert into public.salidas(fecha) values (date '2026-12-04'), (date '2026-12-05');
select lives_ok($$ insert into public.paradas(salida_id,plan_id,trabajo_id,orden,accion)
 select s.id,t.plan_id,t.id,2,'ENTREGA' from public.salidas s cross join public.trabajos t
 where s.fecha = date '2026-12-04' $$, 'Se puede programar la entrega del trabajo abierto');
select lives_ok($$ insert into public.paradas(salida_id,plan_id,parada_origen_id,orden,accion)
 select s.id,p.plan_id,p.id,1,p.accion from public.salidas s cross join public.paradas p
 where s.fecha = date '2026-12-05' and p.orden=1 $$, 'Se puede aplazar una parada existente');
select lives_ok($$ update public.paradas
 set salida_id=(select id from public.salidas where fecha=date '2026-12-04')
 where salida_id=(select id from public.salidas where fecha=date '2026-12-03') $$,
 'La parada existente se puede trasladar a otra salida');
insert into public.paradas(salida_id,plan_id,orden,accion)
select id,'9001-02-01',3,'RECOGIDA' from public.salidas where fecha=date '2026-12-04';
select throws_ok($$ update public.paradas set plan_id='9001-01-01'
 where plan_id='9001-02-01' $$, 'P0001', null, 'Cambiar a un plan de baja no se admite');
select throws_ok($$ insert into public.paradas(salida_id,plan_id,parada_origen_id,orden,accion)
 select s.id,'9001-01-01',p.id,4,'RECOGIDA' from public.salidas s cross join public.paradas p
 where s.fecha=date '2026-12-05' and p.plan_id='9001-02-01' $$, 'P0001', null,
 'El origen de otro plan no permite incorporar un plan de baja');
update public.centros set activo=true where numero='01';
select is((select count(*) from public.v_vencimientos), 2::bigint, 'Al reactivar el centro reaparece el plan');

update public.clientes set activo=false where codigo_erp='9001';
select is((select count(*) from public.v_vencimientos), 0::bigint, 'La baja del cliente oculta todos sus planes en vencimientos');
select is((select count(*) from public.fn_vencimientos(date '2026-12-03') where not activo_efectivo),
 2::bigint, 'El indicador efectivo incluye la baja del cliente');
update public.planes set activo=false where id='9001-02-01';
update public.clientes set activo=true where codigo_erp='9001';
select is((select array_agg(plan_id order by plan_id) from public.v_vencimientos),
 array['9001-01-01'], 'La reactivación del cliente respeta la baja del propio plan');
update public.planes set activo=true where id='9001-02-01';
select is((select count(*) from public.v_vencimientos), 2::bigint, 'La reactivación directa también devuelve el plan');

select * from finish();
rollback;
