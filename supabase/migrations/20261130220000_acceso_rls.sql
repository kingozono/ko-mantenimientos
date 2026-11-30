-- KO-MTO · Encargos #16 y #17 · Acceso con usuario y contraseña y permisos por fila (RLS).
-- Aprobado por administración el 30/11/2026. Tres roles:
--   administracion: todo, incluidas las cuentas (tabla usuarios).
--   oficina:        todo el trabajo diario (lee y escribe lo previsto), sin gestionar cuentas.
--   tecnico:        lee planes, centros, equipos y servicios; solo ve y cambia SUS trabajos
--                   (asignados a él o sin asignar) y solo mientras están abiertos.
-- Anónimo: nada (sin permisos de tabla ni de función). Nadie borra (nada se borra: baja lógica).
-- El autor de cada registro lo pone la base de datos con el usuario de la sesión (no se puede suplantar).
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
-- 2. Ayudantes de las políticas (security definer: leen usuarios y trabajos sin depender de RLS)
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

-- Trabajo del técnico de la sesión: asignado a él o sin asignar.
create function public.fn_trabajo_es_mio(p_trabajo_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.trabajos t
                 where t.id = p_trabajo_id and (t.tecnico_id = auth.uid() or t.tecnico_id is null));
$$;

create function public.fn_trabajo_abierto_mio(p_trabajo_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.trabajos t
                 where t.id = p_trabajo_id and t.estado = 'ABIERTO'
                   and (t.tecnico_id = auth.uid() or t.tecnico_id is null));
$$;

-- Conflicto oficina / móvil: bloquea el trabajo y busca rectificaciones de otras personas y cierres
-- posteriores a la anotación. Solo responde sobre trabajos que quien llama puede ver.
create function public.fn_movil_conflicto(p_trabajo_id bigint, p_hecho_en timestamptz, p_autor uuid,
                                          out rectificacion_id bigint, out cerrado boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  cerrado := false;
  if auth.uid() is not null and not (public.fn_es_oficina() or public.fn_trabajo_es_mio(p_trabajo_id)) then
    raise exception 'El trabajo % no es tuyo', p_trabajo_id;
  end if;
  -- Bloqueo ANTES de comprobar: si la oficina está rectificando o cerrando ahora, se espera a que
  -- termine y las consultas siguientes (READ COMMITTED) ya ven su cambio. Dura hasta el final.
  perform 1 from public.trabajos t where t.id = p_trabajo_id for update;
  select (e.registro_id)::bigint into rectificacion_id
  from public.eventos e
  where e.tipo = 'rectificar'
    and (e.datos ->> 'trabajo_id')::bigint = p_trabajo_id
    and e.registrado_en > p_hecho_en
    and e.autor is distinct from coalesce(auth.uid(), p_autor)
  order by e.registrado_en desc
  limit 1;
  select coalesce(t.cerrado_en > p_hecho_en, false) into cerrado
  from public.trabajos t where t.id = p_trabajo_id;
end $$;

revoke all on function public.fn_mi_rol() from public, anon;
revoke all on function public.fn_es_oficina() from public, anon;
revoke all on function public.fn_es_tecnico() from public, anon;
revoke all on function public.fn_trabajo_es_mio(bigint) from public, anon;
revoke all on function public.fn_trabajo_abierto_mio(bigint) from public, anon;
revoke all on function public.fn_movil_conflicto(bigint, timestamptz, uuid) from public, anon;
grant execute on function public.fn_mi_rol() to authenticated;
grant execute on function public.fn_es_oficina() to authenticated;
grant execute on function public.fn_es_tecnico() to authenticated;
grant execute on function public.fn_trabajo_es_mio(bigint) to authenticated;
grant execute on function public.fn_trabajo_abierto_mio(bigint) to authenticated;
grant execute on function public.fn_movil_conflicto(bigint, timestamptz, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. El autor lo pone la base de datos (con sesión, siempre el usuario de la sesión)
-- ---------------------------------------------------------------------------
create function public.fn_sellar_autor()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0], auth.uid()));
  end if;
  return new;
end $$;

revoke all on function public.fn_sellar_autor() from public, anon;

create trigger sellar_autor before insert or update on public.trabajo_equipos
  for each row execute function public.fn_sellar_autor('actualizado_por');
create trigger sellar_autor before insert on public.servicios
  for each row execute function public.fn_sellar_autor('creado_por');
create trigger sellar_autor before insert on public.trabajo_alcance
  for each row execute function public.fn_sellar_autor('autor');
