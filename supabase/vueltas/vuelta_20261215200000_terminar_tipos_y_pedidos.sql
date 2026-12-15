-- Vuelta atrás de 20261215200000_terminar_tipos_y_pedidos.sql (BD-14). No se ejecuta sola: no está en migrations/.
-- NO SE NIEGA NUNCA por tener datos (decisión del coordinador, 16/12/2026: la ventana para revertir no se cierra con el primer trabajo terminado).
-- Antes de quitar nada COPIA a tablas de respaldo (public.respaldo_vuelta_200000_*, con RLS y sin permisos para anon ni authenticated):
--   · trabajo_terminados (todo lo anotado al terminar),
--   · los enlaces trabajo_origen_id,
--   · los servicios de mantenimiento sin plan (los de un MTP),
--   · los equipos marcados de alquiler (equipos.en_alquiler).
-- No borra ningún trabajo, servicio, plan ni equipo: los trabajos cerrados de los tipos nuevos, los planes creados desde un MTP o una INS y las
-- altas y bajas de equipos hechas al terminar son datos normales y se quedan. Los servicios de mantenimiento sin plan también se quedan en servicios:
-- si hay alguno, servicios_plan_check se deja como lo dejó la 200000 (plan o trabajo) hasta resolverlos; sin ninguno, vuelve al de antes.
-- Repone fn_trabajo_abrir (10 parámetros), fn_trabajo_registrar_resultado, fn_pedidos_contenido, fn_movil_ejecutar y fn_movil_trabajo a su definición anterior (la de main en b9ee265).
-- Para repetir la vuelta después de recuperar los datos hace falta vaciar o renombrar las tablas de respaldo.
-- Se ejecuta de una vez (psql -1): o todo o nada.

-- 0. Respaldo
create table public.respaldo_vuelta_200000_trabajo_terminados as table public.trabajo_terminados;
create table public.respaldo_vuelta_200000_trabajo_origen as
  select t.id as trabajo_id, t.trabajo_origen_id from public.trabajos t where t.trabajo_origen_id is not null;
create table public.respaldo_vuelta_200000_servicios_sin_plan as
  select * from public.servicios s where s.plan_id is null and s.tipo = 'MANTENIMIENTO';
create table public.respaldo_vuelta_200000_equipos_alquiler as
  select e.id as equipo_id, e.centro_id, e.en_alquiler from public.equipos e where e.en_alquiler;
alter table public.respaldo_vuelta_200000_trabajo_terminados enable row level security;
alter table public.respaldo_vuelta_200000_trabajo_origen enable row level security;
alter table public.respaldo_vuelta_200000_servicios_sin_plan enable row level security;
alter table public.respaldo_vuelta_200000_equipos_alquiler enable row level security;
revoke all on public.respaldo_vuelta_200000_trabajo_terminados, public.respaldo_vuelta_200000_trabajo_origen,
  public.respaldo_vuelta_200000_servicios_sin_plan, public.respaldo_vuelta_200000_equipos_alquiler from public, anon, authenticated;

-- 1. Funciones a su definición anterior
CREATE OR REPLACE FUNCTION public.fn_pedidos_contenido(p_trabajo_ids bigint[], p_fecha date, p_referencia text DEFAULT ''::text, p_pvp_centimos integer DEFAULT 0)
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
  -- Sin plan o de un tipo distinto de mantenimiento/reparación: sin pedido (D17: el pedido sin plan está pendiente de probar en Líder).
  -- Antes del cambio el join con planes lo descartaba en silencio; ahora se rechaza con su motivo.
  select w.id into v_id from public.trabajos w
   where w.id = any (v_ids) and (w.plan_id is null or w.tipo not in ('MANTENIMIENTO', 'REPARACION')) limit 1;
  if found then
    raise exception 'El trabajo % no lleva pedido: solo los de mantenimiento y reparación con plan (el pedido sin plan está pendiente de decisión)', v_id;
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

