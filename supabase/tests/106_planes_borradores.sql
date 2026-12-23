-- Borrador de fechas de los planes (decisión de administración del 23/12/2026). Solo datos ficticios 9001.
-- Los cambios se hacen con las funciones de la aplicación y con la sesión de cada rol. Las salidas y paradas se insertan
-- como en 052_cambios_ruta.
begin;
create extension if not exists pgtap with schema extensions;
select plan(68);

insert into auth.users (id) select ('00000000-0000-0000-0000-0000001060a' || n)::uuid from generate_series(1, 4) n;
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000001060a1', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-0000001060a2', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-0000001060a3', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-0000001060a4', 'Otra oficina ficticia', 'oficina');
insert into public.zonas (codigo, nombre, nivel) values ('48.01', 'Zona ficticia', 2) on conflict do nothing;
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre, zona_codigo, zona_estado)
  select c.id, x.n, 'Centro ficticio ' || x.n, x.z, x.e from public.clientes c,
    (values ('06', '48.01', 'CONFIRMADA'), ('07', '48.01', 'PROPUESTA'), ('08', null, null)) x(n, z, e);

create function pg_temp.hoy(d int) returns date language sql stable as $$ select (now() at time zone 'Europe/Madrid')::date + d $$;
-- Seis planes en el centro 06, uno en el 07 (zona propuesta) y otro en el 08 (sin zona). Vencen dentro de unos 100 días.
insert into public.planes (id, centro_id, periodicidad_meses, nivel_periodicidad, donde_se_hace, fecha_programada)
select case n when 7 then '9001-07-01' when 8 then '9001-08-01' else '9001-06-0' || n end, (select id from public.centros where numero = case n when 7 then '07' when 8 then '08' else '06' end),
       12, case n when 8 then 'SIN CONFIRMAR' else 'CONFIRMADO' end, 'CENTRO', case when n = 2 then null else pg_temp.hoy(20 + n) end
from generate_series(1, 8) n;
insert into public.albaranes (plan_id, numero, fecha, origen)
  select id, 'F-' || id, (pg_temp.hoy(100) - interval '12 months')::date, 'HISTORICO' from public.planes;

create temp table k (n text primary key, v bigint);
grant select, insert on k to authenticated;
create function pg_temp.k(x text) returns bigint language sql as $$ select v from k where n = x $$;
create function pg_temp.clave(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000001060' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.soy(n int) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-0000001060a' || n, 'role', 'authenticated')::text, true) $$;
create function pg_temp.prog(p text) returns date language sql as $$ select fecha_programada from public.planes where id = p $$;
-- Una fila para añadir, con la fecha que tiene ahora el plan.
create function pg_temp.f(p text, dias int) returns jsonb language sql as $$
  select jsonb_build_object('plan_id', p, 'antes', pg_temp.prog(p), 'fecha', pg_temp.hoy(dias)) $$;
-- Lo que administración tiene delante: las filas marcadas.
create function pg_temp.marcadas(b bigint) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('plan_id', plan_id, 'antes', fecha_anterior, 'fecha', fecha_propuesta) order by plan_id desc)
  from public.v_planes_borradores_filas where borrador_id = b and marcada $$;
create function pg_temp.fila(b text, p text) returns public.v_planes_borradores_filas language sql as $$
  select * from public.v_planes_borradores_filas where borrador_id = pg_temp.k(b) and plan_id = p $$;

create temp table foto as select p.*, v.vencimiento, v.estado as est, v.prioridad from public.planes p join public.v_vencimientos v on v.plan_id = p.id;
grant select on foto to authenticated;
create function pg_temp.cambiados() returns text language sql as $$
  select coalesce(string_agg(a.id, ',' order by a.id), '') from foto a join public.planes p on p.id = a.id
   where to_jsonb(p) is distinct from to_jsonb(a) - 'vencimiento' - 'est' - 'prioridad' $$;

-- ------------------------------------------------------------------ Permisos
select ok(not has_table_privilege('authenticated', 'public.planes_borradores', 'insert, update, delete')
          and not has_table_privilege('authenticated', 'public.planes_borradores_filas', 'insert, update, delete'),
  '1. nadie escribe directamente en las tablas del borrador');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'fn\_planes\_borrador%'
              and (not p.prosecdef or p.proconfig is distinct from array['search_path=""']
                   or has_function_privilege('anon', p.oid, 'execute'))), 0,
  '2. todas las funciones: security definer, search_path vacío y nada para anon');

