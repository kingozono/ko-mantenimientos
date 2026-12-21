-- SAT-KO · Registro de jornada (fichaje), #541. Base preparada y APAGADA.
--
-- Decisión de administración (20/12/2026, 20:41): «Quiero poner en producción el fichaje: prepara las bases y adapta la
-- estructura. Dejamos las pantallas preparadas y, si no está operativa, la pantalla indica aún no disponible o
-- próximamente.» Siguen pendientes las decisiones 1 a 5 del #541 (dónde empieza la jornada, quién ficha, cómo se vigila
-- el fichaje «de camino», quién aprueba correcciones, y la asesoría laboral con la comunicación a la plantilla). Esta
-- base admite cualquiera de las respuestas sin rehacerse:
--
--   · `fichaje_ajustes.activo` nace en FALSE: nadie puede fichar hasta que Administración lo encienda. Encenderlo es la
--     puesta en marcha real y va después de la asesoría y de informar a la plantilla (decisión 5).
--   · `fichaje_ajustes.guardar_ubicacion` nace en FALSE: aunque el móvil mande un punto, no se guarda (RGPD). Si se
--     enciende, solo se guarda UN punto en el momento de fichar; nunca seguimiento.
--   · `fichaje_personas`: quién ficha y dónde empieza su jornada (NAVE, PRIMER_CLIENTE o SIN_DEFINIR). Lo carga
--     Administración (decisiones 1 y 2).
--   · Las correcciones las aprueba Administración (decisión 4; es lo más restrictivo y se puede ampliar después).
--   · La vigilancia «de camino» (decisión 3) no se programa aún: los datos que necesita (hora del servidor, punto
--     opcional, lugar de inicio) ya se guardan.
--
-- Reglas que no dependen de esas decisiones (art. 34.9 ET; a validar por la asesoría):
--   · La hora la pone el SERVIDOR, nunca el móvil.
--   · Un fichaje NO se cambia ni se borra nunca (un disparador lo impide). Cada corrección es una fila nueva que enlaza
--     a la original, con quién la pidió, quién la aprobó, cuándo y por qué. Se conservan sin plazo de borrado (mínimo
--     legal: 4 años).
--   · Nunca se impide fichar por la secuencia (entrada sin salida, etc.): lo raro se revisa, no se bloquea.
--   · Cada persona ve solo lo suyo; Administración ve todo. Oficina y técnico, lo suyo.
--   · Privacidad (P0 del dictamen del 20/12): fichar, pedir y decidir correcciones NO escriben en `eventos` (la oficina
--     puede leer los eventos de otros y reconstruiría la jornada ajena). El rastro vive en las propias tablas, que son
--     inalterables o guardan quién y cuándo, y el reintento seguro se controla con una clave guardada en ellas. Así no
--     hace falta tocar la política de `eventos`. La configuración (puesta en marcha, quién ficha) sí deja evento.
--
-- Sin cambios en políticas existentes ni en la tabla de usuarios. Integrar NO aplica nada: aplicarla en producción
-- requiere el «aprobado» expreso de administración y la copia del día. Vuelta atrás:
-- supabase/vueltas/vuelta_20261221090000_registro_jornada.sql.

-- ---------------------------------------------------------------------------
-- 1. Ajustes (una sola fila) y personas que fichan
-- ---------------------------------------------------------------------------
create table public.fichaje_ajustes (
  id                boolean primary key default true check (id),
  activo            boolean not null default false,
  guardar_ubicacion boolean not null default false,
  actualizado_en    timestamptz not null default now(),
  actualizado_por   uuid references public.usuarios (id)
);
comment on table public.fichaje_ajustes is
  'Registro de jornada (#541): si está en marcha (activo) y si se guarda el punto de ubicación al fichar. Una sola fila.';
insert into public.fichaje_ajustes (id) values (true);

