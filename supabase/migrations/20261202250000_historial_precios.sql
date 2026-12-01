-- KO-MTO · Encargo #38 · Historial de líneas de albarán del ERP como segundo origen del precio.
-- La exportación del ERP (líneas de venta de albaranes con la dirección de envío) se guarda en
-- albaran_lineas_erp con migracion.fn_cargar_albaran_lineas, solo desde el conector (como la carga
-- del Excel). Cada línea queda unida a su cliente y, si la dirección de envío coincide con un único
-- centro del cliente (código postal y dirección normalizada), a ese centro.
-- La propuesta de precio (fn_pedido_lineas_propuesta) toma, para cada artículo y cliente, el del
-- último pedido de KO-MTO y, si no hay, el del último albarán del ERP. Del albarán se propone el
-- precio unitario neto (PVP con su descuento), que es lo que pagó el cliente.
-- Nada se borra: repetir la carga no duplica (huella por línea).
-- Repositorio público: sin datos (los datos se cargan solo en Supabase, nunca aquí).

-- ---------------------------------------------------------------------------
-- 1. Tabla
-- ---------------------------------------------------------------------------
create table public.albaran_lineas_erp (
  id                   bigint generated always as identity primary key,
  huella               text not null unique,             -- md5 de la línea + nº de aparición
  cliente_id           bigint not null references public.clientes (id),
  centro_id            bigint references public.centros (id),
  fecha                date not null,
  albaran              text not null,
  referencia           text not null check (btrim(referencia) <> ''),
  descripcion          text not null default '',
  cantidad_centesimas  integer not null,                  -- negativa en abonos
  pvp_centimos         integer not null,
  dto_centesimas       integer not null default 0,        -- % de descuento × 100
  neto_centimos        integer not null,                  -- importe de la línea sin IVA
  cargado_en           timestamptz not null default now()
);
create index albaran_lineas_erp_cliente_ref_idx on public.albaran_lineas_erp (cliente_id, upper(referencia), fecha desc);
create index albaran_lineas_erp_centro_id_idx on public.albaran_lineas_erp (centro_id);
comment on table public.albaran_lineas_erp is
  'Líneas de albarán exportadas del ERP (#38): historial de precios por cliente y artículo. Solo lectura; se carga con migracion.fn_cargar_albaran_lineas.';

alter table public.albaran_lineas_erp enable row level security;
revoke all on public.albaran_lineas_erp from anon, authenticated;
grant select on public.albaran_lineas_erp to authenticated;
create policy oficina_lee on public.albaran_lineas_erp for select to authenticated
  using ((select public.fn_es_oficina()));

