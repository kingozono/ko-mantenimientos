-- Vuelta atrás de 20261223110000_pedidos_afectados_union.sql (v_pedidos_afectados con los avisos de #585 y #604 a la vez).
--
-- Deja la vista como estaba en producción justo antes de aplicarla: la de 20261222010000 (#585), con «TRASLADO DE EQUIPOS»
-- y «BAJA SIN REPARAR» y con «TRABAJO ANULADO» SIN quién ni por qué. No toca tablas, funciones ni datos; el autor y el
-- motivo siguen en el evento `trabajo_anular`. Sola solo sirve si la unión diera un problema: en lo demás, se pierde.
--
-- ORDEN si se deshace la tanda entera (el inverso al de aplicación):
--   1.º este fichero; 2.º vuelta_20261222020000; 3.º vuelta_20261222010000, que deja la vista de main (la de #604, con
--   quién y por qué). Si la 3.ª se niega porque ya hay traslados o bajas sin reparar, vuelve a aplicar la 20261223110000.
-- Si lo que se deshace es solo #604 (vuelta_20261223090000), esa vuelta deja la vista de 20261202140000, sin los avisos de
--   #585: ejecuta DESPUÉS otra vez la migración 20261223110000 (no depende de fn_trabajo_anular) y vuelven a salir.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261223110000.sql.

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
  union all
  -- 2A: el trabajo de origen de un traslado (fn_trabajo_trasladar o apertura con traslado) pierde lo trasladado
  select (e.datos ->> 'trabajo_origen_id')::bigint, 'TRASLADO DE EQUIPOS', e.registrado_en, e.autor,
         format('Equipos trasladados de T-%s a T-%s', lpad(e.datos ->> 'trabajo_origen_id', 5, '0'), lpad(e.registro_id, 5, '0'))
  from public.eventos e
  where e.tipo in ('trabajo_trasladar', 'trabajo_abrir') and e.datos ? 'trasladados' and e.datos ->> 'trabajo_origen_id' is not null
  union all
  -- 2A: el destino que ya existía (fn_trabajo_trasladar) gana lo trasladado (al abrir con traslado, el destino es nuevo)
  select e.registro_id::bigint, 'TRASLADO DE EQUIPOS', e.registrado_en, e.autor,
         format('Equipos trasladados de T-%s a T-%s', lpad(e.datos ->> 'trabajo_origen_id', 5, '0'), lpad(e.registro_id, 5, '0'))
  from public.eventos e
  where e.tipo = 'trabajo_trasladar'
  union all
  -- 2A (decisión 4): baja en el taller sin reparar (el trabajo deja de reparar ese equipo)
  select (b ->> 'trabajo_id')::bigint, 'BAJA SIN REPARAR', e.registrado_en, e.autor, e.datos ->> 'motivo_nombre'
  from public.eventos e
  cross join lateral jsonb_array_elements(case when jsonb_typeof(e.datos -> 'taller_sin_reparar') = 'array'
                                              then e.datos -> 'taller_sin_reparar' else '[]'::jsonb end) b
  where e.tipo = 'equipo_baja'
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
