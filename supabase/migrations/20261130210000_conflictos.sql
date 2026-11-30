-- KO-MTO · Encargo #34 · Conflictos oficina / móvil (maestro §6 y caso «sin cobertura»).
-- Las anotaciones del móvil entran por una sola puerta, fn_movil_enviar, con la hora del dispositivo.
-- Si mientras el técnico estaba sin cobertura la oficina rectificó o cerró ese trabajo, la anotación
-- no se aplica: se conservan ambas (la rectificación y la anotación, en eventos), se abre un
-- conflicto visible para la oficina y decide la oficina (aplicarla o descartarla).
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- Ejecuta una operación del técnico a partir de su nombre y sus argumentos (jsonb).
-- ---------------------------------------------------------------------------
create function public.fn_movil_ejecutar(
  p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  case p_operacion
    when 'trabajo_abrir' then
      return to_jsonb(public.fn_trabajo_abrir(p_clave, a ->> 'plan_id', a ->> 'tipo', a ->> 'nivel_detalle',
        (a ->> 'cantidad')::integer, a ->> 'descripcion',
        coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a -> 'equipos') x), '{}'),
        p_autor, p_origen));
    when 'trabajo_recoger' then
      return to_jsonb(public.fn_trabajo_recoger(p_clave, (a ->> 'trabajo_id')::bigint, (a ->> 'fecha')::date, p_autor, p_origen));
    when 'trabajo_identificar' then
      return to_jsonb(public.fn_trabajo_identificar(p_clave, (a ->> 'trabajo_id')::bigint, a ->> 'modelo', a ->> 'numero_serie',
        p_autor, p_origen));
    when 'trabajo_equipo_terminar' then
      return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave, (a ->> 'trabajo_equipo_id')::bigint, (a ->> 'fecha')::date,
        (a ->> 'cantidad')::integer, p_autor, p_origen));
    when 'trabajo_equipo_situacion' then
      perform public.fn_trabajo_equipo_situacion(p_clave, (a ->> 'trabajo_equipo_id')::bigint, a ->> 'situacion', a ->> 'nota',
        p_autor, p_origen);
      return null;
    when 'trabajo_registrar_resultado' then
      return to_jsonb(public.fn_trabajo_registrar_resultado(p_clave, (a ->> 'trabajo_id')::bigint, (a ->> 'fecha')::date,
        (a ->> 'completo')::boolean, (a ->> 'periodicidad_confirmada')::smallint, a ->> 'notas', p_autor, p_origen));
    when 'trabajo_entregar' then
      return to_jsonb(public.fn_trabajo_entregar(p_clave, (a ->> 'trabajo_id')::bigint, (a ->> 'fecha')::date,
        (select array_agg(x::bigint) from jsonb_array_elements_text(a -> 'filas') x), p_autor, p_origen));
    when 'rectificar' then
      return to_jsonb(public.fn_rectificar(p_clave, a ->> 'tabla', (a ->> 'registro_id')::bigint, a ->> 'motivo',
        coalesce(a ->> 'situacion', 'EN_TALLER'), p_autor, p_origen));
    else
      raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion, '?');
  end case;
end $$;

