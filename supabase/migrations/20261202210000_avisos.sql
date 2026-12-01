-- KO-MTO · Encargo #113 · Avisos: llamadas recibidas de clientes.
-- Decisión de administración del 01/12/2026 (docs/DECISIONES.md). Una llamada recibida se registra como
-- aviso: INCIDENCIA (avería tras un servicio o reparación), PEDIDO_MANTENIMIENTO, REPARACION o
-- PRESUPUESTO. Efectos:
--   · INCIDENCIA abierta → el plan reclama y queda en P1 mientras siga abierta.
--   · PEDIDO_MANTENIMIENTO abierto → el plan queda en P1 aunque no esté vencido.
--   · REPARACION → abre un trabajo de REPARACIÓN en el plan, enlazado al aviso.
--   · PRESUPUESTO → sin efecto; se apunta la fecha de envío (el presupuesto se hace en el ERP).
-- Al cerrar el aviso se retira su efecto en la prioridad; la reclamación del Excel se respeta
-- (no se toca planes.reclama: el efecto se calcula en fn_vencimientos).
-- Solo con funciones de negocio (clave de operación + huella, como #108). Oficina y administración
-- registran y cierran; el técnico ve los avisos de sus trabajos.
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- 1. Tabla
-- ---------------------------------------------------------------------------
create table public.avisos (
  id                      bigint generated always as identity primary key,
  tipo                    text not null
                          check (tipo in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO', 'REPARACION', 'PRESUPUESTO')),
  centro_id               bigint not null references public.centros (id),
  plan_id                 text references public.planes (id),
  quien_llama             text,
  telefono                text,
  descripcion             text not null check (btrim(descripcion) <> ''),
  estado                  text not null default 'ABIERTO' check (estado in ('ABIERTO', 'CERRADO')),
  resolucion              text,
  trabajo_id              bigint references public.trabajos (id),
  presupuesto_enviado_en  date,
  recibido_en             timestamptz not null default now(),
  autor                   uuid references public.usuarios (id),
  cerrado_en              timestamptz,
  cerrado_por             uuid references public.usuarios (id),
  check ((estado = 'CERRADO') = (cerrado_en is not null)),
  check (tipo <> 'REPARACION' or plan_id is not null),
  check (presupuesto_enviado_en is null or tipo = 'PRESUPUESTO')
);
create index avisos_centro_id_idx on public.avisos (centro_id);
create index avisos_plan_id_idx on public.avisos (plan_id);
create index avisos_trabajo_id_idx on public.avisos (trabajo_id);
create index avisos_autor_idx on public.avisos (autor);
create index avisos_cerrado_por_idx on public.avisos (cerrado_por);
create index avisos_abiertos_idx on public.avisos (plan_id) where estado = 'ABIERTO';
comment on table public.avisos is 'Llamadas recibidas de clientes (#113): incidencia, pedido de mantenimiento, reparación o presupuesto.';

alter table public.avisos enable row level security;
revoke all on public.avisos from anon, authenticated;
grant select on public.avisos to authenticated;
create policy oficina_lee on public.avisos for select to authenticated
  using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.avisos for select to authenticated
  using ((select public.fn_es_tecnico()) and trabajo_id is not null and public.fn_trabajo_es_mio(trabajo_id));

-- ---------------------------------------------------------------------------
-- 2. Registrar un aviso
-- ---------------------------------------------------------------------------
create function public.fn_aviso_registrar(
  p_clave uuid, p_tipo text, p_plan_id text, p_centro_id bigint, p_quien_llama text, p_telefono text,
  p_descripcion text, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev    text;
  v_quien   record;
  v_centro  bigint;
  v_trabajo bigint;
  v_id      bigint;
  v_huella  text := md5(jsonb_build_array('aviso_registrar', p_tipo, p_plan_id, p_centro_id, p_quien_llama,
                                          p_telefono, p_descripcion)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'aviso_registrar', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración registran avisos';
  end if;
  if p_tipo is null or p_tipo not in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO', 'REPARACION', 'PRESUPUESTO') then
    raise exception 'Tipo de aviso desconocido: %', coalesce(p_tipo, '?');
  end if;
  if nullif(btrim(p_descripcion), '') is null then
    raise exception 'Falta la descripción del aviso';
  end if;

  if p_plan_id is not null then
    select p.centro_id into v_centro from public.planes p where p.id = p_plan_id;
    if not found then
      raise exception 'El plan % no existe', p_plan_id;
    end if;
    if p_centro_id is not null and p_centro_id <> v_centro then
      raise exception 'El plan % no es de ese centro', p_plan_id;
    end if;
  else
    if p_tipo = 'REPARACION' then
      raise exception 'Una reparación necesita el plan';
    end if;
    -- Una incidencia o un pedido de mantenimiento cuentan en vencimientos: sin plan no tendrían efecto.
    if p_tipo in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO') then
      raise exception 'Una incidencia o un pedido de mantenimiento necesitan el plan';
    end if;
    select t.id into v_centro from public.centros t where t.id = p_centro_id;
    if v_centro is null then
      raise exception 'Hay que indicar el plan o el centro';
    end if;
  end if;

  -- Reparación: abre el trabajo (con su propia clave, derivada de la del aviso: un reintento no duplica).
  if p_tipo = 'REPARACION' then
    v_trabajo := public.fn_trabajo_abrir(md5(p_clave::text || '|trabajo')::uuid, p_plan_id, 'REPARACION',
                                         'SIN_CANTIDAD', null, btrim(p_descripcion), '{}', v_quien.autor, p_origen);
  end if;

  insert into public.avisos (tipo, centro_id, plan_id, quien_llama, telefono, descripcion, trabajo_id, autor)
  values (p_tipo, v_centro, p_plan_id, nullif(btrim(p_quien_llama), ''), nullif(btrim(p_telefono), ''),
          btrim(p_descripcion), v_trabajo, v_quien.autor)
  returning id into v_id;

  perform public.fn_evento_registrar(
    p_clave, 'aviso_registrar', 'avisos', v_id::text,
    jsonb_build_object('tipo', p_tipo, 'plan_id', p_plan_id, 'centro_id', v_centro, 'trabajo_id', v_trabajo,
                       'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Presupuesto enviado (solo avisos de tipo PRESUPUESTO)
-- ---------------------------------------------------------------------------
create function public.fn_aviso_presupuesto_enviado(
  p_clave uuid, p_aviso_id bigint, p_fecha date, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_aviso  public.avisos;
  v_huella text := md5(jsonb_build_array('aviso_presupuesto_enviado', p_aviso_id, p_fecha)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'aviso_presupuesto_enviado', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración actualizan avisos';
  end if;
  select * into v_aviso from public.avisos a where a.id = p_aviso_id for update;
  if not found or v_aviso.tipo <> 'PRESUPUESTO' then
    raise exception 'El aviso no existe o no es de presupuesto';
  end if;
  if p_fecha is null then
    raise exception 'Falta la fecha de envío';
  end if;
  update public.avisos set presupuesto_enviado_en = p_fecha where id = v_aviso.id;
  perform public.fn_evento_registrar(
    p_clave, 'aviso_presupuesto_enviado', 'avisos', v_aviso.id::text,
    jsonb_build_object('antes', v_aviso.presupuesto_enviado_en, 'despues', p_fecha, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_aviso.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Cerrar un aviso (retira su efecto en la prioridad)
-- ---------------------------------------------------------------------------
create function public.fn_aviso_cerrar(
  p_clave uuid, p_aviso_id bigint, p_resolucion text, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_aviso  public.avisos;
  v_huella text := md5(jsonb_build_array('aviso_cerrar', p_aviso_id, p_resolucion)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'aviso_cerrar', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración cierran avisos';
  end if;
  if nullif(btrim(p_resolucion), '') is null then
    raise exception 'Falta la resolución';
  end if;
  select * into v_aviso from public.avisos a where a.id = p_aviso_id for update;
  if not found then
    raise exception 'El aviso no existe';
  end if;
  if v_aviso.estado = 'CERRADO' then
    raise exception 'El aviso ya está cerrado';
  end if;
  update public.avisos
     set estado = 'CERRADO', resolucion = btrim(p_resolucion), cerrado_en = clock_timestamp(),
         cerrado_por = v_quien.autor
   where id = v_aviso.id;
  perform public.fn_evento_registrar(
    p_clave, 'aviso_cerrar', 'avisos', v_aviso.id::text,
    jsonb_build_object('tipo', v_aviso.tipo, 'plan_id', v_aviso.plan_id, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_aviso.id;
end;
$$;

revoke all on function public.fn_aviso_registrar(uuid, text, text, bigint, text, text, text, uuid, text) from public, anon;
revoke all on function public.fn_aviso_presupuesto_enviado(uuid, bigint, date, uuid, text) from public, anon;
revoke all on function public.fn_aviso_cerrar(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_aviso_registrar(uuid, text, text, bigint, text, text, text, uuid, text) to authenticated;
grant execute on function public.fn_aviso_presupuesto_enviado(uuid, bigint, date, uuid, text) to authenticated;
grant execute on function public.fn_aviso_cerrar(uuid, bigint, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Lista de avisos para la pantalla (security_invoker: respeta los permisos de quien la lee)
-- ---------------------------------------------------------------------------
create view public.v_avisos
with (security_invoker = true)
as
select a.id, a.tipo, a.estado, a.recibido_en, a.plan_id, a.centro_id,
       cl.codigo_erp as cliente_codigo, cl.nombre as cliente, ce.numero as centro_numero, ce.nombre as centro,
       ce.poblacion, a.quien_llama, a.telefono, a.descripcion, a.trabajo_id, a.presupuesto_enviado_en,
       a.resolucion, a.cerrado_en,
       (current_date - (a.recibido_en at time zone 'Europe/Madrid')::date) as dias_abierto
from public.avisos a
join public.centros ce on ce.id = a.centro_id
join public.clientes cl on cl.id = ce.cliente_id;
revoke all on public.v_avisos from public, anon;
grant select on public.v_avisos to authenticated;

-- ---------------------------------------------------------------------------
-- 5 bis. Efecto de los avisos en vencimientos: solo indicadores por plan
--    SECURITY DEFINER para que el cálculo no dependa de qué avisos deja ver RLS a cada perfil
--    (revisión de #123). No devuelve ningún detalle del aviso. Una cuenta conectada necesita
--    perfil activo; las conexiones de servidor (sin cuenta) lo usan para la vista y las cargas.
-- ---------------------------------------------------------------------------
create function public.fn_avisos_efecto(p_hoy date)
returns table (plan_id text, incidencia boolean, p1 boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and public.fn_mi_rol() is null then
    return;
  end if;
  return query
  select v.plan_id,
         bool_or(v.tipo = 'INCIDENCIA'),
         bool_or(v.tipo in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO'))
  from public.avisos v
  where v.estado = 'ABIERTO' and v.plan_id is not null
    and v.tipo in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO')   -- solo los que tienen efecto: los demás no asoman
    and v.recibido_en::date <= p_hoy
  group by v.plan_id;
end;
$$;
revoke all on function public.fn_avisos_efecto(date) from public, anon;
grant execute on function public.fn_avisos_efecto(date) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. fn_vencimientos: los avisos abiertos cuentan en «reclama» y en la prioridad
--    (mismo tipo devuelto; la vista v_vencimientos no cambia)
-- ---------------------------------------------------------------------------
create or replace function public.fn_vencimientos(p_hoy date)
returns table (
  plan_id                    text,
  centro_id                  bigint,
  situacion                  text,
  reclama                    boolean,
  nivel_periodicidad         text,
  activo                     boolean,
  ultimo_servicio_vigente    date,
  periodicidad_aplicada      smallint,
  periodicidad_origen        text,
  vencimiento                date,
  dias                       integer,
  estado                     text,
  prioridad                  text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with
  -- Servicios que renuevan: solo REALIZADO + MANTENIMIENTO, no anulados.
  -- Fecha que renueva: el día en que se terminó el último equipo (fecha_renovacion);
  -- en servicios sin ese dato (históricos), su fecha.
  renovaciones as (
    select s.plan_id, coalesce(s.fecha_renovacion, s.fecha) as fecha
    from public.servicios s
    where s.resultado = 'REALIZADO'
      and s.tipo = 'MANTENIMIENTO'
      and not s.anulado
    union all
    -- Albaranes históricos anteriores a la app (alimentan el último servicio, como en el Excel).
    -- Un albarán vinculado a un servicio no renueva por su cuenta: manda el servicio
    -- (su fecha de renovación y su anulación). Maestro §5.
    select a.plan_id, a.fecha
    from public.albaranes a
    where a.origen = 'HISTORICO'
      and a.plan_id is not null
      and a.servicio_id is null
  ),
  ultimo as (
    select r.plan_id, max(r.fecha) as fecha
    from renovaciones r
    where r.fecha between date '2000-01-01' and p_hoy   -- una fecha futura no cuenta
    group by r.plan_id
  ),
  -- Periodicidad confirmada en el último servicio REALIZADO (hasta p_hoy) que la trae.
  confirmada as (
    select distinct on (s.plan_id)
           s.plan_id, s.periodicidad_confirmada
    from public.servicios s
    where s.resultado = 'REALIZADO'
      and not s.anulado
      and s.periodicidad_confirmada is not null
      and coalesce(s.fecha_renovacion, s.fecha) <= p_hoy
    order by s.plan_id, coalesce(s.fecha_renovacion, s.fecha) desc, s.id desc
  ),
  -- Avisos abiertos (#113): una INCIDENCIA hace que el plan reclame; una INCIDENCIA o un
  -- PEDIDO_MANTENIMIENTO lo ponen en P1 mientras sigan abiertos. La reclamación del Excel se respeta.
  -- Solo los indicadores, calculados sin los permisos de fila de avisos: así oficina y técnico
  -- ven la misma prioridad para el mismo plan, y el técnico sigue sin ver el detalle del aviso.
  avisos_abiertos as (
    select e.plan_id, e.incidencia, e.p1 from public.fn_avisos_efecto(p_hoy) e
  ),
  base as (
    select
      p.id                    as plan_id,
      p.centro_id,
      p.situacion,
      (p.reclama or coalesce(av.incidencia, false)) as reclama,
      coalesce(av.p1, false)  as aviso_p1,
      p.nivel_periodicidad,
      p.activo,
      p.fecha_programada,
      u.fecha                 as ultimo_servicio_vigente,
      coalesce(c.periodicidad_confirmada, p.periodicidad_meses, 12::smallint) as periodicidad_aplicada,
      case
        when c.periodicidad_confirmada is not null then 'SERVICIO'
        when p.periodicidad_meses is not null then 'PLAN'
        else 'POR DEFECTO (12)'
      end                     as periodicidad_origen
    from public.planes p
    left join ultimo u on u.plan_id = p.id
    left join confirmada c on c.plan_id = p.id
    left join avisos_abiertos av on av.plan_id = p.id
  ),
  -- Resultado registrado desde 45 días antes de la fecha programada (solo si ya pasó).
  tras_programada as (
    select
      p.id as plan_id,
      bool_or(s.resultado = 'REALIZADO' and s.tipo = 'MANTENIMIENTO') as hay_realizado,
      bool_or(s.resultado in ('NO REALIZADO', 'REPROGRAMADO'))        as hay_no_realizado,
      bool_or(s.resultado = 'PARCIAL')                                 as hay_parcial
    from public.planes p
    join public.servicios s
      on s.plan_id = p.id
     and not s.anulado
     and coalesce(s.fecha_renovacion, s.fecha) between p.fecha_programada - 45 and p_hoy
    where p.fecha_programada is not null
      and p.fecha_programada < p_hoy
    group by p.id
  ),
  -- Un PARCIAL vigente posterior a la última renovación deja el plan en PARCIAL — COMPLETAR
  -- (y conserva el vencimiento). Encargo #11.
  parcial_abierto as (
    select distinct s.plan_id
    from public.servicios s
    left join ultimo u on u.plan_id = s.plan_id
    where s.resultado = 'PARCIAL'
      and not s.anulado
      and s.fecha <= p_hoy
      and (u.fecha is null or s.fecha > u.fecha)
      -- Un parcial deja de estar abierto cuando su trabajo ya tiene un REALIZADO vigente
      -- (p. ej. una reparación completada, que no renueva).
      and not exists (
        select 1 from public.servicios r
        where s.trabajo_id is not null
          and r.trabajo_id = s.trabajo_id
          and r.resultado = 'REALIZADO'
          and not r.anulado
          and r.fecha <= p_hoy
      )
  ),
  calculo as (
    select
      b.*,
      -- Equivale a FECHA.MES: suma meses y ajusta a fin de mes (31/01 + 1 mes = 28/02).
      (b.ultimo_servicio_vigente + make_interval(months => b.periodicidad_aplicada))::date as vencimiento,
      t.hay_realizado,
      t.hay_no_realizado,
      t.hay_parcial,
      (pa.plan_id is not null) as parcial_abierto
    from base b
    left join tras_programada t on t.plan_id = b.plan_id
    left join parcial_abierto pa on pa.plan_id = b.plan_id
  )
  , estados as (
  select
    k.plan_id,
    k.centro_id,
    k.situacion,
    k.reclama,
    k.aviso_p1,
    k.nivel_periodicidad,
    k.activo,
    k.ultimo_servicio_vigente,
    k.periodicidad_aplicada,
    k.periodicidad_origen,
    k.vencimiento,
    (k.vencimiento - p_hoy)::integer as dias,
    case
      when k.situacion in ('BAJA', 'CANAL', 'TRASPASADO') then '—'
      -- Con fecha programada (maestro §2):
      when k.fecha_programada >= p_hoy then 'PROGRAMADO'
      when k.fecha_programada < p_hoy and not coalesce(k.hay_realizado, false) then
        case
          when coalesce(k.hay_no_realizado, false) then 'NO REALIZADO — REPROGRAMAR'
          when coalesce(k.hay_parcial, false)      then 'PARCIAL — COMPLETAR'
          else 'PENDIENTE DE RESULTADO'
        end
      -- Trabajo empezado y no completado: PARCIAL — COMPLETAR, sin mover el vencimiento.
      when k.parcial_abierto then 'PARCIAL — COMPLETAR'
      -- Sin fecha programada, o programada y ya realizada: estado por días.
      when k.ultimo_servicio_vigente is null then 'FALTA FECHA'
      when k.vencimiento - p_hoy < 0 then 'VENCIDO'
      when k.vencimiento - p_hoy <= 45 then 'PRÓXIMO'   -- el día del vencimiento es PRÓXIMO
      else 'AL DÍA'
    end as estado
  from calculo k
  )
  select
    r.plan_id, r.centro_id, r.situacion, r.reclama, r.nivel_periodicidad, r.activo,
    r.ultimo_servicio_vigente, r.periodicidad_aplicada, r.periodicidad_origen, r.vencimiento,
    r.dias, r.estado,
    -- Prioridad (maestro §2), en este orden. Un aviso abierto de incidencia o de pedido: P1 (#113).
    case
      when r.reclama or r.aviso_p1 then 'P1'
      when r.estado in ('PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR', 'PARCIAL — COMPLETAR') then 'P1'
      when r.estado in ('AL DÍA', 'PROGRAMADO', 'FALTA FECHA', '—') then null
      when r.situacion = 'ACTIVO' then
        case when r.estado = 'VENCIDO' and r.nivel_periodicidad <> 'SIN CONFIRMAR' then 'P1' else 'P2' end
      when r.situacion = 'A RECUPERAR' then 'P3'
      else 'P4'
    end as prioridad
  from estados r;
$$;
