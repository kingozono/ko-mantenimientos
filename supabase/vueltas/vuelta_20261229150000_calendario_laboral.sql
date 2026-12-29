-- Vuelta atrás de la 20261229150000. Se niega si ya hay días guardados: se perderían. Con administración decidida a perderlos, antes:
--   delete from public.dias_no_laborables;
-- Los eventos quedan como historial. La app sin esta tabla no enseña el calendario ni avisa.
do $$ begin
  if exists (select 1 from public.dias_no_laborables) then raise exception 'Hay días guardados en el calendario laboral: no se quita la tabla'; end if;
end $$;
drop function public.fn_calendario_quitar(uuid, bigint, uuid, text);
drop function public.fn_calendario_anadir(uuid, jsonb, uuid, text);
drop table public.dias_no_laborables;
