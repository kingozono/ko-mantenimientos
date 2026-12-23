-- Permisos de ejecución: lo que usa la app lo puede ejecutar `authenticated`,
-- incluidas las funciones auxiliares que llaman las operaciones; `anon`, nada.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

-- Internas: solo las llaman las funciones de negocio (#17). Disparadores: no se ejecutan a mano.
create temp table internas (nombre text);
insert into internas values ('fn_equipo_normalizar'), ('fn_equipos_bloquear'), ('fn_equipo_modelo'),
  ('fn_equipos_validar_identidad'), ('fn_equipo_revision_sin_identidad');
insert into internas values ('fn_equipo_colocar_en_centro');
insert into internas values ('fn_equipo_exigir_intervencion');
-- #297: disparador de la visita cancelada y ayudas internas de los cambios de ruta.
insert into internas values ('fn_parada_cancelada_fija'), ('fn_parada_para_cambiar'), ('fn_parada_iniciada'), ('fn_evento_enlazar_parada');
-- #282: disparador de la pegatina del taller (no se ejecuta a mano).
insert into internas values ('fn_equipo_pegatina_unica');
-- BD-16: disparador de la custodia de los equipos recibidos (no se ejecuta a mano).
insert into internas values ('fn_trabajo_equipos_custodia');
insert into internas values ('fn_evento_existente'), ('fn_evento_registrar'), ('fn_trabajo_abierto'), ('fn_autor_rol'),
  ('fn_movil_ejecutar'), ('fn_movil_trabajo'), ('fn_movil_conflicto'), ('fn_trabajo_equipo_vigente'),
  ('fn_sellar_autor'), ('fn_autoria_inmutable'), ('fn_trabajo_asignar_tecnico'), ('fn_trabajo_sellar_anulacion'), ('fn_centro_registrar_correccion'),
  ('fn_dato_baja'), ('fn_dato_columnas'), ('fn_plan_centro_coherente'), ('fn_dato_reintento'),
  -- Solo del servidor (service_role): la función ruta-optimizar consume la cuota de Google (#47)
  ('fn_ruta_cuota_consumir');

insert into internas values ('fn_plan_exigir_activo'), ('fn_parada_exigir_plan_activo');
insert into internas values ('fn_tecnico_activo_o_nulo'), ('fn_tecnico_previsto'), ('fn_trabajo_poner_elegido');   -- #306
-- #358 (auditoría P0-04): la valida fn_movil_enviar, no se ejecuta a mano.
insert into internas values ('fn_recogida_seleccion_valida');
-- #361 (auditoría P0-03): disparador del registro de pegatinas.
insert into internas values ('fn_equipo_pegatina_registrar');
-- #359 (auditoría P0-05): procedencia de la recogida de cada fila, la usa el cierre.
insert into internas values ('fn_recogida_fila_de_salida');
-- Transportes: ayudas internas de las operaciones de transporte (las llaman fn_transporte_*; no se ejecutan a mano).
insert into internas values ('fn_transporte_rol'), ('fn_transporte_misma_peticion'), ('fn_transporte_origen_entrada');
-- #358 seguimiento: disparadores de la procedencia de las identificaciones.
insert into internas values ('fn_trabajo_equipos_origen_marcar'), ('fn_trabajo_equipos_origen_poner');
-- Tipos de trabajo (BD-13): disparador de las reglas por tipo (plan y centro); no se ejecuta a mano.
insert into internas values ('fn_trabajo_reglas_tipo');
-- #541: disparador que impide cambiar o borrar un fichaje.
insert into internas values ('fn_fichajes_inalterables');
-- #545: comprobación común de una fila de artículo; la llaman el importador y el alta a mano.
insert into internas values ('fn_articulo_fila');
-- #545 (coberturas y piezas cambiadas): quién puede anotar piezas (la usan marcar, quitar y opciones) y el disparador
-- que congela la cobertura al abrir un trabajo.
insert into internas values ('fn_trabajo_piezas_acceso'), ('fn_trabajo_fijar_cobertura');
-- #545 (P1 de Codex, 21/12): disparador que pasa las piezas a la fila nueva al rectificar.
insert into internas values ('fn_rectificacion_piezas');
-- Baja de equipos (21/12): la regla del trabajo pendiente (la usan fn_equipo_baja y fn_equipo_baja_comprobar) y el
-- disparador que limpia los datos de la baja al volver a activo.
insert into internas values ('fn_equipo_baja_bloqueos'), ('fn_equipo_baja_limpiar');
-- Expediente SAT (22/12): ayudas internas de las funciones fn_expediente_* y disparador que guarda trabajos.expediente_id.
insert into internas values ('fn_expediente_quien'), ('fn_expediente_vivo'), ('fn_expediente_equipo_insertar'),
  ('fn_expediente_insertar'), ('fn_expediente_enlazar_interno'), ('fn_trabajos_expediente_guarda');
-- P1 del dictamen sobre 756fc85: negativa única del técnico y disparador diferido «ningún trabajo abierto en un expediente cerrado».
insert into internas values ('fn_expediente_del_tecnico'), ('fn_trabajos_expediente_cerrado');

select is(
  (select count(*)::int
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'fn\_%'
     and p.proname not in (select nombre from internas)
     and not has_function_privilege('authenticated', p.oid, 'execute')),
  0, '1. authenticated puede ejecutar todas las funciones de negocio');

select is(
  (select count(*)::int
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in (select nombre from internas)
     and p.proname not in ('fn_sellar_autor', 'fn_autoria_inmutable', 'fn_trabajo_asignar_tecnico')
     and has_function_privilege('authenticated', p.oid, 'execute')),
  0, '3. authenticated no ejecuta las funciones internas');

select is(
  (select count(*)::int
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'fn\_%'
     and has_function_privilege('anon', p.oid, 'execute')),
  0, '2. anon no puede ejecutar ninguna función fn_ de public');

select * from finish();
rollback;