alter table public.fichaje_ajustes enable row level security;
revoke all on public.fichaje_ajustes from public, anon, authenticated;
grant select on public.fichaje_ajustes to authenticated;
create policy todos_leen on public.fichaje_ajustes for select to authenticated using (true);

create table public.fichaje_personas (
  usuario_id      uuid primary key references public.usuarios (id),
  ficha           boolean not null default true,
  inicio_jornada  text not null default 'SIN_DEFINIR' check (inicio_jornada in ('NAVE', 'PRIMER_CLIENTE', 'SIN_DEFINIR')),
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid references public.usuarios (id)
);
comment on table public.fichaje_personas is
  'Quién ficha y dónde empieza su jornada (en la nave o yendo al primer cliente). Lo carga Administración.';

alter table public.fichaje_personas enable row level security;
revoke all on public.fichaje_personas from public, anon, authenticated;
grant select on public.fichaje_personas to authenticated;
create policy lee_lo_suyo_o_admin on public.fichaje_personas for select to authenticated
  using (usuario_id = (select auth.uid()) or (select public.fn_mi_rol()) = 'administracion');

-- ---------------------------------------------------------------------------
-- 2. Fichajes y correcciones
-- ---------------------------------------------------------------------------
create table public.fichaje_correcciones (
  id              bigint generated always as identity primary key,
  usuario_id      uuid not null references public.usuarios (id),
  accion          text not null check (accion in ('NUEVO', 'CAMBIAR', 'ANULAR')),
  fichaje_id      bigint,                    -- el fichaje que se corrige (CAMBIAR y ANULAR)
  tipo            text check (tipo in ('ENTRADA', 'PAUSA', 'FIN_PAUSA', 'SALIDA')),
  hora_propuesta  timestamptz,
  motivo          text not null check (btrim(motivo) <> ''),
  estado          text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'APROBADA', 'RECHAZADA')),
  pedida_por      uuid not null references public.usuarios (id),
  pedida_en       timestamptz not null default now(),
  decidida_por    uuid references public.usuarios (id),
  decidida_en     timestamptz,
  respuesta       text,
  clave_pedida    uuid not null unique,        -- reintento seguro de la petición (no se usa `eventos`: privacidad)
  clave_decision  uuid unique,                 -- reintento seguro de la decisión
  constraint fichaje_correcciones_forma check (
    (accion = 'NUEVO' and fichaje_id is null and tipo is not null and hora_propuesta is not null)
    or (accion = 'CAMBIAR' and fichaje_id is not null and hora_propuesta is not null)
    or (accion = 'ANULAR' and fichaje_id is not null and hora_propuesta is null)),
  constraint fichaje_correcciones_decision check ((estado = 'PENDIENTE') = (decidida_por is null and decidida_en is null))
);
comment on table public.fichaje_correcciones is
  'Peticiones de corrección de un fichaje (añadir uno olvidado, cambiar la hora, anular uno erróneo) y su decisión.';
create index fichaje_correcciones_pendientes_idx on public.fichaje_correcciones (pedida_en) where estado = 'PENDIENTE';
create index fichaje_correcciones_usuario_idx on public.fichaje_correcciones (usuario_id, pedida_en desc);

create table public.fichajes (
  id             bigint generated always as identity primary key,
  usuario_id     uuid not null references public.usuarios (id),
  tipo           text not null check (tipo in ('ENTRADA', 'PAUSA', 'FIN_PAUSA', 'SALIDA')),
  hora           timestamptz not null,       -- la hora que vale: la del servidor al fichar, o la aprobada en una corrección
  origen         text not null check (origen in ('APP', 'CORRECCION')),
  corrige_a      bigint references public.fichajes (id),
  anulado        boolean not null default false,   -- true: esta fila deja sin valor el fichaje `corrige_a`
  correccion_id  bigint references public.fichaje_correcciones (id),
  latitud        numeric(9, 6) check (latitud between -90 and 90),
  longitud       numeric(9, 6) check (longitud between -180 and 180),
  precision_m    integer check (precision_m >= 0),
  autor          uuid not null references public.usuarios (id),
  creado_en      timestamptz not null default now(),
  clave_operacion uuid unique,                     -- reintento seguro al fichar (no se usa `eventos`: privacidad)
  constraint fichajes_origen check ((origen = 'APP') = (correccion_id is null and corrige_a is null and not anulado)),
  constraint fichajes_anulado check (not anulado or corrige_a is not null),
  constraint fichajes_punto check ((latitud is null) = (longitud is null))
);
comment on table public.fichajes is
  'Registro de jornada (#541). Nunca se cambia ni se borra: una corrección es otra fila que enlaza a la original.';
