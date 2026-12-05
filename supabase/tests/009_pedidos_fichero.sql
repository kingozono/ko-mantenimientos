-- Encargo #50 · Fichero de pedidos para el ERP. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre, direccion, codigo_postal, poblacion, provincia,
                            telefono, email, contacto)
select id, '01', 'Centro ficticio; uno', 'Calle Ficha 1', '00001', 'Municipio ficticio', 'Bizkaia',
       '000 000 001', 'centro01@example.com', 'Persona ficticia'
from public.clientes where codigo_erp = '9001';
insert into public.centros (cliente_id, numero, direccion)
select id, '02', E'Calle\nFicticia 2 🌀' from public.clientes where codigo_erp = '9001';

-- Corrección vigente de la dirección del centro 01 (gana a la ficha); una sustituida no cuenta
insert into public.correcciones_centro (centro_id, campo, valor, procedencia, estado)
select id, 'direccion', 'Calle Corregida 1', 'MANUAL', 'VIGENTE' from public.centros where numero = '01';
insert into public.correcciones_centro (centro_id, campo, valor, procedencia, estado)
select id, 'codigo_postal', '99999', 'MANUAL', 'SUSTITUIDA' from public.centros where numero = '01';

insert into public.planes (id, centro_id, descripcion_equipos)
select '9001-01-01', id, 'Generador ficticio' from public.centros where numero = '01';
insert into public.planes (id, centro_id)
select '9001-02-01', id from public.centros where numero = '02';

-- Trabajo 1: mantenimiento con alcance 3 y después ajustado a 2. Trabajo 2: reparación sin cantidad.
insert into public.trabajos (plan_id, tipo) values ('9001-01-01', 'MANTENIMIENTO'), ('9001-02-01', 'REPARACION');
insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad)
select id, 'INICIAL', 'CANTIDAD', 3 from public.trabajos where plan_id = '9001-01-01';
insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, motivo)
select id, 'AJUSTE', 'CANTIDAD', 2, 'Uno no estaba' from public.trabajos where plan_id = '9001-01-01';
insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad)
select id, 'INICIAL', 'SIN_CANTIDAD', null from public.trabajos where plan_id = '9001-02-01';

create temp table t (n int, id bigint) on commit drop;
insert into t select row_number() over (order by id), id from public.trabajos;

create temp table f on commit drop as
select public.fn_pedidos_contenido(array[(select id from t where n = 2), (select id from t where n = 1)],
                                   date '2026-12-03') as txt;
create temp table l on commit drop as
select ord, linea, string_to_array(linea, ';') as campos
from f, unnest(string_to_array(rtrim(txt, E'\r\n'), E'\r\n')) with ordinality as x(linea, ord);

-- 1–4. Estructura
select is((select count(*)::int from l), 4, '1. dos trabajos → cabecera + línea por cada uno (4 líneas)');
select ok((select txt from f) like E'%\r\n' and (select txt from f) not like E'%\r\n\r\n'
          and position(E'\n' in replace((select txt from f), E'\r\n', '')) = 0,
  '2. fin de línea CRLF (y ningún salto suelto)');
select is((select array_agg(cardinality(campos) order by ord) from l), array[24, 5, 24, 5],
  '3. cabeceras de 24 campos (con País, Zona y serie, #191) y líneas de 5');
select is((select array_agg(campos[1] || ':' || coalesce(campos[24], '') order by ord) from l),
  array['1:2', '2:', '1:2', '2:'],
  '4. TIPO 1 en la cabecera y 2 en la línea; campo 24 fija la serie de servicios 2');

-- 5–15. Cabecera del trabajo 1 (va primero: orden por trabajo)
select is((select campos[2] from l where ord = 1), 'C9001X01', '5. NIF de la dirección C{cliente}X{nn}');
select is((select campos[3] from l where ord = 1), 'Centro ficticio uno', '6. NOMBRE sin «;» (no rompe el fichero)');
select is((select campos[4] from l where ord = 1), 'Calle Corregida 1', '7. DIRECCIÓN: la corrección vigente gana a la ficha');
select is((select campos[5] from l where ord = 1), '00001', '8. CP: la corrección sustituida no cuenta');
select is((select campos[7] from l where ord = 1), 'Bizkaia', '9. PROVINCIA de la ficha');
select is((select campos[11] from l where ord = 1), '', '10. E-MAIL siempre vacío (#53: el ERP busca la dirección solo por NIF)');
select is((select campos[12] from l where ord = 1), 'SAT 2026', '11. SPEDIDO = SAT [año del pedido]');
select is((select array[campos[13], campos[14]] from l where ord = 1), array['1', '9001'],
  '12. ESDIRECCION = 1 y CODCLIENTE = código del cliente');
