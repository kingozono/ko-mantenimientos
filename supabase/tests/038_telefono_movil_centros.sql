-- #170: datos de contacto ficticios del cliente 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000ac01'), ('00000000-0000-0000-0000-00000000ac02');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000ac01','Administración ficticia','administracion'),
 ('00000000-0000-0000-0000-00000000ac02','Oficina ficticia','oficina');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero,telefono) select id,'01','FIJO FICTICIO' from public.clientes;
select is((select telefono_movil from public.centros where numero='01'), null::text, 'El móvil es opcional');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac01","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ select public.fn_dato_crear(gen_random_uuid(),'centros',
 jsonb_build_object('cliente_id',(select id from public.clientes),'numero','02','telefono_movil','MOVIL ALTA')) $$,
 'Administración puede dar de alta un centro con móvil');
select is((select telefono_movil from public.centros where numero='02'), 'MOVIL ALTA', 'El alta se puede leer');

select lives_ok($$ select public.fn_dato_editar(gen_random_uuid(),'centros',
 (select id::text from public.centros where numero='01'),
 '{"telefono_movil":"MOVIL FICTICIO"}','{"telefono_movil":null}') $$, 'Administración puede editar el móvil');
select is((select datos->'campos'->'telefono_movil'->>'despues' from public.eventos where tipo='dato_editar'),
 'MOVIL FICTICIO', 'La edición deja el móvil en el historial');
select throws_ok($$ select public.fn_dato_editar(gen_random_uuid(),'centros',
 (select id::text from public.centros where numero='01'), jsonb_build_object('telefono_movil',repeat('X',31)),
 '{"telefono_movil":"MOVIL FICTICIO"}') $$, '23514', null, 'Se rechaza un móvil de más de 30 caracteres');
reset role;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac02","role":"authenticated"}',true);
set local role authenticated;
select throws_ok($$ select public.fn_dato_editar(gen_random_uuid(),'centros',
 (select id::text from public.centros where numero='01'),'{"telefono_movil":"MOVIL DOS"}',
 '{"telefono_movil":"MOVIL FICTICIO"}') $$, 'P0001', 'Solo administración cambia datos maestros',
 'Oficina no edita directamente el móvil');
select throws_ok($$ select public.fn_correccion_proponer(gen_random_uuid(),
 (select id from public.centros where numero='01'),'telefono_movil',repeat('X',31)) $$, '23514', null,
 'Las propuestas también están sujetas al límite de longitud');
select lives_ok($$ select public.fn_correccion_proponer(gen_random_uuid(),
 (select id from public.centros where numero='01'),'telefono_movil','MOVIL PROPUESTO') $$,
 'Oficina puede proponer una corrección');
reset role;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000ac01","role":"authenticated"}',true);
set local role authenticated;
select lives_ok($$ select public.fn_correccion_decidir(gen_random_uuid(),
 (select id from public.correcciones_centro where estado='PROPUESTA' and campo='telefono_movil'),true) $$,
 'Administración acepta la corrección del móvil');
select is((select valor from public.correcciones_centro where estado='VIGENTE' and campo='telefono_movil'),
 'MOVIL PROPUESTO', 'La corrección aceptada pasa a contacto vigente');
select is((select telefono||'/'||telefono_movil from public.centros where numero='01'),
 'FIJO FICTICIO/MOVIL PROPUESTO', 'El móvil vigente es independiente del teléfono');
reset role;

select * from finish();
rollback;
