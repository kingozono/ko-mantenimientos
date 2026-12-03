-- #152: equipos ficticios, reintentos y movimiento con fecha simulada.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users(id) values ('00000000-0000-0000-0000-00000000aa01'), ('00000000-0000-0000-0000-00000000aa02');
insert into public.usuarios(id, nombre, rol) values
 ('00000000-0000-0000-0000-00000000aa01', 'Administración ficticia', 'administracion'),
 ('00000000-0000-0000-0000-00000000aa02', 'Técnico ficticio', 'tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero)
select id, n from public.clientes cross join (values ('01'), ('02')) x(n) where codigo_erp = '9001';
insert into public.planes(id,centro_id, periodicidad_meses)
select '9001-' || numero || '-01', id, 12 from public.centros where numero in ('01', '02');

create temp table claves(n text primary key, v bigint);
grant select, insert on claves to authenticated;
insert into claves values
 ('primero', public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 4)),
 ('segundo', public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-01', 'REPARACION', 'CANTIDAD', 3)),
 ('otro_centro', public.fn_trabajo_abrir(gen_random_uuid(), '9001-02-01', 'MANTENIMIENTO', 'CANTIDAD', 2));

insert into claves values ('equipo', public.fn_trabajo_identificar(gen_random_uuid(),
 (select v from claves where n='primero'), 'M FICTICIO', ' A-01 '));
select is(public.fn_trabajo_identificar(gen_random_uuid(), (select v from claves where n='segundo'),
 'm-ficticio', 'a01'), (select v from claves where n='equipo'), 'Modelo y serie normalizados reutilizan el equipo');
select is((select count(*) from public.plan_equipos where equipo_id = (select v from claves where n='equipo')
 and baja_en is null), 1::bigint, 'Solo un vínculo vigente al plan');

insert into claves values ('distinto', public.fn_trabajo_identificar(gen_random_uuid(),
 (select v from claves where n='primero'), 'OTRO FICTICIO', 'A01'));
select isnt((select v from claves where n='distinto'), (select v from claves where n='equipo'),
 'Dos modelos distintos pueden compartir serie en el mismo centro');
select is(public.fn_trabajo_identificar(gen_random_uuid(), (select v from claves where n='segundo'),
 p_equipo_id => (select v from claves where n='distinto')), (select v from claves where n='distinto'),
 'La selección explícita reutiliza el equipo');
insert into claves values ('sin_serie', public.fn_trabajo_identificar(gen_random_uuid(),
 (select v from claves where n='primero'), 'M FICTICIO'));
select is((select tipo from public.equipos_revision where equipo_id = (select v from claves where n='sin_serie')),
 'SIN_IDENTIDAD', 'El equipo sin serie se deja para revisar');

-- Un equipo terminado en el centro sigue físicamente en el cliente aunque el trabajo quede abierto.
update public.trabajos set donde_se_hace = 'CENTRO' where id = (select v from claves where n='primero');
update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = date '2026-12-03',
 actualizado_en = now() + interval '1 second'
where trabajo_id = (select v from claves where n='primero') and equipo_id = (select v from claves where n='equipo');
select is((select donde_se_hace || '/' || situacion from public.fn_equipos_ubicacion()
 where equipo_id = (select v from claves where n='equipo')), 'CENTRO/TERMINADO',
 'El equipo terminado en el centro sigue allí aunque el trabajo siga abierto');

update public.trabajos set tecnico_id = '00000000-0000-0000-0000-00000000aa01'
where id = (select v from claves where n='segundo');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000aa02","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.fn_equipos_para_recogida((select v from claves where n='segundo'))),
 0::bigint, 'Un técnico no obtiene candidatos para el trabajo asignado a otra persona');
select is((select count(*) from public.equipos_revision), 0::bigint, 'El técnico no lee la bandeja');
select throws_ok($$ select public.fn_equipos_detectar_duplicados(gen_random_uuid()) $$,
 'P0001', 'Solo administración detecta duplicados', 'El técnico no modifica la bandeja');

create temp table envio(args jsonb, respuesta jsonb);
insert into envio(args) select jsonb_build_object('trabajo_id', v, 'modelo', 'M FICTICIO', 'numero_serie', 'a01')
from claves where n='otro_centro';
update envio set respuesta = public.fn_movil_enviar('00000000-0000-0000-0000-00000000aa10',
 'trabajo_identificar', args, '2026-12-03 10:00:00+01');
select is((select respuesta->>'resultado' from envio), (select v::text from claves where n='equipo'),
 'La recogida en otro centro conserva la identidad');
select is((select public.fn_movil_enviar('00000000-0000-0000-0000-00000000aa10',
 'trabajo_identificar',args,'2026-12-03 10:00:00+01') from envio), (select respuesta from envio),
 'Reenviar la operación devuelve el mismo resultado');
reset role;

select is((select count(*) from public.equipos_revision where tipo='MOVIMIENTO'), 1::bigint, 'Un solo movimiento pendiente');
select is((select plan_id from public.plan_equipos where equipo_id = (select v from claves where n='equipo')
 and baja_en is null), '9001-02-01', 'El plan vigente pasa al centro nuevo');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000aa01","role":"authenticated"}', true);
set local role authenticated;
select is(public.fn_equipo_revision_resolver(gen_random_uuid(),
 (select id from public.equipos_revision where tipo='MOVIMIENTO'), 'DESHACER_MOVIMIENTO','Prueba ficticia'),
 (select v from claves where n='equipo'), 'Administración deshace un movimiento anotado por error');
select is((select plan_id from public.plan_equipos where equipo_id = (select v from claves where n='equipo')
 and baja_en is null), '9001-01-01', 'Se restaura el vínculo anterior');
select ok(not has_table_privilege('anon','public.equipos_revision','select'), 'Sin lectura anónima');
reset role;

-- Simula un duplicado anterior al despliegue. Los trabajos anteriores quedan como historial.
alter table public.equipos disable trigger equipos_validar_identidad;
with duplicado as (
  insert into public.equipos(centro_id, modelo, modelo_id, numero_serie)
  select centro_id, modelo, modelo_id, 'a-01' from public.equipos where id = (select v from claves where n='equipo')
  returning id
)
insert into claves select 'duplicado', id from duplicado;
alter table public.equipos enable trigger equipos_validar_identidad;
update public.trabajos set estado = 'ANULADO' where id = (select v from claves where n='primero');
insert into public.trabajo_equipos(trabajo_id, equipo_id)
values ((select v from claves where n='primero'), (select v from claves where n='duplicado'));
set local role authenticated;
select is(public.fn_equipos_detectar_duplicados(gen_random_uuid()), 1::bigint, 'Detectar el duplicado abre un caso');
select is(public.fn_equipo_revision_resolver(gen_random_uuid(),
 (select id from public.equipos_revision where tipo='DUPLICADO'), 'UNIR', 'Duplicado ficticio',
 (select v from claves where n='equipo')), (select v from claves where n='equipo'), 'Administración une los dos registros');
select is(public.fn_equipo_id_vigente((select v from claves where n='duplicado')),
 (select v from claves where n='equipo'), 'La identidad vigente se puede resolver desde el registro anterior');
select ok(exists(select 1 from public.trabajo_equipos where equipo_id = (select v from claves where n='duplicado')),
 'El trabajo histórico conserva su referencia original');
reset role;

select * from finish();
rollback;
