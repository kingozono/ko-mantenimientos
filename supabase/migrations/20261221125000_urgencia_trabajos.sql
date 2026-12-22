-- SAT-KO · Urgencia de los trabajos (#540). Decisiones de administración del 20/12/2026:
-- 22/12/2026: renombrada de 20261221100000 a 20261221125000 para quedar detrás de las ya aplicadas (20261221110000, #554) y de la 20261221120000 (#576).
--   · 18:36 · tres niveles: Urgente, Alta y Normal (Normal por defecto).
--   · 18:36 · la marcan Administración y Oficina; el técnico la ve y no la cambia.
--   · 18:36 · caducidad OPCIONAL, «en contadas ocasiones»: sin fecha, la urgencia no caduca; con fecha, a partir del día
--             siguiente vuelve sola a Normal.
--   · 18:36 · aprobado expreso del administrador para lo que esta mejora necesite de permisos (R7). NO hace falta ninguno
--             nuevo: el técnico ya no puede escribir en `trabajos` (solo tiene «tecnico_lee») y Oficina y Administración
--             ya pueden (política «oficina_cambia»). Esta migración no toca ninguna política.
--
-- Qué añade:
--   1. Catálogo `trabajo_urgencias` (R6: las opciones salen de la base de datos): código, nombre, orden y peso.
--   2. `trabajos.urgencia` (por defecto NORMAL) y `trabajos.urgencia_hasta` (fecha opcional de caducidad).
--   3. `fn_urgencia_vigente`: la urgencia que vale HOY (con la fecha pasada, Normal). La usan las pantallas y las vistas
--      que lo necesiten; no cambia ningún dato al caducar.
--   4. `fn_trabajo_urgencia`: la forma de marcarla desde la app, con evento (quién, cuándo, antes y después) y reintento
--      seguro. Solo trabajos ABIERTOS.
--
-- No cambia nada de lo que ya existe: los trabajos actuales quedan en Normal y ninguna función ni vista existente se toca.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261221125000_urgencia_trabajos.sql.

-- ---------------------------------------------------------------------------
-- 1. Catálogo de urgencias
-- ---------------------------------------------------------------------------
create table public.trabajo_urgencias (
  codigo  text primary key check (codigo ~ '^[A-Z]+$'),
  nombre  text not null,
  orden   smallint not null unique,   -- 1 = la más urgente: así se ordenan las listas
  admite_caducidad boolean not null default true
);
comment on table public.trabajo_urgencias is 'Niveles de urgencia de un trabajo (#540). Orden 1 = el más urgente. NORMAL no caduca.';

insert into public.trabajo_urgencias (codigo, nombre, orden, admite_caducidad) values
  ('URGENTE', 'Urgente', 1, true),
  ('ALTA',    'Alta',    2, true),
  ('NORMAL',  'Normal',  3, false);

alter table public.trabajo_urgencias enable row level security;
revoke all on public.trabajo_urgencias from public, anon;
grant select on public.trabajo_urgencias to authenticated;
create policy todos_leen on public.trabajo_urgencias for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 2. Columnas del trabajo
-- ---------------------------------------------------------------------------
alter table public.trabajos
  add column urgencia text not null default 'NORMAL' references public.trabajo_urgencias (codigo),
  add column urgencia_hasta date,
  -- Normal no lleva fecha: no hay nada que caduque.
  add constraint trabajos_urgencia_hasta_check check (urgencia_hasta is null or urgencia <> 'NORMAL');
comment on column public.trabajos.urgencia is 'Urgencia marcada por Oficina o Administración (#540). La que vale hoy: fn_urgencia_vigente.';
comment on column public.trabajos.urgencia_hasta is 'Opcional. Último día en que vale la urgencia; desde el siguiente cuenta como Normal. Vacío: no caduca.';
create index trabajos_urgencia_idx on public.trabajos (urgencia) where urgencia <> 'NORMAL';

-- ---------------------------------------------------------------------------
-- 3. La urgencia que vale hoy
-- ---------------------------------------------------------------------------
create function public.fn_urgencia_vigente(p_urgencia text, p_hasta date)
returns text language sql stable security invoker set search_path = '' as $$
  select case when p_urgencia is null then 'NORMAL'
              when p_hasta is not null and p_hasta < (now() at time zone 'Europe/Madrid')::date then 'NORMAL'
              else p_urgencia end;
$$;
comment on function public.fn_urgencia_vigente(text, date) is 'Urgencia que vale hoy (hora de Madrid): con la fecha de caducidad pasada, NORMAL.';
revoke all on function public.fn_urgencia_vigente(text, date) from public, anon;
grant execute on function public.fn_urgencia_vigente(text, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Marcar la urgencia: Oficina y Administración, trabajos abiertos, con evento
-- ---------------------------------------------------------------------------
create function public.fn_trabajo_urgencia(p_clave uuid, p_trabajo_id bigint, p_urgencia text, p_hasta date default null,
                                           p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v public.trabajos; u public.trabajo_urgencias;
  v_huella text := md5(jsonb_build_array('trabajo_urgencia', p_trabajo_id, p_urgencia, p_hasta)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_urgencia', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración marcan la urgencia de un trabajo';
  end if;
  select * into u from public.trabajo_urgencias where codigo = p_urgencia;
  if not found then raise exception 'Urgencia desconocida'; end if;
  if p_hasta is not null and not u.admite_caducidad then raise exception 'La urgencia % no lleva fecha', u.nombre; end if;
  if p_hasta is not null and p_hasta < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'La fecha hasta la que vale la urgencia no puede estar pasada';
  end if;
  select * into v from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then raise exception 'El trabajo no existe'; end if;
  if v.estado <> 'ABIERTO' then raise exception 'Solo se marca la urgencia de trabajos abiertos'; end if;
  update public.trabajos set urgencia = p_urgencia, urgencia_hasta = p_hasta where id = v.id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_urgencia', 'trabajos', v.id::text,
    jsonb_build_object('trabajo_id', v.id,
      'antes', jsonb_build_object('urgencia', v.urgencia, 'hasta', v.urgencia_hasta),
      'despues', jsonb_build_object('urgencia', p_urgencia, 'hasta', p_hasta),
      'peticion', v_huella), p_origen, v_quien.autor);
  return v.id;
end $$;
comment on function public.fn_trabajo_urgencia(uuid, bigint, text, date, uuid, text) is
  'Marca la urgencia de un trabajo abierto (#540). Oficina y Administración. Deja evento con antes y después.';
revoke all on function public.fn_trabajo_urgencia(uuid, bigint, text, date, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_urgencia(uuid, bigint, text, date, uuid, text) to authenticated;
