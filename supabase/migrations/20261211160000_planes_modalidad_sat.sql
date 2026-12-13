-- KO-MTO · Encargo #325 · «Tipo de SAT» del plan: modalidad habitual o preferida, una de las cinco acordadas el
-- 11/12/2026. Códigos internos (la app muestra los nombres comerciales):
--   RUTA_CENTRO  SAT Ruta Centro — el técnico va y lo hace en las instalaciones del cliente.
--   RUTA_TALLER  SAT Ruta Taller — King-Ozono recoge, lo trabaja en taller y lo devuelve.
--   MENSAJERIA   SAT Mensajería — recogida y devolución por agencia; trabajo en taller.
--   TALLER       SAT Taller — el cliente lo trae y lo retira del taller de King-Ozono.
--   REMOTO       SAT Remoto — asistencia a distancia.
-- Nulo = «Sin definir»: los planes existentes quedan así; no se clasifica nada por suposición.
-- Es solo la modalidad habitual del plan: no cambia trabajos (ni los anteriores ni los nuevos), «Dónde se hace»,
-- periodicidad, cobertura ni facturación. La edita solo administración, por fn_dato_editar (con evento: autor,
-- fecha, antes y después). El técnico la puede leer como el resto del plan. Repositorio público: sin datos.

alter table public.planes
  add column modalidad_sat text,
  add constraint planes_modalidad_sat_valida
    check (modalidad_sat in ('RUTA_CENTRO', 'RUTA_TALLER', 'MENSAJERIA', 'TALLER', 'REMOTO'));
comment on column public.planes.modalidad_sat is
  'Tipo de SAT habitual del plan (#325): RUTA_CENTRO, RUTA_TALLER, MENSAJERIA, TALLER o REMOTO. Nulo = sin definir.';

-- Datos maestros: administración la puede poner o cambiar al editar el plan (y, opcional, en el alta).
do $$
declare
  v_def text := pg_get_functiondef('public.fn_dato_columnas(text,boolean)'::regprocedure);
  v_ancla constant text := '''descripcion_equipos'', ''donde_se_hace'', ''notas'', ''activo''';
begin
  if position(v_ancla in v_def) = 0 then
    raise exception 'La lista de datos maestros cambió. Revisa las columnas de planes';
  end if;
  execute replace(v_def, v_ancla, v_ancla || ', ''modalidad_sat''');
end;
$$;
