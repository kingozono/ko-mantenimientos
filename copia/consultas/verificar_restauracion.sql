-- Verificación de una restauración aislada (encargo #43). Solo lecturas. Se ejecuta en la copia restaurada
-- (Supabase local, sin acceso de IA), nunca en producción. Los resultados NO se pegan en GitHub: van al informe de S4.
-- Uso:  psql "CADENA_DE_LA_COPIA_RESTAURADA" -f verificar_restauracion.sql

\echo '1. Integridad: tablas de public sin RLS (debe salir 0 filas)'
select tablename from pg_tables where schemaname = 'public' and not rowsecurity order by 1;

\echo '2. Integridad: filas por tabla clave (comparar con las cifras anotadas al hacer la copia)'
select 'usuarios' t, count(*) from public.usuarios union all
select 'clientes', count(*) from public.clientes union all
select 'centros', count(*) from public.centros union all
select 'planes', count(*) from public.planes union all
select 'trabajos', count(*) from public.trabajos union all
select 'trabajo_equipos', count(*) from public.trabajo_equipos union all
select 'servicios', count(*) from public.servicios union all
select 'eventos', count(*) from public.eventos union all
select 'salidas', count(*) from public.salidas union all
select 'paradas', count(*) from public.paradas order by 1;

\echo '3. Integridad: último evento (debe ser de la fecha de la copia)'
select max(registrado_en) as ultimo_evento from public.eventos;

\echo '4. Acceso: usuarios activos por rol (deben estar las cuentas de administración, oficina y técnico)'
select rol, count(*) filter (where activo) as activos from public.usuarios group by rol order by 1;
select count(*) as cuentas_auth_sin_perfil from auth.users u where not exists (select 1 from public.usuarios p where p.id = u.id);

\echo '5. Permisos: el técnico solo ve sus trabajos (ajenos = asignados a otro técnico; deben ser 0; los sin asignar sí los ve)'
do $$
declare v_tec uuid; v_propios int; v_visibles int; v_ajenos int;
begin
  select id into v_tec from public.usuarios where rol = 'tecnico' and activo order by id limit 1;
  if v_tec is null then raise notice 'No hay técnico activo en la copia'; return; end if;
  select count(*) into v_propios from public.trabajos where tecnico_id = v_tec;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tec, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*), count(*) filter (where tecnico_id is not null and tecnico_id <> v_tec) into v_visibles, v_ajenos from public.trabajos;
  reset role;
  raise notice 'Técnico: trabajos propios=%, visibles=%, ajenos visibles=% (debe ser 0)', v_propios, v_visibles, v_ajenos;
end $$;

\echo '6. Trabajos: abiertos por situación de sus equipos'
select t.estado, te.situacion, count(*) from public.trabajos t join public.trabajo_equipos te on te.trabajo_id = t.id
 where not te.anulado group by 1, 2 order by 1, 2;

\echo '7. Fotos: las de Storage NO van en la copia nocturna; aquí solo se ve cuántas filas de foto hay en la base'
select count(*) as filas_foto from public.fotos;
