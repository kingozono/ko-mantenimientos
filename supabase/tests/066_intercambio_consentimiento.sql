-- #381 (P1 de R13 sobre 04638f0c): un intercambio en un mantenimiento solo se registra con consentimiento verificable
-- (contrato con referencia, o la firma de esta visita ya subida). Sin él, se rechaza solo el intercambio. Datos ficticios 9001.
begin;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users(id) values ('00000000-0000-0000-0000-000000066a01'), ('00000000-0000-0000-0000-000000066a02');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-000000066a01','Administración ficticia','administracion'),
 ('00000000-0000-0000-0000-000000066a02','Técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,'66' from public.clientes;
-- 01 POR_VISITA · 02 pendiente (NULL) · 03 CONTRATO con referencia · 04 NO_AUTORIZADO · 05 reparación (sustitución, fuera)
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-66-0'||i,c.id,12,'CANTIDAD',1 from public.centros c cross join generate_series(1,5) i;
update public.planes set politica_intercambio='POR_VISITA' where id='9001-66-01';
update public.planes set politica_intercambio='CONTRATO', referencia_intercambio='REF-FICTICIA-01' where id='9001-66-03';
update public.planes set politica_intercambio='NO_AUTORIZADO' where id='9001-66-04';
insert into public.equipos(centro_id,modelo,numero_serie)
select c.id,'Modelo ficticio A','FIC-66-R'||i from public.centros c cross join generate_series(1,5) i;
insert into public.equipos(centro_id,modelo,numero_serie) select null,'Modelo ficticio B','FIC-66-A'||i from generate_series(1,5) i;
insert into public.plan_equipos(plan_id,equipo_id,alta_en)
select '9001-66-0'||i,(select id from public.equipos where numero_serie='FIC-66-R'||i),date '2026-12-01' from generate_series(1,5) i;
insert into public.trabajos(plan_id,tipo,tecnico_id)
select '9001-66-0'||i, case when i=5 then 'REPARACION' else 'MANTENIMIENTO' end,'00000000-0000-0000-0000-000000066a02' from generate_series(1,5) i;
insert into public.trabajo_alcance(trabajo_id,tipo_registro,nivel_detalle,cantidad,autor)
select id,'INICIAL','CANTIDAD',1,'00000000-0000-0000-0000-000000066a01' from public.trabajos;
insert into public.trabajo_equipos(trabajo_id,equipo_id,situacion,actualizado_por)
select t.id,(select id from public.equipos where numero_serie='FIC-66-R'||right(t.plan_id,1)),'RECOGIDO','00000000-0000-0000-0000-000000066a02'
  from public.trabajos t;

-- Intercambio del plan i con la clave c y, opcionalmente, la ruta de una firma.
create function pg_temp.cambio(i int, c uuid, ruta text default null, op text default 'trabajo_equipo_intercambiar') returns jsonb
language sql as $$
  select public.fn_movil_enviar(c, op,
    jsonb_build_object('trabajo_id',t.id,'trabajo_equipo_id',te.id,'equipo_retirado_id',coalesce(te.retirado_equipo_id,te.equipo_id),
      'modelo','Modelo ficticio B','numero_serie','FIC-66-A'||i,'fecha','2026-12-03')
    || case when ruta is null then '{}'::jsonb else jsonb_build_object('firma_ruta', replace(ruta,'{t}',t.id::text)) end,
    timestamptz '2026-12-03 10:00:00+01')
  from public.trabajos t join public.trabajo_equipos te on te.trabajo_id=t.id where t.plan_id='9001-66-0'||i $$;
create function pg_temp.retirado(i int) returns bigint language sql as $$
  select te.retirado_equipo_id from public.trabajos t join public.trabajo_equipos te on te.trabajo_id=t.id where t.plan_id='9001-66-0'||i $$;
-- La firma de esta visita del trabajo del plan 01, ya subida (como la sube el móvil antes del intercambio).
insert into storage.objects(bucket_id,name)
select 'firmas', t.id||'/00000000-0000-4000-8000-000000066f01.png' from public.trabajos t where t.plan_id='9001-66-01';

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000066a02","role":"authenticated"}',true);
set local role authenticated;
select throws_like($$ select pg_temp.cambio(1,'00000000-0000-4000-8000-000000066e01') $$,
  '%Intercambio pospuesto%', '1. POR_VISITA sin firma (o cliente antiguo): se rechaza el intercambio');
select throws_like($$ select pg_temp.cambio(2,'00000000-0000-4000-8000-000000066e02') $$,
  '%Intercambio pospuesto%', '2. política pendiente sin firma: se rechaza');
select throws_like($$ select pg_temp.cambio(1,'00000000-0000-4000-8000-000000066e03','{t}/00000000-0000-4000-8000-000000066f09.png') $$,
  '%Intercambio pospuesto%', '3. con una ruta de firma que no está subida: se rechaza');
select throws_like($$ select pg_temp.cambio(2,'00000000-0000-4000-8000-000000066e04',
    (select t.id||'/00000000-0000-4000-8000-000000066f01.png' from public.trabajos t where t.plan_id='9001-66-01')) $$,
  '%Intercambio pospuesto%', '4. la firma de OTRO trabajo no vale');
select throws_like($$ select pg_temp.cambio(4,'00000000-0000-4000-8000-000000066e05','{t}/00000000-0000-4000-8000-000000066f01.png') $$,
  '%no admite intercambios%', '5. NO_AUTORIZADO: nunca, ni con firma');
reset role;
select is((select count(*)::int from public.trabajo_equipos where retirado_equipo_id is not null), 0,
  '6. ninguno de los rechazados ha cambiado los equipos');
set local role authenticated;
select lives_ok($$ select pg_temp.cambio(1,'00000000-0000-4000-8000-000000066e06','{t}/00000000-0000-4000-8000-000000066f01.png') $$,
  '7. POR_VISITA con la firma de esta visita subida: se registra');
select lives_ok($$ select pg_temp.cambio(3,'00000000-0000-4000-8000-000000066e07') $$,
  '8. CONTRATO con referencia: se registra sin firma');
select lives_ok($$ select pg_temp.cambio(5,'00000000-0000-4000-8000-000000066e08',null,'trabajo_equipo_sustituir') $$,
  '9. una sustitución en reparación (#177) no cambia');
-- Reintento de la misma clave (el móvil reenvía la misma anotación): devuelve lo registrado, sin duplicar.
select lives_ok($$ select pg_temp.cambio(1,'00000000-0000-4000-8000-000000066e06','{t}/00000000-0000-4000-8000-000000066f01.png') $$, '10. reintento con la misma clave');
reset role;
select is((select count(*)::int from public.eventos where clave_operacion='00000000-0000-4000-8000-000000066e06'), 1,
  '11. el reintento no duplica el evento');
select * from finish();
rollback;
