-- Vuelta atrás de 20261220220000_registro_jornada.sql (#541).
--
-- SE NIEGA si hay algún fichaje, corrección o persona dada de alta: el registro de jornada es un dato que la ley obliga
-- a conservar (art. 34.9 ET, 4 años) y en este proyecto los datos no se borran sin decisión expresa. Tampoco si el
-- registro llegó a ponerse en marcha. Los eventos ya registrados se quedan.

do $$
begin
  if exists (select 1 from public.fichajes) or exists (select 1 from public.fichaje_correcciones)
     or exists (select 1 from public.fichaje_personas) or exists (select 1 from public.fichaje_ajustes where activo) then
    raise exception 'El registro de jornada tiene datos o está en marcha: la vuelta atrás no se hace. Decide antes qué hacer con ellos.';
  end if;
end $$;

drop function public.fn_fichaje_persona_guardar(uuid, uuid, boolean, text, uuid, text);
drop function public.fn_fichaje_ajustes_guardar(uuid, boolean, boolean, uuid, text);
drop function public.fn_fichaje_decidir_correccion(uuid, bigint, boolean, text, uuid, text);
drop function public.fn_fichaje_pedir_correccion(uuid, text, bigint, text, timestamptz, text, uuid, text);
drop function public.fn_fichar(uuid, text, numeric, numeric, integer, uuid, text);
drop view public.v_fichajes_vigentes;
alter table public.fichaje_correcciones drop constraint fichaje_correcciones_fichaje_fk;
drop table public.fichajes;
drop function public.fn_fichajes_inalterables();
drop table public.fichaje_correcciones;
drop table public.fichaje_personas;
drop table public.fichaje_ajustes;
