-- Vuelta atrás de 20261221120000_baja_equipos.sql (baja de equipos con motivo, 21/12/2026).
--
-- NO rehúsa: lo que se registró con estas funciones ya está entero en `eventos` (tipos `equipo_baja` y
-- `equipo_alta_de_nuevo`, con motivo, nota, fecha, planes de los que salió y autor), y los eventos no se tocan.
-- Lo que se quita son solo las columnas que repetían el motivo en el equipo y el catálogo de motivos.
-- Los equipos dados de baja SIGUEN de baja (activo = false y su `baja_en`) y fuera de sus planes (`plan_equipos.baja_en`):
-- la vuelta no reactiva nada ni vuelve a meter nada en ningún plan. Queda la baja simple de siempre.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261221120000.sql.

drop function public.fn_equipo_alta_de_nuevo(uuid, bigint, text, uuid, text);
drop function public.fn_equipo_baja(uuid, bigint, text, text, uuid, text);
drop function public.fn_equipo_baja_comprobar(bigint);
drop function public.fn_equipo_baja_bloqueos(bigint);
drop trigger equipos_baja_limpiar on public.equipos;
drop function public.fn_equipo_baja_limpiar();
alter table public.equipos drop constraint equipos_baja_datos;
drop index public.equipos_baja_motivo_idx;
drop index public.equipos_baja_por_idx;
alter table public.equipos drop column baja_por, drop column baja_nota, drop column baja_motivo;
drop table public.motivos_baja_equipo;
