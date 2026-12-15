-- Vuelta atrás de 20261215170000_transportes.sql.
-- SOLO válida si aún no existe ningún transporte ni evento transporte_* (la migración crea todo desde cero y no cambia nada
-- existente: no toca fn_trabajo_recibir). Si ya hay datos, NO se ejecuta: se anulan los transportes (baja lógica con
-- fn_transporte_estado) y se decide con administración. Comprobación previa: las consultas tienen que dar 0.
--   select count(*) from public.transportes;
--   select count(*) from public.eventos where tipo like 'transporte\_%';
-- Orden: si la 180000 (origen TECNICO) está aplicada, se deshace ANTES con vuelta_20261215180000_origen_tecnico.sql.
do $$
begin
  if (select count(*) from public.transportes) > 0
     or (select count(*) from public.eventos where tipo like 'transporte\_%') > 0 then
    raise exception 'Hay transportes o eventos de transporte: la vuelta atrás los dejaría sin sentido. No se ejecuta.';
  end if;
  if public.fn_transporte_origen_entrada('TECNICO') = 'TECNICO' then
    raise exception 'La migración 20261215180000_origen_tecnico sigue aplicada: deshazla primero. No se ejecuta.';
  end if;
end $$;
drop function if exists public.fn_transporte_estado(uuid, bigint, text, text);
drop function if exists public.fn_transporte_llegada(uuid, bigint, date, bigint[]);
drop function if exists public.fn_transporte_enviar(uuid, bigint, date, bigint[], text);
drop function if exists public.fn_transporte_prever(uuid, bigint, text, text, text, text, integer, date, text, text, text);
drop function if exists public.fn_transporte_origen_entrada(text);
drop function if exists public.fn_transporte_misma_peticion(uuid, jsonb);
drop function if exists public.fn_transporte_rol();
drop table if exists public.transportes;
