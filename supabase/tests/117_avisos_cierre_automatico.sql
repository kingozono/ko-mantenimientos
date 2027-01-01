-- Avisos del cliente: se enganchan a su trabajo, el técnico contesta y se cierran solos al entregar. Solo datos ficticios 9001.
begin;
do $$ begin perform set_config('komto.hoy_pruebas', '2026-12-31', true); end $$;
create extension if not exists pgtap with schema extensions;
select plan(56);
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000af01'), ('00000000-0000-0000-0000-00000000af02'), ('00000000-0000-0000-0000-00000000af03');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-00000000af01', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-00000000af02', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-00000000af03', 'Otro técnico ficticio', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, n from public.clientes cross join (values ('01'), ('02'), ('03'), ('04'), ('05')) x(n) where codigo_erp = '9001';
create function pg_temp.centro(p text) returns bigint language sql stable security definer as $$
  select c.id from public.centros c join public.clientes cl on cl.id = c.cliente_id where cl.codigo_erp = '9001' and c.numero = p $$;
-- El centro 05 no tiene plan.
insert into public.planes (id, centro_id, periodicidad_meses, reclama) select '9001-' || n || '-01', pg_temp.centro(n), 12, n = '01' from unnest(array['01', '02', '03', '04']) n;
create function pg_temp.soy(p text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"00000000-0000-0000-0000-00000000%s","role":"authenticated"}', p), true) $$;
create function pg_temp.aviso(p_tipo text, p_plan text, p_centro text default null) returns bigint language sql as $$
  select public.fn_aviso_registrar(gen_random_uuid(), p_tipo, p_plan, case when p_centro is not null then pg_temp.centro(p_centro) end, null, null, 'Hace ruido') $$;
create function pg_temp.abrir(p_plan text, p_tipo text default 'MTO', p_centro text default null) returns bigint language sql as $$
  select public.fn_trabajo_abrir(gen_random_uuid(), p_plan, p_tipo, 'CANTIDAD', 2, null, '{}', null, 'OFICINA', case when p_centro is not null then pg_temp.centro(p_centro) end) $$;
create function pg_temp.a(p bigint) returns public.avisos language sql stable security definer as $$ select * from public.avisos where id = p $$;
-- Los dos equipos, terminados; y entregar n filas.
create function pg_temp.terminar(p bigint) returns void language plpgsql security definer as $$
begin
  update public.trabajos set tecnico_id = '00000000-0000-0000-0000-00000000af02' where id = p;
  update public.trabajo_equipos set cantidad = 1 where trabajo_id = p and not anulado;
  insert into public.trabajo_equipos (trabajo_id, cantidad) values (p, 1);
  update public.trabajo_equipos set situacion = 'TERMINADO', terminado_en = '2026-12-30', recibido_en = '2026-12-29' where trabajo_id = p;
end $$;
create function pg_temp.fila(p bigint, n int) returns bigint language sql stable security definer as $$ select id from public.trabajo_equipos where trabajo_id = p order by id offset n - 1 limit 1 $$;
create function pg_temp.entregar(p bigint, p_filas bigint[] default null) returns integer language sql as $$
  select public.fn_trabajo_entregar(gen_random_uuid(), p, '2026-12-31', p_filas, null, 'MOVIL') $$;
create function pg_temp.responder(p_clave text, p_aviso bigint, p_trabajo bigint, p_resp text, p_nota text default null) returns text language plpgsql as $$
begin
  return public.fn_movil_enviar(('00000000-0000-0000-0000-0000000' || p_clave)::uuid, 'aviso_responder',
    jsonb_build_object('aviso_id', p_aviso, 'trabajo_id', p_trabajo, 'respuesta', p_resp, 'nota', p_nota), now()) ->> 'estado';
exception when others then return sqlerrm; end $$;
create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
create function pg_temp.v(p text) returns bigint language sql stable as $$ select v from k where n = p $$;