create trigger sellar_autor before insert on public.rectificaciones
  for each row execute function public.fn_sellar_autor('autor');
create trigger sellar_autor before insert on public.eventos
  for each row execute function public.fn_sellar_autor('autor');
create trigger sellar_autor before insert on public.equipos
  for each row execute function public.fn_sellar_autor('creado_por');
create trigger sellar_autor before insert on public.correcciones_centro
  for each row execute function public.fn_sellar_autor('autor');
create trigger sellar_autor before insert on public.salidas
  for each row execute function public.fn_sellar_autor('creado_por');
create trigger sellar_autor before insert on public.fotos
  for each row execute function public.fn_sellar_autor('creado_por');
create trigger sellar_autor before insert on public.pedidos_ficheros
  for each row execute function public.fn_sellar_autor('generado_por');
create trigger sellar_autor before update of servicio_id on public.albaranes
  for each row execute function public.fn_sellar_autor('vinculado_por');
create trigger sellar_autor before update of estado on public.conflictos
  for each row execute function public.fn_sellar_autor('resuelto_por');

-- Un trabajo que abre o toma un técnico queda asignado a él.
create function public.fn_trabajo_asignar_tecnico()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.tecnico_id is null and auth.uid() is not null and public.fn_es_tecnico() then
    new.tecnico_id := auth.uid();
  end if;
  return new;
end $$;

revoke all on function public.fn_trabajo_asignar_tecnico() from public, anon;

create trigger asignar_tecnico before insert or update on public.trabajos
  for each row execute function public.fn_trabajo_asignar_tecnico();

-- ---------------------------------------------------------------------------
-- 4. Nadie borra ni vacía tablas desde la app (nada se borra: baja lógica)
-- ---------------------------------------------------------------------------
revoke delete, truncate on all tables in schema public from authenticated;
alter default privileges in schema public revoke delete, truncate on tables from authenticated;

-- ---------------------------------------------------------------------------
-- 5. Políticas
-- ---------------------------------------------------------------------------
-- Oficina y administración: leen, crean y cambian todo salvo las cuentas.
do $$
declare t text;
begin
  foreach t in array array[
    'zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos', 'plan_equipos',
    'trabajos', 'trabajo_alcance', 'trabajo_equipos', 'servicios', 'albaranes', 'salidas', 'paradas',
    'rectificaciones', 'eventos', 'conflictos', 'fotos', 'pedidos_ficheros']
  loop
    execute format('create policy oficina_lee on public.%I for select to authenticated using ((select public.fn_es_oficina()))', t);
    execute format('create policy oficina_crea on public.%I for insert to authenticated with check ((select public.fn_es_oficina()))', t);
    execute format('create policy oficina_cambia on public.%I for update to authenticated using ((select public.fn_es_oficina())) with check ((select public.fn_es_oficina()))', t);
  end loop;
end $$;

-- Cuentas: cada uno ve la suya; oficina las ve todas; solo administración las crea o cambia.
create policy usuarios_lee on public.usuarios for select to authenticated
  using (id = (select auth.uid()) or (select public.fn_es_oficina()));
create policy usuarios_crea on public.usuarios for insert to authenticated
  with check ((select public.fn_mi_rol()) = 'administracion');
create policy usuarios_cambia on public.usuarios for update to authenticated
  using ((select public.fn_mi_rol()) = 'administracion')
  with check ((select public.fn_mi_rol()) = 'administracion');

-- Técnico: lectura de la base común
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

-- Altas que hace el técnico en campo
create policy tecnico_crea on public.equipos for insert to authenticated
  with check ((select public.fn_es_tecnico()) and creado_por = (select auth.uid()));
create policy tecnico_crea on public.plan_equipos for insert to authenticated
  with check ((select public.fn_es_tecnico()));
create policy tecnico_crea on public.correcciones_centro for insert to authenticated
  with check ((select public.fn_es_tecnico()) and autor = (select auth.uid()));

-- Sus trabajos: ve los suyos (y los sin asignar); los cambia solo mientras están abiertos.
create policy tecnico_lee on public.trabajos for select to authenticated
  using ((select public.fn_es_tecnico()) and (tecnico_id = (select auth.uid()) or tecnico_id is null));
create policy tecnico_crea on public.trabajos for insert to authenticated
  with check ((select public.fn_es_tecnico()) and tecnico_id = (select auth.uid()) and estado = 'ABIERTO');
