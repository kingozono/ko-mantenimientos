-- Pendiente de #108 · Editar un centro sin sesión (conector o tarea, con p_autor) deja la corrección
-- MANUAL con su autor, y el fichero de pedidos sale con el dato nuevo. Solo datos ficticios (9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000026a1');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000026a1', 'Administración', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre, direccion, telefono)
select id, '01', 'Centro ficticio 01', 'Calle Vieja 1', '000 000 000' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-01-01', id, 12, 'SIN_CANTIDAD' from public.centros;
-- Corrección importada (de la ficha, sin autor) que la edición tiene que sustituir.
insert into public.correcciones_centro (centro_id, campo, valor, procedencia)
select id, 'direccion', 'Calle Vieja 1', 'FICHA' from public.centros;

create temp table r (n text primary key, v text);

-- Sin sesión (como el conector): con p_autor
insert into r select 'editar', public.fn_dato_editar('00000000-0000-0000-0000-0000000026b1', 'centros',
  (select id::text from public.centros), '{"direccion": "Calle Nueva 2"}', '{"direccion": "Calle Vieja 1"}',
  '00000000-0000-0000-0000-0000000026a1', 'SISTEMA');

select is((select valor || ' ' || procedencia || ' ' || coalesce(autor::text, '-') from public.correcciones_centro
           where campo = 'direccion' and estado = 'VIGENTE'),
  'Calle Nueva 2 MANUAL 00000000-0000-0000-0000-0000000026a1', '1. sin sesión: corrección MANUAL vigente con el valor nuevo y su autor');
select is((select string_agg(valor || ' ' || estado, ',') from public.correcciones_centro where campo = 'direccion' and procedencia = 'FICHA'),
  'Calle Vieja 1 SUSTITUIDA', '2. la importada pasa a SUSTITUIDA');
select is(current_setting('komto.autor_aplicado', true), '', '3. el autor aplicado se limpia tras la edición');
select is((select centro_id::text from public.correcciones_centro where campo = 'direccion' and estado = 'VIGENTE'),
  (select id::text from public.centros), '4. la corrección es del centro editado');

-- Corrección propuesta y aceptada sin sesión
insert into r select 'prop', public.fn_correccion_proponer('00000000-0000-0000-0000-0000000026b2',
  (select id from public.centros), 'telefono', '000 000 009', '00000000-0000-0000-0000-0000000026a1', 'SISTEMA');
insert into r select 'dec', public.fn_correccion_decidir('00000000-0000-0000-0000-0000000026b3',
  (select v::bigint from r where n = 'prop'), true, '00000000-0000-0000-0000-0000000026a1', 'SISTEMA');
select is((select telefono from public.centros), '000 000 009', '5. aceptar sin sesión cambia el centro');
select is((select valor || ' ' || coalesce(autor::text, '-') from public.correcciones_centro
           where campo = 'telefono' and estado = 'VIGENTE'),
  '000 000 009 00000000-0000-0000-0000-0000000026a1', '6. … y deja la corrección vigente con su autor');

-- El fichero de pedidos usa la dirección nueva
insert into r select 'trabajo', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000026b4', '9001-01-01', 'MANTENIMIENTO',
  'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000026a1', 'SISTEMA')::text;
select is((select split_part(public.fn_pedidos_contenido(array[(select v::bigint from r where n = 'trabajo')], date '2026-12-03'), ';', 4)),
  'Calle Nueva 2', '7. el fichero de pedidos sale con la dirección nueva');

-- Una actualización sin sesión ni autor (como la carga) no crea correcciones
update public.centros set poblacion = 'Municipio ficticio';
select is((select count(*)::int from public.correcciones_centro where campo = 'poblacion'), 0,
  '8. sin sesión ni autor (carga): no es una corrección');

select * from finish();
rollback;
