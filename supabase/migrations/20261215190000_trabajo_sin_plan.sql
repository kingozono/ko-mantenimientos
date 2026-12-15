-- BORRADOR · botón «Nuevo trabajo» (A-3). Decisión del administrador de las 10:00 (05_DECISIONES_20261215-1003): tipos nuevos
-- Presupuesto, Remoto e Incidencia, y trabajos SIN plan (D-T6). NO SE APLICA EN NINGÚN SUPABASE: aplicarla en producción pide un
-- «aprobado» nuevo y con números. Diseño, revisión de lo que asume plan y preguntas abiertas: docs/DISENO_NUEVO_TRABAJO_SIN_PLAN.md.
--
-- Qué hace
--   1. trabajos.tipo admite también PRESUPUESTO, REMOTO e INCIDENCIA.
--   2. trabajos.plan_id admite vacío. Sin plan, el trabajo lleva EXACTAMENTE uno de cliente_id o centro_id (columnas nuevas); con plan,
--      ninguno de los dos (salen del plan: una sola fuente).
--   3. «Un abierto por plan y tipo»: el índice único se queda solo para MANTENIMIENTO y REPARACION y solo con plan. Los tipos nuevos
--      pueden tener varios abiertos y los trabajos sin plan no tienen clave de plan (propuesta; pregunta abierta).
--   4. fn_trabajo_abrir: plan opcional (más p_centro_id, p_cliente_id y p_donde_se_hace). Abrir un trabajo de tipo nuevo o sin plan
--      es solo de oficina y administración (la apertura de siempre, con plan y los dos tipos de siempre, queda como estaba).
--   5. Avisos claros donde hoy saldría un error en bruto o un resultado vacío: fn_pedidos_contenido (TXT), fn_trabajo_registrar_resultado
--      y fn_trabajo_cerrar. Cada una es la de main con un bloque añadido.
--   6. Disparador: pedido_lineas y pedido_borradores no se crean sobre trabajos sin plan o de tipo nuevo.
--   7. RLS: el técnico ve los trabajos de tipo nuevo solo si están asignados a él (los sin asignar de MANTENIMIENTO y REPARACION
--      se ven como siempre). Política tecnico_lee y fn_trabajo_es_mio, con el mismo criterio. Solo restringe filas nuevas.
-- Lo que NO hace: no toca servicios (tipo y plan_id siguen igual: estos trabajos no dejan servicio), ni vencimientos, ni la ruta.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215190000_trabajo_sin_plan.sql (solo si no hay trabajos de tipo nuevo ni sin plan).

-- 1. Tipos nuevos de trabajo.
alter table public.trabajos drop constraint trabajos_tipo_check;
alter table public.trabajos add constraint trabajos_tipo_check
  check (tipo in ('MANTENIMIENTO', 'REPARACION', 'PRESUPUESTO', 'REMOTO', 'INCIDENCIA'));

-- 2. Trabajo sin plan (D-T6): plan_id vacío con cliente o centro (uno solo) obligatorio.
alter table public.trabajos alter column plan_id drop not null;
alter table public.trabajos add column cliente_id bigint references public.clientes (id);
alter table public.trabajos add column centro_id bigint references public.centros (id);
alter table public.trabajos add constraint trabajos_plan_o_destino check (
  (plan_id is not null and cliente_id is null and centro_id is null)
  or (plan_id is null and (cliente_id is not null)::int + (centro_id is not null)::int = 1));
create index trabajos_cliente_id_idx on public.trabajos (cliente_id);
create index trabajos_centro_id_idx on public.trabajos (centro_id);

-- 3. «Un abierto por plan y tipo»: solo para los dos tipos de siempre y solo con plan.
drop index public.trabajos_uno_abierto_idx;
create unique index trabajos_uno_abierto_idx on public.trabajos (plan_id, tipo)
  where estado = 'ABIERTO' and plan_id is not null and tipo in ('MANTENIMIENTO', 'REPARACION');

