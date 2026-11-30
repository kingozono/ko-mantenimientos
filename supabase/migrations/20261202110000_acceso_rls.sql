-- KO-MTO · Encargos #16 y #17 · Acceso con usuario y contraseña y permisos por fila (RLS).
-- Aprobado por administración el 30/11/2026. Tres roles:
--   administracion: todo, incluidas las cuentas (tabla usuarios).
--   oficina:        todo el trabajo diario, sin gestionar cuentas.
--   tecnico:        lee planes, centros, equipos y servicios y solo ve SUS trabajos (asignados a él
--                   o sin asignar). No escribe directamente en ninguna tabla.
-- Anónimo: nada. Nadie borra (baja lógica). Diseño:
--   · Lectura: políticas RLS por rol.
--   · Escritura de trabajos, equipos del trabajo, servicios, albaranes, pedidos, eventos,
--     rectificaciones y conflictos: SOLO a través de las funciones de negocio, que pasan a
--     SECURITY DEFINER y comprueban perfil activo, rol y titularidad del trabajo bajo bloqueo.
--     Así nadie se salta las reglas escribiendo directamente con la API.
--   · Datos maestros (zonas, clientes, centros, correcciones, planes, equipos, salidas, paradas…):
--     la oficina los edita directamente.
--   · El autor lo pone la base de datos con el usuario de la sesión, y la autoría de alta no cambia.
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- 1. Roles
-- ---------------------------------------------------------------------------
alter table public.usuarios drop constraint usuarios_rol_check;
alter table public.usuarios add constraint usuarios_rol_check
  check (rol in ('administracion', 'oficina', 'tecnico'));
comment on table public.usuarios is
  'Perfil de cada cuenta de acceso: nombre y rol (administracion | oficina | tecnico). Los permisos por fila se deciden por rol.';

-- ---------------------------------------------------------------------------
-- 2. Ayudantes de las políticas (security definer: leen usuarios y trabajos sin depender de RLS).
--    Todos exigen un perfil activo.
-- ---------------------------------------------------------------------------
create function public.fn_mi_rol()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.rol from public.usuarios u where u.id = auth.uid() and u.activo;
$$;

create function public.fn_es_oficina()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select u.rol in ('administracion', 'oficina')
                   from public.usuarios u where u.id = auth.uid() and u.activo), false);
$$;

create function public.fn_es_tecnico()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select u.rol = 'tecnico'
                   from public.usuarios u where u.id = auth.uid() and u.activo), false);
$$;

-- Trabajo del técnico de la sesión (perfil activo): asignado a él o sin asignar.
create function public.fn_trabajo_es_mio(p_trabajo_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.fn_es_tecnico()
     and exists (select 1 from public.trabajos t
                 where t.id = p_trabajo_id and (t.tecnico_id = auth.uid() or t.tecnico_id is null));
$$;

revoke all on function public.fn_mi_rol() from public, anon;
revoke all on function public.fn_es_oficina() from public, anon;
revoke all on function public.fn_es_tecnico() from public, anon;
revoke all on function public.fn_trabajo_es_mio(bigint) from public, anon;
grant execute on function public.fn_mi_rol() to authenticated;
grant execute on function public.fn_es_oficina() to authenticated;
grant execute on function public.fn_es_tecnico() to authenticated;
grant execute on function public.fn_trabajo_es_mio(bigint) to authenticated;

-- Conflicto oficina / móvil: bloquea el trabajo y busca rectificaciones de otras personas y cierres
-- posteriores a la anotación. Uso interno de fn_movil_enviar.
create function public.fn_movil_conflicto(p_trabajo_id bigint, p_hecho_en timestamptz, p_autor uuid,
                                          out rectificacion_id bigint, out cerrado boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.trabajos;
  v_rol text;
begin
  cerrado := false;
  -- Bloqueo ANTES de comprobar: si la oficina está rectificando o cerrando ahora, se espera a que
  -- termine y las consultas siguientes (READ COMMITTED) ya ven su cambio. Dura hasta el final.
  select * into v from public.trabajos t where t.id = p_trabajo_id for update;
  if auth.uid() is not null then
    v_rol := public.fn_mi_rol();
    if v_rol is null then
      raise exception 'Usuario sin perfil activo';
    end if;
    if v_rol = 'tecnico' and v.tecnico_id is not null and v.tecnico_id <> auth.uid() then
      raise exception 'El trabajo % no es tuyo', p_trabajo_id;
    end if;
  end if;
  select (e.registro_id)::bigint into rectificacion_id
  from public.eventos e
  where e.tipo = 'rectificar'
    and (e.datos ->> 'trabajo_id')::bigint = p_trabajo_id
    and e.registrado_en > p_hecho_en
    and e.autor is distinct from coalesce(auth.uid(), p_autor)
  order by e.registrado_en desc
  limit 1;
  cerrado := coalesce(v.cerrado_en > p_hecho_en, false);
end $$;

revoke all on function public.fn_movil_conflicto(bigint, timestamptz, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Autoría: la pone la base de datos y la de alta no cambia
-- ---------------------------------------------------------------------------
-- Autor: el usuario de la sesión. Excepción única: al aplicar una anotación en conflicto,
-- fn_conflicto_resolver indica (solo durante esa operación, con un ajuste local de la transacción
-- que la API no permite fijar) que el autor es el técnico que la anotó; quién la autorizó queda en
-- el conflicto y en el evento de la resolución.
create function public.fn_sellar_autor()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v uuid := coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid, auth.uid());
begin
  if v is not null then
    new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0], v));
  end if;
  return new;