CREATE OR REPLACE FUNCTION public.fn_trabajo_registrar_resultado(p_clave uuid, p_trabajo_id bigint, p_fecha date, p_completo boolean DEFAULT NULL::boolean, p_periodicidad_confirmada smallint DEFAULT NULL::smallint, p_notas text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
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
  -- Solo mantenimiento y reparación guardan resultado en servicios (su tipo está limitado a esos dos). El resto de tipos no simula éxito.
  if v_trabajo.tipo not in ('MANTENIMIENTO', 'REPARACION') then
    raise exception 'El registro del resultado de un trabajo de tipo % aún no está habilitado', v_trabajo.tipo;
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

CREATE OR REPLACE FUNCTION public.fn_movil_ejecutar(p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  -- #310: la visita desde la que se hizo la operación (opcional) pasa a los datos del evento, SOLO si es de una salida
  -- de quien registra (o si registra oficina/administración). Una visita ajena no se guarda (P1 sobre 2335fa5).
  perform set_config('komto.parada_id', coalesce((
    select p.id::text
      from public.paradas p
      join public.salidas s on s.id = p.salida_id
     where a ->> 'parada_id' ~ '^[0-9]+$'
       and p.id = (a ->> 'parada_id')::bigint
       and (s.tecnico_id = p_autor
            or exists (select 1 from public.usuarios u
                        where u.id = p_autor and u.activo and u.rol in ('administracion', 'oficina')))), ''), true);
  case p_operacion
    when 'trabajo_abrir' then return to_jsonb(public.fn_trabajo_abrir(p_clave,a->>'plan_id',a->>'tipo',a->>'nivel_detalle',
      (a->>'cantidad')::integer,a->>'descripcion',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen));
    when 'trabajo_recoger' then return to_jsonb(public.fn_trabajo_recoger(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,p_autor,p_origen,
      case when a ? 'filas' then a->'filas' end));
    when 'trabajo_identificar' then return to_jsonb(public.fn_trabajo_identificar(p_clave,(a->>'trabajo_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'equipo_id')::bigint,(a->>'modelo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',(a->>'cantidad')::integer));
    when 'trabajo_equipo_terminar' then return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'fecha')::date,(a->>'cantidad')::integer,p_autor,p_origen));
    when 'trabajo_equipo_situacion' then perform public.fn_trabajo_equipo_situacion(p_clave,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',a->>'nota',p_autor,p_origen); return null;
    when 'trabajo_registrar_resultado' then return to_jsonb(public.fn_trabajo_registrar_resultado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(a->>'completo')::boolean,(a->>'periodicidad_confirmada')::smallint,a->>'notas',p_autor,p_origen));
    when 'trabajo_entregar' then
      if jsonb_typeof(a->'filas') is distinct from 'array' or jsonb_array_length(a->'filas') = 0 then
        raise exception 'La entrega no indica qué equipos se entregan: no se ha entregado nada. Vuelve a registrarla eligiendo los equipos';
      end if;
      return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen));
    when 'trabajo_equipo_intercambiar' then return to_jsonb(public.fn_trabajo_equipo_intercambiar(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',(a->>'fecha')::date,p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_sustituir' then return to_jsonb(public.fn_trabajo_equipo_sustituir(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'rectificar' then return to_jsonb(public.fn_rectificar(p_clave,a->>'tabla',(a->>'registro_id')::bigint,a->>'motivo',coalesce(a->>'situacion','EN_TALLER'),p_autor,p_origen));
    when 'parada_posponer' then return to_jsonb(public.fn_parada_posponer(p_clave,(a->>'parada_id')::bigint,a->>'motivo',a->>'notas',p_autor,p_origen));
    when 'trabajo_recibir' then return to_jsonb(public.fn_trabajo_recibir(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'cantidad')::integer,a->>'origen_entrada',a->>'notas',p_autor,p_origen));
    when 'trabajo_no_realizado' then return to_jsonb(public.fn_trabajo_no_realizado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,a->>'notas',p_autor,p_origen));
    when 'salida_reordenar' then return to_jsonb(public.fn_salida_reordenar(p_clave,(a->>'salida_id')::bigint,
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'antes') with ordinality t(x, o)),
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'nuevo') with ordinality t(x, o)),p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$function$;

