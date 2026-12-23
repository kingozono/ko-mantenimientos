-- Avisar y confirmar visitas, fase 1 (encargo de administración del 23/12/2026). Solo datos ficticios 9001.
-- Los avisos se anotan con la función y con la sesión de cada rol. Salidas y paradas se insertan y se cambian como lo hace la
-- oficina en «Preparar salida» (escritura directa con su sesión).
begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

insert into auth.users (id) select ('00000000-0000-0000-0000-0000001070a' || n)::uuid from generate_series(1, 4) n;
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000001070a1', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000001070a2', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000001070a3', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000001070a4', 'Oficina de baja', 'oficina', false);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '07', 'Centro ficticio 07' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-07-0' || n, c.id, 12 from public.centros c, generate_series(1, 8) n;

create function pg_temp.hoy(d int) returns date language sql stable as $$ select (now() at time zone 'Europe/Madrid')::date + d $$;
insert into public.salidas (fecha, tecnico_id, estado) values
  (pg_temp.hoy(3), '00000000-0000-0000-0000-0000001070a3', 'CONFIRMADA'),
  (pg_temp.hoy(9), '00000000-0000-0000-0000-0000001070a3', 'PREPARADA'),
  (pg_temp.hoy(-2), '00000000-0000-0000-0000-0000001070a3', 'CERRADA');
create function pg_temp.s(d int) returns bigint language sql as $$ select id from public.salidas where fecha = pg_temp.hoy(d) $$;
insert into public.paradas (salida_id, plan_id, orden, accion, cita_hora)
  select pg_temp.s(3), '9001-07-0' || n, n, 'RECOGIDA', case when n <> 2 then time '11:30' end from generate_series(1, 7) n;
insert into public.paradas (salida_id, plan_id, orden, accion) values (pg_temp.s(-2), '9001-07-08', 1, 'ENTREGA');
create temp table k (n int primary key, v bigint);
insert into k select right(plan_id, 1)::int, id from public.paradas;
grant select on k to authenticated;
create function pg_temp.p(n int) returns bigint language sql as $$ select v from k where k.n = $1 $$;
create function pg_temp.clave(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000001070' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.soy(n int) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-0000001070a' || n, 'role', 'authenticated')::text, true) $$;
create function pg_temp.avisar(c int, n int, medio text default 'WHATSAPP', tipo text default 'VISITA', d int default 3, h time default '11:30',
                               confirma boolean default false) returns bigint language sql as $$
  select public.fn_visita_avisar(pg_temp.clave(c), pg_temp.p(n), medio, tipo, 'DESTINO FICTICIO', pg_temp.hoy(d), h, confirma) $$;
create function pg_temp.est(n int) returns text language sql as $$
  select estado || coalesce('/' || cambio, '') || '/' || jsonb_array_length(avisos) from public.v_avisos_visita where parada_id = pg_temp.p(n) $$;
create function pg_temp.conf(n int) returns text language sql as $$ select confirmacion from public.paradas where id = pg_temp.p(n) $$;

-- safeupdate, como en la API de Supabase (si este Postgres lo trae; la imagen de la CI sí): todo UPDATE con WHERE.
do $$
declare v_ruta text;
begin
  foreach v_ruta in array array['safeupdate', '$libdir/plugins/safeupdate'] loop
    begin execute format('load %L', v_ruta); return; exception when others then null; end;
  end loop;
end $$;

-- ===== Permisos =====
select ok((select relrowsecurity from pg_class where oid = 'public.avisos_visita'::regclass), '1. RLS activado');
select ok(not has_table_privilege('authenticated', 'public.avisos_visita', 'insert, update, delete, truncate'), '2. nadie escribe directamente en la tabla');
select ok(not has_table_privilege('anon', 'public.avisos_visita', 'select') and not has_table_privilege('anon', 'public.v_avisos_visita', 'select'),
  '3. anon no lee nada');
select ok(not has_function_privilege('anon', 'public.fn_visita_avisar(uuid, bigint, text, text, text, date, time, boolean, uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'public.fn_visita_avisar(uuid, bigint, text, text, text, date, time, boolean, uuid, text)', 'execute'),
  '4. la función: anon no, con sesión sí (ella misma exige el rol)');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where proname = 'fn_visita_avisar'),
  '5. SECURITY DEFINER con search_path vacío');

