-- Acción «Presupuesto» en la parada (06/12/2026). Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,'01' from public.clientes;
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-01-01',c.id,12,'CANTIDAD',1 from public.centros c;
insert into public.salidas(id,fecha,estado) overriding system value values (9001,date '2026-12-07','PREPARADA');

select lives_ok($$ insert into public.paradas(salida_id,plan_id,orden,accion) values (9001,'9001-01-01',1,'PRESUPUESTO') $$, 'Se admite la acción PRESUPUESTO');
select throws_ok($$ insert into public.paradas(salida_id,plan_id,orden,accion) values (9001,'9001-01-01',2,'INVENTADA') $$, '23514', null, 'Una acción desconocida se rechaza');
select lives_ok($$ insert into public.paradas(salida_id,plan_id,orden,accion) values (9001,'9001-01-01',3,'REPARACION') $$, 'Las acciones anteriores siguen admitidas');
select * from finish();
rollback;
