-- Vuelta atrás de 20261224110000_familias_y_grupos_articulos.sql (familias y grupos/modelos de artículos, 24/12/2026).
--
-- Quita las dos tablas, sus vistas, familia_id, grupo_id y sus funciones, y repone las tres funciones de artículos de 20261220210000 (iguales).
-- Los artículos CONSERVAN el código y el nombre de su familia: la copia de lectura vuelve a ser el dato, como antes.
-- El grupo/modelo no existía antes en los artículos: deja de verse y solo queda en el respaldo.
-- Antes de quitar nada COPIA las familias (con su árbol y si están activas), los grupos y qué familia y qué grupo tenía cada
-- artículo a tres tablas de respaldo, con RLS y sin permisos para nadie de la app. Se crean vacías una vez y CADA vuelta añade lo suyo (columna copiado_en).
-- La familia puesta en la app a un artículo de Líder se conserva como texto, pero desde entonces la próxima importación la cambia por
-- la que traiga el fichero, como antes, y de esos artículos ya no se cambia nada en la app.
-- No toca los eventos. Ninguna protección depende de lo que se quita: los permisos de artículos no cambian.
-- La app sigue funcionando sin la migración: la familia vuelve a ser un texto en el alta y no salen familias ni grupos.
-- Si después se vuelve a aplicar la migración, las familias se rehacen desde los textos de los artículos. Las que no tenían
-- artículos, de quién colgaba cada una, las desactivadas y TODOS los grupos/modelos NO vuelven solos: están en el respaldo.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261224110000.sql.

create table if not exists public.respaldo_vuelta_24110000_familias as
  select f.*, now() as copiado_en from public.familias_articulos f where false;
create table if not exists public.respaldo_vuelta_24110000_grupos as
  select g.*, now() as copiado_en from public.grupos_articulos g where false;
create table if not exists public.respaldo_vuelta_24110000_articulos as
  select a.id as articulo_id, a.codigo, a.familia_id, a.grupo_id, now() as copiado_en from public.articulos a where false;
alter table public.respaldo_vuelta_24110000_familias enable row level security;
alter table public.respaldo_vuelta_24110000_grupos enable row level security;
alter table public.respaldo_vuelta_24110000_articulos enable row level security;
revoke all on public.respaldo_vuelta_24110000_familias, public.respaldo_vuelta_24110000_grupos, public.respaldo_vuelta_24110000_articulos
  from public, anon, authenticated;
insert into public.respaldo_vuelta_24110000_familias select f.*, clock_timestamp() from public.familias_articulos f;
insert into public.respaldo_vuelta_24110000_grupos select g.*, clock_timestamp() from public.grupos_articulos g;
insert into public.respaldo_vuelta_24110000_articulos
  select a.id, a.codigo, a.familia_id, a.grupo_id, clock_timestamp() from public.articulos a where a.familia_id is not null or a.grupo_id is not null;

drop function public.fn_grupo_articulos_guardar(uuid, jsonb, uuid, text);
drop view public.v_grupos_articulos;
alter table public.articulos drop column grupo_id;
drop function public.fn_grupo_buscar(text, text, bigint);
drop table public.grupos_articulos;
drop function public.fn_familia_articulos_guardar(uuid, jsonb, uuid, text);
drop view public.v_familias_articulos;
drop trigger articulos_familia_copia on public.articulos;
alter table public.articulos drop column familia_id;
drop function public.fn_familia_buscar(text, text, bigint);
drop table public.familias_articulos;
drop function public.fn_familia_refrescar_copia();
drop function public.fn_articulo_familia_copia();
drop function public.fn_familia_sin_ciclos();
drop function public.fn_catalogo_normalizar(text);
comment on column public.articulos.familia_codigo is null;
comment on column public.articulos.familia_nombre is null;

