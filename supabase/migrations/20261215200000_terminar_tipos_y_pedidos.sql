-- BD-14 · Terminar y facturar los tipos nuevos (decisiones del administrador, 15/12/2026 22:27–22:45).
-- NO toca la 20261215190000 (ya en producción): esta va detrás.
--
-- Qué hace:
--   1. trabajo_terminados: lo que se anota al terminar INC, DIA, REM, INS, DES, PRE, EST, FAB, ALQ e INT, y fn_trabajo_terminar (técnico en lo suyo, oficina y administración).
--      PRE y EST con resultado PENDIENTE guardan los datos y dejan el trabajo ABIERTO; con ACEPTADO o RECHAZADO se cierra.
--   2. MTP: servicio realizado como mantenimiento con el flujo de siempre (equipos, resultado, cierre). Sin plan no mueve vencimientos:
--      el servicio queda con plan vacío y colgado de su trabajo (servicios_plan_check pasa a «plan o trabajo»).
--   3. fn_plan_crear_desde_trabajo: se OFRECE desde un MTP o una INS terminados; idempotente por clave, un solo plan por centro, código cccc-cc-pp,
--      y el próximo vencimiento cuenta desde ese trabajo.
--   4. trabajos.trabajo_origen_id (INC no resuelta → REP, PRE aceptado → INS) y fn_trabajo_abrir con un parámetro más (p_trabajo_origen_id).
--      fn_movil_ejecutar pasa ya centro_id y trabajo_origen_id a fn_trabajo_abrir.
--   5. Pedidos (fn_pedidos_contenido): llevan pedido MTO, REP, INS, DES, PRE, EST y REM con cargo. Sin plan, el campo 19 es T-nnnnn.
--      El campo 24 se queda con «2». Sin freno de duplicados en la base.
--   5b. PRE: lleva pedido solo cuando se ACEPTA (resultado ACEPTADO); rechazado o pendiente no lo llevan (decisión del 15/12 23:20). EST no cambia.
--   5c. Equipos al terminar (decisión del 15/12 23:20): INS los da de ALTA en el centro (y en el plan del trabajo o en el único plan activo del centro);
--      DES los da de BAJA (equipo de baja y fuera de su plan); ALQ los deja en el centro del cliente marcados en_alquiler; FAB solo da de alta los
--      equipos que se quedan (centro vacío = propios), el resto se cierra con nota. equipos.en_alquiler es columna nueva.
--   5d. REM con cargo lo marca SOLO la oficina (o administración): el técnico no puede; fn_trabajo_remoto_cargo lo fija después de terminar.
--   5e. Cola del móvil: la operación trabajo_terminar (fn_movil_ejecutar y fn_movil_trabajo).
--   6. El técnico puede crear FAB e INT (fn_trabajo_abrir no limita por tipo ni por rol; se deja probado) y terminar los trabajos nuevos que sean
--      suyos o estén sin asignar, como ya cierra el mantenimiento desde el móvil. Crear un plan desde un MTP o una INS: solo oficina y administración.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración, la copia del día y la comprobación previa.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215200000_terminar_tipos_y_pedidos.sql (nunca se niega por tener datos: copia a tablas de respaldo y vuelve atrás).

-- ---------------------------------------------------------------------------
-- 1. Esquema
-- ---------------------------------------------------------------------------
alter table public.trabajos add column trabajo_origen_id bigint references public.trabajos (id);
alter table public.trabajos add constraint trabajos_origen_distinto check (trabajo_origen_id is null or trabajo_origen_id <> id);
create index trabajos_trabajo_origen_id_idx on public.trabajos (trabajo_origen_id) where trabajo_origen_id is not null;

create table public.trabajo_terminados (
  trabajo_id     bigint primary key references public.trabajos (id),
  nota           text,
  resuelto       text check (resuelto in ('RESUELTO', 'PASA_A_OTRO')),
  con_cargo      boolean,
  fecha          date,
  fecha_envio    date,
  resultado      text check (resultado in ('ACEPTADO', 'RECHAZADO', 'PENDIENTE')),
  equipos        bigint[] not null default '{}',
  creado_por     uuid references public.usuarios (id),
  actualizado_en timestamptz not null default now()
);
create index trabajo_terminados_creado_por_idx on public.trabajo_terminados (creado_por);
alter table public.trabajo_terminados enable row level security;
revoke all on public.trabajo_terminados from public, anon, authenticated;
grant select on public.trabajo_terminados to authenticated;
-- Ve lo que anota quien ve el trabajo (las políticas de trabajos se aplican dentro de la subconsulta).
create policy trabajo_terminados_lectura on public.trabajo_terminados for select to authenticated
  using (exists (select 1 from public.trabajos t where t.id = trabajo_id));