end $$;

-- En una actualización, el campo de alta conserva su valor original.
create function public.fn_autoria_inmutable()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0], to_jsonb(old) -> tg_argv[0]));
  return new;
end $$;

revoke all on function public.fn_sellar_autor() from public, anon;
revoke all on function public.fn_autoria_inmutable() from public, anon;

-- Campos de alta: se sellan al crear y no cambian después
do $$
declare r record;
begin
  for r in select * from (values
      ('servicios', 'creado_por'), ('trabajo_alcance', 'autor'), ('rectificaciones', 'autor'),
      ('eventos', 'autor'), ('equipos', 'creado_por'), ('correcciones_centro', 'autor'),
      ('salidas', 'creado_por'), ('fotos', 'creado_por'), ('pedidos_ficheros', 'generado_por')) as x(tabla, campo)
  loop
    execute format('create trigger sellar_autor before insert on public.%I for each row execute function public.fn_sellar_autor(%L)', r.tabla, r.campo);
    execute format('create trigger autoria_inmutable before update on public.%I for each row execute function public.fn_autoria_inmutable(%L)', r.tabla, r.campo);
  end loop;
end $$;

-- Campos de «quién lo cambió»: se sellan en cada cambio
create trigger sellar_autor before insert or update on public.trabajo_equipos
  for each row execute function public.fn_sellar_autor('actualizado_por');
create trigger sellar_autor before update of servicio_id on public.albaranes
  for each row execute function public.fn_sellar_autor('vinculado_por');
create trigger sellar_autor before update of estado on public.conflictos
  for each row execute function public.fn_sellar_autor('resuelto_por');

-- Un trabajo lo abre alguien con perfil activo; si es técnico, queda asignado a él.
create function public.fn_trabajo_asignar_tecnico()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if public.fn_mi_rol() is null then
      raise exception 'Usuario sin perfil activo';
    end if;
    if new.tecnico_id is null and public.fn_es_tecnico() then
      new.tecnico_id := auth.uid();
    end if;
  end if;
  return new;
end $$;

revoke all on function public.fn_trabajo_asignar_tecnico() from public, anon;

create trigger asignar_tecnico before insert on public.trabajos
  for each row execute function public.fn_trabajo_asignar_tecnico();

-- ---------------------------------------------------------------------------
-- 4. Nadie borra ni vacía tablas desde la app (nada se borra: baja lógica)
-- ---------------------------------------------------------------------------
revoke delete, truncate on all tables in schema public from authenticated;
alter default privileges in schema public revoke delete, truncate on tables from authenticated;

-- ---------------------------------------------------------------------------
-- 5. Políticas (todas «to authenticated»; ninguna para anon ni public)
-- ---------------------------------------------------------------------------
-- Oficina y administración leen todo
do $$
declare t text;
begin
  foreach t in array array[
    'zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos', 'plan_equipos',
    'trabajos', 'trabajo_alcance', 'trabajo_equipos', 'servicios', 'albaranes', 'salidas', 'paradas',
    'rectificaciones', 'eventos', 'conflictos', 'fotos', 'pedidos_ficheros']
  loop
    execute format('create policy oficina_lee on public.%I for select to authenticated using ((select public.fn_es_oficina()))', t);
  end loop;
end $$;

-- …y editan directamente los datos maestros y la organización del trabajo
do $$
declare t text;
begin
  foreach t in array array[
    'zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos', 'plan_equipos',
    'trabajos', 'salidas', 'paradas', 'fotos']
  loop
    execute format('create policy oficina_crea on public.%I for insert to authenticated with check ((select public.fn_es_oficina()))', t);
    execute format('create policy oficina_cambia on public.%I for update to authenticated using ((select public.fn_es_oficina())) with check ((select public.fn_es_oficina()))', t);
  end loop;
