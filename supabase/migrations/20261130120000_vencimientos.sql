-- KO-MTO · Encargo #6 · Vencimiento con fecha simulada.
-- fn_vencimientos(p_hoy) calcula, para cada plan y a la fecha que se le pase:
--   último servicio vigente, periodicidad aplicada, vencimiento, días y estado.
-- v_vencimientos la llama con la fecha de hoy en Madrid. Nadie escribe estos campos.
-- Los estados con fecha programada (encargo #8) y la prioridad (encargo #9) se añaden después.
-- Repositorio público: sin datos.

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
  estado                     text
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
  calculo as (
    select
      b.*,
      -- Equivale a FECHA.MES: suma meses y ajusta a fin de mes (31/01 + 1 mes = 28/02).
      (b.ultimo_servicio_vigente + make_interval(months => b.periodicidad_aplicada))::date as vencimiento
    from base b
  )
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
      when k.ultimo_servicio_vigente is null then 'FALTA FECHA'
      when k.vencimiento - p_hoy < 0 then 'VENCIDO'
      when k.vencimiento - p_hoy <= 45 then 'PRÓXIMO'   -- el día del vencimiento es PRÓXIMO
      else 'AL DÍA'
    end as estado
  from calculo k;
$$;

comment on function public.fn_vencimientos(date) is
  'Vencimiento, días y estado de cada plan a la fecha p_hoy (fecha simulada en pruebas). Reglas: maestro v3.1 §2.';

-- La vista de uso diario: hoy en Madrid (el servidor va en UTC).
create view public.v_vencimientos
with (security_invoker = true)
as
  select * from public.fn_vencimientos((now() at time zone 'Europe/Madrid')::date);

comment on view public.v_vencimientos is
  'Vencimientos a fecha de hoy (Europe/Madrid). Solo lectura; respeta los permisos por fila de quien consulta.';

-- Sin acceso para anónimos.
revoke all on function public.fn_vencimientos(date) from public, anon;
grant execute on function public.fn_vencimientos(date) to authenticated;
revoke all on public.v_vencimientos from anon;
