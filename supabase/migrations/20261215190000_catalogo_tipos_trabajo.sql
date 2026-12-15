-- BORRADOR · Catálogo de 13 tipos de trabajo (A-3 v2). Decisión del administrador del 15/12/2026 a las 10:53
-- (05_DECISIONES_20261215-1100). NO SE APLICA EN NINGÚN SUPABASE: aplicarla en producción pide un «aprobado» nuevo y con números.
-- Inventario previo: docs/INVENTARIO_TIPO_Y_PLAN_EN_TRABAJOS.md · diseño y decisiones pendientes: docs/DISENO_CATALOGO_TIPOS_TRABAJO.md.
--
-- Qué hace
--   1. Tabla tipos_trabajo: los 13 tipos con su código estable de tres letras y sus reglas (plan, cliente/centro, dónde se hace).
--      MANTENIMIENTO y REPARACION de siempre son MTO y REP: no se renombra ningún dato. Añadir un tipo es añadir una fila.
--   2. trabajos.tipo pasa de una lista cerrada en una restricción a una clave foránea del catálogo.
--   3. trabajos.plan_id admite vacío, con cliente_id o centro_id propios (uno solo) para el trabajo sin plan (D-T6, D09).
--   4. Disparador que aplica las reglas del catálogo en TODA inserción, también la directa (la política oficina_crea la permite):
--      plan obligatorio / prohibido / opcional, cliente o centro, y qué tipos se pueden abrir hoy.
--   5. fn_trabajo_abrir guiada por el catálogo: acepta el tipo por su valor guardado o por su código (MANTENIMIENTO o MTO).
--
-- Lo que NO hace (a propósito: «sin habilitar escrituras incompatibles»)
--   · Hoy solo se pueden abrir MTO y REP, y siempre con plan: es lo que ya hay. Los otros 11 tipos y el trabajo sin plan existen en el
--     catálogo pero tienen alta_habilitada = false: el servidor los rechaza con su motivo. Habilitarlos es una migración posterior,
--     tipo a tipo, cuando existan su cierre, sus pedidos y su lectura (ver el inventario, §6).
--   · No toca servicios, vencimientos, pedidos, vistas ni RLS. Con las altas cerradas no puede existir un trabajo que las ponga en apuros.
--   · No hay transiciones de tipo (INC→DIA→PRE→REP en el mismo T) ni campos de REM: pasos posteriores. Cambiar el tipo de un trabajo
--     que ya existe se rechaza hasta entonces.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215190000_catalogo_tipos_trabajo.sql (solo si no hay trabajos fuera de MTO/REP con plan).

-- 1. Catálogo.
create table public.tipos_trabajo (
  tipo                      text primary key,                                   -- el valor que guarda trabajos.tipo
  codigo                    text not null unique check (codigo ~ '^[A-Z]{3}$'),  -- el código estable que ve el usuario
  nombre                    text not null,
  grupo                     text not null,
  orden                     smallint not null unique,
  -- Plan: OBLIGATORIO · PROHIBIDO · OPCIONAL · NO_REQUERIDO (el servidor admite plan o no en los dos últimos; cambia la pantalla).
  plan_regla                text not null check (plan_regla in ('OBLIGATORIO', 'PROHIBIDO', 'OPCIONAL', 'NO_REQUERIDO')),
  -- Cliente o centro (el plan ya los trae): OBLIGATORIO · NO_REQUERIDO · SEGUN_ACTUACION (hoy como NO_REQUERIDO: la actuación aún no existe).
  destino_regla             text not null check (destino_regla in ('OBLIGATORIO', 'NO_REQUERIDO', 'SEGUN_ACTUACION')),
  donde_por_defecto         text check (donde_por_defecto in ('TALLER', 'CENTRO')),  -- para el trabajo sin plan; vacío = hay que decirlo
  solo_oficina              boolean not null,                                    -- quién lo abre: solo oficina y administración
  alta_habilitada           boolean not null default false,                      -- ¿se puede abrir hoy?
  alta_sin_plan_habilitada  boolean not null default false,                      -- ¿se puede abrir hoy SIN plan? (solo importa con plan opcional)
  motivo_pendiente          text,                                                -- qué falta, si algo de lo anterior está cerrado
  check (alta_habilitada = false or alta_sin_plan_habilitada or plan_regla in ('OBLIGATORIO', 'PROHIBIDO') or motivo_pendiente is not null),
  check (alta_habilitada or nullif(btrim(motivo_pendiente), '') is not null),
  check (plan_regla <> 'PROHIBIDO' or alta_sin_plan_habilitada = false)
);
comment on table public.tipos_trabajo is 'Catálogo de tipos de trabajo (13): código estable, reglas de plan y de cliente/centro y qué se puede abrir hoy. Añadir un tipo es añadir una fila.';
alter table public.tipos_trabajo enable row level security;
create policy oficina_lee on public.tipos_trabajo for select to authenticated using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.tipos_trabajo for select to authenticated using ((select public.fn_es_tecnico()));
revoke all on public.tipos_trabajo from public, anon, authenticated;
grant select on public.tipos_trabajo to authenticated;
grant all on public.tipos_trabajo to service_role;

