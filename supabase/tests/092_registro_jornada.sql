-- #541 · Registro de jornada: apagado hasta que Administración lo pone en marcha; hora del servidor; fichajes
-- inalterables; correcciones como filas nuevas aprobadas por Administración; cada uno ve lo suyo. Solo personas ficticias.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000092a1'), ('00000000-0000-0000-0000-0000000092a2'),
  ('00000000-0000-0000-0000-0000000092a3'), ('00000000-0000-0000-0000-0000000092a4');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000092a1', 'Técnico ficticio A', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000092a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000092a3', 'Técnico ficticio B', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000092a4', 'Oficina ficticia', 'oficina', true);

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.fichar(p_clave text, p_tipo text, p_lat numeric default null, p_lon numeric default null) returns text language sql as $$
  select pg_temp.intentar(format('insert into k select %L, public.fn_fichar(%L, %L, %L, %L, 10)::text', 'f' || p_clave, p_clave, p_tipo, p_lat, p_lon)) $$;
create function pg_temp.id(p_clave text) returns bigint language sql as $$ select v::bigint from k where n = 'f' || p_clave $$;
create function pg_temp.vigentes(p_usuario text) returns text language sql security definer as $$
  select coalesce(string_agg(tipo || '@' || to_char(hora at time zone 'Europe/Madrid', 'HH24:MI') || case when corregido then '*' else '' end, ',' order by hora), '')
  from public.v_fichajes_vigentes where usuario_id = p_usuario::uuid $$;

-- ===== Nace apagado =====
select is((select activo::text || ' ' || guardar_ubicacion::text from public.fichaje_ajustes), 'false false',
  '1. el registro nace apagado y sin guardar ubicación');
select pg_temp.como('00000000-0000-0000-0000-0000000092a1');
set local role authenticated;
insert into k values ('apagado', pg_temp.fichar('00000000-0000-0000-0000-000000092b00', 'ENTRADA'));
reset role;
select is((select v from k where n = 'apagado'), 'El registro de jornada todavía no está en marcha', '2. apagado, nadie puede fichar');

-- ===== Solo Administración lo configura =====
select pg_temp.como('00000000-0000-0000-0000-0000000092a4');
set local role authenticated;
insert into k values ('ofi_on', pg_temp.intentar($$select public.fn_fichaje_ajustes_guardar('00000000-0000-0000-0000-000000092c01', true, false)$$));
insert into k values ('ofi_pers', pg_temp.intentar($$select public.fn_fichaje_persona_guardar('00000000-0000-0000-0000-000000092c02', '00000000-0000-0000-0000-0000000092a1', true, 'NAVE')$$));
insert into k values ('ofi_directo', pg_temp.intentar($$update public.fichaje_ajustes set activo = true$$));
reset role;
select is((select v from k where n = 'ofi_on'), 'Solo administración pone en marcha el registro de jornada', '3. la oficina no lo pone en marcha');
select is((select v from k where n = 'ofi_pers'), 'Solo administración decide quién ficha', '4. ni decide quién ficha');
select is((select activo from public.fichaje_ajustes), false, '5. ni escribiendo en la tabla');

select pg_temp.como('00000000-0000-0000-0000-0000000092a2');
set local role authenticated;
select public.fn_fichaje_ajustes_guardar('00000000-0000-0000-0000-000000092c03', true, false);
select public.fn_fichaje_persona_guardar('00000000-0000-0000-0000-000000092c04', '00000000-0000-0000-0000-0000000092a1', true, 'NAVE');
reset role;
select is((select activo from public.fichaje_ajustes), true, '6. Administración lo pone en marcha');
select is((select inicio_jornada from public.fichaje_personas where usuario_id = '00000000-0000-0000-0000-0000000092a1'), 'NAVE',
  '7. y dice quién ficha y dónde empieza su jornada');

-- ===== Fichar =====
select pg_temp.como('00000000-0000-0000-0000-0000000092a3');
set local role authenticated;
insert into k values ('no_ficha', pg_temp.fichar('00000000-0000-0000-0000-000000092b01', 'ENTRADA'));
reset role;
select is((select v from k where n = 'no_ficha'), 'Tu cuenta no tiene activado el registro de jornada: habla con administración',
  '8. quien no está dado de alta en el registro no ficha');