end $$;
-- (trabajo_alcance, trabajo_equipos, servicios, albaranes, rectificaciones, eventos, conflictos y
--  pedidos_ficheros: sin escritura directa para nadie; solo por las funciones de negocio)

-- Cuentas: cada uno ve la suya; oficina las ve todas; solo administración las crea o cambia.
create policy usuarios_lee on public.usuarios for select to authenticated
  using (id = (select auth.uid()) or (select public.fn_es_oficina()));
create policy usuarios_crea on public.usuarios for insert to authenticated
  with check ((select public.fn_mi_rol()) = 'administracion');
create policy usuarios_cambia on public.usuarios for update to authenticated
  using ((select public.fn_mi_rol()) = 'administracion')
  with check ((select public.fn_mi_rol()) = 'administracion');

-- Técnico: solo lectura
do $$
declare t text;
begin
  foreach t in array array['zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos',
                           'plan_equipos', 'servicios']
  loop
    execute format('create policy tecnico_lee on public.%I for select to authenticated using ((select public.fn_es_tecnico()))', t);
  end loop;
end $$;
-- Albaranes: solo los históricos (los necesita el cálculo del vencimiento); los del ERP, no.
create policy tecnico_lee on public.albaranes for select to authenticated
  using ((select public.fn_es_tecnico()) and origen = 'HISTORICO');
-- Sus trabajos (asignados a él o sin asignar) y lo que cuelga de ellos
create policy tecnico_lee on public.trabajos for select to authenticated
  using ((select public.fn_es_tecnico()) and (tecnico_id = (select auth.uid()) or tecnico_id is null));
create policy tecnico_lee on public.trabajo_alcance for select to authenticated
  using (public.fn_trabajo_es_mio(trabajo_id));
create policy tecnico_lee on public.trabajo_equipos for select to authenticated
  using (public.fn_trabajo_es_mio(trabajo_id));
create policy tecnico_lee on public.conflictos for select to authenticated
  using (public.fn_trabajo_es_mio(trabajo_id));
-- Sus eventos y rectificaciones; sus salidas, paradas y fotos
create policy tecnico_lee on public.eventos for select to authenticated
  using ((select public.fn_es_tecnico()) and autor = (select auth.uid()));
create policy tecnico_lee on public.rectificaciones for select to authenticated
  using ((select public.fn_es_tecnico()) and autor = (select auth.uid()));
create policy tecnico_lee on public.salidas for select to authenticated
  using ((select public.fn_es_tecnico()) and tecnico_id = (select auth.uid()));
create policy tecnico_lee on public.paradas for select to authenticated
  using ((select public.fn_es_tecnico())
         and exists (select 1 from public.salidas s where s.id = salida_id and s.tecnico_id = (select auth.uid())));