-- 4. fn_trabajo_abrir con plan opcional. Se sustituye la firma de 9 argumentos por la de 12 (los tres nuevos con valor por defecto):
--    las llamadas de siempre (fn_aviso_registrar, fn_pedidos_preparar, fn_movil_ejecutar) siguen valiendo tal cual.
drop function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text);
create function public.fn_trabajo_abrir(p_clave uuid, p_plan_id text, p_tipo text, p_nivel_detalle text, p_cantidad integer DEFAULT NULL::integer, p_descripcion text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_centro_id bigint DEFAULT NULL::bigint, p_cliente_id bigint DEFAULT NULL::bigint, p_donde_se_hace text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev   text;
  v_centro bigint;
  v_falta  bigint;
  v_id     bigint;
  v_donde  text;
  v_n      integer := coalesce(cardinality(p_equipos), 0);
  v_total  integer;
  v_quien  record;
  v_cliente_destino bigint;
  v_centro_destino  bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  -- A-3: el tipo se comprueba aquí y se dice en español (antes salía la restricción de la tabla en bruto).
  if p_tipo is null or p_tipo not in ('MANTENIMIENTO', 'REPARACION', 'PRESUPUESTO', 'REMOTO', 'INCIDENCIA') then
    raise exception 'Tipo de trabajo no válido: %', coalesce(p_tipo, '(vacío)');
  end if;
  -- A-3: abrir un trabajo de tipo nuevo o sin plan es solo de oficina y administración (el botón «Nuevo trabajo»). La apertura de
  -- siempre (con plan, mantenimiento o reparación) queda como estaba, también para la cola del móvil.
  if p_plan_id is null or p_tipo in ('PRESUPUESTO', 'REMOTO', 'INCIDENCIA') then
    select * into v_quien from public.fn_autor_rol(p_autor);
    if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion') then
      raise exception 'Solo oficina y administración abren trabajos sin plan o de tipo Presupuesto, Remoto o Incidencia';
    end if;
  end if;

  if p_plan_id is not null then
    if p_centro_id is not null or p_cliente_id is not null then
      raise exception 'Un trabajo con plan no lleva cliente ni centro: salen del plan';
    end if;
    select p.donde_se_hace, p.centro_id into v_donde, v_centro from public.planes p where p.id = p_plan_id;
    if not found then
      raise exception 'El plan % no existe', p_plan_id;
    end if;
  else
    -- Sin plan: exactamente uno de cliente o centro, y hay que decir dónde se hace (no hay plan que lo diga).
    if (p_centro_id is not null)::int + (p_cliente_id is not null)::int <> 1 then
      raise exception 'Un trabajo sin plan necesita el cliente o el centro (uno de los dos)';
    end if;
    if p_donde_se_hace is null or p_donde_se_hace not in ('TALLER', 'CENTRO') then
      raise exception 'Indica dónde se hace el trabajo: TALLER o CENTRO';
    end if;
    if p_centro_id is not null then
      perform 1 from public.centros c where c.id = p_centro_id;
      if not found then raise exception 'El centro % no existe', p_centro_id; end if;
      v_centro := p_centro_id;
    else
      perform 1 from public.clientes c where c.id = p_cliente_id;
      if not found then raise exception 'El cliente % no existe', p_cliente_id; end if;
      v_centro := null;
    end if;
    v_donde := p_donde_se_hace;
    v_centro_destino := p_centro_id;
    v_cliente_destino := p_cliente_id;
  end if;

  if p_plan_id is null and p_centro_id is null and v_n > 0 then
    raise exception 'Un trabajo sin plan ni centro no lleva equipos identificados';
  end if;

  -- SEG: la lista de equipos tiene que ser de una sola dimensión (P2-1 del revisor sobre #434): '{{1,2}}' ya se rechazaba,
  -- pero con el error genérico de Postgres sobre arrays multidimensionales (solo por llamada RPC directa).
  if array_ndims(p_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;

  -- SEG: un hueco vacío (NULL) en la lista de equipos se rechaza con su propio mensaje (P2-1 del revisor sobre #425):
  -- con #421 se rechazaba; con #425 se colaba y creaba una fila sin equipo.
  if array_position(p_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;

  -- SEG: un equipo que no existe tiene su propio mensaje (seguimiento de #421).
  select x.equipo_id into v_falta from unnest(p_equipos) as x(equipo_id)
   where x.equipo_id is not null and not exists (select 1 from public.equipos q where q.id = x.equipo_id)
   limit 1;
  if v_falta is not null then
    raise exception 'El equipo % no existe', v_falta;
  end if;

  -- SEG: cada equipo identificado tiene que ser del centro del plan o estar en el plan (sin baja). Todos los roles.
  if exists (
       select 1 from unnest(p_equipos) as x(equipo_id)
         join public.equipos q on q.id = x.equipo_id
        where (q.centro_id is distinct from v_centro
               and not exists (select 1 from public.plan_equipos pe
                                where pe.plan_id = p_plan_id and pe.equipo_id = x.equipo_id and pe.baja_en is null))) then
    raise exception 'Hay equipos que no son del centro del plan %', p_plan_id;
  end if;
  if p_nivel_detalle in ('CANTIDAD', 'MIXTO') and p_cantidad is null then
    raise exception 'El nivel % necesita la cantidad prevista', p_nivel_detalle;
  end if;
  if p_cantidad is not null and v_n > p_cantidad then
    raise exception 'Hay % equipos identificados y la cantidad prevista es %', v_n, p_cantidad;
  end if;

  -- Alcance: la cantidad prevista; si solo hay identificados, su número; sin cantidad, null.
  v_total := coalesce(p_cantidad, nullif(v_n, 0));

  insert into public.trabajos (plan_id, tipo, donde_se_hace, centro_id, cliente_id)
  values (p_plan_id, p_tipo, v_donde, v_centro_destino, v_cliente_destino)
  returning id into v_id;

  insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, descripcion, autor)
  values (v_id, 'INICIAL', p_nivel_detalle, v_total, p_descripcion, p_autor);

  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
  select v_id, e, 1, p_autor from unnest(p_equipos) as e;

  if p_cantidad is not null and p_cantidad > v_n then
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
    values (v_id, null, p_cantidad - v_n, p_autor);
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_abrir', 'trabajos', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'tipo', p_tipo, 'nivel_detalle', p_nivel_detalle,
                       'cantidad', v_total, 'identificados', v_n)
      || case when p_plan_id is null
              then jsonb_build_object('centro_id', v_centro_destino, 'cliente_id', v_cliente_destino, 'donde_se_hace', v_donde)
              else '{}'::jsonb end,
    p_origen, p_autor);
  return v_id;
end $function$;
revoke all on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint, bigint, text) from public, anon;
grant execute on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint, bigint, text) to authenticated, service_role;

-- 5. Avisos claros (cada función es la de main con un bloque «A-3» añadido).
create or replace function public.fn_pedidos_contenido(p_trabajo_ids bigint[], p_fecha date, p_referencia text DEFAULT ''::text, p_pvp_centimos integer DEFAULT 0)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
  -- A-3: un trabajo sin plan o de un tipo nuevo no lleva pedido (antes, sin plan, el fichero salía vacío y sin error).
  select w.id into v_id from public.trabajos w
   where w.id = any (v_ids) and (w.plan_id is null or w.tipo in ('PRESUPUESTO', 'REMOTO', 'INCIDENCIA')) limit 1;
  if found then
    raise exception 'El trabajo % no lleva pedido: no tiene plan o es de un tipo que no pide al ERP (pendiente de decisión)', v_id;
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
    -- Cabecera: 24 campos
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
      public.fn_pedidos_campo(r.zona_erp),                                   -- 23 ZONA (dos niveles)
      '2'                                                                     -- 24 SERIE del pedido (servicios)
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
end $function$;

create or replace function public.fn_trabajo_registrar_resultado(p_clave uuid, p_trabajo_id bigint, p_fecha date, p_completo boolean DEFAULT NULL::boolean, p_periodicidad_confirmada smallint DEFAULT NULL::smallint, p_notas text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev       text;
  v_trabajo    public.trabajos;
  v_prog       record;
  v_completo   boolean;
  v_resultado  text;
  v_renov      date;
  v_id         bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  -- A-3: el resultado crea un servicio del plan; sin plan o con un tipo nuevo no hay servicio que crear (antes, errores en bruto
  -- de la tabla servicios). Cómo se cierran estos trabajos está pendiente de decisión.
  if v_trabajo.plan_id is null or v_trabajo.tipo in ('PRESUPUESTO', 'REMOTO', 'INCIDENCIA') then
    raise exception 'El trabajo % es sin plan o de tipo %: no registra resultado de servicio (cierre pendiente de decisión)', v_trabajo.id, v_trabajo.tipo;
  end if;

  select * into v_prog from public.v_trabajos_progreso vp where vp.trabajo_id = p_trabajo_id;

  if v_prog.alcance_vigente is null then
    -- Sin cantidad: lo dice el técnico.
    if p_completo is null then
      raise exception 'Trabajo sin cantidad: hay que indicar si está completo';
    end if;
    v_completo := p_completo;
  else
    v_completo := v_prog.completo;
    if p_completo is not null and p_completo <> v_completo then
      raise exception 'Los equipos dicen % y se ha indicado %: revisa los equipos del trabajo',
        case when v_completo then 'completo' else 'no completo' end,
        case when p_completo then 'completo' else 'no completo' end;
    end if;
  end if;

  if v_completo then
    v_resultado := 'REALIZADO';
    if v_trabajo.tipo = 'MANTENIMIENTO' then
      -- Renueva el día en que se terminó el último equipo (sin cantidad: la fecha indicada).
      v_renov := coalesce(v_prog.fecha_ultimo_terminado, p_fecha);
    end if;
    if exists (select 1 from public.servicios s
               where s.trabajo_id = p_trabajo_id and s.resultado = 'REALIZADO' and not s.anulado) then
      raise exception 'El trabajo % ya tiene registrado su servicio realizado', p_trabajo_id;
    end if;
    insert into public.servicios
      (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion, periodicidad_confirmada, notas, creado_por)
    values
      (v_trabajo.plan_id, p_trabajo_id, v_trabajo.tipo, 'REALIZADO', p_fecha, v_renov,
       p_periodicidad_confirmada, p_notas, p_autor)
    returning id into v_id;
  else
    v_resultado := 'PARCIAL';
    -- Un solo parcial vigente por trabajo: si ya existe, se reutiliza.
    select s.id into v_id from public.servicios s
     where s.trabajo_id = p_trabajo_id and s.resultado = 'PARCIAL' and not s.anulado;
    if v_id is null then
      insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, notas, creado_por)
      values (v_trabajo.plan_id, p_trabajo_id, v_trabajo.tipo, 'PARCIAL', p_fecha, p_notas, p_autor)
      returning id into v_id;
    end if;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_registrar_resultado', 'servicios', v_id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'resultado', v_resultado, 'fecha', p_fecha,
                       'fecha_renovacion', v_renov),
    p_origen, p_autor);
  return v_id;