select pg_temp.como('00000000-0000-0000-0000-0000000092a1');
set local role authenticated;
insert into k values ('e1', pg_temp.fichar('00000000-0000-0000-0000-000000092b02', 'ENTRADA', 43.3, -2.9));
insert into k values ('e1bis', pg_temp.intentar($$select public.fn_fichar('00000000-0000-0000-0000-000000092b02', 'ENTRADA')$$));
insert into k values ('tipo', pg_temp.fichar('00000000-0000-0000-0000-000000092b03', 'SIESTA'));
insert into k values ('s1', pg_temp.fichar('00000000-0000-0000-0000-000000092b04', 'SALIDA'));
reset role;
select is((select v from k where n = 'e1'), 'ok', '9. el técnico ficha la entrada');
select ok((select abs(extract(epoch from (hora - now()))) < 5 and origen = 'APP' from public.fichajes where id = pg_temp.id('00000000-0000-0000-0000-000000092b02')),
  '10. con la hora del servidor');
select is((select latitud from public.fichajes where id = pg_temp.id('00000000-0000-0000-0000-000000092b02')), null::numeric,
  '11. con la ubicación apagada, el punto que manda el móvil no se guarda');
select is((select count(*)::int from public.fichajes where usuario_id = '00000000-0000-0000-0000-0000000092a1' and tipo = 'ENTRADA'), 1,
  '12. un reintento con la misma clave no duplica el fichaje');
select is((select v from k where n = 'tipo'), 'Tipo de fichaje desconocido', '13. un tipo inventado se rechaza');

-- Inalterable
select throws_ok(format('update public.fichajes set hora = hora - interval ''1 hour'' where id = %s', pg_temp.id('00000000-0000-0000-0000-000000092b02')),
  'P0001', 'Un fichaje no se cambia ni se borra: se pide una corrección', '14. un fichaje no se cambia, ni siquiera con todos los permisos');
select throws_ok(format('delete from public.fichajes where id = %s', pg_temp.id('00000000-0000-0000-0000-000000092b02')),
  'P0001', 'Un fichaje no se cambia ni se borra: se pide una corrección', '15. ni se borra');

-- Con la ubicación encendida, un punto
select pg_temp.como('00000000-0000-0000-0000-0000000092a2');
set local role authenticated;
select public.fn_fichaje_ajustes_guardar('00000000-0000-0000-0000-000000092c05', true, true);
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000092a1');
set local role authenticated;
insert into k values ('p1', pg_temp.fichar('00000000-0000-0000-0000-000000092b05', 'PAUSA', 43.123456, -2.654321));
reset role;
select is((select latitud::text || ' ' || longitud::text || ' ' || precision_m from public.fichajes where id = pg_temp.id('00000000-0000-0000-0000-000000092b05')),
  '43.123456 -2.654321 10', '16. con la ubicación encendida se guarda un único punto al fichar');

-- ===== Cada uno ve lo suyo =====
select pg_temp.como('00000000-0000-0000-0000-0000000092a3');
set local role authenticated;
insert into k values ('b_ve', (select count(*)::text from public.fichajes));
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000092a4');
set local role authenticated;
insert into k values ('ofi_ve', (select count(*)::text from public.v_fichajes_vigentes));
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000092a2');
set local role authenticated;
insert into k values ('adm_ve', (select count(*)::text from public.fichajes));
reset role;
select is((select v from k where n = 'b_ve'), '0', '17. otro técnico no ve los fichajes ajenos');
select is((select v from k where n = 'ofi_ve'), '0', '18. la oficina tampoco');
select is((select v from k where n = 'adm_ve'), '3', '19. Administración ve todos');

-- ===== Correcciones =====
select pg_temp.como('00000000-0000-0000-0000-0000000092a3');
set local role authenticated;
insert into k values ('ajena', pg_temp.intentar(format('select public.fn_fichaje_pedir_correccion(%L, %L, %s, null, null, %L)',
  '00000000-0000-0000-0000-000000092d01', 'ANULAR', pg_temp.id('00000000-0000-0000-0000-000000092b04'), 'no es mía')));
reset role;
select is((select v from k where n = 'ajena'), 'Ese fichaje no es tuyo', '20. nadie pide corregir el fichaje de otro');

