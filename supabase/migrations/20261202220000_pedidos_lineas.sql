-- KO-MTO · Encargo #117 · Pedidos con líneas por artículo, precio y «Su pedido»; formato de 23 campos.
-- Decisiones de administración del 01/12/2026 y respuesta del proveedor del ERP (#53):
--   · El pedido se genera antes de la visita: un pedido por trabajo, con una o varias LÍNEAS (una por
--     artículo del ERP: referencia, descripción, cantidad y precio unitario). El precio lo pone
--     administración; la propuesta es el último precio usado en ese plan.
--   · S/Pedido (campo 12) = número de pedido del cliente si lo ha dado; si no, «SAT <año>».
--   · Cabecera de 23 campos: 22 = País (ISO, «ES»), 23 = Zona del ERP (dos niveles, NN.NN).
--     Vacíos: el ERP conserva lo que tenga la dirección de envío.
--   · Campo 11 (e-mail) siempre vacío: el ERP busca la dirección de envío por NIF y, si no, por e-mail;
--     con el e-mail vacío solo puede encontrarla por el NIF C<cliente>X<nn> del centro.
--   · fn_pedidos_preparar: abre los trabajos de varios planes, guarda sus líneas y genera el fichero
--     en una sola operación con clave (reintentar no duplica trabajos, líneas ni ficheros).
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- 1. Datos
-- ---------------------------------------------------------------------------
alter table public.trabajos add column su_pedido text;
comment on column public.trabajos.su_pedido is 'Número de pedido del cliente (S/Pedido del ERP). Vacío: «SAT <año>».';

create table public.pedido_lineas (
  id                   bigint generated always as identity primary key,
  trabajo_id           bigint not null references public.trabajos (id),
  orden                smallint not null default 1,
  referencia           text not null check (btrim(referencia) <> ''),
  descripcion          text not null default '',
  cantidad_centesimas  integer not null check (cantidad_centesimas > 0),
  pvp_centimos         integer not null check (pvp_centimos >= 0),
  anulada              boolean not null default false,
  autor                uuid references public.usuarios (id),
  creado_en            timestamptz not null default now()
);
create index pedido_lineas_trabajo_id_idx on public.pedido_lineas (trabajo_id) where not anulada;
create index pedido_lineas_autor_idx on public.pedido_lineas (autor);
comment on table public.pedido_lineas is
  'Líneas del pedido de cada trabajo (#117): artículo del ERP, cantidad × 100 y precio unitario en céntimos. Nada se borra: al cambiarlas, las anteriores quedan anuladas.';

alter table public.pedido_lineas enable row level security;
revoke all on public.pedido_lineas from anon, authenticated;
grant select on public.pedido_lineas to authenticated;
create policy oficina_lee on public.pedido_lineas for select to authenticated
  using ((select public.fn_es_oficina()));

-- ---------------------------------------------------------------------------
-- 2. Guardar las líneas y «Su pedido» de un trabajo (oficina y administración)
--    p_lineas: [{referencia, descripcion, cantidad_centesimas, pvp_centimos}, …] en su orden.
--    No se cambian si el trabajo ya está en un fichero vigente (hay que retirarlo antes, #51).
-- ---------------------------------------------------------------------------
create function public.fn_pedido_lineas_guardar(
  p_clave uuid, p_trabajo_id bigint, p_lineas jsonb, p_su_pedido text default null,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev    text;
  v_quien   record;
  v_trabajo public.trabajos;
  v_antes   jsonb;
  v_n       integer;
  v_huella  text := md5(jsonb_build_array('pedido_lineas_guardar', p_trabajo_id, p_lineas, p_su_pedido)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'pedido_lineas_guardar', v_huella);
  if v_prev is not null then
    return (select count(*)::int from public.pedido_lineas pl where pl.trabajo_id = v_prev::bigint and not pl.anulada);
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración preparan pedidos';
  end if;
  select * into v_trabajo from public.trabajos w where w.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  if v_trabajo.estado = 'ANULADO' then
    raise exception 'El trabajo % está anulado: no lleva pedido', p_trabajo_id;
  end if;
  if exists (select 1 from public.pedidos_ficheros f
             where p_trabajo_id = any (f.trabajo_ids) and f.estado <> 'ANULADO') then
    raise exception 'El trabajo % ya está en un fichero de pedidos: retíralo antes de cambiar sus líneas', p_trabajo_id;
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El pedido necesita al menos una línea';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_lineas) as x(referencia text, cantidad_centesimas integer, pvp_centimos integer)
    where nullif(btrim(x.referencia), '') is null or x.cantidad_centesimas is null or x.cantidad_centesimas <= 0
       or x.pvp_centimos is null or x.pvp_centimos < 0
  ) then
    raise exception 'Cada línea necesita referencia, cantidad mayor que 0 y precio (0 o más)';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('referencia', pl.referencia, 'descripcion', pl.descripcion,
                                               'cantidad_centesimas', pl.cantidad_centesimas,
                                               'pvp_centimos', pl.pvp_centimos) order by pl.orden, pl.id), '[]')
    into v_antes from public.pedido_lineas pl where pl.trabajo_id = p_trabajo_id and not pl.anulada;

  update public.pedido_lineas set anulada = true where trabajo_id = p_trabajo_id and not anulada;
  insert into public.pedido_lineas (trabajo_id, orden, referencia, descripcion, cantidad_centesimas, pvp_centimos, autor)
  select p_trabajo_id, x.ord, btrim(x.referencia), coalesce(btrim(x.descripcion), ''), x.cantidad_centesimas,
         x.pvp_centimos, v_quien.autor
  from rows from (jsonb_to_recordset(p_lineas)
         as (referencia text, descripcion text, cantidad_centesimas integer, pvp_centimos integer)) with ordinality
       as x(referencia, descripcion, cantidad_centesimas, pvp_centimos, ord);
  get diagnostics v_n = row_count;

  update public.trabajos set su_pedido = nullif(btrim(p_su_pedido), '') where id = p_trabajo_id;

  perform public.fn_evento_registrar(
    p_clave, 'pedido_lineas_guardar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('antes', v_antes, 'despues', p_lineas,
                       'su_pedido', jsonb_build_object('antes', v_trabajo.su_pedido, 'despues', nullif(btrim(p_su_pedido), '')),
                       'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Propuesta de líneas para un plan: artículos y cantidades del último pedido del plan, con el
--    último precio de cada artículo para el cliente (en cualquiera de sus planes). Sin pedido
--    anterior: los artículos del cliente con su último precio. Albaranes del ERP: con #38.
-- ---------------------------------------------------------------------------
create function public.fn_pedido_lineas_propuesta(p_plan_id text)
returns table (orden smallint, referencia text, descripcion text, cantidad_centesimas integer,
               pvp_centimos integer, origen text, precio_plan_id text, precio_fecha date)
language sql
stable
security invoker
set search_path = ''
as $$
  -- Artículos y cantidades: los del último pedido del plan. Precio: el último que se puso a ese
  -- artículo para el mismo cliente, en cualquiera de sus planes (revisión de #124).
  -- Si el plan no tiene pedido anterior: cada artículo pedido antes por el cliente, sin cantidad.
  -- Segundo origen (líneas de albarán del ERP): cuando se cargue el historial (#38).
  with cliente as (
    select ce.cliente_id
    from public.planes p join public.centros ce on ce.id = p.centro_id
    where p.id = p_plan_id
  ),
  precios as (
    select distinct on (upper(pl.referencia))
           upper(pl.referencia) as ref, pl.referencia, pl.descripcion, pl.pvp_centimos,
           w.plan_id, pl.creado_en::date as fecha
    from public.pedido_lineas pl
    join public.trabajos w  on w.id = pl.trabajo_id and w.estado <> 'ANULADO'
    join public.planes p    on p.id = w.plan_id
    join public.centros ce  on ce.id = p.centro_id
    join cliente c          on c.cliente_id = ce.cliente_id
    where not pl.anulada
    order by upper(pl.referencia), pl.creado_en desc, pl.id desc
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
         coalesce(pr.pvp_centimos, pl.pvp_centimos), 'ULTIMO_PEDIDO_PLAN'::text, pr.plan_id, pr.fecha
  from public.pedido_lineas pl
  join ultimo u on u.id = pl.trabajo_id
  left join precios pr on pr.ref = upper(pl.referencia)
  where not pl.anulada
  union all
  select (row_number() over (order by pr.ref))::smallint, pr.referencia, pr.descripcion, null::integer,
         pr.pvp_centimos, 'CLIENTE'::text, pr.plan_id, pr.fecha
  from precios pr
  where not exists (select 1 from ultimo)
  order by 1;
$$;

revoke all on function public.fn_pedido_lineas_guardar(uuid, bigint, jsonb, text, uuid, text) from public, anon;
revoke all on function public.fn_pedido_lineas_propuesta(text) from public, anon;
grant execute on function public.fn_pedido_lineas_guardar(uuid, bigint, jsonb, text, uuid, text) to authenticated;
grant execute on function public.fn_pedido_lineas_propuesta(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Contenido del fichero: 23 campos, e-mail vacío, S/Pedido del cliente, país y zona, y las
--    líneas guardadas del trabajo (sin líneas: una línea como en #50). Misma firma.
-- ---------------------------------------------------------------------------
create or replace function public.fn_pedidos_contenido(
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
      cl.codigo_erp, ce.numero, w.su_pedido,
      -- Zona del ERP: dos niveles (NN.NN); un código de tres niveles se recorta (#117).
      case when ce.zona_codigo is null then ''
           else array_to_string((string_to_array(ce.zona_codigo, '.'))[1:2], '.') end as zona_erp,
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
      '',                                                                    -- 11 E-MAIL: siempre vacío (#53)
      coalesce(nullif(public.fn_pedidos_campo(r.su_pedido), ''),
               'SAT ' || extract(year from p_fecha)::int::text),             -- 12 SPEDIDO: el del cliente o SAT año
      '1',                                                                   -- 13 ESDIRECCION
      (r.codigo_erp::integer)::text,                                         -- 14 CODCLIENTE
      public.fn_pedidos_campo(r.contacto),                                   -- 15 CONTACTO
      to_char(p_fecha, 'DD-MM-YYYY'),                                        -- 16 FECHAPEDIDO
      '',                                                                    -- 17 FECHAENTREGA
      'KO-MTO trabajo ' || r.id::text,                                       -- 18 COMENTARIO
      r.plan_id,                                                             -- 19 SREFENCIA
      '0',                                                                   -- 20 LISTAPRECIOS
      '0',                                                                   -- 21 CODTRANSPOR
      'ES',                                                                  -- 22 PAIS (ISO 2 letras)
      public.fn_pedidos_campo(r.zona_erp)                                    -- 23 ZONA (dos niveles)
    ], ';');
    v_lineas := v_lineas || c;

    -- Líneas guardadas para el trabajo (#117): una por artículo, con su cantidad y precio.
    if exists (select 1 from public.pedido_lineas pl where pl.trabajo_id = r.id and not pl.anulada) then
      for c in
        select array_to_string(array[
          '2',
          public.fn_pedidos_campo(pl.referencia),
          public.fn_pedidos_campo(pl.descripcion),
          pl.cantidad_centesimas::text,
          pl.pvp_centimos::text
        ], ';')
        from public.pedido_lineas pl
        where pl.trabajo_id = r.id and not pl.anulada
        order by pl.orden, pl.id
      loop
        v_lineas := v_lineas || c;
      end loop;
      continue;
    end if;

    -- Sin líneas guardadas: una línea (comportamiento de #50). Línea: 5 campos. Sin cantidad en el alcance (null) → 1 (se factura «mantenimiento equipos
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
  'Texto del fichero de importación de pedidos del ERP: por trabajo, una cabecera (23 campos) y sus líneas (5 campos; las guardadas en pedido_lineas o, si no hay, una).';


-- ---------------------------------------------------------------------------
-- 4 bis. fn_pedidos_generar: igual que en 20261202110000_acceso_rls.sql, más dos bloqueos
--    (revisión de #124): uno por clave y otro sobre los trabajos antes de leer sus líneas.
-- ---------------------------------------------------------------------------
create or replace function public.fn_pedidos_generar(
  p_clave          uuid,
  p_trabajo_ids    bigint[],
  p_fecha          date,
  p_referencia     text    default '',
  p_pvp_centimos   integer default 0,
  p_autor          uuid    default null
)
returns table (fichero_id bigint, nombre_fichero text, contenido bytea)
language plpgsql
security definer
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
  -- Solo la oficina genera ficheros de pedidos (con sesión manda el usuario de la sesión).
  if auth.uid() is not null and not public.fn_es_oficina() then
    raise exception 'Solo la oficina genera ficheros de pedidos';
  end if;
  -- Una petición por clave a la vez: un reintento simultáneo espera y recibe el mismo fichero.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedidos_generar|' || p_clave::text, 0));

  -- Repetir la misma operación devuelve el mismo fichero: los bytes guardados, sin recalcular.
  select e.registro_id into v_registro
  from public.eventos e where e.clave_operacion = p_clave;
  if found then
    if not exists (select 1 from public.eventos e where e.clave_operacion = p_clave and e.tipo = 'pedidos_generar'
                   and (auth.uid() is null or e.autor = auth.uid())) then
      raise exception 'La clave % ya se usó en otra operación', p_clave;
    end if;
    return query
      select f.id, f.nombre_fichero, f.contenido
      from public.pedidos_ficheros f where f.id = v_registro::bigint;
    return;
  end if;

  select array_agg(distinct t order by t) into v_ids from unnest(p_trabajo_ids) t where t is not null;
  -- Bloquea los trabajos (en orden de id) antes de leer sus líneas y hasta registrar el fichero:
  -- quien guarde líneas a la vez (fn_pedido_lineas_guardar bloquea el mismo trabajo) espera y,
  -- al continuar, ve el fichero vigente y se rechaza. Revisión de #124.
  perform 1 from public.trabajos w where w.id = any (v_ids) order by w.id for update;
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
-- ---------------------------------------------------------------------------
-- 5. Preparar pedidos: abrir trabajos, guardar líneas y generar el fichero en una operación
--    p_pedidos: [{plan_id, su_pedido, lineas: [...]}, …]
--    Cada paso usa una clave derivada de p_clave: un reintento devuelve lo mismo sin duplicar.
-- ---------------------------------------------------------------------------
create function public.fn_pedidos_preparar(
  p_clave uuid, p_pedidos jsonb, p_fecha date, p_autor uuid default null
)
returns table (fichero_id bigint, nombre_fichero text, contenido bytea)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien    record;
  v_p        jsonb;
  v_plan     text;
  v_trabajo  bigint;
  v_ids      bigint[] := '{}';
  v_cant     integer;
  v_huella   text;
  v_ev       public.eventos;
  v_lote     uuid;
begin
  if p_clave is null then
    raise exception 'Falta la clave de la operación';
  end if;
  v_lote := md5(p_clave::text || '|lote')::uuid;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración preparan pedidos';
  end if;
  if jsonb_typeof(p_pedidos) is distinct from 'array' or jsonb_array_length(p_pedidos) = 0 then
    raise exception 'No hay pedidos que preparar';
  end if;
  if (select count(distinct x ->> 'plan_id') from jsonb_array_elements(p_pedidos) x) <> jsonb_array_length(p_pedidos) then
    raise exception 'Hay planes repetidos';
  end if;

  -- Serializa: primero por clave del lote (un reintento simultáneo espera y recibe el mismo
  -- fichero) y después por plan, en orden (dos lotes distintos con el mismo plan no chocan en el
  -- índice de trabajos abiertos: el segundo ve el trabajo y recibe el mensaje claro). Revisión de #124.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedidos_preparar|' || v_lote::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedidos_plan|' || t.plan, 0))
  from (select distinct e ->> 'plan_id' as plan from jsonb_array_elements(p_pedidos) e order by 1) t;

  -- Reintento del lote: solo si es idéntico (autor, operación y huella de toda la petición).
  -- La clave del lote se registra al final, en la misma transacción que el fichero; si p_clave ya
  -- existe sin ella, se usó para otra operación. Nada se abre antes de esta comprobación.
  v_huella := md5(jsonb_build_array('pedidos_preparar', p_pedidos, p_fecha)::text);
  select * into v_ev from public.eventos e where e.clave_operacion = v_lote;
  if found then
    if v_ev.autor is distinct from v_quien.autor or v_ev.tipo is distinct from 'pedidos_preparar'
       or v_ev.datos ->> 'peticion' is distinct from v_huella then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    select array_agg(x::bigint order by o) into v_ids
    from jsonb_array_elements_text(v_ev.datos -> 'trabajo_ids') with ordinality as t(x, o);
    return query select * from public.fn_pedidos_generar(p_clave, v_ids, p_fecha, '', 0, v_quien.autor);
    return;
  end if;
  if exists (select 1 from public.eventos e where e.clave_operacion = p_clave) then
    raise exception 'La clave % ya se usó con otros datos', p_clave;
  end if;

  -- Primero se comprueba todo; así un pedido mal no deja trabajos abiertos a medias ni errores técnicos.
  for v_p in select x from jsonb_array_elements(p_pedidos) x loop
    v_plan := v_p ->> 'plan_id';
    if jsonb_typeof(v_p -> 'lineas') is distinct from 'array' or jsonb_array_length(v_p -> 'lineas') = 0 then
      raise exception 'El pedido del plan % necesita al menos una línea', coalesce(v_plan, '?');
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_p -> 'lineas') as x(referencia text, cantidad_centesimas integer, pvp_centimos integer)
      where nullif(btrim(x.referencia), '') is null or x.cantidad_centesimas is null or x.cantidad_centesimas <= 0
         or x.pvp_centimos is null or x.pvp_centimos < 0
    ) then
      raise exception 'Cada línea necesita referencia, cantidad mayor que 0 y precio (0 o más)';
    end if;
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = md5(p_clave::text || '|trabajo|' || coalesce(v_plan, ''))::uuid)
       and exists (select 1 from public.trabajos w
                   where w.plan_id = v_plan and w.tipo = 'MANTENIMIENTO' and w.estado = 'ABIERTO') then
      raise exception 'El plan % ya tiene un trabajo de mantenimiento abierto: prepara su pedido desde ese trabajo', v_plan;
    end if;
  end loop;

  for v_p in select x from jsonb_array_elements(p_pedidos) x loop
    v_plan := v_p ->> 'plan_id';
    -- Alcance: la suma de unidades de las líneas, si son enteras; si no, sin cantidad.
    select case when bool_and(l.cantidad_centesimas % 100 = 0) then sum(l.cantidad_centesimas) / 100 end
      into v_cant
    from jsonb_to_recordset(coalesce(v_p -> 'lineas', '[]')) as l(cantidad_centesimas integer);
    v_trabajo := public.fn_trabajo_abrir(
      md5(p_clave::text || '|trabajo|' || coalesce(v_plan, ''))::uuid, v_plan, 'MANTENIMIENTO',
      case when v_cant is null then 'SIN_CANTIDAD' else 'CANTIDAD' end, v_cant::integer, null, '{}',
      v_quien.autor, 'OFICINA');
    perform public.fn_pedido_lineas_guardar(
      md5(p_clave::text || '|lineas|' || coalesce(v_plan, ''))::uuid, v_trabajo, v_p -> 'lineas',
      v_p ->> 'su_pedido', v_quien.autor, 'OFICINA');
    v_ids := v_ids || v_trabajo;
  end loop;

  return query select * from public.fn_pedidos_generar(p_clave, v_ids, p_fecha, '', 0, v_quien.autor);
  perform public.fn_evento_registrar(
    v_lote, 'pedidos_preparar', 'pedidos_ficheros', array_to_string(v_ids, ','),
    jsonb_build_object('peticion', v_huella, 'trabajo_ids', to_jsonb(v_ids), 'fecha', p_fecha),
    'OFICINA', v_quien.autor);
end;
$$;

revoke all on function public.fn_pedidos_preparar(uuid, jsonb, date, uuid) from public, anon;
grant execute on function public.fn_pedidos_preparar(uuid, jsonb, date, uuid) to authenticated;
