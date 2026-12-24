-- Vuelta atrás de 20261223190000_planes_borradores.sql (borrador de cambios de fecha de los planes, 23/12/2026).
--
-- Quita las funciones fn_planes_borrador_*, las dos vistas y las dos tablas. Antes COPIA borradores y filas a
-- respaldo_vuelta_190000_borradores y _filas (con RLS y sin permisos para nadie de la app). Las tablas de respaldo se
-- crean vacías una vez y CADA vuelta añade lo suyo, sin perder lo de una vuelta anterior.
-- NO toca los planes ni los eventos: lo ya autorizado se queda en su fecha nueva (cada cambio dejó su «dato_editar» con
-- la fecha de antes y la de después). Un borrador sin autorizar no había cambiado nada. Ninguna protección depende de lo
-- que se quita: solo se pierde el borrador; la app deja de ofrecerlo sola y se sigue moviendo plan a plan.
-- Si algún día hay que volver atrás también la 20261221230000 (ciclo anclado), esta va PRIMERO: la vista de la revisión
-- usa el margen que añadió aquella.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261223190000.sql.

create table if not exists public.respaldo_vuelta_190000_borradores as
  select b.*, now() as copiado_en from public.planes_borradores b where false;
create table if not exists public.respaldo_vuelta_190000_filas as
  select f.*, now() as copiado_en from public.planes_borradores_filas f where false;
alter table public.respaldo_vuelta_190000_borradores enable row level security;
alter table public.respaldo_vuelta_190000_filas enable row level security;
revoke all on public.respaldo_vuelta_190000_borradores, public.respaldo_vuelta_190000_filas from public, anon, authenticated;
insert into public.respaldo_vuelta_190000_borradores select b.*, clock_timestamp() from public.planes_borradores b;
insert into public.respaldo_vuelta_190000_filas select f.*, clock_timestamp() from public.planes_borradores_filas f;

drop function public.fn_planes_borrador_deshacer(uuid, bigint, uuid, text);
drop function public.fn_planes_borrador_autorizar(uuid, bigint, jsonb, uuid, text);
drop function public.fn_planes_borrador_descartar(uuid, bigint, uuid, text);
drop function public.fn_planes_borrador_filas_quitar(uuid, bigint, text[], uuid, text);
drop function public.fn_planes_borrador_filas_cambiar(uuid, bigint, text[], jsonb, uuid, text);
drop function public.fn_planes_borrador_anadir(uuid, bigint, jsonb, uuid, text);
drop function public.fn_planes_borrador_crear(uuid, text, uuid, text);
drop function public.fn_planes_borrador_abierto(bigint);
drop function public.fn_planes_borrador_quien(uuid, uuid, boolean);
drop view public.v_planes_borradores_filas;
drop view public.v_planes_borradores;
drop table public.planes_borradores_filas;
drop table public.planes_borradores;
