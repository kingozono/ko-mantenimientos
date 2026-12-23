-- Vuelta atrás de 20261223100000_diagnostico_por_equipo.sql (diagnóstico por equipo).
--
-- Quita de fn_movil_trabajo y fn_movil_ejecutar la operación «trabajo_equipo_diagnosticar» (solo lo que añadió la migración,
-- sobre la definición vigente, sin pisar otros cambios) y quita la función y la tabla de diagnósticos.
--
-- SE NIEGA si hay algún diagnóstico registrado: es un dato que alguien escribió y la oficina usa para el presupuesto; en este
-- proyecto los datos no se borran sin decisión expresa. Tampoco se deshace con anotaciones del móvil de esa operación sin
-- resolver (quedarían sin poder aplicarse). Los eventos ya registrados se quedan (son historia).

do $$
begin
  if exists (select 1 from public.trabajo_diagnosticos) then
    raise exception 'Hay diagnósticos registrados: la vuelta atrás los borraría. Decide antes qué hacer con ellos.';
  end if;
  if exists (select 1 from public.conflictos c join public.eventos e on e.id = c.evento_movil_id
             where c.estado = 'ABIERTO' and e.datos ->> 'operacion' = 'trabajo_equipo_diagnosticar') then
    raise exception 'Hay diagnósticos del móvil en conflicto sin resolver: resuélvelos antes de deshacer la migración.';
  end if;
end $$;

do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_trabajo(text,jsonb)'::regprocedure);
  v_quita text := $a$    when 'trabajo_equipo_diagnosticar' then
      select te.trabajo_id into v_destino from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
       where te.id = (p_args ->> 'trabajo_equipo_id')::bigint
         and (auth.uid() is null or public.fn_mi_rol() in ('administracion', 'oficina')
              or (public.fn_mi_rol() = 'tecnico' and (t.tecnico_id is null or t.tecnico_id = auth.uid())));
$a$;
begin
  if position(v_quita in v_def) = 0 then raise exception 'fn_movil_trabajo no tiene la operación del diagnóstico'; end if;
  execute replace(v_def, v_quita, '');
end;
$$;

do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_quita text := E'\n    when ''trabajo_equipo_diagnosticar'' then return to_jsonb(public.fn_trabajo_equipo_diagnosticar(p_clave,(a->>''trabajo_equipo_id'')::bigint,a->>''averia'',a->>''causa'',a->>''necesita'',(a->>''horas_estimadas'')::numeric,p_autor,p_origen));';
begin
  if position(v_quita in v_def) = 0 then raise exception 'fn_movil_ejecutar no tiene la operación del diagnóstico'; end if;
  execute replace(v_def, v_quita, '');
end;
$$;

drop function public.fn_trabajo_equipo_diagnosticar(uuid, bigint, text, text, text, numeric, uuid, text);
drop table public.trabajo_diagnosticos;
