-- Encargo #117 · Pedidos con líneas por artículo, «Su pedido», País y Zona, y preparación en una
-- operación. Solo datos ficticios (cliente 9001, zonas 99).
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000025a1'), ('00000000-0000-0000-0000-0000000025a2'),
  ('00000000-0000-0000-0000-0000000025a3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000025a1', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000025a2', 'Técnico', 'tecnico'),
  ('00000000-0000-0000-0000-0000000025a3', 'Administración', 'administracion');
insert into public.zonas (codigo, nombre, codigo_padre, nivel) values
  ('99', 'Provincia ficticia', null, 1), ('99.01', 'Zona ficticia', '99', 2), ('99.01.01', 'Subzona ficticia', '99.01', 3);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre, email, zona_codigo)
select id, n, 'Centro ficticio ' || n, 'compartido@example.com', z
from public.clientes, (values ('01', '99.01.01'), ('02', null), ('03', '99')) v(n, z);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-' || numero || '-01', id, 12, 'SIN_CANTIDAD' from public.centros;

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.pedidos() returns jsonb language sql as $$
  select '[
    {"plan_id": "9001-01-01", "su_pedido": "PO-0001", "lineas": [
       {"referencia": "ART-1", "descripcion": "Mantenimiento modelo A", "cantidad_centesimas": 200, "pvp_centimos": 5000},
       {"referencia": "ART-2", "descripcion": "Mantenimiento modelo B", "cantidad_centesimas": 900, "pvp_centimos": 4250}]},
    {"plan_id": "9001-02-01", "lineas": [
       {"referencia": "ART-1", "descripcion": "Mantenimiento modelo A", "cantidad_centesimas": 150, "pvp_centimos": 5000}]},
    {"plan_id": "9001-03-01", "su_pedido": "  ", "lineas": [
       {"referencia": "ART-3", "descripcion": "Mantenimiento; con punto y coma", "cantidad_centesimas": 100, "pvp_centimos": 0}]}
  ]'::jsonb $$;

-- ===== Oficina prepara tres pedidos en una operación =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000025a1');
create temp table g as select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025b1', pg_temp.pedidos(), date '2026-12-03');
create temp table g2 as select * from public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025b1', pg_temp.pedidos(), date '2026-12-03');
insert into k values ('te', pg_temp.intentar($$select public.fn_pedido_lineas_propuesta('9001-01-01')$$));
reset role;
grant select on g, g2 to authenticated;

create temp table l as
select ord, linea, string_to_array(linea, ';') as campos
from g, unnest(string_to_array(rtrim(convert_from(g.contenido, 'WIN1252'), E'\r\n'), E'\r\n')) with ordinality as x(linea, ord);

select is((select count(*)::int from public.trabajos), 3, '1. un trabajo por plan');
select is((select count(*)::int from public.pedidos_ficheros), 1, '2. un solo fichero');
select is((select fichero_id from g2), (select fichero_id from g), '3. reintento con la misma clave: el mismo fichero');
select is((select contenido from g2), (select contenido from g), '4. … con los mismos bytes');
select is((select count(*)::int from public.pedido_lineas where not anulada), 4, '5. reintento: no duplica líneas');
select is((select array_agg(campos[1] || ':' || coalesce(campos[24], '') order by ord) from l),
  array['1:2','2:','2:','1:2','2:','1:2','2:'],
  '6. por trabajo: tipo y serie 2 en cada cabecera; sus líneas (2, 1 y 1)');
select is((select array_agg(cardinality(campos) order by ord) from l), array[24,5,5,24,5,24,5], '7. cabeceras de 24 campos, líneas de 5');
select is((select linea from l where ord = 2), '2;ART-1;Mantenimiento modelo A;200;5000', '8. línea: referencia, descripción, cantidad × 100 y PVP × 100');
select is((select linea from l where ord = 3), '2;ART-2;Mantenimiento modelo B;900;4250', '9. segunda línea del mismo pedido');
select is((select campos[3] from l where ord = 7), 'Mantenimiento con punto y coma', '10. descripción sin «;»');
select is((select array_agg(campos[12] order by ord) from l where campos[1] = '1'), array['PO-0001','SAT 2026','SAT 2026'],
  '11. S/Pedido: el del cliente; vacío o en blanco → SAT año');
