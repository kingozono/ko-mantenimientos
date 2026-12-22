-- Encargo #108 · Edición de datos maestros por administración. Solo datos ficticios (9001, zonas 99).
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000e1'), ('00000000-0000-0000-0000-0000000000e2'),
  ('00000000-0000-0000-0000-0000000000e3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000000e1', 'Administración', 'administracion'),
  ('00000000-0000-0000-0000-0000000000e2', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000000e3', 'Técnico', 'tecnico');

-- Carga «del Excel»: un cliente, dos centros, un plan con un servicio; árbol de zonas 99
create function pg_temp.carga(p_nombre text, p_period smallint, p_notas text, p_pob text default 'Municipio ficticio')
  returns jsonb language sql as $$
  select migracion.fn_cargar_excel(jsonb_build_object(
    'clientes', jsonb_build_array(jsonb_build_object('codigo_erp', '9001', 'nombre', p_nombre)),
    'centros', jsonb_build_array(
      jsonb_build_object('codigo_erp', '9001', 'numero', '01', 'nombre', 'Centro ficticio', 'poblacion', p_pob),
      jsonb_build_object('codigo_erp', '9001', 'numero', '02', 'nombre', 'Centro ficticio dos')),
    'planes', jsonb_build_array(jsonb_build_object('id', '9001-01-01', 'periodicidad_meses', p_period,
                                                  'nivel_detalle', 'SIN_CANTIDAD', 'notas', p_notas)),
    'servicios', jsonb_build_array(jsonb_build_object('clave', 'CONTROL.V|9001-01-01|2026-01-15', 'plan_id', '9001-01-01',
      'tipo', 'MANTENIMIENTO', 'resultado', 'REALIZADO', 'fecha', '2026-01-15', 'fuente', 'CONTROL'))))
$$;
create function pg_temp.zonas(p_nombre text) returns jsonb language sql as $$
  select migracion.fn_cargar_zonas(jsonb_build_object(
    'zonas', jsonb_build_array(
      jsonb_build_object('codigo', '99', 'nombre', 'Provincia ficticia', 'codigo_padre', null, 'nivel', 1),
      jsonb_build_object('codigo', '99.01', 'nombre', p_nombre, 'codigo_padre', '99', 'nivel', 2)),
    'centros', jsonb_build_array(jsonb_build_object('codigo_erp', '9001', 'numero', '01',
                                                   'zona_codigo', '99.01', 'zona_estado', 'PROPUESTA'))))
$$;
create function pg_temp.como(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_uid), true);
$$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;
create function pg_temp.centro(p text) returns text language sql as
  $$ select id::text from public.centros where numero = p $$;
-- Editar un campo dando como «antes» lo que hay ahora
create function pg_temp.editar(p_clave text, p_tabla text, p_id text, p_cambios jsonb) returns text language sql as $$
  select pg_temp.intentar(format('select public.fn_dato_editar(%L, %L, %L, %L, %L)', p_clave, p_tabla, p_id, p_cambios,
    (select jsonb_object_agg(k, (select to_jsonb(t) -> k from public.planes t where t.id = p_id))
       from jsonb_object_keys(p_cambios) k)))
$$;
create temp table r (n text primary key, v text);
grant all on r to authenticated;

select is((pg_temp.carga('Cliente ficticio', 12::smallint, 'Nota del Excel') ->> 'respetados_app')::int, 0,
  '1. primera carga: nada que respetar');
insert into r values ('z1', pg_temp.zonas('Sector ficticio'));
select is((select vencimiento from public.fn_vencimientos(date '2026-06-01') where plan_id = '9001-01-01'),
  date '2027-01-15', '2. vencimiento con periodicidad 12');

-- ===== Oficina y técnico: no editan =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e2');
insert into r values ('of_dir', pg_temp.intentar($$update public.planes set notas = 'oficina' where id = '9001-01-01'$$));
insert into r values ('of_fn', pg_temp.editar('00000000-0000-0000-0000-00000000e201', 'planes', '9001-01-01', '{"notas": "oficina"}'));
select pg_temp.como('00000000-0000-0000-0000-0000000000e3');
insert into r values ('te_fn', pg_temp.intentar($$select public.fn_dato_crear('00000000-0000-0000-0000-00000000e301', 'zonas', '{"codigo": "99.02", "nombre": "x"}')$$));
reset role;
select ok((select v from r where n = 'of_dir') like 'permission denied%', '3. nadie escribe directamente en los datos maestros');
select is((select v from r where n = 'of_fn'), 'Solo administración cambia datos maestros', '4. oficina: no cambia planes');
select is((select v from r where n = 'te_fn'), 'Solo administración da de alta datos maestros', '5. técnico: no da de alta');

