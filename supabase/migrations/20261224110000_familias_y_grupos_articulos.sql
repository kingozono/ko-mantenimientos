-- SAT-KO · Familias y grupos/modelos de artículos: una tabla para cada cosa y los artículos relacionados con ellas.
--
-- Encargos literales de administración (24/12/2026). 10:32: «Crear una nueva tabla Familia Articulos, y en articulos que salga el
-- desplegable relacionada de las familias existentes, si no existe permitir que se cree nueva familia con un boton de
-- confirmacion». 10:44: «dentro de Datos Articulos debemos revisarlo a fondo, poner un buscador arriba, y que muestre una lista
-- con filtro, o agrupar por familia o grupo modelo, crear grupo/modelo, cada articulo puede pertener a un grupo/Modelo y a una
-- familia, ya veremos despues como lo resolvemos.»
--
-- Qué añade:
--   1. `familias_articulos`: código opcional (texto: «40», «01-01-02»; los ceros a la izquierda cuentan), nombre, familia de la
--      que cuelga (opcional; sin ciclos) y si está activa. Dos familias activas que cuelgan del mismo sitio no se llaman igual.
--   2. `articulos.familia_id`. Es la ÚNICA fuente de verdad de la familia de un artículo.
--   3. `articulos.familia_codigo` y `familia_nombre` se QUEDAN, pero dejan de ser un dato: son una copia de lectura que pone
--      siempre un disparador a partir de familia_id. Nadie puede escribir en ellas otra cosa. Motivo: la app ya publicada y el
--      respaldo en Excel las leen, y así nada se rompe al aplicar esta migración ni al deshacerla. Se podrán quitar más adelante.
--   4. `fn_familia_articulos_guardar`: crear, editar, desactivar y volver a activar. Oficina y Administración, como los artículos.
--   5. `fn_articulo_guardar` acepta `familia_id` y `grupo_id`, también en los artículos de Líder; `fn_articulos_importar` busca la familia por código y, si no viene código, por
--      nombre. Una familia que no existe NO se crea en silencio: se rechaza diciendo cuál es.
--   6. `grupos_articulos`: el «Grupo/Modelo» de Líder. Código opcional, nombre, familia opcional y si está activo. Sin árbol, sin
--      precios y sin web. Un artículo tiene como mucho una familia y como mucho un grupo (`articulos.grupo_id`), independientes:
--      no se exige que la familia del grupo y la del artículo coincidan. `fn_grupo_articulos_guardar`, con las mismas reglas.
--   7. Convierte en familias los textos que hubiera en los artículos y guarda los originales en un evento.
--
-- Los grupos/modelos de artículos NO son los modelos de equipos (`modelos_equipos`) ni se enlazan con ellos: eso está sin decidir.
-- Tampoco tiene que ver con las familias de modelos de equipos. No carga ninguna familia ni ningún grupo.
-- Permisos: no cambia ninguno de los que hay. Las tablas y las vistas nuevas las lee cualquier usuario activo con sesión; anon, nada.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261224110000_familias_y_grupos_articulos.sql (ensayo: ensayo_vuelta_20261224110000.sql).

-- ---------------------------------------------------------------------------
-- 1. La tabla
-- ---------------------------------------------------------------------------
-- Mismo criterio que usa la app para buscar y reconocer columnas (NFD sin tildes, en minúsculas), con los espacios sobrantes
-- fuera. No sirve fn_equipo_normalizar: quita la letra entera cuando lleva tilde («LÁMPARA» → «LMPARA»).
create function public.fn_catalogo_normalizar(p_nombre text)
returns text language sql immutable strict set search_path = '' as $$
  select btrim(regexp_replace(lower(regexp_replace(normalize(replace(p_nombre, chr(160), ' '), NFD), '[\u0300-\u036f]', '', 'g') collate "C"),
                              '\s+', ' ', 'g'))
$$;
revoke all on function public.fn_catalogo_normalizar(text) from public, anon, authenticated;

create table public.familias_articulos (
  id               bigint generated always as identity primary key,
  codigo           text unique check (codigo = btrim(codigo) and codigo <> ''),
  nombre           text not null check (nombre = btrim(nombre) and nombre <> ''),
  nombre_norm      text generated always as (public.fn_catalogo_normalizar(nombre)) stored not null,
  familia_padre_id bigint references public.familias_articulos (id) check (familia_padre_id <> id),
  activo           boolean not null default true,
  creado_en        timestamptz not null default now(),
  creado_por       uuid references public.usuarios (id),
  actualizado_en   timestamptz not null default now()
);
comment on table public.familias_articulos is
  'Familias del catálogo de artículos, en árbol. Nada se borra: una familia que ya no se usa se desactiva. No son las familias de modelos.';
comment on column public.familias_articulos.codigo is 'Opcional, como texto: los ceros a la izquierda cuentan.';
create unique index familias_articulos_nombre_idx on public.familias_articulos (coalesce(familia_padre_id, 0), nombre_norm) where activo;
create index familias_articulos_norm_idx on public.familias_articulos (nombre_norm);
create index familias_articulos_padre_idx on public.familias_articulos (familia_padre_id);
create index familias_articulos_autor_idx on public.familias_articulos (creado_por);