create policy tecnico_lee on public.fotos for select to authenticated
  using ((select public.fn_es_tecnico()) and creado_por = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. Funciones de negocio: única vía de escritura
-- ---------------------------------------------------------------------------
-- 6.1 Comprobación central de las operaciones sobre un trabajo: perfil activo y titularidad,
--     sobre la fila bloqueada.
create or replace function public.fn_trabajo_abierto(p_trabajo_id bigint)
returns public.trabajos
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.trabajos;
  v_rol text;
begin
  select * into v from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe (o la fila de equipos no existe)', coalesce(p_trabajo_id::text, '?');
  end if;
  -- Con sesión: perfil activo y, si es técnico, un trabajo suyo o sin asignar (sobre la fila bloqueada).
  if auth.uid() is not null then
    v_rol := public.fn_mi_rol();
    if v_rol is null then
      raise exception 'Usuario sin perfil activo';
    end if;
    if v_rol = 'tecnico' and v.tecnico_id is not null and v.tecnico_id <> auth.uid() then
      raise exception 'El trabajo % no es tuyo', p_trabajo_id;
    end if;
  end if;
  if v.estado <> 'ABIERTO' then
    raise exception 'El trabajo % no está abierto (estado %)', p_trabajo_id, v.estado;
  end if;
  return v;
end $$;

-- 6.2 Rectificar: comprueba al técnico antes de bloquear el registro.
create or replace function public.fn_rectificar(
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
security definer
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

  -- Técnico: se comprueba antes de bloquear el registro (en un trabajo cerrado no puede bloquearlo,
  -- y el aviso debe decir el motivo real).
  if v_rol = 'tecnico' then
    if p_tabla = 'servicios' then
      select s.creado_por into v_dueno from public.servicios s where s.id = p_registro_id;
    else
      select te.actualizado_por into v_dueno from public.trabajo_equipos te where te.id = p_registro_id;
    end if;
    if v_trabajo_id is null or coalesce(v_trabajo.estado, '') <> 'ABIERTO' or v_dueno is distinct from v_autor then
      raise exception 'Solo puedes rectificar tus registros mientras el trabajo está abierto';
    end if;
    -- Misma regla que fn_trabajo_abierto sobre la fila del trabajo ya bloqueada: si la oficina lo
    -- reasignó a otro técnico, ya no es suyo.
    if v_trabajo.tecnico_id is not null and v_trabajo.tecnico_id <> v_autor then
      raise exception 'El trabajo % no es tuyo', v_trabajo_id;
    end if;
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
    if v_trabajo_id is null or coalesce(v_trabajo.estado, '') <> 'ABIERTO' or v_dueno is distinct from v_autor then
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

-- 6.3 Destino de una operación del móvil: el MISMO identificador que usa el ejecutor
--     (trabajo_id para las operaciones del trabajo; la fila de equipos o el registro rectificado
--     para las demás). Un trabajo_id que no coincide con el destino real se rechaza.
create or replace function public.fn_movil_trabajo(p_operacion text, p_args jsonb)
returns bigint
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_destino bigint;
begin
  case p_operacion
    when 'trabajo_abrir' then
      return null;
    when 'trabajo_recoger', 'trabajo_identificar', 'trabajo_registrar_resultado', 'trabajo_entregar' then
      return (p_args ->> 'trabajo_id')::bigint;
    when 'trabajo_equipo_terminar', 'trabajo_equipo_situacion' then
      select te.trabajo_id into v_destino from public.trabajo_equipos te
       where te.id = (p_args ->> 'trabajo_equipo_id')::bigint;
    when 'rectificar' then
      if p_args ->> 'tabla' = 'trabajo_equipos' then
        select te.trabajo_id into v_destino from public.trabajo_equipos te where te.id = (p_args ->> 'registro_id')::bigint;
      elsif p_args ->> 'tabla' = 'servicios' then
        select sv.trabajo_id into v_destino from public.servicios sv where sv.id = (p_args ->> 'registro_id')::bigint;
      end if;
    else
      raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion, '?');
  end case;
  if p_args ? 'trabajo_id' and (p_args ->> 'trabajo_id')::bigint is distinct from v_destino then
    raise exception 'Argumentos incompatibles: el trabajo indicado no es el del registro';
  end if;
  return v_destino;
end $$;

revoke all on function public.fn_movil_trabajo(text, jsonb) from public, anon, authenticated;


-- 6.3b Puerta del móvil: la detección de conflictos va por fn_movil_conflicto.
create or replace function public.fn_movil_enviar(
  p_clave uuid, p_operacion text, p_args jsonb, p_hecho_en timestamptz,
  p_autor uuid default null
)
returns jsonb
language plpgsql
security definer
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
  v_reenvio   boolean;
begin
  if p_hecho_en is null then
    raise exception 'Falta la hora del dispositivo';
  end if;
  if auth.uid() is not null and public.fn_mi_rol() is null then
    raise exception 'Usuario sin perfil activo';
  end if;

  -- Reenvío: solo de la misma persona y la misma operación. Si quedó en conflicto, se devuelve el
  -- conflicto; si se aplicó, la operación devuelve su resultado sin repetirla y sin tocar el evento.
  select * into v_ev from public.eventos e where e.clave_operacion = p_clave;
  v_reenvio := found;
  if v_reenvio then
    if v_ev.autor is distinct from v_autor
       or (v_ev.tipo = 'movil_en_conflicto' and v_ev.datos ->> 'operacion' is distinct from p_operacion)
       or (v_ev.tipo <> 'movil_en_conflicto' and v_ev.tipo is distinct from p_operacion) then
      raise exception 'La clave % ya se usó en otra operación', p_clave;
    end if;
    if v_ev.tipo = 'movil_en_conflicto' then
      return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null,
        'conflicto_id', (select c.id from public.conflictos c where c.evento_movil_id = v_ev.id));
    end if;
  end if;

  if not v_reenvio then
    v_trabajo := public.fn_movil_trabajo(p_operacion, p_args);
    if v_trabajo is not null then
      -- Bloqueo del trabajo y búsqueda de rectificaciones y cierres de otras personas. Se hace en una
      -- función con permisos propios porque el técnico no ve los eventos de la oficina.
      select c.rectificacion_id, c.cerrado into v_rect, v_cerrado
      from public.fn_movil_conflicto(v_trabajo, p_hecho_en, v_autor) c;
      -- Con el trabajo ya bloqueado se vuelve a mirar la clave: si otra petición con la misma clave
      -- la registró mientras se esperaba, esta es un reenvío y devuelve lo mismo.
      select * into v_ev from public.eventos e where e.clave_operacion = p_clave;
      if found then
        if v_ev.autor is distinct from v_autor
           or (v_ev.tipo = 'movil_en_conflicto' and v_ev.datos ->> 'operacion' is distinct from p_operacion)
           or (v_ev.tipo <> 'movil_en_conflicto' and v_ev.tipo is distinct from p_operacion) then
          raise exception 'La clave % ya se usó en otra operación', p_clave;
        end if;
        if v_ev.tipo = 'movil_en_conflicto' then
          return jsonb_build_object('estado', 'CONFLICTO', 'resultado', null,
            'conflicto_id', (select c.id from public.conflictos c where c.evento_movil_id = v_ev.id));
        end if;
        v_reenvio := true;
      elsif v_rect is not null or v_cerrado then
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

  -- La hora del dispositivo la guarda fn_evento_registrar al crear el evento; si la operación ya
  -- existía (reenvío, también simultáneo), devuelve su resultado y no se escribe nada.
  perform set_config('komto.hecho_en', p_hecho_en::text, true);
  v_res := public.fn_movil_ejecutar(p_clave, p_operacion, p_args, v_autor, 'MOVIL');
  perform set_config('komto.hecho_en', '', true);
  return jsonb_build_object('estado', 'APLICADA', 'resultado', v_res, 'conflicto_id', null);
