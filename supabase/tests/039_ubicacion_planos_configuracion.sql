-- #153: perfiles ficticios, equipos y centros del cliente 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

insert into auth.users(id) values ('00000000-0000-0000-0000-00000000ad01'),
 ('00000000-0000-0000-0000-00000000ad02'), ('00000000-0000-0000-0000-00000000ad03'),
 ('00000000-0000-0000-0000-00000000ad04');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000ad01','Administración ficticia','administracion'),
 ('00000000-0000-0000-0000-00000000ad02','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000ad03','Técnico ficticio','tecnico'),
 ('00000000-0000-0000-0000-00000000ad04','Otro técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero)
select id,n from public.clientes cross join (values ('01'),('02')) as x(n);
insert into public.planes(id,centro_id)
select '9001-'||numero||'-01', id from public.centros;
insert into public.equipos(centro_id,modelo,numero_serie)
select id,'Modelo ficticio','F-'||numero from public.centros;
insert into public.trabajos(plan_id,tipo,tecnico_id) values
 ('9001-01-01','MANTENIMIENTO','00000000-0000-0000-0000-00000000ad03'),
 ('9001-02-01','MANTENIMIENTO','00000000-0000-0000-0000-00000000ad04');
insert into public.trabajo_equipos(trabajo_id,equipo_id)
select t.id,e.id from public.trabajos t join public.planes p on p.id=t.plan_id
join public.equipos e on e.centro_id=p.centro_id;

select ok('ubicacion_equipos' = any(public.fn_dato_columnas('centros',false)),
 'Datos maestros admite editar la ubicación');
select lives_ok($$ update public.centros set ubicacion_equipos=repeat('X',1000) where numero='01' $$,
 'La ubicación admite 1.000 caracteres');
select throws_ok($$ update public.centros set ubicacion_equipos=repeat('X',1001) where numero='01' $$,
 '23514', null, 'Se rechaza una ubicación demasiado larga');
select ok(not has_table_privilege('anon','public.centros_planos','select')
 and not has_table_privilege('anon','public.equipos_configuraciones','select')
 and not has_table_privilege('anon','public.equipos_mediciones','select'), 'No hay acceso anónimo');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad01","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ insert into public.equipos_configuraciones(equipo_id,consigna,unidad_consigna,modo,tiempos_minutos)
 select id,1,'mg/L','Modo ficticio',array[10,20] from public.equipos where numero_serie='F-01' $$,
 'Administración guarda la configuración de referencia');
select is((select e.numero_serie from public.equipos_configuraciones c join public.equipos e on e.id=c.equipo_id),
 'F-01','La configuración corresponde al equipo elegido');
reset role;


select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad03","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ insert into public.equipos_configuraciones(equipo_id,modo)
 select id,'Otro modo ficticio' from public.equipos where numero_serie='F-01' $$,
 'P0001','Solo administración registra la configuración de referencia','El técnico no cambia la referencia');
select throws_ok($$ insert into public.equipos_configuraciones(equipo_id,trabajo_equipo_id,modo)
 select e.id,te.id,'Modo ficticio' from public.equipos e cross join public.trabajo_equipos te
 where e.numero_serie='F-02' $$, 'P0001','El equipo no corresponde a la intervención',
 'Una intervención propia no permite registrar cambios sobre otro equipo');
select lives_ok($$ insert into public.equipos_configuraciones(equipo_id,trabajo_equipo_id,modo)
 select equipo_id,id,'Modo observado' from public.trabajo_equipos $$, 'El técnico anota cambios en su intervención');
select lives_ok($$ insert into public.equipos_mediciones(equipo_id,trabajo_equipo_id,magnitud,valor,unidad,fase,punto,instrumento,medido_en)
 select equipo_id,id,'OZONO_AGUA',1,'mg/L',f,'Punto ficticio','Instrumento ficticio',timestamptz '2026-12-03 10:00:00+01'
 from public.trabajo_equipos cross join (values ('ANTES'),('DESPUES')) as x(f) $$,
 'Se registran por separado las dos fases de la medición');
select throws_ok($$ insert into public.equipos_mediciones(equipo_id,trabajo_equipo_id,magnitud,valor,unidad,fase,punto,instrumento,medido_en)
 select equipo_id,id,'OZONO_AIRE',1,'mg/L','ANTES','Punto ficticio','Instrumento ficticio',timestamptz '2026-12-03 10:00:00+01'
 from public.trabajo_equipos $$, '23514',null,'La unidad tiene que corresponder a la magnitud');
select is((select count(*) from public.equipos_mediciones),2::bigint,'Se conservan ambas mediciones');
reset role;

select ok((select not public and file_size_limit=8388608 and
 allowed_mime_types=array['application/pdf','image/png','image/jpeg'] from storage.buckets where id='planos-centros'),
 'El depósito es privado y limita los archivos a 8 MB en los tres formatos aprobados');

-- Se comprueban las políticas con los permisos nativos de Storage.
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad02","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ insert into public.centros_planos(id,centro_id,nombre)
 select '00000000-0000-0000-0000-00000000ad10'::uuid,id,'Plano ficticio 1' from public.centros where numero='01'
 union all select '00000000-0000-0000-0000-00000000ad11',id,'Plano ficticio 2' from public.centros where numero='01' $$,
 'Oficina puede reservar planos para un centro');
select throws_ok($$ select public.fn_plano_activar('00000000-0000-0000-0000-00000000ad10',1::smallint) $$,
 'P0001','Falta subir el archivo del plano','La reserva no se activa hasta que existe el fichero');
