-- SAT-KO · v_pedidos_afectados: los avisos de #585 y los de #604 a la vez (solución técnica del Director, 23/12/2026).
-- Repositorio público: sin datos.
--
-- Dos migraciones redefinen esta vista partiendo de la misma versión anterior y ninguna lleva lo de la otra:
--   · 20261222010000_custodia_traslado.sql (#585) añade «TRASLADO DE EQUIPOS» y «BAJA SIN REPARAR»;
--   · 20261223090000_trabajo_anular.sql (#604) añade a «TRABAJO ANULADO» quién lo anuló y por qué.
-- Gana la que se aplica la última: en una base nueva, la de #604; en producción, donde #604 ya estaba, la de #585.
-- Esta deja la unión de las dos y vale en los dos órdenes: la parte de avisos es la suma de ambas, y las columnas, los
-- filtros y la acción son los mismos que ya tenían las dos. No reescribe ninguna de las dos migraciones.
--
-- APLICACIÓN: en la misma tanda que 20261222010000 y 20261222020000, inmediatamente DESPUÉS de ellas. Solo cambia la vista:
-- no toca tablas, funciones ni datos, y se puede volver a ejecutar sin efecto. No depende de que exista fn_trabajo_anular
-- (lee el evento `trabajo_anular`, si lo hay).
-- Integrar NO aplica nada: aplicarla requiere el «aprobado» expreso de administración.
-- Vuelta atrás: supabase/vueltas/vuelta_20261223110000_pedidos_afectados_union.sql (ensayo: ensayo_vuelta_20261223110000.sql).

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
  select t.id, 'TRABAJO ANULADO', t.anulado_en, ea.autor, ea.motivo
  from public.trabajos t
  left join lateral (
    select e.autor, e.datos ->> 'motivo' as motivo
    from public.eventos e
    where e.tipo = 'trabajo_anular' and e.tabla = 'trabajos' and e.registro_id = t.id::text
    order by e.id desc
    limit 1
  ) ea on true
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