set local role authenticated;
select pg_temp.soy(3);
select throws_ok($$ select pg_temp.avisar(1, 1) $$, 'P0001', 'Solo oficina y administración anotan los avisos de las visitas', '6. el técnico no anota avisos');
select throws_ok($$ select public.fn_visita_avisar(pg_temp.clave(1), pg_temp.p(1), 'WHATSAPP', 'VISITA', 'DESTINO FICTICIO', pg_temp.hoy(3), '11:30', false,
  '00000000-0000-0000-0000-0000001070a1') $$, 'P0001', 'Solo oficina y administración anotan los avisos de las visitas',
  '7. ni pasando como autor a administración: manda la sesión');
select pg_temp.soy(4);
select throws_ok($$ select pg_temp.avisar(1, 1) $$, 'P0001', 'Usuario sin perfil activo', '8. un usuario de baja tampoco');
select pg_temp.soy(2);
select throws_ok($$ insert into public.avisos_visita (parada_id, medio, tipo, destinatario, fecha_anunciada, avisado_por)
  values (1, 'WHATSAPP', 'VISITA', 'DESTINO FICTICIO', current_date, '00000000-0000-0000-0000-0000001070a2') $$, '42501', null, '9. la oficina no escribe en la tabla a mano');

-- ===== Avisar =====
select is(pg_temp.est(1), 'SIN_AVISAR/0', '10. al principio, sin avisar');
select lives_ok($$ select pg_temp.avisar(10, 1) $$, '11. la oficina anota un WhatsApp');
select is(pg_temp.est(1), 'AVISADA/1', '12. queda avisada');
select is(pg_temp.conf(1), 'PENDIENTE', '13. avisar NO confirma');
select is((select avisos -> 0 ->> 'medio' || '|' || (avisos -> 0 ->> 'autor') || '|' || (avisos -> 0 ->> 'hora') || '|' || (avisos -> 0 ->> 'fecha')
             from public.v_avisos_visita where parada_id = pg_temp.p(1)),
  'WHATSAPP|Oficina ficticia|11:30|' || pg_temp.hoy(3), '14. con su medio, quién, y la fecha y hora anunciadas');
select is(pg_temp.avisar(10, 1), (select max(id) from public.avisos_visita), '15. el reintento con la misma clave devuelve el mismo aviso');
select is(pg_temp.est(1), 'AVISADA/1', '16. …y no lo duplica');
select throws_ok($$ select pg_temp.avisar(10, 1, 'CORREO') $$, 'P0001', null, '17. la misma clave con otros datos se rechaza');
select is((select count(*)::int from public.eventos where tipo = 'visita_avisar'), 1, '18. un evento');
select ok((select datos::text not like '%DESTINO%' and datos ->> 'medio' = 'WHATSAPP' and (datos ->> 'parada_id')::bigint = pg_temp.p(1)
             from public.eventos where tipo = 'visita_avisar'), '19. el evento dice medio y visita, no el teléfono ni el correo');
select pg_temp.soy(1);
select lives_ok($$ select pg_temp.avisar(11, 1, 'CORREO') $$, '20. administración también anota');
select is(pg_temp.est(1), 'AVISADA/2', '21. varios avisos por visita');
select is((select avisos -> 0 ->> 'medio' from public.v_avisos_visita where parada_id = pg_temp.p(1)), 'CORREO', '22. el último, primero');
select pg_temp.soy(2);
select lives_ok($$ select pg_temp.avisar(12, 2, h => null) $$, '23. una visita sin hora se avisa sin hora');
select is(pg_temp.est(2), 'AVISADA/1', '24. y cuenta como avisada');

-- ===== Llamada contestada =====
select throws_ok($$ select pg_temp.avisar(20, 3, 'WHATSAPP', confirma => true) $$, 'P0001',
  'Avisar no confirma la visita: solo se confirma a la vez en una llamada contestada', '25. un WhatsApp no confirma ni pidiéndolo');
select throws_ok($$ select pg_temp.avisar(20, 3, 'CORREO', confirma => true) $$, 'P0001', null, '26. un correo tampoco');
select lives_ok($$ select pg_temp.avisar(21, 3, 'TELEFONO', confirma => true) $$, '27. una llamada contestada avisa y confirma a la vez');
select is(pg_temp.est(3) || ' ' || pg_temp.conf(3), 'AVISADA/1 CONFIRMADA', '28. las dos cosas quedan');
select throws_ok($$ select pg_temp.avisar(22, 4, 'TELEFONO', d => 4, confirma => true) $$, 'P0001',
  'La visita ha cambiado de fecha u hora mientras llamabas: vuelve a cargar la pantalla', '29. no confirma una fecha que ya no es la de la visita');
