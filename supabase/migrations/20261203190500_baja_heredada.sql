-- #173: la baja del centro o cliente no modifica la ficha del plan.
-- Se sustituye la función manteniendo la vista y sus dependencias.
alter function public.fn_vencimientos(date) rename to fn_vencimientos_anterior;

create function public.fn_vencimientos(p_hoy date)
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
  prioridad                  text,
  activo_efectivo            boolean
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
      (p.activo and ce.activo and cl.activo) as activo_efectivo,
      p.fecha_programada,
      u.fecha                 as ultimo_servicio_vigente,
      coalesce(c.periodicidad_confirmada, p.periodicidad_meses, 12::smallint) as periodicidad_aplicada,
      case
        when c.periodicidad_confirmada is not null then 'SERVICIO'
        when p.periodicidad_meses is not null then 'PLAN'
        else 'POR DEFECTO (12)'
      end                     as periodicidad_origen
    from public.planes p
    join public.centros ce on ce.id = p.centro_id
    join public.clientes cl on cl.id = ce.cliente_id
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
    k.activo_efectivo,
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
    end as prioridad,
    r.activo_efectivo
  from estados r;
$$;

create or replace view public.v_vencimientos with (security_invoker = true) as
select v.*
from public.fn_vencimientos((now() at time zone 'Europe/Madrid')::date) v
where v.activo_efectivo;

drop function public.fn_vencimientos_anterior(date);
revoke all on function public.fn_vencimientos(date) from public, anon;
grant execute on function public.fn_vencimientos(date) to authenticated;
comment on function public.fn_vencimientos(date) is
  'Vencimiento a fecha simulada y activo efectivo del plan, incluyendo la baja heredada.';

-- Bloquea la jerarquía durante una incorporación: una baja concurrente no se puede colar
-- entre la validación y la escritura. Solo se llama desde operaciones autorizadas.
create function public.fn_plan_exigir_activo(p_plan_id text)
returns void language plpgsql set search_path = '' as $$
declare
  v_activo boolean;
begin
  select (p.activo and ce.activo and cl.activo) into v_activo
  from public.planes p
  join public.centros ce on ce.id = p.centro_id
  join public.clientes cl on cl.id = ce.cliente_id
  where p.id = p_plan_id
  for share of p, ce, cl;
  if not found then raise exception 'El plan % no existe', coalesce(p_plan_id, '?'); end if;
  if not v_activo then raise exception 'El plan % está de baja por el plan, su centro o su cliente', p_plan_id; end if;
end;
$$;
revoke all on function public.fn_plan_exigir_activo(text) from public, anon, authenticated;

-- Salidas se escribe también desde la API de tablas. Validar aquí cubre todos los clientes.
-- Cambiar de salida, aplazar una parada o continuar un trabajo abierto conserva el plan.
create function public.fn_parada_exigir_plan_activo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.plan_id is not distinct from old.plan_id then return new; end if;
  elsif exists (
    select 1 from public.trabajos t
    where t.id = new.trabajo_id and t.plan_id = new.plan_id and t.estado = 'ABIERTO'
  ) or exists (
    select 1 from public.paradas p
    where p.id = new.parada_origen_id and p.plan_id = new.plan_id
  ) then
    return new;
  end if;
  perform public.fn_plan_exigir_activo(new.plan_id);
  return new;
end;
$$;
revoke all on function public.fn_parada_exigir_plan_activo() from public, anon, authenticated;
create trigger parada_exigir_plan_activo before insert or update of plan_id, salida_id
  on public.paradas for each row execute function public.fn_parada_exigir_plan_activo();

create or replace function public.fn_pedidos_preparar(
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
    perform public.fn_plan_exigir_activo(v_plan);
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
