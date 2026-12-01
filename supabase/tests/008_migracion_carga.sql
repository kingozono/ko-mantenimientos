-- Encargo #18 · Carga desde el Excel: idempotencia, anulación y permisos.
-- Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Carga ficticia como la que arma migracion/cargar_excel.py
create temp table carga (n int primary key, datos jsonb) on commit drop;
insert into carga values (1, $j${
  "clientes": [{"codigo_erp": "9001", "nombre": "Cliente ficticio", "nombre_comercial": null}],
  "centros": [
    {"codigo_erp": "9001", "numero": "01", "nombre": "Centro ficticio 01", "direccion": "Calle Ficticia 1",
     "codigo_postal": "00001", "poblacion": "Municipio ficticio", "telefono": null, "contacto": null},
    {"codigo_erp": "9001", "numero": "02", "nombre": "Centro ficticio 02", "direccion": null,
     "codigo_postal": null, "poblacion": null, "telefono": null, "contacto": null}
  ],
  "planes": [
    {"id": "9001-01-01", "periodicidad_meses": 12, "nivel_periodicidad": "CONFIRMADO", "situacion": "ACTIVO",
     "reclama": false, "validado": true, "fecha_programada": null, "nivel_detalle": "CANTIDAD",
     "cantidad_prevista": 2, "descripcion_equipos": "Generador ficticio", "donde_se_hace": "TALLER", "notas": null},
    {"id": "9001-02-01", "periodicidad_meses": 6, "nivel_periodicidad": "ESTIMADO", "situacion": "ACTIVO",
     "reclama": true, "validado": false, "fecha_programada": "2026-11-20", "nivel_detalle": "SIN_CANTIDAD",
     "cantidad_prevista": null, "descripcion_equipos": null, "donde_se_hace": "CENTRO", "notas": null}
  ],
  "servicios": [
    {"clave": "CONTROL.V|9001-01-01|2025-12-15", "plan_id": "9001-01-01", "tipo": "MANTENIMIENTO",
     "resultado": "REALIZADO", "fecha": "2025-12-15", "periodicidad_confirmada": null, "notas": "V", "fuente": "CONTROL"},
    {"clave": "REGISTRO|9001-02-01|a|#1", "plan_id": "9001-02-01", "tipo": "MANTENIMIENTO",
     "resultado": "PARCIAL", "fecha": "2026-11-21", "periodicidad_confirmada": null, "notas": null, "fuente": "REGISTRO"},
    {"clave": "REGISTRO|9001-02-01|b|#1", "plan_id": "9001-02-01", "tipo": "REPARACION",
     "resultado": "REALIZADO", "fecha": "2026-05-01", "periodicidad_confirmada": null, "notas": null, "fuente": "REGISTRO"}
  ]
}$j$);

-- 1–4. Primera carga
select is(migracion.fn_cargar_excel((select datos from carga where n = 1)),
  '{"clientes": {"nuevos": 1, "actualizados": 0}, "centros": {"nuevos": 2, "actualizados": 0},
    "planes": {"nuevos": 2, "actualizados": 0},
    "servicios": {"nuevos": 3, "sin_cambios": 0, "reactivados": 0, "anulados": 0},
    "correcciones": {"nuevas": 0, "sustituidas": 0, "respetadas_app": 0}, "respetados_app": 0}'::jsonb,
  '1. primera carga: 1 cliente, 2 centros, 2 planes, 3 servicios');
select is((select count(*)::int from public.servicios where origen = 'MIGRACION'), 3,
  '2. los servicios se crean con origen MIGRACION');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-01'),
  date '2026-12-15', '3. el último servicio vigente de CONTROL renueva: vence 15/12/2026');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-02-01'),
  'PARCIAL — COMPLETAR', '4. el PARCIAL de REGISTRO cuenta para el estado con fecha programada');

-- 5–7. Repetir la misma carga no cambia nada
select is(migracion.fn_cargar_excel((select datos from carga where n = 1)),
  '{"clientes": {"nuevos": 0, "actualizados": 0}, "centros": {"nuevos": 0, "actualizados": 0},
    "planes": {"nuevos": 0, "actualizados": 0},
    "servicios": {"nuevos": 0, "sin_cambios": 3, "reactivados": 0, "anulados": 0},
    "correcciones": {"nuevas": 0, "sustituidas": 0, "respetadas_app": 0}, "respetados_app": 0}'::jsonb,
  '5. repetir la carga: nada nuevo ni actualizado');
select is((select count(*)::int from public.servicios), 3, '6. repetir no duplica servicios');
select is((select count(*)::int from public.eventos), 3, '7. repetir no añade eventos');

-- Un servicio de la app en el mismo plan: la migración nunca lo toca
insert into public.servicios (plan_id, tipo, resultado, fecha, origen)
values ('9001-01-01', 'MANTENIMIENTO', 'NO REALIZADO', date '2026-11-25', 'APP');

