-- SAT-KO · Catálogo de artículos, su importador y el escandallo de cada modelo. Base para las piezas reemplazadas.
--
-- Decisiones de administración que aplica:
--   · 16/12/2026 · Artículos: una sola tabla con productos y servicios, en Configurar → Datos. Se IMPORTAN de Líder y
--     además se pueden dar de alta a mano, marcados como «pendiente de dar de alta en Líder». PVP de referencia (se
--     propone al montar una línea y se puede cambiar; el precio bueno es el que aplique Líder). El precio de compra NO
--     entra. Los dan de alta y los cambian Administración y Oficina; el técnico elige, no toca. Ocho campos: código,
--     descripción, precio de venta, % de IVA, si es de servicio, si está vigente, familia y unidad.
--   · 20/12/2026 · «Asienta las bases de la app y su estructura para dejarlo preparado.» CEESA no exporta el escandallo:
--     la composición de cada modelo se monta en la app, eligiendo sus piezas del catálogo.
--
-- Qué añade:
--   1. `articulos`: el catálogo. El código es TEXTO (los ceros a la izquierda de Líder cuentan).
--   2. `fn_articulos_importar`: recibe las filas ya leídas del fichero de Líder y da de alta o actualiza por código. No da
--      de baja nada que no venga en el fichero (la exportación puede venir filtrada). Un artículo dado de alta a mano que
--      llega en el fichero deja de estar pendiente de Líder.
--   3. `fn_articulo_guardar`: alta a mano y cambio de un artículo propio de la app (pendiente de Líder). Los importados
--      no se cambian aquí: se corrigen en Líder y se vuelven a importar, para no tener dos verdades.
--   4. `modelo_piezas`: el escandallo, las piezas de cada modelo con su cantidad habitual y orden.
--   5. `fn_modelo_piezas_guardar`: guarda la lista completa de piezas de un modelo.
--
-- Fuera de esta migración, a propósito:
--   · Qué pieza cubre SAT TOTAL o SELECT: los límites siguen pendientes de decisión.
--   · Marcar las piezas cambiadas al cerrar un trabajo: el técnico tendría que escribir, y eso es un permiso nuevo (R7)
--     que necesita aprobado expreso. Irá en un cambio aparte sobre estas tablas.
--   · Enlazar `pedido_lineas.referencia` con el catálogo: las líneas ya guardadas no se tocan.
--
-- Permisos: no cambia ninguna política existente. Las tablas nuevas se leen por cualquier usuario con sesión y solo se
-- escriben por estas funciones, que comprueban el rol (Administración y Oficina).
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261220210000_articulos_escandallo.sql.

-- ---------------------------------------------------------------------------
-- 1. Catálogo de artículos
-- ---------------------------------------------------------------------------
create table public.articulos (
  id              bigint generated always as identity primary key,
  codigo          text not null unique check (codigo = btrim(codigo) and codigo <> ''),
  descripcion     text not null check (btrim(descripcion) <> ''),
  pvp_centimos    integer check (pvp_centimos >= 0),             -- PVP de referencia; vacío si Líder no lo trae
  iva_porcentaje  numeric(5, 2) check (iva_porcentaje between 0 and 100),
  es_servicio     boolean,                                       -- vacío: la exportación no lo dijo
  vigente         boolean not null default true,
  familia_codigo  text,
  familia_nombre  text,
  unidad          text,
  origen          text not null check (origen in ('LIDER', 'MANUAL')),
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),
  importado_en    timestamptz                                    -- última vez que llegó en un fichero de Líder
);
comment on table public.articulos is
  'Catálogo de artículos (productos y servicios). Origen LIDER: importado; MANUAL: dado de alta en la app y pendiente de dar de alta en Líder.';
comment on column public.articulos.codigo is 'Código de Líder, como texto: los ceros a la izquierda cuentan.';
comment on column public.articulos.pvp_centimos is 'PVP de referencia en céntimos. Se propone al montar una línea; el precio bueno lo aplica Líder.';
create index articulos_busqueda_idx on public.articulos (lower(descripcion));
create index articulos_familia_idx on public.articulos (familia_codigo) where familia_codigo is not null;

