-- Permisos de ejecución: lo que usa la app lo puede ejecutar `authenticated`,
-- incluidas las funciones auxiliares que llaman las operaciones; `anon`, nada.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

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
-- Familias y grupos de artículos (24/12/2026): normalizar, buscar y los tres disparadores.
insert into internas values ('fn_catalogo_normalizar'), ('fn_familia_buscar'), ('fn_familia_sin_ciclos'), ('fn_articulo_familia_copia'),
  ('fn_familia_refrescar_copia'), ('fn_grupo_buscar');
-- #545 (coberturas y piezas cambiadas): quién puede anotar piezas (la usan marcar, quitar y opciones) y el disparador
-- que congela la cobertura al abrir un trabajo.
insert into internas values ('fn_trabajo_piezas_acceso'), ('fn_trabajo_fijar_cobertura');
-- #545 (P1 de Codex, 21/12): disparador que pasa las piezas a la fila nueva al rectificar.
insert into internas values ('fn_rectificacion_piezas');
-- Ciclo anclado (21/12): disparador que anota los cambios de periodicidad del plan con su fecha.
insert into internas values ('fn_plan_periodicidad_registrar');
-- Baja de equipos (21/12): la regla del trabajo pendiente (la usan fn_equipo_baja y fn_equipo_baja_comprobar) y el
-- disparador que limpia los datos de la baja al volver a activo.
insert into internas values ('fn_equipo_baja_bloqueos'), ('fn_equipo_baja_limpiar');
-- Check del técnico (24/12): poner y copiar comparten la escritura; registrar solo la llama fn_trabajo_equipo_terminar; y el disparador al rectificar.
insert into internas values ('fn_modelo_check_json'), ('fn_modelo_check_poner'), ('fn_trabajo_check_motivo'), ('fn_trabajo_check_registrar'), ('fn_rectificacion_check');
-- Baja del centro y «Reclama» (28/12): los tres disparadores y lo que quita la marca.
insert into internas values ('fn_centro_baja_planes'), ('fn_plan_alta_quita_marca'), ('fn_plan_reclama_atender'), ('fn_trabajo_cerrado_reclama');
-- Trabajos del técnico y préstamos (01/01/2027): dos disparadores y la comprobación de la fecha.
insert into internas values ('fn_trabajo_marcar_por_confirmar'), ('fn_pedidos_ficheros_confirmados'), ('fn_fecha_visita_valida');
-- Cierre automático de avisos (01/01/2027): ayudas internas y disparadores.
insert into internas values ('fn_fila_vigente'), ('fn_trabajo_cadena'), ('fn_fila_devuelta'), ('fn_avisos_atender_origen'), ('fn_trabajo_todo_devuelto'), ('fn_aviso_lo_atiende'), ('fn_aviso_enganchar'), ('fn_avisos_atender'), ('fn_aviso_buscar_trabajo'),
  ('fn_trabajo_recoge_avisos'), ('fn_trabajo_equipos_avisos'), ('fn_trabajo_estado_avisos');
-- Cierres con registro (01/01/2027): el disparador del estado de la salida y la huella de una clave repetida.
insert into internas values ('fn_salida_estado_directo'), ('fn_evento_misma_peticion');
-- Encargo 2A (21/12): criterio de custodia, disparador de la guarda y traslado de una fila (los usan las operaciones).
insert into internas values ('fn_te_custodia'), ('fn_trabajo_equipos_guarda_custodia'), ('fn_trabajo_traslado_fila'), ('fn_equipo_baja_en_taller');
-- Parada resuelta sola (22/12): la función común y sus disparadores (no se ejecutan a mano).
insert into internas values ('fn_paradas_resolver'), ('fn_parada_resuelta_fija'), ('fn_trabajos_resolver_paradas'),
  ('fn_trabajo_equipos_resolver_paradas'), ('fn_paradas_resolver_al_enlazar');
-- Borrador de fechas de los planes (23/12): quién puede (la usan todas sus funciones) y el bloqueo de un borrador abierto.
insert into internas values ('fn_planes_borrador_quien'), ('fn_planes_borrador_abierto');
-- Tipos de servicio (24/12): disparador que pone «Dónde se hace» según el tipo, y el nombre normalizado.
insert into internas values ('fn_plan_tipo_servicio'), ('fn_tipo_servicio_normalizar');
-- Coberturas con parámetros (24/12): la regla y sus ayudas, y los disparadores que la mantienen al día.
insert into internas values ('fn_pedido_linea_modelo');
insert into internas values ('fn_pedido_linea_partida'), ('fn_modelo_nombre_anterior');
insert into internas values ('fn_coberturas_calculo'), ('fn_modelo_cobertura_huella'), ('fn_modelo_cobertura_vigente'), ('fn_modelo_cobertura_sellar'),
  ('fn_coberturas_refrescar'), ('fn_coberturas_al_cambiar_familia'), ('fn_cobertura_json'), ('fn_plan_cobertura_activa'), ('fn_trabajo_fijar_viajes');
-- Tarifa SAT (24/12): la tarifa en una fecha, la fecha de hoy y la lectura del borrador con precio (la usan las demás).
insert into internas values ('fn_tarifa_en'), ('fn_hoy_madrid'), ('fn_pedido_borrador_leer');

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

-- Ciclo anclado (21/12/2026): el cálculo del vencimiento respeta los permisos de quien consulta, como fn_vencimientos;
-- solo la decisión de administración (que comprueba el rol) y la lectura de los ajustes son security definer.
select is(
  (select string_agg(p.proname, ', ' order by p.proname)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and p.proname in ('fn_vencimientos', 'fn_ciclo_ajustes', 'fn_plan_ciclo_decidir')),
  'fn_ciclo_ajustes, fn_plan_ciclo_decidir', '4. ciclo anclado: solo la decisión y la lectura de ajustes son security definer');

select * from finish();
rollback;
