-- KO-SAT · #403 · Primer corte de compatibilidad: lecturas de equipos en Taller sin depender del plan.
-- Solo redefine la vista v_equipos_situacion (mismas columnas, mismo orden, security_invoker y permisos sin cambios):
-- los inner join a planes, centros y clientes pasan a left join, y el centro se toma del plan o, sin plan, del equipo.
-- NO habilita trabajos sin plan (trabajos.plan_id sigue NOT NULL). Con los datos actuales cambia UNA cosa: un equipo
-- en un trabajo que el perfil no ve y sin fila activa en plan_equipos antes se perdía (inner join con plan vacío) y
-- ahora sale con su ubicación y su centro, sin trabajo ni plan (prueba 069, casos 28 y 29). Lo demás, igual.
-- Sin datos, sin permisos nuevos. Orden: después de toda la serie de 20261213 (no la toca). Repositorio público: sin datos.

create or replace view public.v_equipos_situacion
with (security_invoker = true)
as
with ub as (
  select * from public.fn_equipos_ubicacion()
),
identificados as (
  select e.id as equipo_id, e.modelo, e.numero_serie, 1 as cantidad,
         coalesce(ub.situacion, 'EN_CLIENTE') as situacion, ub.situacion_desde,
         ub.terminado_en, ub.entregado_en, ub.trabajo_id as trabajo_ubicacion,
         coalesce(ub.trabajo_visible, true) as trabajo_visible,   -- sin trabajo abierto: nada que ocultar
         coalesce(ub.trabajos_abiertos, case when ub.equipo_id is null then 0 end) as trabajos_abiertos,
         -- #403 (revisión preventiva): si el equipo está en un trabajo que este perfil VE, el plan es el de ese
         -- trabajo, aunque sea vacío: una reparación sin plan NO hereda el plan, el vencimiento ni la prioridad del
         -- plan activo al que pertenece el equipo. Sin trabajo, o con un trabajo que el perfil no ve (solo ubicación),
         -- se mantiene lo de siempre: el plan vigente del equipo.
         case when ub.equipo_id is not null and ub.trabajo_visible then ub.plan_id
              else coalesce(ub.plan_id, pe.plan_id) end as plan_id,
         coalesce(ub.donde_se_hace, e.donde_se_mantiene) as donde_se_hace,
         e.centro_id as centro_equipo
  from public.equipos e
  left join ub on ub.equipo_id = e.id
  left join lateral (
    select x.plan_id from public.plan_equipos x
    where x.equipo_id = e.id and x.baja_en is null
    order by x.alta_en desc, x.id desc limit 1
  ) pe on true
  where (ub.equipo_id is not null) or (e.activo and pe.plan_id is not null)
),
filas as (
  select null::bigint as fila_id, i.equipo_id, i.modelo, i.numero_serie, i.cantidad, i.situacion,
         i.situacion_desde, i.terminado_en, i.entregado_en, i.trabajos_abiertos, i.plan_id,
         w.id as trabajo_id, i.trabajo_visible,
         w.tipo as trabajo_tipo, i.donde_se_hace, w.tecnico_id, i.centro_equipo
  from identificados i
  left join public.trabajos w on w.id = i.trabajo_ubicacion
  union all
  -- Filas sin equipo identificado (por cantidad) de los trabajos abiertos visibles.
  select te.id, null::bigint, null::text, null::text, te.cantidad, te.situacion,
         te.actualizado_en, te.terminado_en, te.entregado_en, 1, w.plan_id,
         w.id, true, w.tipo, w.donde_se_hace, w.tecnico_id, null::bigint
  from public.trabajo_equipos te
  join public.trabajos w on w.id = te.trabajo_id
  where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is null
)
select
  f.fila_id,
  f.equipo_id,
  f.modelo,
  f.numero_serie,
  f.cantidad,
  f.situacion,
  f.situacion_desde,
  ((now() at time zone 'Europe/Madrid')::date - (f.situacion_desde at time zone 'Europe/Madrid')::date) as dias_en_situacion,
  f.terminado_en,
  f.entregado_en,
  f.trabajos_abiertos,
  f.trabajo_id,
  f.trabajo_visible,
  f.trabajo_tipo,
  f.donde_se_hace,
  f.tecnico_id,
  f.plan_id,
  ce.id            as centro_id,
  cl.codigo_erp    as cliente_codigo,
  cl.nombre        as cliente,
  ce.numero        as centro_numero,
  ce.nombre        as centro,
  ce.poblacion,
  ce.zona_codigo,
  pr.alcance_vigente,
  pr.terminados    as trabajo_terminados,
  pr.pendientes    as trabajo_pendientes,
  pr.pendientes_entrega as trabajo_pendientes_entrega,
  v.vencimiento,
  v.dias           as dias_vencimiento,
  v.estado         as estado_plan,
  v.prioridad
from filas f
-- #403 (primer corte): sin plan, la fila NO se pierde. El centro sale del plan y, si no hay plan, del equipo
-- identificado (custodia). Una fila por cantidad de un trabajo sin plan queda con centro vacío hasta que el
-- trabajo tenga su propio centro (D09, migración aparte). Con los datos actuales, ver la cabecera: la única
-- diferencia es el equipo sin plan_equipos activo en un trabajo que el perfil no ve, que ya no se pierde.
left join public.planes p   on p.id = f.plan_id
left join public.centros ce on ce.id = coalesce(p.centro_id, f.centro_equipo)
left join public.clientes cl on cl.id = ce.cliente_id
left join public.v_trabajos_progreso pr on pr.trabajo_id = f.trabajo_id
left join public.v_vencimientos v on v.plan_id = f.plan_id;

comment on view public.v_equipos_situacion is
  'Las tres preguntas (#36): dónde está cada equipo (una sola ubicación por equipo identificado), qué le queda a su trabajo y cuándo vence su plan. Desde #403, una fila no se pierde por falta de plan (centro del plan o del equipo).';