alter table public.familias_articulos enable row level security;
revoke all on public.familias_articulos from public, anon, authenticated;
grant select on public.familias_articulos to authenticated;
create policy familias_articulos_lectura on public.familias_articulos for select to authenticated
  using ((select public.fn_mi_rol()) is not null);

-- Ciclos: ninguna familia cuelga, ni de lejos, de sí misma.
create function public.fn_familia_sin_ciclos()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.familia_padre_id is not null and exists (
    with recursive arriba as (
      select f.id, f.familia_padre_id from public.familias_articulos f where f.id = new.familia_padre_id
      union
      select f.id, f.familia_padre_id from public.familias_articulos f join arriba a on f.id = a.familia_padre_id)
    select 1 from arriba where id = new.id) then
    raise exception 'La familia «%» no puede colgar de sí misma ni de una familia que cuelga de ella', new.nombre;
  end if;
  return new;
end $$;
revoke all on function public.fn_familia_sin_ciclos() from public, anon, authenticated;
create trigger familias_articulos_sin_ciclos before insert or update of familia_padre_id on public.familias_articulos
  for each row execute function public.fn_familia_sin_ciclos();

-- ---------------------------------------------------------------------------
-- 2. El artículo apunta a su familia; código y nombre son una copia de lectura
-- ---------------------------------------------------------------------------
alter table public.articulos add column familia_id bigint references public.familias_articulos (id);
create index articulos_familia_id_idx on public.articulos (familia_id);
comment on column public.articulos.familia_id is 'Familia del artículo: la única fuente de verdad.';
comment on column public.articulos.familia_codigo is 'Copia de lectura del código de la familia. La pone un disparador a partir de familia_id: no se escribe.';
comment on column public.articulos.familia_nombre is 'Copia de lectura del nombre de la familia. La pone un disparador a partir de familia_id: no se escribe.';

create function public.fn_articulo_familia_copia()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.familia_codigo := null; new.familia_nombre := null;
  if new.familia_id is not null then
    select f.codigo, f.nombre into new.familia_codigo, new.familia_nombre from public.familias_articulos f where f.id = new.familia_id;
  end if;
  return new;
end $$;
revoke all on function public.fn_articulo_familia_copia() from public, anon, authenticated;

-- Al cambiar el código o el nombre de una familia, se refresca la copia de sus artículos (sin tocar su fecha de cambio).
create function public.fn_familia_refrescar_copia()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update public.articulos set familia_id = familia_id where familia_id = new.id;
  return null;
end $$;
revoke all on function public.fn_familia_refrescar_copia() from public, anon, authenticated;
create trigger familias_articulos_refrescar after update on public.familias_articulos
  for each row when (old.codigo is distinct from new.codigo or old.nombre is distinct from new.nombre)
  execute function public.fn_familia_refrescar_copia();

-- ---------------------------------------------------------------------------
-- 3. Convertir los textos que hubiera (al escribir esto, en producción no hay ningún artículo)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.articulos where familia_codigo is not null or familia_nombre is not null) then
    -- Los textos originales, enteros, por si dos se funden en una familia.
    insert into public.eventos (clave_operacion, tipo, tabla, datos, origen)
    select gen_random_uuid(), 'familias_articulos_convertir', 'articulos',
           jsonb_build_object('originales', jsonb_agg(jsonb_build_object('articulo_id', id, 'familia_codigo', familia_codigo,
                                                                         'familia_nombre', familia_nombre) order by id)), 'MIGRACION'
    from public.articulos where familia_codigo is not null or familia_nombre is not null;
    -- Una por código, con su nombre más usado (o el propio código). Si dos códigos se llaman igual, el segundo lleva el código detrás.
    with nombres as (
      select btrim(a.familia_codigo) as codigo, coalesce(btrim(regexp_replace(a.familia_nombre, '\s+', ' ', 'g')), btrim(a.familia_codigo)) as nombre,
             (a.familia_nombre is not null) as con_nombre, count(*) as n
      from public.articulos a where a.familia_codigo is not null group by 1, 2, 3),
    una as (select distinct on (codigo) codigo, nombre from nombres order by codigo, con_nombre desc, n desc, nombre)
    insert into public.familias_articulos (codigo, nombre)
    select codigo, case when row_number() over (partition by public.fn_catalogo_normalizar(nombre) order by codigo) = 1 then nombre
                        else nombre || ' (' || codigo || ')' end
    from una order by codigo;
    -- Sin código: una por nombre, si no hay ya una que se llame igual.
    insert into public.familias_articulos (nombre)
    select min(btrim(regexp_replace(a.familia_nombre, '\s+', ' ', 'g'))) from public.articulos a
    where a.familia_codigo is null and a.familia_nombre is not null
      and not exists (select 1 from public.familias_articulos f where f.nombre_norm = public.fn_catalogo_normalizar(a.familia_nombre))
    group by public.fn_catalogo_normalizar(a.familia_nombre);
    update public.articulos a set familia_id = (
      select f.id from public.familias_articulos f
      where case when a.familia_codigo is not null then f.codigo = btrim(a.familia_codigo)
                 else f.nombre_norm = public.fn_catalogo_normalizar(a.familia_nombre) end
      order by f.codigo nulls last, f.id limit 1)
    where a.familia_codigo is not null or a.familia_nombre is not null;
  end if;