set local role authenticated;
select pg_temp.soy('af01');
-- A · Como el caso real: primero el aviso, después el mantenimiento del plan.
insert into k values ('a1', pg_temp.aviso('INCIDENCIA', '9001-01-01'));
select is((pg_temp.a(pg_temp.v('a1'))).trabajo_id, null, '1. sin trabajo abierto, el aviso queda suelto');
insert into k values ('p0', pg_temp.aviso('PRESUPUESTO', '9001-01-01'));
insert into k values ('t1', pg_temp.abrir('9001-01-01'));
select is((pg_temp.a(pg_temp.v('a1'))).trabajo_id, pg_temp.v('t1'), '2. al abrir el trabajo del plan, se engancha');
select ok((pg_temp.a(pg_temp.v('a1'))).enganchado, '3. y consta que lo enganchó la app');
select is((pg_temp.a(pg_temp.v('p0'))).trabajo_id, null, '4. un presupuesto no se engancha');
reset role; select pg_temp.terminar(pg_temp.v('t1')); set local role authenticated;
select pg_temp.soy('af03');
select matches(pg_temp.responder('af201', pg_temp.v('a1'), pg_temp.v('t1'), 'RESUELTO'), 'no es tuyo', '5. otro técnico no contesta');
select pg_temp.soy('af02');
select is((select count(*)::int from public.avisos where id = pg_temp.v('a1')), 1, '6. el técnico del trabajo lee el aviso');
select matches(pg_temp.responder('af202', pg_temp.v('a1'), pg_temp.v('t1'), 'SIGUE'), 'escribe qué pasa', '7. «sigue» pide la nota');
select matches(pg_temp.responder('af203', pg_temp.v('p0'), pg_temp.v('t1'), 'RESUELTO'), 'no es de este trabajo', '8. ni se contesta un aviso de otro trabajo');
select is(pg_temp.responder('af204', pg_temp.v('a1'), pg_temp.v('t1'), 'NO_SE_NOTA', 'Probado 10 minutos, sin ruido.'), 'APLICADA', '9. contesta desde la cola');
select is(pg_temp.responder('af204', pg_temp.v('a1'), pg_temp.v('t1'), 'NO_SE_NOTA', 'Probado 10 minutos, sin ruido.'), 'APLICADA', '10. y el reenvío no falla');
select is((pg_temp.a(pg_temp.v('a1'))).estado, 'ABIERTO', '11. contestado y sin entregar, sigue abierto');
select is(pg_temp.entregar(pg_temp.v('t1'), array[pg_temp.fila(pg_temp.v('t1'), 1)]), 1, '12. se entrega uno de los dos');
select is((pg_temp.a(pg_temp.v('a1'))).estado, 'ABIERTO', '13. con una entrega parcial no se cierra');
select is(pg_temp.entregar(pg_temp.v('t1')), 1, '14. se entrega el otro');
select is((pg_temp.a(pg_temp.v('a1'))).estado, 'CERRADO', '15. al entregar el último, se cierra solo');
select is((pg_temp.a(pg_temp.v('a1'))).resolucion, 'Mantenimiento T-' || lpad(pg_temp.v('t1')::text, 5, '0')
  || ', terminado el 30/12/2026, entregado el 31/12/2026. Técnico ficticio: no se ha notado el fallo. Probado 10 minutos, sin ruido.', '16. con la resolución escrita');
select is((select reclama from public.planes where id = '9001-01-01'), false, '17. y el plan deja de reclamar');
select is((select count(*)::int from public.fn_avisos_efecto('2027-01-01') where plan_id = '9001-01-01'), 0, '18. sin efecto en la prioridad');
select is(pg_temp.responder('af205', pg_temp.v('a1'), pg_temp.v('t1'), 'SIGUE', 'Tarde'), 'APLICADA', '19. una respuesta que llega tarde no falla');
select is((pg_temp.a(pg_temp.v('a1'))).respuesta, 'NO_SE_NOTA', '20. ni cambia el aviso cerrado');