end $$;

-- 6.4 Resolver un conflicto: el destino de la anotación tiene que ser el trabajo del conflicto.
create or replace function public.fn_conflicto_resolver(
  p_clave uuid, p_conflicto_id bigint, p_decision text, p_resolucion text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns jsonb
language plpgsql
security definer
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
  v_clave_aplicada uuid;
  v_previo public.eventos;
begin
  -- Primero quién llama; después, si es un reintento, solo el de la misma persona y operación.
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración resuelve conflictos';
  end if;
  select * into v_previo from public.eventos e where e.clave_operacion = p_clave;
  if found then
    if v_previo.tipo <> 'conflicto_resolver' or (auth.uid() is not null and v_previo.autor is distinct from auth.uid()) then
      raise exception 'La clave % ya se usó en otra operación', p_clave;
    end if;
    return v_previo.datos -> 'resultado';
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
    -- El destino de la anotación (ya traducido a la fila vigente) tiene que ser el trabajo del conflicto.
    if public.fn_movil_trabajo(v_ev.datos ->> 'operacion', v_args) is distinct from v_conf.trabajo_id then
      raise exception 'La anotación del conflicto % no corresponde a su trabajo: no se aplica', v_conf.id;
    end if;
    if v_trab.estado = 'CERRADO' then
      if exists (select 1 from public.trabajos t2
                 where t2.plan_id = v_trab.plan_id and t2.tipo = v_trab.tipo and t2.estado = 'ABIERTO') then
        raise exception 'Hay otro trabajo abierto del mismo plan y tipo: no se puede aplicar sobre el cerrado';
      end if;
      update public.trabajos set estado = 'ABIERTO', cerrado_en = null where id = v_trab.id;
      v_reab := true;
    end if;

    -- Se aplica como anotación del técnico que la hizo, con una clave nueva que queda enlazada en la
    -- resolución. Los registros que crea llevan como autor al técnico; quien autoriza, en el conflicto.
    v_clave_aplicada := gen_random_uuid();
    perform set_config('komto.autor_aplicado', coalesce(v_ev.autor::text, ''), true);
    v_res := public.fn_movil_ejecutar(v_clave_aplicada, v_ev.datos ->> 'operacion', v_args, v_ev.autor, 'MOVIL');
    perform set_config('komto.autor_aplicado', '', true);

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
                       'reabierto_para_aplicar', v_reab, 'evento_original', v_ev.id,
                       'clave_aplicada', v_clave_aplicada, 'autor_original', v_ev.autor),
    p_origen, v_quien.autor);
  return v_res;
end $$;

-- 6.5 Ficheros de pedidos: solo la oficina.
create or replace function public.fn_pedidos_generar(
  p_clave          uuid,
  p_trabajo_ids    bigint[],
  p_fecha          date,
  p_referencia     text    default '',
  p_pvp_centimos   integer default 0,
  p_autor          uuid    default null
)
returns table (fichero_id bigint, nombre_fichero text, contenido bytea)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_registro  text;
  v_id        bigint;
  v_ids       bigint[];
  v_nombre    text;
