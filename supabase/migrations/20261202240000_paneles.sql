-- KO-MTO · Encargos #49 (panel de oficina) y #36 (las tres preguntas) · Parte de base de datos.
-- Dos vistas de solo lectura para que las pantallas no calculen nada:
--   · v_panel_oficina: una fila con las cifras clave (vencimientos por prioridad y estado, trabajos
--     abiertos, equipos en taller y por entregar, avisos, ficheros de pedidos y avisos de revisión).
--   · v_equipos_situacion: por cada equipo, dónde está (en el cliente, recogido, en taller, terminado,
--     entregado), qué le queda a su trabajo y cuándo vence su plan. Las filas de un trabajo sin
--     equipo identificado (por cantidad) también salen, con su cantidad.
-- Las dos son security_invoker: cada perfil ve solo lo que ya le dejan ver los permisos de fila. La
-- ubicación física de un equipo identificado sale de fn_equipos_ubicacion (una por equipo, sin
-- depender de qué trabajos ve el perfil).
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- 1. Ubicación física de cada equipo identificado (revisión de #131)
--    Un equipo puede estar en dos trabajos abiertos a la vez (un mantenimiento y una reparación del
--    mismo plan). Su ubicación es UNA: manda el trabajo en el que está fuera del cliente (RECOGIDO o
--    EN_TALLER, o PARCIAL/TERMINADO en un trabajo de taller); si en ninguno, el último que lo movió.
--    Una entrega posterior (ENTREGADO, en cualquier trabajo) anula los estados de taller anteriores.
--    SECURITY DEFINER para que la ubicación no dependa de qué trabajos ve cada perfil: un técnico no
--    ve el trabajo de otro técnico, pero el equipo no está «en el cliente» por eso. Solo devuelve la
--    ubicación (sin datos del trabajo); el detalle del trabajo lo da la vista con los permisos de fila.
-- ---------------------------------------------------------------------------
create function public.fn_equipos_ubicacion()
returns table (equipo_id bigint, plan_id text, situacion text, situacion_desde timestamptz,
               terminado_en date, entregado_en date, donde_se_hace text, trabajo_id bigint,
               trabajo_visible boolean, trabajos_abiertos integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and public.fn_mi_rol() is null then
    return;                   -- cuenta sin perfil activo: nada
  end if;
  -- Los datos del trabajo (id, plan, fechas, lugar y recuento) solo si el perfil puede verlo (oficina,
  -- su técnico o, si no tiene técnico, cualquier técnico); si no, solo la ubicación física;
  -- la ubicación sí, para todos (revisión de #131).
  return query
  select u.equipo_id,
         case when u.visible then u.plan_id end,
         -- Sin acceso al trabajo: solo la ubicación física (en el taller o en el cliente)
         case when u.visible then u.situacion
              when u.fuera then 'EN_TALLER' else 'EN_CLIENTE' end,
         case when u.visible then u.actualizado_en end,
         case when u.visible then u.terminado_en end,
         case when u.visible then u.entregado_en end,
         case when u.visible then u.donde_se_hace end,
         case when u.visible then u.trabajo_id end,
         u.visible,
         case when u.visible then u.n end
  from (
    select distinct on (b.equipo_id)
           b.equipo_id, b.plan_id,
           -- Estado de taller anterior a una entrega (de otro trabajo, aunque ya esté cerrado): el
           -- equipo ya volvió al cliente, así que sale como ENTREGADO (revisión de #131).
           case when b.fuera and b.ultima_entrega is not null and b.actualizado_en <= b.ultima_entrega
                then 'ENTREGADO' else b.situacion end as situacion,
           b.actualizado_en, b.terminado_en, b.entregado_en,
           b.donde_se_hace, b.trabajo_id, b.visible,
           -- Una entrega posterior deja sin valor los estados de taller anteriores de otro trabajo
           -- (revisión de #131). Solo ENTREGADO cuenta como entrega: TERMINADO en el CENTRO no.
           (b.fuera and (b.ultima_entrega is null or b.actualizado_en > b.ultima_entrega)) as fuera,
           -- Recuento solo de los trabajos abiertos que este perfil puede ver (revisión de #131):
           -- no revela que existe un trabajo ajeno del mismo equipo.
           (count(*) filter (where b.visible) over (partition by b.equipo_id))::integer as n
    from (
      select te.equipo_id, te.id as te_id, w.plan_id, te.situacion, te.actualizado_en, te.terminado_en,
             te.entregado_en, w.donde_se_hace, w.id as trabajo_id,
             -- Fuera del cliente: recogido o en taller, o parcial/terminado en un trabajo de TALLER
             -- (en un trabajo en el CENTRO, terminado significa mantenido allí).
             (te.situacion in ('RECOGIDO', 'EN_TALLER')
              or (te.situacion in ('PARCIAL', 'TERMINADO') and w.donde_se_hace = 'TALLER')) as fuera,
             -- Mismo criterio que tecnico_lee / fn_trabajo_es_mio: el suyo o uno sin técnico.
             coalesce(auth.uid() is null or public.fn_es_oficina()
                      or (public.fn_es_tecnico() and (w.tecnico_id is null or w.tecnico_id = auth.uid())),
                      false) as visible,
             -- Última entrega del equipo en cualquier trabajo (abierto o ya cerrado)
             (select max(x.actualizado_en) from public.trabajo_equipos x
               where x.equipo_id = te.equipo_id and not x.anulado and x.situacion = 'ENTREGADO') as ultima_entrega
      from public.trabajo_equipos te
      join public.trabajos w on w.id = te.trabajo_id
      where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is not null
    ) b
    order by b.equipo_id,
             (b.fuera and (b.ultima_entrega is null or b.actualizado_en > b.ultima_entrega)) desc,
             b.actualizado_en desc, b.te_id desc
  ) u;
end;
$$;
revoke all on function public.fn_equipos_ubicacion() from public, anon;
grant execute on function public.fn_equipos_ubicacion() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Dónde está cada equipo, qué queda y cuándo vence (#36)
--    Una fila por equipo identificado (con su única ubicación) y una por cada fila sin identificar
--    (por cantidad) de los trabajos abiertos que el perfil puede ver. El trabajo solo se muestra si
--    el perfil puede verlo; si no, trabajo_id va vacío y trabajo_visible = false.
-- ---------------------------------------------------------------------------
create view public.v_equipos_situacion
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
         coalesce(ub.plan_id, pe.plan_id) as plan_id,
         coalesce(ub.donde_se_hace, e.donde_se_mantiene) as donde_se_hace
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
         w.tipo as trabajo_tipo, i.donde_se_hace, w.tecnico_id
  from identificados i
  left join public.trabajos w on w.id = i.trabajo_ubicacion
  union all
  -- Filas sin equipo identificado (por cantidad) de los trabajos abiertos visibles.
  select te.id, null::bigint, null::text, null::text, te.cantidad, te.situacion,
         te.actualizado_en, te.terminado_en, te.entregado_en, 1, w.plan_id,
         w.id, true, w.tipo, w.donde_se_hace, w.tecnico_id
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
join public.planes p   on p.id = f.plan_id
join public.centros ce on ce.id = p.centro_id
join public.clientes cl on cl.id = ce.cliente_id
left join public.v_trabajos_progreso pr on pr.trabajo_id = f.trabajo_id
left join public.v_vencimientos v on v.plan_id = f.plan_id;

comment on view public.v_equipos_situacion is
  'Las tres preguntas (#36): dónde está cada equipo (una sola ubicación por equipo identificado), qué le queda a su trabajo y cuándo vence su plan.';
revoke all on public.v_equipos_situacion from public, anon;
grant select on public.v_equipos_situacion to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Cifras del panel de oficina (#49): una sola fila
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
  where v.activo     -- los planes dados de baja no cuentan en el panel (revisión de #131)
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
  -- Una sola ubicación por equipo identificado (fn_equipos_ubicacion, como v_equipos_situacion) y,
  -- aparte, la suma de las filas sin identificar (por cantidad) de los trabajos abiertos visibles.
  select
    coalesce(sum(x.cantidad) filter (where x.situacion = 'RECOGIDO'), 0)  as equipos_recogidos,
    coalesce(sum(x.cantidad) filter (where x.situacion = 'EN_TALLER'), 0) as equipos_en_taller,
    coalesce(sum(x.cantidad) filter (where x.situacion = 'PARCIAL'), 0)   as equipos_parciales,
    -- Por entregar: terminados en el taller; los mantenidos en el centro nunca salieron del cliente.
    coalesce(sum(x.cantidad) filter (where x.situacion = 'TERMINADO' and x.donde_se_hace = 'TALLER'), 0) as equipos_por_entregar
  from (
    select 1 as cantidad, u.situacion, u.donde_se_hace
    from public.fn_equipos_ubicacion() u
    join public.equipos e on e.id = u.equipo_id
    union all
    select te.cantidad, te.situacion, w.donde_se_hace
    from public.trabajo_equipos te
    join public.trabajos w on w.id = te.trabajo_id
    where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is null
  ) x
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
