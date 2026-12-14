-- #177: intercambio en visita y sustitución por incidencia; solo datos ficticios 9001.
begin;
-- Fechas fijas de diciembre de 2026: «hoy» para la fecha de entrega (#247).
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(43);

select ok(not (select attnotnull from pg_attribute where attrelid='public.equipos'::regclass and attname='centro_id'),
 'equipos.centro_id admite NULL para representar el almacén');
select has_column('public','trabajo_equipos','retirado_equipo_id',
 'El trabajo conserva el equipo retirado en un intercambio');

insert into auth.users(id) values
 ('00000000-0000-0000-0000-00000000ac01'),
 ('00000000-0000-0000-0000-00000000ac02'),
 ('00000000-0000-0000-0000-00000000ac03');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000ac01','Administración ficticia','administracion'),
 ('00000000-0000-0000-0000-00000000ac02','Técnico ficticio','tecnico'),
 ('00000000-0000-0000-0000-00000000ac03','Otro técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero)
select id,n from public.clientes cross join (values ('01'),('02')) as x(n) where codigo_erp='9001';
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||v.centro||'-'||v.sufijo,c.id,12,'CANTIDAD',v.cantidad
from (values ('01','01',1),('02','02',2),('01','03',1),('02','04',1)) v(centro,sufijo,cantidad)
join public.centros c on c.numero=v.centro
where c.cliente_id=(select id from public.clientes where codigo_erp='9001');

-- Dos casos de centro, un repuesto en almacén, otro en otro centro, uno nuevo y una incidencia.
-- #381 (P1 de R13 sobre 04638f0): los intercambios de mantenimiento de esta prueba (#177) van con autorización por
-- contrato; los casos sin consentimiento verificable están en 066.
update public.planes set politica_intercambio='CONTRATO', referencia_intercambio='REF-FICTICIA-177'
 where id in ('9001-01-01','9001-02-02','9001-01-03');
insert into public.equipos(centro_id,modelo,numero_serie) values
 ((select id from public.centros where numero='01'),'Modelo ficticio A','FIC-RET-A'),
 ((select id from public.centros where numero='02'),'Modelo ficticio A','FIC-RET-B'),
 ((select id from public.centros where numero='02'),'Modelo ficticio B','FIC-MIX-B'),
 ((select id from public.centros where numero='01'),'Modelo ficticio A','FIC-RET-C'),
 ((select id from public.centros where numero='02'),'Modelo ficticio A','FIC-RET-D'),
 (null,'Modelo ficticio B','FIC-ALMACEN'),
 ((select id from public.centros where numero='01'),'Modelo ficticio B','FIC-OTRO-CENTRO'),
 (null,'Modelo ficticio B','FIC-ALMACEN-AJENO');
insert into public.plan_equipos(plan_id,equipo_id,alta_en)
select p.plan_id,e.id,date '2026-12-01' from (values
 ('9001-01-01','FIC-RET-A'),('9001-02-02','FIC-RET-B'),('9001-02-02','FIC-MIX-B'),
 ('9001-01-03','FIC-RET-C'),('9001-02-04','FIC-RET-D')) p(plan_id,serie)
join public.equipos e on e.numero_serie=p.serie;
insert into public.trabajos(plan_id,tipo,tecnico_id) values
 ('9001-01-01','MANTENIMIENTO','00000000-0000-0000-0000-00000000ac02'),
 ('9001-02-02','MANTENIMIENTO','00000000-0000-0000-0000-00000000ac02'),
 ('9001-01-03','MANTENIMIENTO','00000000-0000-0000-0000-00000000ac02'),
 ('9001-02-04','REPARACION','00000000-0000-0000-0000-00000000ac02');
insert into public.trabajo_alcance(trabajo_id,tipo_registro,nivel_detalle,cantidad,autor)
select id,'INICIAL','CANTIDAD',case when plan_id='9001-02-02' then 2 else 1 end,
 '00000000-0000-0000-0000-00000000ac01' from public.trabajos;
insert into public.trabajo_equipos(trabajo_id,equipo_id,situacion,actualizado_por)
select t.id,e.id,'RECOGIDO','00000000-0000-0000-0000-00000000ac02'
from public.trabajos t join public.equipos e on
  (t.plan_id='9001-01-01' and e.numero_serie='FIC-RET-A') or
  (t.plan_id='9001-02-02' and e.numero_serie in ('FIC-RET-B','FIC-MIX-B')) or
  (t.plan_id='9001-01-03' and e.numero_serie='FIC-RET-C') or
  (t.plan_id='9001-02-04' and e.numero_serie='FIC-RET-D');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac02","role":"authenticated"}',true);
select lives_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-00000000ac10','trabajo_equipo_intercambiar',
 jsonb_build_object('trabajo_id',(select id from public.trabajos where plan_id='9001-01-01'),
 'trabajo_equipo_id',(select te.id from public.trabajo_equipos te join public.equipos e on e.id=te.equipo_id where e.numero_serie='FIC-RET-A'),
 'equipo_retirado_id',(select id from public.equipos where numero_serie='FIC-RET-A'),'modelo','Modelo ficticio B',
 'numero_serie','FIC-ALMACEN','fecha','2026-12-03'),timestamptz '2026-12-03 10:00:00+01') $$,
 'El intercambio móvil desde almacén se aplica');