-- ===== Administración edita =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
insert into r values ('ad_plan', pg_temp.editar('00000000-0000-0000-0000-00000000e101', 'planes', '9001-01-01',
  '{"periodicidad_meses": 6, "notas": "Nota de la app"}'));
insert into r values ('ad_cli', pg_temp.intentar($$select public.fn_dato_editar('00000000-0000-0000-0000-00000000e102', 'clientes',
  (select id::text from public.clientes where codigo_erp = '9001'), '{"nombre": "Cliente ficticio editado"}', '{"nombre": "Cliente ficticio"}')$$));
insert into r values ('ad_cen', pg_temp.intentar(format($$select public.fn_dato_editar('00000000-0000-0000-0000-00000000e103', 'centros', %L,
  '{"zona_codigo": "99", "zona_estado": "CONFIRMADA"}', '{"zona_codigo": "99.01", "zona_estado": "PROPUESTA"}')$$, pg_temp.centro('01'))));
insert into r values ('ad_zona', pg_temp.intentar($$select public.fn_dato_editar('00000000-0000-0000-0000-00000000e104', 'zonas', '99.01',
  '{"nombre": "Sector editado"}', '{"nombre": "Sector ficticio"}')$$));
insert into r values ('ad_equipo', pg_temp.intentar(format($$select public.fn_dato_crear('00000000-0000-0000-0000-00000000e105', 'equipos',
  '{"centro_id": %s, "modelo": "MODELO-F"}')$$, pg_temp.centro('01'))));
insert into r values ('ad_pe', pg_temp.intentar($$select public.fn_dato_crear('00000000-0000-0000-0000-00000000e106', 'plan_equipos',
  jsonb_build_object('plan_id', '9001-01-01', 'alta_en', '2026-11-30', 'equipo_id', (select id from public.equipos where modelo = 'MODELO-F')))$$));
insert into r values ('ad_subzona', pg_temp.intentar($$select public.fn_dato_crear('00000000-0000-0000-0000-00000000e107', 'zonas',
  '{"codigo": "99.01.07", "nombre": "Subzona ficticia", "codigos_postales": ["99007"]}')$$));
reset role;

select is((select string_agg(n || ': ' || v, '; ') from r where n like 'ad\_%' and v <> 'ok'), null,
  '6. administración: cambia planes, clientes, centros y zonas y da de alta equipos, equipos del plan y zonas');
select is((select periodicidad_meses || ' ' || notas from public.planes where id = '9001-01-01'), '6 Nota de la app',
  '7. el plan queda cambiado');
select is((select vencimiento from public.fn_vencimientos(date '2026-06-01') where plan_id = '9001-01-01'),
  date '2026-07-15', '8. cambiar la periodicidad recalcula el vencimiento (sin tocar servicios)');
select is((select nivel || ' ' || codigo_padre from public.zonas where codigo = '99.01.07'), '3 99.01',
  '9. alta de zona: nivel y padre salen del código');
select is((select datos -> 'campos' -> 'periodicidad_meses' from public.eventos
            where tipo = 'dato_editar' and tabla = 'planes' and registro_id = '9001-01-01'),
          '{"antes": 12, "despues": 6}'::jsonb, '10. evento con valor anterior y nuevo');
select is((select autor::text from public.eventos where clave_operacion = '00000000-0000-0000-0000-00000000e101'),
  '00000000-0000-0000-0000-0000000000e1', '11. el evento lleva el autor');
select is((select count(*)::int from public.eventos where tipo = 'dato_crear' and tabla in ('equipos', 'plan_equipos')), 2,
  '12. las altas quedan en el historial');

-- ===== Reintentos y concurrencia =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
-- A guarda «Nota A»; B guarda «Nota B» encima; llega el reintento de A con su misma clave
insert into r values ('e111', pg_temp.editar('00000000-0000-0000-0000-00000000e111', 'planes', '9001-01-01', '{"notas": "Nota A"}'));
insert into r values ('e112', pg_temp.editar('00000000-0000-0000-0000-00000000e112', 'planes', '9001-01-01', '{"notas": "Nota B"}'));
insert into r values ('reintento', pg_temp.intentar($$select public.fn_dato_editar('00000000-0000-0000-0000-00000000e111', 'planes',
  '9001-01-01', '{"notas": "Nota A"}', '{"notas": "Nota de la app"}')$$));