select pg_temp.como('00000000-0000-0000-0000-0000000092a1');
set local role authenticated;
insert into k select 'c_cambiar', public.fn_fichaje_pedir_correccion('00000000-0000-0000-0000-000000092d02', 'CAMBIAR',
  pg_temp.id('00000000-0000-0000-0000-000000092b02'), null, now() - interval '3 hours', 'Fiché tarde')::text;
insert into k select 'c_nuevo', public.fn_fichaje_pedir_correccion('00000000-0000-0000-0000-000000092d03', 'NUEVO',
  null, 'FIN_PAUSA', now() - interval '1 minute', 'Se me olvidó')::text;
-- P1-3 (dictamen del 20/12): un reintento solo vale si trae el mismo contenido; si cambia algo, se rechaza.
insert into k select 'c_rep', public.fn_fichaje_pedir_correccion('00000000-0000-0000-0000-000000092d02', 'CAMBIAR',
  pg_temp.id('00000000-0000-0000-0000-000000092b02'), null, now() - interval '3 hours', 'Fiché tarde')::text;
insert into k values ('c_otra_hora', pg_temp.intentar(format('select public.fn_fichaje_pedir_correccion(%L, %L, %s, null, %L, %L)',
  '00000000-0000-0000-0000-000000092d02', 'CAMBIAR', pg_temp.id('00000000-0000-0000-0000-000000092b02'), now() - interval '4 hours', 'Fiché tarde')));
insert into k values ('c_otro_tipo', pg_temp.intentar(format('select public.fn_fichaje_pedir_correccion(%L, %L, null, %L, %L, %L)',
  '00000000-0000-0000-0000-000000092d03', 'NUEVO', 'PAUSA', now() - interval '1 minute', 'Se me olvidó')));
insert into k values ('c_sin_motivo', pg_temp.intentar(format('select public.fn_fichaje_pedir_correccion(%L, %L, %s, null, null, %L)',
  '00000000-0000-0000-0000-000000092d04', 'ANULAR', pg_temp.id('00000000-0000-0000-0000-000000092b04'), ' ')));
insert into k values ('c_aprobar_yo', pg_temp.intentar(format('select public.fn_fichaje_decidir_correccion(%L, %s, true)',
  '00000000-0000-0000-0000-000000092d05', (select v from k where n = 'c_cambiar'))));
reset role;
select is((select v from k where n = 'c_sin_motivo'), 'Explica el motivo de la corrección', '21. una corrección sin motivo se rechaza');
select is((select v from k where n = 'c_rep'), (select v from k where n = 'c_cambiar'),
  '21b. misma clave y mismo contenido: devuelve la petición original');
select is((select v from k where n = 'c_otra_hora'), 'La clave 00000000-0000-0000-0000-000000092d02 ya se usó con otros datos',
  '21c. misma clave con otra hora: se rechaza');
select is((select v from k where n = 'c_otro_tipo'), 'La clave 00000000-0000-0000-0000-000000092d03 ya se usó con otros datos',
  '21d. misma clave con otro tipo de fichaje: se rechaza');
select is((select count(*)::int from public.fichaje_correcciones where usuario_id = '00000000-0000-0000-0000-0000000092a1'), 2,
  '21e. los reintentos no duplican peticiones');
select is((select v from k where n = 'c_aprobar_yo'), 'Solo administración decide las correcciones de jornada',
  '22. el técnico no aprueba sus correcciones');
select is((select count(*)::int from public.v_fichajes_vigentes where usuario_id = '00000000-0000-0000-0000-0000000092a1'
           and tipo = 'ENTRADA' and not corregido), 1, '23. mientras no se aprueba, vale el fichaje original');

select pg_temp.como('00000000-0000-0000-0000-0000000092a2');
set local role authenticated;
select public.fn_fichaje_decidir_correccion('00000000-0000-0000-0000-000000092d06', (select v from k where n = 'c_cambiar')::bigint, true);
insert into k values ('rechazo_sin', pg_temp.intentar(format('select public.fn_fichaje_decidir_correccion(%L, %s, false)',
  '00000000-0000-0000-0000-000000092d07', (select v from k where n = 'c_nuevo'))));
