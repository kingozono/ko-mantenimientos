-- SAT-KO · Baja de equipos con motivo, salida de sus planes y vuelta al alta (petición de administración del 21/12/2026).
--
-- Por qué: algunos equipos que llegan de una desinstalación están tan mal que se reciclan. Primero se dan de alta
-- (identificándolos) y después de baja. Hasta ahora solo existía la baja «simple» de Datos › Equipos (activo = false,
-- `baja_en` automático por `fn_dato_baja`), sin motivo y sin sacar el equipo de sus planes.
--
-- Decisiones de administración (21/12/2026):
--   1. Motivos (R6, catálogo en la base): Reciclaje / achatarrado · Vendido o devuelto al cliente · Perdido o robado ·
--      Otro (con nota obligatoria).
--   2. Dan de baja Oficina y Administración. El técnico, no.
--   3. Al darlo de baja sale de sus planes (`plan_equipos.baja_en`; la fecha y el motivo quedan en el evento). Antes, la
--      pantalla pide confirmación diciendo de qué planes sale. Con trabajo pendiente sobre el equipo, NO se deja hasta
--      cerrarlo o entregarlo.
--   4. Volver a darlo de alta (deshacer la baja): solo Administración, con motivo obligatorio. Vuelve a activo y queda en
--      eventos. NO vuelve a meterlo en los planes: eso se hace a mano.
--
-- REGLA DEL TRABAJO PENDIENTE (incluido el caso de la desinstalación), en `fn_equipo_baja_bloqueos`:
--   Bloquea la baja toda fila VIGENTE (no anulada) de `trabajo_equipos` con ESTE equipo identificado (`equipo_id`) en un
--   trabajo ABIERTO, cuya situación no sea ENTREGADO, SALVO que el trabajo sea una desinstalación (DES) y el equipo ya
--   esté bajo nuestra custodia (RECOGIDO, EN_TALLER, PARCIAL o TERMINADO).
--     · Mantenimiento, reparación, incidencia, instalación… abiertos con el equipo sin entregar: BLOQUEA (hay trabajo
--       pendiente sobre el equipo; además, terminar ese trabajo con el equipo de baja fallaría).
--     · Fila ENTREGADO en un trabajo aún abierto: no bloquea (lo de ese equipo ya está hecho).
--     · Trabajo CERRADO o ANULADO, o fila anulada: no bloquea.
--     · DES abierta con el equipo EN_CLIENTE: BLOQUEA. Sigue instalado: lo da de baja la propia desinstalación al
--       terminarla (`fn_trabajo_terminar`, que además lo saca de sus planes y rehúsa un equipo que ya esté de baja).
--       Después, aquí se le pone el motivo (ver «completar», abajo).
--     · DES abierta con el equipo RECOGIDO, EN_TALLER, PARCIAL o TERMINADO: NO bloquea. Es el caso real del 21/12:
--       equipos retirados que han llegado al taller o al almacén y se van a reciclar. Lo que bloquea es un trabajo de
--       mantenimiento o reparación pendiente sobre el equipo, no que el equipo esté bajo nuestra custodia tras retirarlo.
--     · El equipo que salió en una sustitución o un intercambio (`retirado_equipo_id`) no tiene trabajo pendiente por
--       eso: no bloquea.
--   Y al terminar esa DES, esos equipos cuentan como resueltos: no hay que entregarlos (sección 7).
--   Desinstalación ya terminada por cantidad (equipos sin identificar) y equipos que llegan después: se dan de alta en
--   Datos › Equipos y se dan de baja aquí, sin trabajo abierto que lo impida.
--
-- COMPLETAR UNA BAJA ANTERIOR: un equipo que ya está inactivo SIN motivo (lo dio de baja una desinstalación al
-- terminarse, o la baja simple de Datos › Equipos) admite `fn_equipo_baja`: se anota el motivo, la nota y quién, se
-- conserva su `baja_en` original y se le saca de los planes que aún tuviera. Uno que ya tiene motivo: «ya está de baja».
--
-- Qué añade:
--   · `motivos_baja_equipo` (catálogo R6, solo lectura para usuarios con sesión).
--   · `equipos.baja_motivo`, `equipos.baja_nota`, `equipos.baja_por` (`baja_en` ya existía; `baja_por` no). Un equipo
--     activo no tiene datos de baja: al volver a activo se limpian solos (disparador `equipos_baja_limpiar`), también
--     si Administración lo reactiva desde Datos › Equipos (fn_dato_editar). El historial queda en `eventos`.
--   · `fn_equipo_baja_bloqueos` (interna), `fn_equipo_baja_comprobar` (lectura para la pantalla: planes de los que sale y
--     trabajos que lo impiden), `fn_equipo_baja` y `fn_equipo_alta_de_nuevo`, con el patrón de siempre: idempotencia por
--     clave (`fn_dato_reintento`), `fn_autor_rol`, evento con `fn_evento_registrar`, security definer, search_path
--     vacío, revoke y grant a authenticated.
--   · (P1-1 del dictamen sobre b2a5156) `fn_trabajo_terminar`: una DES se termina aunque sus equipos retirados se hayan
--     dado de baja en el taller («los dados de baja cuentan como resueltos», administración, 21/12). Ver sección 7.
--   · (P1-2, R7 aprobado por administración el 21/12) `fn_dato_editar` y `fn_dato_columnas`: el «activo» de un equipo ya no
--     se cambia por la edición genérica de Datos; solo con «Dar de baja» y «Volver a dar de alta». Ver sección 8.
--   No toca `fn_dato_baja` ni las vistas: la baja deja `activo = false` como hasta ahora y `fn_dato_baja` sigue poniendo
--   `baja_en`.
--
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261221120000_baja_equipos.sql (ensayo: ensayo_vuelta_20261221120000.sql).