-- B · Entregado sin contestar: por decidir. Después contesta y se cierra.
select pg_temp.soy('af01');
insert into k values ('t2', pg_temp.abrir('9001-02-01'));
insert into k values ('a2', pg_temp.aviso('INCIDENCIA', '9001-02-01'));
select is((pg_temp.a(pg_temp.v('a2'))).trabajo_id, pg_temp.v('t2'), '21. un aviso nuevo se engancha al trabajo ya abierto');
insert into k values ('a2m', pg_temp.aviso('PEDIDO_MANTENIMIENTO', '9001-02-01'));
reset role; select pg_temp.terminar(pg_temp.v('t2')); set local role authenticated;
select pg_temp.soy('af02');
select is(pg_temp.entregar(pg_temp.v('t2')), 2, '22. se entrega sin contestar');
select is((pg_temp.a(pg_temp.v('a2m'))).estado, 'CERRADO', '23. el pedido de mantenimiento se cierra sin preguntar');
select ok((pg_temp.a(pg_temp.v('a2'))).estado = 'ABIERTO' and (pg_temp.a(pg_temp.v('a2'))).por_decidir_desde is not null, '24. la incidencia queda por decidir');
select pg_temp.soy('af01');
insert into k values ('a2b', pg_temp.aviso('INCIDENCIA', '9001-02-01'));
select is((pg_temp.a(pg_temp.v('a2b'))).trabajo_id, null, '25. una queja posterior a la entrega no se engancha al trabajo ya entregado');
select lives_ok($$ select public.fn_aviso_responder(gen_random_uuid(), pg_temp.v('a2'), pg_temp.v('t2'), 'RESUELTO') $$, '26. la oficina también contesta');
select is((pg_temp.a(pg_temp.v('a2'))).estado, 'CERRADO', '27. y entonces se cierra');

-- C · Sigue igual: por decidir, y pasa al trabajo siguiente. Anular el trabajo lo suelta.
insert into k values ('t3', pg_temp.abrir('9001-03-01'));
insert into k values ('a3', pg_temp.aviso('INCIDENCIA', '9001-03-01'));
reset role; select pg_temp.terminar(pg_temp.v('t3')); set local role authenticated;
select pg_temp.soy('af02');
select is(pg_temp.responder('af206', pg_temp.v('a3'), pg_temp.v('t3'), 'SIGUE', 'Falta el ventilador'), 'APLICADA', '28. dice que sigue igual');
select is(pg_temp.entregar(pg_temp.v('t3')), 2, '29. se entrega');
select ok((pg_temp.a(pg_temp.v('a3'))).estado = 'ABIERTO' and (pg_temp.a(pg_temp.v('a3'))).por_decidir_desde is not null, '30. no se cierra: por decidir');
select pg_temp.soy('af01');
insert into k values ('t3r', pg_temp.abrir('9001-03-01', 'REP'));
select ok((pg_temp.a(pg_temp.v('a3'))).trabajo_id = pg_temp.v('t3r') and (pg_temp.a(pg_temp.v('a3'))).respuesta is null
  and (pg_temp.a(pg_temp.v('a3'))).por_decidir_desde is null, '31. pasa a la reparación siguiente y se vuelve a preguntar');
select lives_ok($$ select public.fn_trabajo_anular(gen_random_uuid(), pg_temp.v('t3r'), 'Abierta por error') $$, '32. se anula la reparación');
select is((pg_temp.a(pg_temp.v('a3'))).trabajo_id, null, '33. y el aviso queda suelto otra vez');

