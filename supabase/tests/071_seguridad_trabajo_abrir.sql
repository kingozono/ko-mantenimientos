-- #SEG · fn_trabajo_abrir: equipos del centro del plan (variante B) y autor de la sesión.
-- Regla: cada equipo identificado tiene que ser del centro del plan o estar en plan_equipos del plan sin baja (todos los roles);
-- el autor queda sellado con el de la sesión; un reintento con la misma clave devuelve el mismo trabajo.
-- La regla «técnico solo en planes de su salida» queda fuera hasta que decida administración (decisión 2).
-- Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000071a0'), ('00000000-0000-0000-0000-0000000071a1'),
  ('00000000-0000-0000-0000-0000000071a2'), ('00000000-0000-0000-0000-0000000071a3'),
  ('00000000-0000-0000-0000-0000000071a4');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000071a0', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000071a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000071a2', 'Técnico de la salida', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000071a3', 'Otro técnico', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000071a4', 'Técnico de baja', 'tecnico', false);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre)
select id, n, 'Centro ficticio ' || n from public.clientes, (values ('71'), ('72')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-71-01', id, 12, 'IDENTIFICADOS', 'ACTIVO' from public.centros where numero = '71';
insert into public.equipos (centro_id, modelo, numero_serie)
select id, 'Generador ficticio', s from public.centros c, (values ('71', 'FIC-71-1'), ('72', 'FIC-72-1')) v(n, s) where c.numero = v.n;
insert into public.plan_equipos (plan_id, equipo_id) select '9001-71-01', id from public.equipos where numero_serie = 'FIC-71-1';
-- Salida de hoy del técnico a2 con una parada del plan.
insert into public.salidas (fecha, tecnico_id, estado) values (current_date, '00000000-0000-0000-0000-0000000071a2', 'CONFIRMADA');
insert into public.paradas (salida_id, plan_id, orden, accion) select max(id), '9001-71-01', 1, 'RECOGIDA' from public.salidas;

create temp table r (n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.como(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
-- Intenta abrir y devuelve 'ok:<id>' o 'error:<mensaje>' (sin romper la transacción).
create function pg_temp.abrir(k text, autor text, equipo text) returns text language plpgsql as $$
declare v bigint;
begin
  v := public.fn_trabajo_abrir(('00000000-0000-0000-0000-0000000071' || k)::uuid, '9001-71-01', 'REPARACION', 'IDENTIFICADOS', null, null,
         array(select id from public.equipos where numero_serie = equipo), autor::uuid, 'OFICINA');
  return 'ok:' || v;
exception when others then
  return 'error:' || sqlerrm;
end $$;
grant execute on function pg_temp.abrir(text, text, text) to authenticated;

-- Llamadas como cada perfil (con sesión). Entre una y otra se cierra el trabajo abierto (uno abierto por plan y tipo).
select pg_temp.como('00000000-0000-0000-0000-0000000071a0'); set local role authenticated;
insert into r values ('admin', pg_temp.abrir('b0', '00000000-0000-0000-0000-0000000071a0', 'FIC-71-1')); reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO';
select pg_temp.como('00000000-0000-0000-0000-0000000071a1'); set local role authenticated;
insert into r values ('oficina', pg_temp.abrir('b1', '00000000-0000-0000-0000-0000000071a1', 'FIC-71-1')); reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO';
select pg_temp.como('00000000-0000-0000-0000-0000000071a1'); set local role authenticated;
insert into r values ('oficina_falsea', pg_temp.abrir('b5', '00000000-0000-0000-0000-0000000071a3', 'FIC-71-1')); reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO';
select pg_temp.como('00000000-0000-0000-0000-0000000071a1'); set local role authenticated;
insert into r values ('oficina_otro_centro', pg_temp.abrir('b6', '00000000-0000-0000-0000-0000000071a1', 'FIC-72-1')); reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO';
select pg_temp.como('00000000-0000-0000-0000-0000000071a2'); set local role authenticated;
insert into r values ('tec_salida', pg_temp.abrir('b2', '00000000-0000-0000-0000-0000000071a2', 'FIC-71-1')); reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO';
select pg_temp.como('00000000-0000-0000-0000-0000000071a2'); set local role authenticated;
insert into r values ('tec_salida_otro_centro', pg_temp.abrir('b7', '00000000-0000-0000-0000-0000000071a2', 'FIC-72-1')); reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO';
select pg_temp.como('00000000-0000-0000-0000-0000000071a2'); set local role authenticated;
insert into r values ('reintento', pg_temp.abrir('b2', '00000000-0000-0000-0000-0000000071a2', 'FIC-71-1')); reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO';
select pg_temp.como('00000000-0000-0000-0000-0000000071a4'); set local role authenticated;
insert into r values ('inactivo', pg_temp.abrir('b4', '00000000-0000-0000-0000-0000000071a4', 'FIC-71-1')); reset role;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where estado = 'ABIERTO';

-- Lo que debe seguir funcionando (verde hoy y después).
select extensions.alike((select v from r where n = 'admin'), 'ok:%', '1. administración abre trabajo sobre cualquier plan');
select extensions.alike((select v from r where n = 'oficina'), 'ok:%', '2. oficina abre trabajo sobre cualquier plan');
select extensions.alike((select v from r where n = 'tec_salida'), 'ok:%', '3. el técnico abre trabajo sobre un plan de su salida');
select is((select v from r where n = 'reintento'), (select v from r where n = 'tec_salida'), '4. reintento con la misma clave: mismo trabajo, sin error');
select ok(not has_function_privilege('anon', 'public.fn_trabajo_abrir(uuid,text,text,text,integer,text,bigint[],uuid,text)', 'execute'),
  '5. anon no puede ejecutarla');

-- Lo que añade esta migración (y lo que ya sellaba la base).
select extensions.alike((select v from r where n = 'inactivo'), 'error:%', '6. un usuario sin perfil activo NO puede abrir trabajo');
select extensions.alike((select v from r where n = 'oficina_otro_centro'), 'error:%', '7. oficina: un equipo de otro centro, que no está en el plan, se rechaza');
select extensions.alike((select v from r where n = 'tec_salida_otro_centro'), 'error:%', '8. técnico de la salida: lo mismo');
select is((select a.autor::text from public.trabajo_alcance a where a.trabajo_id = split_part((select v from r where n = 'oficina_falsea'), ':', 2)::bigint),
  '00000000-0000-0000-0000-0000000071a1', '9. el autor del alcance es el de la sesión, no el p_autor que se pasa');
select is((select max(te.actualizado_por::text) from public.trabajo_equipos te
            where te.trabajo_id = split_part((select v from r where n = 'oficina_falsea'), ':', 2)::bigint),
  '00000000-0000-0000-0000-0000000071a1', '10. y el de los equipos del trabajo, también');
select is((select e.autor::text from public.eventos e where e.clave_operacion = '00000000-0000-0000-0000-0000000071b5'),
  '00000000-0000-0000-0000-0000000071a1', '11. el evento lleva el autor de la sesión (ya lo sella el disparador)');

select * from finish();
rollback;
