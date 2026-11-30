-- KO-MTO · Encargo #50 · Fichero de pedidos para el ERP (importación de pedidos desde fichero).
-- No se escribe en el ERP: se genera el fichero y administración lo importa.
--
-- Formato (documento «Importación de pedidos de cliente desde fichero» del ERP):
--   ANSI (cp1252), separador «;», fin de línea CRLF; cantidades e importes × 100, sin miles ni decimales.
--   Cabecera (TIPO 1), 21 campos:
--     1 TIPO=1 · 2 NIF/DNI · 3 NOMBRE · 4 DIRECCIÓN · 5 CP · 6 POBLACIÓN · 7 PROVINCIA · 8 TELEFONO ·
--     9 MOVIL · 10 FAX · 11 E-MAIL · 12 SPEDIDO · 13 ESDIRECCION · 14 CODCLIENTE · 15 CONTACTO ·
--     16 FECHAPEDIDO (DD-MM-AAAA) · 17 FECHAENTREGA · 18 COMENTARIO · 19 SREFENCIA · 20 LISTAPRECIOS ·
--     21 CODTRANSPOR
--   Línea (TIPO 2), 5 campos: 1 TIPO=2 · 2 REFERENCIA · 3 DESCRIPCION · 4 CANTIDAD×100 · 5 PVP×100
--
-- Reglas de KO-MTO (heredadas del Excel):
--   un pedido por trabajo; SPEDIDO = «SAT <año>»; SREFENCIA = ID del plan;
--   NIF de la dirección = C<cliente>X<nn> (dirección de envío ya dada de alta: ESDIRECCION = 1 y
--   CODCLIENTE = código del cliente en el ERP); la serie 2 va en la ficha del cliente del ERP, no en el fichero.
--   Datos de la dirección: corrección VIGENTE de correcciones_centro y, si no hay, la ficha del centro.
--
-- Funciones (SECURITY INVOKER: respetan los permisos por fila de quien llama):
--   fn_pedidos_campo(text)                   limpia un campo (sin «;» ni saltos; lo que no cabe en cp1252 → «?»)
--   fn_pedidos_contenido(...)                el texto del fichero (para ver o probar)
--   fn_pedidos_fichero_cp1252(...)           los bytes del fichero, ya en cp1252
--   fn_pedidos_generar(clave, ...)           registra el fichero en pedidos_ficheros (+ evento) con sus bytes;
--                                            repetir la misma clave devuelve EXACTAMENTE los mismos bytes
--                                            (los guardados), aunque luego cambien los datos o se anule el trabajo
--
-- pedidos_ficheros gana la columna `contenido` (bytea): el fichero tal como se generó.
-- Repositorio público: sin datos.

alter table public.pedidos_ficheros add column contenido bytea;
comment on column public.pedidos_ficheros.contenido is
  'Bytes del fichero tal como se generó (cp1252). Es lo que se importó o se va a importar en el ERP.';

-- ---------------------------------------------------------------------------
-- Un campo del fichero
-- ---------------------------------------------------------------------------

create function public.fn_pedidos_campo(p_valor text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    regexp_replace(
      regexp_replace(
        btrim(regexp_replace(p_valor, '[;\t\r\n]+', ' ', 'g')),
        ' {2,}', ' ', 'g'),
      -- Lo que no existe en cp1252 (emojis, otros alfabetos, controles) se sustituye por «?».
      '[^\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]', '?', 'g'),
    '');
$$;

comment on function public.fn_pedidos_campo(text) is
  'Limpia un campo del fichero de pedidos: sin «;» ni saltos de línea, espacios simples, y «?» en lo que no cabe en cp1252.';

-- ---------------------------------------------------------------------------
-- Contenido del fichero
-- ---------------------------------------------------------------------------

create function public.fn_pedidos_contenido(
  p_trabajo_ids    bigint[],
  p_fecha          date,
  p_referencia     text    default '',
  p_pvp_centimos   integer default 0
)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_ids     bigint[];
  v_id      bigint;
  v_lineas  text[] := '{}';
  r         record;
  c         text;