select is((select campos[16] from l where ord = 1), '03-12-2026', '13. FECHAPEDIDO en DD-MM-AAAA');
select is((select campos[19] from l where ord = 1), '9001-01-01', '14. SREFENCIA = ID del plan');
select is((select array[campos[9], campos[10], campos[17], campos[20], campos[21]] from l where ord = 1),
  array['', '', '', '0', '0'], '15. MOVIL, FAX y FECHAENTREGA vacíos; LISTAPRECIOS y CODTRANSPOR = 0');

-- 16–18. Líneas
select is((select linea from l where ord = 2), '2;;Mantenimiento equipos de ozono · Generador ficticio;200;0',
  '16. línea del trabajo 1: alcance vigente (2) × 100 y descripción del plan');
select is((select linea from l where ord = 4), '2;;Reparación equipos de ozono;100;0',
  '17. reparación sin cantidad: 1 × 100');
select is((select campos[4] from l where ord = 3), 'Calle Ficticia 2 ?',
  '18. saltos de línea fuera y lo que no cabe en cp1252 → «?»');

-- 19–20. Codificación cp1252
select is(substring(public.fn_pedidos_fichero_cp1252(array[(select id from t where n = 2)], date '2026-12-03')
                    from position('\x52657061726163'::bytea in public.fn_pedidos_fichero_cp1252(array[(select id from t where n = 2)], date '2026-12-03')) for 9),
  '\x5265706172616369f3'::bytea, '19. «Reparació» en cp1252: la «ó» es un solo byte F3');
select is(public.fn_pedidos_fichero_cp1252(array[(select id from t where n = 1)], date '2026-12-03', 'ART-1', 12535),
  convert_to(public.fn_pedidos_contenido(array[(select id from t where n = 1)], date '2026-12-03', 'ART-1', 12535), 'WIN1252'),
  '20. referencia y PVP × 100 pasan al fichero en cp1252');

-- 21–22. Registro idempotente
create temp table g on commit drop as
select * from public.fn_pedidos_generar('00000000-0000-4000-8000-000000000050',
  array[(select id from t where n = 1)], date '2026-12-03');
select is((select count(*)::int from public.fn_pedidos_generar('00000000-0000-4000-8000-000000000050',
           array[(select id from t where n = 1)], date '2026-12-03') x
           join g on g.fichero_id = x.fichero_id and g.contenido = x.contenido), 1,
  '21. repetir la misma clave devuelve el mismo fichero');
select is((select count(*)::int from public.pedidos_ficheros), 1, '22. y no registra otro');

-- 25–27. El reintento devuelve los bytes guardados aunque cambien los datos o se anule el trabajo
select is((select contenido from public.pedidos_ficheros), (select contenido from g),
  '25. pedidos_ficheros guarda los bytes del fichero generado');
insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, motivo)
select id, 'AJUSTE', 'CANTIDAD', 1, 'Otro ajuste' from t where n = 1;
update public.correcciones_centro set valor = 'Calle Otra 9' where campo = 'direccion';
select is((select contenido from public.fn_pedidos_generar('00000000-0000-4000-8000-000000000050',
           array[(select id from t where n = 1)], date '2026-12-03')), (select contenido from g),
  '26. tras ajustar el alcance y cambiar la dirección, el reintento devuelve el fichero original');
update public.trabajos set estado = 'ANULADO' where id = (select id from t where n = 1);
select is((select contenido from public.fn_pedidos_generar('00000000-0000-4000-8000-000000000050',
           array[(select id from t where n = 1)], date '2026-12-03')), (select contenido from g),
  '27. y también si el trabajo se ha anulado después');
update public.trabajos set estado = 'ABIERTO' where id = (select id from t where n = 1);

-- 28. Alcance ajustado a 0: no hay pedido (no se exporta 1 unidad)
insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, motivo)
select id, 'AJUSTE', 'CANTIDAD', 0, 'No había equipos' from t where n = 1;
select throws_ok(format('select public.fn_pedidos_contenido(array[%s]::bigint[], date %L)',
                        (select id from t where n = 1), '2026-12-03'),
  format('El trabajo %s tiene el alcance en 0: no lleva pedido', (select id from t where n = 1)),
  '28. un trabajo con el alcance en 0 se rechaza');

-- 23–24. Errores y permisos
select throws_ok($$select public.fn_pedidos_contenido('{}', date '2026-12-03')$$,
  'No hay trabajos para el fichero de pedidos', '23. sin trabajos no hay fichero');
select ok(not has_function_privilege('anon', 'public.fn_pedidos_generar(uuid, bigint[], date, text, integer, uuid)', 'execute'),
  '24. anon no puede generar pedidos');

select * from finish();
rollback;
