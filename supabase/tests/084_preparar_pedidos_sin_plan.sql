-- BD-14 · «Preparar pedidos» con trabajos SIN plan (16/12/2026; rehecha el 20/12 sin la parte del estudio). El EST no lleva
-- pedido nunca (decisión del 16/12, 10:23). Solo datos ficticios (cliente 9001, planes 9001-xx-xx).
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000084a1'), ('00000000-0000-0000-0000-0000000084a2');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000084a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000084a2', 'Técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('91'), ('92')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-' || numero || '-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros;

create temp table r (n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000084' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.of() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000084a1'::uuid $$;
create function pg_temp.abre(k int, tipo text, centro text, plan text default null) returns bigint language sql as $$
  select public.fn_trabajo_abrir(pg_temp.k(k), plan, tipo, 'SIN_CANTIDAD', null, null, '{}', pg_temp.of(), 'OFICINA', (select id from public.centros where numero = centro)) $$;
create function pg_temp.lineas(ref text default 'REF-FIC') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('referencia', ref, 'cantidad_centesimas', 100, 'pvp_centimos', 1000)) $$;
-- Prepara un lote y devuelve 'ok:<nombre del fichero>' o 'error:<mensaje>'.
create function pg_temp.prepara(k int, pedidos jsonb, autor uuid default null) returns text language plpgsql as $$
declare v text;
begin
  select f.nombre_fichero into v from public.fn_pedidos_preparar(pg_temp.k(k), pedidos, date '2026-12-16', coalesce(autor, pg_temp.of())) f;
  return 'ok:' || v;
exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.intento_terminar(k int, t bigint) returns text language plpgsql as $$
begin
  perform public.fn_trabajo_terminar(pg_temp.k(k), t, null, null, null, current_date, current_date, 'PENDIENTE', '{}', pg_temp.of(), 'OFICINA');
  return 'ok';
exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.intenta_pre(k int, t bigint) returns text language plpgsql as $$
begin
  perform public.fn_trabajo_terminar(pg_temp.k(k), t, null, null, null, current_date, current_date, 'ACEPTADO', '{}', pg_temp.of(), 'OFICINA');
  return 'ok';
exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.intenta_rem(k int, t bigint) returns text language plpgsql as $$
begin
  perform public.fn_trabajo_terminar(pg_temp.k(k), t, 'Hecho a distancia', 'RESUELTO', true, current_date, null, null, '{}', pg_temp.of(), 'OFICINA');
  return 'ok';
exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.sin_sesion() returns void language sql as $$ select set_config('request.jwt.claims', '', true) $$;

insert into r values ('ins', pg_temp.abre(1, 'INS', '91')::text), ('des', pg_temp.abre(2, 'DES', '91')::text), ('inc', pg_temp.abre(3, 'INC', '91')::text),
  ('pre', pg_temp.abre(4, 'PRE', '91')::text), ('est', pg_temp.abre(5, 'EST', '91')::text), ('ins2', pg_temp.abre(6, 'INS', '91')::text),
  ('mto', pg_temp.abre(7, 'MTO', '92', '9001-92-01')::text), ('ins3', pg_temp.abre(8, 'INS', '91')::text), ('anu', pg_temp.abre(9, 'INS', '91')::text),
  ('ins4', pg_temp.abre(40, 'INS', '91')::text), ('pre2', pg_temp.abre(41, 'PRE', '91')::text), ('rem', pg_temp.abre(42, 'REM', '91')::text);

select ok(not has_function_privilege('anon', 'public.fn_pedidos_preparar(uuid,jsonb,date,uuid)', 'execute'), '1. anon no prepara pedidos');
select ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where proname = 'fn_pedidos_preparar'), '2. sigue siendo SECURITY DEFINER con search_path vacío');

