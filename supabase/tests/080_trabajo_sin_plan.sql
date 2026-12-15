-- BORRADOR · «Nuevo trabajo» (20261215190000_trabajo_sin_plan): tipos Presupuesto, Remoto e Incidencia y trabajos sin plan.
-- Comprueba el esquema, fn_trabajo_abrir, los avisos claros que sustituyen a errores en bruto o a ficheros vacíos, la visibilidad del
-- técnico y que los trabajos nuevos no tocan vencimientos ni servicios. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000080a0'), ('00000000-0000-0000-0000-0000000080a1'),
  ('00000000-0000-0000-0000-0000000080a2'), ('00000000-0000-0000-0000-0000000080a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000080a0', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000080a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000080a2', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000080a3', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre)
  select c.id, v.n, 'Centro ficticio ' || v.n from public.clientes c, (values ('01'), ('02')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion, modalidad_sat)
  select '9001-' || c.numero || '-01', c.id, 12, 'IDENTIFICADOS', 'ACTIVO', 'TALLER' from public.centros c;
create temp table dest as select (select id from public.clientes where codigo_erp = '9001') as cliente,
  (select id from public.centros where numero = '01') as c1, (select id from public.centros where numero = '02') as c2;
grant select on dest to authenticated;
create temp table r (caso text primary key, v text);
grant all on r to authenticated;
create function pg_temp.ej(caso text, sentencia text) returns void language plpgsql as $$
declare v text;
begin
  begin execute sentencia into v; insert into r values (caso, 'ok:' || coalesce(v, ''));
  exception when others then insert into r values (caso, 'error:' || sqlerrm);
  end;
end $$;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-000000080' || lpad(n::text, 3, '0'))::uuid $$;
grant execute on all functions in schema pg_temp to authenticated;
create temp table venc_antes as select plan_id, vencimiento, estado, prioridad from public.v_vencimientos;

-- ===== A. Esquema =====
select lives_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-01-01', 'PRESUPUESTO', 'TALLER') $$, 'A1. PRESUPUESTO con plan');
select lives_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-01-01', 'PRESUPUESTO', 'TALLER') $$,
  'A2. un segundo PRESUPUESTO abierto en el mismo plan (los tipos nuevos no tienen límite de uno)');