comment on column public.fichajes.hora is 'Hora que vale. En APP, la del servidor al fichar (= creado_en). En CORRECCION, la aprobada.';
create index fichajes_usuario_hora_idx on public.fichajes (usuario_id, hora);
create index fichajes_corrige_idx on public.fichajes (corrige_a) where corrige_a is not null;
alter table public.fichaje_correcciones
  add constraint fichaje_correcciones_fichaje_fk foreign key (fichaje_id) references public.fichajes (id);

-- Inalterables: ni cambiar ni borrar, tampoco con permisos de propietario desde las funciones.
create function public.fn_fichajes_inalterables()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'Un fichaje no se cambia ni se borra: se pide una corrección';
end $$;
revoke all on function public.fn_fichajes_inalterables() from public, anon, authenticated;
create trigger fichajes_inalterables before update or delete on public.fichajes
  for each row execute function public.fn_fichajes_inalterables();
create trigger fichajes_sin_vaciar before truncate on public.fichajes
  for each statement execute function public.fn_fichajes_inalterables();

alter table public.fichajes enable row level security;
revoke all on public.fichajes from public, anon, authenticated;
grant select on public.fichajes to authenticated;
create policy lee_lo_suyo_o_admin on public.fichajes for select to authenticated
  using (usuario_id = (select auth.uid()) or (select public.fn_mi_rol()) = 'administracion');

alter table public.fichaje_correcciones enable row level security;
revoke all on public.fichaje_correcciones from public, anon, authenticated;
grant select on public.fichaje_correcciones to authenticated;
create policy lee_lo_suyo_o_admin on public.fichaje_correcciones for select to authenticated
  using (usuario_id = (select auth.uid()) or (select public.fn_mi_rol()) = 'administracion');

-- Los fichajes que valen: sin los anulados ni los sustituidos por una corrección.
create view public.v_fichajes_vigentes with (security_invoker = true) as
select f.id, f.usuario_id, f.tipo, f.hora, (f.hora at time zone 'Europe/Madrid')::date as fecha, f.origen,
       f.corrige_a is not null as corregido, f.latitud is not null as con_ubicacion
from public.fichajes f
where not f.anulado
  and not exists (select 1 from public.fichajes c where c.corrige_a = f.id);