-- Errores de forma
select is(pg_temp.prepara(10, jsonb_build_array(jsonb_build_object('lineas', pg_temp.lineas()))), 'error:Cada pedido lleva o plan_id o trabajo_id (uno solo)', '3. sin plan ni trabajo: error');
select is(pg_temp.prepara(11, jsonb_build_array(jsonb_build_object('plan_id', '9001-92-01', 'trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas', pg_temp.lineas()))),
  'error:Cada pedido lleva o plan_id o trabajo_id (uno solo)', '4. plan y trabajo a la vez: error');
select is(pg_temp.prepara(12, jsonb_build_array(
    jsonb_build_object('trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas', pg_temp.lineas()),
    jsonb_build_object('trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas', pg_temp.lineas()))), 'error:Hay planes o trabajos repetidos', '5. el mismo trabajo dos veces en el lote: error');
select is(pg_temp.prepara(13, jsonb_build_array(jsonb_build_object('trabajo_id', 987654, 'lineas', pg_temp.lineas()))), 'error:El trabajo 987654 no existe', '6. trabajo inexistente');
select is(pg_temp.prepara(14, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'mto')::bigint, 'lineas', pg_temp.lineas()))),
  'error:El trabajo ' || (select v from r where n = 'mto') || ' tiene plan: prepara su pedido desde el plan o desde el propio trabajo', '7. trabajo con plan: error claro');
select is(pg_temp.prepara(15, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas', '[]'::jsonb))),
  'error:El pedido del plan T-' || lpad((select v from r where n = 'ins'), 5, '0') || ' necesita al menos una línea', '8. sin líneas: error con el T-nnnnn');
select is(pg_temp.prepara(16, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas',
  jsonb_build_array(jsonb_build_object('referencia', 'X', 'cantidad_centesimas', 0, 'pvp_centimos', 0))))), 'error:Cada línea necesita referencia, cantidad mayor que 0 y precio (0 o más)', '9. línea con cantidad 0: error');

-- Tipo que no lleva pedido: error y NADA queda guardado (el lote entero vuelve atrás)
select extensions.alike(pg_temp.prepara(17, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'inc')::bigint, 'lineas', pg_temp.lineas()))), 'error:%no lleva pedido%', '10. un INC no lleva pedido');
select is((select count(*)::int from public.pedido_lineas where trabajo_id = (select v::bigint from r where n = 'inc')), 0, '11. y no le quedaron líneas guardadas');
select extensions.alike(pg_temp.prepara(18, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'pre')::bigint, 'lineas', pg_temp.lineas()))), 'error:%no lleva pedido%', '12. un PRE sin aceptar no lleva pedido');
select is(pg_temp.prepara(19, jsonb_build_array(
    jsonb_build_object('trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas', pg_temp.lineas()),
    jsonb_build_object('trabajo_id', (select v from r where n = 'inc')::bigint, 'lineas', pg_temp.lineas())))::text like 'error:%', true, '13. un lote con uno bueno y uno malo falla entero');
select is((select count(*)::int from public.pedido_lineas where trabajo_id = (select v::bigint from r where n = 'ins')), 0, '14. y el bueno tampoco quedó a medias');
select is((select count(*)::int from public.pedidos_ficheros), 0, '15. ningún fichero generado hasta ahora');

-- Casos buenos
select extensions.alike(pg_temp.prepara(20, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas', pg_temp.lineas('REF-INS')))), 'ok:PEDIDOS_KO-MTO_20261216_%', '16. una INS sin plan se prepara');
select is((select count(*)::int from public.pedido_lineas where trabajo_id = (select v::bigint from r where n = 'ins') and not anulada), 1, '17. con su línea guardada');
select ok((select convert_from(contenido, 'LATIN1') from public.pedidos_ficheros order by id desc limit 1) ~ (';T-' || lpad((select v from r where n = 'ins'), 5, '0') || ';'), '18. el fichero lleva T-nnnnn en el campo 19');
select is((select count(*)::int from public.trabajos where plan_id is null and tipo = 'MANTENIMIENTO'), 0, '19. no se abrió ningún trabajo nuevo para el pedido sin plan');
select is(pg_temp.prepara(20, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas', pg_temp.lineas('REF-INS')))),
  (select 'ok:' || nombre_fichero from public.pedidos_ficheros order by id desc limit 1), '20. repetir la misma petición devuelve el mismo fichero');
select is((select count(*)::int from public.pedidos_ficheros), 1, '21. sin duplicar el fichero');
select extensions.alike(pg_temp.prepara(21, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'ins')::bigint, 'lineas', pg_temp.lineas('OTRA')))),
  'error:%ya está en un fichero%', '22. el mismo trabajo en un lote nuevo: ya está en un fichero');

