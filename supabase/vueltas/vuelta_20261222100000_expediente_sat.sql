-- Vuelta atrás de 20261222100000_expediente_sat.sql (Expediente SAT, fase 1, 22/12/2026).
--
-- SE NIEGA si hay algún expediente o algún trabajo enlazado a uno: en este proyecto los datos no se borran sin decisión
-- expresa. Si ya hay expedientes, decide antes qué hacer con ellos. Los eventos ya registrados se quedan.
-- Sin expedientes, quita exactamente lo que añadió la migración: funciones, disparador, columna y tablas.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261222100000.sql.

do $$
begin
  if exists (select 1 from public.expedientes_sat) or exists (select 1 from public.expediente_equipos)
     or exists (select 1 from public.trabajos where expediente_id is not null) then
    raise exception 'Hay expedientes SAT o trabajos enlazados: la vuelta atrás no se hace. Decide antes qué hacer con ellos.';
  end if;
end $$;

drop function public.fn_expediente_equipo_quitar(uuid, bigint, text, uuid, text);
drop function public.fn_expediente_equipo_anadir(uuid, bigint, bigint, text, integer, uuid, text);
drop function public.fn_expediente_desenlazar_trabajo(uuid, bigint, text, uuid, text);
drop function public.fn_expediente_enlazar_trabajo(uuid, bigint, bigint, uuid, text);
drop function public.fn_expediente_estado(uuid, bigint, text, text, uuid, text);
drop function public.fn_expediente_causa(uuid, bigint, text, uuid, text);
drop function public.fn_expediente_clasificar(uuid, bigint, text, text, text, uuid, text);
drop function public.fn_expediente_desde_aviso(uuid, bigint, text, text, bigint, jsonb, uuid, text);
drop function public.fn_expediente_crear(uuid, bigint, text, text, text, text, bigint, jsonb, uuid, text);
drop function public.fn_expediente_enlazar_interno(public.expedientes_sat, bigint);
drop function public.fn_expediente_insertar(bigint, bigint, text, text, text, text, bigint, jsonb, uuid, text);
drop function public.fn_expediente_equipo_insertar(public.expedientes_sat, jsonb, uuid);
drop function public.fn_expediente_del_tecnico(bigint, uuid);
drop function public.fn_expediente_vivo(bigint);
drop function public.fn_expediente_quien(uuid, boolean);

drop trigger trabajos_expediente_cerrado on public.trabajos;
drop function public.fn_trabajos_expediente_cerrado();
drop trigger trabajos_expediente_guarda on public.trabajos;
drop function public.fn_trabajos_expediente_guarda();
alter table public.trabajos drop column expediente_id;

drop table public.expediente_equipos;
drop table public.expedientes_sat;
drop function public.fn_expediente_es_mio(bigint);
