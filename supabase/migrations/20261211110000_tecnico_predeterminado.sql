-- KO-MTO · Encargo #306 · Técnico habitual del plan y técnico predeterminado de la empresa.
-- Decisiones de administración del 11/12/2026 (docs/DISENO_306_TECNICO.md):
--   · Al abrir un trabajo SIN técnico, se asigna por este orden: el propio técnico si lo abre él; el técnico
--     habitual del plan, si está activo; el predeterminado de la empresa, si está activo; y, si no hay
--     predeterminado configurado y hay EXACTAMENTE UN técnico activo, ese (sin configurar nada). Si no, sin técnico.
--   · El habitual lo cambian oficina y administración; el predeterminado, solo administración.
--   · En Trabajos solo se asignan los abiertos SIN técnico (no se reasigna).
--   · Nada retroactivo: esta migración no cambia ningún trabajo, plan ni salida existentes.
-- Cada cambio deja un evento con antes y después; trabajos.tecnico_origen dice de dónde salió el técnico.
-- Repositorio público: sin datos (ni nombres ni ID de usuarios reales).

-- ---------------------------------------------------------------------------- Ajustes de la empresa (una fila)
create table public.ajustes_empresa (
  id                        boolean primary key default true check (id),
  tecnico_predeterminado_id uuid references public.usuarios (id),
  actualizado_en            timestamptz not null default now(),
  actualizado_por           uuid references public.usuarios (id)
);
alter table public.ajustes_empresa enable row level security;
create policy oficina_lee on public.ajustes_empresa for select to authenticated using ((select public.fn_es_oficina()));
revoke all on public.ajustes_empresa from public, anon, authenticated;
grant select on public.ajustes_empresa to authenticated;
insert into public.ajustes_empresa (id) values (true);

-- ---------------------------------------------------------------------------- Habitual del plan y origen
alter table public.planes add column tecnico_habitual_id uuid references public.usuarios (id);
create index planes_tecnico_habitual_id_idx on public.planes (tecnico_habitual_id);

alter table public.trabajos add column tecnico_origen text
  check (tecnico_origen in ('PROPIO', 'HABITUAL', 'PREDETERMINADO', 'UNICO_ACTIVO', 'ASIGNADO'));
comment on column public.trabajos.tecnico_origen is
  'De dónde salió el técnico del trabajo (#306). Nulo en los trabajos anteriores y en los que quedan sin técnico.';

-- ---------------------------------------------------------------------------- Técnico que se usará en un plan
-- Lo consultan la app (para mostrar «se asignará a…») y el disparador al abrir un trabajo.
create function public.fn_tecnico_para_plan(p_plan_id text, out tecnico_id uuid, out origen text)
language plpgsql stable security definer set search_path = '' as $$
declare v uuid; n int;
begin
  select p.tecnico_habitual_id into v from public.planes p
  join public.usuarios u on u.id = p.tecnico_habitual_id and u.rol = 'tecnico' and u.activo
  where p.id = p_plan_id;
  if v is not null then tecnico_id := v; origen := 'HABITUAL'; return; end if;
  select a.tecnico_predeterminado_id into v from public.ajustes_empresa a
  join public.usuarios u on u.id = a.tecnico_predeterminado_id and u.rol = 'tecnico' and u.activo;
  if v is not null then tecnico_id := v; origen := 'PREDETERMINADO'; return; end if;
  -- Sin predeterminado configurado: si solo hay un técnico activo, es ese (decisión del 11/12/2026).
  if not exists (select 1 from public.ajustes_empresa a where a.tecnico_predeterminado_id is not null) then
    select count(*), min(u.id::text)::uuid into n, v from public.usuarios u where u.rol = 'tecnico' and u.activo;
    if n = 1 then tecnico_id := v; origen := 'UNICO_ACTIVO'; return; end if;
  end if;
  tecnico_id := null; origen := 'NINGUNO';
end $$;
revoke all on function public.fn_tecnico_para_plan(text) from public, anon;
grant execute on function public.fn_tecnico_para_plan(text) to authenticated;

