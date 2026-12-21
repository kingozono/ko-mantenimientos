-- Vuelta atrás de 20261220230000_coberturas_piezas_cambiadas.sql (#545).
--
-- SE NIEGA si hay piezas anotadas en algún trabajo, algún plan o trabajo con cobertura (también la congelada en un
-- trabajo aunque el plan ya no la tenga), algún modelo con las coberturas definidas o alguna marca de cobertura en un
-- escandallo (P0 del dictamen del 20/12): son datos que alguien registró y en este proyecto no se borran sin decisión
-- expresa. Los eventos se quedan.
--
-- fn_modelo_piezas_guardar vuelve a la versión de 20261220210000 (sin las marcas de cobertura).

do $$
begin
  if exists (select 1 from public.trabajo_piezas) or exists (select 1 from public.planes where cobertura is not null)
     or exists (select 1 from public.trabajos where cobertura is not null)
     or exists (select 1 from public.modelos_equipos where cobertura_definida_en is not null)
     or exists (select 1 from public.modelo_piezas where cubre_total or cubre_select) then
    raise exception 'Hay piezas anotadas o coberturas marcadas: la vuelta atrás borraría ese dato. Decide antes qué hacer con ellos.';
  end if;
end $$;

drop trigger rectificaciones_piezas on public.rectificaciones;
drop function public.fn_rectificacion_piezas();
drop function public.fn_trabajo_piezas_opciones(bigint);
drop function public.fn_trabajo_pieza_revisar(uuid, bigint, text, text, uuid, text);
drop function public.fn_trabajo_pieza_quitar(uuid, bigint, uuid, text);
drop function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text);
drop function public.fn_trabajo_piezas_acceso(uuid, text, public.trabajos);
drop table public.trabajo_piezas;
drop trigger trabajos_fijar_cobertura on public.trabajos;
drop function public.fn_trabajo_fijar_cobertura();
alter table public.trabajos drop column cobertura_fijada_en, drop column cobertura;
drop function public.fn_plan_cobertura(uuid, text, text, uuid, text);
drop function public.fn_modelo_cobertura_definida(uuid, bigint, boolean, uuid, text);
alter table public.modelos_equipos drop column cobertura_definida_por, drop column cobertura_definida_en;
alter table public.planes drop column cobertura;

create or replace function public.fn_modelo_piezas_guardar(p_clave uuid, p_modelo_id bigint, p_piezas jsonb,
                                                p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_antes jsonb; v_despues jsonb;
  v_huella text := md5(jsonb_build_array('modelo_piezas_guardar', p_modelo_id, p_piezas)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'modelo_piezas_guardar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración cambian las piezas de un modelo';
  end if;
  perform 1 from public.modelos_equipos where id = p_modelo_id for update;
  if not found then raise exception 'El modelo no existe'; end if;
  if jsonb_typeof(p_piezas) is distinct from 'array' then raise exception 'Faltan las piezas del modelo'; end if;
  if exists (select 1 from jsonb_array_elements(p_piezas) x
             where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'articulo_id', '') !~ '^[0-9]+$'
                or (x ? 'cantidad' and (coalesce(x ->> 'cantidad', '') !~ '^[0-9]{1,3}$' or (x ->> 'cantidad')::int < 1))) then
    raise exception 'Cada pieza necesita un artículo y, si se indica, una cantidad entre 1 y 999';
  end if;
  if exists (select 1 from jsonb_array_elements(p_piezas) x
             where not exists (select 1 from public.articulos a where a.id = (x ->> 'articulo_id')::bigint)) then
    raise exception 'Alguna pieza no está en el catálogo de artículos';
  end if;
  if (select count(*) from jsonb_array_elements(p_piezas)) <>
     (select count(distinct x ->> 'articulo_id') from jsonb_array_elements(p_piezas) x) then
    raise exception 'Una pieza está repetida: indica su cantidad en lugar de ponerla dos veces';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', articulo_id, 'cantidad', cantidad) order by orden), '[]')
    into v_antes from public.modelo_piezas where modelo_id = p_modelo_id and baja_en is null;
  update public.modelo_piezas mp set baja_en = now(), baja_por = v_quien.autor
  where mp.modelo_id = p_modelo_id and mp.baja_en is null
    and not exists (select 1 from jsonb_array_elements(p_piezas) with ordinality as e(x, n)
                    where (x ->> 'articulo_id')::bigint = mp.articulo_id
                      and coalesce((x ->> 'cantidad')::smallint, 1) = mp.cantidad and n = mp.orden);
  insert into public.modelo_piezas (modelo_id, articulo_id, cantidad, orden, alta_por)
  select p_modelo_id, q.articulo_id, q.cantidad, q.orden, v_quien.autor
  from (select (x ->> 'articulo_id')::bigint as articulo_id, coalesce((x ->> 'cantidad')::smallint, 1) as cantidad, n::smallint as orden
        from jsonb_array_elements(p_piezas) with ordinality as e(x, n)) q
  where not exists (select 1 from public.modelo_piezas mp
                    where mp.modelo_id = p_modelo_id and mp.baja_en is null and mp.articulo_id = q.articulo_id
                      and mp.cantidad = q.cantidad and mp.orden = q.orden);
  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', articulo_id, 'cantidad', cantidad) order by orden), '[]')
    into v_despues from public.modelo_piezas where modelo_id = p_modelo_id and baja_en is null;
  perform public.fn_evento_registrar(p_clave, 'modelo_piezas_guardar', 'modelos_equipos', p_modelo_id::text,
    jsonb_build_object('antes', v_antes, 'despues', v_despues, 'peticion', v_huella), p_origen, v_quien.autor);
  return p_modelo_id;
end $$;

alter table public.modelo_piezas drop column cubre_select, drop column cubre_total;
drop table public.coberturas;
