-- Tarifa SAT y precios pactados (24/12/2026): quién los cambia y quién los ve, fechas, grupos de modelos, y de dónde sale el precio del
-- pedido. Solo datos ficticios (cliente 9001) y precios inventados.
begin;
create extension if not exists pgtap with schema extensions;
select plan(84);
insert into auth.users (id) select ('00000000-0000-0000-0000-0000000112a' || n)::uuid from generate_series(1, 3) n;
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000112a1', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-0000000112a2', 'Oficina ficticia', 'oficina'), ('00000000-0000-0000-0000-0000000112a3', 'Técnico ficticio', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '12' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, donde_se_hace, modalidad_sat, cobertura)
  select x.id, c.id, 12, 'TALLER', 'RUTA_TALLER', x.cob from public.centros c, (values ('9001-12-01', 'SELECT'), ('9001-12-02', 'TOTAL'), ('9001-12-03', null)) x(id, cob);
insert into public.equipos (centro_id, modelo, numero_serie) select c.id, x.m, x.s from public.centros c,
  (values ('Mural ficticio', 'A1'), ('Mural ficticio', 'A2'), ('Generador ficticio', 'A3'), ('Mural ficticio gris', 'A4')) x(m, s);
insert into public.plan_equipos (plan_id, equipo_id) select x.p, e.id from (values ('9001-12-01', 'A1'), ('9001-12-01', 'A2'), ('9001-12-01', 'A3'), ('9001-12-02', 'A4'), ('9001-12-03', 'A3')) x(p, s) join public.equipos e on e.numero_serie = x.s;
select set_config('komto.hoy_pruebas', '2026-12-24', true);
create temp table k (n text primary key, v text); grant all on k to authenticated;
create function pg_temp.v(p text) returns text language sql security definer as $$ select v from k where n = p $$;
create function pg_temp.como(p_quien int, p_n text, p_sql text) returns void language plpgsql as $$
declare r text; begin
  perform set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-0000000112a%s","role":"authenticated"}', p_quien), true);
  set local role authenticated;
  begin execute p_sql into r; exception when others then r := sqlerrm; end;
  reset role;
  insert into k values (p_n, r) on conflict (n) do update set v = excluded.v;