create or replace function public.fn_articulo_fila(p jsonb)
returns jsonb language plpgsql immutable security invoker set search_path = '' as $$
-- Devuelve SOLO las claves que vienen en la fila, normalizadas. Una clave ausente = «no tocar ese dato».
-- Una clave con valor nulo = «dejarlo vacío» (lo usa el alta a mano; el importador no manda vacíos).
declare
  v_codigo text := btrim(p ->> 'codigo');
  v_desc   text := btrim(p ->> 'descripcion');
  r        jsonb;
  v        text;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Cada artículo tiene que ser un objeto'; end if;
  if coalesce(v_codigo, '') = '' then raise exception 'Hay un artículo sin código'; end if;
  if coalesce(v_desc, '') = '' then raise exception 'El artículo % no tiene descripción', v_codigo; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('codigo', 'descripcion', 'pvp_centimos', 'iva_porcentaje',
             'es_servicio', 'vigente', 'familia_codigo', 'familia_nombre', 'unidad')) then
    raise exception 'El artículo % trae campos desconocidos', v_codigo;
  end if;
  r := jsonb_build_object('codigo', v_codigo, 'descripcion', v_desc);
  if p ? 'pvp_centimos' then
    v := nullif(btrim(p ->> 'pvp_centimos'), '');
    if v is not null and v !~ '^[0-9]+$' then raise exception 'El precio del artículo % no es un número de céntimos', v_codigo; end if;
    r := r || jsonb_build_object('pvp_centimos', v::integer);
  end if;
  if p ? 'iva_porcentaje' then
    v := nullif(btrim(p ->> 'iva_porcentaje'), '');
    if v is not null and (v !~ '^[0-9]+(\.[0-9]{1,2})?$' or v::numeric > 100) then
      raise exception 'El IVA del artículo % no es un porcentaje', v_codigo;
    end if;
    r := r || jsonb_build_object('iva_porcentaje', v::numeric);
  end if;
  if p ? 'es_servicio' then
    if jsonb_typeof(p -> 'es_servicio') not in ('boolean', 'null') then
      raise exception '«Es de servicio» del artículo % tiene que ser sí o no', v_codigo;
    end if;
    r := r || jsonb_build_object('es_servicio', p -> 'es_servicio');
  end if;
  if p ? 'vigente' then
    if jsonb_typeof(p -> 'vigente') is distinct from 'boolean' then
      raise exception '«Vigente» del artículo % tiene que ser sí o no', v_codigo;
    end if;
    r := r || jsonb_build_object('vigente', p -> 'vigente');
  end if;
  foreach v in array array['familia_codigo', 'familia_nombre', 'unidad'] loop
    if p ? v then r := r || jsonb_build_object(v, nullif(btrim(p ->> v), '')); end if;
  end loop;
  return r;
end $$;

drop function public.fn_articulos_importar(uuid, jsonb, uuid, text, boolean);
create function public.fn_articulos_importar(p_clave uuid, p_filas jsonb, p_autor uuid default null,
                                             p_origen text default 'OFICINA')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; f jsonb; a public.articulos; n public.articulos;
  n_nuevos int := 0; n_cambiados int := 0; n_iguales int := 0; v_res jsonb; v_codigos text[];
  v_huella text := md5(jsonb_build_array('articulos_importar', p_filas)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'articulos_importar', v_huella);
  if v_prev is not null then
    return (select e.datos -> 'resultado' from public.eventos e where e.clave_operacion = p_clave);
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración importan artículos';
  end if;
  if jsonb_typeof(p_filas) is distinct from 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'El fichero no trae ningún artículo';
  end if;
  if jsonb_array_length(p_filas) > 20000 then raise exception 'El fichero trae más de 20.000 artículos: divídelo'; end if;

  select array_agg(public.fn_articulo_fila(x) ->> 'codigo') into v_codigos from jsonb_array_elements(p_filas) x;
  if cardinality(v_codigos) <> (select count(distinct c) from unnest(v_codigos) c) then
    raise exception 'El fichero repite algún código: %',
      (select string_agg(c, ', ') from (select c from unnest(v_codigos) c group by c having count(*) > 1 limit 5) d);
  end if;

  for f in select public.fn_articulo_fila(x) from jsonb_array_elements(p_filas) x loop
    select * into a from public.articulos where codigo = f ->> 'codigo' for update;
    if not found then
      -- Nuevo: lo que no viene queda vacío; vigente por defecto.
      insert into public.articulos (codigo, descripcion, pvp_centimos, iva_porcentaje, es_servicio, vigente,
                                    familia_codigo, familia_nombre, unidad, origen, importado_en)
      values (f ->> 'codigo', f ->> 'descripcion', (f ->> 'pvp_centimos')::integer, (f ->> 'iva_porcentaje')::numeric,
              (f ->> 'es_servicio')::boolean, coalesce((f ->> 'vigente')::boolean, true), f ->> 'familia_codigo',
              f ->> 'familia_nombre', f ->> 'unidad', 'LIDER', now());
      n_nuevos := n_nuevos + 1;
    else
      -- Existente: solo cambia lo que viene en la fila; lo demás se conserva tal cual.
      n := a;
      n.descripcion := f ->> 'descripcion';
      if f ? 'pvp_centimos' then n.pvp_centimos := (f ->> 'pvp_centimos')::integer; end if;
      if f ? 'iva_porcentaje' then n.iva_porcentaje := (f ->> 'iva_porcentaje')::numeric; end if;
      if f ? 'es_servicio' then n.es_servicio := (f ->> 'es_servicio')::boolean; end if;
      if f ? 'vigente' then n.vigente := (f ->> 'vigente')::boolean; end if;
      if f ? 'familia_codigo' then n.familia_codigo := f ->> 'familia_codigo'; end if;
      if f ? 'familia_nombre' then n.familia_nombre := f ->> 'familia_nombre'; end if;
      if f ? 'unidad' then n.unidad := f ->> 'unidad'; end if;
      n.origen := 'LIDER';
      if (n.descripcion, n.pvp_centimos, n.iva_porcentaje, n.es_servicio, n.vigente, n.familia_codigo, n.familia_nombre,
          n.unidad, n.origen)
         is distinct from
         (a.descripcion, a.pvp_centimos, a.iva_porcentaje, a.es_servicio, a.vigente, a.familia_codigo, a.familia_nombre,
          a.unidad, a.origen) then
        update public.articulos set descripcion = n.descripcion, pvp_centimos = n.pvp_centimos,
          iva_porcentaje = n.iva_porcentaje, es_servicio = n.es_servicio, vigente = n.vigente,
          familia_codigo = n.familia_codigo, familia_nombre = n.familia_nombre, unidad = n.unidad, origen = 'LIDER',
          actualizado_en = now(), importado_en = now()
        where id = a.id;
        n_cambiados := n_cambiados + 1;
      else
        update public.articulos set importado_en = now() where id = a.id;
        n_iguales := n_iguales + 1;
      end if;
    end if;
  end loop;

  v_res := jsonb_build_object('nuevos', n_nuevos, 'actualizados', n_cambiados, 'sin_cambios', n_iguales);
  -- El registro es la propia importación (su clave): así un reintento la reconoce y devuelve el mismo resultado.
  perform public.fn_evento_registrar(p_clave, 'articulos_importar', 'articulos', p_clave::text,
    jsonb_build_object('resultado', v_res, 'filas', jsonb_array_length(p_filas), 'peticion', v_huella), p_origen, v_quien.autor);
  return v_res;
