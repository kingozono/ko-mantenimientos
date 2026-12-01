-- KO-MTO · Encargos #49 (panel de oficina) y #36 (las tres preguntas) · Parte de base de datos.
-- Dos vistas de solo lectura para que las pantallas no calculen nada:
--   · v_panel_oficina: una fila con las cifras clave (vencimientos por prioridad y estado, trabajos
--     abiertos, equipos en taller y por entregar, avisos, ficheros de pedidos y avisos de revisión).
--   · v_equipos_situacion: por cada equipo, dónde está (en el cliente, recogido, en taller, terminado,
--     entregado), qué le queda a su trabajo y cuándo vence su plan. Las filas de un trabajo sin
--     equipo identificado (por cantidad) también salen, con su cantidad.
-- Las dos son security_invoker: cada perfil ve solo lo que ya le dejan ver los permisos de fila.
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- 1. Dónde está cada equipo, qué queda y cuándo vence (#36)
-- ---------------------------------------------------------------------------
create view public.v_equipos_situacion
with (security_invoker = true)
as
with en_trabajo as (
  -- Filas vigentes de los trabajos abiertos: aquí está el equipo ahora.
  select te.id as fila_id, te.equipo_id, te.cantidad, te.situacion, te.terminado_en, te.entregado_en,
         te.actualizado_en, w.id as trabajo_id, w.plan_id, w.tipo, w.donde_se_hace, w.tecnico_id
  from public.trabajo_equipos te
  join public.trabajos w on w.id = te.trabajo_id
  where w.estado = 'ABIERTO' and not te.anulado
),
filas as (
  select f.fila_id, f.equipo_id, f.cantidad, f.situacion, f.terminado_en, f.entregado_en,
         f.actualizado_en as situacion_desde, f.trabajo_id, f.plan_id, f.tipo as trabajo_tipo,
         f.donde_se_hace, f.tecnico_id
  from en_trabajo f
  union all
  -- Equipos de un plan vigente que no están en ningún trabajo abierto: en el cliente.
  select null::bigint, e.id, 1, 'EN_CLIENTE', null::date, null::date, null::timestamptz,
         null::bigint, pe.plan_id, null::text, e.donde_se_mantiene, null::uuid
  from public.plan_equipos pe
  join public.equipos e on e.id = pe.equipo_id
  where pe.baja_en is null and e.activo
    and not exists (select 1 from en_trabajo t where t.equipo_id = e.id)
)
select
  f.fila_id,
  f.equipo_id,
  e.modelo,
  e.numero_serie,
  f.cantidad,
  f.situacion,
  f.situacion_desde,
  ((now() at time zone 'Europe/Madrid')::date - (f.situacion_desde at time zone 'Europe/Madrid')::date) as dias_en_situacion,
  f.terminado_en,
  f.entregado_en,
  f.trabajo_id,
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
join public.planes p   on p.id = f.plan_id
join public.centros ce on ce.id = p.centro_id
join public.clientes cl on cl.id = ce.cliente_id
left join public.equipos e on e.id = f.equipo_id
left join public.v_trabajos_progreso pr on pr.trabajo_id = f.trabajo_id
left join public.v_vencimientos v on v.plan_id = f.plan_id;

comment on view public.v_equipos_situacion is
  'Las tres preguntas (#36): dónde está cada equipo (situación en su trabajo abierto o EN_CLIENTE), qué le queda a su trabajo y cuándo vence su plan.';
revoke all on public.v_equipos_situacion from public, anon;
grant select on public.v_equipos_situacion to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Cifras del panel de oficina (#49): una sola fila
-- ---------------------------------------------------------------------------
create view public.v_panel_oficina
with (security_invoker = true)
as
with ven as (
  select
    count(*) filter (where v.prioridad = 'P1')                       as p1,
    count(*) filter (where v.prioridad = 'P2')                       as p2,
    count(*) filter (where v.prioridad = 'P3')                       as p3,
    count(*) filter (where v.prioridad = 'P4')                       as p4,
    count(*) filter (where v.estado = 'VENCIDO')                     as vencidos,
    count(*) filter (where v.estado = 'PRÓXIMO')                     as proximos,
    count(*) filter (where v.estado = 'FALTA FECHA')                 as falta_fecha,
    count(*) filter (where v.estado in ('PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR',
                                        'PARCIAL — COMPLETAR'))      as por_resolver,
    count(*) filter (where v.reclama)                                as reclaman,
    count(*) filter (where v.situacion = 'ACTIVO')                   as planes_activos
  from public.v_vencimientos v
),
tra as (
  select
    count(*)                                         as trabajos_abiertos,
    count(*) filter (where w.tipo = 'MANTENIMIENTO') as mantenimientos_abiertos,
    count(*) filter (where w.tipo = 'REPARACION')    as reparaciones_abiertas,
    count(*) filter (where w.tecnico_id is null)     as trabajos_sin_tecnico
  from public.trabajos w
  where w.estado = 'ABIERTO'
),
equ as (
  select
    coalesce(sum(te.cantidad) filter (where te.situacion = 'RECOGIDO'), 0)  as equipos_recogidos,
    coalesce(sum(te.cantidad) filter (where te.situacion = 'EN_TALLER'), 0) as equipos_en_taller,
    coalesce(sum(te.cantidad) filter (where te.situacion = 'PARCIAL'), 0)   as equipos_parciales,
    coalesce(sum(te.cantidad) filter (where te.situacion = 'TERMINADO'), 0) as equipos_por_entregar
  from public.trabajo_equipos te
  join public.trabajos w on w.id = te.trabajo_id
  where w.estado = 'ABIERTO' and not te.anulado
)
select
  ven.p1, ven.p2, ven.p3, ven.p4,
  ven.vencidos, ven.proximos, ven.falta_fecha, ven.por_resolver, ven.reclaman, ven.planes_activos,
  tra.trabajos_abiertos, tra.mantenimientos_abiertos, tra.reparaciones_abiertas, tra.trabajos_sin_tecnico,
  equ.equipos_recogidos::integer, equ.equipos_en_taller::integer, equ.equipos_parciales::integer,
  equ.equipos_por_entregar::integer,
  (select count(*) from public.avisos a where a.estado = 'ABIERTO')                       as avisos_abiertos,
  (select count(*) from public.pedidos_ficheros f where f.estado = 'GENERADO')            as ficheros_sin_importar,
  (select count(*) from public.v_pedidos_afectados)                                       as pedidos_afectados,
  (select count(*) from public.v_conflictos_abiertos)                                     as conflictos_abiertos,
  (select count(*) from public.v_centros_revisar)                                         as centros_revisar
from ven, tra, equ;

comment on view public.v_panel_oficina is
  'Panel de oficina (#49): cifras clave en una fila. Cada número respeta lo que el perfil puede ver.';
revoke all on public.v_panel_oficina from public, anon;
grant select on public.v_panel_oficina to authenticated;