end $$;
create function pg_temp.c(n int) returns text language sql as $$ select quote_literal('00000000-0000-0000-0000-000000112' || lpad(n::text, 3, '0')) $$;
create function pg_temp.m(p text) returns bigint language sql security definer as $$ select id from public.modelos_equipos where nombre = p $$;
create function pg_temp.p(p_modelo text, p_cob text, p_precio int, p_mas jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('modelo_id', pg_temp.m(p_modelo), 'tipo_servicio', 'RUTA_TALLER', 'cobertura', p_cob, 'precio_centimos', p_precio) || p_mas $$;
create function pg_temp.tarifa(p_quien int, p_n text, p_c int, p_desde date, p jsonb) returns void language sql as $$
  select pg_temp.como(p_quien, p_n, format('select public.fn_tarifa_guardar(%s, %L, %L)', pg_temp.c(p_c), p_desde, p)) $$;
create function pg_temp.pacta(p_quien int, p_n text, p_c int, p jsonb) returns void language sql as $$
  select pg_temp.como(p_quien, p_n, format('select public.fn_plan_precios_guardar(%s, %L)', pg_temp.c(p_c), p)) $$;
-- Lo que toca en un plan: «modelo xN pactado/tarifa»
create function pg_temp.toca(p_plan text, p_trabajo text default 'null') returns text language plpgsql as $$ begin
  perform pg_temp.como(2, 'toca', format('select string_agg(modelo || '' x'' || equipos || '' '' || coalesce(pactado_centimos::text, ''-'') || ''/'' || coalesce(tarifa_centimos::text, ''-''), '', '' order by modelo) from public.fn_plan_precios(%L, %s)', p_plan, p_trabajo));
  return pg_temp.v('toca'); end $$;
create function pg_temp.propone(p_plan text) returns text language plpgsql as $$ begin
  perform pg_temp.como(2, 'prop', format('select string_agg(coalesce(nullif(referencia, ''''), ''?'') || '' '' || descripcion || '' '' || coalesce((cantidad_centesimas / 100.0)::float::text, ''?'') || '' x '' || coalesce(pvp_centimos::text, ''-'') || '' '' || coalesce(precio_origen, ''-''), '' | '' order by orden) from public.fn_pedido_propuesta(%L)', p_plan));
  return pg_temp.v('prop'); end $$;

-- ===== Permisos =====
select pg_temp.tarifa(2, 't_ofi', 1, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9000)));
select is(pg_temp.v('t_ofi'), 'Solo administración cambia la tarifa', '1. la oficina no cambia la tarifa');
select pg_temp.tarifa(3, 't_tec', 2, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9000)));
select is(pg_temp.v('t_tec'), 'Solo administración cambia la tarifa', '2. el técnico tampoco');
select pg_temp.pacta(2, 'p_ofi', 3, '[{"plan_id": "9001-12-01", "modelo_id": 1, "precio_centimos": 1}]');
select is(pg_temp.v('p_ofi'), 'Solo administración cambia los precios pactados', '3. la oficina no pacta precios');
select pg_temp.como(2, 'g_ofi', format('select public.fn_tarifa_grupo_guardar(%s, ''{"nombre": "X"}'')', pg_temp.c(4)));
select pg_temp.como(2, 'c_ofi', format('select public.fn_tarifa_concepto_guardar(%s, ''{"nombre": "X"}'')', pg_temp.c(5)));
select is(pg_temp.v('g_ofi') || pg_temp.v('c_ofi'), 'Solo administración cambia la tarifaSolo administración cambia la tarifa', '4. ni grupos ni conceptos');
select is((select count(*)::int from unnest(array['tarifa_grupos', 'tarifa_conceptos', 'tarifa_precios', 'plan_precios']) t
   where has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'insert') or has_table_privilege('authenticated', 'public.' || t, 'update')
      or not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass)), 0, '5. tablas: RLS, nada para anon y sin escritura directa');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'fn\_tarifa%' or p.proname like 'fn\_plan\_precios%' or p.proname in ('fn_pedido_propuesta', 'fn_pedido_borrador_leer', 'fn_pedido_borrador_abrir'))
   and (has_function_privilege('anon', p.oid, 'execute') or not p.prosecdef or not coalesce(p.proconfig, '{}') @> array['search_path=""'])), 0, '6. funciones: definer, search_path vacío y nada para anon');
select is((select string_agg(nombre, ', ' order by nombre) from public.tarifa_conceptos) || (select count(*) from public.tarifa_precios), 'Asistencia remota, Viaje extra0', '7. dos precios sin modelo de ejemplo, sin importe; ningún precio cargado');

-- ===== Tarifa =====
select pg_temp.tarifa(1, 't1', 10, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9000, '{"antes": null}'), pg_temp.p('Mural ficticio', 'TOTAL', 15000), pg_temp.p('Generador ficticio', 'SELECT', 20000), pg_temp.p('Generador ficticio', null, 11000)));
select is(pg_temp.v('t1'), '4', '8. administración pone cuatro precios de una vez');
select pg_temp.tarifa(1, 't1r', 10, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9000, '{"antes": null}'), pg_temp.p('Mural ficticio', 'TOTAL', 15000), pg_temp.p('Generador ficticio', 'SELECT', 20000), pg_temp.p('Generador ficticio', null, 11000)));
select is(pg_temp.v('t1r') || (select count(*) from public.tarifa_precios), '44', '9. reintentar no los repite');
select is(pg_temp.toca('9001-12-01'), 'Generador ficticio x1 -/20000, Mural ficticio x2 -/9000', '10. el plan BÁSICA toma los suyos');
select is(pg_temp.toca('9001-12-03'), 'Generador ficticio x1 -/11000', '11. sin cobertura, el de sin cobertura');
select is(pg_temp.toca('9001-12-02'), 'Mural ficticio gris x1 -/-', '12. casilla vacía = sin precio');
select pg_temp.tarifa(1, 't_pas', 11, '2026-12-23', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 1)));
select matches(pg_temp.v('t_pas'), 'hoy o más adelante', '13. no se admite una fecha pasada');
select pg_temp.tarifa(1, 't_ant', 12, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9500, '{"antes": 8000}'), pg_temp.p('Mural ficticio', 'TOTAL', 1)));
select matches(pg_temp.v('t_ant') || pg_temp.toca('9001-12-01'), 'ha cambiado mientras la mirabas.*9000', '14. si la casilla ya no es la que se veía, no se guarda nada');
select pg_temp.tarifa(1, 't_rep', 13, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 1), pg_temp.p('Mural ficticio', 'SELECT', 2)));
select is(pg_temp.v('t_rep'), 'Hay una casilla repetida', '15. una casilla repetida se rechaza');
select pg_temp.tarifa(1, 't_tipo', 14, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 1, '{"tipo_servicio": "NOHAY"}')));
select matches(pg_temp.v('t_tipo'), 'tipo de servicio', '16. y un tipo que no existe');
select pg_temp.tarifa(1, 't_neg', 15, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', -1)));
select matches(pg_temp.v('t_neg'), 'importe en céntimos', '17. y un importe negativo');
select pg_temp.tarifa(1, 't_igual', 16, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9000)));
select is(pg_temp.v('t_igual'), '0', '18. poner el mismo precio no cambia nada');

-- Un trabajo abierto hoy y una tarifa nueva desde el 1 de enero.
select pg_temp.como(1, 'w', format('select public.fn_trabajo_abrir(%s, ''9001-12-01'', ''MANTENIMIENTO'', ''CANTIDAD'', 3)', pg_temp.c(20)));
update public.trabajos set abierto_en = '2026-12-24 10:00+01' where id = pg_temp.v('w')::bigint;
select pg_temp.tarifa(1, 't2', 21, '2027-01-01', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9900), pg_temp.p('Generador ficticio', 'SELECT', null)));
select is(pg_temp.toca('9001-12-01'), 'Generador ficticio x1 -/20000, Mural ficticio x2 -/9000', '19. una tarifa futura no vale todavía');
select pg_temp.como(2, 'lista', format('select precio_centimos || '' '' || desde || '' → '' || proximo_centimos || '' '' || proximo_desde from public.fn_tarifa_lista() where modelo_id = %s and cobertura = ''SELECT''', pg_temp.m('Mural ficticio')));
select is(pg_temp.v('lista'), '9000 2026-12-24 → 9900 2027-01-01', '20. la oficina ve la de hoy y el cambio que viene');
select set_config('komto.hoy_pruebas', '2027-01-02', true);
select is(pg_temp.toca('9001-12-01'), 'Generador ficticio x1 -/-, Mural ficticio x2 -/9900', '21. llegada la fecha, vale la nueva; «sin precio» también es un cambio');
select is(pg_temp.toca('9001-12-01', pg_temp.v('w')), 'Generador ficticio x1 -/20000, Mural ficticio x2 -/9000', '22. el trabajo abierto antes conserva la suya');
select pg_temp.como(1, 'cob', format('select public.fn_plan_cobertura(%s, ''9001-12-01'', ''TOTAL'')', pg_temp.c(22)));
select is(pg_temp.toca('9001-12-01') || ' · ' || pg_temp.toca('9001-12-01', pg_temp.v('w')), 'Generador ficticio x1 -/-, Mural ficticio x2 -/15000 · Generador ficticio x1 -/20000, Mural ficticio x2 -/9000', '23. y su cobertura congelada, aunque cambie la del plan');
select pg_temp.como(1, 'cob2', format('select public.fn_plan_cobertura(%s, ''9001-12-01'', ''SELECT'')', pg_temp.c(23)));
select set_config('komto.hoy_pruebas', '2026-12-24', true);
select pg_temp.tarifa(1, 't3', 24, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9100)));
select is((select string_agg(precio_centimos::text || case when baja_en is null then '' else ' baja' end, ', ' order by id) from public.tarifa_precios where modelo_id = pg_temp.m('Mural ficticio') and cobertura = 'SELECT'), '9000 baja, 9900, 9100', '24. corregir el mismo día: la anterior queda de baja, no se borra');
select pg_temp.tarifa(1, 't4', 25, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 9000)));