insert into public.tipos_trabajo
  (tipo, codigo, nombre, grupo, orden, plan_regla, destino_regla, donde_por_defecto, solo_oficina, alta_habilitada, alta_sin_plan_habilitada, motivo_pendiente) values
  ('MANTENIMIENTO', 'MTO', 'Mantenimiento',          'Mantenimiento',                  1, 'OBLIGATORIO',  'OBLIGATORIO',  null,     false, true,  false, null),
  ('MTP', 'MTP', 'Mantenimiento puntual',            'Mantenimiento',                  2, 'PROHIBIDO',    'OBLIGATORIO',  null,     true,  false, false, 'Pendiente: cierre sin servicio, pedidos sin plan, tarifas (MTP) y equipos sin plan'),
  ('INC', 'INC', 'Incidencia',                       'Servicio técnico',               3, 'OPCIONAL',     'OBLIGATORIO',  null,     true,  false, false, 'Pendiente: identidad única con el aviso (#392), cierre sin servicio y qué cuenta para el vencimiento'),
  ('DIA', 'DIA', 'Diagnóstico',                      'Servicio técnico',               4, 'OPCIONAL',     'OBLIGATORIO',  null,     true,  false, false, 'Pendiente: transiciones INC→DIA→PRE→REP en el mismo T y cierre sin servicio'),
  ('REPARACION', 'REP', 'Reparación',                'Servicio técnico',               5, 'OPCIONAL',     'OBLIGATORIO',  null,     false, true,  false, 'Sin plan pendiente: cierre sin servicio, pedidos con T-xxxxx y equipos sin plan'),
  ('REM', 'REM', 'Asistencia remota',                'Servicio técnico',               6, 'NO_REQUERIDO', 'OBLIGATORIO',  null,     true,  false, false, 'Pendiente: canales, estado «pendiente», permisos y tarifas (REM)'),
  ('PRE', 'PRE', 'Presupuesto',                      'Presupuestos y estudios',        7, 'OPCIONAL',     'OBLIGATORIO',  null,     true,  false, false, 'Pendiente: alcance de la excepción, estado y versiones del presupuesto, pedidos sin plan'),
  ('EST', 'EST', 'Estudio técnico',                  'Presupuestos y estudios',        8, 'OPCIONAL',     'OBLIGATORIO',  null,     true,  false, false, 'Pendiente: confirmar que va sin técnico asignado (hoy se asigna uno por defecto) y cierre sin servicio'),
  ('INS', 'INS', 'Instalación',                      'Instalaciones',                  9, 'OPCIONAL',     'OBLIGATORIO',  null,     true,  false, false, 'Pendiente: cierre sin servicio, equipos nuevos y pedidos'),
  ('DES', 'DES', 'Desinstalación',                   'Instalaciones',                 10, 'OPCIONAL',     'OBLIGATORIO',  null,     true,  false, false, 'Pendiente: cierre sin servicio, retirada de equipos y su baja en el plan'),
  ('FAB', 'FAB', 'Fabricación',                      'Producción y trabajos internos',11, 'PROHIBIDO',    'NO_REQUERIDO', 'TALLER', true,  false, false, 'Pendiente: mínimos de FAB y cierre sin servicio'),
  ('ALQ', 'ALQ', 'Alquiler y cesión',                'Producción y trabajos internos',12, 'NO_REQUERIDO', 'SEGUN_ACTUACION', null, true,  false, false, 'Pendiente: reglas de ALQ y la actuación que decide si lleva cliente'),
  ('INT', 'INT', 'Trabajo interno',                  'Producción y trabajos internos',13, 'PROHIBIDO',    'NO_REQUERIDO', 'TALLER', true,  false, false, 'Pendiente: mínimos de INT y cierre sin servicio');