begin
  select array_agg(distinct t order by t) into v_ids
  from unnest(p_trabajo_ids) t where t is not null;
  if v_ids is null then
    raise exception 'No hay trabajos para el fichero de pedidos';
  end if;
  if p_fecha is null then
    raise exception 'Falta la fecha del pedido';
  end if;
  if p_pvp_centimos is null or p_pvp_centimos < 0 then
    raise exception 'El precio (en céntimos) no puede ser negativo ni vacío';
  end if;

  select t into v_id from unnest(v_ids) t
  where not exists (select 1 from public.trabajos w where w.id = t) limit 1;
  if found then
    raise exception 'El trabajo % no existe (o no tienes permiso para verlo)', v_id;
  end if;
  select w.id into v_id from public.trabajos w where w.id = any (v_ids) and w.estado = 'ANULADO' limit 1;
  if found then
    raise exception 'El trabajo % está anulado: no lleva pedido', v_id;
  end if;
  -- Alcance vigente 0 (ajustado a cero): no hay nada que pedir. Sin cantidad (null) sí: va 1.
  select a.trabajo_id into v_id
  from (
    select distinct on (x.trabajo_id) x.trabajo_id, x.cantidad
    from public.trabajo_alcance x
    where x.trabajo_id = any (v_ids)
    order by x.trabajo_id, x.id desc
  ) a
  where a.cantidad = 0
  limit 1;
  if found then
    raise exception 'El trabajo % tiene el alcance en 0: no lleva pedido', v_id;
  end if;

  for r in
    with alcance as (
      -- Alcance vigente: el último registro (el id respeta el orden de aplicación).
      select distinct on (a.trabajo_id) a.trabajo_id, a.cantidad, a.descripcion
      from public.trabajo_alcance a
      where a.trabajo_id = any (v_ids)
      order by a.trabajo_id, a.id desc
    )
    select
      w.id, w.plan_id, w.tipo,
      cl.codigo_erp, ce.numero,
      coalesce(ce.nombre, cl.nombre)                       as nombre,
      coalesce(k.direccion, ce.direccion)                  as direccion,
      coalesce(k.codigo_postal, ce.codigo_postal)          as codigo_postal,
      coalesce(k.poblacion, ce.poblacion)                  as poblacion,
      coalesce(k.provincia, ce.provincia)                  as provincia,
      coalesce(k.telefono, ce.telefono)                    as telefono,
      coalesce(k.email, ce.email)                          as email,
      coalesce(k.contacto, ce.contacto)                    as contacto,
      al.cantidad,
      coalesce(al.descripcion, p.descripcion_equipos)      as descripcion
    from public.trabajos w
    join public.planes p    on p.id = w.plan_id
    join public.centros ce  on ce.id = p.centro_id
    join public.clientes cl on cl.id = ce.cliente_id
    left join alcance al    on al.trabajo_id = w.id
    left join lateral (
      select
        max(cc.valor) filter (where cc.campo = 'direccion')      as direccion,
        max(cc.valor) filter (where cc.campo = 'codigo_postal')  as codigo_postal,
        max(cc.valor) filter (where cc.campo = 'poblacion')      as poblacion,
        max(cc.valor) filter (where cc.campo = 'provincia')      as provincia,
        max(cc.valor) filter (where cc.campo = 'telefono')       as telefono,
        max(cc.valor) filter (where cc.campo = 'email')          as email,
        max(cc.valor) filter (where cc.campo = 'contacto')       as contacto
      from public.correcciones_centro cc
      where cc.centro_id = ce.id and cc.estado = 'VIGENTE'
    ) k on true
    where w.id = any (v_ids)
    order by w.id
  loop
    -- Cabecera: 21 campos
    c := array_to_string(array[
      '1',                                                                   -- 1 TIPO
      upper(replace('C' || r.codigo_erp || 'X' || r.numero, ' ', '')),       -- 2 NIF de la dirección
      public.fn_pedidos_campo(r.nombre),                                     -- 3 NOMBRE
      public.fn_pedidos_campo(r.direccion),                                  -- 4 DIRECCIÓN
      public.fn_pedidos_campo(r.codigo_postal),                              -- 5 CP
      public.fn_pedidos_campo(r.poblacion),                                  -- 6 POBLACIÓN
      public.fn_pedidos_campo(r.provincia),                                  -- 7 PROVINCIA
      public.fn_pedidos_campo(r.telefono),                                   -- 8 TELEFONO
      '',                                                                    -- 9 MOVIL
      '',                                                                    -- 10 FAX
      public.fn_pedidos_campo(r.email),                                      -- 11 E-MAIL
      'SAT ' || extract(year from p_fecha)::int::text,                       -- 12 SPEDIDO
      '1',                                                                   -- 13 ESDIRECCION
      (r.codigo_erp::integer)::text,                                         -- 14 CODCLIENTE
      public.fn_pedidos_campo(r.contacto),                                   -- 15 CONTACTO
      to_char(p_fecha, 'DD-MM-YYYY'),                                        -- 16 FECHAPEDIDO
      '',                                                                    -- 17 FECHAENTREGA
      'KO-MTO trabajo ' || r.id::text,                                       -- 18 COMENTARIO
      r.plan_id,                                                             -- 19 SREFENCIA
      '0',                                                                   -- 20 LISTAPRECIOS
      '0'                                                                    -- 21 CODTRANSPOR
    ], ';');
    v_lineas := v_lineas || c;

    -- Línea: 5 campos. Sin cantidad en el alcance (null) → 1 (se factura «mantenimiento equipos
    -- de ozono»). El alcance 0 ya se ha rechazado arriba.
    c := array_to_string(array[
      '2',
      public.fn_pedidos_campo(p_referencia),
      public.fn_pedidos_campo(
        case r.tipo when 'REPARACION' then 'Reparación equipos de ozono' else 'Mantenimiento equipos de ozono' end
        || coalesce(' · ' || nullif(btrim(r.descripcion), ''), '')),
      (coalesce(r.cantidad, 1) * 100)::text,
      p_pvp_centimos::text
    ], ';');
    v_lineas := v_lineas || c;
  end loop;

  return array_to_string(v_lineas, E'\r\n') || E'\r\n';