-- ===== Grupos: los colores de un mismo modelo =====
select pg_temp.como(1, 'g1', format('select public.fn_tarifa_grupo_guardar(%s, %L)', pg_temp.c(30), jsonb_build_object('nombre', 'Murales ficticios', 'modelos', jsonb_build_array(pg_temp.m('Mural ficticio'), pg_temp.m('Mural ficticio gris')))));
select matches(pg_temp.v('g1'), '^[0-9]+$', '25. un grupo con dos modelos');
select is(pg_temp.toca('9001-12-01'), 'Generador ficticio x1 -/20000, Mural ficticio x2 -/-', '26. dentro del grupo manda el precio del grupo, que aún no tiene');
select pg_temp.tarifa(1, 't_en', 31, '2026-12-24', jsonb_build_array(pg_temp.p('Mural ficticio', 'SELECT', 1)));
select matches(pg_temp.v('t_en'), 'toma el precio de su grupo', '27. a un modelo de un grupo no se le pone precio suelto');
select pg_temp.tarifa(1, 't5', 32, '2026-12-24', (select jsonb_agg(jsonb_build_object('grupo_id', pg_temp.v('g1')::bigint, 'tipo_servicio', 'RUTA_TALLER', 'cobertura', c, 'precio_centimos', x)) from (values ('SELECT', 9200), ('TOTAL', 15500)) z(c, x)));
select is(pg_temp.toca('9001-12-01') || ' · ' || pg_temp.toca('9001-12-02'), 'Generador ficticio x1 -/20000, Mural ficticio x2 -/9200 · Mural ficticio gris x1 -/15500', '28. los dos comparten el precio del grupo');
select pg_temp.como(1, 'g2', format('select public.fn_tarifa_grupo_guardar(%s, %L)', pg_temp.c(33), jsonb_build_object('nombre', 'Otro ficticio', 'modelos', jsonb_build_array(pg_temp.m('Mural ficticio')))));
select matches(pg_temp.v('g2'), 'Ya están en otro grupo: Mural ficticio \(Murales ficticios\)', '29. un modelo no está en dos grupos');
select pg_temp.como(1, 'g3', format('select public.fn_tarifa_grupo_guardar(%s, %L)', pg_temp.c(34), jsonb_build_object('id', pg_temp.v('g1')::bigint, 'activo', false)));
select matches(pg_temp.v('g3'), 'todavía tiene modelos', '30. un grupo con modelos no se desactiva');
select pg_temp.como(1, 'g4', format('select public.fn_tarifa_grupo_guardar(%s, ''{"nombre": "MURALES  ficticios"}'')', pg_temp.c(35)));
select matches(pg_temp.v('g4'), 'Ya hay un grupo', '31. ni se repite el nombre');

-- ===== Sin modelo =====
select pg_temp.tarifa(1, 'x1', 40, '2026-12-24', '[{"concepto": "VIAJE_EXTRA", "precio_centimos": 3000}]');
select is(pg_temp.v('x1'), '1', '32. precio de un viaje extra');
select pg_temp.tarifa(1, 'x2', 41, '2026-12-24', '[{"concepto": "VIAJE_EXTRA", "tipo_servicio": "TALLER", "precio_centimos": 3000}]');
select matches(pg_temp.v('x2'), 'no lleva tipo de servicio', '33. sin tipo ni cobertura');
select pg_temp.como(1, 'x3', format('select public.fn_tarifa_concepto_guardar(%s, ''{"nombre": "Puesta en marcha ficticia"}'')', pg_temp.c(42)));
select is(pg_temp.v('x3'), 'PUESTA_EN_MARCHA_FICTICIA', '34. y se añaden otros');