comment on view public.v_fichajes_vigentes is 'Fichajes que valen (sin anulados ni sustituidos), con su día en hora de Madrid.';
revoke all on public.v_fichajes_vigentes from public, anon;
grant select on public.v_fichajes_vigentes to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Fichar
-- ---------------------------------------------------------------------------
create function public.fn_fichar(p_clave uuid, p_tipo text, p_latitud numeric default null, p_longitud numeric default null,
                                 p_precision integer default null, p_autor uuid default null, p_origen text default 'MOVIL')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_quien record; a public.fichaje_ajustes; v_id bigint; v_prev public.fichajes;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  -- Reintento: la misma clave, de la misma persona y el mismo tipo, devuelve el fichaje ya hecho.
  select * into v_prev from public.fichajes where clave_operacion = p_clave;
  if found then
    if v_prev.usuario_id is distinct from v_quien.autor or v_prev.tipo is distinct from p_tipo then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_prev.id;
  end if;
  if v_quien.autor is null or v_quien.rol is null then raise exception 'Hay que entrar con una cuenta para fichar'; end if;
  select * into a from public.fichaje_ajustes;
  if not coalesce(a.activo, false) then raise exception 'El registro de jornada todavía no está en marcha'; end if;
  if not exists (select 1 from public.fichaje_personas p where p.usuario_id = v_quien.autor and p.ficha) then
    raise exception 'Tu cuenta no tiene activado el registro de jornada: habla con administración';
  end if;
  if p_tipo is null or p_tipo not in ('ENTRADA', 'PAUSA', 'FIN_PAUSA', 'SALIDA') then raise exception 'Tipo de fichaje desconocido'; end if;
  if (p_latitud is null) <> (p_longitud is null) then raise exception 'El punto de ubicación está incompleto'; end if;

  insert into public.fichajes (usuario_id, tipo, hora, origen, latitud, longitud, precision_m, autor, clave_operacion)
  values (v_quien.autor, p_tipo, now(), 'APP',
          case when a.guardar_ubicacion then round(p_latitud, 6) end,
          case when a.guardar_ubicacion then round(p_longitud, 6) end,
          case when a.guardar_ubicacion and p_latitud is not null then greatest(p_precision, 0) end,
          v_quien.autor, p_clave)
  returning id into v_id;
  return v_id;
end $$;
comment on function public.fn_fichar(uuid, text, numeric, numeric, integer, uuid, text) is
  'Ficha a la persona de la sesión con la hora del servidor. Solo si el registro está en marcha y la persona ficha.';
