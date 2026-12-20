-- Vuelta atrás de 20261218220000_procedencia_hereda_origen_fila.sql (F-19).
--
-- Repone fn_recogida_fila_de_salida tal como estaba en 20261213020000_auditoria_cierre_salida.sql:
-- sin seguir la cadena origen_fila, mirando solo la línea por la que se pregunta.
--
-- No rehúsa nunca y NO TOCA NINGÚN DATO: solo cambia el cuerpo de una función de consulta. Las
-- líneas que ya entraron al taller gracias a la herencia se quedan como están, con su evento de
-- cierre, porque son datos y no se deshacen. Lo único que vuelve atrás es el criterio con el que se
-- acredita una procedencia de aquí en adelante.
--
-- AVISO ANTES DE EJECUTARLA. Con la definición repuesta, una línea nacida de otra por identificar un
-- equipo vuelve a no acreditarse, y su salida la dejará «sin resolver» al cerrarse. Es el defecto que
-- la migración corrige: revertir lo reintroduce, a propósito y de forma conocida.

create or replace function public.fn_recogida_fila_de_salida(p_salida_id bigint, p_fila_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.salidas s
      join public.trabajo_equipos te on te.id = p_fila_id
      join public.eventos e on e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos' and e.registro_id = te.trabajo_id::text
     where s.id = p_salida_id
       and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', p_fila_id))
       and (e.datos ->> 'fecha')::date = s.fecha
       and (s.tecnico_id is null or e.autor = s.tecnico_id))
$$;

comment on function public.fn_recogida_fila_de_salida(bigint, bigint) is null;

revoke all on function public.fn_recogida_fila_de_salida(bigint, bigint) from public, anon, authenticated;

-- Repone la vista con su comprobación EN LÍNEA, tal y como estaba en
-- 20261213070000_cambios_ruta.sql. El revoke de arriba ya retira el permiso de ejecución que la
-- migración concedía a `authenticated`, así que la vista no puede quedarse llamando a la función:
-- fallaría con «permission denied» para todos los usuarios de la aplicación.
--
-- AVISO: con la vista repuesta vuelve la contradicción que la migración corrige. Una línea nacida
-- de otra al identificar un equipo puede quedar acreditada al cerrar la salida y, a la vez,
-- aparecer aquí como recogida sin salida. Es el defecto, reintroducido a propósito.
create or replace view public.v_recogidos_sin_salida with (security_invoker = true) as
select te.id as trabajo_equipo_id, te.trabajo_id, t.plan_id, te.cantidad,
       exists (
         select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
          where s.estado = 'CERRADA' and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
            and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id))
            and exists (select 1 from public.eventos e where e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos'
                          and e.registro_id = t.id::text and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', te.id))
                          and (e.datos ->> 'fecha')::date = s.fecha
                          and (s.tecnico_id is null or e.autor = s.tecnico_id))
       ) as tras_cierre
  from public.trabajo_equipos te
  join public.trabajos t on t.id = te.trabajo_id
 where not te.anulado and te.situacion = 'RECOGIDO'
   and t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
   and not exists (
     select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
      where s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO') and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
        and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id))
        and exists (select 1 from public.eventos e where e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos'
                      and e.registro_id = t.id::text and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', te.id))
                      and (e.datos ->> 'fecha')::date = s.fecha
                      and (s.tecnico_id is null or e.autor = s.tecnico_id)));

comment on view public.v_recogidos_sin_salida is
  'P1-02: filas recogidas (de camino) que ninguna salida en curso va a traer con procedencia acreditada.';
revoke all on public.v_recogidos_sin_salida from public, anon;
grant select on public.v_recogidos_sin_salida to authenticated;