end $function$;

create or replace function public.fn_trabajo_cerrar(p_clave uuid, p_trabajo_id bigint, p_notas text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien record;
  v_previo text;
  v_motivo text;
  v_huella text := md5(jsonb_build_array('trabajo_cerrar', p_trabajo_id, p_notas)::text);
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion') then
    raise exception 'Solo oficina y administración cierran trabajos';
  end if;

  -- El cierre comparte el bloqueo del trabajo con entrega, resultado y rectificación.
  perform 1 from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo no existe';
  end if;

  -- A-3: el cierre de estos trabajos no está decidido; sin esto saldría «Falta registrar el resultado REALIZADO», que no les corresponde.
  if exists (select 1 from public.trabajos t where t.id = p_trabajo_id and (t.plan_id is null or t.tipo in ('PRESUPUESTO', 'REMOTO', 'INCIDENCIA'))) then
    raise exception 'El cierre de los trabajos sin plan o de tipo Presupuesto, Remoto o Incidencia está pendiente de decisión';
  end if;

  -- El reintento concurrente lee el evento una vez liberado el bloqueo.
  v_previo := public.fn_dato_reintento(p_clave, 'trabajo_cerrar', v_huella);
  if v_previo is not null then
    return v_previo::bigint;
  end if;

  select p.motivo_no_cerrable into v_motivo
  from public.v_trabajos_progreso p where p.trabajo_id = p_trabajo_id;
  if v_motivo is not null then
    raise exception '%', v_motivo;
  end if;

  update public.trabajos
     set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor
   where id = p_trabajo_id;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_cerrar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('notas', p_notas, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return p_trabajo_id;
end;
$function$;

-- 6. Pedidos: ni líneas ni borradores sobre un trabajo sin plan o de tipo nuevo.
create function public.fn_pedido_exigir_trabajo_con_plan() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.trabajos t where t.id = new.trabajo_id
             and (t.plan_id is null or t.tipo in ('PRESUPUESTO', 'REMOTO', 'INCIDENCIA'))) then
    raise exception 'El trabajo % no lleva pedido: no tiene plan o es de un tipo que no pide al ERP (pendiente de decisión)', new.trabajo_id;
  end if;
  return new;
end $$;
revoke all on function public.fn_pedido_exigir_trabajo_con_plan() from public, anon, authenticated;
create trigger exigir_trabajo_con_plan before insert on public.pedido_lineas
  for each row execute function public.fn_pedido_exigir_trabajo_con_plan();
create trigger exigir_trabajo_con_plan before insert on public.pedido_borradores
  for each row execute function public.fn_pedido_exigir_trabajo_con_plan();

-- 7. RLS: el técnico ve los trabajos de tipo nuevo solo si son suyos. Los sin asignar de MANTENIMIENTO y REPARACION, como siempre.
drop policy tecnico_lee on public.trabajos;
create policy tecnico_lee on public.trabajos for select to authenticated
  using ((select public.fn_es_tecnico())
         and (tecnico_id = (select auth.uid())
              or (tecnico_id is null and tipo in ('MANTENIMIENTO', 'REPARACION'))));

create or replace function public.fn_trabajo_es_mio(p_trabajo_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.fn_es_tecnico()
     and exists (select 1 from public.trabajos t
                 where t.id = p_trabajo_id
                   and (t.tecnico_id = auth.uid() or (t.tecnico_id is null and t.tipo in ('MANTENIMIENTO', 'REPARACION'))));
$$;
