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
--   No toca `fn_dato_baja`, `fn_dato_editar`, `fn_trabajo_terminar` ni las vistas: la baja deja `activo = false` como
--   hasta ahora y `fn_dato_baja` sigue poniendo `baja_en`.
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
