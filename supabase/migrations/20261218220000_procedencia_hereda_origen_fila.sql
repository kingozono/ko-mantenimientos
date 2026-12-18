-- F-19 · La procedencia se hereda por la cadena origen_fila (18/12/2026).
--
-- EL CASO. Al cerrar una salida de una jornada corriente no entró al taller ni un equipo: todos los
-- trabajos quedaron en «sin resolver» y hubo que dar entrada a mano, uno por uno.
--
-- POR QUÉ. Al cerrar una salida, fn_salida_cerrar pregunta por cada línea si su recogida es de esa
-- salida, con fn_recogida_fila_de_salida. Esa función busca un evento 'trabajo_recoger' que nombre
-- esa línea. Pero al identificar un equipo, un disparador parte el bloque: nace una línea nueva, con
-- su equipo, que apunta a la que la originó en origen_fila. La recogida la tiene la línea DE ORIGEN,
-- así que la nueva no la acredita ninguna salida.
--
-- Resultado: quien identifica los equipos ANTES de cerrar la salida se queda sin entrada al taller.
-- Al revés funcionaba. Nada en la aplicación lo advertía.
--
-- QUÉ CAMBIA. La función sigue la cadena origen_fila hacia atrás: una línea nacida de otra hereda la
-- procedencia de su origen. Basta con que CUALQUIER eslabón de la cadena esté acreditado.
--
-- Lo que NO cambia: las condiciones de la acreditación son las mismas de antes (mismo día que la
-- salida y, si la salida tiene técnico, firmada por él). Solo se amplía DÓNDE se busca, no QUÉ se
-- exige. Una línea sin recogida en ningún eslabón sigue sin acreditarse.

create or replace function public.fn_recogida_fila_de_salida(p_salida_id bigint, p_fila_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  with recursive cadena (id, trabajo_id, camino, saltos) as (
    -- Primer eslabón: la línea por la que se pregunta.
    select te.id, te.trabajo_id, array[te.id], 0
      from public.trabajo_equipos te
     where te.id = p_fila_id
    union all
    -- Siguiente eslabón: la línea de la que nació, tantas veces como haga falta. Un bloque puede
    -- partirse varias veces (se identifica un equipo, luego otro), así que la cadena tiene varios
    -- saltos. Cada eslabón lleva su propio trabajo: una línea puede haber cambiado de trabajo.
    select o.id, o.trabajo_id, c.camino || o.id, c.saltos + 1
      from cadena c
      join public.trabajo_equipos te on te.id = c.id
      join public.trabajo_equipos o on o.id = te.origen_fila
     where te.origen_fila is not null
       -- Dos cinturones contra un bucle: no se vuelve a una línea ya vista, y hay un tope de saltos.
       -- Un dato mal encadenado no puede colgar el cierre de una salida.
       and not (o.id = any (c.camino))
       and c.saltos < 50
  )
  select exists (
    select 1
      from cadena c
      join public.salidas s on s.id = p_salida_id
      join public.eventos e
        on e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos' and e.registro_id = c.trabajo_id::text
     where e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', c.id))
       and (e.datos ->> 'fecha')::date = s.fecha
       and (s.tecnico_id is null or e.autor = s.tecnico_id))
$$;

comment on function public.fn_recogida_fila_de_salida(bigint, bigint) is
  'F-19: ¿la recogida de esta línea es de esta salida? Sigue la cadena origen_fila hacia atrás, '
  'porque identificar un equipo parte el bloque y la recogida se queda en la línea de origen.';

revoke all on function public.fn_recogida_fila_de_salida(bigint, bigint) from public, anon, authenticated;
