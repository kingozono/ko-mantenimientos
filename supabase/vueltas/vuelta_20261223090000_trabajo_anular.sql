-- Vuelta atrás de 20261223090000_trabajo_anular.sql (anular un trabajo, 23/12/2026).
--
-- Quita fn_trabajo_anular y devuelve v_pedidos_afectados EXACTAMENTE a su definición de main anterior
-- (20261202140000_pedidos_afectados.sql: el aviso «TRABAJO ANULADO» vuelve a salir sin autor ni motivo).
-- NO toca datos: los trabajos anulados con la función SIGUEN anulados (estado ANULADO y su anulado_en), sus visitas
-- siguen canceladas, sus PARCIAL siguen anulados con su rectificación, y los eventos `trabajo_anular` y
-- `parada_cancelar` se conservan. Ninguna protección depende de lo que se quita: tras la vuelta solo se pierde el botón
-- (la app lo oculta sola cuando la función no existe) y se vuelve a anular, si acaso, a mano como antes.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261223090000.sql.

drop function if exists public.fn_trabajo_anular(uuid, bigint, text, uuid, text);

create or replace view public.v_pedidos_afectados
with (security_invoker = true) as
with cambios as (
  -- Rectificaciones (con su momento)
  select (e.datos ->> 'trabajo_id')::bigint as trabajo_id,
         'RECTIFICACION'::text as cambio,
         e.registrado_en as cambiado_en,
         e.autor,
         e.datos ->> 'motivo' as motivo
  from public.eventos e
  where e.tipo = 'rectificar' and e.datos ? 'trabajo_id' and e.datos ->> 'trabajo_id' is not null
  union all
  -- Ajustes de alcance
  select e.registro_id::bigint, 'AJUSTE DE ALCANCE', e.registrado_en, e.autor, e.datos ->> 'motivo'
  from public.eventos e
  where e.tipo = 'trabajo_alcance_ajustar'
  union all
  -- Trabajo anulado, con su momento (sin momento: anulado antes de existir anulado_en, cuenta siempre)
  select t.id, 'TRABAJO ANULADO', t.anulado_en, null::uuid, null::text
  from public.trabajos t
  where t.estado = 'ANULADO'
)
select
  f.id                    as fichero_id,
  f.nombre_fichero,
  f.estado                as estado_fichero,
  f.generado_en,
  f.importado_en,
  c.trabajo_id,
  t.plan_id,
  c.cambio,
  c.cambiado_en,
  c.autor,
  c.motivo,
  case
    when f.estado = 'GENERADO' and c.cambio = 'TRABAJO ANULADO' then 'RETIRAR Y REGENERAR SIN ESE TRABAJO'
    when f.estado = 'GENERADO' then 'REGENERAR'
    else 'REVISAR EN EL ERP'
  end as accion
from public.pedidos_ficheros f
cross join lateral unnest(f.trabajo_ids) as ft(trabajo_id)
join cambios c on c.trabajo_id = ft.trabajo_id
join public.trabajos t on t.id = c.trabajo_id
where f.estado <> 'ANULADO'
  and (c.cambiado_en is null or c.cambiado_en > f.generado_en)
  -- Pendiente de importar y ya regenerado: hay un fichero posterior al cambio con ese trabajo.
  -- (No vale para un fichero ya importado: el pedido sigue en el ERP hasta que se revise allí.)
  and not (f.estado = 'GENERADO' and c.cambio <> 'TRABAJO ANULADO' and exists (
    select 1 from public.pedidos_ficheros f2
    where f2.id <> f.id and f2.estado <> 'ANULADO'
      and c.trabajo_id = any (f2.trabajo_ids)
      and f2.generado_en > f.generado_en
      and (c.cambiado_en is null or f2.generado_en > c.cambiado_en)))
  -- Importado y revisado en el ERP después del cambio
  and not (f.estado = 'IMPORTADO_LIDER' and exists (
    select 1 from public.eventos r
    where r.tipo = 'pedidos_confirmar_revision' and r.registro_id = f.id::text
      and (c.cambiado_en is null or r.registrado_en >= c.cambiado_en)));

revoke all on public.v_pedidos_afectados from public, anon;
grant select on public.v_pedidos_afectados to authenticated;