-- 2. trabajos.tipo apunta al catálogo (los trabajos de hoy son todos MANTENIMIENTO o REPARACION, que están en él).
alter table public.trabajos drop constraint trabajos_tipo_check;
alter table public.trabajos add constraint trabajos_tipo_fkey foreign key (tipo) references public.tipos_trabajo (tipo);

-- 3. Trabajo sin plan: plan_id vacío, con cliente_id o centro_id propios (uno solo; con plan salen del plan: una sola fuente).
alter table public.trabajos alter column plan_id drop not null;
alter table public.trabajos add column cliente_id bigint references public.clientes (id);
alter table public.trabajos add column centro_id  bigint references public.centros (id);
alter table public.trabajos add constraint trabajos_destino_coherente check (
  (plan_id is null or (cliente_id is null and centro_id is null))
  and (cliente_id is null or centro_id is null));
create index trabajos_cliente_id_idx on public.trabajos (cliente_id);
create index trabajos_centro_id_idx on public.trabajos (centro_id);
-- «Un abierto por plan y tipo» (trabajos_uno_abierto_idx) no cambia: sin plan no hay clave y los vacíos no coinciden. Si los tipos nuevos
-- con plan admiten varios abiertos es una decisión pendiente (se dejan como hoy: uno).

-- 4. Reglas del catálogo, en un solo sitio: las usan el disparador y fn_trabajo_abrir.
create function public.fn_trabajo_reglas_tipo(p_tipo text, p_plan_id text, p_cliente_id bigint, p_centro_id bigint)
returns public.tipos_trabajo language plpgsql stable security definer set search_path = '' as $$
declare v_t public.tipos_trabajo;
begin
  select * into v_t from public.tipos_trabajo where tipo = p_tipo or codigo = p_tipo order by (tipo = p_tipo) desc limit 1;
  if not found then raise exception 'Tipo de trabajo no válido: %', coalesce(p_tipo, '(vacío)'); end if;
  if v_t.plan_regla = 'OBLIGATORIO' and p_plan_id is null then
    raise exception '% (%) exige un plan', v_t.nombre, v_t.codigo;
  end if;
  if v_t.plan_regla = 'PROHIBIDO' and p_plan_id is not null then
    raise exception '% (%) no lleva plan', v_t.nombre, v_t.codigo;
  end if;
  if p_plan_id is not null and (p_cliente_id is not null or p_centro_id is not null) then
    raise exception 'Un trabajo con plan no lleva cliente ni centro: salen del plan';
  end if;
  if p_cliente_id is not null and p_centro_id is not null then
    raise exception 'Indica el cliente o el centro, no los dos (el centro ya dice el cliente)';
  end if;
  if p_plan_id is null and v_t.destino_regla = 'OBLIGATORIO' and p_cliente_id is null and p_centro_id is null then
    raise exception '% (%) sin plan necesita el cliente o el centro', v_t.nombre, v_t.codigo;
  end if;
  return v_t;
end $$;

-- ¿Se puede abrir hoy así? Devuelve el motivo en español, o vacío si se puede.
create function public.fn_trabajo_alta_motivo(p_t public.tipos_trabajo, p_plan_id text)
returns text language sql immutable set search_path = '' as $$
  select case
    when not p_t.alta_habilitada then 'El tipo ' || p_t.nombre || ' (' || p_t.codigo || ') aún no se puede abrir: ' || p_t.motivo_pendiente
    when p_plan_id is null and p_t.plan_regla in ('OPCIONAL', 'NO_REQUERIDO') and not p_t.alta_sin_plan_habilitada
      then 'El tipo ' || p_t.nombre || ' (' || p_t.codigo || ') aún no se puede abrir sin plan: ' || p_t.motivo_pendiente
  end $$;

