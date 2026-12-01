-- KO-MTO · Encargo #38 · Carga del historial de albaranes: regla del 40000 y huella estable.
-- 1. Las cuotas de mantenimiento sin código de artículo se cargan con el artículo 40000 (decisión de
--    administración del 01/12/2026). Antes se aplicó a mano en una carga complementaria.
-- 2. La huella de cada línea se calcula con sus datos de venta (cliente, fecha, albarán, artículo,
--    descripción, cantidad, PVP, descuento y neto) + su aparición, no con el texto de la petición:
--    si la exportación del ERP añade o quita una columna (dirección, población…), una recarga no
--    duplica. Las huellas ya guardadas se recalculan con la misma fórmula, conservando su aparición.
-- 3. El resumen cuenta aparte las líneas sin código que no se cargan.
-- 4. Copias de una misma línea cargadas con formatos distintos: se marcan (duplicada_de), no se borran,
--    y no cuentan en la propuesta de precio (revisión de #135).
-- Repositorio público: sin datos.

create function migracion.fn_albaran_linea_clave(
  p_cliente text, p_fecha date, p_albaran text, p_referencia text, p_descripcion text,
  p_cantidad_centesimas integer, p_pvp_centimos integer, p_dto_centesimas integer, p_neto_centimos integer
)
returns text
language sql
immutable
set search_path = ''
as $$
  select md5(concat_ws('|', ltrim(btrim(coalesce(p_cliente, '')), '0'), p_fecha::text, btrim(coalesce(p_albaran, '')),
                       upper(btrim(coalesce(p_referencia, ''))), btrim(coalesce(p_descripcion, '')),
                       p_cantidad_centesimas::text, p_pvp_centimos::text, p_dto_centesimas::text, p_neto_centimos::text))
$$;
revoke all on function migracion.fn_albaran_linea_clave(text, date, text, text, text, integer, integer, integer, integer)
  from public, anon, authenticated, service_role;

-- Huellas ya guardadas: se recalculan con la nueva fórmula (revisión de #135).
-- El sufijo antiguo no sirve como numeración: la carga anterior numeraba por todas las columnas
-- recibidas, así que dos líneas legítimas con los mismos datos de venta y distinta dirección podían
-- tener las dos aparición 1. Criterio explícito:
--   · Dentro de una misma carga (mismo cargado_en), las líneas con los mismos datos de venta son
--     líneas distintas: se numeran 1, 2, 3… por orden de carga. Nunca se marcan como copia.
--   · Entre cargas distintas, la línea n de una carga y la línea n de otra son la misma venta cargada
--     dos veces: se conserva la primera cargada (id menor) y las otras se marcan con duplicada_de
--     (nada se borra) y un evento.
--   · Caso dudoso: si las dos tienen centro y es distinto, no se da por copia; se conservan las dos
--     (huella propia «-dudosa-id») y se cuentan en el evento para revisarlas.
--   · Si la conservada no tiene centro y sus copias aportan uno único, lo recupera.
alter table public.albaran_lineas_erp
  add column duplicada_de bigint references public.albaran_lineas_erp (id);
comment on column public.albaran_lineas_erp.duplicada_de is
  'Copia de otra línea cargada antes con otro formato de exportación (#135): no cuenta como venta.';
create index albaran_lineas_erp_duplicada_de_idx on public.albaran_lineas_erp (duplicada_de);

create function migracion.fn_albaran_huellas_recalcular()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_dup  bigint[];
  v_dud  bigint[];
  v_cam  integer;
begin
  drop table if exists _h;
  create temp table _h on commit drop as
  select a.id, a.centro_id,
         migracion.fn_albaran_linea_clave(c.codigo_erp, a.fecha, a.albaran, a.referencia, a.descripcion,
                                          a.cantidad_centesimas, a.pvp_centimos, a.dto_centesimas,
                                          a.neto_centimos) as base,
         a.cargado_en
  from public.albaran_lineas_erp a
  join public.clientes c on c.id = a.cliente_id
  where a.duplicada_de is null;
  -- Aparición dentro de su carga
  alter table _h add column ap bigint, add column primera bigint, add column tipo text;
  update _h set ap = m.ap
    from (select id, row_number() over (partition by base, cargado_en order by id) as ap from _h) m
   where m.id = _h.id;
  update _h set primera = m.primera
    from (select id, min(id) over (partition by base, ap) as primera from _h) m
   where m.id = _h.id;
  update _h set tipo = case
      when _h.primera = _h.id then 'CONSERVADA'
      when _h.centro_id is not null and k.centro_id is not null and _h.centro_id <> k.centro_id then 'DUDOSA'
      else 'COPIA' end
    from _h k
   where k.id = _h.primera;

  -- Primero las copias y las dudosas, para que dejen libre la huella de la conservada
  update public.albaran_lineas_erp a
     set duplicada_de = h.primera, huella = h.base || '-' || h.ap || '-copia-' || a.id
    from _h h
   where h.id = a.id and h.tipo = 'COPIA';
  update public.albaran_lineas_erp a
     set huella = h.base || '-' || h.ap || '-dudosa-' || a.id
    from _h h
   where h.id = a.id and h.tipo = 'DUDOSA' and a.huella <> h.base || '-' || h.ap || '-dudosa-' || a.id;
  select array_agg(id order by id) filter (where tipo = 'COPIA'),
         array_agg(id order by id) filter (where tipo = 'DUDOSA')
    into v_dup, v_dud from _h;

  update public.albaran_lineas_erp a
     set centro_id = k.centro_id
    from (
      select h.primera, min(h.centro_id) as centro_id
      from _h h
      where h.tipo = 'COPIA' and h.centro_id is not null
      group by h.primera
      having count(distinct h.centro_id) = 1
    ) k
   where a.id = k.primera and a.centro_id is null;

  update public.albaran_lineas_erp a
     set huella = h.base || '-' || h.ap
    from _h h
   where h.id = a.id and h.tipo = 'CONSERVADA' and a.huella <> h.base || '-' || h.ap;
  get diagnostics v_cam = row_count;

  if v_dup is not null or v_dud is not null then
    perform public.fn_evento_registrar(
      gen_random_uuid(), 'albaran_lineas_duplicadas', 'albaran_lineas_erp', coalesce(cardinality(v_dup), 0)::text,
      jsonb_build_object('copias', coalesce(to_jsonb(v_dup), '[]'::jsonb), 'dudosas', coalesce(to_jsonb(v_dud), '[]'::jsonb),
                         'criterio', 'misma venta en cargas distintas: se conserva la primera cargada; con centros distintos, se conservan las dos'),
      'MIGRACION', null);
  end if;
  return jsonb_build_object('huellas_recalculadas', v_cam, 'copias_marcadas', coalesce(cardinality(v_dup), 0),
                            'dudosas', coalesce(cardinality(v_dud), 0));
end $$;
revoke all on function migracion.fn_albaran_huellas_recalcular() from public, anon, authenticated, service_role;

select migracion.fn_albaran_huellas_recalcular();

create or replace function migracion.fn_cargar_albaran_lineas(p_lineas jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_total    integer;
  v_nuevas   integer;
  v_sin_cli  integer;
  v_sin_ref  integer;
  v_centro   integer;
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
         btrim(coalesce(x.l ->> 'referencia', ''))                 as referencia,
         coalesce(btrim(x.l ->> 'descripcion'), '')                as descripcion,
         round((x.l ->> 'cantidad')::numeric * 100)::integer       as cantidad_centesimas,
         round((x.l ->> 'pvp')::numeric * 100)::integer            as pvp_centimos,
         round(coalesce((x.l ->> 'dto')::numeric, 0) * 100)::integer as dto_centesimas,
         round((x.l ->> 'neto')::numeric * 100)::integer           as neto_centimos,
         btrim(x.l ->> 'cp')                                       as cp,
         migracion.fn_normaliza_direccion(x.l ->> 'direccion')     as dir_norm,
         (x.l ->> 'aparicion')::integer                            as aparicion
  from jsonb_array_elements(p_lineas) with ordinality as x(l, ord);

  -- Cuotas de mantenimiento sin código de artículo: artículo 40000 (decisión de administración del
  -- 01/12/2026, docs/DECISIONES.md). Solo con cantidad y precio neto > 0 y «MANTENIMIENTO» en la
  -- descripción; el resto de líneas sin código no se cargan.
  update _l set referencia = '40000'
   where referencia = '' and cantidad_centesimas > 0
     and round(pvp_centimos::numeric * (10000 - dto_centesimas) / 10000) > 0
     and upper(descripcion) like '%MANTENIMIENTO%';

  -- Cliente por código del ERP (sin ceros a la izquierda, como en la carga del Excel)
  alter table _l add column cliente_id bigint, add column centro_id bigint, add column huella text,
                 add column h text;
  -- Identidad de la línea: sus datos de venta, no las columnas que traiga la exportación
  -- (añadir o quitar una columna del ERP no duplica nada).
  update _l set h = migracion.fn_albaran_linea_clave(cliente, fecha, albaran, referencia, descripcion,
                                                    cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos);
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
  select count(*) into v_sin_ref from _l where cliente_id is not null and referencia = '';

  insert into public.albaran_lineas_erp (huella, cliente_id, centro_id, fecha, albaran, referencia, descripcion,
                                         cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos)
  select huella, cliente_id, centro_id, fecha, albaran, referencia, descripcion,
         cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos
  from _l
  where cliente_id is not null and referencia <> ''
  order by ord
  on conflict (huella) do nothing;
  get diagnostics v_nuevas = row_count;
  -- Una recarga con dirección completa el centro de una línea ya cargada sin él (revisión de #135)
  update public.albaran_lineas_erp a
     set centro_id = l.centro_id
    from _l l
   where a.huella = l.huella and a.centro_id is null and l.centro_id is not null;
  get diagnostics v_centro = row_count;

  return jsonb_build_object(
    'lineas', v_total,
    'nuevas', v_nuevas,
    'ya_cargadas', v_total - v_sin_cli - v_sin_ref - v_nuevas,
    'sin_cliente_en_ko_mto', v_sin_cli,
    'sin_codigo_no_cargadas', v_sin_ref,
    'centro_completado', v_centro,
    'con_centro', (select count(*) from _l where cliente_id is not null and centro_id is not null)
  );
end $$;


revoke all on function migracion.fn_cargar_albaran_lineas(jsonb) from public, anon, authenticated, service_role;

-- Propuesta de precio (#117): igual que antes, sin contar las copias marcadas (#135).
create or replace function public.fn_pedido_lineas_propuesta(p_plan_id text)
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
      where a.cantidad_centesimas > 0 and a.duplicada_de is null   -- las copias (#135) no cuentan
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