end $$;
comment on function public.fn_articulos_importar(uuid, jsonb, uuid, text) is
  'Importa artículos del fichero de Líder por código: alta o actualización. No da de baja los que no vienen. Oficina y Administración.';
revoke all on function public.fn_articulos_importar(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_articulos_importar(uuid, jsonb, uuid, text) to authenticated;

create or replace function public.fn_articulo_guardar(p_clave uuid, p_articulo jsonb, p_autor uuid default null,
                                           p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; f jsonb; a public.articulos; v_id bigint;
  v_huella text := md5(jsonb_build_array('articulo_guardar', p_articulo)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'articulo_guardar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración dan de alta o cambian artículos';
  end if;
  f := public.fn_articulo_fila(p_articulo);
  f := jsonb_build_object('pvp_centimos', null, 'iva_porcentaje', null, 'es_servicio', null, 'vigente', true,
                          'familia_codigo', null, 'familia_nombre', null, 'unidad', null) || f;
  select * into a from public.articulos where codigo = f ->> 'codigo' for update;
  if found and a.origen = 'LIDER' then
    raise exception 'El artículo % viene de Líder: se corrige en Líder y se vuelve a importar', a.codigo;
  end if;
  if found then
    update public.articulos set descripcion = f ->> 'descripcion', pvp_centimos = (f ->> 'pvp_centimos')::integer,
      iva_porcentaje = (f ->> 'iva_porcentaje')::numeric, es_servicio = (f ->> 'es_servicio')::boolean,
      vigente = (f ->> 'vigente')::boolean, familia_codigo = f ->> 'familia_codigo', familia_nombre = f ->> 'familia_nombre',
      unidad = f ->> 'unidad', actualizado_en = now()
    where id = a.id returning id into v_id;
  else
    insert into public.articulos (codigo, descripcion, pvp_centimos, iva_porcentaje, es_servicio, vigente,
                                  familia_codigo, familia_nombre, unidad, origen)
    values (f ->> 'codigo', f ->> 'descripcion', (f ->> 'pvp_centimos')::integer, (f ->> 'iva_porcentaje')::numeric,
            (f ->> 'es_servicio')::boolean, (f ->> 'vigente')::boolean, f ->> 'familia_codigo', f ->> 'familia_nombre',
            f ->> 'unidad', 'MANUAL')
    returning id into v_id;
  end if;
  perform public.fn_evento_registrar(p_clave, 'articulo_guardar', 'articulos', v_id::text,
    jsonb_build_object('antes', case when a.id is not null then to_jsonb(a) end, 'despues', f, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end $$;
