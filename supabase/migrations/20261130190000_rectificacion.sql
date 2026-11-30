-- KO-MTO · Encargo #13 · Rectificación (maestro §5).
-- Una sola operación que anula sin borrar y deja coherentes equipo, trabajo, servicio y vencimiento.
-- · servicios: se anula el servicio; el vencimiento se recalcula solo (fn_vencimientos).
-- · trabajo_equipos: se anula la fila y se crea su sustituta en la situación indicada; si el trabajo
--   deja de estar completo, se anula su REALIZADO y se recupera el PARCIAL vigente (no se crea otro);
--   si sigue completo pero cambia el último equipo terminado, el REALIZADO se sustituye por otro con
--   la nueva fecha de renovación.
-- Quién: el técnico, sus registros y solo con el trabajo abierto; administración, siempre.
-- Repositorio público: sin datos.

create function public.fn_rectificar(
  p_clave        uuid,
  p_tabla        text,
  p_registro_id  bigint,
  p_motivo       text,
  p_situacion    text default 'EN_TALLER',   -- solo trabajo_equipos: situación en que queda la fila
  p_autor        uuid default null,
  p_origen       text default 'OFICINA'
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prev        text;
  v_autor       uuid;
  v_rol         text;
  v_trabajo_id  bigint;
  v_trabajo     public.trabajos;
  v_dueno       uuid;
  v_serv        public.servicios;
  v_te          public.trabajo_equipos;
  v_sust        bigint;
  v_rect        bigint;
  v_real        public.servicios;
  v_prog        record;
  v_nuevo       bigint;
  v_parcial     bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  if length(trim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'La rectificación necesita un motivo';
  end if;
  if p_tabla not in ('servicios', 'trabajo_equipos') then
    raise exception 'No se puede rectificar % desde aquí', coalesce(p_tabla, '?');
  end if;

  -- Con sesión manda el usuario de la sesión; p_autor solo cuenta sin sesión (oficina por SQL, pruebas).
  v_autor := coalesce(auth.uid(), p_autor);
  if v_autor is not null then
    select u.rol into v_rol from public.usuarios u where u.id = v_autor and u.activo;
    if v_rol is null then
      raise exception 'Usuario sin perfil activo: no puede rectificar';
    end if;
  end if;

  -- Trabajo afectado (orden de bloqueo: primero el trabajo, después el registro).
  if p_tabla = 'servicios' then
    select s.trabajo_id into v_trabajo_id from public.servicios s where s.id = p_registro_id;
  else
    select te.trabajo_id into v_trabajo_id from public.trabajo_equipos te where te.id = p_registro_id;
  end if;
  if v_trabajo_id is not null then
    select * into v_trabajo from public.trabajos t where t.id = v_trabajo_id for update;
  end if;

  if p_tabla = 'servicios' then
    select * into v_serv from public.servicios s where s.id = p_registro_id for update;
    if not found or v_serv.anulado then
      raise exception 'El servicio % no existe o ya está anulado', p_registro_id;
    end if;
    v_dueno := v_serv.creado_por;
  else
    select * into v_te from public.trabajo_equipos te where te.id = p_registro_id for update;
    if not found or v_te.anulado then
      raise exception 'La fila % de equipos del trabajo no existe o ya está anulada', p_registro_id;
    end if;
    v_dueno := v_te.actualizado_por;
  end if;

  if v_rol = 'tecnico' then
    if v_trabajo_id is null or v_trabajo.estado <> 'ABIERTO' or v_dueno is distinct from v_autor then
      raise exception 'Solo puedes rectificar tus registros mientras el trabajo está abierto';
    end if;
  end if;
  if v_trabajo.estado = 'ANULADO' then
    raise exception 'El trabajo % está anulado', v_trabajo_id;
  end if;

  -- ===== Servicio: se anula y el vencimiento se recalcula solo =====
  if p_tabla = 'servicios' then
    update public.servicios set anulado = true where id = v_serv.id;
    insert into public.rectificaciones (tabla, registro_id, motivo, autor)
    values ('servicios', v_serv.id, trim(p_motivo), v_autor)
    returning id into v_rect;

  -- ===== Fila de equipos: se anula y se sustituye; después se recalcula el servicio =====
  else
    if p_situacion not in ('EN_CLIENTE', 'RECOGIDO', 'EN_TALLER', 'PARCIAL') then
      raise exception 'Situación % no permitida al rectificar', coalesce(p_situacion, '?');
    end if;
    update public.trabajo_equipos set anulado = true, actualizado_en = now() where id = v_te.id;
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, actualizado_por)
    values (v_te.trabajo_id, v_te.equipo_id, v_te.cantidad, p_situacion, v_autor)
    returning id into v_sust;
    insert into public.rectificaciones (tabla, registro_id, sustituto_id, motivo, autor)
    values ('trabajo_equipos', v_te.id, v_sust, trim(p_motivo), v_autor)
    returning id into v_rect;

    select * into v_real from public.servicios s
     where s.trabajo_id = v_te.trabajo_id and s.resultado = 'REALIZADO' and not s.anulado
     for update;
    if found then
      select * into v_prog from public.v_trabajos_progreso vp where vp.trabajo_id = v_te.trabajo_id;

      if v_prog.alcance_vigente is not null and not v_prog.completo then
        -- Deja de estar completo: se anula el REALIZADO y se recupera el PARCIAL.
        update public.servicios set anulado = true where id = v_real.id;
        insert into public.rectificaciones (tabla, registro_id, motivo, autor)
        values ('servicios', v_real.id, 'Consecuencia de la rectificación ' || v_rect || ': ' || trim(p_motivo), v_autor);

        select s.id into v_parcial from public.servicios s
         where s.trabajo_id = v_te.trabajo_id and s.resultado = 'PARCIAL' and not s.anulado;
        if v_parcial is null and v_prog.terminados > 0 then
          insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, creado_por)
          values (v_real.plan_id, v_real.trabajo_id, v_real.tipo, 'PARCIAL',
                  coalesce(v_prog.fecha_ultimo_terminado, v_real.fecha), v_autor);
        end if;

      elsif v_real.fecha_renovacion is not null
            and v_prog.fecha_ultimo_terminado is not null
            and v_prog.fecha_ultimo_terminado <> v_real.fecha_renovacion then
        -- Sigue completo pero cambia el último equipo terminado: nueva fecha de renovación.
        update public.servicios set anulado = true where id = v_real.id;
        insert into public.servicios
          (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion, periodicidad_confirmada, notas, creado_por)
        values
          (v_real.plan_id, v_real.trabajo_id, v_real.tipo, 'REALIZADO', v_real.fecha, v_prog.fecha_ultimo_terminado,
           v_real.periodicidad_confirmada, v_real.notas, v_real.creado_por)
        returning id into v_nuevo;
        insert into public.rectificaciones (tabla, registro_id, sustituto_id, motivo, autor)
        values ('servicios', v_real.id, v_nuevo,
                'Consecuencia de la rectificación ' || v_rect || ': ' || trim(p_motivo), v_autor);
      end if;
    end if;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'rectificar', 'rectificaciones', v_rect::text,
    jsonb_build_object('tabla', p_tabla, 'registro_id', p_registro_id, 'sustituto_id', v_sust,
                       'trabajo_id', v_trabajo_id, 'motivo', trim(p_motivo)),
    p_origen, v_autor);
  return v_rect;
end $$;

comment on function public.fn_rectificar(uuid, text, bigint, text, text, uuid, text) is
  'Rectificación (maestro §5): anula sin borrar un servicio o una fila de equipos y deja coherentes equipo, trabajo, servicio y vencimiento.';

revoke all on function public.fn_rectificar(uuid, text, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_rectificar(uuid, text, bigint, text, text, uuid, text) to authenticated;

-- Historial legible de rectificaciones: original, sustituto, autor, fecha y motivo.
create view public.v_rectificaciones
with (security_invoker = true) as
select
  r.id,
  r.tabla,
  r.registro_id,
  r.sustituto_id,
  r.motivo,
  r.autor,
  u.nombre       as autor_nombre,
  r.creado_en,
  case r.tabla
    when 'servicios' then (select to_jsonb(s) from public.servicios s where s.id = r.registro_id)
    when 'trabajo_equipos' then (select to_jsonb(te) from public.trabajo_equipos te where te.id = r.registro_id)
  end            as original
from public.rectificaciones r
left join public.usuarios u on u.id = r.autor;

revoke all on public.v_rectificaciones from public, anon;
grant select on public.v_rectificaciones to authenticated;