-- ===== Pactados =====
select pg_temp.pacta(1, 'pp1', 50, jsonb_build_array(jsonb_build_object('plan_id', '9001-12-01', 'modelo_id', pg_temp.m('Mural ficticio'), 'precio_centimos', 7000, 'nota', 'Precio de siempre (ficticio)')));
select is(pg_temp.v('pp1') || ' ' || pg_temp.toca('9001-12-01'), '1 Generador ficticio x1 -/20000, Mural ficticio x2 7000/9200', '35. el pactado queda junto al de tarifa');
select pg_temp.como(2, 'autor', 'select pactado_por || '' '' || pactado_nota from public.fn_plan_precios(''9001-12-01'') where pactado_centimos is not null');
select is(pg_temp.v('autor'), 'Administración ficticia Precio de siempre (ficticio)', '36. con quién y la nota');
select pg_temp.pacta(1, 'pp2', 51, jsonb_build_array(jsonb_build_object('plan_id', '9001-12-01', 'modelo_id', pg_temp.m('Mural ficticio'), 'precio_centimos', 7500, 'antes', 6000)));
select matches(pg_temp.v('pp2'), 'ha cambiado mientras lo mirabas', '37. si ya no es el que se veía, no se guarda');
select pg_temp.pacta(1, 'pp3', 52, jsonb_build_array(jsonb_build_object('plan_id', '9001-99-99', 'modelo_id', pg_temp.m('Mural ficticio'), 'precio_centimos', 7500)));
select is(pg_temp.v('pp3'), 'El plan 9001-99-99 no existe', '38. un plan que no existe se rechaza');

-- ===== El precio del pedido =====
select is(pg_temp.propone('9001-12-03'), '? Mantenimiento Generador ficticio 1 x 11000 TARIFA', '39. sin pedidos ni albaranes: una línea con la tarifa, la referencia la pone la oficina');
-- Un pedido anterior: 3 unidades a 80,00 y un desplazamiento.
select pg_temp.como(1, 'arts', format('select public.fn_articulos_importar(%s, ''[{"codigo": "9001-SAT", "descripcion": "Servicio ficticio", "es_servicio": true}, {"codigo": "9001-DES", "descripcion": "Desplazamiento ficticio", "es_servicio": true}]'')', pg_temp.c(60)));
select pg_temp.como(2, 'lin', format('select public.fn_pedido_lineas_guardar(%s, %s, ''[{"referencia": "9001-SAT", "descripcion": "Servicio ficticio", "cantidad_centesimas": 300, "pvp_centimos": 8000}, {"referencia": "9001-DES", "descripcion": "Desplazamiento", "cantidad_centesimas": 100, "pvp_centimos": 2500}]'')', pg_temp.c(61), pg_temp.v('w')));
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 20000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio 2 x 7000 PACTADO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '40. la línea del servicio se parte por modelo, con las mismas 3 unidades: pactado, tarifa y, lo demás, el último precio');
select pg_temp.como(2, 'vieja', 'select string_agg(pvp_centimos::text, '','' order by orden) from public.fn_pedido_lineas_propuesta(''9001-12-01'')');
select is(pg_temp.v('vieja'), '8000,2500', '41. la función de la app anterior sigue diciendo lo de siempre');
select pg_temp.pacta(1, 'pp4', 62, jsonb_build_array(jsonb_build_object('plan_id', '9001-12-01', 'modelo_id', pg_temp.m('Mural ficticio'), 'precio_centimos', null)));
select pg_temp.tarifa(1, 't6', 63, '2026-12-24', jsonb_build_array(jsonb_build_object('grupo_id', pg_temp.v('g1')::bigint, 'tipo_servicio', 'RUTA_TALLER', 'cobertura', 'SELECT', 'precio_centimos', null)));
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 20000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio 2 x 8000 PEDIDO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '42. sin pactado ni tarifa, ese modelo conserva el último precio cobrado');
select is((select count(*)::int from public.plan_precios where baja_en is not null), 1, '43. quitar un pactado es una baja');
update public.plan_equipos set baja_en = now() where equipo_id = (select id from public.equipos where numero_serie = 'A2');
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio 3 x 8000 PEDIDO | 9001-DES Desplazamiento 1 x 2500 PEDIDO', '44. si las unidades no cuadran con los equipos, no se adivina: queda como siempre');
update public.plan_equipos set baja_en = null where equipo_id = (select id from public.equipos where numero_serie = 'A2');
-- Albarán con descuento: el precio ya viene neto y no se vuelve a descontar.
insert into public.albaran_lineas_erp (huella, cliente_id, centro_id, fecha, albaran, referencia, descripcion, cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos)
  select 'h-ficticia', c.cliente_id, c.id, '2026-01-10', '9001/1', '9001-ALB', 'Albarán ficticio', 100, 10000, 2000, 8000 from public.centros c where c.numero = '12';