revoke all on function public.fn_fichar(uuid, text, numeric, numeric, integer, uuid, text) from public, anon;
grant execute on function public.fn_fichar(uuid, text, numeric, numeric, integer, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Pedir una corrección (cada uno, de lo suyo) y decidirla (Administración)
-- ---------------------------------------------------------------------------
create function public.fn_fichaje_pedir_correccion(p_clave uuid, p_accion text, p_fichaje_id bigint, p_tipo text,
                                                   p_hora timestamptz, p_motivo text, p_autor uuid default null,
                                                   p_origen text default 'MOVIL')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_quien record; f public.fichajes; v_id bigint; v_prev public.fichaje_correcciones;
  -- Contenido normalizado tal como se guarda (P1-3 del dictamen del 20/12): un reintento solo vale si coincide TODO.
  v_tipo text := case when p_accion = 'ANULAR' then null
                      else coalesce(p_tipo, (select x.tipo from public.fichajes x where x.id = p_fichaje_id)) end;
  v_hora timestamptz := case when p_accion = 'ANULAR' then null else p_hora end;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  select * into v_prev from public.fichaje_correcciones where clave_pedida = p_clave;
  if found then
    if v_prev.pedida_por is distinct from v_quien.autor or v_prev.accion is distinct from p_accion
       or v_prev.fichaje_id is distinct from p_fichaje_id or v_prev.motivo is distinct from btrim(p_motivo)
       or v_prev.tipo is distinct from v_tipo or v_prev.hora_propuesta is distinct from v_hora then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_prev.id;
  end if;
  if v_quien.autor is null or v_quien.rol is null then raise exception 'Hay que entrar con una cuenta'; end if;
  if not exists (select 1 from public.fichaje_ajustes where activo) then
    raise exception 'El registro de jornada todavía no está en marcha';
  end if;
  if p_accion is null or p_accion not in ('NUEVO', 'CAMBIAR', 'ANULAR') then raise exception 'Corrección desconocida'; end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'Explica el motivo de la corrección'; end if;
  if p_accion in ('NUEVO', 'CAMBIAR') and p_hora is null then raise exception 'Indica la hora buena'; end if;
  if p_accion = 'NUEVO' and (p_tipo is null or p_tipo not in ('ENTRADA', 'PAUSA', 'FIN_PAUSA', 'SALIDA')) then
    raise exception 'Indica qué fichaje falta';
  end if;
  if p_hora is not null and p_hora > now() then raise exception 'La hora no puede ser futura'; end if;
  if p_accion in ('CAMBIAR', 'ANULAR') then
    select * into f from public.fichajes where id = p_fichaje_id;
    if not found or f.usuario_id <> v_quien.autor then raise exception 'Ese fichaje no es tuyo'; end if;
    if f.anulado or exists (select 1 from public.fichajes c where c.corrige_a = f.id) then
      raise exception 'Ese fichaje ya está corregido';
    end if;
  end if;
  if exists (select 1 from public.fichaje_correcciones c
             where c.fichaje_id = p_fichaje_id and c.estado = 'PENDIENTE') then
    raise exception 'Ya hay una corrección pendiente de ese fichaje';
  end if;
  insert into public.fichaje_correcciones (usuario_id, accion, fichaje_id, tipo, hora_propuesta, motivo, pedida_por, clave_pedida)
  values (v_quien.autor, p_accion, p_fichaje_id, v_tipo, v_hora, btrim(p_motivo), v_quien.autor, p_clave)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.fn_fichaje_pedir_correccion(uuid, text, bigint, text, timestamptz, text, uuid, text) from public, anon;
grant execute on function public.fn_fichaje_pedir_correccion(uuid, text, bigint, text, timestamptz, text, uuid, text) to authenticated;

create function public.fn_fichaje_decidir_correccion(p_clave uuid, p_correccion_id bigint, p_aprobar boolean,
                                                     p_respuesta text default null, p_autor uuid default null,
                                                     p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_quien record; c public.fichaje_correcciones; f public.fichajes; v_nuevo bigint; v_prev public.fichaje_correcciones;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  select * into v_prev from public.fichaje_correcciones where clave_decision = p_clave;
  if found then
    if v_prev.id is distinct from p_correccion_id or v_prev.decidida_por is distinct from v_quien.autor
       or (v_prev.estado = 'APROBADA') is distinct from p_aprobar
       or v_prev.respuesta is distinct from nullif(btrim(p_respuesta), '') then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_prev.id;
  end if;
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración decide las correcciones de jornada'; end if;
  if p_aprobar is null then raise exception 'Falta la decisión'; end if;
  if not p_aprobar and coalesce(btrim(p_respuesta), '') = '' then raise exception 'Explica por qué se rechaza'; end if;
  select * into c from public.fichaje_correcciones where id = p_correccion_id for update;
  if not found or c.estado <> 'PENDIENTE' then raise exception 'La corrección no existe o ya está decidida'; end if;

  if p_aprobar then
    if c.accion <> 'NUEVO' then
      select * into f from public.fichajes where id = c.fichaje_id;
      if f.anulado or exists (select 1 from public.fichajes x where x.corrige_a = f.id) then
        raise exception 'Ese fichaje ya está corregido';
      end if;
    end if;
    insert into public.fichajes (usuario_id, tipo, hora, origen, corrige_a, anulado, correccion_id, autor)
    values (c.usuario_id,
            case c.accion when 'NUEVO' then c.tipo else coalesce(c.tipo, f.tipo) end,
            case c.accion when 'ANULAR' then f.hora else c.hora_propuesta end,
            'CORRECCION', c.fichaje_id, c.accion = 'ANULAR', c.id, v_quien.autor)
    returning id into v_nuevo;
  end if;
  update public.fichaje_correcciones
     set estado = case when p_aprobar then 'APROBADA' else 'RECHAZADA' end, decidida_por = v_quien.autor,
         decidida_en = now(), respuesta = nullif(btrim(p_respuesta), ''), clave_decision = p_clave
   where id = c.id;
  return c.id;
end $$;
revoke all on function public.fn_fichaje_decidir_correccion(uuid, bigint, boolean, text, uuid, text) from public, anon;
grant execute on function public.fn_fichaje_decidir_correccion(uuid, bigint, boolean, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Configurar (Administración): poner en marcha, ubicación y personas
-- ---------------------------------------------------------------------------
create function public.fn_fichaje_ajustes_guardar(p_clave uuid, p_activo boolean, p_guardar_ubicacion boolean,
                                                  p_autor uuid default null, p_origen text default 'OFICINA')
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; a public.fichaje_ajustes;
  v_huella text := md5(jsonb_build_array('fichaje_ajustes_guardar', p_activo, p_guardar_ubicacion)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'fichaje_ajustes_guardar', v_huella);
  if v_prev is not null then return true; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración pone en marcha el registro de jornada'; end if;
  if p_activo is null or p_guardar_ubicacion is null then raise exception 'Faltan los ajustes'; end if;
  select * into a from public.fichaje_ajustes for update;
  update public.fichaje_ajustes set activo = p_activo, guardar_ubicacion = p_guardar_ubicacion,
         actualizado_en = now(), actualizado_por = v_quien.autor;
  perform public.fn_evento_registrar(p_clave, 'fichaje_ajustes_guardar', 'fichaje_ajustes', 'true',
    jsonb_build_object('antes', jsonb_build_object('activo', a.activo, 'guardar_ubicacion', a.guardar_ubicacion),
                       'despues', jsonb_build_object('activo', p_activo, 'guardar_ubicacion', p_guardar_ubicacion),
                       'peticion', v_huella), p_origen, v_quien.autor);
  return true;
end $$;
revoke all on function public.fn_fichaje_ajustes_guardar(uuid, boolean, boolean, uuid, text) from public, anon;
grant execute on function public.fn_fichaje_ajustes_guardar(uuid, boolean, boolean, uuid, text) to authenticated;

create function public.fn_fichaje_persona_guardar(p_clave uuid, p_usuario_id uuid, p_ficha boolean, p_inicio_jornada text,
                                                  p_autor uuid default null, p_origen text default 'OFICINA')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; p public.fichaje_personas;
  v_huella text := md5(jsonb_build_array('fichaje_persona_guardar', p_usuario_id, p_ficha, p_inicio_jornada)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'fichaje_persona_guardar', v_huella);
  if v_prev is not null then return v_prev::uuid; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración decide quién ficha'; end if;
  if not exists (select 1 from public.usuarios u where u.id = p_usuario_id) then raise exception 'La persona no existe'; end if;
  if p_ficha is null or p_inicio_jornada is null then raise exception 'Faltan los datos de la persona'; end if;
  select * into p from public.fichaje_personas where usuario_id = p_usuario_id for update;
  insert into public.fichaje_personas (usuario_id, ficha, inicio_jornada, actualizado_por)
  values (p_usuario_id, p_ficha, p_inicio_jornada, v_quien.autor)
  on conflict (usuario_id) do update set ficha = excluded.ficha, inicio_jornada = excluded.inicio_jornada,
    actualizado_en = now(), actualizado_por = excluded.actualizado_por;
  perform public.fn_evento_registrar(p_clave, 'fichaje_persona_guardar', 'fichaje_personas', p_usuario_id::text,
    jsonb_build_object('antes', case when p.usuario_id is not null then jsonb_build_object('ficha', p.ficha, 'inicio_jornada', p.inicio_jornada) end,
                       'despues', jsonb_build_object('ficha', p_ficha, 'inicio_jornada', p_inicio_jornada),
                       'peticion', v_huella), p_origen, v_quien.autor);
  return p_usuario_id;
end $$;
revoke all on function public.fn_fichaje_persona_guardar(uuid, uuid, boolean, text, uuid, text) from public, anon;
grant execute on function public.fn_fichaje_persona_guardar(uuid, uuid, boolean, text, uuid, text) to authenticated;