-- El servicio de un mantenimiento puntual (MTP) no tiene plan: cuelga de su trabajo. La reparación sin plan ya colgaba de su trabajo.
-- Equipo de alquiler: figura en el centro del cliente, marcado.
alter table public.equipos add column en_alquiler boolean not null default false;

alter table public.servicios drop constraint servicios_plan_check;
alter table public.servicios add constraint servicios_plan_check check (plan_id is not null or trabajo_id is not null);

-- ---------------------------------------------------------------------------
-- 2. MTP: el resultado se registra como mantenimiento (fn_trabajo_registrar_resultado; el resto de la función no cambia)
-- ---------------------------------------------------------------------------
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
  v_tipo_serv  text;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  -- Mantenimiento, mantenimiento puntual (MTP) y reparación guardan resultado en servicios. El MTP se guarda como servicio de MANTENIMIENTO sin plan
  -- (no mueve vencimientos hasta que se le ofrezca y cree un plan). El resto de tipos se terminan con fn_trabajo_terminar: no simulan un resultado.
  if v_trabajo.tipo not in ('MANTENIMIENTO', 'MTP', 'REPARACION') then
    raise exception 'El registro del resultado de un trabajo de tipo % aún no está habilitado', v_trabajo.tipo;
  end if;
  v_tipo_serv := case v_trabajo.tipo when 'MTP' then 'MANTENIMIENTO' else v_trabajo.tipo end;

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
    if v_tipo_serv = 'MANTENIMIENTO' then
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
      (v_trabajo.plan_id, p_trabajo_id, v_tipo_serv, 'REALIZADO', p_fecha, v_renov,
       p_periodicidad_confirmada, p_notas, p_autor)
    returning id into v_id;
  else
    v_resultado := 'PARCIAL';
    -- Un solo parcial vigente por trabajo: si ya existe, se reutiliza.
    select s.id into v_id from public.servicios s
     where s.trabajo_id = p_trabajo_id and s.resultado = 'PARCIAL' and not s.anulado;
    if v_id is null then
      insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, notas, creado_por)
      values (v_trabajo.plan_id, p_trabajo_id, v_tipo_serv, 'PARCIAL', p_fecha, p_notas, p_autor)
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

-- ---------------------------------------------------------------------------
-- 3. fn_trabajo_abrir: un parámetro más (p_trabajo_origen_id). Cambia la firma: se retira la de 10 parámetros.
--    Se conserva todo lo demás: cerrojo por clave, rechazo de matriz, reglas del catálogo, mensaje propio del segundo MTO, revoke/grant.
-- ---------------------------------------------------------------------------
drop function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint);
CREATE OR REPLACE FUNCTION public.fn_trabajo_abrir(p_clave uuid, p_plan_id text, p_tipo text, p_nivel_detalle text, p_cantidad integer DEFAULT NULL::integer, p_descripcion text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_centro_id bigint DEFAULT NULL::bigint, p_trabajo_origen_id bigint DEFAULT NULL::bigint)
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
  v_origen record;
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

  -- Enlace con el trabajo que lleva a este (INC no resuelta → REP, PRE aceptado → INS): existe, no está anulado y es del mismo centro.
  if p_trabajo_origen_id is not null then
    select w.id, w.estado, coalesce(pl.centro_id, w.centro_id) as centro_id into v_origen
      from public.trabajos w left join public.planes pl on pl.id = w.plan_id
     where w.id = p_trabajo_origen_id;
    if not found then
      raise exception 'El trabajo de origen % no existe', p_trabajo_origen_id;
    end if;
    if v_origen.estado = 'ANULADO' then
      raise exception 'El trabajo de origen % está anulado', p_trabajo_origen_id;
    end if;
    if v_origen.centro_id is distinct from v_centro then
      raise exception 'El trabajo de origen % no es del mismo centro', p_trabajo_origen_id;
    end if;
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

  insert into public.trabajos (plan_id, centro_id, tipo, donde_se_hace, trabajo_origen_id)
  values (p_plan_id, v_centro, v_tipo.tipo_valor, v_donde, p_trabajo_origen_id)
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
                       'nivel_detalle', p_nivel_detalle, 'cantidad', v_total, 'identificados', v_n,
                       'trabajo_origen_id', p_trabajo_origen_id),
    p_origen, p_autor);
  return v_id;