select lives_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace, centro_id) select null, 'INCIDENCIA', 'CENTRO', c1 from dest $$, 'A3. INCIDENCIA sin plan con centro');
select lives_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace, centro_id) select null, 'INCIDENCIA', 'CENTRO', c1 from dest $$, 'A4. dos INCIDENCIA abiertas sin plan en el mismo centro');
select lives_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace, cliente_id) select null, 'REMOTO', 'TALLER', cliente from dest $$, 'A5. REMOTO sin plan con cliente');
select throws_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-01-01', 'OTRO', 'TALLER') $$, '23514', null, 'A6. un tipo desconocido se rechaza');
select throws_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values (null, 'REMOTO', 'TALLER') $$, '23514', null, 'A7. sin plan hace falta cliente o centro');
select throws_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace, centro_id, cliente_id) select null, 'REMOTO', 'TALLER', c1, cliente from dest $$, '23514', null, 'A8. sin plan, cliente y centro a la vez se rechaza (uno solo)');
select throws_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace, centro_id) select '9001-01-01', 'REMOTO', 'TALLER', c1 from dest $$, '23514', null, 'A9. con plan, el centro sale del plan: no se guarda aparte');
select lives_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-02-01', 'MANTENIMIENTO', 'TALLER') $$, 'A10. MANTENIMIENTO con plan, como siempre');
select throws_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-02-01', 'MANTENIMIENTO', 'TALLER') $$, '23505', null, 'A11. «un abierto por plan y tipo» sigue en MANTENIMIENTO');
select lives_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-02-01', 'REPARACION', 'TALLER') $$, 'A12. REPARACION con plan, como siempre');
select throws_ok($$ insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-02-01', 'REPARACION', 'TALLER') $$, '23505', null, 'A13. y en REPARACION');

-- ===== B. fn_trabajo_abrir =====
select pg_temp.ej('b1', format($$select public.fn_trabajo_abrir(pg_temp.k(1), null, 'INCIDENCIA', 'SIN_CANTIDAD', null, 'Descripción ficticia', '{}', '00000000-0000-0000-0000-0000000080a1', 'OFICINA', %s, null, 'CENTRO')$$, (select c2 from dest)));
select pg_temp.ej('b1r', format($$select public.fn_trabajo_abrir(pg_temp.k(1), null, 'INCIDENCIA', 'SIN_CANTIDAD', null, 'Descripción ficticia', '{}', '00000000-0000-0000-0000-0000000080a1', 'OFICINA', %s, null, 'CENTRO')$$, (select c2 from dest)));
select pg_temp.ej('b2', format($$select public.fn_trabajo_abrir(pg_temp.k(2), null, 'REMOTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a0', 'OFICINA', null, %s, 'TALLER')$$, (select cliente from dest)));
select pg_temp.ej('b3', $$select public.fn_trabajo_abrir(pg_temp.k(3), null, 'REMOTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a1')$$);
select pg_temp.ej('b4', format($$select public.fn_trabajo_abrir(pg_temp.k(4), null, 'REMOTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a1', 'OFICINA', %s, %s, 'TALLER')$$, (select c1 from dest), (select cliente from dest)));
select pg_temp.ej('b5', format($$select public.fn_trabajo_abrir(pg_temp.k(5), null, 'REMOTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a1', 'OFICINA', %s, null, null)$$, (select c1 from dest)));
select pg_temp.ej('b6', format($$select public.fn_trabajo_abrir(pg_temp.k(6), '9001-01-01', 'PRESUPUESTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a1', 'OFICINA', %s, null, null)$$, (select c1 from dest)));
select pg_temp.ej('b7', $$select public.fn_trabajo_abrir(pg_temp.k(7), '9001-01-01', 'DRON', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a1')$$);
select pg_temp.ej('b8', $$select public.fn_trabajo_abrir(pg_temp.k(8), '9001-01-01', 'PRESUPUESTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a2')$$);
select pg_temp.ej('b9', format($$select public.fn_trabajo_abrir(pg_temp.k(9), null, 'INCIDENCIA', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a2', 'MOVIL', %s, null, 'CENTRO')$$, (select c1 from dest)));
select pg_temp.ej('b10', format($$select public.fn_trabajo_abrir(pg_temp.k(10), null, 'REMOTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a1', 'OFICINA', 999999, null, 'TALLER')$$));
select pg_temp.ej('b11', $$select public.fn_trabajo_abrir(pg_temp.k(11), null, 'REMOTO', 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000080a1', 'OFICINA', null, 999999, 'TALLER')$$);
select pg_temp.ej('b12', format($$select public.fn_trabajo_abrir(pg_temp.k(12), null, 'PRESUPUESTO', 'CANTIDAD', 2, null, '{}', '00000000-0000-0000-0000-0000000080a1', 'OFICINA', %s, null, 'CENTRO')$$, (select c1 from dest)));
select pg_temp.ej('b13', format($$select public.fn_trabajo_abrir(pg_temp.k(13), null, 'REMOTO', 'SIN_CANTIDAD', null, null, array[1]::bigint[], '00000000-0000-0000-0000-0000000080a1', 'OFICINA', null, %s, 'TALLER')$$, (select cliente from dest)));
select pg_temp.ej('b14', $$select public.fn_trabajo_abrir(pg_temp.k(14), '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000080a2')$$);
select alike((select v from r where caso = 'b1'), 'ok:%', 'B1. oficina abre una INCIDENCIA sin plan en un centro');
select is((select v from r where caso = 'b1r'), (select v from r where caso = 'b1'), 'B2. reintento con la misma clave: el mismo trabajo');
select is((select (plan_id is null)::text || '|' || (centro_id = (select c2 from dest))::text || '|' || coalesce(cliente_id::text, '-') || '|' || donde_se_hace
             from public.trabajos where id = (select substring(v from 4)::bigint from r where caso = 'b1')), 'true|true|-|CENTRO', 'B3. queda con centro, sin cliente y con el lugar indicado');
select is((select count(*)::int from public.trabajo_alcance where trabajo_id = (select substring(v from 4)::bigint from r where caso = 'b1')), 1, 'B4. con su alcance inicial, como cualquier trabajo');
select alike((select v from r where caso = 'b2'), 'ok:%', 'B5. administración abre un REMOTO sin plan con cliente');
select alike((select v from r where caso = 'b3'), 'error:Un trabajo sin plan necesita el cliente o el centro%', 'B6. sin plan, sin cliente ni centro');
select alike((select v from r where caso = 'b4'), 'error:Un trabajo sin plan necesita el cliente o el centro%', 'B7. sin plan, con cliente y centro a la vez');
select alike((select v from r where caso = 'b5'), 'error:Indica dónde se hace el trabajo%', 'B8. sin plan hay que decir dónde se hace');
select alike((select v from r where caso = 'b6'), 'error:Un trabajo con plan no lleva cliente ni centro%', 'B9. con plan no se acepta centro aparte');
select alike((select v from r where caso = 'b7'), 'error:Tipo de trabajo no válido: DRON', 'B10. un tipo desconocido se dice en español');
select alike((select v from r where caso = 'b8'), 'error:Solo oficina y administración abren trabajos%', 'B11. el técnico no abre un tipo nuevo, ni con plan');
select alike((select v from r where caso = 'b9'), 'error:Solo oficina y administración abren trabajos%', 'B12. ni sin plan, ni por la cola del móvil');
select alike((select v from r where caso = 'b10'), 'error:El centro 999999 no existe', 'B13. un centro que no existe');
select alike((select v from r where caso = 'b11'), 'error:El cliente 999999 no existe', 'B14. un cliente que no existe');
select alike((select v from r where caso = 'b12'), 'ok:%', 'B15. un PRESUPUESTO sin plan puede llevar alcance por cantidad (pregunta abierta: ¿los tipos nuevos llevan equipos?)');
select alike((select v from r where caso = 'b13'), 'error:Un trabajo sin plan ni centro no lleva equipos identificados', 'B16. con solo cliente no hay equipos identificados');
select alike((select v from r where caso = 'b14'), 'ok:%', 'B17. el técnico sigue abriendo MANTENIMIENTO con plan como antes');
select is((select (datos ? 'centro_id')::text || '|' || (datos ->> 'donde_se_hace') from public.eventos where tipo = 'trabajo_abrir' and clave_operacion = pg_temp.k(1)), 'true|CENTRO',
  'B18. el evento de un trabajo sin plan lleva centro, cliente y lugar');
select is((select (datos ? 'centro_id')::text from public.eventos where tipo = 'trabajo_abrir' and clave_operacion = pg_temp.k(14)), 'false',
  'B19. el evento de un trabajo con plan queda con las claves de siempre');
select ok(to_regprocedure('public.fn_trabajo_abrir(uuid,text,text,text,integer,text,bigint[],uuid,text)') is null
      and has_function_privilege('authenticated', 'public.fn_trabajo_abrir(uuid,text,text,text,integer,text,bigint[],uuid,text,bigint,bigint,text)', 'execute')
      and not has_function_privilege('anon', 'public.fn_trabajo_abrir(uuid,text,text,text,integer,text,bigint[],uuid,text,bigint,bigint,text)', 'execute'),
  'B20. queda una sola firma, ejecutable con sesión y no para anon');

-- ===== C. Avisos claros (antes: error en bruto o fichero vacío) =====
create temp table tn as select id, tipo, plan_id from public.trabajos where tipo in ('INCIDENCIA', 'REMOTO') and plan_id is null
  union all select id, tipo, plan_id from public.trabajos where tipo = 'PRESUPUESTO';
select pg_temp.ej('c1', $$select public.fn_pedidos_contenido(array[(select min(id) from tn where plan_id is null)], current_date, 'REF', 100)$$);
select pg_temp.ej('c2', $$select public.fn_pedidos_contenido(array[(select min(id) from tn where tipo = 'PRESUPUESTO')], current_date, 'REF', 100)$$);
select pg_temp.ej('c3', $$insert into public.pedido_lineas (trabajo_id, referencia, cantidad_centesimas, pvp_centimos) values ((select min(id) from tn where plan_id is null), 'R', 100, 0)$$);
select pg_temp.ej('c4', $$insert into public.pedido_borradores (trabajo_id, lineas, revision, autor) values ((select min(id) from tn where tipo = 'PRESUPUESTO'), '[]', 1, '00000000-0000-0000-0000-0000000080a1')$$);
select pg_temp.ej('c5', $$select public.fn_trabajo_registrar_resultado(pg_temp.k(40), (select min(id) from tn where plan_id is null), current_date, true, 12::smallint, 'x', '00000000-0000-0000-0000-0000000080a1')$$);
select pg_temp.ej('c6', $$select public.fn_trabajo_cerrar(pg_temp.k(41), (select min(id) from tn where tipo = 'PRESUPUESTO'), 'x', '00000000-0000-0000-0000-0000000080a1')$$);
select pg_temp.ej('c7', $$select public.fn_trabajo_cerrar(pg_temp.k(42), (select id from public.trabajos where plan_id = '9001-02-01' and tipo = 'MANTENIMIENTO'), 'x', '00000000-0000-0000-0000-0000000080a1')$$);
select alike((select v from r where caso = 'c1'), 'error:El trabajo % no lleva pedido: no tiene plan%', 'C1. el fichero de pedidos de un trabajo sin plan da un error claro (antes, fichero vacío)');
select alike((select v from r where caso = 'c2'), 'error:El trabajo % no lleva pedido%', 'C2. y el de un tipo nuevo con plan');
select alike((select v from r where caso = 'c3'), 'error:El trabajo % no lleva pedido%', 'C3. no se crean líneas de pedido sobre un trabajo sin plan');
select alike((select v from r where caso = 'c4'), 'error:El trabajo % no lleva pedido%', 'C4. ni un borrador sobre un tipo nuevo');
select alike((select v from r where caso = 'c5'), 'error:El trabajo % es sin plan o de tipo %', 'C5. el resultado de servicio de un trabajo sin plan da un error claro (antes, «null value … servicios»)');
select alike((select v from r where caso = 'c6'), 'error:El cierre de los trabajos sin plan o de tipo%pendiente de decisión', 'C6. el cierre de un tipo nuevo dice que está pendiente de decisión');
select alike((select v from r where caso = 'c7'), 'error:Falta registrar el resultado REALIZADO', 'C7. el cierre de un MANTENIMIENTO sigue como antes');
select is((select count(*)::int from public.servicios), 0, 'C8. nada de esto crea servicios');
select is((select count(*)::int from public.pedido_lineas) + (select count(*)::int from public.pedido_borradores), 0, 'C9. ni líneas ni borradores de pedido');

-- ===== D. Visibilidad del técnico (RLS) =====
insert into public.trabajos (plan_id, tipo, donde_se_hace, centro_id, tecnico_id)
  select null, 'INCIDENCIA', 'CENTRO', c1, '00000000-0000-0000-0000-0000000080a2' from dest;
insert into public.trabajos (plan_id, tipo, donde_se_hace, centro_id, tecnico_id)
  select null, 'INCIDENCIA', 'CENTRO', c1, '00000000-0000-0000-0000-0000000080a3' from dest;
create temp table vis (caso text primary key, n int);
grant all on vis to authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000080a2","role":"authenticated"}';
set local role authenticated;
insert into vis values
  ('sin_asignar_nuevo', (select count(*)::int from public.trabajos where tipo in ('INCIDENCIA', 'REMOTO', 'PRESUPUESTO') and tecnico_id is null)),
  ('mio_nuevo', (select count(*)::int from public.trabajos where tipo = 'INCIDENCIA' and tecnico_id = '00000000-0000-0000-0000-0000000080a2')),
  ('de_otro', (select count(*)::int from public.trabajos where tecnico_id = '00000000-0000-0000-0000-0000000080a3')),
  ('sin_asignar_mant', (select count(*)::int from public.trabajos where tipo in ('MANTENIMIENTO', 'REPARACION') and tecnico_id is null)),
  ('es_mio_sin_asignar_nuevo', (select count(*) filter (where public.fn_trabajo_es_mio(id))::int from public.trabajos where tipo in ('INCIDENCIA', 'REMOTO', 'PRESUPUESTO') and tecnico_id is null)),
  ('es_mio_mio', (select count(*) filter (where public.fn_trabajo_es_mio(id))::int from public.trabajos where tipo = 'INCIDENCIA' and tecnico_id = '00000000-0000-0000-0000-0000000080a2'));
reset role;
select is((select n from vis where caso = 'sin_asignar_nuevo'), 0, 'D1. el técnico NO ve los trabajos de tipo nuevo sin asignar');
select is((select n from vis where caso = 'mio_nuevo'), 1, 'D2. sí ve el de tipo nuevo que tiene asignado');
select is((select n from vis where caso = 'de_otro'), 0, 'D3. no ve el de otro técnico');
select is((select n from vis where caso = 'sin_asignar_mant'), 0 + (select count(*)::int from public.trabajos where tipo in ('MANTENIMIENTO', 'REPARACION') and tecnico_id is null),
  'D4. los MANTENIMIENTO y REPARACION sin asignar se ven como siempre');
select is((select n from vis where caso = 'es_mio_sin_asignar_nuevo'), 0, 'D5. fn_trabajo_es_mio dice lo mismo (sin asignar de tipo nuevo: no)');
select is((select n from vis where caso = 'es_mio_mio'), 1, 'D6. y sí para el asignado');

-- ===== E. Lo que no cambia =====
select is((select count(*)::int from (select plan_id, vencimiento, estado, prioridad from public.v_vencimientos except select * from venc_antes) x), 0,
  'E1. los vencimientos no cambian por tener abiertos trabajos de tipo nuevo o sin plan');
select is((select count(*)::int from public.v_trabajos_progreso where plan_id is null), (select count(*)::int from public.trabajos where plan_id is null and estado = 'ABIERTO'),
  'E2. v_trabajos_progreso lista también los trabajos sin plan (plan_id vacío)');
select is((select trabajos_abiertos::int from public.v_panel_oficina), (select count(*)::int from public.trabajos where estado = 'ABIERTO'),
  'E3. el panel cuenta los trabajos nuevos como abiertos (pregunta abierta: ¿deben contar?)');
select is((select count(*)::int from public.v_vencimientos where plan_id is null), 0, 'E4. vencimientos: ninguna fila sin plan');
select * from finish();
rollback;