set local role authenticated;
select pg_temp.soy(3);
select throws_like($$ select public.fn_planes_borrador_crear(pg_temp.clave(1), 'Rutas del técnico') $$,
  '%Solo administración y oficina%', '3. el técnico no crea borradores');

select pg_temp.soy(2);
insert into k select 'b', public.fn_planes_borrador_crear(pg_temp.clave(2), '  Rutas enero · Bizkaia ');
select is((select nombre || '|' || estado || '|' || creado_por_nombre from public.v_planes_borradores where id = pg_temp.k('b')),
  'Rutas enero · Bizkaia|BORRADOR|Oficina ficticia', '4. oficina crea un borrador con nombre');
select is(public.fn_planes_borrador_crear(pg_temp.clave(2), 'Rutas enero · Bizkaia'), pg_temp.k('b'), '5. repetir con la misma clave no crea otro');
select throws_like($$ select public.fn_planes_borrador_crear(pg_temp.clave(3), ' a ') $$, '%nombre%', '6. hace falta un nombre');

-- ------------------------------------------------------------------ Añadir
select is(public.fn_planes_borrador_anadir(pg_temp.clave(10), pg_temp.k('b'), jsonb_build_array(
    pg_temp.f('9001-06-01', 60), pg_temp.f('9001-06-02', 61), pg_temp.f('9001-06-03', 62), pg_temp.f('9001-07-01', 63),
    pg_temp.f('9001-08-01', 150) || '{"origen": "PROPUESTA", "motivo": "Zona ficticia"}')), 5, '7. oficina añade cinco planes de una vez');
select is(pg_temp.cambiados(), '', '8. con el borrador preparado no cambia NINGÚN dato de NINGÚN plan');
select is((select count(*)::int from public.v_vencimientos v join foto a on a.id = v.plan_id
            where (v.vencimiento, v.estado, v.prioridad) is distinct from (a.vencimiento, a.est, a.prioridad)), 0,
  '9. ni su vencimiento, ni su estado, ni su prioridad');
select throws_like($$ select public.fn_planes_borrador_anadir(pg_temp.clave(11), pg_temp.k('b'), jsonb_build_array(
    jsonb_build_object('plan_id', '9001-06-04', 'antes', pg_temp.hoy(5), 'fecha', pg_temp.hoy(50)))) $$,
  '%Otra persona ha cambiado la fecha de 9001-06-04%', '10. si la fecha que veía ya no es la del plan, no se añade');
select throws_like($$ select public.fn_planes_borrador_anadir(pg_temp.clave(12), pg_temp.k('b'), jsonb_build_array(pg_temp.f('9001-06-04', -1))) $$,
  '%anterior a hoy%', '11. no se propone una fecha pasada');
select throws_like($$ select public.fn_planes_borrador_anadir(pg_temp.clave(13), pg_temp.k('b'), jsonb_build_array(pg_temp.f('9001-06-04', 24))) $$,
  '%ya tiene el plan%', '12. ni la misma que ya tiene');
select throws_like($$ select public.fn_planes_borrador_anadir(pg_temp.clave(14), pg_temp.k('b'), jsonb_build_array(pg_temp.f('9001-06-04', 40), pg_temp.f('9001-06-04', 41))) $$,
  '%repetido%', '13. ni el mismo plan dos veces');
select is((select count(*)::int from public.v_planes_borradores_filas where borrador_id = pg_temp.k('b')), 5, '14. los rechazos no dejan nada a medias');

-- ------------------------------------------------------------------ Revisión y avisos
select is((pg_temp.fila('b', '9001-06-01')).desplazamiento, 39, '15. desplazamiento en días desde la fecha programada');
select is((pg_temp.fila('b', '9001-06-02')).desplazamiento, 61 - 100, '16. sin fecha programada, desde el vencimiento');
select ok((pg_temp.fila('b', '9001-08-01')).pasa_del_vencimiento and (pg_temp.fila('b', '9001-08-01')).sin_zona
          and (pg_temp.fila('b', '9001-08-01')).periodicidad_sin_confirmar and not (pg_temp.fila('b', '9001-08-01')).fuera_de_margen,
  '17. avisos: pasa del vencimiento (dentro del margen), sin zona y periodicidad sin confirmar');
