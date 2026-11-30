-- KO-MTO · Corrección del encargo #10 · Permisos de las funciones auxiliares.
-- Las operaciones son SECURITY INVOKER: quien las llama necesita también poder ejecutar
-- las auxiliares que usan. Se quitó el permiso a PUBLIC (que lo incluye) sin dárselo a
-- `authenticated`, y abrir un trabajo desde la app fallaría. Anónimos siguen sin acceso.
-- Repositorio público: sin datos.

grant execute on function public.fn_evento_existente(uuid) to authenticated;
grant execute on function public.fn_evento_registrar(uuid, text, text, text, jsonb, text, uuid) to authenticated;
grant execute on function public.fn_trabajo_abierto(bigint) to authenticated;
