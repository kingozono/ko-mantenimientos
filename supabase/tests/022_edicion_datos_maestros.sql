-- Encargo #108 · Edición de datos maestros por administración. Solo datos ficticios (9001, zonas 99).
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000e1'), ('00000000-0000-0000-0000-0000000000e2'),
  ('00000000-0000-0000-0000-0000000000e3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000000e1', 'Administración', 'administracion'),
  ('00000000-0000-0000-0000-0000000000e2', 'Oficina', 'oficina'),
  ('00000000-0000-0000-0000-0000000000e3', 'Técnico', 'tecnico');

-- Carga «del Excel»: un cliente, un centro, un plan con un servicio; árbol de zonas 99
create function pg_temp.carga(p_nombre text, p_period smallint, p_notas text) returns jsonb language sql as $$
  select migracion.fn_cargar_excel(jsonb_build_object(
    'clientes', jsonb_build_array(jsonb_build_object('codigo_erp', '9001', 'nombre', p_nombre)),
    'centros', jsonb_build_array(jsonb_build_object('codigo_erp', '9001', 'numero', '01', 'nombre', 'Centro ficticio',
                                                   'poblacion', 'Municipio ficticio')),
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
create temp table r (n text primary key, v text);
grant all on r to authenticated;
grant execute on function pg_temp.intentar(text) to authenticated;

select is((pg_temp.carga('Cliente ficticio', 12::smallint, 'Nota del Excel') ->> 'respetados_app')::int, 0,
  '1. primera carga: nada que respetar');
select pg_temp.zonas('Sector ficticio');
select is((select vencimiento from public.fn_vencimientos(date '2026-06-01') where plan_id = '9001-01-01'),
  date '2027-01-15', '2. vencimiento con periodicidad 12');

-- ===== Oficina y técnico: solo lectura =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e2');
insert into r values ('of_plan', pg_temp.intentar($$update public.planes set notas = 'oficina' where id = '9001-01-01'$$));
insert into r values ('of_alta', pg_temp.intentar($$insert into public.zonas (codigo, nombre, codigo_padre, nivel) values ('99.02', 'x', '99', 2)$$));
select pg_temp.como('00000000-0000-0000-0000-0000000000e3');
insert into r values ('te_cli', pg_temp.intentar($$update public.clientes set nombre = 'técnico' where codigo_erp = '9001'$$));
reset role;
select is((select notas from public.planes where id = '9001-01-01'), 'Nota del Excel', '3. oficina: no cambia planes');
select ok((select v from r where n = 'of_alta') like '%row-level security%', '4. oficina: no da de alta zonas');
select is((select nombre from public.clientes where codigo_erp = '9001'), 'Cliente ficticio', '5. técnico: no cambia clientes');

-- ===== Administración edita =====
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
insert into r values ('ad_plan', pg_temp.intentar($$update public.planes set periodicidad_meses = 6, notas = 'Nota de la app' where id = '9001-01-01'$$));
insert into r values ('ad_cli', pg_temp.intentar($$update public.clientes set nombre = 'Cliente ficticio editado' where codigo_erp = '9001'$$));
insert into r values ('ad_cen', pg_temp.intentar($$update public.centros set zona_codigo = '99', zona_estado = 'CONFIRMADA' where numero = '01'$$));
insert into r values ('ad_zona', pg_temp.intentar($$update public.zonas set nombre = 'Sector editado', codigos_postales = array['99001'] where codigo = '99.01'$$));
insert into r values ('ad_equipo', pg_temp.intentar($$insert into public.equipos (centro_id, modelo) select id, 'MODELO-F' from public.centros where numero = '01'$$));
insert into r values ('ad_igual', pg_temp.intentar($$update public.clientes set nombre = 'Cliente ficticio editado' where codigo_erp = '9001'$$));
insert into r values ('ad_clave', pg_temp.intentar($$update public.planes set id = '9001-01-09' where id = '9001-01-01'$$));
insert into r values ('ad_codigo', pg_temp.intentar($$update public.clientes set codigo_erp = '9009' where codigo_erp = '9001'$$));
insert into r values ('ad_borra', pg_temp.intentar($$delete from public.planes where id = '9001-01-01'$$));
reset role;

select is((select v from r where n like 'ad\_%' and n not in ('ad_clave', 'ad_codigo', 'ad_borra') and v <> 'ok'), null,
  '6. administración: cambia planes, clientes, centros y zonas y da de alta equipos');
select is((select periodicidad_meses || ' ' || notas from public.planes where id = '9001-01-01'), '6 Nota de la app',
  '7. el plan queda cambiado');
select is((select vencimiento from public.fn_vencimientos(date '2026-06-01') where plan_id = '9001-01-01'),
  date '2026-07-15', '8. cambiar la periodicidad recalcula el vencimiento (sin tocar servicios)');
select ok((select v from r where n = 'ad_clave') like 'No se puede cambiar id%', '9. el ID del plan no se cambia');
select ok((select v from r where n = 'ad_codigo') like 'No se puede cambiar codigo_erp%', '10. el código ERP no se cambia');
select ok((select v from r where n = 'ad_borra') like 'permission denied%', '11. nadie borra: solo baja lógica');

-- Historial
select is((select datos -> 'campos' -> 'periodicidad_meses' from public.eventos
            where tipo = 'DATO_EDITADO' and tabla = 'planes' and registro_id = '9001-01-01'),
          '{"antes": 12, "despues": 6}'::jsonb, '12. evento con valor anterior y nuevo');
select is((select autor::text || ' ' || origen from public.eventos where tipo = 'DATO_EDITADO' and tabla = 'planes'),
  '00000000-0000-0000-0000-0000000000e1 OFICINA', '13. el evento lleva el autor');
select is((select count(*)::int from public.eventos where tipo = 'DATO_EDITADO' and tabla = 'clientes'), 1,
  '14. guardar sin cambios no crea evento');
select is((select count(*)::int from public.eventos where tipo = 'DATO_CREADO' and tabla = 'equipos'), 1,
  '15. el alta de un equipo queda en el historial');

-- Baja lógica
set local role authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000000e1');
update public.equipos set activo = false where modelo = 'MODELO-F';
reset role;
select ok((select baja_en is not null from public.equipos where modelo = 'MODELO-F'), '16. dar de baja pone la fecha de baja');

-- ===== Recarga del Excel: gana la app =====
select is((pg_temp.carga('Cliente ficticio', 12::smallint, 'Nota del Excel') ->> 'respetados_app')::int, 3,
  '17. recarga: respeta 3 campos cambiados en la app (nombre, periodicidad, notas)');
select is((select nombre from public.clientes where codigo_erp = '9001') || ' / ' ||
          (select periodicidad_meses || ' ' || notas from public.planes where id = '9001-01-01'),
  'Cliente ficticio editado / 6 Nota de la app', '18. los valores de la app se conservan');
select is((pg_temp.carga('Cliente ficticio', 12::smallint, 'Nota del Excel') -> 'planes'),
  '{"nuevos": 0, "actualizados": 0}'::jsonb, '19. una fila sin otros cambios no cuenta como actualizada');
select is((pg_temp.carga('Cliente ficticio', 12::smallint, 'Nota del Excel') -> 'centros'),
  '{"nuevos": 0, "actualizados": 0}'::jsonb, '20. el centro no se toca');
select is((pg_temp.zonas('Sector ficticio') ->> 'respetados_app')::int, 3,
  '21. recarga de zonas: respeta nombre de zona, zona y estado de zona del centro');
select is((select nombre from public.zonas where codigo = '99.01') || ' / ' ||
          (select zona_codigo || ' ' || zona_estado from public.centros where numero = '01'),
  'Sector editado / 99 CONFIRMADA', '22. zonas y zona del centro, como en la app');

select * from finish();
rollback;