select is((select array_agg(campos[11] order by ord) from l where campos[1] = '1'), array['','',''],
  '12. e-mail siempre vacío aunque el centro lo tenga');
select is((select array_agg(campos[22] order by ord) from l where campos[1] = '1'), array['ES','ES','ES'], '13. País ES');
select is((select array_agg(campos[23] order by ord) from l where campos[1] = '1'), array['99.01','','99'],
  '14. Zona: nivel 2 (99.01.01 → 99.01); sin zona, vacía; nivel 1, tal cual');
select is((select string_agg(a.nivel_detalle || ':' || coalesce(a.cantidad::text, '-'), ',' order by w.plan_id)
           from public.trabajos w join public.trabajo_alcance a on a.trabajo_id = w.id),
  'CANTIDAD:11,SIN_CANTIDAD:-,CANTIDAD:1', '15. alcance: suma de unidades si son enteras; si no, sin cantidad');

-- Propuesta y cambios
select is((select string_agg(referencia || ':' || pvp_centimos, ',' order by orden) from public.fn_pedido_lineas_propuesta('9001-01-01')),
  'ART-1:5000,ART-2:4250', '16. propuesta: las líneas y precios del último pedido del plan');
select is((select v from k where n = 'te'), 'ok', '17. la propuesta se puede leer (oficina)');

set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000025a1');
insert into k values ('bloqueado', pg_temp.intentar(format($$select public.fn_pedido_lineas_guardar('00000000-0000-0000-0000-0000000025c1', %s, '[{"referencia":"X","cantidad_centesimas":100,"pvp_centimos":1}]')$$,
  (select id from public.trabajos where plan_id = '9001-01-01'))));
insert into k values ('sin_lineas', pg_temp.intentar($$select public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025c2',
  '[{"plan_id":"9001-01-01","lineas":[]}]', date '2026-12-03')$$));
insert into k values ('mala', pg_temp.intentar($$select public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025c3',
  '[{"plan_id":"9001-01-01","lineas":[{"referencia":"","cantidad_centesimas":100,"pvp_centimos":1}]}]', date '2026-12-03')$$));
insert into k values ('abierto', pg_temp.intentar($$select public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025c5',
  '[{"plan_id":"9001-01-01","lineas":[{"referencia":"ART-1","cantidad_centesimas":100,"pvp_centimos":1}]}]', date '2026-12-03')$$));