select ok((pg_temp.fila('b', '9001-07-01')).zona_por_confirmar and not (pg_temp.fila('b', '9001-06-01')).zona_por_confirmar,
  '18. aviso: zona propuesta sin confirmar');
select is(public.fn_planes_borrador_filas_cambiar(pg_temp.clave(20), pg_temp.k('b'), array['9001-08-01'],
  jsonb_build_object('fecha', pg_temp.hoy(191))), 1, '19. se edita la fecha propuesta');
select ok((pg_temp.fila('b', '9001-08-01')).fuera_de_margen and (pg_temp.fila('b', '9001-08-01')).origen = 'MANUAL'
          and (pg_temp.fila('b', '9001-08-01')).motivo is null, '20. a 91 días del vencimiento: fuera del margen; deja de ser propuesta del programa');
select throws_like($$ select public.fn_planes_borrador_filas_cambiar(pg_temp.clave(21), pg_temp.k('b'), array['9001-06-01'], '{"resultado": "MOVIDA"}') $$,
  '%solo se cambian%', '21. no se cambia otra cosa');
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.salidas (fecha, estado) values (pg_temp.hoy(25), 'PREPARADA'), (pg_temp.hoy(-3), 'CERRADA');
insert into public.paradas (salida_id, plan_id, orden, accion, confirmacion)
  select s.id, '9001-06-03', 1, 'RECOGIDA', 'CONFIRMADA' from public.salidas s;
insert into k values ('t', public.fn_trabajo_abrir(pg_temp.clave(22), '9001-06-01', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}',
  '00000000-0000-0000-0000-0000001060a2'));
select ok((pg_temp.fila('b', '9001-06-03')).visita_confirmada and jsonb_array_length((pg_temp.fila('b', '9001-06-03')).salidas) = 1,
  '22. avisos: en una salida preparada (la cerrada no cuenta) y visita ya confirmada');
select is((pg_temp.fila('b', '9001-06-01')).trabajos_abiertos, array[pg_temp.k('t')], '23. aviso: trabajo abierto');

-- ------------------------------------------------------------------ El técnico no ve nada
set local role authenticated;
select pg_temp.soy(3);
select is((select count(*)::int from public.planes_borradores) + (select count(*)::int from public.planes_borradores_filas)
        + (select count(*)::int from public.v_planes_borradores) + (select count(*)::int from public.v_planes_borradores_filas), 0,
  '24. el técnico no ve ningún borrador ni ninguna fila');
select throws_like($$ select public.fn_planes_borrador_anadir(pg_temp.clave(30), pg_temp.k('b'), '[{"plan_id":"9001-06-04","antes":null,"fecha":"2099-01-01"}]') $$,
  '%Solo administración y oficina%', '25. ni añade');
select throws_like($$ select public.fn_planes_borrador_autorizar(pg_temp.clave(31), pg_temp.k('b'), '[{"plan_id":"9001-06-01","antes":null,"fecha":"2099-01-01"}]') $$,
  '%Solo administración%', '26. ni autoriza');

-- ------------------------------------------------------------------ Oficina prepara, no autoriza
select pg_temp.soy(2);
select throws_like($$ select public.fn_planes_borrador_autorizar(pg_temp.clave(32), pg_temp.k('b'), pg_temp.marcadas(pg_temp.k('b'))) $$,
  '%Solo administración autoriza%', '27. oficina NO autoriza (lo impide la base)');
select throws_like($$ select public.fn_planes_borrador_autorizar(pg_temp.clave(33), pg_temp.k('b'), pg_temp.marcadas(pg_temp.k('b')),
    '00000000-0000-0000-0000-0000001060a1') $$,
  '%Solo administración autoriza%', '28. ni diciendo que es administración');
select is(pg_temp.cambiados(), '', '29. y sigue sin cambiar ningún plan');
select is(public.fn_planes_borrador_filas_cambiar(pg_temp.clave(34), pg_temp.k('b'), array['9001-07-01', '9001-08-01'], '{"marcada": false}'), 2,
  '30. se desmarcan dos planes');
