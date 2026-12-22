-- Vuelta atrás de 20261222120000_fichaje_ajustes_where.sql.
--
-- Devuelve las tres funciones a su definición anterior (UPDATE sin WHERE). OJO: con eso vuelve el fallo «UPDATE requires
-- a WHERE clause» al poner en marcha el registro de jornada y al cambiar el técnico predeterminado desde la app.
-- No toca datos.

create or replace function public.fn_fichaje_ajustes_guardar(p_clave uuid, p_activo boolean, p_guardar_ubicacion boolean,
                                                  p_autor uuid default null, p_origen text default 'OFICINA')
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; a public.fichaje_ajustes;
  v_huella text := md5(jsonb_build_array('fichaje_ajustes_guardar', p_activo, p_guardar_ubicacion)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'fichaje_ajustes_guardar', v_huella);
  if v_prev is not null then return true; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración pone en marcha el registro de jornada'; end if;
  if p_activo is null or p_guardar_ubicacion is null then raise exception 'Faltan los ajustes'; end if;
  select * into a from public.fichaje_ajustes for update;
  update public.fichaje_ajustes set activo = p_activo, guardar_ubicacion = p_guardar_ubicacion,
         actualizado_en = now(), actualizado_por = v_quien.autor;
  perform public.fn_evento_registrar(p_clave, 'fichaje_ajustes_guardar', 'fichaje_ajustes', 'true',
    jsonb_build_object('antes', jsonb_build_object('activo', a.activo, 'guardar_ubicacion', a.guardar_ubicacion),
                       'despues', jsonb_build_object('activo', p_activo, 'guardar_ubicacion', p_guardar_ubicacion),
                       'peticion', v_huella), p_origen, v_quien.autor);
  return true;
end $$;

create or replace function public.fn_ajuste_tecnico_predeterminado(p_clave uuid, p_tecnico_id uuid, p_autor uuid default null, p_origen text default 'OFICINA')
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_quien record; v_antes uuid; v_huella text := md5(jsonb_build_array('ajuste_tecnico_predeterminado', p_tecnico_id)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'ajuste_tecnico_predeterminado', v_huella);
  if v_prev is not null then return true; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia el técnico predeterminado'; end if;
  perform public.fn_tecnico_activo_o_nulo(p_tecnico_id);
  select a.tecnico_predeterminado_id into v_antes from public.ajustes_empresa a for update;
  if v_antes is not distinct from p_tecnico_id then raise exception 'No hay cambios'; end if;
  update public.ajustes_empresa set tecnico_predeterminado_id = p_tecnico_id, actualizado_en = now(), actualizado_por = v_quien.autor;
  perform public.fn_evento_registrar(p_clave, 'ajuste_tecnico_predeterminado', 'ajustes_empresa', 'empresa',
    jsonb_build_object('antes', v_antes, 'despues', p_tecnico_id, 'peticion', v_huella), p_origen, v_quien.autor);
  return true;
end $$;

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