-- Un guardado nuevo con lo que se vio antes del cambio de B
insert into r values ('viejo', pg_temp.intentar($$select public.fn_dato_editar('00000000-0000-0000-0000-00000000e113', 'planes',
  '9001-01-01', '{"notas": "Nota C"}', '{"notas": "Nota A"}')$$));
insert into r values ('otra_peticion', pg_temp.intentar($$select public.fn_dato_editar('00000000-0000-0000-0000-00000000e111', 'planes',
  '9001-02-05', '{"notas": "Nota A"}', '{"notas": null}')$$));
insert into r values ('clave_id', pg_temp.intentar($$select public.fn_dato_editar('00000000-0000-0000-0000-00000000e114', 'planes',
  '9001-01-01', '{"id": "9001-01-09"}', '{"id": "9001-01-01"}')$$));
insert into r values ('clave_cli', pg_temp.intentar($$select public.fn_dato_editar('00000000-0000-0000-0000-00000000e115', 'clientes',
  (select id::text from public.clientes where codigo_erp = '9001'), '{"codigo_erp": "XXXX"}', '{"codigo_erp": "9001"}')$$));
insert into r values ('plan_ajeno', pg_temp.intentar(format($$select public.fn_dato_crear('00000000-0000-0000-0000-00000000e116', 'planes',
  '{"id": "9001-01-05", "centro_id": %s, "periodicidad_meses": 12}')$$, pg_temp.centro('02'))));
insert into r values ('plan_bueno', pg_temp.intentar(format($$select public.fn_dato_crear('00000000-0000-0000-0000-00000000e117', 'planes',
  '{"id": "9001-02-05", "centro_id": %s, "periodicidad_meses": 12}')$$, pg_temp.centro('02'))));
insert into r values ('borra', pg_temp.intentar($$delete from public.planes where id = '9001-01-01'$$));
reset role;
select is((select v from r where n = 'reintento') || ' / ' || (select notas from public.planes where id = '9001-01-01'),
  'ok / Nota B', '13. el reintento con la misma clave no pisa una edición posterior');
select is((select v from r where n = 'viejo'), 'Otra persona ha cambiado este dato desde que lo abriste: vuelve a cargarlo',
  '14. guardar sobre un valor que ya cambió: se rechaza');
select is((select v from r where n = 'otra_peticion'), 'La clave 00000000-0000-0000-0000-00000000e111 ya se usó con otros datos',
  '14b. la misma clave con otra petición se rechaza (no devuelve un éxito falso)');
select ok((select v from r where n = 'clave_id') like 'Campos no permitidos en planes: id%', '15. el ID del plan no se cambia');
select ok((select v from r where n = 'clave_cli') like 'Campos no permitidos en clientes: codigo_erp%', '16. el código ERP no se cambia');
select ok((select v from r where n = 'plan_ajeno') like 'El plan 9001-01-05 no corresponde a su centro%',
  '17. no se da de alta un plan con el ID de otro centro');
select is((select v from r where n = 'plan_bueno'), 'ok', '18. alta de un plan en su centro');
select ok((select v from r where n = 'borra') like 'permission denied%', '19. nadie borra: solo baja lógica');

-- ===== Bajas =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
insert into r values ('e122', public.fn_dato_editar('00000000-0000-0000-0000-00000000e122', 'plan_equipos',
  (select id::text from public.plan_equipos), '{"baja_en": "2026-12-01"}', '{"baja_en": null}'));
-- Desde el 21/12 (baja de equipos con motivo, R7 aprobado por administración), un equipo se da de baja con
-- fn_equipo_baja, no con la edición genérica (ver 095).
insert into r values ('e121', public.fn_equipo_baja('00000000-0000-0000-0000-00000000e121',
  (select id from public.equipos where modelo = 'MODELO-F'), 'RECICLAJE')::text);
reset role;
select ok((select baja_en is not null from public.equipos where modelo = 'MODELO-F'), '20. dar de baja un equipo pone la fecha');
select is((select datos -> 'campos' -> 'baja_en' from public.eventos where clave_operacion = '00000000-0000-0000-0000-00000000e122'),
  '{"antes": null, "despues": "2026-12-01"}'::jsonb, '21. la baja de un equipo del plan queda en el historial');

