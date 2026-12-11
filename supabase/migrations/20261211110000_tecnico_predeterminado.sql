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
  check (tecnico_origen in ('PROPIO', 'ELEGIDO', 'HABITUAL', 'PREDETERMINADO', 'UNICO_ACTIVO', 'ASIGNADO'));
comment on column public.trabajos.tecnico_origen is
  'De dónde salió el técnico del trabajo (#306). Nulo en los trabajos anteriores y en los que quedan sin técnico.';

-- ---------------------------------------------------------------------------- Técnico que se usará en un plan
-- Interna: la usa el disparador al abrir un trabajo (sin comprobar quién llama: la asignación automática no
-- depende del perfil de quien abre). La app consulta la previsión con fn_tecnico_para_plan (más abajo).
create function public.fn_tecnico_previsto(p_plan_id text, out tecnico_id uuid, out origen text)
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
revoke all on function public.fn_tecnico_previsto(text) from public, anon, authenticated;

-- Previsión para la app (ficha del plan, Pedidos, aviso de reparación): mismos permisos que la ficha del plan,
-- solo oficina y administración (P1 sobre 5d30a64). El técnico y quien no tiene perfil activo no la consultan.
create function public.fn_tecnico_para_plan(p_plan_id text, out tecnico_id uuid, out origen text)
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  if auth.uid() is not null and not public.fn_es_oficina() then
    raise exception 'Solo oficina y administración consultan el técnico previsto';
  end if;
  select * into r from public.fn_tecnico_previsto(p_plan_id);
  tecnico_id := r.tecnico_id; origen := r.origen;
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
    select * into r from public.fn_tecnico_previsto(new.plan_id);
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