-- EST: no lleva pedido, ni al abrirlo ni con el resultado registrado (decisión del 16/12, 10:23; 20261216110000)
select extensions.alike(pg_temp.prepara(27, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'est')::bigint, 'lineas', pg_temp.lineas('REF-EST')))),
  'error:%no lleva pedido%', '22b. un EST no lleva pedido');
select is(pg_temp.intento_terminar(29, (select v::bigint from r where n = 'est')), 'ok', '22c. se registra su resultado (PENDIENTE: hecho y enviado)');
select extensions.alike(pg_temp.prepara(28, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'est')::bigint, 'lineas', pg_temp.lineas('REF-EST')))),
  'error:%no lleva pedido%', '22d. con el resultado registrado, tampoco lleva pedido');

-- Lote mixto: un plan (se abre MTO) y dos trabajos sin plan (DES e INS)
select extensions.alike(pg_temp.prepara(22, jsonb_build_array(
    jsonb_build_object('plan_id', '9001-91-01', 'lineas', pg_temp.lineas('REF-PLAN')),
    jsonb_build_object('trabajo_id', (select v from r where n = 'des')::bigint, 'lineas', pg_temp.lineas('REF-DES')),
    jsonb_build_object('trabajo_id', (select v from r where n = 'ins2')::bigint, 'lineas', pg_temp.lineas('REF-INS2')))), 'ok:%', '23. lote mixto con plan y sin plan');
select is((select count(*)::int from public.trabajos where plan_id = '9001-91-01' and tipo = 'MANTENIMIENTO' and estado = 'ABIERTO'), 1, '24. el plan abrió su trabajo') ;
select ok((select convert_from(contenido, 'LATIN1') from public.pedidos_ficheros order by id desc limit 1) like '%;9001-91-01;%', '25. el fichero mixto lleva el plan en el campo 19');
select ok((select convert_from(contenido, 'LATIN1') from public.pedidos_ficheros order by id desc limit 1) ~ (';T-' || lpad((select v from r where n = 'des'), 5, '0') || ';'), '26. y el T-nnnnn de la DES');

-- Anulado, técnico y regresión del plan abierto
update public.trabajos set estado = 'ANULADO' where id = (select v::bigint from r where n = 'anu');
select extensions.alike(pg_temp.prepara(23, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'anu')::bigint, 'lineas', pg_temp.lineas()))), 'error:%anulado%', '27. un trabajo anulado no lleva pedido');
select is(pg_temp.prepara(24, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'ins2')::bigint, 'lineas', pg_temp.lineas())), '00000000-0000-0000-0000-0000000084a2'),
  'error:Solo oficina y administración preparan pedidos', '28. un técnico no prepara pedidos');
select extensions.alike(pg_temp.prepara(25, jsonb_build_array(jsonb_build_object('plan_id', '9001-92-01', 'lineas', pg_temp.lineas()))), 'error:El plan 9001-92-01 ya tiene un trabajo de mantenimiento abierto%', '29. con plan, sigue rechazando si ya hay un MTO abierto');
select extensions.alike(pg_temp.prepara(26, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'ins3')::bigint, 'tecnico_id', '00000000-0000-0000-0000-0000000084a2', 'lineas', pg_temp.lineas()))), 'ok:%', '30. un trabajo sin plan admite técnico elegido');