-- ===== Propuestas de corrección =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e2');
insert into r values ('prop', pg_temp.intentar(format($$select public.fn_correccion_proponer('00000000-0000-0000-0000-00000000e231', %s, 'telefono', '000 000 001')$$, pg_temp.centro('01'))));
insert into r values ('tel_tras_prop', (select coalesce(telefono, '-') from public.centros where numero = '01'));
insert into r values ('prop2', pg_temp.intentar(format($$select public.fn_correccion_proponer('00000000-0000-0000-0000-00000000e232', %s, 'direccion', 'Calle Propuesta 2')$$, pg_temp.centro('02'))));
insert into r values ('prop3', pg_temp.intentar(format($$select public.fn_correccion_proponer('00000000-0000-0000-0000-00000000e236', %s, 'poblacion', 'Municipio ficticio')$$, pg_temp.centro('01'))));
insert into r values ('of_decide', pg_temp.intentar($$select public.fn_correccion_decidir('00000000-0000-0000-0000-00000000e233',
  (select max(id) from public.correcciones_centro where estado = 'PROPUESTA'), true)$$));
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
insert into r values ('acepta', pg_temp.intentar($$select public.fn_correccion_decidir('00000000-0000-0000-0000-00000000e234',
  (select id from public.correcciones_centro where campo = 'telefono' and estado = 'PROPUESTA'), true)$$));
insert into r values ('acepta_igual', pg_temp.intentar($$select public.fn_correccion_decidir('00000000-0000-0000-0000-00000000e237',
  (select id from public.correcciones_centro where campo = 'poblacion' and estado = 'PROPUESTA'), true)$$));
insert into r values ('rechaza', pg_temp.intentar($$select public.fn_correccion_decidir('00000000-0000-0000-0000-00000000e235',
  (select id from public.correcciones_centro where campo = 'direccion' and estado = 'PROPUESTA'), false)$$));
reset role;
select is((select v from r where n = 'prop') || ' ' || (select v from r where n = 'tel_tras_prop'), 'ok -',
  '22. oficina propone una corrección sin cambiar el centro');
select is((select v from r where n = 'of_decide'), 'Solo administración acepta o rechaza correcciones',
  '23. oficina no decide sus propuestas');
select is((select telefono from public.centros where numero = '01') || ' / ' ||
          (select procedencia || ' ' || estado from public.correcciones_centro where campo = 'telefono' and estado = 'VIGENTE'),
  '000 000 001 / MANUAL VIGENTE', '24. aceptada: se aplica al centro y queda vigente con historial');
select is((select string_agg(estado, ',' order by id) from public.correcciones_centro where autor = '00000000-0000-0000-0000-0000000000e2'),
  'ACEPTADA,RECHAZADA,ACEPTADA', '25. las propuestas quedan aceptadas y rechazada');
select is((select procedencia || ' ' || (autor is not null)::text from public.correcciones_centro where campo = 'poblacion' and estado = 'VIGENTE'),
  'MANUAL true', '25b. aceptar un valor que el centro ya tenía deja igualmente la confirmación vigente');
select is((select coalesce(direccion, '-') from public.centros where numero = '02'), '-', '26. rechazada: el centro no cambia');

-- ===== Recarga del Excel: gana la app =====
select is((pg_temp.carga('Cliente ficticio', 12::smallint, 'Nota del Excel') ->> 'respetados_app')::int, 3,
  '27. recarga: respeta 3 campos cambiados en la app (nombre, periodicidad, notas)');
select is((select nombre from public.clientes where codigo_erp = '9001') || ' / ' ||
          (select periodicidad_meses || ' ' || notas from public.planes where id = '9001-01-01'),
  'Cliente ficticio editado / 6 Nota B', '28. los valores de la app se conservan');
select is((pg_temp.carga('Cliente ficticio', 12::smallint, 'Nota del Excel') -> 'planes'),
  '{"nuevos": 0, "actualizados": 0}'::jsonb, '29. una fila sin otros cambios no cuenta como actualizada');
select is((select telefono from public.centros where numero = '01'), '000 000 001',
  '30. la corrección aceptada tampoco se pisa');
select is((pg_temp.carga('Cliente ficticio', 12::smallint, 'Nota del Excel', 'Otro municipio') -> 'correcciones' ->> 'respetadas_app')::int >= 1, true,
  '30b. recarga con otra población: la recarga respeta la corrección');
select is((select poblacion from public.centros where numero = '01'), 'Municipio ficticio',
  '30c. la población confirmada al aceptar no se pisa');
select is((pg_temp.zonas('Sector ficticio') ->> 'respetados_app')::int, 3,
  '31. recarga de zonas: respeta nombre de zona, zona y estado de zona del centro');
select is((select nombre from public.zonas where codigo = '99.01') || ' / ' ||
          (select zona_codigo || ' ' || zona_estado from public.centros where numero = '01'),
  'Sector editado / 99 CONFIRMADA', '32. zonas y zona del centro, como en la app');

select * from finish();
rollback;