alter table public.articulos enable row level security;
revoke all on public.articulos from public, anon, authenticated;
grant select on public.articulos to authenticated;
create policy todos_leen on public.articulos for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 2. Normalizar y comprobar una fila (común al importador y al alta a mano). Interna.
-- ---------------------------------------------------------------------------
create function public.fn_articulo_fila(p jsonb)
returns jsonb language plpgsql immutable security invoker set search_path = '' as $$
declare
  v_codigo text := btrim(p ->> 'codigo');
  v_desc   text := btrim(p ->> 'descripcion');
  v_pvp    text := nullif(btrim(p ->> 'pvp_centimos'), '');
  v_iva    text := nullif(btrim(p ->> 'iva_porcentaje'), '');
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Cada artículo tiene que ser un objeto'; end if;
  if coalesce(v_codigo, '') = '' then raise exception 'Hay un artículo sin código'; end if;
  if coalesce(v_desc, '') = '' then raise exception 'El artículo % no tiene descripción', v_codigo; end if;
  if v_pvp is not null and v_pvp !~ '^[0-9]+$' then
    raise exception 'El precio del artículo % no es un número de céntimos', v_codigo;
  end if;
  if v_iva is not null and v_iva !~ '^[0-9]+(\.[0-9]{1,2})?$' then
    raise exception 'El IVA del artículo % no es un porcentaje', v_codigo;
  end if;
  if p ? 'es_servicio' and jsonb_typeof(p -> 'es_servicio') not in ('boolean', 'null') then
    raise exception '«Es de servicio» del artículo % tiene que ser sí o no', v_codigo;
  end if;
  if p ? 'vigente' and jsonb_typeof(p -> 'vigente') not in ('boolean', 'null') then
    raise exception '«Vigente» del artículo % tiene que ser sí o no', v_codigo;
  end if;
  return jsonb_build_object(
    'codigo', v_codigo, 'descripcion', v_desc, 'pvp_centimos', v_pvp::integer, 'iva_porcentaje', v_iva::numeric,
    'es_servicio', p -> 'es_servicio', 'vigente', coalesce((p ->> 'vigente')::boolean, true),
    'familia_codigo', nullif(btrim(p ->> 'familia_codigo'), ''), 'familia_nombre', nullif(btrim(p ->> 'familia_nombre'), ''),
    'unidad', nullif(btrim(p ->> 'unidad'), ''));