-- 8–13. El Excel cambia: nuevo último servicio en 9001-01-01, sale una fila de REGISTRO,
-- cambia la periodicidad de un plan y el nombre de un centro
insert into carga select 2, jsonb_set(jsonb_set(jsonb_set(jsonb_set(datos,
  '{servicios}', (datos -> 'servicios') - 2 - 0 || $j$[
    {"clave": "CONTROL.V|9001-01-01|2026-01-10", "plan_id": "9001-01-01", "tipo": "MANTENIMIENTO",
     "resultado": "REALIZADO", "fecha": "2026-01-10", "periodicidad_confirmada": null, "notas": "V", "fuente": "CONTROL"}
  ]$j$::jsonb),
  '{planes,1,periodicidad_meses}', '12'),
  '{centros,1,nombre}', '"Centro ficticio 02 bis"'),
  '{clientes,0,nombre_comercial}', '"Comercial ficticio"')
from carga where n = 1;

select is(migracion.fn_cargar_excel((select datos from carga where n = 2)),
  '{"clientes": {"nuevos": 0, "actualizados": 1}, "centros": {"nuevos": 0, "actualizados": 1},
    "planes": {"nuevos": 0, "actualizados": 1},
    "servicios": {"nuevos": 1, "sin_cambios": 1, "reactivados": 0, "anulados": 2},
    "correcciones": {"nuevas": 0, "sustituidas": 0, "respetadas_app": 0}, "respetados_app": 0}'::jsonb,
  '8. carga con cambios: actualiza lo cambiado, crea 1 servicio y anula 2');
select is((select count(*)::int from public.servicios where anulado), 2,
  '9. lo que ya no está en el Excel queda anulado (baja lógica), no borrado');
select is((select count(*)::int from public.servicios), 5, '10. no se borra ningún servicio');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-01'),
  date '2027-01-10', '11. el nuevo último servicio vigente manda: vence 10/01/2027');
select ok((select not anulado from public.servicios where origen = 'APP'),
  '12. el servicio de la app no se anula');
select is((select count(*)::int from public.eventos where tipo = 'MIGRACION_SERVICIO_ANULADO'), 2,
  '13. cada anulación deja su evento');

-- 14–15. Volver a la carga original: lo anulado se reactiva, lo nuevo se anula
select is(migracion.fn_cargar_excel((select datos from carga where n = 1)) -> 'servicios',
  '{"nuevos": 0, "sin_cambios": 1, "reactivados": 2, "anulados": 1}'::jsonb,
  '14. si una fila vuelve al Excel, su servicio se reactiva (no se duplica)');
select is((select count(*)::int from public.servicios where not anulado and origen = 'MIGRACION'), 3,
  '15. quedan vigentes los mismos 3 servicios migrados');

-- 16. Un plan que no viene en la carga no se toca (aunque se cargara antes)
insert into carga select 3, jsonb_set(jsonb_set(datos,
  '{planes}', (datos -> 'planes') || $j$[{"id": "9001-01-09", "periodicidad_meses": 12}]$j$::jsonb),
  '{servicios}', (datos -> 'servicios') || $j$[
    {"clave": "CONTROL.V|9001-01-09|2026-02-01", "plan_id": "9001-01-09", "tipo": "MANTENIMIENTO",
     "resultado": "REALIZADO", "fecha": "2026-02-01", "periodicidad_confirmada": null, "notas": "V", "fuente": "CONTROL"}
  ]$j$::jsonb)
from carga where n = 1;
select migracion.fn_cargar_excel((select datos from carga where n = 3));
select migracion.fn_cargar_excel((select datos from carga where n = 1));
select ok((select not anulado from public.servicios where plan_id = '9001-01-09'),
  '16. los servicios de planes que no vienen en la carga no se tocan');

-- 17–19. Cargas incorrectas se rechazan enteras
select throws_ok($$select migracion.fn_cargar_excel('{"planes": []}'::jsonb)$$,
  'La carga no trae planes: no se hace nada', '17. una carga sin planes se rechaza');
select throws_ok(
  $$select migracion.fn_cargar_excel(jsonb_set((select datos from carga where n = 1), '{planes,1,id}', '"9001-01-01"'))$$,
  'Hay planes repetidos en la carga', '18. planes repetidos se rechazan');
select throws_ok(
  $$select migracion.fn_cargar_excel(jsonb_set(jsonb_set((select datos from carga where n = 1),
      '{planes,1,id}', '"9001-07-01"'), '{servicios}', '[]'))$$,
  'Hay planes cuyo centro (cccc-cc) no existe', '19. un plan cuyo centro no existe se rechaza');

-- 20–22. Sin acceso desde la API
select ok(not has_function_privilege('anon', 'migracion.fn_cargar_excel(jsonb)', 'execute'),
  '20. anon no puede ejecutar la carga');
select ok(not has_function_privilege('authenticated', 'migracion.fn_cargar_excel(jsonb)', 'execute'),
  '21. authenticated no puede ejecutar la carga');
select ok(not has_schema_privilege('authenticated', 'migracion', 'usage')
          and not has_schema_privilege('anon', 'migracion', 'usage'),
  '22. ni anon ni authenticated usan el esquema migracion');

select * from finish();
rollback;