select pg_temp.como(2, 'alb', 'select pvp_centimos || '' '' || precio_origen from public.fn_pedido_propuesta(''9001-12-03'') where referencia = ''9001-ALB''');
select is(pg_temp.v('alb'), '8000 ALBARAN', '45. un albarán de 100,00 con el 20 % sale a 80,00, una sola vez');
select is((select count(*) || ' ' || sum(pvp_centimos) from public.pedido_lineas where not anulada), '2 10500', '46. los pedidos hechos no se han movido');
select is((select count(*)::int from public.eventos where tipo in ('tarifa_guardar', 'plan_precios_guardar', 'tarifa_grupo_guardar', 'tarifa_concepto_guardar') and autor is null), 0, '47. todo queda anotado con su autor');

-- ===== El segundo pedido, cuando el primero ya va partido por modelo (R-109) =====
create function pg_temp.pedido(p_n text, p_c int, p_plan text, p_uds int) returns void language plpgsql as $$ begin
  -- Abre el trabajo y guarda como pedido, tal cual, lo que se propone.
  perform pg_temp.como(1, p_n, format('select public.fn_trabajo_abrir(%s, %L, ''MANTENIMIENTO'', ''CANTIDAD'', %s)', pg_temp.c(p_c), p_plan, p_uds));
  perform pg_temp.como(2, p_n || '_l', format('select public.fn_pedido_lineas_guardar(%s, %s, (select jsonb_agg(jsonb_build_object(''referencia'', referencia, ''descripcion'', descripcion, ''cantidad_centesimas'', cantidad_centesimas, ''pvp_centimos'', pvp_centimos) order by orden) from public.fn_pedido_propuesta(%L)))::text', pg_temp.c(p_c + 1), pg_temp.v(p_n), p_plan));
end $$;
select pg_temp.pacta(1, 's1', 80, jsonb_build_array(jsonb_build_object('plan_id', '9001-12-01', 'modelo_id', pg_temp.m('Mural ficticio'), 'precio_centimos', 7000)));
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.v('w')::bigint;
update public.trabajos set abierto_en = '2026-12-23 10:00+01' where id = pg_temp.v('w')::bigint;
select pg_temp.pedido('w2', 81, '9001-12-01', 3);
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 20000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio 2 x 7000 PACTADO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '48. el pedido siguiente propone lo mismo: cada modelo con su precio, sin repetir el modelo en la descripción');
select pg_temp.pacta(1, 's2', 83, jsonb_build_array(jsonb_build_object('plan_id', '9001-12-01', 'modelo_id', pg_temp.m('Mural ficticio'), 'precio_centimos', 9999)));
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 20000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio 2 x 9999 PACTADO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '49. cambiar el pactado cambia solo ese modelo');
select pg_temp.pacta(1, 's3', 84, jsonb_build_array(jsonb_build_object('plan_id', '9001-12-01', 'modelo_id', pg_temp.m('Mural ficticio'), 'precio_centimos', null)));
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 20000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio 2 x 7000 PEDIDO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '50. sin pactado ni tarifa, lo último que se le cobró a ese modelo');
select pg_temp.tarifa(1, 's4', 85, '2026-12-24', jsonb_build_array(pg_temp.p('Generador ficticio', 'SELECT', null)));
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 20000 PEDIDO | 9001-SAT Servicio ficticio · Mural ficticio 2 x 7000 PEDIDO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '51. sin ningún precio de tarifa ni pactado, cada línea conserva el suyo y no el de la otra');
select pg_temp.tarifa(1, 's5', 86, '2026-12-24', jsonb_build_array(pg_temp.p('Generador ficticio', 'SELECT', 21000)));
update public.plan_equipos set baja_en = now() where equipo_id = (select id from public.equipos where numero_serie = 'A2');
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 21000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio 2 x 7000 PEDIDO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '52. si ya no cuadran las unidades, no se cambian, y cada modelo sigue con su precio');
update public.plan_equipos set baja_en = null where equipo_id = (select id from public.equipos where numero_serie = 'A2');
-- Un mural pasa a ser de otro modelo: el nuevo no hereda el precio de nadie.
update public.equipos set modelo = 'Nuevo ficticio' where numero_serie = 'A2';
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 21000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio 1 x 7000 PEDIDO | 9001-SAT Servicio ficticio · Nuevo ficticio 1 x - - | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '53. un modelo sin precio conocido queda sin precio, no con el de otro');
update public.equipos set modelo = 'Mural ficticio' where numero_serie = 'A2';
-- Una referencia repetida que no es un reparto por modelo no se junta: cada línea, con su precio.
select pg_temp.como(2, 'rep', format('select public.fn_pedido_lineas_guardar(%s, %s, ''[{"referencia": "9001-SAT", "descripcion": "Turno de mañana", "cantidad_centesimas": 100, "pvp_centimos": 1111}, {"referencia": "9001-SAT", "descripcion": "Turno de tarde", "cantidad_centesimas": 200, "pvp_centimos": 2222}]'')::text', pg_temp.c(87), pg_temp.v('w2')));
select is(pg_temp.propone('9001-12-01'), '9001-SAT Turno de mañana 1 x 1111 PEDIDO | 9001-SAT Turno de tarde 2 x 2222 PEDIDO', '54. una referencia repetida por otro motivo queda como estaba');
-- El plan de al lado, de un solo modelo y sin tarifa: no toma el precio de una línea partida de este.
select pg_temp.como(1, 'w3', format('select public.fn_trabajo_abrir(%s, ''9001-12-02'', ''MANTENIMIENTO'', ''CANTIDAD'', 1)', pg_temp.c(88)));
update public.trabajos set abierto_en = '2026-12-22 10:00+01' where id = pg_temp.v('w3')::bigint;
select pg_temp.como(2, 'w3_l', format('select public.fn_pedido_lineas_guardar(%s, %s, ''[{"referencia": "9001-SAT", "descripcion": "Servicio ficticio", "cantidad_centesimas": 100, "pvp_centimos": 5555}]'')::text', pg_temp.c(89), pg_temp.v('w3')));
update public.pedido_lineas set creado_en = creado_en - interval '2 days' where trabajo_id = pg_temp.v('w3')::bigint;
select pg_temp.tarifa(1, 's6', 79, '2026-12-24', jsonb_build_array(jsonb_build_object('grupo_id', pg_temp.v('g1')::bigint, 'tipo_servicio', 'RUTA_TALLER', 'cobertura', 'TOTAL', 'precio_centimos', null)));
select is(pg_temp.propone('9001-12-02'), '9001-SAT Servicio ficticio 1 x 5555 PEDIDO', '55. otro plan del cliente conserva su precio, no el de una línea de otro modelo');