reset role;

-- Justificante conjunto de la visita, con equipos ficticios.
select throws_ok($$update public.planes set politica_intercambio='CONTRATO' where id='9001-02-04'$$,
 '23514',null,'El contrato exige referencia');
select ok('politica_intercambio'=any(public.fn_dato_columnas('planes',false)), 'Política editable desde datos maestros');
create function pg_temp.justificar_cambio() returns bigint language sql as $$
  select public.fn_justificante_registrar('00000000-0000-4000-8000-00000000ac99',
    '00000000-0000-0000-0000-00000000ac10',array[te.id],1,
    p_motivo=>'No puede firmar · Autorización previa: SAT-9001',
    p_vistos=> jsonb_build_array(jsonb_build_object('texto','Retira · Modelo ficticio A · nº FIC-RET-A','cantidad',1,'equipo_id',te.retirado_equipo_id),
    jsonb_build_object('texto','Deja · Modelo ficticio B · nº FIC-ALMACEN','cantidad',1)))
    from public.trabajo_equipos te join public.equipos e on e.id=te.equipo_id where e.numero_serie='FIC-ALMACEN'
$$;
select lives_ok('select pg_temp.justificar_cambio()', 'Admite un justificante de intercambio');
select lives_ok('select pg_temp.justificar_cambio()', 'Admite reintento sin duplicar la operación');
select is((select count(*) from public.justificantes where tipo='INTERCAMBIO' and fecha='2026-12-03' and not firmado
 and cardinality(acredita)=0 and texto_aceptado is null and equipos->0->>'retirado_equipo_id'=equipos_vistos->0->>'equipo_id'
 and equipos->0->>'numero_serie'='FIC-ALMACEN'),1::bigint,'Una visita y dos identidades sin atribuir una firma');
select is((select centro_id from public.equipos where numero_serie='FIC-RET-A'),null::bigint,'El equipo retirado vuelve al almacén');
select is((select centro_id from public.equipos where numero_serie='FIC-ALMACEN'),(select id from public.centros where numero='01'),'El equipo dejado entra en el centro');
select is((select pe.baja_en from public.plan_equipos pe join public.equipos e on e.id=pe.equipo_id where e.numero_serie='FIC-RET-A'),date '2026-12-03','Se da de baja el vínculo del retirado');
select is((select pe.alta_en from public.plan_equipos pe join public.equipos e on e.id=pe.equipo_id where e.numero_serie='FIC-ALMACEN'),date '2026-12-03','Se da de alta el vínculo del dejado en la fecha de visita');
select is((select (e.numero_serie='FIC-ALMACEN' and te.retirado_equipo_id=old.id and te.situacion='ENTREGADO'
 and te.terminado_en=date '2026-12-03' and te.entregado_en=date '2026-12-03')
 from public.trabajo_equipos te join public.equipos e on e.id=te.equipo_id
 join public.equipos old on old.id=te.retirado_equipo_id where te.trabajo_id=(select id from public.trabajos where plan_id='9001-01-01')),
 true,'La fila termina y se entrega sobre el equipo nuevo conservando el retirado');
select lives_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-00000000ac10','trabajo_equipo_intercambiar',
 jsonb_build_object('trabajo_id',(select id from public.trabajos where plan_id='9001-01-01'),
 'trabajo_equipo_id',(select id from public.trabajo_equipos where trabajo_id=(select id from public.trabajos where plan_id='9001-01-01')),
 'equipo_retirado_id',(select id from public.equipos where numero_serie='FIC-RET-A'),'modelo','Modelo ficticio B',
 'numero_serie','FIC-ALMACEN','fecha','2026-12-03'),timestamptz '2026-12-03 10:00:00+01') $$,
 'Reenviar la misma clave devuelve el resultado');