-- D · Corregir el plan de un aviso enganchado, y centro sin plan.
insert into k values ('t4', pg_temp.abrir('9001-04-01'));
insert into k values ('a4', pg_temp.aviso('INCIDENCIA', '9001-04-01'));
select lives_ok($$ select public.fn_aviso_editar(gen_random_uuid(), pg_temp.v('a4'), '{"plan_id":"9001-01-01"}') $$, '34. un aviso enganchado por la app se puede pasar a otro plan');
select is((pg_temp.a(pg_temp.v('a4'))).trabajo_id, null, '35. y suelta el trabajo del plan equivocado');
insert into k values ('a5', pg_temp.aviso('REPARACION', null, '05'));
select is((select tipo || '/' || coalesce(plan_id, 'sin plan') from public.trabajos where id = (pg_temp.a(pg_temp.v('a5'))).trabajo_id), 'REPARACION/sin plan',
  '36. una reparación en un centro sin plan abre su trabajo');
insert into k values ('a6', pg_temp.aviso('INCIDENCIA', null, '05'));
select is((pg_temp.a(pg_temp.v('a6'))).trabajo_id, (pg_temp.a(pg_temp.v('a5'))).trabajo_id, '37. y una incidencia del mismo centro se engancha a él');
select throws_like($$ select pg_temp.aviso('PEDIDO_MANTENIMIENTO', null, '05') $$, '%necesita el plan', '38. un pedido de mantenimiento sigue siendo de un plan');
-- E · Un equipo pasa a reparación: el pedido no se cierra hasta devolver los dos; si el mantenimiento se cierra antes, el aviso sigue al equipo.
reset role;
insert into public.equipos (centro_id, modelo, numero_serie) select pg_temp.centro(c), 'Modelo ficticio', s from (values ('02', 'FIC-1'), ('02', 'FIC-2'), ('01', 'FIC-3'), ('01', 'FIC-4')) v(c, s);
create function pg_temp.eq(p text) returns bigint language sql stable security definer as $$ select id from public.equipos where numero_serie = p $$;
create function pg_temp.en_taller(p bigint, p_ok text) returns void language sql security definer as $$
  update public.trabajo_equipos set situacion = case when equipo_id = pg_temp.eq(p_ok) then 'TERMINADO' else 'EN_TALLER' end, recibido_en = '2026-12-29',
    terminado_en = case when equipo_id = pg_temp.eq(p_ok) then date '2026-12-30' end where trabajo_id = p $$;
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id in (pg_temp.v('t1'), pg_temp.v('t2'), pg_temp.v('t3'));
set local role authenticated;
insert into k values ('e1', public.fn_trabajo_abrir(gen_random_uuid(), '9001-02-01', 'MTO', 'IDENTIFICADOS', null, null, array[pg_temp.eq('FIC-1'), pg_temp.eq('FIC-2')]));
insert into k values ('ea1', pg_temp.aviso('PEDIDO_MANTENIMIENTO', '9001-02-01'));
insert into k values ('e2', public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-01', 'MTO', 'IDENTIFICADOS', null, null, array[pg_temp.eq('FIC-3'), pg_temp.eq('FIC-4')]));
insert into k values ('ea2', pg_temp.aviso('INCIDENCIA', '9001-01-01'));
select pg_temp.en_taller(pg_temp.v('e1'), 'FIC-1'); select pg_temp.en_taller(pg_temp.v('e2'), 'FIC-3');
select pg_temp.entregar(pg_temp.v('e1')); select pg_temp.entregar(pg_temp.v('e2'));
insert into k values ('e1r', public.fn_trabajo_abrir(gen_random_uuid(), '9001-02-01', 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq('FIC-2')], p_trabajo_origen_id => pg_temp.v('e1')));
insert into k values ('e2r', public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-01', 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq('FIC-4')], p_trabajo_origen_id => pg_temp.v('e2')));
select is((select situacion from public.trabajo_equipos where trabajo_id = pg_temp.v('e1') and equipo_id = pg_temp.eq('FIC-2')), 'TRASLADADO', '39. un equipo pasa a reparación');
select is((pg_temp.a(pg_temp.v('ea1'))).estado, 'ABIERTO', '40. el pedido de mantenimiento no se cierra: falta ese equipo');
select pg_temp.en_taller(pg_temp.v('e1r'), 'FIC-2'); select pg_temp.entregar(pg_temp.v('e1r'));
select is((pg_temp.a(pg_temp.v('ea1'))).estado, 'CERRADO', '41. se cierra al devolverlo desde la reparación');
reset role; update public.trabajos set tecnico_id = '00000000-0000-0000-0000-00000000af03' where id = pg_temp.v('e2');
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-00000000af02' where id = pg_temp.v('e2r');
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.v('e2'); set local role authenticated;
select ok((pg_temp.a(pg_temp.v('ea2'))).estado = 'ABIERTO' and (pg_temp.a(pg_temp.v('ea2'))).por_decidir_desde is null, '42. si el mantenimiento se cierra antes, el aviso espera a la reparación');
select pg_temp.soy('af02');
select is((select string_agg(en::text, ',') from public.v_avisos_trabajo where id = pg_temp.v('ea2')), pg_temp.v('e2r')::text, '43. el técnico de la reparación, que es otro, lo ve en su trabajo');
select is(pg_temp.responder('af210', pg_temp.v('ea2'), pg_temp.v('e2r'), 'RESUELTO'), 'APLICADA', '44. y lo contesta desde él');
select pg_temp.en_taller(pg_temp.v('e2r'), 'FIC-4');
-- En la reparación se deja otro equipo en lugar del original, para siempre: también cuenta como devuelto.
select public.fn_trabajo_entregar_otro(gen_random_uuid(), pg_temp.v('e2r'), pg_temp.fila(pg_temp.v('e2r'), 1), pg_temp.eq('FIC-4'), 'Modelo ficticio', 'FIC-NUEVO', '2026-12-31', 'SE_QUEDA');
select is((pg_temp.a(pg_temp.v('ea2'))).estado, 'CERRADO', '45. se deja otro en su lugar: todo devuelto, se cierra');
select pg_temp.soy('af01');

-- E2 · Cadena de traslados: mantenimiento → reparación → mantenimiento puntual. Aunque se cierren los dos primeros, se espera al último.
reset role; update public.equipos set centro_id = pg_temp.centro('02') where id in (pg_temp.eq('FIC-1'), pg_temp.eq('FIC-2'));
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id in (pg_temp.v('e1'), pg_temp.v('e1r')); set local role authenticated;
insert into k values ('h1', public.fn_trabajo_abrir(gen_random_uuid(), '9001-02-01', 'MTO', 'IDENTIFICADOS', null, null, array[pg_temp.eq('FIC-1')]));
insert into k values ('ha', pg_temp.aviso('INCIDENCIA', '9001-02-01'));
select pg_temp.en_taller(pg_temp.v('h1'), 'ninguno');
insert into k values ('h2', public.fn_trabajo_abrir(gen_random_uuid(), '9001-02-01', 'REP', 'IDENTIFICADOS', null, null, array[pg_temp.eq('FIC-1')], p_trabajo_origen_id => pg_temp.v('h1')));
select public.fn_aviso_responder(gen_random_uuid(), pg_temp.v('ha'), pg_temp.v('h2'), 'RESUELTO');
insert into k values ('h3', public.fn_trabajo_abrir(gen_random_uuid(), null, 'MTP', 'IDENTIFICADOS', null, null, array[pg_temp.eq('FIC-1')], null, 'OFICINA', pg_temp.centro('02'), pg_temp.v('h2')));
reset role; update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.v('h1');
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.v('h2'); set local role authenticated;
select is((pg_temp.a(pg_temp.v('ha'))).estado, 'ABIERTO', '46. cerrar los trabajos intermedios no cierra el aviso');
select pg_temp.en_taller(pg_temp.v('h3'), 'FIC-1'); select pg_temp.entregar(pg_temp.v('h3'));
select is((pg_temp.a(pg_temp.v('ha'))).estado, 'CERRADO', '47. se cierra al entregar desde el último');

-- F · Rectificar un equipo terminado (se anula su fila y llega otra) con el otro ya entregado: no se cierra a medias.
insert into k values ('f1', pg_temp.abrir('9001-03-01'));
insert into k values ('fa', pg_temp.aviso('PEDIDO_MANTENIMIENTO', '9001-03-01'));
reset role; select pg_temp.terminar(pg_temp.v('f1')); set local role authenticated;
select is(pg_temp.entregar(pg_temp.v('f1'), array[pg_temp.fila(pg_temp.v('f1'), 1)]), 1, '48. se entrega uno');
select public.fn_rectificar(p_clave => gen_random_uuid(), p_tabla => 'trabajo_equipos', p_registro_id => pg_temp.fila(pg_temp.v('f1'), 2), p_motivo => 'No estaba terminado', p_situacion => 'EN_TALLER');
select is((pg_temp.a(pg_temp.v('fa'))).estado, 'ABIERTO', '49. rectificar el otro no cierra el aviso');

insert into k values ('a7', pg_temp.aviso('INCIDENCIA', '9001-04-01'));
insert into k values ('t7', (pg_temp.a(pg_temp.v('a7'))).trabajo_id);
reset role; update public.avisos set trabajo_id = null, enganchado = false where id = pg_temp.v('a7'); set local role authenticated;
insert into k values ('t8', pg_temp.abrir('9001-04-01', 'DIA'));
select is((pg_temp.a(pg_temp.v('a7'))).trabajo_id, pg_temp.v('t8'), '50. un diagnóstico también recoge el aviso');
select public.fn_trabajo_terminar(p_clave => gen_random_uuid(), p_trabajo_id => pg_temp.v('t8'), p_nota => 'Se ajustó la toma', p_resuelto => 'RESUELTO');
select ok((pg_temp.a(pg_temp.v('a7'))).estado = 'CERRADO' and (pg_temp.a(pg_temp.v('a7'))).resolucion like '%resuelto. Se ajustó la toma', '51. y vale el «¿Resuelto?» con que se termina');
insert into k values ('g1', pg_temp.abrir('9001-04-01', 'INC'));
insert into k values ('ga', pg_temp.aviso('INCIDENCIA', '9001-04-01'));
reset role; update public.avisos set trabajo_id = pg_temp.v('g1') where id = pg_temp.v('ga'); set local role authenticated;
select public.fn_trabajo_terminar(p_clave => gen_random_uuid(), p_trabajo_id => pg_temp.v('g1'), p_nota => 'Hay que repararlo', p_resuelto => 'PASA_A_OTRO');
select ok((pg_temp.a(pg_temp.v('ga'))).respuesta is null and (pg_temp.a(pg_temp.v('ga'))).por_decidir_desde is not null, '52. «pasa a otro» no cierra el aviso ni cuenta como respuesta');
insert into k values ('g2', pg_temp.abrir('9001-04-01', 'REP'));
select is((pg_temp.a(pg_temp.v('ga'))).trabajo_id, pg_temp.v('g2'), '53. y el aviso pasa a la reparación que se abre después');
reset role;
select is((select count(*)::int from public.eventos where tipo = 'aviso_cerrar' and datos ->> 'por' = 'TRABAJO'), 7, '54. cada cierre automático deja su evento');
select ok(not has_function_privilege('anon', 'public.fn_aviso_responder(uuid,bigint,bigint,text,text,uuid,text)', 'execute'), '55. sin acceso anónimo');
select ok(not has_function_privilege('authenticated', 'public.fn_avisos_atender(bigint,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.fn_aviso_enganchar(bigint,bigint,uuid)', 'execute'), '56. ni se ejecutan a mano las internas');
select * from finish();
rollback;