-- ===== El borrador con la línea partida (R-109) =====
create function pg_temp.lin(p_modelo text, p_uds int, p_precio int) returns jsonb language sql as $$
  select jsonb_build_object('referencia', '9001-SAT', 'descripcion', 'Servicio ficticio · ' || p_modelo, 'cantidad_centesimas', p_uds * 100, 'pvp_centimos', p_precio) $$;
create function pg_temp.guarda(p_quien int, p_n text, p_c int, p_rev int, p jsonb) returns text language plpgsql as $$ begin
  perform pg_temp.como(p_quien, p_n, format('select public.fn_pedido_borrador_guardar(%s, %s, %s, %L)', pg_temp.c(p_c), pg_temp.v('w2'), p_rev, p)); return pg_temp.v(p_n); end $$;
create function pg_temp.borrador() returns text language plpgsql as $$ begin
  perform pg_temp.como(2, 'b_ve', format('select string_agg(x ->> ''descripcion'' || '' '' || coalesce(x ->> ''pvp_centimos'', ''-''), '' | '' order by n) from jsonb_array_elements(public.fn_pedido_borrador_abrir(%s) -> ''lineas'') with ordinality z(x, n)', pg_temp.v('w2')));
  return pg_temp.v('b_ve'); end $$;
select is(pg_temp.guarda(2, 'b1', 90, 0, jsonb_build_array(pg_temp.lin('Generador ficticio', 1, 21000), pg_temp.lin('Mural ficticio', 2, 7000))), '1', '56. la oficina guarda el servicio partido por modelo');
select pg_temp.como(2, 'b_igual', format('select public.fn_pedido_borrador_guardar(%s, %s, 1, public.fn_pedido_borrador_abrir(%s) -> ''lineas'')', pg_temp.c(91), pg_temp.v('w2'), pg_temp.v('w2')));
select is(pg_temp.v('b_igual') || ' ' || pg_temp.borrador(), '2 Servicio ficticio · Generador ficticio 21000 | Servicio ficticio · Mural ficticio 7000', '57. abrir y guardar sin tocar nada, también');
select matches(pg_temp.guarda(2, 'b2', 92, 2, jsonb_build_array(pg_temp.lin('Mural ficticio', 1, 1), pg_temp.lin('Mural ficticio', 2, 2))), 'una línea por referencia', '58. dos líneas del mismo modelo, no');
select matches(pg_temp.guarda(2, 'b3', 93, 2, jsonb_build_array(pg_temp.lin('Mural ficticio', 1, 1), pg_temp.lin('Mural ficticio', 2, 2) || '{"descripcion": "Otra cosa"}')), 'una línea por referencia', '59. ni una referencia repetida sin modelo');
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000112a3' where id = pg_temp.v('w2')::bigint;
select is(pg_temp.guarda(3, 'b4', 94, 2, jsonb_build_array(pg_temp.lin('Mural ficticio', 3, null), pg_temp.lin('Generador ficticio', 1, null))) || ' ' || pg_temp.borrador(),
  '3 Servicio ficticio · Mural ficticio 7000 | Servicio ficticio · Generador ficticio 21000', '60. si guarda el técnico, en otro orden, cada línea conserva el precio de su modelo');
select is(pg_temp.guarda(3, 'b5', 95, 3, jsonb_build_array(pg_temp.lin('Mural ficticio', 3, null), pg_temp.lin('Generador ficticio', 1, null), pg_temp.lin('Mural ficticio gris', 1, null))) || ' ' || pg_temp.borrador(),
  '4 Servicio ficticio · Mural ficticio 7000 | Servicio ficticio · Generador ficticio 21000 | Servicio ficticio · Mural ficticio gris -', '61. y una de un modelo nuevo queda sin precio');