-- ---------------------------------------------------------------------------- Al abrir un trabajo
create or replace function public.fn_trabajo_asignar_tecnico()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare r record;
begin
  if auth.uid() is not null then
    if public.fn_mi_rol() is null then
      raise exception 'Usuario sin perfil activo';
    end if;
    if new.tecnico_id is null and public.fn_es_tecnico() then
      new.tecnico_id := auth.uid();
      new.tecnico_origen := 'PROPIO';
    end if;
  end if;
  if new.tecnico_id is null then
    select * into r from public.fn_tecnico_para_plan(new.plan_id);
    if r.tecnico_id is not null then
      new.tecnico_id := r.tecnico_id;
      new.tecnico_origen := r.origen;
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------- Cambios (uno a uno, con evento)
create function public.fn_tecnico_activo_o_nulo(p_tecnico uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_tecnico is not null and not exists (select 1 from public.usuarios u where u.id = p_tecnico and u.rol = 'tecnico' and u.activo) then
    raise exception 'Elige un técnico activo';
  end if;
end $$;
revoke all on function public.fn_tecnico_activo_o_nulo(uuid) from public, anon, authenticated;

-- Predeterminado de la empresa: solo administración.
create function public.fn_ajuste_tecnico_predeterminado(p_clave uuid, p_tecnico_id uuid, p_autor uuid default null, p_origen text default 'OFICINA')
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_quien record; v_antes uuid; v_huella text := md5(jsonb_build_array('ajuste_tecnico_predeterminado', p_tecnico_id)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'ajuste_tecnico_predeterminado', v_huella);
  if v_prev is not null then return true; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia el técnico predeterminado'; end if;
  perform public.fn_tecnico_activo_o_nulo(p_tecnico_id);
  select a.tecnico_predeterminado_id into v_antes from public.ajustes_empresa a for update;
  if v_antes is not distinct from p_tecnico_id then raise exception 'No hay cambios'; end if;
  update public.ajustes_empresa set tecnico_predeterminado_id = p_tecnico_id, actualizado_en = now(), actualizado_por = v_quien.autor;
  perform public.fn_evento_registrar(p_clave, 'ajuste_tecnico_predeterminado', 'ajustes_empresa', 'empresa',
    jsonb_build_object('antes', v_antes, 'despues', p_tecnico_id, 'peticion', v_huella), p_origen, v_quien.autor);
  return true;
end $$;
revoke all on function public.fn_ajuste_tecnico_predeterminado(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.fn_ajuste_tecnico_predeterminado(uuid, uuid, uuid, text) to authenticated;

-- Técnico habitual del plan: oficina y administración. Solo vale para los trabajos que se abran después.
create function public.fn_plan_tecnico_habitual(p_clave uuid, p_plan_id text, p_tecnico_id uuid, p_autor uuid default null, p_origen text default 'OFICINA')
returns text language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_quien record; v_antes uuid; v_huella text := md5(jsonb_build_array('plan_tecnico_habitual', p_plan_id, p_tecnico_id)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'plan_tecnico_habitual', v_huella);
  if v_prev is not null then return v_prev; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración cambian el técnico habitual';
  end if;
  perform public.fn_tecnico_activo_o_nulo(p_tecnico_id);
  select p.tecnico_habitual_id into v_antes from public.planes p where p.id = p_plan_id for update;
  if not found then raise exception 'El plan % no existe', p_plan_id; end if;
  if v_antes is not distinct from p_tecnico_id then raise exception 'No hay cambios'; end if;
  update public.planes set tecnico_habitual_id = p_tecnico_id where id = p_plan_id;
  perform public.fn_evento_registrar(p_clave, 'plan_tecnico_habitual', 'planes', p_plan_id,
    jsonb_build_object('antes', v_antes, 'despues', p_tecnico_id, 'peticion', v_huella), p_origen, v_quien.autor);
  return p_plan_id;
end $$;
revoke all on function public.fn_plan_tecnico_habitual(uuid, text, uuid, uuid, text) from public, anon;
grant execute on function public.fn_plan_tecnico_habitual(uuid, text, uuid, uuid, text) to authenticated;

-- Asignar un trabajo ABIERTO y SIN técnico: oficina y administración. No reasigna.
create function public.fn_trabajo_asignar(p_clave uuid, p_trabajo_id bigint, p_tecnico_id uuid, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_quien record; v public.trabajos; v_huella text := md5(jsonb_build_array('trabajo_asignar', p_trabajo_id, p_tecnico_id)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_asignar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración asignan trabajos';
  end if;
  if p_tecnico_id is null then raise exception 'Elige un técnico activo'; end if;
  perform public.fn_tecnico_activo_o_nulo(p_tecnico_id);
  select * into v from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then raise exception 'El trabajo no existe'; end if;
  if v.estado <> 'ABIERTO' then raise exception 'Solo se asignan trabajos abiertos'; end if;
  if v.tecnico_id is not null then raise exception 'El trabajo ya tiene técnico: no se reasigna desde aquí'; end if;
  update public.trabajos set tecnico_id = p_tecnico_id, tecnico_origen = 'ASIGNADO' where id = v.id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_asignar', 'trabajos', v.id::text,
    jsonb_build_object('trabajo_id', v.id, 'antes', null, 'despues', p_tecnico_id, 'peticion', v_huella), p_origen, v_quien.autor);
  return v.id;
end $$;
revoke all on function public.fn_trabajo_asignar(uuid, bigint, uuid, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_asignar(uuid, bigint, uuid, uuid, text) to authenticated;
