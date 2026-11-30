-- KO-MTO · Encargo #16/#17 · Permisos de tabla explícitos.
-- Los proyectos nuevos de Supabase no dan permisos de tabla a `authenticated` por defecto (el
-- entorno local de pruebas sí). Sin ellos, las políticas RLS de #17 no sirven: nadie con sesión
-- lee nada. Aquí se quitan todos y se dan exactamente los previstos, igual en local y en Supabase.
-- Las políticas RLS siguen decidiendo QUÉ filas ve y cambia cada rol.
-- Repositorio público: sin datos.

-- 1. Punto de partida igual en todos los entornos: nada para anon ni para authenticated
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- 2. Lectura: todas las tablas y vistas (RLS filtra por rol; las vistas son security_invoker)
grant select on
  public.zonas, public.clientes, public.centros, public.correcciones_centro, public.planes,
  public.equipos, public.plan_equipos, public.trabajos, public.trabajo_alcance, public.trabajo_equipos,
  public.servicios, public.albaranes, public.salidas, public.paradas, public.rectificaciones,
  public.eventos, public.conflictos, public.fotos, public.pedidos_ficheros, public.usuarios
  to authenticated;
grant select on
  public.v_vencimientos, public.v_trabajos_progreso, public.v_rectificaciones,
  public.v_trabajos_ventana_albaran, public.v_albaranes_propuestas, public.v_conflictos_abiertos
  to authenticated;

-- 3. Escritura directa: solo donde hay política (datos maestros y organización del trabajo para la
--    oficina; cuentas para administración). El resto, solo por las funciones de negocio.
grant insert, update on
  public.zonas, public.clientes, public.centros, public.correcciones_centro, public.planes,
  public.equipos, public.plan_equipos, public.trabajos, public.salidas, public.paradas, public.fotos,
  public.usuarios
  to authenticated;