create function public.fn_trabajo_validar_tipo() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_t public.tipos_trabajo; v_motivo text;
begin
  if tg_op = 'UPDATE' then
    if new.tipo is distinct from old.tipo then
      raise exception 'Cambiar el tipo de un trabajo que ya existe está pendiente de decisión (transiciones del catálogo)';
    end if;
    if new.plan_id is not distinct from old.plan_id and new.cliente_id is not distinct from old.cliente_id
       and new.centro_id is not distinct from old.centro_id then
      return new;
    end if;
    perform public.fn_trabajo_reglas_tipo(new.tipo, new.plan_id, new.cliente_id, new.centro_id);
    return new;
  end if;
  v_t := public.fn_trabajo_reglas_tipo(new.tipo, new.plan_id, new.cliente_id, new.centro_id);
  v_motivo := public.fn_trabajo_alta_motivo(v_t, new.plan_id);
  if v_motivo is not null then raise exception '%', v_motivo; end if;
  return new;
end $$;
create trigger validar_tipo before insert or update of tipo, plan_id, cliente_id, centro_id on public.trabajos
  for each row execute function public.fn_trabajo_validar_tipo();

-- 5. fn_trabajo_abrir guiada por el catálogo. Sustituye la firma de 9 argumentos por la de 12 (los tres nuevos con valor por defecto):
--    las llamadas de siempre (fn_aviso_registrar, fn_pedidos_preparar, fn_movil_ejecutar y la app) siguen valiendo tal cual.
drop function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text);
create function public.fn_trabajo_abrir(p_clave uuid, p_plan_id text, p_tipo text, p_nivel_detalle text, p_cantidad integer DEFAULT NULL::integer, p_descripcion text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_centro_id bigint DEFAULT NULL::bigint, p_cliente_id bigint DEFAULT NULL::bigint, p_donde_se_hace text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev   text;
  v_centro bigint;
  v_falta  bigint;
  v_id     bigint;
  v_donde  text;
  v_n      integer := coalesce(cardinality(p_equipos), 0);
  v_total  integer;
  v_quien  record;
  v_t      public.tipos_trabajo;
  v_motivo text;
  v_cliente_destino bigint;
  v_centro_destino  bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  -- Catálogo: el tipo existe (por su valor guardado o por su código), las reglas de plan y de cliente/centro se cumplen y se puede abrir hoy.
  v_t := public.fn_trabajo_reglas_tipo(p_tipo, p_plan_id, p_cliente_id, p_centro_id);
  v_motivo := public.fn_trabajo_alta_motivo(v_t, p_plan_id);
  if v_motivo is not null then raise exception '%', v_motivo; end if;
  -- Quién lo abre: lo de siempre (MTO y REP con plan) queda como estaba, también para la cola del móvil; lo demás es de oficina y administración.
  if v_t.solo_oficina or p_plan_id is null then
    select * into v_quien from public.fn_autor_rol(p_autor);
    if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion') then
      raise exception 'Solo oficina y administración abren este tipo de trabajo o un trabajo sin plan';
    end if;
  end if;

  if p_plan_id is not null then
    select p.donde_se_hace, p.centro_id into v_donde, v_centro from public.planes p where p.id = p_plan_id;
    if not found then
      raise exception 'El plan % no existe', p_plan_id;
    end if;
  else
    v_donde := coalesce(p_donde_se_hace, v_t.donde_por_defecto);
    if v_donde is null or v_donde not in ('TALLER', 'CENTRO') then
      raise exception 'Indica dónde se hace el trabajo: TALLER o CENTRO';
    end if;
    if p_centro_id is not null then
      perform 1 from public.centros c where c.id = p_centro_id;
      if not found then raise exception 'El centro % no existe', p_centro_id; end if;
    elsif p_cliente_id is not null then
      perform 1 from public.clientes c where c.id = p_cliente_id;
      if not found then raise exception 'El cliente % no existe', p_cliente_id; end if;
    end if;
    v_centro := p_centro_id;
    v_centro_destino := p_centro_id;
    v_cliente_destino := p_cliente_id;
    if p_centro_id is null and v_n > 0 then
      raise exception 'Un trabajo sin plan ni centro no lleva equipos identificados';
    end if;
  end if;

  -- SEG: la lista de equipos tiene que ser de una sola dimensión (P2-1 del revisor sobre #434): '{{1,2}}' ya se rechazaba,
  -- pero con el error genérico de Postgres sobre arrays multidimensionales (solo por llamada RPC directa).
  if array_ndims(p_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;

  -- SEG: un hueco vacío (NULL) en la lista de equipos se rechaza con su propio mensaje (P2-1 del revisor sobre #425):
  -- con #421 se rechazaba; con #425 se colaba y creaba una fila sin equipo.
  if array_position(p_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;

  -- SEG: un equipo que no existe tiene su propio mensaje (seguimiento de #421).
  select x.equipo_id into v_falta from unnest(p_equipos) as x(equipo_id)
   where x.equipo_id is not null and not exists (select 1 from public.equipos q where q.id = x.equipo_id)
   limit 1;
  if v_falta is not null then
    raise exception 'El equipo % no existe', v_falta;
  end if;

  -- SEG: cada equipo identificado tiene que ser del centro del plan o estar en el plan (sin baja). Todos los roles.
  if exists (
       select 1 from unnest(p_equipos) as x(equipo_id)
         join public.equipos q on q.id = x.equipo_id
        where (q.centro_id is distinct from v_centro
               and not exists (select 1 from public.plan_equipos pe
                                where pe.plan_id = p_plan_id and pe.equipo_id = x.equipo_id and pe.baja_en is null))) then
    raise exception 'Hay equipos que no son del centro del plan %', p_plan_id;
  end if;
  if p_nivel_detalle in ('CANTIDAD', 'MIXTO') and p_cantidad is null then
    raise exception 'El nivel % necesita la cantidad prevista', p_nivel_detalle;
  end if;
  if p_cantidad is not null and v_n > p_cantidad then
    raise exception 'Hay % equipos identificados y la cantidad prevista es %', v_n, p_cantidad;
  end if;

  -- Alcance: la cantidad prevista; si solo hay identificados, su número; sin cantidad, null.
  v_total := coalesce(p_cantidad, nullif(v_n, 0));

  insert into public.trabajos (plan_id, tipo, donde_se_hace, centro_id, cliente_id)
  values (p_plan_id, v_t.tipo, v_donde, v_centro_destino, v_cliente_destino)
  returning id into v_id;

  insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, descripcion, autor)
  values (v_id, 'INICIAL', p_nivel_detalle, v_total, p_descripcion, p_autor);

  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
  select v_id, e, 1, p_autor from unnest(p_equipos) as e;

  if p_cantidad is not null and p_cantidad > v_n then
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
    values (v_id, null, p_cantidad - v_n, p_autor);
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_abrir', 'trabajos', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'tipo', v_t.tipo, 'codigo', v_t.codigo, 'nivel_detalle', p_nivel_detalle,
                       'cantidad', v_total, 'identificados', v_n)
      || case when p_plan_id is null
              then jsonb_build_object('centro_id', v_centro_destino, 'cliente_id', v_cliente_destino, 'donde_se_hace', v_donde)
              else '{}'::jsonb end,
    p_origen, p_autor);
  return v_id;
end $function$;
revoke all on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint, bigint, text) from public, anon;
grant execute on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint, bigint, text) to authenticated, service_role;

revoke all on function public.fn_trabajo_reglas_tipo(text, text, bigint, bigint) from public, anon, authenticated;
revoke all on function public.fn_trabajo_alta_motivo(public.tipos_trabajo, text) from public, anon, authenticated;
revoke all on function public.fn_trabajo_validar_tipo() from public, anon, authenticated;
