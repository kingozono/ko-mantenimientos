-- KO-MTO · Auditoría 13/12, encargo #360 (P0-01 y P1-01). Repositorio público: sin datos.
--
-- P0-01. Cambiar el alcance de un trabajo que ya tiene su servicio REALIZADO dejaba ese realizado vigente con
-- una renovación que ya no corresponde (p. ej. 1 de 2 equipos). Ahora fn_trabajo_alcance_ajustar no deja un
-- ajuste que haga incorrecto el REALIZADO vigente (deja de estar completo, o cambia el día del último equipo
-- terminado): primero se rectifica el servicio (fn_rectificar, con motivo, queda en el historial) y, cuando el
-- trabajo esté completo de nuevo, se registra el resultado. Vale para ampliación, reducción y ajuste a cero.
-- Una reducción que lo deja completo con la misma fecha (caso B del Maestro) sigue permitida.
-- Misma firma, permisos y comportamiento en todo lo demás (copia de 20261130150000, ya SECURITY DEFINER).
-- Un encargo nuevo (otro servicio) es otro trabajo, no una ampliación.
--
-- P1-01. Solo un MANTENIMIENTO realizado confirma la periodicidad. Una reparación ya no cambia el vencimiento
-- aunque traiga meses (se guardan en su servicio, como dato, pero no cuentan). Administración cambia la
-- periodicidad del plan de forma expresa en la ficha (edición con evento, sin cambios). El cálculo sigue en
-- fn_vencimientos; v_vencimientos la llama igual (misma firma y columnas).

create or replace function public.fn_trabajo_alcance_ajustar(
  p_clave uuid, p_trabajo_id bigint, p_cantidad integer, p_motivo text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nivel   text;
  v_activos integer;
  v_exceso  integer;
  v_fila    record;
  v_quita   integer;
  v_real    public.servicios;
  v_prog    record;
begin
  if public.fn_evento_existente(p_clave) is not null then
    return p_cantidad;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);
  if p_cantidad is null or p_cantidad < 0 then
    raise exception 'La cantidad del alcance tiene que ser 0 o más';
  end if;
  if length(trim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'El ajuste de alcance necesita un motivo';
  end if;

  select a.nivel_detalle into v_nivel
  from public.trabajo_alcance a
  where a.trabajo_id = p_trabajo_id and a.tipo_registro = 'INICIAL';

  insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, motivo, autor)
  values (p_trabajo_id, 'AJUSTE', coalesce(v_nivel, 'CANTIDAD'), p_cantidad, p_motivo, p_autor);

  select coalesce(sum(te.cantidad), 0) into v_activos
  from public.trabajo_equipos te
  where te.trabajo_id = p_trabajo_id and not te.anulado;

  if p_cantidad > v_activos then
    -- Equipos de más: un bloque sin identificar en el cliente.
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
    values (p_trabajo_id, null, p_cantidad - v_activos, p_autor);
  elsif p_cantidad < v_activos then
    -- Equipos de menos: se descuentan de los bloques sin identificar,
    -- primero de los no terminados. Un equipo identificado se quita rectificando.
    v_exceso := v_activos - p_cantidad;
    for v_fila in
      select te.id, te.cantidad
      from public.trabajo_equipos te
      where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado
      order by (te.situacion in ('TERMINADO', 'ENTREGADO')), te.id desc
      for update
    loop
      exit when v_exceso = 0;
      v_quita := least(v_exceso, v_fila.cantidad);
      if v_quita = v_fila.cantidad then
        update public.trabajo_equipos set anulado = true, actualizado_por = p_autor, actualizado_en = now()
         where id = v_fila.id;
      else
        update public.trabajo_equipos set cantidad = cantidad - v_quita, actualizado_por = p_autor, actualizado_en = now()
         where id = v_fila.id;
      end if;
      v_exceso := v_exceso - v_quita;
    end loop;
    if v_exceso > 0 then
      raise exception 'Para quitar un equipo identificado del trabajo hay que rectificar su registro';
    end if;
  end if;

  -- #360 (P0-01): con un REALIZADO vigente, el ajuste no puede dejarlo incorrecto. Si el trabajo deja de estar
  -- completo (ampliación, ajuste a cero) o cambia el día del último equipo terminado, no se ajusta: hay que
  -- rectificar antes el servicio. Una reducción que lo deja completo y con la misma fecha (caso B) sigue valiendo.
  select * into v_real from public.servicios s
   where s.trabajo_id = p_trabajo_id and s.resultado = 'REALIZADO' and not s.anulado;
  if found then
    select * into v_prog from public.v_trabajos_progreso vp where vp.trabajo_id = p_trabajo_id;
    if not coalesce(v_prog.completo, false)
       or (v_real.fecha_renovacion is not null
           and v_prog.fecha_ultimo_terminado is distinct from v_real.fecha_renovacion) then
      raise exception 'Este trabajo ya tiene su servicio realizado y el ajuste lo dejaría incorrecto: rectifica antes ese servicio (con motivo) y vuelve a registrar el resultado cuando esté completo';
    end if;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_alcance_ajustar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('cantidad', p_cantidad, 'motivo', p_motivo), p_origen, p_autor);
  return p_cantidad;
end $$;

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
  -- Periodicidad confirmada en el último MANTENIMIENTO REALIZADO (hasta p_hoy) que la trae.
  confirmada as (
    select distinct on (s.plan_id)
           s.plan_id, s.periodicidad_confirmada
    from public.servicios s
    where s.resultado = 'REALIZADO'
      and s.tipo = 'MANTENIMIENTO'   -- #360 (P1-01): una reparación no confirma periodicidad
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

revoke all on function public.fn_vencimientos(date) from public, anon;
grant execute on function public.fn_vencimientos(date) to authenticated;