-- P1-1 del dictamen del 20/12: el mismo trabajo escrito de dos formas cuenta como repetido; un identificador no numérico se rechaza
select is(pg_temp.prepara(43, jsonb_build_array(
    jsonb_build_object('trabajo_id', (select v from r where n = 'ins4')::bigint, 'lineas', pg_temp.lineas('REF-A')),
    jsonb_build_object('trabajo_id', (select v from r where n = 'ins4'), 'lineas', pg_temp.lineas('REF-B')))), 'error:Hay planes o trabajos repetidos', '31. el número y su texto son el mismo trabajo: repetido');
select is(pg_temp.prepara(44, jsonb_build_array(
    jsonb_build_object('trabajo_id', (select v from r where n = 'ins4')::bigint, 'lineas', pg_temp.lineas('REF-A')),
    jsonb_build_object('trabajo_id', '0' || (select v from r where n = 'ins4'), 'lineas', pg_temp.lineas('REF-B')))), 'error:Hay planes o trabajos repetidos', '32. con un cero a la izquierda, también');
select is(pg_temp.prepara(45, jsonb_build_array(jsonb_build_object('trabajo_id', '12a', 'lineas', pg_temp.lineas()))), 'error:El trabajo de cada pedido tiene que ser un número de trabajo', '33. un identificador que no es un número se rechaza');
select is((select count(*)::int from public.pedido_lineas where trabajo_id = (select v::bigint from r where n = 'ins4')), 0, '34. y ningún lote inválido dejó líneas');
select extensions.alike(pg_temp.prepara(46, jsonb_build_array(jsonb_build_object('trabajo_id', '0' || (select v from r where n = 'ins4'), 'lineas', pg_temp.lineas('REF-C')))), 'ok:%', '35. con ceros a la izquierda se prepara el trabajo correcto');
select is((select string_agg(referencia, ',') from public.pedido_lineas where trabajo_id = (select v::bigint from r where n = 'ins4') and not anulada), 'REF-C', '36. con sus líneas');

-- Casos buenos de PRE aceptado y REM con cargo (complemento pedido por el dictamen)
select is(pg_temp.intenta_pre(47, (select v::bigint from r where n = 'pre2')), 'ok', '37. el presupuesto se acepta');
select extensions.alike(pg_temp.prepara(48, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'pre2')::bigint, 'lineas', pg_temp.lineas('REF-PRE')))), 'ok:%', '38. un PRE aceptado sin plan se prepara');
select is(pg_temp.intenta_rem(49, (select v::bigint from r where n = 'rem')), 'ok', '39. la asistencia remota se termina con cargo');
select extensions.alike(pg_temp.prepara(50, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'rem')::bigint, 'lineas', pg_temp.lineas('REF-REM')))), 'ok:%', '40. una REM con cargo sin plan se prepara');

-- P1 de Codex sobre d1f0ce6: un trabajo ya cerrado conserva su técnico aunque el pedido traiga tecnico_id
insert into r values ('rem2', pg_temp.abre(51, 'REM', '91')::text);
select is(pg_temp.intenta_rem(52, (select v::bigint from r where n = 'rem2')), 'ok', '41. otra asistencia remota se termina con cargo');
insert into r select 'rem2_tec', coalesce(tecnico_id::text, '-') from public.trabajos where id = (select v::bigint from r where n = 'rem2');
select isnt((select estado from public.trabajos where id = (select v::bigint from r where n = 'rem2')), 'ABIERTO', '42. y queda cerrada');
select extensions.alike(pg_temp.prepara(53, jsonb_build_array(jsonb_build_object('trabajo_id', (select v from r where n = 'rem2')::bigint,
  'tecnico_id', '00000000-0000-0000-0000-0000000084a2', 'lineas', pg_temp.lineas('REF-REM2')))), 'ok:%', '43. su pedido se prepara aunque traiga técnico');
select is((select coalesce(tecnico_id::text, '-') from public.trabajos where id = (select v::bigint from r where n = 'rem2')),
  (select v from r where n = 'rem2_tec'), '44. pero el trabajo cerrado conserva su técnico');

select * from finish();
rollback;