-- ---------------------------------------------------------------------------
-- 2. Carga (solo conector; ni la app ni service_role)
--    p_lineas: [{cliente, fecha (AAAA-MM-DD), albaran, referencia, descripcion, cantidad, pvp, dto,
--               neto, direccion, cp, poblacion, provincia, aparicion}, …] con números en formato 1234.56
--    aparicion: nº de veces que esa misma línea ha salido ya en la exportación COMPLETA (1, 2…),
--    calculado antes de partirla en lotes. Así dos líneas idénticas de un albarán son dos aunque
--    caigan en lotes distintos. Si falta, se numera dentro de la llamada (solo vale sin lotes).
-- ---------------------------------------------------------------------------
create function migracion.fn_normaliza_direccion(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(regexp_replace(translate(upper(coalesce(p, '')), 'ÁÉÍÓÚÜÑÀÈÌÒÙÇ', 'AEIOUUNAEIOUC'), '[^A-Z0-9]', '', 'g'), '')
$$;

create function migracion.fn_cargar_albaran_lineas(p_lineas jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_total    integer;
  v_nuevas   integer;
  v_sin_cli  integer;
begin
  if jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Se espera una lista de líneas';
  end if;
  v_total := jsonb_array_length(p_lineas);

  drop table if exists _l;
  create temp table _l on commit drop as
  select x.ord,
         btrim(x.l ->> 'cliente')                                  as cliente,
         (x.l ->> 'fecha')::date                                   as fecha,
         btrim(x.l ->> 'albaran')                                  as albaran,
         btrim(x.l ->> 'referencia')                               as referencia,
         coalesce(btrim(x.l ->> 'descripcion'), '')                as descripcion,
         round((x.l ->> 'cantidad')::numeric * 100)::integer       as cantidad_centesimas,
         round((x.l ->> 'pvp')::numeric * 100)::integer            as pvp_centimos,
         round(coalesce((x.l ->> 'dto')::numeric, 0) * 100)::integer as dto_centesimas,
         round((x.l ->> 'neto')::numeric * 100)::integer           as neto_centimos,
         btrim(x.l ->> 'cp')                                       as cp,
         migracion.fn_normaliza_direccion(x.l ->> 'direccion')     as dir_norm,
         md5((x.l - 'aparicion')::text)                            as h,
         (x.l ->> 'aparicion')::integer                            as aparicion
  from jsonb_array_elements(p_lineas) with ordinality as x(l, ord);

  -- Cliente por código del ERP (sin ceros a la izquierda, como en la carga del Excel)
  alter table _l add column cliente_id bigint, add column centro_id bigint, add column huella text;
  update _l set cliente_id = c.id
    from public.clientes c where ltrim(c.codigo_erp, '0') = ltrim(_l.cliente, '0');
  -- Centro: el único del cliente con ese CP y esa dirección (la corrección vigente manda sobre la ficha)
  update _l set centro_id = m.centro_id
    from (
      select l.ord, min(ce.id) as centro_id
      from _l l
      join public.centros ce on ce.cliente_id = l.cliente_id
      left join lateral (
        select max(cc.valor) filter (where cc.campo = 'direccion')     as direccion,
               max(cc.valor) filter (where cc.campo = 'codigo_postal') as codigo_postal
        from public.correcciones_centro cc where cc.centro_id = ce.id and cc.estado = 'VIGENTE'
      ) k on true
      where l.dir_norm is not null
        and coalesce(k.codigo_postal, ce.codigo_postal) = l.cp
        and migracion.fn_normaliza_direccion(coalesce(k.direccion, ce.direccion)) = l.dir_norm
      group by l.ord
      having count(*) = 1
    ) m
   where m.ord = _l.ord;
  -- Huella: la línea + cuántas veces ha salido ya igual en el fichero (dos líneas idénticas en un
  -- albarán son dos líneas)
  update _l set huella = n.h || '-' || coalesce(n.aparicion, n.rn)
    from (select ord, h, aparicion, row_number() over (partition by h order by ord) as rn from _l) n
   where n.ord = _l.ord;
  if exists (select 1 from _l group by huella having count(*) > 1) then
    raise exception 'Hay líneas repetidas con la misma aparición: revisa la numeración del lote';
  end if;

  select count(*) into v_sin_cli from _l where cliente_id is null;

  insert into public.albaran_lineas_erp (huella, cliente_id, centro_id, fecha, albaran, referencia, descripcion,
                                         cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos)
  select huella, cliente_id, centro_id, fecha, albaran, referencia, descripcion,
         cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos
  from _l
  where cliente_id is not null and nullif(referencia, '') is not null
  order by ord
  on conflict (huella) do nothing;
  get diagnostics v_nuevas = row_count;

  return jsonb_build_object(
    'lineas', v_total,
    'nuevas', v_nuevas,
    'ya_cargadas', v_total - v_sin_cli - v_nuevas,
    'sin_cliente_en_ko_mto', v_sin_cli,
    'con_centro', (select count(*) from _l where cliente_id is not null and centro_id is not null)
  );
end $$;

revoke all on function migracion.fn_normaliza_direccion(text) from public, anon, authenticated, service_role;
revoke all on function migracion.fn_cargar_albaran_lineas(jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Propuesta de líneas: segundo origen del precio (albaranes del ERP)
--    Cambia el tipo devuelto (columna nueva precio_origen), así que se vuelve a crear.
--    · Artículos y cantidades: los del último pedido del plan en KO-MTO.
--    · Precio de cada artículo: el del último pedido de KO-MTO del cliente (precio_origen = 'PEDIDO',
--      con el plan); si no hay ninguno, el del último albarán del ERP (precio_origen = 'ALBARAN',
--      precio unitario neto, solo líneas con cantidad y precio neto mayores que 0).
--    · Sin pedido anterior en el plan: los artículos del cliente con su último precio, sin cantidad
--      (origen = 'CLIENTE'); primero los del mismo centro.
-- ---------------------------------------------------------------------------
drop function public.fn_pedido_lineas_propuesta(text);
create function public.fn_pedido_lineas_propuesta(p_plan_id text)
returns table (orden smallint, referencia text, descripcion text, cantidad_centesimas integer,
               pvp_centimos integer, origen text, precio_plan_id text, precio_fecha date,
               precio_origen text)
language sql
stable
security invoker
set search_path = ''
as $$
  with cliente as (
    select ce.cliente_id, ce.id as centro_id
    from public.planes p join public.centros ce on ce.id = p.centro_id
    where p.id = p_plan_id
  ),
  candidatos as (
    -- Pedidos de KO-MTO del cliente
    select upper(pl.referencia) as ref, pl.referencia, pl.descripcion, pl.pvp_centimos,
           w.plan_id, pl.creado_en::date as fecha, pl.creado_en as momento, 'PEDIDO'::text as precio_origen,
           (p.centro_id = c.centro_id) as mismo_centro, pl.id as id_linea
    from public.pedido_lineas pl
    join public.trabajos w  on w.id = pl.trabajo_id and w.estado <> 'ANULADO'
    join public.planes p    on p.id = w.plan_id
    join public.centros ce  on ce.id = p.centro_id
    join cliente c          on c.cliente_id = ce.cliente_id
    where not pl.anulada
    union all
    -- Albaranes del ERP del cliente: precio unitario neto (PVP con su descuento)
    select upper(n.referencia), n.referencia, n.descripcion, n.neto_unitario,
           null::text, n.fecha, n.fecha::timestamptz, 'ALBARAN'::text,
           (n.centro_id = c.centro_id), n.id
    from (
      select a.*, round(a.pvp_centimos::numeric * (10000 - a.dto_centesimas) / 10000)::integer as neto_unitario
      from public.albaran_lineas_erp a
      where a.cantidad_centesimas > 0
    ) n
    join cliente c on c.cliente_id = n.cliente_id
    where n.neto_unitario > 0          -- sin abonos, ceros ni líneas bonificadas al 100 %
  ),
  precios as (
    -- El precio fijado en un pedido de KO-MTO manda; el albarán solo si no hay pedido (#117).
    select distinct on (k.ref) k.*
    from candidatos k
    -- Desempate por la línea más reciente (las de un mismo lote comparten creado_en).
    order by k.ref, (k.precio_origen = 'PEDIDO') desc, k.fecha desc, k.momento desc, k.id_linea desc
  ),
  ultimo as (
    select w.id
    from public.trabajos w
    where w.plan_id = p_plan_id and w.estado <> 'ANULADO'
      and exists (select 1 from public.pedido_lineas pl where pl.trabajo_id = w.id and not pl.anulada)
    order by w.abierto_en desc, w.id desc
    limit 1
  )
  select pl.orden, pl.referencia, pl.descripcion, pl.cantidad_centesimas,
         coalesce(pr.pvp_centimos, pl.pvp_centimos), 'ULTIMO_PEDIDO_PLAN'::text, pr.plan_id, pr.fecha,
         pr.precio_origen
  from public.pedido_lineas pl
  join ultimo u on u.id = pl.trabajo_id
  left join precios pr on pr.ref = upper(pl.referencia)
  where not pl.anulada
  union all
  select (row_number() over (order by (select bool_or(k.mismo_centro) from candidatos k where k.ref = pr.ref) desc,
                                      pr.fecha desc, pr.ref))::smallint,
         pr.referencia, pr.descripcion, null::integer, pr.pvp_centimos, 'CLIENTE'::text, pr.plan_id, pr.fecha,
         pr.precio_origen
  from precios pr
  where not exists (select 1 from ultimo)
  order by 1;
$$;
revoke all on function public.fn_pedido_lineas_propuesta(text) from public, anon;
grant execute on function public.fn_pedido_lineas_propuesta(text) to authenticated;