begin
  if p_clave is null then
    raise exception 'Falta la clave de la operación';
  end if;
  -- Solo la oficina genera ficheros de pedidos (con sesión manda el usuario de la sesión).
  if auth.uid() is not null and not public.fn_es_oficina() then
    raise exception 'Solo la oficina genera ficheros de pedidos';
  end if;

  -- Repetir la misma operación devuelve el mismo fichero: los bytes guardados, sin recalcular.
  select e.registro_id into v_registro
  from public.eventos e where e.clave_operacion = p_clave;
  if found then
    if not exists (select 1 from public.eventos e where e.clave_operacion = p_clave and e.tipo = 'pedidos_generar'
                   and (auth.uid() is null or e.autor = auth.uid())) then
      raise exception 'La clave % ya se usó en otra operación', p_clave;
    end if;
    return query
      select f.id, f.nombre_fichero, f.contenido
      from public.pedidos_ficheros f where f.id = v_registro::bigint;
    return;
  end if;

  select array_agg(distinct t order by t) into v_ids from unnest(p_trabajo_ids) t where t is not null;
  -- Valida y genera antes de registrar nada: si algo falla, no queda ningún fichero a medias.
  contenido := public.fn_pedidos_fichero_cp1252(v_ids, p_fecha, p_referencia, p_pvp_centimos);

  insert into public.pedidos_ficheros (nombre_fichero, trabajo_ids, generado_por, contenido)
  values ('pendiente-' || p_clave::text, v_ids, p_autor, contenido)
  returning id into v_id;
  v_nombre := 'PEDIDOS_KO-MTO_' || to_char(p_fecha, 'YYYYMMDD') || '_' || lpad(v_id::text, 5, '0') || '.txt';
  update public.pedidos_ficheros set nombre_fichero = v_nombre where id = v_id;

  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
  values (p_clave, 'pedidos_generar', 'pedidos_ficheros', v_id::text,
          jsonb_build_object('fecha', p_fecha, 'referencia', coalesce(p_referencia, ''),
                             'pvp_centimos', p_pvp_centimos, 'trabajos', to_jsonb(v_ids)),
          'OFICINA', p_autor);

  fichero_id := v_id;
  nombre_fichero := v_nombre;
  return next;
end $$;

-- 6.6 El resto de operaciones de escritura pasan a SECURITY DEFINER (ya comprueban rol y estado;
--     las del trabajo lo hacen en fn_trabajo_abierto).
alter function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text) security definer;
alter function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text) security definer;
alter function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text) security definer;
alter function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text) security definer;
alter function public.fn_trabajo_equipo_situacion(uuid, bigint, text, text, uuid, text) security definer;
alter function public.fn_trabajo_alcance_ajustar(uuid, bigint, integer, text, uuid, text) security definer;
alter function public.fn_trabajo_registrar_resultado(uuid, bigint, date, boolean, smallint, text, uuid, text) security definer;
alter function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text) security definer;
alter function public.fn_albaran_sin_servicio(uuid, bigint, text, text, boolean, uuid, text) security definer;

-- 6.7 Funciones internas: ya no las llama directamente la app (solo las funciones de negocio).
revoke execute on function public.fn_evento_existente(uuid) from authenticated;
revoke execute on function public.fn_evento_registrar(uuid, text, text, text, jsonb, text, uuid) from authenticated;
revoke execute on function public.fn_trabajo_abierto(bigint) from authenticated;
revoke execute on function public.fn_autor_rol(uuid) from authenticated;
revoke execute on function public.fn_movil_ejecutar(uuid, text, jsonb, uuid, text) from authenticated;
revoke execute on function public.fn_movil_trabajo(text, jsonb) from authenticated;
revoke execute on function public.fn_trabajo_equipo_vigente(bigint) from authenticated;

-- 6.8 Reintentos (todas las funciones de negocio): antes de reutilizar el resultado de una clave se
--     exige perfil activo, que la clave sea de quien llama y de la MISMA operación (la función que
--     llama, según la pila de llamadas: fn_<operación> ↔ evento de tipo <operación>).
create or replace function public.fn_evento_existente(p_clave uuid)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v     public.eventos;
  v_ctx text;
  v_op  text;