end $$;

-- Desde aquí, la copia sale siempre de familia_id.
create trigger articulos_familia_copia before insert or update on public.articulos
  for each row execute function public.fn_articulo_familia_copia();
update public.articulos set familia_id = familia_id where familia_id is not null;

-- Lo que lee la app: cada familia con cuántos artículos tiene directamente (vigentes o no).
create view public.v_familias_articulos with (security_invoker = true) as
  select f.id, f.codigo, f.nombre, f.familia_padre_id, f.activo, f.creado_en,
         (select count(*) from public.articulos a where a.familia_id = f.id)::integer as articulos
  from public.familias_articulos f;
revoke all on public.v_familias_articulos from public, anon, authenticated;
grant select on public.v_familias_articulos to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Buscar la familia que dice un fichero. Interna.
--    Con código, manda el código. Sin código, el nombre: la que ya tiene el artículo, la única activa o la única desactivada.
--    Devuelve vacío si no existe y se niega si hay varias (no adivina).
-- ---------------------------------------------------------------------------
create function public.fn_familia_buscar(p_codigo text, p_nombre text, p_actual bigint)
returns bigint language plpgsql stable security invoker set search_path = '' as $$
declare
  v_ids bigint[];
begin
  if p_codigo is not null then
    return (select f.id from public.familias_articulos f where f.codigo = p_codigo);
  end if;
  if p_nombre is null then return null; end if;
  if exists (select 1 from public.familias_articulos f where f.id = p_actual and f.nombre_norm = public.fn_catalogo_normalizar(p_nombre)) then
    return p_actual;
  end if;
  select array_agg(f.id) into v_ids from public.familias_articulos f
  where f.nombre_norm = public.fn_catalogo_normalizar(p_nombre) and f.activo;
  if v_ids is null then
    select array_agg(f.id) into v_ids from public.familias_articulos f where f.nombre_norm = public.fn_catalogo_normalizar(p_nombre);
  end if;
  if cardinality(v_ids) > 1 then
    raise exception 'Hay % familias que se llaman «%»: indica su código', cardinality(v_ids), p_nombre;
  end if;
  return v_ids[1];