select public.fn_fichaje_decidir_correccion('00000000-0000-0000-0000-000000092d08', (select v from k where n = 'c_nuevo')::bigint, false, 'No consta');
insert into k select 'd_rep', public.fn_fichaje_decidir_correccion('00000000-0000-0000-0000-000000092d08', (select v from k where n = 'c_nuevo')::bigint, false, 'No consta')::text;
insert into k values ('d_otra', pg_temp.intentar(format('select public.fn_fichaje_decidir_correccion(%L, %s, false, %L)',
  '00000000-0000-0000-0000-000000092d08', (select v from k where n = 'c_nuevo'), 'Otro motivo')));
insert into k select 'd_rep_ap', public.fn_fichaje_decidir_correccion('00000000-0000-0000-0000-000000092d06', (select v from k where n = 'c_cambiar')::bigint, true)::text;
reset role;
select is((select count(*)::int from public.v_fichajes_vigentes
           where usuario_id = '00000000-0000-0000-0000-0000000092a1' and tipo = 'ENTRADA'
             and hora = now() - interval '3 hours' and corregido)
        + (select count(*)::int from public.v_fichajes_vigentes
           where usuario_id = '00000000-0000-0000-0000-0000000092a1' and tipo = 'ENTRADA' and not corregido), 1,
  '24. aprobada: vale la hora corregida, marcada como corregida');
select is((select count(*)::int from public.fichajes where id = pg_temp.id('00000000-0000-0000-0000-000000092b02')), 1,
  '25. y el fichaje original sigue guardado, sin tocar');
select is((select v from k where n = 'rechazo_sin'), 'Explica por qué se rechaza', '26. rechazar exige explicar el motivo');
select is((select v from k where n = 'd_rep'), (select v from k where n = 'c_nuevo'), '26b. misma clave de decisión y mismo contenido: devuelve la original');
select is((select v from k where n = 'd_otra'), 'La clave 00000000-0000-0000-0000-000000092d08 ya se usó con otros datos',
  '26c. misma clave de decisión con otra respuesta: se rechaza');
select is((select count(*)::int from public.fichajes where usuario_id = '00000000-0000-0000-0000-0000000092a1' and origen = 'CORRECCION'), 1,
  '26d. repetir la aprobación no añade otro fichaje');
select is((select estado || ' ' || respuesta from public.fichaje_correcciones where id = (select v from k where n = 'c_nuevo')::bigint),
  'RECHAZADA No consta', '27. rechazada, con su respuesta, y no añade ningún fichaje');
select is((select count(*)::int from public.fichajes where tipo = 'FIN_PAUSA'), 0, '28. (no hay ningún fin de pausa)');

-- ===== Privacidad (P0 del dictamen del 20/12): nada de la jornada se puede reconstruir desde «eventos» =====
select is((select count(*)::int from public.eventos where tipo in ('fichar', 'fichaje_pedir_correccion', 'fichaje_decidir_correccion')), 0,
  '29. fichar, pedir y decidir correcciones no dejan nada en eventos');
select pg_temp.como('00000000-0000-0000-0000-0000000092a2');
set local role authenticated;
select public.fn_fichaje_persona_guardar('00000000-0000-0000-0000-000000092c06', '00000000-0000-0000-0000-0000000092a4', true, 'NAVE');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000092a4');
set local role authenticated;
insert into k values ('of1', pg_temp.fichar('00000000-0000-0000-0000-000000092b09', 'ENTRADA'));
insert into k values ('of_suyos', (select count(*)::text from public.fichajes));
insert into k values ('of_eventos', (select count(*)::text from public.eventos e where e.tabla in ('fichajes', 'fichaje_correcciones')));
reset role;
select is((select v from k where n = 'of_suyos'), '1', '30. la oficina ve sus propios fichajes, y solo los suyos');
select is((select v from k where n = 'of_eventos'), '0', '31. y en eventos no encuentra ningún rastro de fichajes ni correcciones');
select pg_temp.como('00000000-0000-0000-0000-0000000092a1');
set local role authenticated;
insert into k values ('reuso', pg_temp.intentar($$select public.fn_fichar('00000000-0000-0000-0000-000000092b09', 'ENTRADA')$$));
reset role;
select is((select v from k where n = 'reuso'), 'La clave 00000000-0000-0000-0000-000000092b09 ya se usó con otros datos',
  '32. la clave de un fichaje no la puede reutilizar otra persona');
set local role anon;
select throws_ok('select count(*) from public.fichajes', '42501', null, '33. un usuario sin sesión no accede a los fichajes');
reset role;

select * from finish();
rollback;
