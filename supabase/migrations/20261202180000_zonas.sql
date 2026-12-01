-- KO-MTO · Encargo #40 · Zonas y códigos postales.
-- · centros.zona_estado: CONFIRMADA / PROPUESTA / REVISAR (según «Estado de la zona» del Excel).
--   La zona del centro (zona_codigo) es la más precisa disponible: confirmada > propuesta > sector.
--   El sector (nivel 2) se saca del propio código (NN.NN).
-- · migracion.fn_cargar_zonas(jsonb): carga idempotente del árbol de zonas (con sus CP) y de la
--   zona de cada centro. Solo conexión directa; sin acceso desde la API.
-- · v_centros_revisar: centros cuya dirección o zona hay que revisar (lista para administración).
-- Repositorio público: sin datos.

alter table public.centros
  add column zona_estado text check (zona_estado in ('CONFIRMADA', 'PROPUESTA', 'REVISAR'));

create function migracion.fn_cargar_zonas(p_datos jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_zonas   jsonb := coalesce(p_datos -> 'zonas', '[]'::jsonb);
  v_centros jsonb := coalesce(p_datos -> 'centros', '[]'::jsonb);
  n_zon_nuevas integer := 0; n_zon_act integer := 0; n_cen integer := 0;
  v_nivel   smallint;
  v_n       integer; v_m integer;
begin
  if exists (select 1 from jsonb_array_elements(v_zonas) z
             where coalesce(z ->> 'codigo', '') !~ '^[0-9]{2}(\.[0-9]{2}){0,2}$'
                or (z ->> 'nivel')::smallint is distinct from (length(z ->> 'codigo') - length(replace(z ->> 'codigo', '.', '')) + 1)
                or (z ->> 'codigo_padre') is distinct from
                   nullif(regexp_replace(z ->> 'codigo', '\.[0-9]{2}$', ''), z ->> 'codigo')) then
    raise exception 'Hay zonas con código, nivel o padre incoherentes';
  end if;

  -- Padres antes que hijos
  for v_nivel in 1..3 loop
    -- «codigos_postales» ausente o nulo = sin información: se conservan los CP que ya tenga la zona.
    -- Una lista vacía explícita sí los quita.
    with src as (
      select x.*, (z0 ? 'codigos_postales' and jsonb_typeof(z0 -> 'codigos_postales') = 'array') as trae_cp
      from jsonb_array_elements(v_zonas) z0,
           jsonb_to_record(z0) as x(codigo text, nombre text, codigo_padre text, nivel smallint, codigos_postales text[])
      where x.nivel = v_nivel
    ), up as (
      insert into public.zonas as z (codigo, nombre, codigo_padre, nivel, codigos_postales)
      select codigo, coalesce(nullif(btrim(nombre), ''), codigo), codigo_padre, nivel,
             case when trae_cp then codigos_postales else '{}' end from src
      on conflict (codigo) do update
        set nombre = excluded.nombre, codigo_padre = excluded.codigo_padre, nivel = excluded.nivel,
            codigos_postales = case when (select s.trae_cp from src s where s.codigo = excluded.codigo)
                                    then excluded.codigos_postales else z.codigos_postales end
        where (z.nombre, z.codigo_padre, z.nivel, z.codigos_postales)
              is distinct from (excluded.nombre, excluded.codigo_padre, excluded.nivel,
                                case when (select s.trae_cp from src s where s.codigo = excluded.codigo)
                                     then excluded.codigos_postales else z.codigos_postales end)
      returning (xmax = 0) as nuevo
    )
    select count(*) filter (where nuevo), count(*) filter (where not nuevo) into v_n, v_m from up;
    n_zon_nuevas := n_zon_nuevas + v_n; n_zon_act := n_zon_act + v_m;
  end loop;

  if exists (select 1 from jsonb_to_recordset(v_centros) as x(zona_codigo text) where x.zona_codigo is not null
               and not exists (select 1 from public.zonas z where z.codigo = x.zona_codigo)) then
    raise exception 'Hay centros con una zona que no está en el árbol';
  end if;

  -- Solo se toca la zona de los centros que traen un código. Un centro sin «zona_codigo» (formato
  -- anterior, hoja de zonas ausente o código no válido) conserva la que tuviera. Quitar una zona
  -- es explícito: «zona_quitar»: true.
  with src as (
    select t.id,
           case when x.zona_quitar then null else x.zona_codigo end as zona_codigo,
           -- El estado previo solo se conserva si el código no cambia; una zona nueva sin estado queda REVISAR.
           case when x.zona_quitar then null
                when x.zona_estado is not null then x.zona_estado
                when x.zona_codigo is not distinct from t.zona_codigo then t.zona_estado
                else 'REVISAR' end as zona_estado
    from jsonb_to_recordset(v_centros) as x(codigo_erp text, numero text, zona_codigo text, zona_estado text,
                                            zona_quitar boolean)
    join public.clientes cl on cl.codigo_erp = x.codigo_erp
    join public.centros t on t.cliente_id = cl.id and t.numero = x.numero
    where x.zona_codigo is not null or coalesce(x.zona_quitar, false)
  ), up as (
    update public.centros c set zona_codigo = s.zona_codigo, zona_estado = s.zona_estado
    from src s
    where c.id = s.id and (c.zona_codigo, c.zona_estado) is distinct from (s.zona_codigo, s.zona_estado)
    returning 1
  )
  select count(*) into n_cen from up;

  return jsonb_build_object(
    'zonas', jsonb_build_object('nuevas', n_zon_nuevas, 'actualizadas', n_zon_act),
    'centros', jsonb_build_object('zona_actualizada', n_cen));
end $$;

revoke all on function migracion.fn_cargar_zonas(jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Centros con la dirección o la zona por revisar (lista para administración)
-- ---------------------------------------------------------------------------
create view public.v_centros_revisar
with (security_invoker = true) as
select c.id as centro_id,
       cl.codigo_erp,
       c.numero,
       cl.nombre as cliente,
       c.nombre  as centro,
       c.direccion, c.codigo_postal, c.poblacion,
       c.estado_direccion,
       c.zona_codigo,
       c.zona_estado,
       array_remove(array[
         case when c.estado_direccion in ('POR CONFIRMAR', 'REVISAR') then 'DIRECCION ' || c.estado_direccion end,
         case when c.estado_direccion = 'SIN DIRECCION' then 'SIN DIRECCION' end,
         case when c.zona_estado = 'REVISAR' then 'ZONA A REVISAR' end,
         case when c.zona_codigo is null and c.estado_direccion <> 'SIN DIRECCION' then 'SIN ZONA' end
       ], null) as motivos,
       (select array_agg(p.id order by p.id) from public.planes p where p.centro_id = c.id) as planes
from public.centros c
join public.clientes cl on cl.id = c.cliente_id
where c.activo
  and (c.estado_direccion in ('POR CONFIRMAR', 'REVISAR', 'SIN DIRECCION')
       or c.zona_estado = 'REVISAR'
       or c.zona_codigo is null);

revoke all on public.v_centros_revisar from public, anon;
grant select on public.v_centros_revisar to authenticated;