-- 1b. fn_movil_trabajo
CREATE OR REPLACE FUNCTION public.fn_movil_trabajo(p_operacion text, p_args jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare v_destino bigint;
begin
  case p_operacion
    when 'trabajo_abrir', 'parada_posponer', 'salida_reordenar' then return null;
    when 'trabajo_recoger', 'trabajo_identificar', 'trabajo_registrar_resultado', 'trabajo_entregar',
         'trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir', 'trabajo_no_realizado' then
      return (p_args ->> 'trabajo_id')::bigint;
    when 'trabajo_equipo_terminar', 'trabajo_equipo_situacion', 'trabajo_recibir' then
      select te.trabajo_id into v_destino from public.trabajo_equipos te
       where te.id = (p_args ->> 'trabajo_equipo_id')::bigint;
    when 'rectificar' then
      if p_args ->> 'tabla' = 'trabajo_equipos' then
        select te.trabajo_id into v_destino from public.trabajo_equipos te
         where te.id = (p_args ->> 'registro_id')::bigint;
      elsif p_args ->> 'tabla' = 'servicios' then
        select sv.trabajo_id into v_destino from public.servicios sv
         where sv.id = (p_args ->> 'registro_id')::bigint;
      end if;
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion, '?');
  end case;
  if p_args ? 'trabajo_id' and (p_args ->> 'trabajo_id')::bigint is distinct from v_destino then
    raise exception 'Argumentos incompatibles: el trabajo indicado no es el del registro';
  end if;
  return v_destino;
end;
$function$;