end $$;

comment on function public.fn_pedidos_contenido(bigint[], date, text, integer) is
  'Texto del fichero de importación de pedidos del ERP: una cabecera (21 campos) y una línea (5) por trabajo.';

create function public.fn_pedidos_fichero_cp1252(
  p_trabajo_ids    bigint[],
  p_fecha          date,
  p_referencia     text    default '',
  p_pvp_centimos   integer default 0
)
returns bytea
language sql
stable
security invoker
set search_path = ''
as $$
  select convert_to(public.fn_pedidos_contenido(p_trabajo_ids, p_fecha, p_referencia, p_pvp_centimos), 'WIN1252');
$$;

comment on function public.fn_pedidos_fichero_cp1252(bigint[], date, text, integer) is
  'Bytes del fichero de pedidos en cp1252 (ANSI), listos para guardar e importar en el ERP.';

-- ---------------------------------------------------------------------------
-- Generar y registrar el fichero
-- ---------------------------------------------------------------------------

create function public.fn_pedidos_generar(
  p_clave          uuid,
  p_trabajo_ids    bigint[],
  p_fecha          date,
  p_referencia     text    default '',
  p_pvp_centimos   integer default 0,
  p_autor          uuid    default null
)
returns table (fichero_id bigint, nombre_fichero text, contenido bytea)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_registro  text;
  v_id        bigint;
  v_ids       bigint[];
  v_nombre    text;
begin
  if p_clave is null then
    raise exception 'Falta la clave de la operación';
  end if;

  -- Repetir la misma operación devuelve el mismo fichero: los bytes guardados, sin recalcular.
  select e.registro_id into v_registro
  from public.eventos e where e.clave_operacion = p_clave;
  if found then
    if not exists (select 1 from public.eventos e where e.clave_operacion = p_clave and e.tipo = 'pedidos_generar') then
      raise exception 'La clave % ya se usó en otra operación', p_clave;
    end if;
    return query
      select f.id, f.nombre_fichero, f.contenido
      from public.pedidos_ficheros f where f.id = v_registro::bigint;
    return;
  end if;

  select array_agg(distinct t order by t) into v_ids from unnest(p_trabajo_ids) t where t is not null;
  -- Valida y genera antes de registrar nada: si algo falla, no queda ningún fichero a medias.
  contenido := public.fn_pedidos_fichero_cp1252(v_ids, p_fecha, p_referencia, p_pvp_centimos);

  insert into public.pedidos_ficheros (nombre_fichero, trabajo_ids, generado_por, contenido)
  values ('pendiente-' || p_clave::text, v_ids, p_autor, contenido)
  returning id into v_id;
  v_nombre := 'PEDIDOS_KO-MTO_' || to_char(p_fecha, 'YYYYMMDD') || '_' || lpad(v_id::text, 5, '0') || '.txt';
  update public.pedidos_ficheros set nombre_fichero = v_nombre where id = v_id;

  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
  values (p_clave, 'pedidos_generar', 'pedidos_ficheros', v_id::text,
          jsonb_build_object('fecha', p_fecha, 'referencia', coalesce(p_referencia, ''),
                             'pvp_centimos', p_pvp_centimos, 'trabajos', to_jsonb(v_ids)),
          'OFICINA', p_autor);

  fichero_id := v_id;
  nombre_fichero := v_nombre;
  return next;
end $$;

comment on function public.fn_pedidos_generar(uuid, bigint[], date, text, integer, uuid) is
  'Registra un fichero de pedidos (pedidos_ficheros + evento) y devuelve sus bytes en cp1252. Misma clave → mismo fichero.';

-- ---------------------------------------------------------------------------
-- Permisos: la app (authenticated) sí; anónimos, nada
-- ---------------------------------------------------------------------------

revoke all on function public.fn_pedidos_campo(text) from public, anon;
revoke all on function public.fn_pedidos_contenido(bigint[], date, text, integer) from public, anon;
revoke all on function public.fn_pedidos_fichero_cp1252(bigint[], date, text, integer) from public, anon;
revoke all on function public.fn_pedidos_generar(uuid, bigint[], date, text, integer, uuid) from public, anon;
grant execute on function public.fn_pedidos_campo(text) to authenticated;
grant execute on function public.fn_pedidos_contenido(bigint[], date, text, integer) to authenticated;
grant execute on function public.fn_pedidos_fichero_cp1252(bigint[], date, text, integer) to authenticated;
grant execute on function public.fn_pedidos_generar(uuid, bigint[], date, text, integer, uuid) to authenticated;