-- ---------------------------------------------------------------------------
-- 1. Catálogo de motivos de baja
-- ---------------------------------------------------------------------------
create table public.motivos_baja_equipo (
  codigo     text primary key check (codigo ~ '^[A-Z_]+$'),
  nombre     text not null,
  exige_nota boolean not null default false,
  orden      smallint not null unique,
  activo     boolean not null default true
);
comment on table public.motivos_baja_equipo is 'Motivos para dar de baja un equipo (R6). «Otro» exige nota.';
insert into public.motivos_baja_equipo (codigo, nombre, exige_nota, orden) values
  ('RECICLAJE', 'Reciclaje / achatarrado', false, 1),
  ('VENDIDO_DEVUELTO', 'Vendido o devuelto al cliente', false, 2),
  ('PERDIDO_ROBADO', 'Perdido o robado', false, 3),
  ('OTRO', 'Otro', true, 4);
alter table public.motivos_baja_equipo enable row level security;
revoke all on public.motivos_baja_equipo from public, anon, authenticated;
grant select on public.motivos_baja_equipo to authenticated;
create policy todos_leen on public.motivos_baja_equipo for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 2. Datos de la baja en el equipo
-- ---------------------------------------------------------------------------
alter table public.equipos
  add column baja_motivo text references public.motivos_baja_equipo (codigo),
  add column baja_nota   text,
  add column baja_por    uuid references public.usuarios (id);
comment on column public.equipos.baja_motivo is 'Motivo de la baja (catálogo). Vacío: activo, o baja anterior sin motivo (desinstalación o Datos).';
comment on column public.equipos.baja_nota is 'Nota de la baja (obligatoria con el motivo «Otro»).';
comment on column public.equipos.baja_por is 'Quién lo dio de baja con motivo.';
create index equipos_baja_por_idx on public.equipos (baja_por) where baja_por is not null;
create index equipos_baja_motivo_idx on public.equipos (baja_motivo) where baja_motivo is not null;
alter table public.equipos add constraint equipos_baja_datos check (
  (not activo or (baja_motivo is null and baja_nota is null and baja_por is null))
  and (baja_motivo is not null or (baja_nota is null and baja_por is null))
);

-- Al volver a activo (por fn_equipo_alta_de_nuevo o por Datos › Equipos), los datos de la baja se limpian: el historial
-- queda en eventos. No cambia `fn_dato_baja`, que sigue llevando `baja_en`.
create function public.fn_equipo_baja_limpiar()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.activo and not old.activo then
    new.baja_motivo := null; new.baja_nota := null; new.baja_por := null;
  end if;
  return new;
end $$;
revoke all on function public.fn_equipo_baja_limpiar() from public, anon, authenticated;
create trigger equipos_baja_limpiar before update of activo on public.equipos
  for each row execute function public.fn_equipo_baja_limpiar();

