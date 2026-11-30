-- KO-MTO · Encargo #9 · Prioridad P1–P4 en fn_vencimientos.
-- Añade la columna `prioridad`: cambia el tipo devuelto, así que se recrean función y vista.
-- Reglas (maestro §2): reclama → P1; PENDIENTE DE RESULTADO, NO REALIZADO — REPROGRAMAR o
-- PARCIAL — COMPLETAR → P1; sin prioridad si AL DÍA, PROGRAMADO, FALTA FECHA o «—»;
-- ACTIVO → P1 si VENCIDO y nivel ≠ SIN CONFIRMAR, si no P2; A RECUPERAR → P3; resto → P4.
-- Repositorio público: sin datos.

drop view public.v_vencimientos;
drop function public.fn_vencimientos(date);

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
  base as (
    select
      p.id                    as plan_id,
      p.centro_id,
      p.situacion,
      p.reclama,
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
  calculo as (
    select
      b.*,
      -- Equivale a FECHA.MES: suma meses y ajusta a fin de mes (31/01 + 1 mes = 28/02).
      (b.ultimo_servicio_vigente + make_interval(months => b.periodicidad_aplicada))::date as vencimiento,
      t.hay_realizado,
      t.hay_no_realizado,
      t.hay_parcial
    from base b
    left join tras_programada t on t.plan_id = b.plan_id
  )
  , estados as (
  select
    k.plan_id,
    k.centro_id,
    k.situacion,
    k.reclama,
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
      -- Sin fecha programada, o programada y ya realizada: estado por días.
      when k.ultimo_servicio_vigente is null then 'FALTA FECHA'
      when k.vencimiento - p_hoy < 0 then 'VENCIDO'
      when k.vencimiento - p_hoy <= 45 then 'PRÓXIMO'   -- el día del vencimiento es PRÓXIMO
      else 'AL DÍA'
    end as estado
  from calculo k
  )
  select
    r.*,
    -- Prioridad (maestro §2), en este orden:
    case
      when r.reclama then 'P1'
      when r.estado in ('PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR', 'PARCIAL — COMPLETAR') then 'P1'
      when r.estado in ('AL DÍA', 'PROGRAMADO', 'FALTA FECHA', '—') then null
      when r.situacion = 'ACTIVO' then
        case when r.estado = 'VENCIDO' and r.nivel_periodicidad <> 'SIN CONFIRMAR' then 'P1' else 'P2' end
      when r.situacion = 'A RECUPERAR' then 'P3'
      else 'P4'
    end as prioridad
  from estados r;
$$;

comment on function public.fn_vencimientos(date) is
  'Vencimiento, días, estado y prioridad de cada plan a la fecha p_hoy (fecha simulada en pruebas). Reglas: maestro v3.1 §2.';

create view public.v_vencimientos
with (security_invoker = true)
as
  select * from public.fn_vencimientos((now() at time zone 'Europe/Madrid')::date);

comment on view public.v_vencimientos is
  'Vencimientos a fecha de hoy (Europe/Madrid). Solo lectura; respeta los permisos por fila de quien consulta.';

revoke all on function public.fn_vencimientos(date) from public, anon;
grant execute on function public.fn_vencimientos(date) to authenticated;
revoke all on public.v_vencimientos from anon;