select is(public.fn_planes_borrador_filas_quitar(pg_temp.clave(35), pg_temp.k('b'), array['9001-08-01']), 1, '31. se quita una fila');
select is((select count(*)::int from public.planes_borradores_filas where borrador_id = pg_temp.k('b')), 5, '32. quitar no borra: queda marcada como quitada');

-- ------------------------------------------------------------------ Autorizar: se para si algo ha cambiado
select pg_temp.soy(1);
insert into k values ('n_ev', (select count(*) from public.eventos));
create temp table vistas as select pg_temp.marcadas(pg_temp.k('b')) as v;
select public.fn_planes_borrador_filas_cambiar(pg_temp.clave(40), pg_temp.k('b'), array['9001-06-02'], jsonb_build_object('fecha', pg_temp.hoy(70)));
select throws_like($$ select public.fn_planes_borrador_autorizar(pg_temp.clave(41), pg_temp.k('b'), (select v from vistas)) $$,
  '%ha cambiado desde que lo abriste%', '33. si el borrador ya no es el que se veía, no se autoriza');
select public.fn_dato_editar(pg_temp.clave(42), 'planes', '9001-06-03', jsonb_build_object('fecha_programada', pg_temp.hoy(33)),
  jsonb_build_object('fecha_programada', pg_temp.hoy(23)));
select is((pg_temp.fila('b', '9001-06-03')).cambios, array['FECHA'], '34. un plan movido por otra vía sale como «ha cambiado»');
select throws_like($$ select public.fn_planes_borrador_autorizar(pg_temp.clave(43), pg_temp.k('b'), pg_temp.marcadas(pg_temp.k('b'))) $$,
  '%No se ha movido nada%9001-06-03%', '35. con una fila cambiada no se mueve NADA y se dice cuál es');
select is(pg_temp.cambiados(), '9001-06-03', '36. los demás planes siguen como estaban (solo el que se movió a mano)');
select is((select estado from public.planes_borradores where id = pg_temp.k('b')), 'BORRADOR', '37. y el borrador sigue abierto');
select public.fn_planes_borrador_filas_cambiar(pg_temp.clave(44), pg_temp.k('b'), array['9001-06-03'], '{"revisada": true}');
select ok((pg_temp.fila('b', '9001-06-03')).cambios = '{}' and (pg_temp.fila('b', '9001-06-03')).fecha_anterior = pg_temp.hoy(33)
          and (pg_temp.fila('b', '9001-06-03')).fecha_propuesta = pg_temp.hoy(62), '38. «revisada» toma el plan como está ahora y mantiene la propuesta');
-- Baja del plan mientras estaba en el borrador.
select public.fn_dato_editar(pg_temp.clave(45), 'planes', '9001-06-02', '{"activo": false}', '{"activo": true}');
select is((pg_temp.fila('b', '9001-06-02')).cambios, array['BAJA'], '39. un plan dado de baja también se señala');
select throws_like($$ select public.fn_planes_borrador_autorizar(pg_temp.clave(46), pg_temp.k('b'), pg_temp.marcadas(pg_temp.k('b'))) $$,
  '%No se ha movido nada%9001-06-02%', '40. y también para la autorización');
select throws_like($$ select public.fn_planes_borrador_filas_cambiar(pg_temp.clave(47), pg_temp.k('b'), array['9001-06-02'], '{"revisada": true}') $$,
  '%de baja%', '41. una baja no se da por revisada');
select public.fn_dato_editar(pg_temp.clave(48), 'planes', '9001-06-02', '{"activo": true}', '{"activo": false}');

-- ------------------------------------------------------------------ Autorizar lo marcado
create temp table venc as select plan_id, vencimiento from public.v_vencimientos;
update vistas set v = pg_temp.marcadas(pg_temp.k('b')) where true;
select is(public.fn_planes_borrador_autorizar(pg_temp.clave(50), pg_temp.k('b'), (select v from vistas)),
  jsonb_build_object('borrador_id', pg_temp.k('b'), 'movidos', 3), '42. administración autoriza y se mueven los 3 marcados');
select is(array[pg_temp.prog('9001-06-01'), pg_temp.prog('9001-06-02'), pg_temp.prog('9001-06-03')],
  array[pg_temp.hoy(60), pg_temp.hoy(70), pg_temp.hoy(62)], '43. cada uno a su fecha');