select pg_temp.como(3, 'b_tec', format('select (public.fn_pedido_borrador_abrir(%s) -> ''lineas'')::text', pg_temp.v('w2')));
select ok(pg_temp.v('b_tec') not like '%7000%' and pg_temp.v('b_tec') not like '%21000%', '62. el técnico sigue sin ver ningún precio');
select ok(not has_function_privilege('authenticated', 'public.fn_pedido_linea_modelo(text)', 'execute'), '63. la ayuda interna no se puede llamar');

-- ===== El técnico no ve ningún precio =====
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.v('w2')::bigint;
update public.trabajos set estado = 'ABIERTO', cerrado_en = null where id = pg_temp.v('w')::bigint;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000112a3' where id = pg_temp.v('w')::bigint;
select pg_temp.como(3, 'tt_' || t, format('select count(*) from public.%I', t)) from unnest(array['tarifa_precios', 'tarifa_grupos', 'tarifa_conceptos', 'plan_precios', 'articulos', 'pedido_lineas', 'albaran_lineas_erp']) t;
select is((select string_agg(v, '' order by n) from k where n like 'tt\_%'), '0000000', '64. ni la tarifa, ni los pactados, ni el PVP de los artículos, ni las líneas de pedidos o albaranes');
select pg_temp.como(3, 'tf1', 'select count(*) from public.fn_tarifa_lista()'); select pg_temp.como(3, 'tf2', 'select count(*) from public.fn_plan_precios(''9001-12-01'')');
select pg_temp.como(3, 'tf3', 'select count(*) from public.fn_pedido_propuesta(''9001-12-01'')'); select pg_temp.como(3, 'tf4', 'select count(*) from public.fn_tarifa_en(current_date)');
select pg_temp.como(3, 'tf5', format('select public.fn_pedido_borrador_leer(%s)', pg_temp.v('w')));
select matches(pg_temp.v('tf1'), '^Solo oficina', '65. fn_tarifa_lista'); select matches(pg_temp.v('tf2'), '^Solo oficina', '66. fn_plan_precios');
select matches(pg_temp.v('tf3'), '^Solo oficina', '67. fn_pedido_propuesta');
select matches(pg_temp.v('tf4') || pg_temp.v('tf5'), 'permission denied.*permission denied', '68. las internas no se pueden llamar');
select pg_temp.como(3, 'bor', format('select (public.fn_pedido_borrador_abrir(%s) -> ''lineas'')::text', pg_temp.v('w')));
select ok(pg_temp.v('bor') like '%9001-SAT%' and pg_temp.v('bor') not like '%8000%', '69. el borrador del pedido le llega sin precio');
select pg_temp.como(3, 'bg', format('select public.fn_pedido_borrador_guardar(%s, %s, 0, ''[{"referencia": "9001-SAT", "descripcion": "Servicio", "cantidad_centesimas": 200, "pvp_centimos": null}]'')', pg_temp.c(70), pg_temp.v('w')));
select pg_temp.como(2, 'bo', format('select public.fn_pedido_borrador_abrir(%s) -> ''lineas'' -> 0 ->> ''pvp_centimos''', pg_temp.v('w')));
select is(pg_temp.v('bg') || ' ' || pg_temp.v('bo'), '1 8000', '70. al guardar cantidades no pierde el precio que puso la oficina, que sí lo ve');
select pg_temp.como(3, 'ev', 'select count(*) from public.eventos where tipo like ''tarifa%'' or tipo like ''plan_precios%''');
select is(pg_temp.v('ev'), '0', '71. ni por el registro de eventos');
select pg_temp.como(3, 'vistas', $$select count(*) from information_schema.columns where table_schema = 'public' and table_name like 'v\_%' and column_name ~ '(precio|pvp|centimos|importe)'$$);
select is(pg_temp.v('vistas'), '0', '72. ninguna vista tiene columnas de precio');
select pg_temp.como(2, 'art', 'select count(*) from public.articulos'); select is(pg_temp.v('art'), '2', '73. la oficina sigue leyendo los artículos');
select pg_temp.como(2, 'todos', 'select count(distinct plan_id) from public.fn_plan_precios()'); select is(pg_temp.v('todos'), '3', '74. y los precios de todos los planes, para el Excel');

-- ===== El modelo cambia de nombre o la línea se retoca (P2-1 de R-111) =====
create function pg_temp.avisos(p_plan text) returns text language plpgsql as $$ begin
  perform pg_temp.como(2, 'avisos', format('select string_agg(referencia || '' '' || coalesce(left(aviso, 24), ''-''), '' | '' order by orden) from public.fn_pedido_propuesta(%L)', p_plan));
  return pg_temp.v('avisos'); end $$;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.v('w')::bigint;
