-- Diagnóstico por equipo (encargo 3 del móvil V1.2, 23/12/2026): el técnico diagnostica cada equipo de un trabajo REP o DIA
-- y la oficina lo usa para preparar el presupuesto. Permisos, idempotencia, sustitución (nada se borra) y cola del móvil
-- (también en conflicto). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

insert into auth.users (id) values ('00000000-0000-0000-0000-000000103a01'), ('00000000-0000-0000-0000-000000103a02'),
  ('00000000-0000-0000-0000-000000103a03'), ('00000000-0000-0000-0000-000000103a04');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-000000103a01', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-000000103a02', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-000000103a03', 'Técnico ficticio A', 'tecnico', true),
  ('00000000-0000-0000-0000-000000103a04', 'Técnico ficticio B', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '93' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-93-01', c.id, 12 from public.centros c where c.numero = '93';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 103', 'FIC-103-' || n from public.centros c cross join generate_series(1, 6) n where c.numero = '93';

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.v(p text) returns text language sql security definer as $$ select v from k where n = p $$;

-- Trabajos, con las funciones de la app (la oficina abre y asigna): REP del técnico A (dos equipos), DIA sin técnico, MTO del
-- técnico A, REP del técnico B, REP del técnico A que se cerrará y REP del técnico A para la cola en conflicto.
create function pg_temp.equipo(n int) returns bigint language sql security definer as
  $$ select id from public.equipos where numero_serie = 'FIC-103-' || n $$;
select pg_temp.como('00000000-0000-0000-0000-000000103a01');
set local role authenticated;
insert into k select x.nombre, public.fn_trabajo_abrir(('00000000-0000-0000-0000-000000103b0' || x.i)::uuid,
    case when x.tipo = 'MTO' then '9001-93-01' end, x.tipo, 'IDENTIFICADOS', null, null, x.equipos, null, 'OFICINA',
    (select id from public.centros where numero = '93'))::text
  from (values (1, 'rep_a', 'REP', array[pg_temp.equipo(1), pg_temp.equipo(6)]), (2, 'dia', 'DIA', array[pg_temp.equipo(2)]),
               (3, 'mto', 'MTO', array[pg_temp.equipo(3)]), (4, 'rep_b', 'REP', array[pg_temp.equipo(4)]),
               (5, 'rep_cerrado', 'REP', array[pg_temp.equipo(5)]), (6, 'rep_conflicto', 'REP', array[pg_temp.equipo(5)])) x(i, nombre, tipo, equipos);
select public.fn_trabajo_asignar(('00000000-0000-0000-0000-000000103b1' || x.i)::uuid, pg_temp.v(x.nombre)::bigint, x.tecnico::uuid)
  from (values (1, 'rep_a', '00000000-0000-0000-0000-000000103a03'), (3, 'mto', '00000000-0000-0000-0000-000000103a03'),
               (4, 'rep_b', '00000000-0000-0000-0000-000000103a04'), (5, 'rep_cerrado', '00000000-0000-0000-0000-000000103a03'),
               (6, 'rep_conflicto', '00000000-0000-0000-0000-000000103a03')) x(i, nombre, tecnico);
reset role;
insert into k select 'te_' || x.nombre, te.id::text
  from (values ('rep_a', 1), ('dia', 2), ('mto', 3), ('rep_b', 4), ('rep_cerrado', 5), ('rep_conflicto', 5)) x(nombre, eq)
  join public.trabajo_equipos te on te.trabajo_id = pg_temp.v(x.nombre)::bigint and te.equipo_id = pg_temp.equipo(x.eq);
-- Dos estados que con las funciones exigen el circuito entero (recoger, recibir, terminar, entregar): se fabrican aquí
-- directamente, solo como punto de partida. Una fila anulada (la del segundo equipo del REP de A) y un trabajo cerrado.
update public.trabajo_equipos set anulado = true where trabajo_id = pg_temp.v('rep_a')::bigint and equipo_id = pg_temp.equipo(6);
insert into k select 'te_anulada', id::text from public.trabajo_equipos where trabajo_id = pg_temp.v('rep_a')::bigint and equipo_id = pg_temp.equipo(6);
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.v('rep_cerrado')::bigint;

create function pg_temp.diag(p_clave text, p_te text, p_averia text, p_causa text default null, p_necesita text default null,
                             p_horas numeric default null) returns text language sql as $$
  select pg_temp.intentar(format('insert into k select %L, public.fn_trabajo_equipo_diagnosticar(%L, %s, %L, %L, %L, %s)::text on conflict (n) do update set v = excluded.v',
    'd' || p_clave, p_clave, pg_temp.v(p_te), p_averia, p_causa, p_necesita, coalesce(p_horas::text, 'null'))) $$;

-- ===== El técnico diagnostica un equipo de su reparación =====
select pg_temp.como('00000000-0000-0000-0000-000000103a03');
set local role authenticated;
insert into k values ('a1', pg_temp.diag('00000000-0000-0000-0000-000000103c01', 'te_rep_a', '  No enciende  ', 'Fuente quemada', 'Fuente nueva y 1 h de taller', 1.5));
insert into k select 'a1_id', pg_temp.v('d00000000-0000-0000-0000-000000103c01');
insert into k values ('a1_repite', pg_temp.diag('00000000-0000-0000-0000-000000103c01', 'te_rep_a', 'No enciende', 'Fuente quemada', 'Fuente nueva y 1 h de taller', 1.5));
insert into k values ('a1_otros', pg_temp.diag('00000000-0000-0000-0000-000000103c01', 'te_rep_a', 'Otra cosa'));
insert into k values ('a_ajeno', pg_temp.diag('00000000-0000-0000-0000-000000103c02', 'te_rep_b', 'Ruido'));
insert into k values ('a_vacio', pg_temp.diag('00000000-0000-0000-0000-000000103c03', 'te_rep_a', '   '));
insert into k values ('a_horas', pg_temp.diag('00000000-0000-0000-0000-000000103c04', 'te_rep_a', 'Ruido', null, null, -1));
insert into k values ('a_horas3', pg_temp.diag('00000000-0000-0000-0000-000000103c05', 'te_rep_a', 'Ruido', null, null, 1.255));
insert into k values ('a_mto', pg_temp.diag('00000000-0000-0000-0000-000000103c06', 'te_mto', 'Ruido'));
insert into k values ('a_cerrado', pg_temp.diag('00000000-0000-0000-0000-000000103c07', 'te_rep_cerrado', 'Ruido'));
insert into k values ('a_anulada', pg_temp.diag('00000000-0000-0000-0000-000000103c08', 'te_anulada', 'Ruido'));
insert into k values ('a_dia', pg_temp.diag('00000000-0000-0000-0000-000000103c09', 'te_dia', 'Pierde agua', null, null, 0));
insert into k values ('a_directo', pg_temp.intentar(format(
  'insert into public.trabajo_diagnosticos (trabajo_id, trabajo_equipo_id, averia, autor) values (%s, %s, %L, %L)',
  pg_temp.v('rep_a'), pg_temp.v('te_rep_a'), 'x', '00000000-0000-0000-0000-000000103a03')));
reset role;

select is(pg_temp.v('a1'), 'ok', '1. el técnico diagnostica un equipo de su reparación');
select is((select averia || ' | ' || causa || ' | ' || necesita || ' | ' || horas_estimadas::text || ' | ' || autor::text || ' | ' || origen
             from public.trabajo_diagnosticos where id = pg_temp.v('d00000000-0000-0000-0000-000000103c01')::bigint),
  'No enciende | Fuente quemada | Fuente nueva y 1 h de taller | 1.50 | 00000000-0000-0000-0000-000000103a03 | OFICINA',
  '2. se guardan avería (sin espacios sobrantes), causa, qué haría falta, horas y autor');
select is(pg_temp.v('a1_repite'), 'ok', '3. repetir con la misma clave y los mismos datos no falla…');
select is((select count(*)::text from public.trabajo_diagnosticos where trabajo_equipo_id = pg_temp.v('te_rep_a')::bigint)
          || ' ' || (pg_temp.v('a1_id') = pg_temp.v('d00000000-0000-0000-0000-000000103c01'))::text, '1 true',
  '4. …ni duplica: devuelve el mismo diagnóstico');
select is(pg_temp.v('a1_otros'), 'La clave 00000000-0000-0000-0000-000000103c01 ya se usó con otros datos',
  '5. la misma clave con otros datos se rechaza');
select is(pg_temp.v('a_ajeno'), 'Ese equipo no está en tus trabajos', '6. no diagnostica en el trabajo de otro técnico');
select is(pg_temp.v('a_vacio'), 'Escribe qué le pasa al equipo', '7. «qué le pasa» es obligatorio');
select is(pg_temp.v('a_horas'), 'Las horas estimadas tienen que estar entre 0 y 999 (con dos decimales como mucho)', '8. horas negativas, no');
select is(pg_temp.v('a_horas3'), 'Las horas estimadas tienen que estar entre 0 y 999 (con dos decimales como mucho)', '9. más de dos decimales, no');
select is(pg_temp.v('a_mto'), 'El diagnóstico es de los trabajos de reparación y de diagnóstico', '10. en un mantenimiento, no');
select is(pg_temp.v('a_cerrado'), 'Solo se diagnostica en trabajos abiertos', '11. en un trabajo cerrado, no');
select is(pg_temp.v('a_anulada'), 'Ese equipo no está en el trabajo', '12. en una fila anulada, no');
select is(pg_temp.v('a_dia'), 'ok', '13. en un diagnóstico (DIA) sin técnico asignado, sí (como el resto de sus operaciones)');
select ok(pg_temp.v('a_directo') like 'permission denied%', '14. nadie escribe directamente en la tabla');
select is((select te.situacion || ' ' || t.estado from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
            where te.id = pg_temp.v('te_rep_a')::bigint), 'EN_CLIENTE ABIERTO',
  '15. diagnosticar no cambia la situación del equipo ni cierra el trabajo');
select is((select tipo || ' ' || tabla || ' ' || autor::text from public.eventos where clave_operacion = '00000000-0000-0000-0000-000000103c01'),
  'trabajo_equipo_diagnosticar trabajo_diagnosticos 00000000-0000-0000-0000-000000103a03', '16. queda el evento con su autor');

-- ===== La oficina corrige: sustituye, no borra =====
select pg_temp.como('00000000-0000-0000-0000-000000103a01');
set local role authenticated;
insert into k values ('o1', pg_temp.diag('00000000-0000-0000-0000-000000103c10', 'te_rep_a', 'No enciende', 'Fuente y fusible', null, 2));
insert into k values ('o_ve', (select count(*)::text from public.trabajo_diagnosticos));
insert into k values ('o_cambia', pg_temp.intentar(format('update public.trabajo_diagnosticos set averia = %L where id = %s', 'x',
  pg_temp.v('d00000000-0000-0000-0000-000000103c01'))));
reset role;
select is(pg_temp.v('o1'), 'ok', '17. la oficina corrige el diagnóstico');
select is((select count(*)::int from public.trabajo_diagnosticos where trabajo_equipo_id = pg_temp.v('te_rep_a')::bigint and sustituido_en is null), 1,
  '18. sigue habiendo un solo diagnóstico vigente por equipo');
select is((select (sustituido_por = '00000000-0000-0000-0000-000000103a01')::text || ' ' || averia
             from public.trabajo_diagnosticos where id = pg_temp.v('d00000000-0000-0000-0000-000000103c01')::bigint),
  'true No enciende', '19. el anterior se conserva, marcado como sustituido por la oficina');
select is((select sustituye_a::text from public.trabajo_diagnosticos where id = pg_temp.v('d00000000-0000-0000-0000-000000103c10')::bigint),
  pg_temp.v('d00000000-0000-0000-0000-000000103c01'), '20. y el nuevo lo enlaza');
select is(pg_temp.v('o_ve'), '3', '21. la oficina lee todos los diagnósticos');
select ok(pg_temp.v('o_cambia') like 'permission denied%', '22. la oficina tampoco cambia la tabla directamente');

-- ===== Lectura del técnico =====
select pg_temp.como('00000000-0000-0000-0000-000000103a04');
set local role authenticated;
insert into k values ('b_ve', (select string_agg(trabajo_id::text, ',' order by trabajo_id) from (select distinct trabajo_id from public.trabajo_diagnosticos) x));
reset role;
select is(pg_temp.v('b_ve'), pg_temp.v('dia'), '23. el técnico B solo ve los de sus trabajos (y los sin asignar), no los del técnico A');
set local role anon;
select throws_ok($$select public.fn_trabajo_equipo_diagnosticar('00000000-0000-0000-0000-000000103c11', 1, 'x')$$, '42501', null,
  '24. sin sesión no se puede diagnosticar');
reset role;

-- ===== Cola del móvil =====
select pg_temp.como('00000000-0000-0000-0000-000000103a03');
set local role authenticated;
insert into k values ('m1', public.fn_movil_enviar('00000000-0000-0000-0000-000000103c20', 'trabajo_equipo_diagnosticar',
  jsonb_build_object('trabajo_equipo_id', pg_temp.v('te_dia')::bigint, 'averia', 'Pierde agua por la junta', 'causa', 'Junta gastada',
                     'necesita', 'Junta nueva', 'horas_estimadas', 0.5), '2026-12-23 09:15:00+01')::text);
insert into k values ('m1_repite', public.fn_movil_enviar('00000000-0000-0000-0000-000000103c20', 'trabajo_equipo_diagnosticar',
  jsonb_build_object('trabajo_equipo_id', pg_temp.v('te_dia')::bigint, 'averia', 'Pierde agua por la junta', 'causa', 'Junta gastada',
                     'necesita', 'Junta nueva', 'horas_estimadas', 0.5), '2026-12-23 09:20:00+01')::text);
insert into k values ('m_incompatible', pg_temp.intentar(format($$select public.fn_movil_enviar('00000000-0000-0000-0000-000000103c21',
  'trabajo_equipo_diagnosticar', '{"trabajo_equipo_id": %s, "trabajo_id": 999999, "averia": "x"}'::jsonb, now())$$, pg_temp.v('te_dia'))));
reset role;
select is((pg_temp.v('m1'))::jsonb ->> 'estado', 'APLICADA', '25. por la cola del móvil se aplica');
select is((select origen || ' ' || to_char(diagnosticado_en at time zone 'Europe/Madrid', 'HH24:MI') || ' ' || horas_estimadas::text
             from public.trabajo_diagnosticos where id = ((pg_temp.v('m1'))::jsonb ->> 'resultado')::bigint),
  'MOVIL 09:15 0.50', '26. con origen móvil y la hora en que lo hizo el técnico');
select is(pg_temp.v('m1_repite'), pg_temp.v('m1'), '27. reenviar la misma anotación devuelve lo mismo…');
select is((select count(*)::int from public.trabajo_diagnosticos where trabajo_equipo_id = pg_temp.v('te_dia')::bigint), 2,
  '28. …sin crear otro diagnóstico (el de la prueba 13 y el de la cola)');
select is(pg_temp.v('m_incompatible'), 'Argumentos incompatibles: el trabajo indicado no es el del registro',
  '29. la cola resuelve el trabajo por la fila y rechaza un trabajo que no es el suyo');

-- ===== Sin red: la oficina cerró el trabajo antes de que llegara el diagnóstico =====
-- (El cierre se fabrica directamente, como el de arriba: con fn_trabajo_cerrar exigiría entregar antes el equipo.)
update public.trabajos set estado = 'CERRADO', cerrado_en = now(), cerrado_por = '00000000-0000-0000-0000-000000103a01'
 where id = pg_temp.v('rep_conflicto')::bigint;
select pg_temp.como('00000000-0000-0000-0000-000000103a03');
set local role authenticated;
insert into k values ('c1', public.fn_movil_enviar('00000000-0000-0000-0000-000000103c30', 'trabajo_equipo_diagnosticar',
  jsonb_build_object('trabajo_equipo_id', pg_temp.v('te_rep_conflicto')::bigint, 'averia', 'Motor bloqueado'), now() - interval '1 hour')::text);
reset role;
select is((pg_temp.v('c1'))::jsonb ->> 'estado', 'CONFLICTO', '30. llega después del cierre: queda en conflicto y decide la oficina');
select is((select count(*)::int from public.trabajo_diagnosticos where trabajo_id = pg_temp.v('rep_conflicto')::bigint), 0,
  '31. y no se aplica solo');
select pg_temp.como('00000000-0000-0000-0000-000000103a01');
set local role authenticated;
insert into k values ('c_aplica', pg_temp.intentar(format($$select public.fn_conflicto_resolver('00000000-0000-0000-0000-000000103c31', %s, 'APLICAR', 'Vale el diagnóstico del técnico')$$,
  (pg_temp.v('c1'))::jsonb ->> 'conflicto_id')));
reset role;
select is(pg_temp.v('c_aplica'), 'ok', '32. la oficina decide aplicarlo');
select is((select autor::text || ' ' || averia from public.trabajo_diagnosticos where trabajo_id = pg_temp.v('rep_conflicto')::bigint),
  '00000000-0000-0000-0000-000000103a03 Motor bloqueado', '33. queda a nombre del técnico que lo anotó');
select is((select estado from public.trabajos where id = pg_temp.v('rep_conflicto')::bigint), 'CERRADO', '34. y el trabajo sigue cerrado');


-- ===== Técnico sin acceso: la misma negativa exista o no la fila, esté vigente o anulada (P1-2 del dictamen sobre 487c1dd) =====
-- El técnico B no tiene acceso al REP del técnico A: ni la función ni la cola le dicen si la fila existe ni cómo está.
insert into k select 'te_inexistente', (max(id) + 1000)::text from public.trabajo_equipos;
create function pg_temp.cola(p_clave text, p_te text, p_hecho_en timestamptz) returns text language sql as $$
  select pg_temp.intentar(format($q$select public.fn_movil_enviar(%L, 'trabajo_equipo_diagnosticar', jsonb_build_object('trabajo_equipo_id', %s, 'averia', 'Ruido'), %L)$q$,
    p_clave, pg_temp.v(p_te), p_hecho_en)) $$;
select pg_temp.como('00000000-0000-0000-0000-000000103a04');
set local role authenticated;
insert into k values ('n_vigente', pg_temp.diag('00000000-0000-0000-0000-000000103c40', 'te_rep_a', 'Ruido'));
insert into k values ('n_anulada', pg_temp.diag('00000000-0000-0000-0000-000000103c41', 'te_anulada', 'Ruido'));
insert into k values ('n_inexistente', pg_temp.diag('00000000-0000-0000-0000-000000103c42', 'te_inexistente', 'Ruido'));
insert into k values ('nc_vigente', pg_temp.cola('00000000-0000-0000-0000-000000103c43', 'te_rep_a', now()));
insert into k values ('nc_anulada', pg_temp.cola('00000000-0000-0000-0000-000000103c44', 'te_anulada', now()));
insert into k values ('nc_inexistente', pg_temp.cola('00000000-0000-0000-0000-000000103c45', 'te_inexistente', now()));
-- Hecho antes del cierre del trabajo ajeno: sin el permiso por delante quedaría en conflicto (y revelaría el cierre).
insert into k values ('nc_cerrado', pg_temp.cola('00000000-0000-0000-0000-000000103c46', 'te_rep_cerrado', now() - interval '2 hours'));
reset role;
select is(pg_temp.v('n_vigente'), 'Ese equipo no está en tus trabajos', '35. sin acceso, fila ajena vigente: negativa uniforme');
select is(pg_temp.v('n_anulada'), 'Ese equipo no está en tus trabajos', '36. sin acceso, fila ajena anulada: la misma negativa (no dice que está anulada)');
select is(pg_temp.v('n_inexistente'), 'Ese equipo no está en tus trabajos', '37. fila inexistente: la misma negativa');
select is(pg_temp.v('nc_vigente'), 'Ese equipo no está en tus trabajos', '38. por la cola, fila ajena vigente: la misma negativa (sin número de trabajo)');
select is(pg_temp.v('nc_anulada'), 'Ese equipo no está en tus trabajos', '39. por la cola, fila ajena anulada: la misma negativa');
select is(pg_temp.v('nc_inexistente'), 'Ese equipo no está en tus trabajos', '40. por la cola, fila inexistente: la misma negativa');
select is(pg_temp.v('nc_cerrado'), 'Ese equipo no está en tus trabajos', '41. por la cola, trabajo ajeno cerrado después: negativa, no conflicto');
select is((select count(*)::int from public.eventos where clave_operacion::text like '00000000-0000-0000-0000-000000103c4%')
          + (select count(*)::int from public.trabajo_diagnosticos where autor = '00000000-0000-0000-0000-000000103a04'), 0,
  '42. ninguno deja evento, conflicto ni diagnóstico');

select * from finish();
rollback;
