-- Vuelta atrás de 20261220210000_articulos_escandallo.sql.
--
-- Quita las funciones, el escandallo y el catálogo de artículos.
--
-- SE NIEGA si hay algún artículo o alguna pieza de modelo guardados: son datos que alguien importó o tecleó, y en este
-- proyecto los datos no se borran sin decisión expresa. Los eventos ya registrados se quedan (son historia).

do $$
begin
  if exists (select 1 from public.articulos) or exists (select 1 from public.modelo_piezas) then
    raise exception 'Hay artículos o piezas de modelo guardados: la vuelta atrás los borraría. Decide antes qué hacer con ellos.';
  end if;
end $$;

drop function public.fn_modelo_piezas_guardar(uuid, bigint, jsonb, uuid, text);
drop table public.modelo_piezas;
drop function public.fn_articulo_guardar(uuid, jsonb, uuid, text);
drop function public.fn_articulos_importar(uuid, jsonb, uuid, text);
drop function public.fn_articulo_fila(jsonb);
drop table public.articulos;
