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