select lives_ok($$ insert into storage.objects(bucket_id,name) values
 ('planos-centros','00000000-0000-0000-0000-00000000ad10'), ('planos-centros','00000000-0000-0000-0000-00000000ad11') $$,
 'Oficina puede subir archivos para reservas de planos');
select throws_ok($$ insert into storage.objects(bucket_id,name) values
 ('planos-centros','00000000-0000-0000-0000-00000000ad12') $$,
 '42501',null,'No se suben archivos sin reserva');
select lives_ok($$ select public.fn_plano_activar('00000000-0000-0000-0000-00000000ad10',1::smallint);
 select public.fn_plano_activar('00000000-0000-0000-0000-00000000ad11',1::smallint) $$,
 'Oficina puede activar y sustituir un plano en la misma posición');
select is((select count(*) from public.centros_planos where retirado_en is not null),1::bigint,
 'El plano sustituido permanece en el historial');
select is((select count(*) from storage.objects where bucket_id='planos-centros'),2::bigint,
 'Oficina conserva acceso a los dos archivos');
select throws_ok($$ select public.fn_plano_activar('00000000-0000-0000-0000-00000000ad11',6::smallint) $$,
 'P0001','La posición del plano debe estar entre 1 y 5','Solo existen cinco posiciones vigentes por centro');
reset role;
select is((select retirado_por from public.centros_planos where id='00000000-0000-0000-0000-00000000ad10'),
 '00000000-0000-0000-0000-00000000ad02'::uuid,'La retirada guarda el autor que sustituyo el plano');
select is((select activado_por from public.centros_planos where id='00000000-0000-0000-0000-00000000ad11'),
 '00000000-0000-0000-0000-00000000ad02'::uuid,'La activacion guarda su autor');
select is((select count(*) from public.eventos where tabla='centros_planos'
 and tipo in ('plano_retirar','plano_activar') and autor='00000000-0000-0000-0000-00000000ad02'),
 3::bigint,'Las activaciones y retiradas registran eventos con autor');
select is((select datos ->> 'sustituido_por' from public.eventos
 where tabla='centros_planos' and registro_id='00000000-0000-0000-0000-00000000ad10'
 and tipo='plano_retirar'), '00000000-0000-0000-0000-00000000ad11',
 'El evento de retirada identifica el plano sustituto');
select is((select datos ->> 'sustituye_a' from public.eventos
 where tabla='centros_planos' and registro_id='00000000-0000-0000-0000-00000000ad11'
 and tipo='plano_activar'), '00000000-0000-0000-0000-00000000ad10',
 'El evento de activacion identifica el plano sustituido');


select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad03","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*) from public.centros_planos),1::bigint,'El técnico ve el plano vigente de su visita');
select is((select count(*) from storage.objects where bucket_id='planos-centros'),1::bigint,
 'El técnico solo puede descargar el plano vigente');
select throws_ok($$ select public.fn_plano_activar('00000000-0000-0000-0000-00000000ad11',1::smallint) $$,
 'P0001','Perfil sin permiso para gestionar planos','El técnico no gestiona planos');
select throws_ok($$ select public.fn_plano_retirar('00000000-0000-0000-0000-00000000ad21',
 '00000000-0000-0000-0000-00000000ad11','Intento técnico') $$,
 'P0001','Perfil sin permiso para gestionar planos','El técnico no retira planos');
reset role;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad04","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*) from public.centros_planos),0::bigint,'El técnico no ve planos de trabajos asignados a otro');
select is((select count(*) from storage.objects where bucket_id='planos-centros'),0::bigint,
 'Los permisos de descarga respetan la asignación');
reset role;
update public.trabajos set tecnico_id=null where plan_id='9001-01-01';
set local role authenticated;
select is((select count(*) from public.centros_planos),1::bigint,'El técnico ve el plano de un trabajo abierto sin asignar');
reset role;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ad02","role":"authenticated"}',true);
set local role authenticated;
select ok(not has_column_privilege('authenticated','public.centros_planos','retirado_en','UPDATE'),
 'La retirada no está permitida mediante UPDATE directo');
select throws_ok($$ update public.centros_planos set retirado_en=now() where id='00000000-0000-0000-0000-00000000ad11' $$,
 '42501',null,'UPDATE directo de retirada es rechazado');
select lives_ok($$ select public.fn_plano_retirar('00000000-0000-0000-0000-00000000ad20',
 '00000000-0000-0000-0000-00000000ad11','Retirada solicitada') $$,
 'Oficina retira el plano mediante la función');
select lives_ok($$ select public.fn_plano_retirar('00000000-0000-0000-0000-00000000ad20',
 '00000000-0000-0000-0000-00000000ad11','Retirada solicitada') $$,
 'El reintento con la misma clave no duplica la retirada');
select throws_ok($$ select public.fn_plano_retirar('00000000-0000-0000-0000-00000000ad22',
 '00000000-0000-0000-0000-00000000ad11','   ') $$,
 'P0001','El motivo de retirada es obligatorio','La retirada exige un motivo no vacío');
select is((select retirado_por from public.centros_planos where id='00000000-0000-0000-0000-00000000ad11'),
 '00000000-0000-0000-0000-00000000ad02'::uuid,'La retirada registra el autor');
select is((select count(*) from public.eventos where clave_operacion='00000000-0000-0000-0000-00000000ad20'),
 1::bigint,'El reintento deja un solo evento');
select is((select datos ->> 'motivo' from public.eventos where clave_operacion='00000000-0000-0000-0000-00000000ad20'),
 'Retirada solicitada','El evento registra el motivo');
reset role;

select * from finish();
rollback;
