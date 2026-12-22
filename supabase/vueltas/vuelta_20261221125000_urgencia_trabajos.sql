-- Vuelta atrás de 20261221125000_urgencia_trabajos.sql (#540).
--
-- Quita la función para marcar la urgencia, la de la urgencia vigente, las dos columnas del trabajo y el catálogo.
--
-- SE NIEGA si algún trabajo tiene una urgencia distinta de Normal o una fecha de caducidad: eso es un dato que alguien
-- marcó, y en este proyecto los datos no se borran sin decisión expresa. Los eventos «trabajo_urgencia» ya registrados
-- se quedan (son historia).

do $$
begin
  if exists (select 1 from public.trabajos where urgencia <> 'NORMAL' or urgencia_hasta is not null) then
    raise exception 'Hay trabajos con urgencia marcada: la vuelta atrás borraría ese dato. Decide antes qué hacer con ellos.';
  end if;
end $$;

drop function public.fn_trabajo_urgencia(uuid, bigint, text, date, uuid, text);
drop function public.fn_urgencia_vigente(text, date);
drop index public.trabajos_urgencia_idx;
alter table public.trabajos drop constraint trabajos_urgencia_hasta_check;
alter table public.trabajos drop column urgencia_hasta, drop column urgencia;
drop table public.trabajo_urgencias;