select is(pg_temp.est(4) || ' ' || pg_temp.conf(4), 'SIN_AVISAR/0 PENDIENTE', '30. …ni deja nada a medias');

-- ===== Cambios después de avisar =====
update public.paradas set cita_hora = '16:00' where id = pg_temp.p(1);
select is(pg_temp.est(1), 'CAMBIO/FECHA/2', '31. si cambia la hora, hay que avisar del cambio');
select lives_ok($$ select pg_temp.avisar(30, 1, tipo => 'CAMBIO', h => '16:00') $$, '32. se avisa del cambio');
select is(pg_temp.est(1), 'AVISADA/3', '33. y vuelve a estar avisada');
select pg_temp.avisar(31, 1, h => '11:30');
select is(pg_temp.est(1), 'CAMBIO/FECHA/4', '34. un aviso con la hora vieja (enviado antes del cambio) se guarda tal cual y no la da por avisada');
update public.salidas set fecha = pg_temp.hoy(4) where id = pg_temp.s(3);
select is(pg_temp.est(3), 'CAMBIO/FECHA/1', '35. si la salida cambia de día, también las confirmadas');
select is(pg_temp.est(4), 'SIN_AVISAR/0', '36. la que no se había avisado sigue sin avisar');
update public.salidas set fecha = pg_temp.hoy(3) where fecha = pg_temp.hoy(4);
select is(pg_temp.est(3), 'AVISADA/1', '37. si vuelve a su día, lo avisado vuelve a valer');

-- Aplazar: sin fecha nueva y, después, con visita nueva enlazada.
select pg_temp.avisar(40, 5);
select public.fn_parada_posponer(pg_temp.clave(41), pg_temp.p(5), 'CENTRO_CERRADO', null);
select is(pg_temp.est(5), 'CAMBIO/APLAZADA/1', '38. aplazada sin fecha nueva después de avisar: hay que avisar');
select throws_ok($$ select pg_temp.avisar(42, 4, tipo => 'APLAZAMIENTO') $$, 'P0001', null, '39. no se avisa de un aplazamiento que no hay');
insert into public.paradas (salida_id, plan_id, orden, accion, cita_hora, parada_origen_id) values (pg_temp.s(9), '9001-07-05', 1, 'RECOGIDA', '10:00', pg_temp.p(5));
select is(pg_temp.est(5), 'EN_LA_NUEVA/1', '40. con visita nueva, el aviso pendiente lo lleva la nueva');
select is((select estado || '/' || cambio || '/' || (avisos -> 0 ->> 'fecha') from public.v_avisos_visita v
             join public.paradas p on p.id = v.parada_id where p.parada_origen_id = pg_temp.p(5)),
  'CAMBIO/FECHA/' || pg_temp.hoy(3), '41. la nueva: hay que avisar del cambio, con la fecha que se había dicho');

-- Cancelar.
select pg_temp.avisar(50, 6);
select throws_ok($$ select pg_temp.avisar(51, 6, tipo => 'CANCELACION') $$, 'P0001', null, '42. no se avisa de una cancelación que no hay');
select public.fn_parada_cancelar(pg_temp.clave(52), pg_temp.p(6), 'Motivo ficticio');
select is(pg_temp.est(6), 'CAMBIO/CANCELADA/1', '43. cancelada después de avisar: hay que avisar');
select pg_temp.avisar(53, 6, 'TELEFONO', 'CANCELACION');
select is(pg_temp.est(6), 'AVISADA/2', '44. avisada la cancelación, ya no falta nada');
select public.fn_parada_cancelar(pg_temp.clave(54), pg_temp.p(7), 'Motivo ficticio');
select is(pg_temp.est(7), 'SIN_AVISAR/0', '45. cancelada sin haber avisado: no hay nada que decir');
select throws_ok($$ select pg_temp.avisar(55, 8, d => -2, h => null) $$, 'P0001', null, '46. en una salida cerrada no se anota una visita');

-- ===== El técnico, después =====
select pg_temp.soy(3);
select is((select count(*)::int from public.avisos_visita) + (select count(*)::int from public.v_avisos_visita), 0, '47. el técnico no lee los avisos');
select ok((select count(*) from public.paradas) > 0, '48. y sigue leyendo sus visitas');
reset role;
select is((select count(*)::int from public.trabajos) + (select count(*)::int from public.servicios), 0, '49. avisar no crea trabajos ni servicios');

select * from finish();
rollback;
