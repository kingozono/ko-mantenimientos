-- Recibir en el taller, paso 2 (#238): origen de la entrada como dato y recepción parcial de bloques.
-- Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000b001'), ('00000000-0000-0000-0000-00000000b002'),
  ('00000000-0000-0000-0000-00000000b003');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000b001','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000b002','Técnico ficticio','tecnico'),
 ('00000000-0000-0000-0000-00000000b003','Otro técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('01'),('02'),('03')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',5 from public.centros c;
-- 01: bloque de 5 en el cliente (taller). 02: recogido, asignado a otro técnico. 03: trabajo en el centro.
insert into public.trabajos(plan_id,tipo,donde_se_hace,tecnico_id) values
 ('9001-01-01','MANTENIMIENTO','TALLER',null),
 ('9001-02-01','MANTENIMIENTO','TALLER','00000000-0000-0000-0000-00000000b003'),
 ('9001-03-01','MANTENIMIENTO','CENTRO',null);
insert into public.trabajo_equipos(trabajo_id,cantidad,situacion)
select t.id, case t.plan_id when '9001-01-01' then 5 else 2 end, case t.plan_id when '9001-02-01' then 'RECOGIDO' else 'EN_CLIENTE' end
from public.trabajos t;
create temp table k(n text primary key, v bigint);
insert into k select 'f'||substr(t.plan_id,6,2), te.id from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id;

-- 1-5. La oficina recibe 2 de 5 que trae el cliente en persona: el bloque se divide
select ok(public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b1', (select v from k where n='f01'), 2,
  'CLIENTE_EN_PERSONA', 'Caja ficticia', '00000000-0000-0000-0000-00000000b001') is not null, '1. la oficina recibe una parte del bloque');
select is((select cantidad||'|'||situacion from public.trabajo_equipos where id=(select v from k where n='f01')), '3|EN_CLIENTE', '2. quedan 3 en el cliente');
select is((select string_agg(cantidad||'|'||situacion, ',') from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id
  where t.plan_id='9001-01-01' and te.situacion='EN_TALLER'), '2|EN_TALLER', '3. y 2 en el taller en una fila nueva');
select is((select datos->>'origen_entrada' from public.eventos where tipo='trabajo_recibir'), 'CLIENTE_EN_PERSONA', '4. el evento guarda el origen');
select is((select origen from public.eventos where tipo='trabajo_recibir'), 'OFICINA', '5. y que lo hizo la oficina');

-- 6-7. Reintento con la misma clave: no divide otra vez
select ok(public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b1', (select v from k where n='f01'), 2,
  'CLIENTE_EN_PERSONA', 'Caja ficticia', '00000000-0000-0000-0000-00000000b001') is not null, '6. el reintento devuelve lo mismo');
select is((select count(*)::int from public.trabajo_equipos te join public.trabajos t on t.id=te.trabajo_id where t.plan_id='9001-01-01'),
  2, '7. sin dividir otra vez');

-- 8-9. El técnico recibe el resto por la cola, por mensajería del cliente
select is(public.fn_movil_enviar('00000000-0000-4000-8000-0000000004b2', 'trabajo_recibir',
  jsonb_build_object('trabajo_equipo_id', (select v from k where n='f01'), 'origen_entrada', 'MENSAJERIA_CLIENTE'),
  now(), '00000000-0000-0000-0000-00000000b002') ->> 'estado', 'APLICADA', '8. el técnico recibe el resto desde el móvil');
select is((select situacion from public.trabajo_equipos where id=(select v from k where n='f01')), 'EN_TALLER', '9. sin cantidad: la fila entera');

-- 10. «Otro» exige nota; 11. origen fuera de la lista no vale
select throws_ok($$ select public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b3', (select v from k where n='f02'), null,
  'OTRO', ' ', '00000000-0000-0000-0000-00000000b001') $$, 'P0001', 'Con el origen «Otro» hay que escribir una nota', '10. «Otro» sin nota no vale');
select throws_ok($$ select public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b4', (select v from k where n='f02'), null,
  'PALOMA', null, '00000000-0000-0000-0000-00000000b001') $$, 'P0001', null, '11. origen desconocido no vale');

-- 12. Un técnico no recibe en un trabajo asignado a otro
select throws_ok($$ select public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b5', (select v from k where n='f02'), null,
  'MENSAJERIA_CLIENTE', null, '00000000-0000-0000-0000-00000000b002', 'MOVIL') $$, 'P0001', null, '12. no en el trabajo de otro técnico');

-- 13. En un trabajo del centro SÍ se recibe en el taller, sin cambiar el trabajo (D-T2 = C, 15/12/2026 23:12; antes se rechazaba)
select ok(public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b6', (select v from k where n='f03'), null,
  'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-00000000b001') is not null, '13. sí en un trabajo del centro');
select is((select donde_se_hace from public.trabajos where id = (select trabajo_id from public.trabajo_equipos where id = (select v from k where n='f03'))), 'CENTRO',
  '13b. y el trabajo sigue siendo del centro');
select is((select situacion from public.trabajo_equipos where id = (select v from k where n='f03')), 'EN_TALLER', '13c. con el equipo en el taller');

-- 14. Cantidad mayor que el bloque no vale
select throws_ok($$ select public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b7', (select v from k where n='f02'), 3,
  'RECOGIDA_AGENCIA', null, '00000000-0000-0000-0000-00000000b001') $$, 'P0001', null, '14. cantidad mayor que el bloque no vale');

-- 15-16. El recogido llega por la agencia; lo ya recibido no se vuelve a recibir
select ok(public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b8', (select v from k where n='f02'), null,
  'RECOGIDA_AGENCIA', null, '00000000-0000-0000-0000-00000000b001') is not null, '15. recogido por la agencia, recibido');
select throws_ok($$ select public.fn_trabajo_recibir('00000000-0000-4000-8000-0000000004b9', (select v from k where n='f02'), null,
  'RECOGIDA_AGENCIA', null, '00000000-0000-0000-0000-00000000b001') $$, 'P0001', null, '16. no se recibe dos veces');

-- 17. anon no puede llamarla
select ok(not has_function_privilege('anon', 'public.fn_trabajo_recibir(uuid, bigint, integer, text, text, uuid, text)', 'execute'),
  '17. anon no puede recibir');
select ok(public.fn_capacidad_trabajo_recibir(), '18. capacidad disponible tras completar la migración');
select ok(has_function_privilege('authenticated', 'public.fn_capacidad_trabajo_recibir()', 'execute')
  and not has_function_privilege('anon', 'public.fn_capacidad_trabajo_recibir()', 'execute'), '19. solo con sesión se consulta la capacidad');
-- (El caso 20, «no se añade un quinto origen sin aprobar», pasó a 079_origen_tecnico con la migración 20261215180000: el administrador aprobó TECNICO.)
select * from finish();
rollback;