begin
  if auth.uid() is not null and public.fn_mi_rol() is null then
    raise exception 'Usuario sin perfil activo';
  end if;
  select * into v from public.eventos e where e.clave_operacion = p_clave;
  if not found then
    return null;
  end if;
  get diagnostics v_ctx = pg_context;
  v_op := substring(split_part(v_ctx, E'\n', 2) from 'function (?:public\.)?fn_([a-z_]+)\(');
  if (auth.uid() is not null and v.autor is distinct from auth.uid())
     or (v_op is not null and v.tipo is distinct from v_op) then
    raise exception 'La clave % ya se usó en otra operación', p_clave;
  end if;
  return v.registro_id;
end $$;

-- La hora del dispositivo se guarda AL CREAR el evento (la indica fn_movil_enviar con un ajuste local
-- de la transacción que la API no permite fijar). Así ningún reenvío, ni simultáneo, la reescribe.
create or replace function public.fn_evento_registrar(
  p_clave uuid, p_tipo text, p_tabla text, p_registro text,
  p_datos jsonb, p_origen text, p_autor uuid
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor, ocurrido_en)
  values (p_clave, p_tipo, p_tabla, p_registro, coalesce(p_datos, '{}'::jsonb), p_origen, p_autor,
          coalesce(nullif(current_setting('komto.hecho_en', true), '')::timestamptz, now()));
$$;

revoke all on function public.fn_evento_existente(uuid) from public, anon, authenticated;
revoke all on function public.fn_evento_registrar(uuid, text, text, text, jsonb, text, uuid) from public, anon, authenticated;


