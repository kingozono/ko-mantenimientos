-- Posponer una parada con motivo y notas (#235). Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000af01'), ('00000000-0000-0000-0000-00000000af02'),
  ('00000000-0000-0000-0000-00000000af03');
insert into public.usuarios(id,nombre,rol) values
 ('00000000-0000-0000-0000-00000000af01','Oficina ficticia','oficina'),
 ('00000000-0000-0000-0000-00000000af02','Técnico ficticio','tecnico'),
 ('00000000-0000-0000-0000-00000000af03','Otro técnico ficticio','tecnico');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio');
insert into public.centros(cliente_id,numero) select id,n from public.clientes cross join (values ('01'),('02'),('03')) x(n);
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista)
select '9001-'||c.numero||'-01',c.id,12,'CANTIDAD',1 from public.centros c;
insert into public.salidas(id,fecha,estado,tecnico_id) overriding system value values
 (9201,date '2026-12-07','CONFIRMADA','00000000-0000-0000-0000-00000000af02'),
 (9202,date '2026-12-06','CERRADA','00000000-0000-0000-0000-00000000af02');
insert into public.paradas(id,salida_id,plan_id,orden,accion,confirmacion) overriding system value values
 (9211,9201,'9001-01-01',1,'MANTENIMIENTO_CENTRO','CONFIRMADA'),
 (9212,9201,'9001-02-01',2,'RECOGIDA','PENDIENTE'),
 (9213,9202,'9001-03-01',1,'RECOGIDA','PENDIENTE');

-- 1-4. El técnico pospone desde el móvil (cola): centro cerrado, con notas
select is(public.fn_movil_enviar('00000000-0000-4000-8000-0000000003a1', 'parada_posponer',
  jsonb_build_object('parada_id', 9211, 'motivo', 'CENTRO_CERRADO', 'notas', 'Vacaciones ficticias'),
  timestamptz '2026-12-07 08:20+01', '00000000-0000-0000-0000-00000000af02') ->> 'estado', 'APLICADA', '1. el técnico pospone su parada');
select is((select confirmacion||'|'||aplazada_motivo||'|'||aplazada_notas from public.paradas where id=9211),
  'APLAZADA|CENTRO_CERRADO|Vacaciones ficticias', '2. queda aplazada con motivo y notas');
select is((select aplazada_por from public.paradas where id=9211), '00000000-0000-0000-0000-00000000af02'::uuid, '3. con su autor');
select is((select aplazada_en from public.paradas where id=9211), timestamptz '2026-12-07 08:20+01', '4. y la hora del móvil');

-- 5-6. Reintento con la misma clave: no duplica ni falla
select is(public.fn_movil_enviar('00000000-0000-4000-8000-0000000003a1', 'parada_posponer',
  jsonb_build_object('parada_id', 9211, 'motivo', 'CENTRO_CERRADO', 'notas', 'Vacaciones ficticias'),
  timestamptz '2026-12-07 08:20+01', '00000000-0000-0000-0000-00000000af02') ->> 'estado', 'APLICADA', '5. el reintento devuelve lo mismo');
select is((select count(*)::int from public.eventos where tipo='parada_posponer'), 1, '6. un solo evento');

-- 7. Otra clave sobre una parada ya aplazada: se rechaza
select throws_ok($$ select public.fn_parada_posponer('00000000-0000-4000-8000-0000000003a2', 9211, 'CLIENTE_SOLICITA', null,
  '00000000-0000-0000-0000-00000000af02', 'MOVIL') $$, 'P0001', 'La parada ya está aplazada', '7. no se pospone dos veces');

-- 8-9. «Otro» exige nota; motivo inventado no vale
select throws_ok($$ select public.fn_parada_posponer('00000000-0000-4000-8000-0000000003a3', 9212, 'OTRO', '  ',
  '00000000-0000-0000-0000-00000000af01') $$, 'P0001', 'Con el motivo «Otro» hay que escribir una nota', '8. «Otro» sin nota no vale');
select throws_ok($$ select public.fn_parada_posponer('00000000-0000-4000-8000-0000000003a4', 9212, 'LLUVIA', null,
  '00000000-0000-0000-0000-00000000af01') $$, 'P0001', null, '9. motivo fuera de la lista no vale');

-- 10. Un técnico no pospone paradas de salidas de otro
select throws_ok($$ select public.fn_parada_posponer('00000000-0000-4000-8000-0000000003a5', 9212, 'CLIENTE_SOLICITA', null,
  '00000000-0000-0000-0000-00000000af03', 'MOVIL') $$, 'P0001', 'La parada no es de una salida tuya', '10. no en la salida de otro técnico');

-- 11. En una salida cerrada no se pospone
select throws_ok($$ select public.fn_parada_posponer('00000000-0000-4000-8000-0000000003a6', 9213, 'CLIENTE_SOLICITA', null,
  '00000000-0000-0000-0000-00000000af01') $$, 'P0001', null, '11. no en una salida cerrada');

-- 12-13. La oficina pospone desde el PC con «Otro» y nota; queda como OFICINA
select is(public.fn_parada_posponer('00000000-0000-4000-8000-0000000003a7', 9212, 'OTRO', 'Nota ficticia',
  '00000000-0000-0000-0000-00000000af01'), 9212::bigint, '12. la oficina pospone con «Otro» y nota');
select is((select origen from public.eventos where clave_operacion='00000000-0000-4000-8000-0000000003a7'), 'OFICINA', '13. evento de oficina');

-- 14. La restricción de la tabla también exige nota con «Otro»
select throws_ok($$ update public.paradas set aplazada_notas = null where id = 9212 $$, '23514', null, '14. la tabla no deja «Otro» sin nota');

-- 15. No cambia nada más: la otra parada de la salida sigue igual y la salida no se toca
select is((select estado from public.salidas where id=9201), 'CONFIRMADA', '15. la salida no cambia');

-- 16. Sin permiso directo: un usuario anónimo no puede llamarla
select ok(not has_function_privilege('anon', 'public.fn_parada_posponer(uuid, bigint, text, text, uuid, text)', 'execute'),
  '16. anon no puede posponer');
select * from finish();
rollback;