end $$;
revoke all on function public.fn_familia_buscar(text, text, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Crear, editar, desactivar y volver a activar una familia
--    p_familia: {id, codigo, nombre, familia_padre_id, activo}. Sin id, la crea. Con id, cambia SOLO las claves que vienen.
-- ---------------------------------------------------------------------------
create function public.fn_familia_articulos_guardar(p_clave uuid, p_familia jsonb, p_autor uuid default null,
                                                    p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; a public.familias_articulos; n public.familias_articulos; o public.familias_articulos; v_hijas int;
  v_huella text := md5(jsonb_build_array('familia_articulos_guardar', p_familia)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'familia_articulos_guardar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración crean o cambian familias de artículos';
  end if;
  if jsonb_typeof(p_familia) is distinct from 'object' then raise exception 'Faltan los datos de la familia'; end if;
  if exists (select 1 from jsonb_object_keys(p_familia) k where k not in ('id', 'codigo', 'nombre', 'familia_padre_id', 'activo')) then
    raise exception 'La familia trae campos desconocidos';
  end if;
  if coalesce(p_familia ->> 'id', '0') !~ '^[0-9]{1,18}$' or coalesce(p_familia ->> 'familia_padre_id', '0') !~ '^[0-9]{1,18}$' then
    raise exception 'La familia indicada no es válida';
  end if;
  if p_familia ? 'activo' and jsonb_typeof(p_familia -> 'activo') is distinct from 'boolean' then
    raise exception '«Activa» tiene que ser sí o no';
  end if;

  -- De una en una: así dos cambios a la vez no crean dos iguales ni un ciclo. No frena la lectura ni el guardado de artículos.
  lock table public.familias_articulos in share row exclusive mode;
  if p_familia ->> 'id' is not null then
    select * into a from public.familias_articulos where id = (p_familia ->> 'id')::bigint;
    if not found then raise exception 'La familia no existe'; end if;
    n := a;
  else
    n.activo := true;
  end if;
  if p_familia ? 'codigo' then n.codigo := nullif(btrim(p_familia ->> 'codigo'), ''); end if;
  if p_familia ? 'nombre' then n.nombre := btrim(regexp_replace(p_familia ->> 'nombre', '\s+', ' ', 'g')); end if;
  if p_familia ? 'familia_padre_id' then n.familia_padre_id := (p_familia ->> 'familia_padre_id')::bigint; end if;
  if p_familia ? 'activo' then n.activo := (p_familia ->> 'activo')::boolean; end if;

  if coalesce(public.fn_catalogo_normalizar(n.nombre), '') = '' then raise exception 'La familia necesita un nombre'; end if;
  if n.codigo is not null then
    select * into o from public.familias_articulos where codigo = n.codigo and id is distinct from a.id;
    if found then raise exception 'El código % ya es de la familia «%»%', o.codigo, o.nombre, case when o.activo then '' else ', que está desactivada' end; end if;
  end if;
  if n.familia_padre_id is not null then
    select * into o from public.familias_articulos where id = n.familia_padre_id;
    if not found then raise exception 'La familia de la que cuelga no existe'; end if;
    if n.activo and not o.activo then raise exception 'La familia de la que cuelga, «%», está desactivada', o.nombre; end if;
  end if;
  if n.activo and exists (select 1 from public.familias_articulos f where f.activo and f.id is distinct from a.id
      and f.familia_padre_id is not distinct from n.familia_padre_id and f.nombre_norm = public.fn_catalogo_normalizar(n.nombre)) then
    raise exception 'Ya hay una familia «%» en ese mismo sitio', n.nombre;
  end if;
  if a.activo and not n.activo then
    select count(*) into v_hijas from public.familias_articulos f where f.familia_padre_id = a.id and f.activo;
    if v_hijas > 0 then
      raise exception 'De «%» % activa%: desactívala% antes o cámbiala% de sitio', a.nombre,
        case when v_hijas = 1 then 'cuelga 1 familia' else 'cuelgan ' || v_hijas || ' familias' end,
        case when v_hijas = 1 then '' else 's' end, case when v_hijas = 1 then '' else 's' end, case when v_hijas = 1 then '' else 's' end;
    end if;
  end if;

  if a.id is null then
    insert into public.familias_articulos (codigo, nombre, familia_padre_id, activo, creado_por)
    values (n.codigo, n.nombre, n.familia_padre_id, n.activo, v_quien.autor) returning * into n;
  else
    update public.familias_articulos set codigo = n.codigo, nombre = n.nombre, familia_padre_id = n.familia_padre_id, activo = n.activo,
      actualizado_en = now() where id = a.id returning * into n;
  end if;
  perform public.fn_evento_registrar(p_clave, 'familia_articulos_guardar', 'familias_articulos', n.id::text,
    jsonb_build_object('antes', case when a.id is not null then to_jsonb(a) end, 'despues', to_jsonb(n), 'peticion', v_huella),
    p_origen, v_quien.autor);
  return n.id;
end $$;
comment on function public.fn_familia_articulos_guardar(uuid, jsonb, uuid, text) is
  'Crea una familia de artículos o cambia los datos que se indiquen (también desactivarla). Oficina y Administración.';
revoke all on function public.fn_familia_articulos_guardar(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_familia_articulos_guardar(uuid, jsonb, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Grupos/modelos de artículos
-- ---------------------------------------------------------------------------
create table public.grupos_articulos (
  id             bigint generated always as identity primary key,
  codigo         text unique check (codigo = btrim(codigo) and codigo <> ''),
  nombre         text not null check (nombre = btrim(nombre) and nombre <> ''),
  nombre_norm    text generated always as (public.fn_catalogo_normalizar(nombre)) stored not null,
  familia_id     bigint references public.familias_articulos (id),
  activo         boolean not null default true,
  creado_en      timestamptz not null default now(),
  creado_por     uuid references public.usuarios (id),
  actualizado_en timestamptz not null default now()
);
comment on table public.grupos_articulos is
  'Grupo/Modelo de los artículos, como en Líder. No son los modelos de equipos (modelos_equipos). Nada se borra: se desactiva.';
comment on column public.grupos_articulos.familia_id is 'Familia del grupo, opcional. No obliga a sus artículos: cada uno tiene la suya.';
create unique index grupos_articulos_nombre_idx on public.grupos_articulos (nombre_norm) where activo;
create index grupos_articulos_familia_idx on public.grupos_articulos (familia_id);
create index grupos_articulos_autor_idx on public.grupos_articulos (creado_por);

alter table public.grupos_articulos enable row level security;
revoke all on public.grupos_articulos from public, anon, authenticated;
grant select on public.grupos_articulos to authenticated;
create policy grupos_articulos_lectura on public.grupos_articulos for select to authenticated
  using ((select public.fn_mi_rol()) is not null);

alter table public.articulos add column grupo_id bigint references public.grupos_articulos (id);
create index articulos_grupo_id_idx on public.articulos (grupo_id);
comment on column public.articulos.grupo_id is 'Grupo/modelo del artículo, opcional e independiente de su familia.';

create view public.v_grupos_articulos with (security_invoker = true) as
  select g.id, g.codigo, g.nombre, g.familia_id, g.activo, g.creado_en,
         (select count(*) from public.articulos a where a.grupo_id = g.id)::integer as articulos
  from public.grupos_articulos g;
revoke all on public.v_grupos_articulos from public, anon, authenticated;
grant select on public.v_grupos_articulos to authenticated;

-- Qué grupo dice un fichero: la misma regla que fn_familia_buscar. Interna.
create function public.fn_grupo_buscar(p_codigo text, p_nombre text, p_actual bigint)
returns bigint language plpgsql stable security invoker set search_path = '' as $$
declare
  v_ids bigint[];
begin
  if p_codigo is not null then
    return (select g.id from public.grupos_articulos g where g.codigo = p_codigo);
  end if;
  if p_nombre is null then return null; end if;
  if exists (select 1 from public.grupos_articulos g where g.id = p_actual and g.nombre_norm = public.fn_catalogo_normalizar(p_nombre)) then
    return p_actual;
  end if;
  select array_agg(g.id) into v_ids from public.grupos_articulos g
  where g.nombre_norm = public.fn_catalogo_normalizar(p_nombre) and g.activo;
  if v_ids is null then
    select array_agg(g.id) into v_ids from public.grupos_articulos g where g.nombre_norm = public.fn_catalogo_normalizar(p_nombre);
  end if;
  if cardinality(v_ids) > 1 then
    raise exception 'Hay % grupos/modelos que se llaman «%»: indica su código', cardinality(v_ids), p_nombre;
  end if;
  return v_ids[1];
end $$;
revoke all on function public.fn_grupo_buscar(text, text, bigint) from public, anon, authenticated;

-- Crear, editar, desactivar y volver a activar. p_grupo: {id, codigo, nombre, familia_id, activo}. Con id, cambia SOLO lo que viene.
create function public.fn_grupo_articulos_guardar(p_clave uuid, p_grupo jsonb, p_autor uuid default null,
                                                  p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; a public.grupos_articulos; n public.grupos_articulos; o public.grupos_articulos;
  v_huella text := md5(jsonb_build_array('grupo_articulos_guardar', p_grupo)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'grupo_articulos_guardar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración crean o cambian grupos/modelos de artículos';
  end if;
  if jsonb_typeof(p_grupo) is distinct from 'object' then raise exception 'Faltan los datos del grupo/modelo'; end if;
  if exists (select 1 from jsonb_object_keys(p_grupo) k where k not in ('id', 'codigo', 'nombre', 'familia_id', 'activo')) then
    raise exception 'El grupo/modelo trae campos desconocidos';
  end if;
  if coalesce(p_grupo ->> 'id', '0') !~ '^[0-9]{1,18}$' or coalesce(p_grupo ->> 'familia_id', '0') !~ '^[0-9]{1,18}$' then
    raise exception 'El grupo/modelo o la familia indicados no son válidos';
  end if;
  if p_grupo ? 'activo' and jsonb_typeof(p_grupo -> 'activo') is distinct from 'boolean' then
    raise exception '«Activo» tiene que ser sí o no';
  end if;

  lock table public.grupos_articulos in share row exclusive mode; -- de uno en uno, como las familias
  if p_grupo ->> 'id' is not null then
    select * into a from public.grupos_articulos where id = (p_grupo ->> 'id')::bigint;
    if not found then raise exception 'El grupo/modelo no existe'; end if;
    n := a;
  else
    n.activo := true;
  end if;
  if p_grupo ? 'codigo' then n.codigo := nullif(btrim(p_grupo ->> 'codigo'), ''); end if;
  if p_grupo ? 'nombre' then n.nombre := btrim(regexp_replace(p_grupo ->> 'nombre', '\s+', ' ', 'g')); end if;
  if p_grupo ? 'familia_id' then n.familia_id := (p_grupo ->> 'familia_id')::bigint; end if;
  if p_grupo ? 'activo' then n.activo := (p_grupo ->> 'activo')::boolean; end if;

  if coalesce(public.fn_catalogo_normalizar(n.nombre), '') = '' then raise exception 'El grupo/modelo necesita un nombre'; end if;
  if n.codigo is not null then
    select * into o from public.grupos_articulos where codigo = n.codigo and id is distinct from a.id;
    if found then raise exception 'El código % ya es del grupo/modelo «%»%', o.codigo, o.nombre, case when o.activo then '' else ', que está desactivado' end; end if;
  end if;
  if n.familia_id is not null and n.familia_id is distinct from a.familia_id
     and not exists (select 1 from public.familias_articulos where id = n.familia_id and activo) then
    raise exception 'La familia elegida no existe o está desactivada';
  end if;
  if n.activo and exists (select 1 from public.grupos_articulos g where g.activo and g.id is distinct from a.id
      and g.nombre_norm = public.fn_catalogo_normalizar(n.nombre)) then
    raise exception 'Ya hay un grupo/modelo «%»', n.nombre;
  end if;

  if a.id is null then
    insert into public.grupos_articulos (codigo, nombre, familia_id, activo, creado_por)
    values (n.codigo, n.nombre, n.familia_id, n.activo, v_quien.autor) returning * into n;
  else
    update public.grupos_articulos set codigo = n.codigo, nombre = n.nombre, familia_id = n.familia_id, activo = n.activo,
      actualizado_en = now() where id = a.id returning * into n;
  end if;
  perform public.fn_evento_registrar(p_clave, 'grupo_articulos_guardar', 'grupos_articulos', n.id::text,
    jsonb_build_object('antes', case when a.id is not null then to_jsonb(a) end, 'despues', to_jsonb(n), 'peticion', v_huella),
    p_origen, v_quien.autor);
  return n.id;
end $$;
comment on function public.fn_grupo_articulos_guardar(uuid, jsonb, uuid, text) is
  'Crea un grupo/modelo de artículos o cambia los datos que se indiquen (también desactivarlo). Oficina y Administración.';
revoke all on function public.fn_grupo_articulos_guardar(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_grupo_articulos_guardar(uuid, jsonb, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Artículos: la familia y el grupo por su número. Las tres funciones son las de 20261220210000 (la última versión de main);
--    solo cambia lo de la familia y el grupo.
--    · De un artículo de Líder, fn_articulo_guardar admite cambiar SOLO la familia y el grupo (decisión del Director, 24/12/2026).
--    · fn_articulos_importar no pisa lo puesto en la app: rellena lo que falta y solo cambia lo que ya hay con p_cambiar_apartados
--      (lo marca la persona, o la app al recuperar un respaldo). Lleva un parámetro más, así que se quita y se crea otra vez, con los
--      mismos permisos; la llamada de la app anterior, sin ese parámetro, sigue valiendo.
-- ---------------------------------------------------------------------------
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
             'es_servicio', 'vigente', 'familia_id', 'familia_codigo', 'familia_nombre', 'grupo_id', 'grupo_codigo',
             'grupo_nombre', 'unidad')) then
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
  if p ? 'familia_id' then
    v := p ->> 'familia_id';
    if v is not null and v !~ '^[0-9]{1,18}$' then raise exception 'La familia del artículo % no es válida', v_codigo; end if;
    r := r || jsonb_build_object('familia_id', v::bigint);
  end if;
  if p ? 'grupo_id' then
    v := p ->> 'grupo_id';
    if v is not null and v !~ '^[0-9]{1,18}$' then raise exception 'El grupo/modelo del artículo % no es válido', v_codigo; end if;
    r := r || jsonb_build_object('grupo_id', v::bigint);
  end if;
  foreach v in array array['familia_codigo', 'familia_nombre', 'grupo_codigo', 'grupo_nombre', 'unidad'] loop
    if p ? v then r := r || jsonb_build_object(v, nullif(btrim(p ->> v), '')); end if;
  end loop;
  return r;
end $$;

drop function public.fn_articulos_importar(uuid, jsonb, uuid, text);
create function public.fn_articulos_importar(p_clave uuid, p_filas jsonb, p_autor uuid default null,
                                             p_origen text default 'OFICINA', p_cambiar_apartados boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; f jsonb; a public.articulos; n public.articulos;
  n_nuevos int := 0; n_cambiados int := 0; n_iguales int := 0; v_res jsonb; v_codigos text[]; v_faltan text;
  v_cambiar boolean := coalesce(p_cambiar_apartados, false);
  -- Sin la opción nueva, la huella es la de siempre: un reintento empezado antes de aplicar esto se sigue reconociendo.
  v_huella text := md5(case when coalesce(p_cambiar_apartados, false) then jsonb_build_array('articulos_importar', p_filas, true)
                            else jsonb_build_array('articulos_importar', p_filas) end::text);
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

  -- La familia y el grupo/modelo se buscan; si no existen, NO se crean en silencio: se dice cuáles faltan y no se guarda nada.
  -- Solo cuentan las que se van a poner: la de un artículo que ya tiene la suya no hace falta si no se pide cambiarla.
  -- El número interno solo lo trae un respaldo: distingue dos que se llaman igual y no tienen código. Manda sobre el nombre.
  if exists (select 1 from jsonb_array_elements(p_filas) x where x ->> 'familia_id' is not null
             and not exists (select 1 from public.familias_articulos fa where fa.id = (x ->> 'familia_id')::bigint))
     or exists (select 1 from jsonb_array_elements(p_filas) x where x ->> 'grupo_id' is not null
                and not exists (select 1 from public.grupos_articulos g where g.id = (x ->> 'grupo_id')::bigint)) then
    raise exception 'El fichero trae un número interno de familia o de grupo/modelo que no existe. No se ha guardado nada';
  end if;
  select string_agg(q.texto, ', ' order by q.texto) into v_faltan
  from (select distinct concat_ws(' ', d.codigo, d.nombre) as texto
        from (select distinct nullif(btrim(x ->> 'familia_codigo'), '') as codigo, nullif(btrim(x ->> 'familia_nombre'), '') as nombre
              from jsonb_array_elements(p_filas) x left join public.articulos y on y.codigo = btrim(x ->> 'codigo')
              where x ->> 'familia_id' is null and (v_cambiar or y.familia_id is null)) d
        where coalesce(d.codigo, d.nombre) is not null
          and not exists (select 1 from public.familias_articulos fa
                          where case when d.codigo is not null then fa.codigo = d.codigo
                                     else fa.nombre_norm = public.fn_catalogo_normalizar(d.nombre) end)
        order by 1 limit 10) q;
  if v_faltan is not null then
    raise exception 'El fichero trae familias que no existen todavía: %. Créalas antes de importar. No se ha guardado nada', v_faltan;
  end if;
  select string_agg(q.texto, ', ' order by q.texto) into v_faltan
  from (select distinct concat_ws(' ', d.codigo, d.nombre) as texto
        from (select distinct nullif(btrim(x ->> 'grupo_codigo'), '') as codigo, nullif(btrim(x ->> 'grupo_nombre'), '') as nombre
              from jsonb_array_elements(p_filas) x left join public.articulos y on y.codigo = btrim(x ->> 'codigo')
              where x ->> 'grupo_id' is null and (v_cambiar or y.grupo_id is null)) d
        where coalesce(d.codigo, d.nombre) is not null
          and not exists (select 1 from public.grupos_articulos g
                          where case when d.codigo is not null then g.codigo = d.codigo
                                     else g.nombre_norm = public.fn_catalogo_normalizar(d.nombre) end)
        order by 1 limit 10) q;
  if v_faltan is not null then
    raise exception 'El fichero trae grupos/modelos que no existen todavía: %. Créalos antes de importar. No se ha guardado nada', v_faltan;
  end if;

  for f in select public.fn_articulo_fila(x) from jsonb_array_elements(p_filas) x loop
    select * into a from public.articulos where codigo = f ->> 'codigo' for update;
    if not found then
      -- Nuevo: lo que no viene queda vacío; vigente por defecto.
      insert into public.articulos (codigo, descripcion, pvp_centimos, iva_porcentaje, es_servicio, vigente,
                                    familia_id, grupo_id, unidad, origen, importado_en)
      values (f ->> 'codigo', f ->> 'descripcion', (f ->> 'pvp_centimos')::integer, (f ->> 'iva_porcentaje')::numeric,
              (f ->> 'es_servicio')::boolean, coalesce((f ->> 'vigente')::boolean, true),
              coalesce((f ->> 'familia_id')::bigint, public.fn_familia_buscar(f ->> 'familia_codigo', f ->> 'familia_nombre', null)),
              coalesce((f ->> 'grupo_id')::bigint, public.fn_grupo_buscar(f ->> 'grupo_codigo', f ->> 'grupo_nombre', null)), f ->> 'unidad', 'LIDER', now());
      n_nuevos := n_nuevos + 1;
    else
      -- Existente: solo cambia lo que viene en la fila; lo demás se conserva tal cual.
      n := a;
      n.descripcion := f ->> 'descripcion';
      if f ? 'pvp_centimos' then n.pvp_centimos := (f ->> 'pvp_centimos')::integer; end if;
      if f ? 'iva_porcentaje' then n.iva_porcentaje := (f ->> 'iva_porcentaje')::numeric; end if;
      if f ? 'es_servicio' then n.es_servicio := (f ->> 'es_servicio')::boolean; end if;
      if f ? 'vigente' then n.vigente := (f ->> 'vigente')::boolean; end if;
      -- Lo puesto en la app no se pisa: el fichero solo rellena lo que falta, salvo que se pida cambiarlo.
      if (f ->> 'familia_id' is not null or f ? 'familia_codigo' or f ? 'familia_nombre') and (v_cambiar or a.familia_id is null) then
        n.familia_id := case when f ->> 'familia_id' is not null then (f ->> 'familia_id')::bigint
                       else public.fn_familia_buscar(f ->> 'familia_codigo', f ->> 'familia_nombre', a.familia_id) end;
      end if;
      if (f ->> 'grupo_id' is not null or f ? 'grupo_codigo' or f ? 'grupo_nombre') and (v_cambiar or a.grupo_id is null) then
        n.grupo_id := case when f ->> 'grupo_id' is not null then (f ->> 'grupo_id')::bigint
                       else public.fn_grupo_buscar(f ->> 'grupo_codigo', f ->> 'grupo_nombre', a.grupo_id) end;
      end if;
      if f ? 'unidad' then n.unidad := f ->> 'unidad'; end if;
      n.origen := 'LIDER';
      if (n.descripcion, n.pvp_centimos, n.iva_porcentaje, n.es_servicio, n.vigente, n.familia_id, n.grupo_id,
          n.unidad, n.origen)
         is distinct from
         (a.descripcion, a.pvp_centimos, a.iva_porcentaje, a.es_servicio, a.vigente, a.familia_id, a.grupo_id,
          a.unidad, a.origen) then
        update public.articulos set descripcion = n.descripcion, pvp_centimos = n.pvp_centimos,
          iva_porcentaje = n.iva_porcentaje, es_servicio = n.es_servicio, vigente = n.vigente,
          familia_id = n.familia_id, grupo_id = n.grupo_id, unidad = n.unidad, origen = 'LIDER',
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
    jsonb_build_object('resultado', v_res, 'filas', jsonb_array_length(p_filas), 'cambiar_apartados', v_cambiar, 'peticion', v_huella), p_origen, v_quien.autor);
  return v_res;
end $$;
comment on function public.fn_articulos_importar(uuid, jsonb, uuid, text, boolean) is
  'Importa artículos del fichero de Líder por código: alta o actualización. No da de baja los que no vienen ni cambia la familia o el grupo que ya tengan, salvo que se pida. Oficina y Administración.';
revoke all on function public.fn_articulos_importar(uuid, jsonb, uuid, text, boolean) from public, anon;
grant execute on function public.fn_articulos_importar(uuid, jsonb, uuid, text, boolean) to authenticated;

create or replace function public.fn_articulo_guardar(p_clave uuid, p_articulo jsonb, p_autor uuid default null,
                                           p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; f jsonb; a public.articulos; v_id bigint; v_familia bigint; v_grupo bigint;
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
  -- De un artículo de Líder solo se cambian su familia y su grupo/modelo. Cualquier otro dato distinto se rechaza.
  if a.origen = 'LIDER' then
    if not (f ?| array['familia_id', 'familia_codigo', 'familia_nombre', 'grupo_id', 'grupo_codigo', 'grupo_nombre'])
       or exists (select 1 from jsonb_each(f) e where e.key not in ('familia_id', 'familia_codigo', 'familia_nombre', 'grupo_id',
                  'grupo_codigo', 'grupo_nombre') and e.value is distinct from to_jsonb(a) -> e.key) then
      raise exception 'El artículo % viene de Líder: aquí solo se cambian su familia y su grupo/modelo. Lo demás se corrige en Líder y se vuelve a importar', a.codigo;
    end if;
  else
    f := jsonb_build_object('pvp_centimos', null, 'iva_porcentaje', null, 'es_servicio', null, 'vigente', true,
                            'familia_codigo', null, 'familia_nombre', null, 'unidad', null) || f;
  end if;
  -- La familia: por su número interno (la app) o, si no viene, por código o nombre (respaldo y app anterior).
  -- Una desactivada no se pone a un artículo que no la tenía, salvo que venga también su nombre: así la repone un respaldo.
  if f ? 'familia_id' then
    v_familia := (f ->> 'familia_id')::bigint;
    if v_familia is distinct from a.familia_id and v_familia is not null
       and not exists (select 1 from public.familias_articulos where id = v_familia
                       and (activo or nombre_norm = public.fn_catalogo_normalizar(f ->> 'familia_nombre'))) then
      raise exception 'La familia elegida no existe o está desactivada';
    end if;
  elsif not (f ? 'familia_codigo' or f ? 'familia_nombre') then
    v_familia := a.familia_id; -- de Líder y solo se cambia el grupo
  else
    v_familia := public.fn_familia_buscar(f ->> 'familia_codigo', f ->> 'familia_nombre', a.familia_id);
    if v_familia is null and coalesce(f ->> 'familia_codigo', f ->> 'familia_nombre') is not null then
      raise exception 'La familia «%» no existe todavía: créala antes en Datos → Familias de artículos',
        concat_ws(' ', f ->> 'familia_codigo', f ->> 'familia_nombre');
    end if;
  end if;
  -- El grupo/modelo, igual. Si no viene de ninguna manera (la app anterior no lo conoce), se queda el que tenía.
  if f ? 'grupo_id' then
    v_grupo := (f ->> 'grupo_id')::bigint;
    if v_grupo is distinct from a.grupo_id and v_grupo is not null
       and not exists (select 1 from public.grupos_articulos where id = v_grupo
                       and (activo or nombre_norm = public.fn_catalogo_normalizar(f ->> 'grupo_nombre'))) then
      raise exception 'El grupo/modelo elegido no existe o está desactivado';
    end if;
  elsif f ? 'grupo_codigo' or f ? 'grupo_nombre' then
    v_grupo := public.fn_grupo_buscar(f ->> 'grupo_codigo', f ->> 'grupo_nombre', a.grupo_id);
    if v_grupo is null and coalesce(f ->> 'grupo_codigo', f ->> 'grupo_nombre') is not null then
      raise exception 'El grupo/modelo «%» no existe todavía: créalo antes en Datos → Grupos/modelos de artículos',
        concat_ws(' ', f ->> 'grupo_codigo', f ->> 'grupo_nombre');
    end if;
  else
    v_grupo := a.grupo_id;
  end if;
  f := (f - 'familia_codigo' - 'familia_nombre' - 'grupo_codigo' - 'grupo_nombre')
       || jsonb_build_object('familia_id', v_familia, 'grupo_id', v_grupo);
  if a.origen = 'LIDER' then
    update public.articulos set familia_id = v_familia, grupo_id = v_grupo, actualizado_en = now() where id = a.id returning id into v_id;
  elsif a.id is not null then
    update public.articulos set descripcion = f ->> 'descripcion', pvp_centimos = (f ->> 'pvp_centimos')::integer,
      iva_porcentaje = (f ->> 'iva_porcentaje')::numeric, es_servicio = (f ->> 'es_servicio')::boolean,
      vigente = (f ->> 'vigente')::boolean, familia_id = v_familia, grupo_id = v_grupo,
      unidad = f ->> 'unidad', actualizado_en = now()
    where id = a.id returning id into v_id;
  else
    insert into public.articulos (codigo, descripcion, pvp_centimos, iva_porcentaje, es_servicio, vigente,
                                  familia_id, grupo_id, unidad, origen)
    values (f ->> 'codigo', f ->> 'descripcion', (f ->> 'pvp_centimos')::integer, (f ->> 'iva_porcentaje')::numeric,
            (f ->> 'es_servicio')::boolean, (f ->> 'vigente')::boolean, v_familia, v_grupo,
            f ->> 'unidad', 'MANUAL')
    returning id into v_id;
  end if;
  perform public.fn_evento_registrar(p_clave, 'articulo_guardar', 'articulos', v_id::text,
    jsonb_build_object('antes', case when a.id is not null then to_jsonb(a) end, 'despues', f, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end $$;
