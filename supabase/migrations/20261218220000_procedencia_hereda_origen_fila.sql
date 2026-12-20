-- F-19 · La procedencia se hereda por la cadena origen_fila.
--
-- EL DEFECTO. Al cerrar una salida, fn_salida_cerrar pregunta por cada línea si su recogida es de esa
-- salida, con fn_recogida_fila_de_salida. Esa función busca un evento 'trabajo_recoger' que nombre
-- esa línea. Pero al identificar un equipo, un disparador parte el bloque: nace una línea nueva, con
-- su equipo, que apunta a la que la originó en origen_fila. La recogida la tiene la línea DE ORIGEN,
-- así que la nueva no la acredita ninguna salida.
--
-- Consecuencia: si los equipos se identifican ANTES de cerrar la salida, esas líneas no entran al
-- taller y el cierre las deja «sin resolver», obligando a darles entrada a mano. Identificándolos
-- después, funciona. Nada en la aplicación advierte de la diferencia.
--
-- QUÉ CAMBIA. La función sigue la cadena origen_fila hacia atrás: una línea nacida de otra hereda la
-- procedencia de su origen. Basta con que CUALQUIER eslabón de la cadena esté acreditado.
--
-- Lo que NO cambia: las condiciones de la acreditación son las mismas de antes (mismo día que la
-- salida y, si la salida tiene técnico, firmada por él). Solo se amplía DÓNDE se busca, no QUÉ se
-- exige. Una línea sin recogida en ningún eslabón sigue sin acreditarse.

