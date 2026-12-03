-- KO-MTO · Encargo #38 · Carga del historial de albaranes: regla del 40000 y huella estable.
-- 1. Las cuotas de mantenimiento sin código de artículo se cargan con el artículo 40000 (decisión de
--    administración del 01/12/2026). Antes se aplicó a mano en una carga complementaria.
-- 2. La huella de cada línea se calcula con sus datos de venta (cliente, fecha, albarán, artículo,
--    descripción, cantidad, PVP, descuento y neto) + su aparición, no con el texto de la petición:
--    si la exportación del ERP añade o quita una columna (dirección, población…), una recarga no
--    duplica. Las huellas ya guardadas se recalculan con la misma fórmula, conservando su aparición.
-- 3. El resumen cuenta aparte las líneas sin código que no se cargan.
-- 4. Las coincidencias históricas ambiguas se conservan y se registran para revisión (#135).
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

-- El sufijo antiguo identifica la aparición en la exportación completa, incluso por lotes.
-- Si coinciden base y aparición de formatos distintos, el historial carece de un identificador
-- de exportación que pruebe que son copias. Se conservan y señalan todas las filas del grupo.
alter table public.albaran_lineas_erp
  add column huella_ambigua boolean not null default false;

create function migracion.fn_albaran_huellas_recalcular()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_dudosas bigint[];
  v_cambiadas integer;
begin
  drop table if exists pg_temp.albaran_huellas;
  create temp table albaran_huellas on commit drop as
  with historico as (
    select a.id, a.huella, a.huella_ambigua,
           substring(a.huella from '[0-9]+$')::bigint as aparicion,
           migracion.fn_albaran_linea_clave(c.codigo_erp, a.fecha, a.albaran, a.referencia, a.descripcion,
                                            a.cantidad_centesimas, a.pvp_centimos, a.dto_centesimas,
                                            a.neto_centimos) as base
    from public.albaran_lineas_erp a
    join public.clientes c on c.id = a.cliente_id
  ),
  numeradas as (
    select h.*,
           row_number() over (partition by base, aparicion order by id) as coincidencia,
           max(aparicion) over (partition by base) as ultima_aparicion
    from historico h
  )
  select id, huella,
         base || '-' || case
           when coincidencia = 1 then aparicion
           else ultima_aparicion + count(*) filter (where coincidencia > 1)
                  over (partition by base order by aparicion, id)
         end as nueva_huella,
         huella_ambigua,
         bool_or(coincidencia > 1) over (partition by base) as ambigua
  from numeradas;

  -- Liberar primero las claves antiguas que cambian evita colisiones en la restricción única.
  update public.albaran_lineas_erp a
     set huella = 'recalculo-' || a.id
    from pg_temp.albaran_huellas h
   where a.id = h.id and h.huella <> h.nueva_huella;

  update public.albaran_lineas_erp a
     set huella = h.nueva_huella, huella_ambigua = h.huella_ambigua or h.ambigua
    from pg_temp.albaran_huellas h
   where a.id = h.id and (h.huella <> h.nueva_huella or (h.ambigua and not h.huella_ambigua));

  select count(*) filter (where huella <> nueva_huella),
         array_agg(id order by id) filter (where ambigua and not huella_ambigua)
    into v_cambiadas, v_dudosas
    from pg_temp.albaran_huellas;

  if v_dudosas is not null then
    perform public.fn_evento_registrar(
      gen_random_uuid(), 'albaran_lineas_huella_ambigua', 'albaran_lineas_erp', cardinality(v_dudosas)::text,
      jsonb_build_object('lineas', to_jsonb(v_dudosas),
                         'criterio', 'apariciones históricas coincidentes sin identificador de exportación'),
      'MIGRACION', null);
  end if;
  return jsonb_build_object('huellas_recalculadas', v_cambiadas,
                            'dudosas', coalesce(cardinality(v_dudosas), 0));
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
  -- Calcular la aparición por huella de venta en la exportación completa antes de partirla
  -- en lotes. Para un solo lote se puede omitir.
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
  -- Completar el centro solo si la aparición se pudo identificar sin ambigüedad.
  update public.albaran_lineas_erp a
     set centro_id = l.centro_id
    from _l l
   where a.huella = l.huella and not a.huella_ambigua and a.centro_id is null and l.centro_id is not null;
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