end $$;
revoke all on function public.fn_articulo_fila(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Importar el fichero de Líder
--    p_filas: [{codigo, descripcion, pvp_centimos, iva_porcentaje, es_servicio, vigente, familia_codigo,
--               familia_nombre, unidad}, …]. La app lee el Excel o CSV y manda estas claves.
--    Devuelve {nuevos, actualizados, sin_cambios}. Todo o nada: si una fila está mal, no se guarda ninguna.
-- ---------------------------------------------------------------------------
create function public.fn_articulos_importar(p_clave uuid, p_filas jsonb, p_autor uuid default null,
                                             p_origen text default 'OFICINA')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; f jsonb; a public.articulos;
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
      insert into public.articulos (codigo, descripcion, pvp_centimos, iva_porcentaje, es_servicio, vigente,
                                    familia_codigo, familia_nombre, unidad, origen, importado_en)
      values (f ->> 'codigo', f ->> 'descripcion', (f ->> 'pvp_centimos')::integer, (f ->> 'iva_porcentaje')::numeric,
              (f ->> 'es_servicio')::boolean, (f ->> 'vigente')::boolean, f ->> 'familia_codigo', f ->> 'familia_nombre',
              f ->> 'unidad', 'LIDER', now());
      n_nuevos := n_nuevos + 1;
    elsif (a.descripcion, a.pvp_centimos, a.iva_porcentaje, a.es_servicio, a.vigente, a.familia_codigo, a.familia_nombre,
           a.unidad, a.origen)
          is distinct from
          (f ->> 'descripcion', (f ->> 'pvp_centimos')::integer, (f ->> 'iva_porcentaje')::numeric,
           (f ->> 'es_servicio')::boolean, (f ->> 'vigente')::boolean, f ->> 'familia_codigo', f ->> 'familia_nombre',
           f ->> 'unidad', 'LIDER') then
      update public.articulos set descripcion = f ->> 'descripcion', pvp_centimos = (f ->> 'pvp_centimos')::integer,
        iva_porcentaje = (f ->> 'iva_porcentaje')::numeric, es_servicio = (f ->> 'es_servicio')::boolean,
        vigente = (f ->> 'vigente')::boolean, familia_codigo = f ->> 'familia_codigo', familia_nombre = f ->> 'familia_nombre',
        unidad = f ->> 'unidad', origen = 'LIDER', actualizado_en = now(), importado_en = now()
      where id = a.id;
      n_cambiados := n_cambiados + 1;
    else
      update public.articulos set importado_en = now() where id = a.id;
      n_iguales := n_iguales + 1;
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

-- ---------------------------------------------------------------------------
-- 4. Alta o cambio a mano (solo artículos propios de la app, pendientes de Líder)
-- ---------------------------------------------------------------------------
create function public.fn_articulo_guardar(p_clave uuid, p_articulo jsonb, p_autor uuid default null,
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
comment on function public.fn_articulo_guardar(uuid, jsonb, uuid, text) is
  'Alta a mano o cambio de un artículo propio de la app (pendiente de dar de alta en Líder). Oficina y Administración.';
revoke all on function public.fn_articulo_guardar(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_articulo_guardar(uuid, jsonb, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Escandallo: las piezas de cada modelo
-- ---------------------------------------------------------------------------
create table public.modelo_piezas (
  modelo_id   bigint not null references public.modelos_equipos (id),
  articulo_id bigint not null references public.articulos (id),
  cantidad    smallint not null default 1 check (cantidad between 1 and 999),  -- cuántas lleva el equipo (p. ej. 2 lámparas)
  orden       smallint not null check (orden >= 1),
  primary key (modelo_id, articulo_id),
  unique (modelo_id, orden)
);
comment on table public.modelo_piezas is
  'Escandallo: piezas de cada modelo de equipo, elegidas del catálogo de artículos, con la cantidad que lleva el equipo.';
create index modelo_piezas_articulo_idx on public.modelo_piezas (articulo_id);

alter table public.modelo_piezas enable row level security;
revoke all on public.modelo_piezas from public, anon, authenticated;
grant select on public.modelo_piezas to authenticated;
create policy todos_leen on public.modelo_piezas for select to authenticated using (true);

-- p_piezas: [{articulo_id, cantidad}, …] en el orden en que se quieren ver. Sustituye la lista entera del modelo.
create function public.fn_modelo_piezas_guardar(p_clave uuid, p_modelo_id bigint, p_piezas jsonb,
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
                or (x ? 'cantidad' and coalesce(x ->> 'cantidad', '') !~ '^[0-9]+$')) then
    raise exception 'Cada pieza necesita un artículo y, si se indica, una cantidad entera';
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
    into v_antes from public.modelo_piezas where modelo_id = p_modelo_id;
  delete from public.modelo_piezas where modelo_id = p_modelo_id;
  insert into public.modelo_piezas (modelo_id, articulo_id, cantidad, orden)
  select p_modelo_id, (x ->> 'articulo_id')::bigint, coalesce((x ->> 'cantidad')::smallint, 1), n::smallint
  from jsonb_array_elements(p_piezas) with ordinality as e(x, n);
  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', articulo_id, 'cantidad', cantidad) order by orden), '[]')
    into v_despues from public.modelo_piezas where modelo_id = p_modelo_id;

  perform public.fn_evento_registrar(p_clave, 'modelo_piezas_guardar', 'modelos_equipos', p_modelo_id::text,
    jsonb_build_object('antes', v_antes, 'despues', v_despues, 'peticion', v_huella), p_origen, v_quien.autor);
  return p_modelo_id;
end $$;
comment on function public.fn_modelo_piezas_guardar(uuid, bigint, jsonb, uuid, text) is
  'Guarda el escandallo completo de un modelo (piezas del catálogo, cantidad y orden). Oficina y Administración.';
revoke all on function public.fn_modelo_piezas_guardar(uuid, bigint, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_modelo_piezas_guardar(uuid, bigint, jsonb, uuid, text) to authenticated;