-- ---------------------------------------------------------------------------- Elección explícita al abrir
-- Pedidos (fn_pedidos_preparar, «tecnico_id» en cada pedido) y aviso de reparación (fn_aviso_registrar,
-- p_tecnico_id): si la oficina elige un técnico, manda sobre la regla automática (P1 sobre 5d30a64). Sin elegir,
-- se queda la automática (habitual, predeterminado o único técnico activo). Interna.
create function public.fn_trabajo_poner_elegido(p_trabajo_id bigint, p_tecnico_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tecnico_id is null then return; end if;
  perform public.fn_tecnico_activo_o_nulo(p_tecnico_id);
  update public.trabajos set tecnico_id = p_tecnico_id, tecnico_origen = 'ELEGIDO'
   where id = p_trabajo_id and tecnico_id is distinct from p_tecnico_id;
end $$;
revoke all on function public.fn_trabajo_poner_elegido(bigint, uuid) from public, anon, authenticated;

-- Aviso de reparación con técnico elegido. Mismo cuerpo que en 20261202210000_avisos.sql más p_tecnico_id
-- (al final y opcional: las llamadas de siempre siguen valiendo). La huella solo cambia si se elige técnico.
drop function public.fn_aviso_registrar(uuid, text, text, bigint, text, text, text, uuid, text);
create function public.fn_aviso_registrar(
  p_clave uuid, p_tipo text, p_plan_id text, p_centro_id bigint, p_quien_llama text, p_telefono text,
  p_descripcion text, p_autor uuid default null, p_origen text default 'OFICINA', p_tecnico_id uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev    text;
  v_quien   record;
  v_centro  bigint;
  v_trabajo bigint;
  v_id      bigint;
  v_huella  text := md5((jsonb_build_array('aviso_registrar', p_tipo, p_plan_id, p_centro_id, p_quien_llama,
                                           p_telefono, p_descripcion)
                         || case when p_tecnico_id is null then '[]'::jsonb else jsonb_build_array(p_tecnico_id) end)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'aviso_registrar', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración registran avisos';
  end if;
  if p_tipo is null or p_tipo not in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO', 'REPARACION', 'PRESUPUESTO') then
    raise exception 'Tipo de aviso desconocido: %', coalesce(p_tipo, '?');
  end if;
  if nullif(btrim(p_descripcion), '') is null then
    raise exception 'Falta la descripción del aviso';
  end if;
  if p_tecnico_id is not null then
    if p_tipo <> 'REPARACION' then
      raise exception 'Solo una reparación abre trabajo: no se elige técnico';
    end if;
    perform public.fn_tecnico_activo_o_nulo(p_tecnico_id);
  end if;

  if p_plan_id is not null then
    select p.centro_id into v_centro from public.planes p where p.id = p_plan_id;
    if not found then
      raise exception 'El plan % no existe', p_plan_id;
    end if;
    if p_centro_id is not null and p_centro_id <> v_centro then
      raise exception 'El plan % no es de ese centro', p_plan_id;
    end if;
  else
    if p_tipo = 'REPARACION' then
      raise exception 'Una reparación necesita el plan';
    end if;
    -- Una incidencia o un pedido de mantenimiento cuentan en vencimientos: sin plan no tendrían efecto.
    if p_tipo in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO') then
      raise exception 'Una incidencia o un pedido de mantenimiento necesitan el plan';
    end if;
    select t.id into v_centro from public.centros t where t.id = p_centro_id;
    if v_centro is null then
      raise exception 'Hay que indicar el plan o el centro';
    end if;
  end if;

  -- Reparación: abre el trabajo (con su propia clave, derivada de la del aviso: un reintento no duplica).
  if p_tipo = 'REPARACION' then
    v_trabajo := public.fn_trabajo_abrir(md5(p_clave::text || '|trabajo')::uuid, p_plan_id, 'REPARACION',
                                         'SIN_CANTIDAD', null, btrim(p_descripcion), '{}', v_quien.autor, p_origen);
    perform public.fn_trabajo_poner_elegido(v_trabajo, p_tecnico_id);
  end if;

  insert into public.avisos (tipo, centro_id, plan_id, quien_llama, telefono, descripcion, trabajo_id, autor)
  values (p_tipo, v_centro, p_plan_id, nullif(btrim(p_quien_llama), ''), nullif(btrim(p_telefono), ''),
          btrim(p_descripcion), v_trabajo, v_quien.autor)
  returning id into v_id;

  perform public.fn_evento_registrar(
    p_clave, 'aviso_registrar', 'avisos', v_id::text,
    jsonb_build_object('tipo', p_tipo, 'plan_id', p_plan_id, 'centro_id', v_centro, 'trabajo_id', v_trabajo,
                       'tecnico_elegido', p_tecnico_id, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end;
$$;
revoke all on function public.fn_aviso_registrar(uuid, text, text, bigint, text, text, text, uuid, text, uuid) from public, anon;
grant execute on function public.fn_aviso_registrar(uuid, text, text, bigint, text, text, text, uuid, text, uuid) to authenticated;

-- Pedidos con técnico elegido por pedido («tecnico_id», opcional). Mismo cuerpo que en
-- 20261203190500_baja_heredada.sql más esas dos líneas; la firma y los permisos no cambian. La huella del lote
-- ya incluye p_pedidos (y con él el técnico elegido).
create or replace function public.fn_pedidos_preparar(
  p_clave uuid, p_pedidos jsonb, p_fecha date, p_autor uuid default null
)
returns table (fichero_id bigint, nombre_fichero text, contenido bytea)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien    record;
  v_p        jsonb;
  v_plan     text;
  v_trabajo  bigint;
  v_ids      bigint[] := '{}';
  v_cant     integer;
  v_huella   text;
  v_ev       public.eventos;
  v_lote     uuid;
begin
  if p_clave is null then
    raise exception 'Falta la clave de la operación';
  end if;
  v_lote := md5(p_clave::text || '|lote')::uuid;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración preparan pedidos';
  end if;
  if jsonb_typeof(p_pedidos) is distinct from 'array' or jsonb_array_length(p_pedidos) = 0 then
    raise exception 'No hay pedidos que preparar';
  end if;
  if (select count(distinct x ->> 'plan_id') from jsonb_array_elements(p_pedidos) x) <> jsonb_array_length(p_pedidos) then
    raise exception 'Hay planes repetidos';
  end if;

  -- Serializa: primero por clave del lote (un reintento simultáneo espera y recibe el mismo
  -- fichero) y después por plan, en orden (dos lotes distintos con el mismo plan no chocan en el
  -- índice de trabajos abiertos: el segundo ve el trabajo y recibe el mensaje claro). Revisión de #124.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedidos_preparar|' || v_lote::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedidos_plan|' || t.plan, 0))
  from (select distinct e ->> 'plan_id' as plan from jsonb_array_elements(p_pedidos) e order by 1) t;

  -- Reintento del lote: solo si es idéntico (autor, operación y huella de toda la petición).
  -- La clave del lote se registra al final, en la misma transacción que el fichero; si p_clave ya
  -- existe sin ella, se usó para otra operación. Nada se abre antes de esta comprobación.
  v_huella := md5(jsonb_build_array('pedidos_preparar', p_pedidos, p_fecha)::text);
  select * into v_ev from public.eventos e where e.clave_operacion = v_lote;
  if found then
    if v_ev.autor is distinct from v_quien.autor or v_ev.tipo is distinct from 'pedidos_preparar'
       or v_ev.datos ->> 'peticion' is distinct from v_huella then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    select array_agg(x::bigint order by o) into v_ids
    from jsonb_array_elements_text(v_ev.datos -> 'trabajo_ids') with ordinality as t(x, o);
    return query select * from public.fn_pedidos_generar(p_clave, v_ids, p_fecha, '', 0, v_quien.autor);
    return;
  end if;
  if exists (select 1 from public.eventos e where e.clave_operacion = p_clave) then
    raise exception 'La clave % ya se usó con otros datos', p_clave;
  end if;

  -- Primero se comprueba todo; así un pedido mal no deja trabajos abiertos a medias ni errores técnicos.
  for v_p in select x from jsonb_array_elements(p_pedidos) x loop
    v_plan := v_p ->> 'plan_id';
    perform public.fn_plan_exigir_activo(v_plan);
    -- #306: técnico elegido para el trabajo de este pedido (opcional): tiene que ser un técnico activo.
    perform public.fn_tecnico_activo_o_nulo(nullif(v_p ->> 'tecnico_id', '')::uuid);
    if jsonb_typeof(v_p -> 'lineas') is distinct from 'array' or jsonb_array_length(v_p -> 'lineas') = 0 then
      raise exception 'El pedido del plan % necesita al menos una línea', coalesce(v_plan, '?');
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_p -> 'lineas') as x(referencia text, cantidad_centesimas integer, pvp_centimos integer)
      where nullif(btrim(x.referencia), '') is null or x.cantidad_centesimas is null or x.cantidad_centesimas <= 0
         or x.pvp_centimos is null or x.pvp_centimos < 0
    ) then
      raise exception 'Cada línea necesita referencia, cantidad mayor que 0 y precio (0 o más)';
    end if;
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = md5(p_clave::text || '|trabajo|' || coalesce(v_plan, ''))::uuid)
       and exists (select 1 from public.trabajos w
                   where w.plan_id = v_plan and w.tipo = 'MANTENIMIENTO' and w.estado = 'ABIERTO') then
      raise exception 'El plan % ya tiene un trabajo de mantenimiento abierto: prepara su pedido desde ese trabajo', v_plan;
    end if;
  end loop;

  for v_p in select x from jsonb_array_elements(p_pedidos) x loop
    v_plan := v_p ->> 'plan_id';
    -- Alcance: la suma de unidades de las líneas, si son enteras; si no, sin cantidad.
    select case when bool_and(l.cantidad_centesimas % 100 = 0) then sum(l.cantidad_centesimas) / 100 end
      into v_cant
    from jsonb_to_recordset(coalesce(v_p -> 'lineas', '[]')) as l(cantidad_centesimas integer);
    v_trabajo := public.fn_trabajo_abrir(
      md5(p_clave::text || '|trabajo|' || coalesce(v_plan, ''))::uuid, v_plan, 'MANTENIMIENTO',
      case when v_cant is null then 'SIN_CANTIDAD' else 'CANTIDAD' end, v_cant::integer, null, '{}',
      v_quien.autor, 'OFICINA');
    perform public.fn_trabajo_poner_elegido(v_trabajo, nullif(v_p ->> 'tecnico_id', '')::uuid);
    perform public.fn_pedido_lineas_guardar(
      md5(p_clave::text || '|lineas|' || coalesce(v_plan, ''))::uuid, v_trabajo, v_p -> 'lineas',
      v_p ->> 'su_pedido', v_quien.autor, 'OFICINA');
    v_ids := v_ids || v_trabajo;
  end loop;

  return query select * from public.fn_pedidos_generar(p_clave, v_ids, p_fecha, '', 0, v_quien.autor);
  perform public.fn_evento_registrar(
    v_lote, 'pedidos_preparar', 'pedidos_ficheros', array_to_string(v_ids, ','),
    jsonb_build_object('peticion', v_huella, 'trabajo_ids', to_jsonb(v_ids), 'fecha', p_fecha),
    'OFICINA', v_quien.autor);
end;
$$;