-- 6.9 Importar albaranes: quién llama antes que la clave.
create or replace function public.fn_albaranes_importar(
  p_clave uuid, p_lote jsonb, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien    record;
  v_nuevos   integer := 0;
  v_total    integer;
  v_sin_plan integer := 0;
  v_fila     jsonb;
  v_plan     text;
  v_id       bigint;
  v_res      jsonb;
  v_previo   public.eventos;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración importa albaranes';
  end if;
  select * into v_previo from public.eventos e where e.clave_operacion = p_clave;
  if found then
    if v_previo.tipo <> 'albaranes_importar' or (auth.uid() is not null and v_previo.autor is distinct from auth.uid()) then
      raise exception 'La clave % ya se usó en otra operación', p_clave;
    end if;
    return v_previo.datos -> 'resultado';
  end if;
  if jsonb_typeof(p_lote) is distinct from 'array' then
    raise exception 'El lote de albaranes tiene que ser una lista';
  end if;
  v_total := jsonb_array_length(p_lote);

  for v_fila in select x from jsonb_array_elements(p_lote) as x loop
    if coalesce(v_fila ->> 'numero', '') = '' or (v_fila ->> 'fecha') is null then
      raise exception 'Albarán sin número o sin fecha: %', coalesce(v_fila ->> 'numero', '?');
    end if;
    select p.id into v_plan from public.planes p where p.id = nullif(trim(v_fila ->> 'plan_id'), '');
    v_id := null;
    insert into public.albaranes (serie, numero, fecha, cliente_id, plan_id, unidades, importe, conceptos, origen)
    values (
      coalesce(nullif(trim(v_fila ->> 'serie'), ''), '2'),
      trim(v_fila ->> 'numero'),
      (v_fila ->> 'fecha')::date,
      (select c.id from public.clientes c where c.codigo_erp = nullif(trim(v_fila ->> 'cliente'), '')),
      v_plan,
      (v_fila ->> 'unidades')::integer,
      (v_fila ->> 'importe')::numeric,
      v_fila ->> 'conceptos',
      'IMPORTADO')
    on conflict (serie, numero) do nothing
    returning id into v_id;
    if v_id is not null then
      v_nuevos := v_nuevos + 1;
      if v_plan is null then
        v_sin_plan := v_sin_plan + 1;
      end if;
    end if;
  end loop;

  v_res := jsonb_build_object('nuevos', v_nuevos, 'repetidos', v_total - v_nuevos, 'sin_plan', v_sin_plan);
  perform public.fn_evento_registrar(
    p_clave, 'albaranes_importar', 'albaranes', null,
    jsonb_build_object('resultado', v_res), p_origen, v_quien.autor);
  return v_res;
end $$;

revoke all on function public.fn_albaranes_importar(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_albaranes_importar(uuid, jsonb, uuid, text) to authenticated;


-- 6.10 Asignar plan a un albarán importado sin vincular (solo oficina), con auditoría.
create function public.fn_albaran_asignar_plan(
  p_clave uuid, p_albaran_id bigint, p_plan_id text, p_motivo text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien  record;
  v_alb    public.albaranes;
  v_plan   public.planes;
  v_cli    bigint;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración asigna planes a albaranes';
  end if;
  -- Reintento: solo con los mismos datos (mismo albarán y mismo plan); si no, error.
  if public.fn_evento_existente(p_clave) is not null then
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = p_clave and e.registro_id = p_albaran_id::text
                     and e.datos ->> 'plan' = p_plan_id) then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return p_albaran_id;
  end if;
  if length(trim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'Asignar un plan a un albarán necesita un motivo';
  end if;

  select * into v_alb from public.albaranes a where a.id = p_albaran_id for update;
  if not found then
    raise exception 'El albarán % no existe', p_albaran_id;
  end if;
  if v_alb.servicio_id is not null then
    raise exception 'El albarán ya está vinculado al servicio %: rectifícalo antes', v_alb.servicio_id;
  end if;
  select * into v_plan from public.planes p where p.id = p_plan_id;
  if not found then
    raise exception 'El plan % no existe', coalesce(p_plan_id, '?');
  end if;
  if v_alb.cliente_id is not null then
    select c.cliente_id into v_cli from public.centros c where c.id = v_plan.centro_id;
    if v_cli is distinct from v_alb.cliente_id then
      raise exception 'El plan % es de otro cliente que el albarán', p_plan_id;
    end if;
  end if;

  update public.albaranes set plan_id = v_plan.id where id = v_alb.id;
  perform public.fn_evento_registrar(
    p_clave, 'albaran_asignar_plan', 'albaranes', v_alb.id::text,
    jsonb_build_object('plan_anterior', v_alb.plan_id, 'plan', v_plan.id, 'motivo', trim(p_motivo)),
    p_origen, v_quien.autor);
  return v_alb.id;
end $$;

revoke all on function public.fn_albaran_asignar_plan(uuid, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_albaran_asignar_plan(uuid, bigint, text, text, uuid, text) to authenticated;


-- 6.11 Vincular albarán: quién llama antes que la clave; un reintento solo con los mismos datos.
create or replace function public.fn_albaran_vincular(
  p_clave uuid, p_albaran_id bigint, p_servicio_id bigint,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien   record;
  v_alb     public.albaranes;
  v_serv    public.servicios;
  v_ven     record;
  v_manual  boolean;
  v_dias    integer;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración vincula albaranes';
  end if;
  -- Reintento: solo con los mismos datos (mismo albarán y mismo servicio); si no, error.
  if public.fn_evento_existente(p_clave) is not null then
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = p_clave and e.registro_id = p_albaran_id::text
                     and (e.datos ->> 'servicio_id')::bigint = p_servicio_id) then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return p_albaran_id;
  end if;

  select * into v_serv from public.servicios s where s.id = p_servicio_id;
  if not found or v_serv.anulado then
    raise exception 'El servicio % no existe o está anulado', p_servicio_id;
  end if;
  select * into v_alb from public.albaranes a where a.id = p_albaran_id for update;
  if not found then
    raise exception 'El albarán % no existe', p_albaran_id;
  end if;
  if v_alb.servicio_id is not null then
    raise exception 'El albarán ya está vinculado al servicio %', v_alb.servicio_id;
  end if;
  if v_alb.plan_id is not null and v_alb.plan_id <> v_serv.plan_id then
    raise exception 'El albarán es del plan % y el servicio del plan %', v_alb.plan_id, v_serv.plan_id;
  end if;

  select * into v_ven from public.v_trabajos_ventana_albaran v where v.trabajo_id = v_serv.trabajo_id;
  v_manual := not (v_alb.origen = 'IMPORTADO' and v_alb.serie = '2' and v_ven.trabajo_id is not null
                   and v_alb.fecha >= v_ven.desde and (v_ven.hasta is null or v_alb.fecha <= v_ven.hasta));
  if v_manual and v_ven.entrega is not null then
    v_dias := v_alb.fecha - v_ven.entrega;
  end if;

  update public.albaranes
     set servicio_id = v_serv.id, plan_id = coalesce(plan_id, v_serv.plan_id),
         vinculado_en = now(), vinculado_por = v_quien.autor,
         vinculo_manual = v_manual, dias_retraso = v_dias
   where id = v_alb.id;

  perform public.fn_evento_registrar(
    p_clave, 'albaran_vincular', 'albaranes', v_alb.id::text,
    jsonb_build_object('servicio_id', v_serv.id, 'manual', v_manual, 'dias_retraso', v_dias),
    p_origen, v_quien.autor);
  return v_alb.id;
end $$;

revoke all on function public.fn_albaran_vincular(uuid, bigint, bigint, uuid, text) from public, anon;
grant execute on function public.fn_albaran_vincular(uuid, bigint, bigint, uuid, text) to authenticated;