-- ---------------------------------------------------------------------------
-- 3. La regla: qué trabajo pendiente impide la baja (ver la cabecera). Interna.
-- ---------------------------------------------------------------------------
create function public.fn_equipo_baja_bloqueos(p_equipo_id bigint)
returns table (trabajo_id bigint, tipo text, codigo_tipo text, situacion text)
language sql stable set search_path = '' as $$
  select t.id, t.tipo, tt.codigo, te.situacion
  from public.trabajo_equipos te
  join public.trabajos t on t.id = te.trabajo_id
  left join public.trabajo_tipos tt on tt.tipo_valor = t.tipo
  where te.equipo_id = p_equipo_id and not te.anulado
    and t.estado = 'ABIERTO'
    and te.situacion <> 'ENTREGADO'
    and not (tt.codigo is not distinct from 'DES' and te.situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL', 'TERMINADO'))
  order by t.id;
$$;
revoke all on function public.fn_equipo_baja_bloqueos(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Lo que la pantalla enseña antes de confirmar: planes de los que sale y trabajos que lo impiden
-- ---------------------------------------------------------------------------
create function public.fn_equipo_baja_comprobar(p_equipo_id bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_quien record; e public.equipos;
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración dan de baja un equipo';
  end if;
  select * into e from public.equipos where id = p_equipo_id;
  if not found then raise exception 'El equipo no existe'; end if;
  return jsonb_build_object(
    'activo', e.activo,
    'baja_motivo', e.baja_motivo,
    'planes', coalesce((select jsonb_agg(jsonb_build_object('plan_id', pe.plan_id, 'alta_en', pe.alta_en) order by pe.plan_id)
                        from public.plan_equipos pe where pe.equipo_id = e.id and pe.baja_en is null), '[]'),
    'bloqueos', coalesce((select jsonb_agg(jsonb_build_object('trabajo_id', b.trabajo_id, 'tipo', b.tipo, 'codigo_tipo', b.codigo_tipo,
                                                              'situacion', b.situacion) order by b.trabajo_id)
                          from public.fn_equipo_baja_bloqueos(e.id) b), '[]'));
end $$;
comment on function public.fn_equipo_baja_comprobar(bigint) is
  'Antes de dar de baja un equipo: si está activo, de qué planes saldría y qué trabajos pendientes lo impiden.';
revoke all on function public.fn_equipo_baja_comprobar(bigint) from public, anon;
grant execute on function public.fn_equipo_baja_comprobar(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Dar de baja
-- ---------------------------------------------------------------------------
create function public.fn_equipo_baja(p_clave uuid, p_equipo_id bigint, p_motivo text, p_nota text default null,
                                      p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; e public.equipos; m public.motivos_baja_equipo; b record;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_planes jsonb; v_completa boolean;
  v_huella text := md5(jsonb_build_array('equipo_baja', p_equipo_id, p_motivo, nullif(btrim(coalesce(p_nota, '')), ''))::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'equipo_baja', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración dan de baja un equipo';
  end if;
  select * into m from public.motivos_baja_equipo where codigo = p_motivo and activo;
  if not found then raise exception 'Elige el motivo de la baja'; end if;
  if m.exige_nota and v_nota is null then
    raise exception 'Con el motivo «%» hay que escribir una nota', m.nombre;
  end if;
  select * into e from public.equipos where id = p_equipo_id for update;
  if not found then raise exception 'El equipo no existe'; end if;

  v_completa := not e.activo;
  if v_completa and e.baja_motivo is not null then
    raise exception 'El equipo ya está de baja';
  end if;
  if not v_completa then
    select * into b from public.fn_equipo_baja_bloqueos(e.id) limit 1;
    if found then
      if b.codigo_tipo = 'DES' then
        raise exception 'El equipo sigue instalado según la desinstalación T-%: termínala (lo da de baja) y después indica aquí el motivo',
          lpad(b.trabajo_id::text, 5, '0');
      end if;
      raise exception 'El equipo tiene trabajo pendiente en T-% (%): ciérralo o entrégalo antes de darlo de baja',
        lpad(b.trabajo_id::text, 5, '0'), coalesce((select tt.nombre from public.trabajo_tipos tt where tt.tipo_valor = b.tipo), b.tipo);
    end if;
  end if;

  update public.equipos
     set activo = false, baja_motivo = m.codigo, baja_nota = v_nota, baja_por = v_quien.autor
   where id = e.id;

  -- Sale de sus planes (los vínculos no se borran: se les pone fecha de baja).
  with fuera as (
    update public.plan_equipos pe set baja_en = greatest(pe.alta_en, v_hoy)
     where pe.equipo_id = e.id and pe.baja_en is null
    returning pe.plan_id
  )
  select coalesce(jsonb_agg(plan_id order by plan_id), '[]') into v_planes from fuera;

  perform public.fn_evento_registrar(p_clave, 'equipo_baja', 'equipos', e.id::text,
    jsonb_build_object('motivo', m.codigo, 'motivo_nombre', m.nombre, 'nota', v_nota, 'fecha', v_hoy, 'planes', v_planes,
                       'completa_baja_anterior', v_completa,
                       'baja_en_anterior', case when v_completa then e.baja_en end,
                       'peticion', v_huella), p_origen, v_quien.autor);
  return e.id;
end $$;
comment on function public.fn_equipo_baja(uuid, bigint, text, text, uuid, text) is
  'Da de baja un equipo con motivo y lo saca de sus planes (oficina y administración). Rehúsa con trabajo pendiente (ver fn_equipo_baja_bloqueos).';
revoke all on function public.fn_equipo_baja(uuid, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_equipo_baja(uuid, bigint, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Volver a dar de alta (deshacer la baja): solo administración, con motivo
-- ---------------------------------------------------------------------------
create function public.fn_equipo_alta_de_nuevo(p_clave uuid, p_equipo_id bigint, p_motivo text,
                                               p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; e public.equipos;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_huella text := md5(jsonb_build_array('equipo_alta_de_nuevo', p_equipo_id, nullif(btrim(coalesce(p_motivo, '')), ''))::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'equipo_alta_de_nuevo', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración vuelve a dar de alta un equipo';
  end if;
  if v_motivo is null then raise exception 'Explica por qué se vuelve a dar de alta'; end if;
  select * into e from public.equipos where id = p_equipo_id for update;
  if not found then raise exception 'El equipo no existe'; end if;
  if e.activo then raise exception 'El equipo no está de baja'; end if;
  if e.sustituido_por is not null then
    raise exception 'Este equipo fue sustituido por otro: no se vuelve a dar de alta';
  end if;

  update public.equipos set activo = true where id = e.id;   -- equipos_baja_limpiar quita motivo, nota y quién

  perform public.fn_evento_registrar(p_clave, 'equipo_alta_de_nuevo', 'equipos', e.id::text,
    jsonb_build_object('motivo', v_motivo,
                       'baja_anterior', jsonb_build_object('motivo', e.baja_motivo, 'nota', e.baja_nota, 'baja_en', e.baja_en,
                                                           'baja_por', e.baja_por),
                       'peticion', v_huella), p_origen, v_quien.autor);
  return e.id;
end $$;
comment on function public.fn_equipo_alta_de_nuevo(uuid, bigint, text, uuid, text) is
  'Deshace la baja de un equipo (solo administración, con motivo). No lo vuelve a meter en sus planes: eso se hace a mano.';
revoke all on function public.fn_equipo_alta_de_nuevo(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_equipo_alta_de_nuevo(uuid, bigint, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Cierre de una desinstalación con equipos dados de baja (P1-1 del dictamen sobre b2a5156; decisión de
--    administración del 21/12: «los dados de baja cuentan como resueltos»)
-- ---------------------------------------------------------------------------
-- Parte de la definición de fn_trabajo_terminar en main (20261216100000_terminar_por_cantidad.sql), idéntica salvo lo
-- marcado «(21/12)». En una DES, las filas cuyo equipo ya está de baja con motivo:
--   · no se entregan ni bloquean el cierre («Quedan N equipos por entregar» no las cuenta);
--   · no hace falta indicarlas al terminar (si se indican, no se tocan: ya están de baja y fuera de sus planes);
--   · si TODOS los equipos identificados de la DES están así, se termina sin lista ni cantidad;
--   · quedan en trabajo_terminados.equipos y en el evento (`retirados_dados_de_baja`, con el motivo).
-- No hay entregas ficticias ni reactivaciones: la fila conserva su situación (custodia) y el equipo su identidad.
-- ATENCIÓN · PR #554 (20261221110000) también redefine fn_trabajo_terminar (custodia por `recibido_en`). Si #554 se
-- integra ANTES que esta, hay que rehacer esta sección partiendo de SU definición (añadiendo los mismos bloques «(21/12)»,
-- también el `and not (te.equipo_id ... any (v_de_baja))` en su guarda de cierre) y su vuelta atrás debe reponer la de #554.
create or replace function public.fn_trabajo_terminar(p_clave uuid, p_trabajo_id bigint, p_nota text DEFAULT NULL::text, p_resuelto text DEFAULT NULL::text, p_con_cargo boolean DEFAULT NULL::boolean, p_fecha date DEFAULT NULL::date, p_fecha_envio date DEFAULT NULL::date, p_resultado text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_equipos_nuevos jsonb DEFAULT NULL::jsonb, p_cantidad integer DEFAULT NULL::integer)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev    text;
  v_quien   record;
  v_t       public.trabajos;
  v_codigo  text;
  v_nota    text := nullif(btrim(p_nota), '');
  v_falta   bigint;
  v_cierra  boolean := true;
  v_equipos bigint[] := coalesce(p_equipos, '{}');
  v_nuevos  jsonb := p_equipos_nuevos;
  v_nuevo   jsonb;
  v_creados bigint[] := '{}';
  v_todos   bigint[];
  v_id      bigint;
  v_e       public.equipos;
  v_centro  bigint;
  v_plan    text;
  v_de_baja bigint[] := '{}';
  v_de_baja_info jsonb := '[]';
begin
  -- Cerrojo por clave y «usuario sin perfil activo»: fn_evento_existente. Un reintento devuelve el mismo trabajo.
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  -- Terminan los tres perfiles (decisión del administrador, 15/12 23:12). El técnico, solo los trabajos suyos o sin asignar.
  if v_quien.rol is null or v_quien.rol not in ('tecnico', 'oficina', 'administracion') then
    raise exception 'Tu perfil no termina trabajos';
  end if;

  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  if v_quien.rol = 'tecnico' and v_t.tecnico_id is not null and v_t.tecnico_id <> v_quien.autor then
    raise exception 'El trabajo % no es tuyo', p_trabajo_id;
  end if;
  if v_t.estado <> 'ABIERTO' then
    raise exception 'El trabajo % no está abierto (estado %)', p_trabajo_id, v_t.estado;
  end if;
  select tt.codigo into v_codigo from public.trabajo_tipos tt where tt.tipo_valor = v_t.tipo;

  -- Baja de equipos (decisión de administración del 21/12: «los dados de baja cuentan como resueltos»). En una DES, las
  -- filas cuyo equipo ya está de baja CON MOTIVO (fn_equipo_baja: cualquier motivo del catálogo) están resueltas: no hay
  -- que entregarlas, no bloquean el cierre y no hace falta volver a indicarlas. No se toca su situación (la custodia queda
  -- como estaba) ni se reactiva nada; quedan en trabajo_terminados.equipos y en el evento como «retirados_dados_de_baja».
  if v_codigo = 'DES' then
    select coalesce(array_agg(distinct te.equipo_id order by te.equipo_id), '{}'),
           coalesce(jsonb_agg(distinct jsonb_build_object('equipo_id', e.id, 'motivo', e.baja_motivo, 'motivo_nombre', m.nombre,
                                                          'situacion', te.situacion)), '[]')
      into v_de_baja, v_de_baja_info
      from public.trabajo_equipos te
      join public.equipos e on e.id = te.equipo_id
      left join public.motivos_baja_equipo m on m.codigo = e.baja_motivo
     where te.trabajo_id = p_trabajo_id and not te.anulado and not e.activo and e.baja_motivo is not null;
  end if;

  if array_ndims(v_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;
  if array_position(v_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;

  -- Equipos nuevos: [{modelo, numero_serie}, ...] (instalados, alquilados o fabricados que se quedan).
  if v_nuevos is not null and jsonb_typeof(v_nuevos) = 'null' then v_nuevos := null; end if;
  if v_nuevos is not null then
    if jsonb_typeof(v_nuevos) <> 'array' then
      raise exception 'Los equipos nuevos tienen que ser una lista';
    end if;
    for v_nuevo in select * from jsonb_array_elements(v_nuevos) loop
      if jsonb_typeof(v_nuevo) <> 'object' or nullif(btrim(v_nuevo ->> 'modelo'), '') is null
         or nullif(btrim(v_nuevo ->> 'numero_serie'), '') is null then
        raise exception 'Cada equipo nuevo necesita modelo y número de serie';
      end if;
    end loop;
  end if;
  -- BD-17: instalar o desinstalar POR CANTIDAD, sin identificar los equipos (decisión del administrador, 16/12 10:19: falta registrar el 99% del parque).
  if p_cantidad is not null then
    if v_codigo not in ('INS', 'DES') then
      raise exception 'La cantidad solo se indica al instalar o desinstalar';
    end if;
    if p_cantidad <= 0 then
      raise exception 'La cantidad tiene que ser mayor que cero';
    end if;
    if cardinality(v_equipos) + jsonb_array_length(coalesce(v_nuevos, '[]')) > 0 then
      raise exception 'O se indican los equipos o se indica la cantidad, no las dos cosas';
    end if;
  end if;
  if v_codigo not in ('INS', 'DES', 'ALQ', 'FAB') and (cardinality(v_equipos) > 0 or jsonb_array_length(coalesce(v_nuevos, '[]')) > 0) then
    raise exception 'Un trabajo de este tipo no lleva equipos al terminar';
  end if;
  if v_codigo = 'DES' and jsonb_array_length(coalesce(v_nuevos, '[]')) > 0 then
    raise exception 'En una desinstalación se retiran equipos que ya existen: no se dan de alta nuevos';
  end if;
  if v_codigo = 'FAB' and cardinality(v_equipos) > 0 then
    raise exception 'En una fabricación se dan de alta equipos nuevos (los que se quedan), no equipos que ya existen';
  end if;

  case v_codigo
    when 'INC', 'DIA', 'REM' then
      if v_nota is null then
        raise exception 'Falta la nota de cierre';
      end if;
      if p_resuelto is null or p_resuelto not in ('RESUELTO', 'PASA_A_OTRO') then
        raise exception 'Hay que indicar si está resuelto (RESUELTO) o pasa a otro trabajo (PASA_A_OTRO)';
      end if;
      -- Con o sin cargo lo marca solo la oficina (o administración), al terminar o después (fn_trabajo_remoto_cargo): decide si lleva pedido.
      if p_con_cargo is not null and (v_codigo <> 'REM' or v_quien.rol = 'tecnico') then
        raise exception 'Solo la oficina marca si la asistencia remota es con cargo';
      end if;
    when 'INS', 'DES' then
      if p_fecha is null then
        raise exception 'Falta la fecha de la %', case v_codigo when 'INS' then 'instalación' else 'desinstalación' end;
      end if;
      if cardinality(v_equipos) + jsonb_array_length(coalesce(v_nuevos, '[]')) = 0 then
        -- Sin lista: solo por cantidad, y solo si el trabajo no tiene ningún equipo identificado (si lo tiene, hay trazabilidad que registrar y
        -- aceptar una cantidad la tiraría).
        -- (21/12) Una DES cuyos equipos identificados están TODOS dados de baja con motivo se termina sin lista.
        if p_cantidad is null then
          if cardinality(v_de_baja) = 0 or exists (select 1 from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id
                                                     and te.equipo_id is not null and not te.anulado and not (te.equipo_id = any (v_de_baja))) then
            raise exception 'Faltan los equipos %', case v_codigo when 'INS' then 'instalados' else 'retirados' end;
          end if;
        elsif exists (select 1 from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id and te.equipo_id is not null and not te.anulado) then
          raise exception 'El trabajo tiene equipos identificados: hay que indicarlos al terminar, no solo la cantidad';
        end if;
      end if;
      select x into v_falta from unnest(v_equipos) x where not exists (select 1 from public.equipos q where q.id = x) limit 1;
      if v_falta is not null then
        raise exception 'El equipo % no existe', v_falta;
      end if;
    when 'PRE', 'EST' then
      if p_fecha_envio is null then
        raise exception 'Falta la fecha de envío';
      end if;
      if p_resultado is null or p_resultado not in ('ACEPTADO', 'RECHAZADO', 'PENDIENTE') then
        raise exception 'Hay que indicar el resultado: ACEPTADO, RECHAZADO o PENDIENTE';
      end if;
      -- Pendiente: se anotan los datos y el trabajo sigue abierto hasta que haya respuesta.
      v_cierra := p_resultado <> 'PENDIENTE';
    when 'FAB', 'ALQ', 'INT' then
      if v_nota is null then
        raise exception 'Falta la nota de cierre';
      end if;
      if v_codigo = 'ALQ' then
        select x into v_falta from unnest(v_equipos) x where not exists (select 1 from public.equipos q where q.id = x) limit 1;
        if v_falta is not null then
          raise exception 'El equipo % no existe', v_falta;
        end if;
      end if;
    else
      raise exception 'Un trabajo de tipo % no se termina aquí: se termina con su resultado y su cierre', coalesce(v_codigo, v_t.tipo);
  end case;

  -- R-067 P1-1 (corregido por R-059): no se cierra con equipos del trabajo que estén FÍSICAMENTE fuera del cliente o sin entregar, sea cual sea
  -- donde_se_hace (un trabajo sin plan nace en el taller y sus equipos pueden no haberse movido nunca):
  --   · RECOGIDO o EN_TALLER: siempre bloquea (el equipo ya salió del cliente).
  --   · TERMINADO o PARCIAL: bloquea si el trabajo es del taller (falta entregarlo).
  --   · EN_CLIENTE (nunca recogido) y ENTREGADO: no bloquean.
  -- Así un INC, DIA, REM… no deja un equipo recogido sin trabajo abierto, y un trabajo cuyos equipos nunca pasaron por el taller se termina sin inventar una recogida.
  if v_cierra then
    select coalesce(sum(te.cantidad), 0) into v_falta from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado
       and (te.situacion in ('RECOGIDO', 'EN_TALLER')
            or (te.situacion in ('PARCIAL', 'TERMINADO') and v_t.donde_se_hace = 'TALLER'))
       -- (21/12) En una DES, un equipo retirado y dado de baja con motivo no se entrega: está resuelto.
       and not (te.equipo_id is not null and te.equipo_id = any (v_de_baja));
    if v_falta > 0 then
      raise exception 'Quedan % equipos por entregar', v_falta;
    end if;
  end if;

  -- Equipos (decisión del administrador, 15/12 23:20).
  if v_codigo in ('INS', 'DES', 'ALQ', 'FAB') and (cardinality(v_equipos) > 0 or jsonb_array_length(coalesce(v_nuevos, '[]')) > 0) then
    v_centro := coalesce((select pl.centro_id from public.planes pl where pl.id = v_t.plan_id), v_t.centro_id);
    if v_codigo <> 'FAB' and v_centro is null then
      raise exception 'El trabajo % no tiene centro: no se pueden dar de alta ni de baja equipos', p_trabajo_id;
    end if;
    if v_codigo = 'DES' then
      -- BAJA en el centro y fuera de su plan.
      foreach v_id in array v_equipos loop
        -- (21/12) Ya retirado y dado de baja con motivo en esta DES: resuelto, no se toca.
        if v_id = any (v_de_baja) then continue; end if;
        select * into v_e from public.equipos q where q.id = v_id for update;
        if not v_e.activo then
          raise exception 'El equipo % ya está de baja', v_id;
        end if;
        if v_e.centro_id is distinct from v_centro then
          raise exception 'El equipo % no está en el centro del trabajo', v_id;
        end if;
        update public.equipos set activo = false where id = v_id;
        update public.plan_equipos pe set baja_en = greatest(pe.alta_en, p_fecha) where pe.equipo_id = v_id and pe.baja_en is null;
      end loop;
    else
      -- INS y ALQ: equipos que ya existen, al centro. (FAB: solo equipos nuevos.)
      foreach v_id in array v_equipos loop
        select * into v_e from public.equipos q where q.id = v_id for update;
        if not v_e.activo then
          raise exception 'El equipo % está de baja', v_id;
        end if;
        if v_e.centro_id is not null and v_e.centro_id <> v_centro then
          raise exception 'El equipo % está en otro centro', v_id;
        end if;
        update public.equipos set centro_id = v_centro, en_alquiler = (en_alquiler or v_codigo = 'ALQ') where id = v_id;
      end loop;
      -- Equipos nuevos: ALTA. En FAB, sin centro (propios, listos para instalar, alquilar o mantener).
      if v_nuevos is not null then
        for v_nuevo in select * from jsonb_array_elements(v_nuevos) loop
          insert into public.equipos (centro_id, modelo, numero_serie, alta_desde, en_alquiler)
          values (case when v_codigo = 'FAB' then null else v_centro end, btrim(v_nuevo ->> 'modelo'), btrim(v_nuevo ->> 'numero_serie'),
                  case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_codigo = 'ALQ')
          returning id into v_id;
          v_creados := v_creados || v_id;
        end loop;
      end if;
      -- INS: listos para su mantenimiento. Entran en el plan del trabajo o, sin plan, en el único plan activo del centro.
      -- Sin ninguno, se quedan en el centro y los recoge el plan que se cree desde esta instalación.
      if v_codigo = 'INS' then
        v_plan := v_t.plan_id;
        if v_plan is null then
          select case when count(*) = 1 then min(pl.id) end into v_plan from public.planes pl where pl.centro_id = v_centro and pl.activo;
        end if;
        if v_plan is not null then
          insert into public.plan_equipos (plan_id, equipo_id, alta_en)
          select v_plan, e, p_fecha from unnest(v_equipos || v_creados) e
          on conflict (plan_id, equipo_id) where baja_en is null do nothing;
        end if;
      end if;
    end if;
  end if;
  v_todos := v_equipos || v_creados || array(select x from unnest(v_de_baja) x where not (x = any (v_equipos)) order by x);

  insert into public.trabajo_terminados as x (trabajo_id, nota, resuelto, con_cargo, fecha, fecha_envio, resultado, equipos, cantidad_sin_identificar, creado_por)
  values (p_trabajo_id, v_nota,
          case when v_codigo in ('INC', 'DIA', 'REM') then p_resuelto end,
          case when v_codigo = 'REM' then p_con_cargo end,
          case when v_codigo in ('INS', 'DES') then p_fecha end,
          case when v_codigo in ('PRE', 'EST') then p_fecha_envio end,
          case when v_codigo in ('PRE', 'EST') then p_resultado end,
          case when v_codigo in ('INS', 'DES', 'ALQ', 'FAB') then v_todos else '{}' end,
          case when v_codigo in ('INS', 'DES') then p_cantidad end,
          v_quien.autor)
  on conflict (trabajo_id) do update
    set nota = coalesce(excluded.nota, x.nota), resuelto = excluded.resuelto, con_cargo = excluded.con_cargo, fecha = excluded.fecha,
        fecha_envio = excluded.fecha_envio, resultado = excluded.resultado, equipos = excluded.equipos, cantidad_sin_identificar = excluded.cantidad_sin_identificar, actualizado_en = now();

  if v_cierra then
    update public.trabajos set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor where id = p_trabajo_id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_terminar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('codigo_tipo', v_codigo, 'cerrado', v_cierra, 'nota', v_nota, 'resuelto', p_resuelto, 'con_cargo', p_con_cargo,
                       'resultado', p_resultado, 'fecha', p_fecha, 'fecha_envio', p_fecha_envio, 'equipos', to_jsonb(v_equipos), 'equipos_creados', to_jsonb(v_creados), 'cantidad', p_cantidad)
      || case when cardinality(v_de_baja) > 0 then jsonb_build_object('retirados_dados_de_baja', v_de_baja_info) else '{}'::jsonb end,
    p_origen, v_quien.autor);
  return p_trabajo_id;
end $function$;

-- ---------------------------------------------------------------------------
-- 8. La vía antigua deja de cambiar «activo» de un equipo (P1-2; R7, cambio de permiso aprobado expresamente por
--    administración el 21/12)
-- ---------------------------------------------------------------------------
-- El «activo» de un equipo solo cambia con fn_equipo_baja y fn_equipo_alta_de_nuevo. La edición genérica
-- (fn_dato_editar) lo rechaza con un mensaje que orienta, y fn_dato_columnas ya no lo ofrece en equipos (tampoco en el
-- alta: un equipo nace activo). Las bajas automáticas legítimas siguen igual porque no pasan por aquí:
--   · fn_trabajo_terminar al terminar una DES (sección 7);
--   · fn_equipo_revision_resolver al UNIR dos equipos duplicados (el origen queda de baja, sustituido por el destino).
-- Para clientes, centros, planes, modelos y zonas nada cambia. Copias de main salvo lo marcado.
create or replace function public.fn_dato_columnas(p_tabla text, p_alta boolean)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_tabla
    when 'clientes' then
      case when p_alta then array['codigo_erp'] else '{}' end
      || array['nombre', 'nombre_comercial', 'nif', 'notas', 'activo', 'tipo']
    when 'centros' then
      case when p_alta then array['cliente_id', 'numero'] else '{}' end
      || array['nombre', 'direccion', 'codigo_postal', 'poblacion', 'provincia', 'zona_codigo', 'zona_estado', 'ubicacion_equipos',
               'estado_direccion', 'contacto', 'telefono', 'email', 'activo', 'telefono_movil', 'horario', 'comentario_tecnico']
    when 'planes' then
      case when p_alta then array['id', 'centro_id'] else '{}' end
      || array['periodicidad_meses', 'nivel_periodicidad', 'situacion', 'reclama', 'validado', 'fecha_programada',
               'nivel_detalle', 'cantidad_prevista', 'descripcion_equipos', 'donde_se_hace', 'notas', 'activo', 'modalidad_sat']
    when 'equipos' then
      case when p_alta then array['centro_id'] else '{}' end
      || array['modelo', 'modelo_id', 'numero_serie', 'donde_se_mantiene', 'minutos_estimados']
    when 'modelos_equipos' then
      array['nombre', 'activo']
    when 'zonas' then
      case when p_alta then array['codigo'] else '{}' end
      || array['nombre', 'codigos_postales', 'activo']
    when 'plan_equipos' then
      case when p_alta then array['plan_id', 'equipo_id', 'alta_en'] else '{}' end
      || array['baja_en']
  end
$function$;

create or replace function public.fn_dato_editar(p_clave uuid, p_tabla text, p_registro text, p_cambios jsonb, p_antes jsonb, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev     text;
  v_quien    record;
  v_validas  text[] := public.fn_dato_columnas(p_tabla, false);
  v_clave    text := case p_tabla when 'zonas' then 'codigo' else 'id' end;
  v_cols     text[];
  v_cols_a   text[];
  v_actual   jsonb;
  v_antes    jsonb;
  v_nuevo    jsonb;
  v_cambian  text[];
  v_campos   jsonb;
  v_huella   text := md5(jsonb_build_array('dato_editar', p_tabla, p_registro, p_cambios, p_antes)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'dato_editar', v_huella);
  if v_prev is not null then
    return v_prev;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración cambia datos maestros';
  end if;
  if v_validas is null then
    raise exception 'No se pueden cambiar datos en %', coalesce(p_tabla, '?');
  end if;
  -- Baja de equipos (21/12, R7 aprobado por administración): el «activo» de un equipo solo cambia con «Dar de baja»
  -- (fn_equipo_baja) y «Volver a dar de alta» (fn_equipo_alta_de_nuevo), que exigen motivo y comprueban sus trabajos.
  if p_tabla = 'equipos' and jsonb_typeof(p_cambios) = 'object' and p_cambios ? 'activo' then
    raise exception 'Para dar de baja o de alta un equipo usa «Dar de baja» en su ficha';
  end if;
  if jsonb_typeof(p_cambios) is distinct from 'object' or jsonb_typeof(p_antes) is distinct from 'object' then
    raise exception 'Faltan los cambios o los valores anteriores';
  end if;
  select array_agg(k order by k) into v_cols from jsonb_object_keys(p_cambios) k;
  select array_agg(k order by k) into v_cols_a from jsonb_object_keys(p_antes) k;
  if v_cols is null or not v_cols <@ v_validas then
    raise exception 'Campos no permitidos en %: %', p_tabla,
      array_to_string(array(select unnest(coalesce(v_cols, '{}')) except select unnest(v_validas)), ', ');
  end if;
  if v_cols_a is distinct from v_cols then
    raise exception 'Hay que indicar el valor anterior de cada campo que se cambia';
  end if;

  execute format('select to_jsonb(t) from public.%I t where t.%I::text = $1 for update', p_tabla, v_clave)
    into v_actual using p_registro;
  if v_actual is null then
    raise exception 'No existe % en %', coalesce(p_registro, '?'), p_tabla;
  end if;

  -- Normaliza tipos (fechas, números, listas) pasando por el registro de la tabla
  execute format('select to_jsonb(jsonb_populate_record(null::public.%I, $1))', p_tabla)
    into v_antes using v_actual || p_antes;
  execute format('select to_jsonb(jsonb_populate_record(null::public.%I, $1))', p_tabla)
    into v_nuevo using v_actual || p_cambios;

  if exists (select 1 from unnest(v_cols) c where v_antes -> c is distinct from v_actual -> c) then
    raise exception 'Otra persona ha cambiado este dato desde que lo abriste: vuelve a cargarlo'
      using errcode = 'serialization_failure';
  end if;

  select array_agg(c order by c) into v_cambian from unnest(v_cols) c where v_nuevo -> c is distinct from v_actual -> c;
  if v_cambian is not null then
    -- Autor de la operación para los disparadores (corrección de dirección de #39), también
    -- cuando se llama sin sesión con p_autor (conector, tareas). Se limpia justo después.
    perform set_config('komto.autor_aplicado', coalesce(v_quien.autor::text, ''), true);
    execute format('update public.%I t set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1) r) '
                   'where t.%I::text = $2',
                   p_tabla, (select string_agg(format('%I', c), ', ') from unnest(v_cambian) c),
                   (select string_agg(format('r.%I', c), ', ') from unnest(v_cambian) c), p_tabla, v_clave)
      using v_nuevo, p_registro;
    perform set_config('komto.autor_aplicado', '', true);
  end if;

  select coalesce(jsonb_object_agg(c, jsonb_build_object('antes', v_actual -> c, 'despues', v_nuevo -> c)), '{}')
    into v_campos from unnest(coalesce(v_cambian, '{}')) c;
  perform public.fn_evento_registrar(
    p_clave, 'dato_editar', p_tabla, p_registro, jsonb_build_object('campos', v_campos, 'peticion', v_huella), p_origen, v_quien.autor);
  return p_registro;
end;
$function$;