create policy tecnico_cambia on public.trabajos for update to authenticated
  using ((select public.fn_es_tecnico()) and estado = 'ABIERTO'
         and (tecnico_id = (select auth.uid()) or tecnico_id is null))
  with check ((select public.fn_es_tecnico()) and estado = 'ABIERTO' and tecnico_id = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['trabajo_alcance', 'trabajo_equipos']
  loop
    execute format('create policy tecnico_lee on public.%I for select to authenticated using ((select public.fn_es_tecnico()) and public.fn_trabajo_es_mio(trabajo_id))', t);
    execute format('create policy tecnico_crea on public.%I for insert to authenticated with check ((select public.fn_es_tecnico()) and public.fn_trabajo_abierto_mio(trabajo_id))', t);
  end loop;
end $$;
create policy tecnico_cambia on public.trabajo_equipos for update to authenticated
  using ((select public.fn_es_tecnico()) and public.fn_trabajo_abierto_mio(trabajo_id))
  with check ((select public.fn_es_tecnico()) and public.fn_trabajo_abierto_mio(trabajo_id));

-- Servicios: lee todos (historial del plan); crea y cambia solo los de sus trabajos abiertos.
create policy tecnico_crea on public.servicios for insert to authenticated
  with check ((select public.fn_es_tecnico()) and trabajo_id is not null and public.fn_trabajo_abierto_mio(trabajo_id));
create policy tecnico_cambia on public.servicios for update to authenticated
  using ((select public.fn_es_tecnico()) and trabajo_id is not null and public.fn_trabajo_abierto_mio(trabajo_id))
  with check ((select public.fn_es_tecnico()) and trabajo_id is not null and public.fn_trabajo_abierto_mio(trabajo_id));

-- Rectificaciones y eventos: los suyos.
create policy tecnico_lee on public.rectificaciones for select to authenticated
  using ((select public.fn_es_tecnico()) and autor = (select auth.uid()));
create policy tecnico_crea on public.rectificaciones for insert to authenticated
  with check ((select public.fn_es_tecnico()) and autor = (select auth.uid()));
create policy tecnico_lee on public.eventos for select to authenticated
  using ((select public.fn_es_tecnico()) and autor = (select auth.uid()));
create policy tecnico_crea on public.eventos for insert to authenticated
  with check ((select public.fn_es_tecnico()) and autor = (select auth.uid()));
create policy tecnico_cambia on public.eventos for update to authenticated
  using ((select public.fn_es_tecnico()) and autor = (select auth.uid()))
  with check ((select public.fn_es_tecnico()) and autor = (select auth.uid()));

-- Conflictos de sus trabajos (los abre la puerta del móvil; los resuelve la oficina).
create policy tecnico_lee on public.conflictos for select to authenticated
  using ((select public.fn_es_tecnico()) and public.fn_trabajo_es_mio(trabajo_id));
create policy tecnico_crea on public.conflictos for insert to authenticated
  with check ((select public.fn_es_tecnico()) and public.fn_trabajo_es_mio(trabajo_id) and estado = 'ABIERTO');

-- Salidas y paradas: las suyas. Fotos: las suyas.
create policy tecnico_lee on public.salidas for select to authenticated
  using ((select public.fn_es_tecnico()) and tecnico_id = (select auth.uid()));
create policy tecnico_lee on public.paradas for select to authenticated
  using ((select public.fn_es_tecnico())
         and exists (select 1 from public.salidas s where s.id = salida_id and s.tecnico_id = (select auth.uid())));
create policy tecnico_lee on public.fotos for select to authenticated
  using ((select public.fn_es_tecnico()) and creado_por = (select auth.uid()));
create policy tecnico_crea on public.fotos for insert to authenticated
  with check ((select public.fn_es_tecnico()) and creado_por = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. Funciones ajustadas a los permisos
-- ---------------------------------------------------------------------------
-- fn_rectificar: un trabajo que el técnico no puede ver como abierto cuenta como no abierto.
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

-- fn_movil_enviar: la detección de conflictos va por fn_movil_conflicto (el técnico no ve los eventos de la oficina).
create or replace function public.fn_movil_enviar(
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
      -- Bloqueo del trabajo y búsqueda de rectificaciones y cierres de otras personas. Se hace en una
      -- función con permisos propios porque el técnico no ve los eventos de la oficina.
      select c.rectificacion_id, c.cerrado into v_rect, v_cerrado
      from public.fn_movil_conflicto(v_trabajo, p_hecho_en, v_autor) c;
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