select is((select count(*) from public.eventos where clave_operacion='00000000-0000-0000-0000-00000000ac10'),1::bigint,'El reintento no duplica el evento');
select lives_ok($$ select public.fn_trabajo_registrar_resultado(gen_random_uuid(),
 (select id from public.trabajos where plan_id='9001-01-01'),date '2026-12-03',true) $$,
 'El intercambio total permite cerrar el mantenimiento');
select is((select fecha_renovacion from public.servicios where trabajo_id=(select id from public.trabajos where plan_id='9001-01-01')),
 date '2026-12-03','La renovación del plan usa la fecha de intercambio');

select lives_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-00000000ac11','trabajo_equipo_intercambiar',
 jsonb_build_object('trabajo_id',(select id from public.trabajos where plan_id='9001-02-02'),
 'trabajo_equipo_id',(select te.id from public.trabajo_equipos te join public.equipos e on e.id=te.equipo_id where e.numero_serie='FIC-RET-B'),
 'equipo_retirado_id',(select id from public.equipos where numero_serie='FIC-RET-B'),'modelo','Modelo ficticio B',
 'numero_serie','FIC-OTRO-CENTRO','fecha','2026-12-03'),timestamptz '2026-12-03 11:00:00+01') $$,
 'El intercambio mixto desde otro centro se aplica');
select is((select count(*) from public.equipos_revision where tipo='MOVIMIENTO' and equipo_id=(select id from public.equipos where numero_serie='FIC-OTRO-CENTRO') and resuelto_en is null),
 1::bigint,'El movimiento desde otro centro queda pendiente de oficina');
select lives_ok($$ select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
 (select te.id from public.trabajo_equipos te join public.equipos e on e.id=te.equipo_id where e.numero_serie='FIC-MIX-B'),date '2026-12-03') $$,
 'Se termina el equipo normal del trabajo mixto');
select lives_ok($$ select public.fn_trabajo_entregar(gen_random_uuid(),
 (select id from public.trabajos where plan_id='9001-02-02'),date '2026-12-03',
 array[(select te.id from public.trabajo_equipos te join public.equipos e on e.id=te.equipo_id where e.numero_serie='FIC-MIX-B')]) $$,
 'Se entrega el equipo normal del trabajo mixto');
select lives_ok($$ select public.fn_trabajo_registrar_resultado(gen_random_uuid(),
 (select id from public.trabajos where plan_id='9001-02-02'),date '2026-12-03',true) $$,
 'El intercambio y el equipo normal completan el trabajo mixto');
select is((select fecha_renovacion from public.servicios where trabajo_id=(select id from public.trabajos where plan_id='9001-02-02')),
 date '2026-12-03','El mixto renueva el plan el día de visita');

select lives_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-00000000ac12','trabajo_equipo_intercambiar',
 jsonb_build_object('trabajo_id',(select id from public.trabajos where plan_id='9001-01-03'),
 'trabajo_equipo_id',(select te.id from public.trabajo_equipos te join public.equipos e on e.id=te.equipo_id where e.numero_serie='FIC-RET-C'),
 'equipo_retirado_id',(select id from public.equipos where numero_serie='FIC-RET-C'),'modelo','Modelo ficticio nuevo',
 'numero_serie','FIC-NUEVO','fecha','2026-12-03'),timestamptz '2026-12-03 12:00:00+01') $$,
 'El intercambio admite crear un equipo nuevo');
select is((select count(*) from public.equipos where numero_serie='FIC-NUEVO' and centro_id=(select id from public.centros where numero='01') and activo),
 1::bigint,'El equipo nuevo queda identificado en el centro');
select is((select count(*) from public.plan_equipos pe join public.equipos e on e.id=pe.equipo_id where e.numero_serie='FIC-NUEVO' and pe.plan_id='9001-01-03' and pe.baja_en is null),
 1::bigint,'El equipo nuevo queda incorporado al plan');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac01","role":"authenticated"}',true);