create or replace function public.fn_recogida_fila_de_salida(p_salida_id bigint, p_fila_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  with recursive cadena (id, trabajo_id, camino) as (
    -- Primer eslabón: la línea por la que se pregunta.
    select te.id, te.trabajo_id, array[te.id]
      from public.trabajo_equipos te
     where te.id = p_fila_id
    union all
    -- Siguiente eslabón: la línea de la que nació, tantas veces como haga falta. Un bloque puede
    -- partirse varias veces (se identifica un equipo, luego otro), así que la cadena tiene varios
    -- saltos. Cada eslabón lleva su propio trabajo: una línea puede haber cambiado de trabajo.
    select o.id, o.trabajo_id, c.camino || o.id
      from cadena c
      join public.trabajo_equipos te on te.id = c.id
      join public.trabajo_equipos o on o.id = te.origen_fila
     where te.origen_fila is not null
       -- Cinturón contra un bucle: no se vuelve a una línea ya vista. Como trabajo_equipos es finita
       -- y ninguna línea se repite en un camino, la recursión termina siempre, y el peor caso es
       -- recorrerla entera una vez. Se recorre la cadena COMPLETA a propósito: un tope de saltos
       -- dejaría sin acreditar una procedencia legítima que estuviera más allá, y eso reproduciría
       -- el mismo defecto que esta migración viene a corregir, en silencio y solo a veces.
       and not (o.id = any (c.camino))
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
  'porque identificar un equipo parte el bloque y la recogida se queda en la línea de origen. '
  'Recorre la cadena completa; el camino recorrido impide los bucles.';

revoke all on function public.fn_recogida_fila_de_salida(bigint, bigint) from public, anon, authenticated;

-- ===========================================================================================
-- EL ALCANCE NO TERMINA EN LA FUNCIÓN (P1 del dictamen sobre b88bd93).
--
-- v_recogidos_sin_salida comprobaba la pertenencia EN LÍNEA, con el mismo criterio que tenía la
-- función antes de este cambio: un evento que nombre ESA fila. Al corregir solo la función, la base
-- se contradecía a sí misma: una línea descendiente podía quedar correctamente acreditada al cerrar
-- la salida y, a la vez, aparecer en la vista como recogida sin salida.
--
-- POR QUÉ LA VISTA NO LLAMA A LA FUNCIÓN, QUE SERÍA LO LIMPIO.
-- La vista es `security_invoker = true`: sus consultas corren con los permisos de quien pregunta.
-- Y `fn_recogida_fila_de_salida` es una función INTERNA: supabase/tests/007_permisos_funciones.sql
-- la nombra en su lista y comprueba que `authenticated` NO puede ejecutarla, porque hasta ahora
-- solo la llamaba fn_salida_cerrar, que es `security definer`. Conceder ese permiso haría fallar
-- esa prueba, y además sería tocar permisos dentro de otro trabajo, que es lo que prohíbe R7.
-- Probado: con el grant, 007 falla en «authenticated no ejecuta las funciones internas».
--
-- Así que la cadena se recorre DENTRO de la vista. Es la misma regla escrita dos veces, que es
-- justo lo que el dictamen reprocha, pero la alternativa era abrir un permiso que el propio
-- repositorio tiene vigilado con una prueba. El riesgo de la duplicación es que las dos versiones
-- se separen con el tiempo, así que la prueba 089 comprueba que la vista y la función DICEN LO
-- MISMO sobre los mismos casos: si alguien cambia una y no la otra, esa prueba se queja.
-- Si administración prefiere abrir el permiso y ajustar 007, se cambia y la vista vuelve a llamarla.

create or replace view public.v_recogidos_sin_salida with (security_invoker = true) as
with recursive cadena (raiz, id, trabajo_id, camino) as (
  -- Primer eslabón de cada línea recogida: ella misma.
  select te.id, te.id, te.trabajo_id, array[te.id]
    from public.trabajo_equipos te
   where not te.anulado and te.situacion = 'RECOGIDO'
  union all
  -- Y la línea de la que nació, tantas veces como haga falta. Mismo cinturón que la función: no se
  -- vuelve a una línea ya vista, así que la recursión termina siempre y la cadena se recorre entera.
  select c.raiz, o.id, o.trabajo_id, c.camino || o.id
    from cadena c
    join public.trabajo_equipos t2 on t2.id = c.id
    join public.trabajo_equipos o on o.id = t2.origen_fila
   where t2.origen_fila is not null
     and not (o.id = any (c.camino))
),
acreditadas as (
  -- Pares (línea, salida) en los que algún eslabón de la cadena tiene una recogida de esa salida:
  -- mismo día y, si la salida tiene técnico, firmada por él. Mismas condiciones que la función.
  select distinct c.raiz as fila_id, s.id as salida_id
    from cadena c
    join public.eventos e
      on e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos' and e.registro_id = c.trabajo_id::text
     and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', c.id))
    join public.salidas s
      on (e.datos ->> 'fecha')::date = s.fecha
     and (s.tecnico_id is null or e.autor = s.tecnico_id)
)
select te.id as trabajo_equipo_id, te.trabajo_id, t.plan_id, te.cantidad,
       exists (
         select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
          where s.estado = 'CERRADA' and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
            and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id))
            and exists (select 1 from acreditadas a where a.fila_id = te.id and a.salida_id = s.id)
       ) as tras_cierre
  from public.trabajo_equipos te
  join public.trabajos t on t.id = te.trabajo_id
 where not te.anulado and te.situacion = 'RECOGIDO'
   and t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
   -- Fuera solo si una salida en curso la va a traer con procedencia acreditada (su fecha y su técnico).
   and not exists (
     select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
      where s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO') and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
        and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id))
        and exists (select 1 from acreditadas a where a.fila_id = te.id and a.salida_id = s.id));

comment on view public.v_recogidos_sin_salida is
  'Líneas recogidas que ninguna salida en curso va a traer con procedencia acreditada. '
  'F-19: sigue la cadena origen_fila, con el mismo criterio que fn_recogida_fila_de_salida, '
  'para que una línea no pueda estar acreditada al cerrar la salida y sin acreditar aquí. '
  'La regla está escrita dos veces porque la vista es security_invoker y la función es interna: '
  'la prueba 089 comprueba que las dos dicen lo mismo.';
revoke all on public.v_recogidos_sin_salida from public, anon;
grant select on public.v_recogidos_sin_salida to authenticated;