select is(array[pg_temp.prog('9001-07-01'), pg_temp.prog('9001-08-01'), pg_temp.prog('9001-06-04')],
  array[pg_temp.hoy(27), pg_temp.hoy(28), pg_temp.hoy(24)], '44. el no marcado, el quitado y el que no estaba, sin tocar');
select is((select count(*)::int from public.v_vencimientos v join venc a using (plan_id) where v.vencimiento is distinct from a.vencimiento), 0,
  '45. mover la visita no cambia el vencimiento de ningún plan');
select is((select resultado from public.planes_borradores_filas where borrador_id = pg_temp.k('b') and plan_id = '9001-07-01'), 'NO_AUTORIZADA',
  '46. la fila sin marcar queda como no autorizada');
select is((select estado || '|' || autorizado_por_nombre || '|' || movidos from public.v_planes_borradores where id = pg_temp.k('b')),
  'AUTORIZADO|Administración ficticia|3', '47. queda quién lo autorizó');
select is((select count(*)::int from public.eventos e join public.planes_borradores_filas f on f.evento_id = e.id
            where f.borrador_id = pg_temp.k('b') and e.tipo = 'dato_editar' and e.registro_id = f.plan_id and e.autor = auth.uid()
              and e.datos -> 'campos' -> 'fecha_programada' = jsonb_build_object('antes', f.fecha_anterior, 'despues', f.fecha_propuesta)), 3,
  '48. un evento «dato_editar» por plan, con la fecha de antes y la de después');
insert into k values ('n2', (select count(*) from public.eventos));
select is(public.fn_planes_borrador_autorizar(pg_temp.clave(50), pg_temp.k('b'), (select v from vistas)) ->> 'movidos', '3',
  '49. repetir con la misma clave responde lo mismo');
select is((select count(*) from public.eventos), pg_temp.k('n2'), '50. y no hace nada más');
select throws_like($$ select public.fn_planes_borrador_autorizar(pg_temp.clave(51), pg_temp.k('b'), (select v from vistas)) $$,
  '%ya está autorizado%', '51. con otra clave tampoco se aplica dos veces');
select throws_like($$ select public.fn_planes_borrador_filas_quitar(pg_temp.clave(52), pg_temp.k('b'), array['9001-06-01']) $$,
  '%no se puede cambiar%', '52. un borrador autorizado ya no se toca');

-- ------------------------------------------------------------------ Deshacer
select pg_temp.soy(2);
select throws_like($$ select public.fn_planes_borrador_deshacer(pg_temp.clave(60), pg_temp.k('b')) $$, '%Solo administración%', '53. oficina no deshace');
select pg_temp.soy(1);
-- 03: movido después y devuelto a mano a la misma fecha (la fecha coincide, pero alguien decidió sobre ella).
select public.fn_dato_editar(pg_temp.clave(61), 'planes', '9001-06-03', jsonb_build_object('fecha_programada', pg_temp.hoy(80)), jsonb_build_object('fecha_programada', pg_temp.hoy(62)));
select public.fn_dato_editar(pg_temp.clave(62), 'planes', '9001-06-03', jsonb_build_object('fecha_programada', pg_temp.hoy(62)), jsonb_build_object('fecha_programada', pg_temp.hoy(80)));
-- 02: un cambio que no es de fecha no impide devolverla.
select public.fn_dato_editar(pg_temp.clave(63), 'planes', '9001-06-02', '{"notas": "Nota ficticia"}', '{"notas": null}');
select is((pg_temp.fila('b', '9001-06-03')).no_se_devuelve, 'FECHA', '54. la pantalla ya dice cuál no se podrá devolver');
select is(public.fn_planes_borrador_deshacer(pg_temp.clave(64), pg_temp.k('b')),
  jsonb_build_object('borrador_id', pg_temp.k('b'), 'devueltos', 2, 'no_devueltos', '[{"plan_id": "9001-06-03", "motivo": "FECHA"}]'::jsonb),
  '55. deshacer devuelve dos y dice cuál no');
select is(array[pg_temp.prog('9001-06-01'), pg_temp.prog('9001-06-02'), pg_temp.prog('9001-06-03')],
  array[pg_temp.hoy(21), null, pg_temp.hoy(62)], '56. la fecha de antes (también «sin fecha»); el cambiado después no se toca');