update public.plan_equipos set baja_en = null where plan_id = '9001-12-01';
select pg_temp.como(1, 'm1', format('select public.fn_trabajo_abrir(%s, ''9001-12-01'', ''MANTENIMIENTO'', ''CANTIDAD'', 3)', pg_temp.c(200)));
update public.trabajos set abierto_en = now() + interval '1 minute' where id = pg_temp.v('m1')::bigint;   -- el último del plan
create function pg_temp.lineas_m1(p_c int, p_mural text) returns void language sql as $$
  select pg_temp.como(2, 'm1_l', format('select public.fn_pedido_lineas_guardar(%s, %s, %L)::text', pg_temp.c(p_c), pg_temp.v('m1'), jsonb_build_array(pg_temp.lin('Generador ficticio', 1, 20000),
    pg_temp.lin('Mural ficticio', 2, 7000) || jsonb_build_object('descripcion', p_mural), '{"referencia": "9001-DES", "descripcion": "Desplazamiento", "cantidad_centesimas": 100, "pvp_centimos": 2500}'::jsonb))) $$;
select pg_temp.lineas_m1(201, 'Servicio ficticio · Mural ficticio');
select pg_temp.pacta(1, 'm2', 202, jsonb_build_array(jsonb_build_object('plan_id', '9001-12-01', 'modelo_id', pg_temp.m('Mural ficticio'), 'precio_centimos', 9999)));
create temp table antes_nombre as select md5(string_agg(to_jsonb(pl)::text, '|' order by id)) as h from public.pedido_lineas pl;
update public.modelos_equipos set nombre = 'Mural ficticio renombrado' where nombre = 'Mural ficticio';
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 21000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio renombrado 2 x 9999 PACTADO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '75. con el modelo renombrado se siguen aplicando su pactado y la tarifa del otro, y la línea sale con el nombre nuevo');
select is(pg_temp.avisos('9001-12-01'), '9001-SAT - | 9001-SAT - | 9001-DES -', '76. sin nada que avisar');
select is((select md5(string_agg(to_jsonb(pl)::text, '|' order by id)) from public.pedido_lineas pl), (select h from antes_nombre), '77. el pedido ya hecho no cambia');
insert into public.modelos_equipos (nombre) values ('Mural ficticio');
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 21000 TARIFA | 9001-SAT Servicio ficticio · Mural ficticio renombrado 2 x 9999 PACTADO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '78. aunque después otro modelo se llame como se llamaba el primero');
delete from public.modelos_equipos where nombre = 'Mural ficticio';
select pg_temp.lineas_m1(204, 'Servicio ficticio Mural (planta 2)');
select is(pg_temp.propone('9001-12-01'), '9001-SAT Servicio ficticio · Generador ficticio 1 x 20000 PEDIDO | 9001-SAT Servicio ficticio Mural (planta 2) 2 x 7000 PEDIDO | 9001-DES Desplazamiento 1 x 2500 PEDIDO',
  '79. con la descripción retocada no se sabe qué modelo es: no se adivina');
select is(pg_temp.avisos('9001-12-01'), '9001-SAT Este plan tiene precio p | 9001-SAT Este plan tiene precio p | 9001-DES Este plan tiene precio p', '80. y se avisa de que hay un precio sin aplicar');

-- ===== Nunca un modelo que el plan no tiene (P2-2 de R-111) =====
select pg_temp.lineas_m1(205, 'Servicio ficticio · Mural ficticio renombrado');
select is(pg_temp.propone('9001-12-03'), '9001-DES Desplazamiento ? x 2500 PEDIDO | 9001-SAT Servicio ficticio 1 x 11000 TARIFA | 9001-ALB Albarán ficticio ? x 8000 ALBARAN', '81. un plan sin pedidos propios toma el servicio, no el modelo de otro plan: sale su tarifa');
update public.trabajos set estado = 'ANULADO' where id = pg_temp.v('w3')::bigint;
select pg_temp.tarifa(1, 'm5', 206, '2026-12-24', jsonb_build_array(jsonb_build_object('grupo_id', pg_temp.v('g1')::bigint, 'tipo_servicio', 'RUTA_TALLER', 'cobertura', 'TOTAL', 'precio_centimos', 15500)));
select is(pg_temp.propone('9001-12-02'), '9001-DES Desplazamiento ? x 2500 PEDIDO | 9001-SAT Servicio ficticio 1 x 15500 TARIFA | 9001-ALB Albarán ficticio ? x 8000 ALBARAN', '82. el del mural gris, también');
select pg_temp.tarifa(1, 'm6', 207, '2026-12-24', jsonb_build_array(jsonb_build_object('grupo_id', pg_temp.v('g1')::bigint, 'tipo_servicio', 'RUTA_TALLER', 'cobertura', 'TOTAL', 'precio_centimos', null)));
select is(pg_temp.propone('9001-12-02'), '9001-DES Desplazamiento ? x 2500 PEDIDO | 9001-SAT Servicio ficticio 1 x - - | 9001-ALB Albarán ficticio ? x 8000 ALBARAN', '83. y sin precio conocido queda vacío: no toma el de otro modelo');
update public.plan_equipos set baja_en = now() where plan_id = '9001-12-01' and equipo_id = (select id from public.equipos where numero_serie = 'A3');
select is(pg_temp.propone('9001-12-01') || ' ' || pg_temp.avisos('9001-12-01'), '9001-SAT Servicio ficticio · Mural ficticio renombrado 2 x 9999 PACTADO | 9001-DES Desplazamiento 1 x 2500 PEDIDO 9001-SAT Los equipos del plan no  | 9001-DES -', '84. si un modelo sale del plan, su línea ya no se propone aunque estuviera en su último pedido, y se avisa');
select * from finish();
rollback;