end $function$;
revoke all on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint, bigint) from public, anon;
grant execute on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint, bigint) to authenticated;

-- fn_movil_trabajo: 'trabajo_terminar' se reconoce como operación de un trabajo (para conflictos y cierre).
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
    when 'trabajo_recoger', 'trabajo_identificar', 'trabajo_registrar_resultado', 'trabajo_entregar', 'trabajo_terminar',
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

-- fn_movil_ejecutar: 'trabajo_abrir' pasa también centro_id y trabajo_origen_id (antes no llegaban a la base desde la cola del móvil).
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
      (a->>'cantidad')::integer,a->>'descripcion',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen,
      (a->>'centro_id')::bigint,(a->>'trabajo_origen_id')::bigint));
    when 'trabajo_terminar' then return to_jsonb(public.fn_trabajo_terminar(p_clave,(a->>'trabajo_id')::bigint,a->>'nota',a->>'resuelto',(a->>'con_cargo')::boolean,(a->>'fecha')::date,(a->>'fecha_envio')::date,a->>'resultado',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen,a->'equipos_nuevos'));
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

-- ---------------------------------------------------------------------------
-- 4. Pedidos: fn_pedidos_contenido (el campo 24 sigue con '2'; ningún freno de duplicados)
-- ---------------------------------------------------------------------------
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
  -- Llevan pedido: mantenimiento, reparación, instalación, desinstalación, presupuesto (solo aceptado) y estudio; la asistencia remota solo si se marcó CON cargo al terminar.
  -- Incidencia, diagnóstico, mantenimiento puntual, fabricación, alquiler y trabajo interno no llevan. Con o sin plan (sin plan, campo 19 = T-nnnnn).
  select w.id into v_id from public.trabajos w
   where w.id = any (v_ids)
     and not (w.tipo in ('MANTENIMIENTO', 'REPARACION', 'INS', 'DES', 'EST')
              or (w.tipo = 'PRE' and exists (select 1 from public.trabajo_terminados tt where tt.trabajo_id = w.id and tt.resultado = 'ACEPTADO'))
              or (w.tipo = 'REM' and exists (select 1 from public.trabajo_terminados tt where tt.trabajo_id = w.id and tt.con_cargo is true)))
   limit 1;
  if found then
    raise exception 'El trabajo % no lleva pedido: solo mantenimiento, reparación, instalación, desinstalación, presupuesto aceptado, estudio y asistencia remota con cargo', v_id;
  end if;
  select w.id into v_id from public.trabajos w left join public.planes pl on pl.id = w.plan_id
   where w.id = any (v_ids) and coalesce(pl.centro_id, w.centro_id) is null limit 1;
  if found then
    raise exception 'El trabajo % no tiene centro: no lleva pedido', v_id;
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
    left join public.planes p on p.id = w.plan_id
    join public.centros ce  on ce.id = coalesce(p.centro_id, w.centro_id)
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
      coalesce(r.plan_id, 'T-' || lpad(r.id::text, 5, '0')),                 -- 19 SREFENCIA: el plan o, sin plan, el número de trabajo T-nnnnn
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
        case r.tipo when 'REPARACION' then 'Reparación equipos de ozono'
                    when 'INS' then 'Instalación equipos de ozono'
                    when 'DES' then 'Desinstalación equipos de ozono'
                    when 'PRE' then 'Presupuesto equipos de ozono'
                    when 'EST' then 'Estudio técnico equipos de ozono'
                    when 'REM' then 'Asistencia remota equipos de ozono'
                    else 'Mantenimiento equipos de ozono' end
        || coalesce(' · ' || nullif(btrim(r.descripcion), ''), '')),
      (coalesce(r.cantidad, 1) * 100)::text,
      p_pvp_centimos::text
    ], ';');
    v_lineas := v_lineas || c;
  end loop;

  return array_to_string(v_lineas, E'\r\n') || E'\r\n';