select is((select estado || '|' || devueltos || '|' || no_devueltos from public.v_planes_borradores where id = pg_temp.k('b')), 'DESHECHO|2|1',
  '57. el historial lo cuenta');
insert into k values ('n3', (select count(*) from public.eventos));
select is(public.fn_planes_borrador_deshacer(pg_temp.clave(64), pg_temp.k('b')) ->> 'devueltos', '2', '58. repetir deshacer responde lo mismo');
select is((select count(*) from public.eventos), pg_temp.k('n3'), '59. sin hacer nada más');

-- Lote entero sin cambios posteriores, y lote que ya no se puede deshacer porque hay un resultado registrado.
insert into k select 'c', public.fn_planes_borrador_crear(pg_temp.clave(70), 'Segundo borrador');
select public.fn_planes_borrador_anadir(pg_temp.clave(71), pg_temp.k('c'), jsonb_build_array(pg_temp.f('9001-06-04', 64), pg_temp.f('9001-06-05', 65)));
insert into k select 'd', public.fn_planes_borrador_crear(pg_temp.clave(72), 'Tercer borrador');
select public.fn_planes_borrador_anadir(pg_temp.clave(73), pg_temp.k('d'), jsonb_build_array(pg_temp.f('9001-06-04', 66)));
select is((pg_temp.fila('d', '9001-06-04')).otros_borradores, array['Segundo borrador'], '60. aviso: el plan está también en otro borrador');
select public.fn_planes_borrador_autorizar(pg_temp.clave(74), pg_temp.k('c'), pg_temp.marcadas(pg_temp.k('c')));
select is((pg_temp.fila('d', '9001-06-04')).cambios, array['FECHA'], '61. al autorizar uno, en el otro sale como cambiado');
select is(public.fn_planes_borrador_deshacer(pg_temp.clave(75), pg_temp.k('c')) -> 'no_devueltos', '[]'::jsonb, '62. sin cambios posteriores se deshace entero');
select is(array[pg_temp.prog('9001-06-04'), pg_temp.prog('9001-06-05')], array[pg_temp.hoy(24), pg_temp.hoy(25)], '63. y vuelven sus fechas');
insert into k select 'e', public.fn_planes_borrador_crear(pg_temp.clave(76), 'Cuarto borrador');
select public.fn_planes_borrador_anadir(pg_temp.clave(77), pg_temp.k('e'), jsonb_build_array(pg_temp.f('9001-06-01', 45)));
select public.fn_planes_borrador_autorizar(pg_temp.clave(78), pg_temp.k('e'), pg_temp.marcadas(pg_temp.k('e')));
reset role;
-- Toda la prueba va en una transacción (now() no avanza): se retrasa la autorización un minuto para que el resultado sea posterior.
update public.planes_borradores set autorizado_en = autorizado_en - interval '1 minute' where id = pg_temp.k('e');
select public.fn_trabajo_no_realizado(pg_temp.clave(79), pg_temp.k('t'), pg_temp.hoy(0), 'Cerrado (ficticio)');
set local role authenticated;
select throws_like($$ select public.fn_planes_borrador_deshacer(pg_temp.clave(80), pg_temp.k('e')) $$, '%No se puede deshacer%',
  '64. con un resultado registrado después no se devuelve la fecha; si no queda ninguno, no se deshace');

-- ------------------------------------------------------------------ Descartar
select pg_temp.soy(2);
select throws_like($$ select public.fn_planes_borrador_descartar(pg_temp.clave(90), pg_temp.k('d')) $$, '%lo creó otra persona%',
  '65. oficina no descarta un borrador que no es suyo');
select pg_temp.soy(1);
create temp table foto2 as select to_jsonb(p) as j from public.planes p;
select is(public.fn_planes_borrador_descartar(pg_temp.clave(91), pg_temp.k('d')), pg_temp.k('d'), '66. administración sí');
select is((select count(*)::int from public.planes p where to_jsonb(p) not in (select j from foto2)), 0, '67. descartar no toca ningún plan');
select is((select string_agg(estado, ',' order by id) from public.v_planes_borradores), 'DESHECHO,DESHECHO,DESCARTADO,AUTORIZADO', '68. historial con todos los estados');

select * from finish();
rollback;