select pg_temp.como('00000000-0000-0000-0000-0000000025a2');
insert into k values ('tecnico', pg_temp.intentar($$select public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025c4', pg_temp.pedidos(), date '2026-12-03')$$));
reset role;
select ok((select v from k where n = 'bloqueado') like '%ya está en un fichero de pedidos%', '18. con el fichero vigente, las líneas no se cambian');
select is((select v from k where n = 'sin_lineas'), 'El pedido del plan 9001-01-01 necesita al menos una línea', '19. un pedido necesita líneas');
select is((select v from k where n = 'mala'), 'Cada línea necesita referencia, cantidad mayor que 0 y precio (0 o más)',
  '20. línea sin referencia: se rechaza todo');
select is((select v from k where n = 'abierto'),
  'El plan 9001-01-01 ya tiene un trabajo de mantenimiento abierto: prepara su pedido desde ese trabajo',
  '21. plan con trabajo abierto: mensaje claro, no un error de duplicado');
select is((select v from k where n = 'tecnico'), 'Solo oficina y administración preparan pedidos', '22. el técnico no prepara pedidos');
select is((select count(*)::int from public.trabajos), 3, '23. los rechazos no dejan trabajos abiertos a medias');


-- ===== Reutilizar la clave del lote con un plan añadido (revisión de #124, P0) =====
insert into public.centros (cliente_id, numero, nombre)
select id, '04', 'Centro ficticio 04' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-04-01', id, 12, 'SIN_CANTIDAD' from public.centros where numero = '04';
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000025a1');
insert into k values ('mas_plan', pg_temp.intentar($$select public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025b1',
  pg_temp.pedidos() || '[{"plan_id":"9001-04-01","lineas":[{"referencia":"ART-1","cantidad_centesimas":100,"pvp_centimos":1}]}]'::jsonb,
  date '2026-12-03')$$));
insert into k values ('otra_fecha', pg_temp.intentar($$select public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025b1',
  pg_temp.pedidos(), date '2026-12-04')$$));
select pg_temp.como('00000000-0000-0000-0000-0000000025a3');
insert into k values ('otro_autor', pg_temp.intentar($$select public.fn_pedidos_preparar('00000000-0000-0000-0000-0000000025b1',
  pg_temp.pedidos(), date '2026-12-03')$$));
reset role;
select is((select v from k where n = 'mas_plan'), 'La clave 00000000-0000-0000-0000-0000000025b1 ya se usó con otros datos',
  '24. misma clave con un plan añadido: se rechaza');
select is((select count(*)::int from public.trabajos where plan_id = '9001-04-01'), 0, '25. … y no abre ningún trabajo');
select is((select v from k where n = 'otra_fecha'), 'La clave 00000000-0000-0000-0000-0000000025b1 ya se usó con otros datos',
  '26. misma clave con otra fecha: se rechaza');
select is((select v from k where n = 'otro_autor'), 'La clave 00000000-0000-0000-0000-0000000025b1 ya se usó con otros datos',
  '27. misma clave por otra persona: se rechaza');

-- ===== Propuesta de precio por cliente y artículo (revisión de #124, P1) =====
-- El 9001-02-01 (mismo cliente) recibe después un precio nuevo de ART-1.
update public.pedido_lineas set creado_en = creado_en - interval '1 day';
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000025a3');
select public.fn_pedidos_retirar('00000000-0000-0000-0000-0000000025d1', (select fichero_id from g), 'Prueba de precio');
select pg_temp.como('00000000-0000-0000-0000-0000000025a1');
select public.fn_pedido_lineas_guardar('00000000-0000-0000-0000-0000000025d2',
  (select id from public.trabajos where plan_id = '9001-02-01'),
  '[{"referencia":"art-1","descripcion":"Mantenimiento modelo A","cantidad_centesimas":150,"pvp_centimos":5500}]');
create temp table pr1 as select * from public.fn_pedido_lineas_propuesta('9001-01-01');
create temp table pr4 as select * from public.fn_pedido_lineas_propuesta('9001-04-01');
reset role;
select is((select string_agg(referencia || ':' || cantidad_centesimas || ':' || pvp_centimos || ':' || precio_plan_id, ',' order by orden) from pr1),
  'ART-1:200:5500:9001-02-01,ART-2:900:4250:9001-01-01',
  '28. artículos y cantidades del plan; precio, el último del cliente para ese artículo (aunque sea de otro plan)');
select is((select string_agg(origen, ',') from (select distinct origen from pr1) x), 'ULTIMO_PEDIDO_PLAN', '29. origen: último pedido del plan');
select is((select string_agg(referencia || ':' || coalesce(cantidad_centesimas::text, '-') || ':' || pvp_centimos || ':' || origen, ',' order by orden) from pr4),
  'art-1:-:5500:CLIENTE,ART-2:-:4250:CLIENTE,ART-3:-:0:CLIENTE',
  '30. plan sin pedidos: los artículos del cliente con su último precio, sin cantidad');

select * from finish();
rollback;