end $function$;

-- ---------------------------------------------------------------------------
-- 5. fn_trabajo_terminar: INC, DIA, REM, INS, DES, PRE, EST, FAB, ALQ e INT
--    Técnico (sus trabajos o los sin asignar), oficina y administración. MTO, REP y MTP se terminan con su resultado y su cierre de siempre.
-- ---------------------------------------------------------------------------
create function public.fn_trabajo_terminar(
  p_clave uuid, p_trabajo_id bigint, p_nota text default null, p_resuelto text default null, p_con_cargo boolean default null,
  p_fecha date default null, p_fecha_envio date default null, p_resultado text default null, p_equipos bigint[] default '{}',
  p_autor uuid default null, p_origen text default 'OFICINA', p_equipos_nuevos jsonb default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_prev    text;
  v_quien   record;
  v_t       public.trabajos;
  v_codigo  text;
  v_nota    text := nullif(btrim(p_nota), '');
  v_falta   bigint;
  v_cierra  boolean := true;
  v_equipos bigint[] := coalesce(p_equipos, '{}');
  v_nuevos  jsonb := p_equipos_nuevos;
  v_nuevo   jsonb;
  v_creados bigint[] := '{}';
  v_todos   bigint[];
  v_id      bigint;
  v_e       public.equipos;
  v_centro  bigint;
  v_plan    text;
begin
  -- Cerrojo por clave y «usuario sin perfil activo»: fn_evento_existente. Un reintento devuelve el mismo trabajo.
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  -- Terminan los tres perfiles (decisión del administrador, 15/12 23:12). El técnico, solo los trabajos suyos o sin asignar.
  if v_quien.rol is null or v_quien.rol not in ('tecnico', 'oficina', 'administracion') then
    raise exception 'Tu perfil no termina trabajos';
  end if;

  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  if v_quien.rol = 'tecnico' and v_t.tecnico_id is not null and v_t.tecnico_id <> v_quien.autor then
    raise exception 'El trabajo % no es tuyo', p_trabajo_id;
  end if;
  if v_t.estado <> 'ABIERTO' then
    raise exception 'El trabajo % no está abierto (estado %)', p_trabajo_id, v_t.estado;
  end if;
  select tt.codigo into v_codigo from public.trabajo_tipos tt where tt.tipo_valor = v_t.tipo;

  if array_ndims(v_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;
  if array_position(v_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;

  -- Equipos nuevos: [{modelo, numero_serie}, ...] (instalados, alquilados o fabricados que se quedan).
  if v_nuevos is not null and jsonb_typeof(v_nuevos) = 'null' then v_nuevos := null; end if;
  if v_nuevos is not null then
    if jsonb_typeof(v_nuevos) <> 'array' then
      raise exception 'Los equipos nuevos tienen que ser una lista';
    end if;
    for v_nuevo in select * from jsonb_array_elements(v_nuevos) loop
      if jsonb_typeof(v_nuevo) <> 'object' or nullif(btrim(v_nuevo ->> 'modelo'), '') is null
         or nullif(btrim(v_nuevo ->> 'numero_serie'), '') is null then
        raise exception 'Cada equipo nuevo necesita modelo y número de serie';
      end if;
    end loop;
  end if;
  if v_codigo not in ('INS', 'DES', 'ALQ', 'FAB') and (cardinality(v_equipos) > 0 or jsonb_array_length(coalesce(v_nuevos, '[]')) > 0) then
    raise exception 'Un trabajo de este tipo no lleva equipos al terminar';
  end if;
  if v_codigo = 'DES' and jsonb_array_length(coalesce(v_nuevos, '[]')) > 0 then
    raise exception 'En una desinstalación se retiran equipos que ya existen: no se dan de alta nuevos';
  end if;
  if v_codigo = 'FAB' and cardinality(v_equipos) > 0 then
    raise exception 'En una fabricación se dan de alta equipos nuevos (los que se quedan), no equipos que ya existen';
  end if;

  case v_codigo
    when 'INC', 'DIA', 'REM' then
      if v_nota is null then
        raise exception 'Falta la nota de cierre';
      end if;
      if p_resuelto is null or p_resuelto not in ('RESUELTO', 'PASA_A_OTRO') then
        raise exception 'Hay que indicar si está resuelto (RESUELTO) o pasa a otro trabajo (PASA_A_OTRO)';
      end if;
      -- Con o sin cargo lo marca solo la oficina (o administración), al terminar o después (fn_trabajo_remoto_cargo): decide si lleva pedido.
      if p_con_cargo is not null and (v_codigo <> 'REM' or v_quien.rol = 'tecnico') then
        raise exception 'Solo la oficina marca si la asistencia remota es con cargo';
      end if;
    when 'INS', 'DES' then
      if p_fecha is null then
        raise exception 'Falta la fecha de la %', case v_codigo when 'INS' then 'instalación' else 'desinstalación' end;
      end if;
      if cardinality(v_equipos) + jsonb_array_length(coalesce(v_nuevos, '[]')) = 0 then
        raise exception 'Faltan los equipos %', case v_codigo when 'INS' then 'instalados' else 'retirados' end;
      end if;
      select x into v_falta from unnest(v_equipos) x where not exists (select 1 from public.equipos q where q.id = x) limit 1;
      if v_falta is not null then
        raise exception 'El equipo % no existe', v_falta;
      end if;
    when 'PRE', 'EST' then
      if p_fecha_envio is null then
        raise exception 'Falta la fecha de envío';
      end if;
      if p_resultado is null or p_resultado not in ('ACEPTADO', 'RECHAZADO', 'PENDIENTE') then
        raise exception 'Hay que indicar el resultado: ACEPTADO, RECHAZADO o PENDIENTE';
      end if;
      -- Pendiente: se anotan los datos y el trabajo sigue abierto hasta que haya respuesta.
      v_cierra := p_resultado <> 'PENDIENTE';
    when 'FAB', 'ALQ', 'INT' then
      if v_nota is null then
        raise exception 'Falta la nota de cierre';
      end if;
      if v_codigo = 'ALQ' then
        select x into v_falta from unnest(v_equipos) x where not exists (select 1 from public.equipos q where q.id = x) limit 1;
        if v_falta is not null then
          raise exception 'El equipo % no existe', v_falta;
        end if;
      end if;
    else
      raise exception 'Un trabajo de tipo % no se termina aquí: se termina con su resultado y su cierre', coalesce(v_codigo, v_t.tipo);
  end case;

  -- R-067 P1-1 (corregido por R-059): no se cierra con equipos del trabajo que estén FÍSICAMENTE fuera del cliente o sin entregar, sea cual sea
  -- donde_se_hace (un trabajo sin plan nace en el taller y sus equipos pueden no haberse movido nunca):
  --   · RECOGIDO o EN_TALLER: siempre bloquea (el equipo ya salió del cliente).
  --   · TERMINADO o PARCIAL: bloquea si el trabajo es del taller (falta entregarlo).
  --   · EN_CLIENTE (nunca recogido) y ENTREGADO: no bloquean.
  -- Así un INC, DIA, REM… no deja un equipo recogido sin trabajo abierto, y un trabajo cuyos equipos nunca pasaron por el taller se termina sin inventar una recogida.
  if v_cierra then
    select coalesce(sum(te.cantidad), 0) into v_falta from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado
       and (te.situacion in ('RECOGIDO', 'EN_TALLER')
            or (te.situacion in ('PARCIAL', 'TERMINADO') and v_t.donde_se_hace = 'TALLER'));
    if v_falta > 0 then
      raise exception 'Quedan % equipos por entregar', v_falta;
    end if;
  end if;

  -- Equipos (decisión del administrador, 15/12 23:20).
  if v_codigo in ('INS', 'DES', 'ALQ', 'FAB') and (cardinality(v_equipos) > 0 or jsonb_array_length(coalesce(v_nuevos, '[]')) > 0) then
    v_centro := coalesce((select pl.centro_id from public.planes pl where pl.id = v_t.plan_id), v_t.centro_id);
    if v_codigo <> 'FAB' and v_centro is null then
      raise exception 'El trabajo % no tiene centro: no se pueden dar de alta ni de baja equipos', p_trabajo_id;
    end if;
    if v_codigo = 'DES' then
      -- BAJA en el centro y fuera de su plan.
      foreach v_id in array v_equipos loop
        select * into v_e from public.equipos q where q.id = v_id for update;
        if not v_e.activo then
          raise exception 'El equipo % ya está de baja', v_id;
        end if;
        if v_e.centro_id is distinct from v_centro then
          raise exception 'El equipo % no está en el centro del trabajo', v_id;
        end if;
        update public.equipos set activo = false where id = v_id;
        update public.plan_equipos pe set baja_en = greatest(pe.alta_en, p_fecha) where pe.equipo_id = v_id and pe.baja_en is null;
      end loop;
    else
      -- INS y ALQ: equipos que ya existen, al centro. (FAB: solo equipos nuevos.)
      foreach v_id in array v_equipos loop
        select * into v_e from public.equipos q where q.id = v_id for update;
        if not v_e.activo then
          raise exception 'El equipo % está de baja', v_id;
        end if;
        if v_e.centro_id is not null and v_e.centro_id <> v_centro then
          raise exception 'El equipo % está en otro centro', v_id;
        end if;
        update public.equipos set centro_id = v_centro, en_alquiler = (en_alquiler or v_codigo = 'ALQ') where id = v_id;
      end loop;
      -- Equipos nuevos: ALTA. En FAB, sin centro (propios, listos para instalar, alquilar o mantener).
      if v_nuevos is not null then
        for v_nuevo in select * from jsonb_array_elements(v_nuevos) loop
          insert into public.equipos (centro_id, modelo, numero_serie, alta_desde, en_alquiler)
          values (case when v_codigo = 'FAB' then null else v_centro end, btrim(v_nuevo ->> 'modelo'), btrim(v_nuevo ->> 'numero_serie'),
                  case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_codigo = 'ALQ')
          returning id into v_id;
          v_creados := v_creados || v_id;
        end loop;
      end if;
      -- INS: listos para su mantenimiento. Entran en el plan del trabajo o, sin plan, en el único plan activo del centro.
      -- Sin ninguno, se quedan en el centro y los recoge el plan que se cree desde esta instalación.
      if v_codigo = 'INS' then
        v_plan := v_t.plan_id;
        if v_plan is null then
          select case when count(*) = 1 then min(pl.id) end into v_plan from public.planes pl where pl.centro_id = v_centro and pl.activo;
        end if;
        if v_plan is not null then
          insert into public.plan_equipos (plan_id, equipo_id, alta_en)
          select v_plan, e, p_fecha from unnest(v_equipos || v_creados) e
          on conflict (plan_id, equipo_id) where baja_en is null do nothing;
        end if;
      end if;
    end if;
  end if;
  v_todos := v_equipos || v_creados;

  insert into public.trabajo_terminados as x (trabajo_id, nota, resuelto, con_cargo, fecha, fecha_envio, resultado, equipos, creado_por)
  values (p_trabajo_id, v_nota,
          case when v_codigo in ('INC', 'DIA', 'REM') then p_resuelto end,
          case when v_codigo = 'REM' then p_con_cargo end,
          case when v_codigo in ('INS', 'DES') then p_fecha end,
          case when v_codigo in ('PRE', 'EST') then p_fecha_envio end,
          case when v_codigo in ('PRE', 'EST') then p_resultado end,
          case when v_codigo in ('INS', 'DES', 'ALQ', 'FAB') then v_todos else '{}' end,
          v_quien.autor)
  on conflict (trabajo_id) do update
    set nota = coalesce(excluded.nota, x.nota), resuelto = excluded.resuelto, con_cargo = excluded.con_cargo, fecha = excluded.fecha,
        fecha_envio = excluded.fecha_envio, resultado = excluded.resultado, equipos = excluded.equipos, actualizado_en = now();

  if v_cierra then
    update public.trabajos set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor where id = p_trabajo_id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_terminar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('codigo_tipo', v_codigo, 'cerrado', v_cierra, 'nota', v_nota, 'resuelto', p_resuelto, 'con_cargo', p_con_cargo,
                       'resultado', p_resultado, 'fecha', p_fecha, 'fecha_envio', p_fecha_envio, 'equipos', to_jsonb(v_equipos), 'equipos_creados', to_jsonb(v_creados)),
    p_origen, v_quien.autor);
  return p_trabajo_id;
end $function$;
revoke all on function public.fn_trabajo_terminar(uuid, bigint, text, text, boolean, date, date, text, bigint[], uuid, text, jsonb) from public, anon;
grant execute on function public.fn_trabajo_terminar(uuid, bigint, text, text, boolean, date, date, text, bigint[], uuid, text, jsonb) to authenticated;

-- REM: con o sin cargo lo marca solo la oficina (o administración), después de terminar. Decide si el trabajo lleva pedido.
create function public.fn_trabajo_remoto_cargo(p_clave uuid, p_trabajo_id bigint, p_con_cargo boolean, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_prev  text;
  v_quien record;
  v_t     public.trabajos;
  v_codigo text;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion') then
    raise exception 'Solo la oficina marca si la asistencia remota es con cargo';
  end if;
  if p_con_cargo is null then
    raise exception 'Hay que indicar si es con cargo o sin cargo';
  end if;
  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  select tt.codigo into v_codigo from public.trabajo_tipos tt where tt.tipo_valor = v_t.tipo;
  if v_codigo is distinct from 'REM' then
    raise exception 'Solo una asistencia remota se marca con o sin cargo';
  end if;
  if not exists (select 1 from public.trabajo_terminados tt where tt.trabajo_id = p_trabajo_id) then
    raise exception 'El trabajo % todavía no está terminado', p_trabajo_id;
  end if;
  update public.trabajo_terminados set con_cargo = p_con_cargo, actualizado_en = now() where trabajo_id = p_trabajo_id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_remoto_cargo', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('con_cargo', p_con_cargo), p_origen, v_quien.autor);
  return p_trabajo_id;
end $function$;
revoke all on function public.fn_trabajo_remoto_cargo(uuid, bigint, boolean, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_remoto_cargo(uuid, bigint, boolean, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. fn_plan_crear_desde_trabajo: se OFRECE al terminar un MTP o una INS; nunca se crea solo.
--    Idempotente por clave. Un centro con plan activo no recibe otro: se devuelve el que ya tiene (creado = false).
--    El próximo vencimiento cuenta desde ese trabajo: su servicio realizado pasa a ser el último mantenimiento del plan nuevo.
-- ---------------------------------------------------------------------------
create function public.fn_plan_crear_desde_trabajo(
  p_clave uuid, p_trabajo_id bigint, p_periodicidad_meses smallint default null, p_autor uuid default null, p_origen text default 'OFICINA')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_prev    text;
  v_quien   record;
  v_t       public.trabajos;
  v_codigo  text;
  v_centro  public.centros;
  v_cliente text;
  v_plan    text;
  v_n       integer;
  v_meses   smallint;
  v_fecha   date;
  v_terminado public.trabajo_terminados;
  v_equipos bigint[];
  v_serv    bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return jsonb_build_object('plan_id', v_prev,
      'creado', coalesce((select (e.datos ->> 'creado')::boolean from public.eventos e where e.clave_operacion = p_clave), false));
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion') then
    raise exception 'Solo oficina y administración crean planes';
  end if;

  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  select tt.codigo into v_codigo from public.trabajo_tipos tt where tt.tipo_valor = v_t.tipo;
  if v_codigo not in ('MTP', 'INS') then
    raise exception 'Solo se ofrece crear el plan desde un mantenimiento puntual o una instalación';
  end if;
  if v_t.estado <> 'CERRADO' then
    raise exception 'El trabajo % todavía no está terminado', p_trabajo_id;
  end if;
  if v_t.centro_id is null then
    raise exception 'El trabajo % no tiene centro', p_trabajo_id;
  end if;
  if p_periodicidad_meses is not null and p_periodicidad_meses not between 1 and 120 then
    raise exception 'La periodicidad tiene que estar entre 1 y 120 meses';
  end if;

  -- Un solo plan por centro, también con claves distintas a la vez.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:plan-centro:' || v_t.centro_id::text, 0));
  select pl.id into v_plan from public.planes pl where pl.centro_id = v_t.centro_id and pl.activo order by pl.id limit 1;
  if v_plan is not null then
    perform public.fn_evento_registrar(p_clave, 'plan_crear_desde_trabajo', 'planes', v_plan,
      jsonb_build_object('trabajo_id', p_trabajo_id, 'plan_id', v_plan, 'creado', false, 'motivo', 'EL_CENTRO_YA_TIENE_PLAN'), p_origen, v_quien.autor);
    return jsonb_build_object('plan_id', v_plan, 'creado', false);
  end if;

  select c.* into v_centro from public.centros c where c.id = v_t.centro_id;
  select cl.codigo_erp into v_cliente from public.clientes cl where cl.id = v_centro.cliente_id;
  select coalesce(max((split_part(pl.id, '-', 3))::integer), 0) + 1 into v_n
    from public.planes pl where pl.centro_id = v_centro.id;
  if v_n > 99 then
    raise exception 'El centro ya no admite más planes (cccc-cc-pp llega a 99)';
  end if;
  v_plan := v_cliente || '-' || v_centro.numero || '-' || lpad(v_n::text, 2, '0');
  v_meses := coalesce(p_periodicidad_meses, 12);

  -- Fecha del trabajo: la de la instalación, o el día en que se terminó el último equipo del MTP (o el cierre).
  select * into v_terminado from public.trabajo_terminados tt where tt.trabajo_id = p_trabajo_id;
  v_fecha := coalesce(v_terminado.fecha,
                      (select max(te.terminado_en) from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id and not te.anulado),
                      (v_t.cerrado_en at time zone 'Europe/Madrid')::date);

  select coalesce(array_agg(distinct q.id), '{}') into v_equipos
    from (select te.equipo_id as id from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id and not te.anulado and te.equipo_id is not null
          union select unnest(coalesce(v_terminado.equipos, '{}'))) x
    join public.equipos q on q.id = x.id and q.centro_id = v_centro.id;

  insert into public.planes (id, centro_id, periodicidad_meses, nivel_periodicidad, nivel_detalle, donde_se_hace)
  values (v_plan, v_centro.id, v_meses,
          case when p_periodicidad_meses is null then 'SIN CONFIRMAR' else 'CONFIRMADO' end,
          case when cardinality(v_equipos) > 0 then 'IDENTIFICADOS' else 'SIN_CANTIDAD' end,
          v_t.donde_se_hace);

  insert into public.plan_equipos (plan_id, equipo_id, alta_en) select v_plan, e, v_fecha from unnest(v_equipos) e;

  -- Último mantenimiento del plan = este trabajo. MTP: su servicio (sin plan hasta ahora) pasa al plan nuevo. INS: servicio nuevo del plan, colgado de la instalación.
  update public.servicios s set plan_id = v_plan
   where s.trabajo_id = p_trabajo_id and s.plan_id is null and s.resultado = 'REALIZADO' and s.tipo = 'MANTENIMIENTO' and not s.anulado
   returning s.id into v_serv;
  if v_serv is null then
    insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion, notas, creado_por)
    values (v_plan, p_trabajo_id, 'MANTENIMIENTO', 'REALIZADO', v_fecha, v_fecha,
            'Alta del plan desde el trabajo ' || p_trabajo_id::text, v_quien.autor)
    returning id into v_serv;
  end if;

  perform public.fn_evento_registrar(p_clave, 'plan_crear_desde_trabajo', 'planes', v_plan,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'plan_id', v_plan, 'creado', true, 'codigo_tipo', v_codigo,
                       'periodicidad_meses', v_meses, 'fecha', v_fecha, 'servicio_id', v_serv, 'equipos', to_jsonb(v_equipos)),
    p_origen, v_quien.autor);
  return jsonb_build_object('plan_id', v_plan, 'creado', true);
end $function$;
revoke all on function public.fn_plan_crear_desde_trabajo(uuid, bigint, smallint, uuid, text) from public, anon;
grant execute on function public.fn_plan_crear_desde_trabajo(uuid, bigint, smallint, uuid, text) to authenticated;