select lives_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-00000000ac13','trabajo_equipo_sustituir',
 jsonb_build_object('trabajo_id',(select id from public.trabajos where plan_id='9001-02-04'),
 'trabajo_equipo_id',(select te.id from public.trabajo_equipos te join public.equipos e on e.id=te.equipo_id where e.numero_serie='FIC-RET-D'),
 'equipo_retirado_id',(select id from public.equipos where numero_serie='FIC-RET-D'),'modelo','Modelo ficticio sustituto',
 'numero_serie','FIC-INCIDENCIA'),timestamptz '2026-12-03 13:00:00+01') $$,
 'La sustitución de incidencia se aplica desde la puerta móvil');
select is((select centro_id from public.equipos where numero_serie='FIC-RET-D'),null::bigint,'El averiado sale del centro hacia el almacén');
select is((select equipo_id from public.trabajo_equipos where trabajo_id=(select id from public.trabajos where plan_id='9001-02-04')),
 (select id from public.equipos where numero_serie='FIC-RET-D'),'El averiado permanece en el trabajo de reparación');
select is((select situacion from public.trabajo_equipos where trabajo_id=(select id from public.trabajos where plan_id='9001-02-04')),
 'EN_TALLER','El averiado pasa a reparación en el taller');
select is((select donde_se_hace from public.trabajos where plan_id='9001-02-04'),'TALLER','La reparación queda ubicada en el taller');
select is((select centro_id from public.equipos where numero_serie='FIC-INCIDENCIA'),
 (select pl.centro_id from public.planes pl where pl.id='9001-02-04'),'El equipo dejado queda en el centro del plan');
select ok(exists(select 1 from public.plan_equipos pe join public.equipos e on e.id=pe.equipo_id
 where pe.plan_id='9001-02-04' and e.numero_serie='FIC-INCIDENCIA' and pe.baja_en is null),
 'El equipo dejado queda vinculado al plan con vínculo vigente');
select lives_ok($$ select public.fn_trabajo_equipo_terminar(gen_random_uuid(),
 (select id from public.trabajo_equipos where trabajo_id=(select id from public.trabajos where plan_id='9001-02-04')),date '2026-12-03') $$,
 'Se termina la reparación del equipo averiado');
select lives_ok($$ select public.fn_trabajo_entregar(gen_random_uuid(),
 (select id from public.trabajos where plan_id='9001-02-04'),date '2026-12-03') $$,
 'Se entrega la reparación al almacén');
select lives_ok($$ select public.fn_trabajo_registrar_resultado(gen_random_uuid(),
 (select id from public.trabajos where plan_id='9001-02-04'),date '2026-12-03',true) $$,
 'Se puede cerrar la reparación');
select is((select fecha_renovacion from public.servicios where trabajo_id=(select id from public.trabajos where plan_id='9001-02-04')),
 null::date,'La sustitución por incidencia no renueva el plan');
select is((select centro_id from public.equipos where numero_serie='FIC-RET-D'),null::bigint,
 'Tras terminar y entregar, el averiado sigue en el almacén');
select ok(not exists(select 1 from public.plan_equipos pe join public.equipos e on e.id=pe.equipo_id
 where pe.plan_id='9001-02-04' and e.numero_serie='FIC-RET-D' and pe.baja_en is null),
 'Tras terminar y entregar, el averiado no conserva vínculo vigente con el plan');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac02","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*) from public.equipos e where e.centro_id is null and not exists (
 select 1 from public.trabajo_equipos te where te.equipo_id=e.id or te.retirado_equipo_id=e.id)),0::bigint,
 'El técnico no enumera equipos del almacén ajenos a sus trabajos');
select is((select count(*) from public.equipos where numero_serie='FIC-RET-D'),1::bigint,
 'El técnico asignado ve el averiado de su reparación aunque esté en el almacén');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac03","role":"authenticated"}',true);
select is((select count(*) from public.equipos where numero_serie='FIC-RET-D'),0::bigint,
 'Otro técnico no ve el averiado de un trabajo asignado a otro');
select throws_ok($$ select public.fn_movil_enviar('00000000-0000-0000-0000-00000000ac14','trabajo_equipo_sustituir',
 jsonb_build_object('trabajo_id',(select id from public.trabajos where plan_id='9001-02-04'),
 'trabajo_equipo_id',(select id from public.trabajo_equipos where trabajo_id=(select id from public.trabajos where plan_id='9001-02-04')),
 'equipo_retirado_id',(select id from public.equipos where numero_serie='FIC-RET-D'),'modelo','Modelo ficticio','numero_serie','FIC-OTRO'),
 timestamptz '2026-12-03 14:00:00+01') $$,'P0001',null,'Otro técnico no interviene en el trabajo asignado');
reset role;

select * from finish();
rollback;