revoke all on function public.fn_movil_ejecutar(uuid, text, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_movil_ejecutar(uuid, text, jsonb, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Trabajo al que afecta una operación del móvil (null si todavía no hay trabajo: abrir).
-- ---------------------------------------------------------------------------
create function public.fn_movil_trabajo(p_operacion text, p_args jsonb)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_args ? 'trabajo_id' then (p_args ->> 'trabajo_id')::bigint
    when p_args ? 'trabajo_equipo_id' then
      (select te.trabajo_id from public.trabajo_equipos te where te.id = (p_args ->> 'trabajo_equipo_id')::bigint)
    when p_operacion = 'rectificar' and p_args ->> 'tabla' = 'trabajo_equipos' then
      (select te.trabajo_id from public.trabajo_equipos te where te.id = (p_args ->> 'registro_id')::bigint)
    when p_operacion = 'rectificar' and p_args ->> 'tabla' = 'servicios' then
      (select s.trabajo_id from public.servicios s where s.id = (p_args ->> 'registro_id')::bigint)
  end;
$$;

revoke all on function public.fn_movil_trabajo(text, jsonb) from public, anon;
grant execute on function public.fn_movil_trabajo(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Puerta única del móvil
-- Devuelve {estado: APLICADA | CONFLICTO, resultado, conflicto_id}.
-- Reenviar la misma clave devuelve lo mismo y no repite nada.
-- ---------------------------------------------------------------------------
create function public.fn_movil_enviar(
  p_clave uuid, p_operacion text, p_args jsonb, p_hecho_en timestamptz,
  p_autor uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_autor     uuid := coalesce(auth.uid(), p_autor);
  v_ev        public.eventos;
  v_trabajo   bigint;
  v_rect      bigint;
  v_cerrado   boolean := false;
  v_evento_id bigint;
  v_conf      bigint;
  v_res       jsonb;
begin
  if p_hecho_en is null then
    raise exception 'Falta la hora del dispositivo';
  end if;

  -- Reenvío: si la anotación quedó en conflicto, se devuelve el conflicto; si se aplicó, la propia
  -- operación devuelve su resultado sin repetirla.
  select * into v_ev from public.eventos e where e.clave_operacion = p_clave;
  if found and v_ev.tipo = 'movil_en_conflicto' then
    return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null,
      'conflicto_id', (select c.id from public.conflictos c where c.evento_movil_id = v_ev.id));
  end if;

  if not found then
    v_trabajo := public.fn_movil_trabajo(p_operacion, p_args);
    if v_trabajo is not null then
      -- Bloqueo del trabajo ANTES de comprobar: si la oficina está rectificando o cerrando ahora,
      -- se espera a que termine y las consultas siguientes (READ COMMITTED) ya ven su cambio.
      -- Se mantiene hasta aplicar la anotación o guardar el conflicto.
      perform 1 from public.trabajos t where t.id = v_trabajo for update;
      -- Rectificación de otra persona registrada después de que el técnico hiciera la anotación
      select (e.registro_id)::bigint into v_rect
      from public.eventos e
      where e.tipo = 'rectificar'
        and (e.datos ->> 'trabajo_id')::bigint = v_trabajo
        and e.registrado_en > p_hecho_en
        and e.autor is distinct from v_autor
      order by e.registrado_en desc
      limit 1;
      select coalesce(t.cerrado_en > p_hecho_en, false) into v_cerrado
      from public.trabajos t where t.id = v_trabajo;

      if v_rect is not null or v_cerrado then
        insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor, ocurrido_en)
        values (p_clave, 'movil_en_conflicto', 'trabajos', v_trabajo::text,
                jsonb_build_object('operacion', p_operacion, 'args', coalesce(p_args, '{}'::jsonb),
                                   'motivo', case when v_rect is not null then 'RECTIFICADO' else 'CERRADO' end),
                'MOVIL', v_autor, p_hecho_en)
        returning id into v_evento_id;
        insert into public.conflictos (trabajo_id, evento_movil_id, rectificacion_id)
        values (v_trabajo, v_evento_id, v_rect)
        returning id into v_conf;
        return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null, 'conflicto_id', v_conf);
      end if;
    end if;
  end if;

  v_res := public.fn_movil_ejecutar(p_clave, p_operacion, p_args, v_autor, 'MOVIL');
  update public.eventos set ocurrido_en = p_hecho_en where clave_operacion = p_clave;
  return jsonb_build_object('estado', 'APLICADA', 'resultado', v_res, 'conflicto_id', null);
end $$;

comment on function public.fn_movil_enviar(uuid, text, jsonb, timestamptz, uuid) is
  'Puerta única del móvil: aplica la anotación o, si la oficina rectificó o cerró el trabajo mientras tanto, abre un conflicto.';

revoke all on function public.fn_movil_enviar(uuid, text, jsonb, timestamptz, uuid) from public, anon;
grant execute on function public.fn_movil_enviar(uuid, text, jsonb, timestamptz, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Fila vigente de equipos: si la fila fue rectificada, su sustituta (siguiendo la cadena).
-- ---------------------------------------------------------------------------
create function public.fn_trabajo_equipo_vigente(p_id bigint)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  with recursive cadena as (
    select p_id as id, 0 as paso
    union all
    select r.sustituto_id, c.paso + 1
    from cadena c
    join public.rectificaciones r
      on r.tabla = 'trabajo_equipos' and r.registro_id = c.id and r.sustituto_id is not null
    where c.paso < 50
  )
  select c.id from cadena c order by c.paso desc limit 1;
$$;

revoke all on function public.fn_trabajo_equipo_vigente(bigint) from public, anon;
grant execute on function public.fn_trabajo_equipo_vigente(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- La oficina decide: APLICAR (se ejecuta ahora la anotación del móvil) o DESCARTAR.
-- Al aplicar: la fila de equipos rectificada se sustituye por su vigente y, si la oficina cerró el
-- trabajo, se reabre solo para aplicar la anotación y se vuelve a cerrar con el mismo cierre.
-- ---------------------------------------------------------------------------
create function public.fn_conflicto_resolver(
  p_clave uuid, p_conflicto_id bigint, p_decision text, p_resolucion text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_quien  record;
  v_conf   public.conflictos;
  v_ev     public.eventos;
  v_res    jsonb;
  v_args   jsonb;
  v_trab   public.trabajos;
  v_reab   boolean := false;
begin
  if exists (select 1 from public.eventos e where e.clave_operacion = p_clave) then
    return (select e.datos -> 'resultado' from public.eventos e where e.clave_operacion = p_clave);
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración resuelve conflictos';
  end if;
  if p_decision not in ('APLICAR', 'DESCARTAR') then
    raise exception 'Decisión % no válida (APLICAR o DESCARTAR)', coalesce(p_decision, '?');
  end if;
  if length(trim(coalesce(p_resolucion, ''))) = 0 then
    raise exception 'Resolver un conflicto necesita una explicación';
  end if;

  select * into v_conf from public.conflictos c where c.id = p_conflicto_id for update;
  if not found then
    raise exception 'El conflicto % no existe', p_conflicto_id;
  end if;
  if v_conf.estado <> 'ABIERTO' then
    raise exception 'El conflicto % ya está resuelto', p_conflicto_id;
  end if;
  select * into v_ev from public.eventos e where e.id = v_conf.evento_movil_id;

  if p_decision = 'APLICAR' then
    v_args := coalesce(v_ev.datos -> 'args', '{}'::jsonb);
    if v_args ? 'trabajo_equipo_id' then
      v_args := jsonb_set(v_args, '{trabajo_equipo_id}',
        to_jsonb(public.fn_trabajo_equipo_vigente((v_args ->> 'trabajo_equipo_id')::bigint)));
    end if;
    if v_ev.datos ->> 'operacion' = 'rectificar' and v_args ->> 'tabla' = 'trabajo_equipos' then
      v_args := jsonb_set(v_args, '{registro_id}',
        to_jsonb(public.fn_trabajo_equipo_vigente((v_args ->> 'registro_id')::bigint)));
    end if;

    select * into v_trab from public.trabajos t where t.id = v_conf.trabajo_id for update;
    if v_trab.estado = 'CERRADO' then
      if exists (select 1 from public.trabajos t2
                 where t2.plan_id = v_trab.plan_id and t2.tipo = v_trab.tipo and t2.estado = 'ABIERTO') then
        raise exception 'Hay otro trabajo abierto del mismo plan y tipo: no se puede aplicar sobre el cerrado';
      end if;
      update public.trabajos set estado = 'ABIERTO', cerrado_en = null where id = v_trab.id;
      v_reab := true;
    end if;

    -- Se aplica como anotación del técnico que la hizo, con una clave nueva.
    v_res := public.fn_movil_ejecutar(gen_random_uuid(), v_ev.datos ->> 'operacion', v_args, v_ev.autor, 'MOVIL');

    if v_reab then
      update public.trabajos
         set estado = 'CERRADO', cerrado_en = v_trab.cerrado_en, cerrado_por = v_trab.cerrado_por
       where id = v_trab.id;
    end if;
  end if;

  update public.conflictos
     set estado = 'RESUELTO', resolucion = p_decision || ': ' || trim(p_resolucion),
         resuelto_por = v_quien.autor, resuelto_en = now()
   where id = v_conf.id;

  perform public.fn_evento_registrar(
    p_clave, 'conflicto_resolver', 'conflictos', v_conf.id::text,
    jsonb_build_object('decision', p_decision, 'resultado', v_res, 'args_aplicados', v_args,
                       'reabierto_para_aplicar', v_reab), p_origen, v_quien.autor);
  return v_res;
end $$;

revoke all on function public.fn_conflicto_resolver(uuid, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_conflicto_resolver(uuid, bigint, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Aviso para la oficina: conflictos abiertos con las dos actuaciones
-- ---------------------------------------------------------------------------
create view public.v_conflictos_abiertos
with (security_invoker = true) as
select
  c.id                        as conflicto_id,
  c.trabajo_id,
  t.plan_id,
  e.datos ->> 'motivo'        as motivo,
  e.datos ->> 'operacion'     as operacion_movil,
  e.datos -> 'args'           as datos_movil,
  e.ocurrido_en               as hecho_en_movil,
  e.registrado_en             as recibido_en,
  e.autor                     as tecnico,
  r.motivo                    as motivo_rectificacion,
  r.autor                     as autor_rectificacion,
  r.creado_en                 as rectificado_en,
  c.creado_en
from public.conflictos c
join public.trabajos t on t.id = c.trabajo_id
join public.eventos e on e.id = c.evento_movil_id
left join public.rectificaciones r on r.id = c.rectificacion_id
where c.estado = 'ABIERTO';

revoke all on public.v_conflictos_abiertos from public, anon;
grant select on public.v_conflictos_abiertos to authenticated;