-- 2. fn_trabajo_abrir: vuelve la de 10 parámetros y se retira la de 11
CREATE OR REPLACE FUNCTION public.fn_trabajo_abrir(p_clave uuid, p_plan_id text, p_tipo text, p_nivel_detalle text, p_cantidad integer DEFAULT NULL::integer, p_descripcion text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_centro_id bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev   text;
  v_tipo   public.trabajo_tipos;
  v_centro bigint;
  v_falta  bigint;
  v_id     bigint;
  v_donde  text := 'TALLER';
  v_n      integer := coalesce(cardinality(p_equipos), 0);
  v_total  integer;
begin
  -- Cerrojo por clave (20261215130000) y «usuario sin perfil activo»: lo hace fn_evento_existente. Un reintento devuelve el mismo trabajo.
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  -- Tipo: acepta el código del catálogo (MTO, REP…) o el valor guardado (MANTENIMIENTO, REPARACION). Las reglas salen del catálogo.
  select t.* into v_tipo from public.trabajo_tipos t
   where t.codigo = upper(btrim(p_tipo)) or t.tipo_valor = upper(btrim(p_tipo));
  if not found then
    raise exception 'El tipo de trabajo % no existe', coalesce(p_tipo, '(vacío)');
  end if;
  if not v_tipo.activo then
    raise exception 'El tipo de trabajo % no está habilitado', v_tipo.codigo;
  end if;
  if v_tipo.plan_regla = 'OBLIGATORIO' and p_plan_id is null then
    raise exception 'El trabajo % necesita un plan', v_tipo.codigo;
  end if;
  if v_tipo.plan_regla = 'PROHIBIDO' and p_plan_id is not null then
    raise exception 'El trabajo % no admite plan', v_tipo.codigo;
  end if;

  if p_plan_id is not null then
    select p.donde_se_hace, p.centro_id into v_donde, v_centro from public.planes p where p.id = p_plan_id;
    if not found then
      raise exception 'El plan % no existe', p_plan_id;
    end if;
    if p_centro_id is not null and p_centro_id is distinct from v_centro then
      raise exception 'El centro indicado no es el del plan %', p_plan_id;
    end if;
  else
    v_centro := p_centro_id;
    if v_centro is not null and not exists (select 1 from public.centros c where c.id = v_centro) then
      raise exception 'El centro % no existe', v_centro;
    end if;
  end if;
  if v_centro is null and v_tipo.centro_regla = 'OBLIGATORIO' then
    raise exception 'El trabajo % necesita un centro', v_tipo.codigo;
  end if;

  -- SEG: la lista de equipos tiene que ser de una sola dimensión (P2-1 del revisor sobre #434; 20261215150000).
  if array_ndims(p_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;

  -- SEG: un hueco vacío (NULL) en la lista de equipos se rechaza con su propio mensaje (P2-1 del revisor sobre #425).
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

  -- SEG: cada equipo identificado tiene que ser del centro del trabajo o, si hay plan, estar en el plan (sin baja). Todos los roles.
  if exists (
       select 1 from unnest(p_equipos) as x(equipo_id)
         join public.equipos q on q.id = x.equipo_id
        where (q.centro_id is distinct from v_centro
               and not exists (select 1 from public.plan_equipos pe
                                where pe.plan_id = p_plan_id and pe.equipo_id = x.equipo_id and pe.baja_en is null))) then
    if p_plan_id is null then
      raise exception 'Hay equipos que no son del centro del trabajo';
    end if;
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

  -- Mensaje propio (castellano) en vez del 23505 en bruto. Se detecta DESPUÉS del cerrojo por clave: un reintento de la misma clave
  -- ya habrá vuelto antes con su trabajo. Mismo código 23505 y el nombre del índice en el texto: la app lo sigue reconociendo.
  -- Dos claves distintas a la vez pueden pasar esta comprobación: ahí sigue mandando el índice único.
  if v_tipo.tipo_valor = 'MANTENIMIENTO' and p_plan_id is not null
     and exists (select 1 from public.trabajos t where t.plan_id = p_plan_id and t.tipo = 'MANTENIMIENTO' and t.estado = 'ABIERTO') then
    raise exception 'Este plan ya tiene abierto un mantenimiento (trabajos_uno_abierto_idx)'
      using errcode = '23505', constraint = 'trabajos_uno_abierto_idx';
  end if;

  insert into public.trabajos (plan_id, centro_id, tipo, donde_se_hace)
  values (p_plan_id, v_centro, v_tipo.tipo_valor, v_donde)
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
    jsonb_build_object('plan_id', p_plan_id, 'centro_id', v_centro, 'tipo', v_tipo.tipo_valor, 'codigo_tipo', v_tipo.codigo,
                       'nivel_detalle', p_nivel_detalle, 'cantidad', v_total, 'identificados', v_n),
    p_origen, p_autor);
  return v_id;
end $function$;
revoke all on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint) from public, anon;
grant execute on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint) to authenticated;
drop function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint, bigint);

-- 3. Funciones nuevas, tabla y columna
drop function public.fn_plan_crear_desde_trabajo(uuid, bigint, smallint, uuid, text);
drop function public.fn_trabajo_remoto_cargo(uuid, bigint, boolean, uuid, text);
drop function public.fn_trabajo_terminar(uuid, bigint, text, text, boolean, date, date, text, bigint[], uuid, text, jsonb);
drop table public.trabajo_terminados;
drop index public.trabajos_trabajo_origen_id_idx;
alter table public.trabajos drop constraint trabajos_origen_distinto;
alter table public.trabajos drop column trabajo_origen_id;
alter table public.equipos drop column en_alquiler;

-- 4. servicios: el plan vuelve a ser obligatorio salvo en la reparación
do $$
begin
  if exists (select 1 from public.servicios where plan_id is null and tipo = 'MANTENIMIENTO') then
    raise notice 'Hay servicios de mantenimiento sin plan (copiados a respaldo_vuelta_200000_servicios_sin_plan): servicios_plan_check se queda como lo dejó la 200000';
  else
    alter table public.servicios drop constraint servicios_plan_check;
    alter table public.servicios add constraint servicios_plan_check check (plan_id is not null or tipo = 'REPARACION');
  end if;
end $$;
