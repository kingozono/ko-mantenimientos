-- #152: identidad de equipos independiente del centro.
create function public.fn_equipo_normalizar(p_texto text)
returns text language sql immutable strict set search_path = '' as $$
  select nullif(regexp_replace(upper(p_texto collate "C"), '[^A-Z0-9]', '', 'g'), '');
$$;

create table public.modelos_equipos (
  id bigint generated always as identity primary key,
  nombre text not null,
  nombre_norm text generated always as (public.fn_equipo_normalizar(nombre)) stored not null unique,
  activo boolean not null default true
);
alter table public.modelos_equipos enable row level security;
revoke all on public.modelos_equipos from public, anon, authenticated;
grant select on public.modelos_equipos to authenticated;
create policy modelos_lectura on public.modelos_equipos for select to authenticated
  using ((select public.fn_mi_rol()) is not null);

insert into public.modelos_equipos(nombre)
select distinct on (public.fn_equipo_normalizar(e.modelo)) e.modelo
from public.equipos e
where public.fn_equipo_normalizar(e.modelo) is not null
order by public.fn_equipo_normalizar(e.modelo), e.id;

alter table public.equipos
  add column modelo_id bigint references public.modelos_equipos(id),
  add column numero_serie_norm text generated always as (public.fn_equipo_normalizar(numero_serie)) stored,
  add column sustituido_por bigint references public.equipos(id),
  add constraint equipos_sustitucion_baja check (sustituido_por is null or (id <> sustituido_por and not activo));

update public.equipos e set modelo_id = m.id
from public.modelos_equipos m where m.nombre_norm = public.fn_equipo_normalizar(e.modelo);

create index equipos_identidad_busqueda on public.equipos(modelo_id, numero_serie_norm) where activo;
create index equipos_sustituido_por_idx on public.equipos(sustituido_por);

create table public.equipos_revision (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('SIN_IDENTIDAD', 'DUPLICADO', 'MOVIMIENTO')),
  equipo_id bigint not null references public.equipos(id),
  otro_equipo_id bigint references public.equipos(id),
  centro_anterior_id bigint references public.centros(id),
  centro_nuevo_id bigint references public.centros(id),
  trabajo_id bigint references public.trabajos(id),
  vinculos_anteriores bigint[] not null default '{}',
  vinculo_nuevo_id bigint references public.plan_equipos(id),
  creado_en timestamptz not null default now(),
  resuelto_en timestamptz,
  decision text,
  motivo text,
  resuelto_por uuid references public.usuarios(id)
);
alter table public.equipos_revision enable row level security;
revoke all on public.equipos_revision from public, anon, authenticated;
grant select on public.equipos_revision to authenticated;
create policy equipos_revision_lectura on public.equipos_revision for select to authenticated
  using ((select public.fn_es_oficina()));
create unique index equipos_revision_pendiente on public.equipos_revision
  (tipo, equipo_id, coalesce(otro_equipo_id, 0)) where resuelto_en is null and tipo <> 'MOVIMIENTO';

-- Un solo orden de escritura para la identidad, también para el alta y edición antiguas.
create function public.fn_equipos_bloquear()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(152, 1);
  return null;
end;
$$;
create trigger equipos_bloquear before insert or update on public.equipos
  for each statement execute function public.fn_equipos_bloquear();

create function public.fn_equipo_modelo(p_modelo text)
returns bigint language plpgsql set search_path = '' as $$
declare
  v_id bigint;
begin
  if public.fn_equipo_normalizar(p_modelo) is null then return null; end if;
  select id into v_id from public.modelos_equipos where nombre_norm = public.fn_equipo_normalizar(p_modelo);
  if not found then
    insert into public.modelos_equipos(nombre) values (trim(p_modelo))
    on conflict (nombre_norm) do nothing returning id into v_id;
    if v_id is null then
      select id into v_id from public.modelos_equipos where nombre_norm = public.fn_equipo_normalizar(p_modelo);
    end if;
  end if;
  return v_id;
end;
$$;

create function public.fn_equipos_validar_identidad()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_identidad_nueva boolean;
  v_serie text := public.fn_equipo_normalizar(new.numero_serie);
begin
  if tg_op = 'INSERT' or new.modelo is distinct from old.modelo or new.modelo_id is distinct from old.modelo_id then
    if new.modelo_id is null or (tg_op = 'UPDATE' and new.modelo_id is not distinct from old.modelo_id) then
      -- Compatibilidad con formularios antiguos y anotaciones ya en la cola.
      new.modelo_id := public.fn_equipo_modelo(new.modelo);
    else
      select m.nombre into new.modelo from public.modelos_equipos m where m.id = new.modelo_id and m.activo;
      if not found then raise exception 'El modelo no existe o está de baja'; end if;
    end if;
  end if;

  v_identidad_nueva := tg_op = 'INSERT' or not old.activo
    or new.modelo_id is distinct from old.modelo_id or v_serie is distinct from old.numero_serie_norm;
  if new.activo and v_identidad_nueva and new.modelo_id is not null and v_serie is not null and exists (
    select 1 from public.equipos e
    where e.activo and e.modelo_id = new.modelo_id and e.numero_serie_norm = v_serie and e.id <> new.id
  ) then
    raise exception 'Ya existe un equipo activo con ese modelo y número de serie';
  end if;
  return new;
end;
$$;
create trigger equipos_validar_identidad before insert or update on public.equipos
  for each row execute function public.fn_equipos_validar_identidad();

create function public.fn_equipo_revision_sin_identidad()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.activo and (new.modelo_id is null or new.numero_serie_norm is null) then
    insert into public.equipos_revision(tipo, equipo_id) values ('SIN_IDENTIDAD', new.id)
    on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger equipos_revision_sin_identidad after insert or update of modelo, modelo_id, numero_serie, activo
  on public.equipos for each row execute function public.fn_equipo_revision_sin_identidad();

-- Se conservan todos los equipos y vínculos originales. Solo se abre la revisión.
insert into public.equipos_revision(tipo, equipo_id)
select 'SIN_IDENTIDAD', id from public.equipos where activo and (modelo_id is null or numero_serie_norm is null);
insert into public.equipos_revision(tipo, equipo_id, otro_equipo_id)
select 'DUPLICADO', a.id, b.id
from public.equipos a join public.equipos b
  on b.id > a.id and b.modelo_id = a.modelo_id and b.numero_serie_norm = a.numero_serie_norm
where a.activo and b.activo;

create function public.fn_equipos_para_recogida(p_trabajo_id bigint)
returns table (equipo_id bigint, modelo_id bigint, modelo text, numero_serie text, del_plan boolean)
language sql stable security invoker set search_path = '' as $$
  select e.id, e.modelo_id, coalesce(m.nombre, e.modelo), e.numero_serie, pe.id is not null
  from public.trabajos t
  join public.planes p on p.id = t.plan_id
  join public.equipos e on e.centro_id = p.centro_id
  left join public.modelos_equipos m on m.id = e.modelo_id
  left join public.plan_equipos pe on pe.plan_id = t.plan_id and pe.equipo_id = e.id and pe.baja_en is null
  where t.id = p_trabajo_id and t.estado = 'ABIERTO' and e.activo
    and ((select public.fn_es_oficina()) or (select public.fn_es_tecnico()) and (t.tecnico_id is null or t.tecnico_id = (select auth.uid())))
    and not exists (select 1 from public.trabajo_equipos te where te.trabajo_id = t.id and te.equipo_id = e.id and not te.anulado)
  order by (pe.id is not null) desc, coalesce(m.nombre, e.modelo), e.numero_serie, e.id;
$$;

create function public.fn_equipo_id_vigente(p_equipo_id bigint)
returns bigint language sql stable security invoker set search_path = '' as $$
  with recursive cadena(id, siguiente) as (
    select id, sustituido_por from public.equipos where id = p_equipo_id
    union all
    select e.id, e.sustituido_por from cadena c join public.equipos e on e.id = c.siguiente
  )
  select id from cadena where siguiente is null;
$$;

revoke all on function public.fn_equipos_bloquear(), public.fn_equipo_modelo(text),
  public.fn_equipos_validar_identidad(), public.fn_equipo_revision_sin_identidad() from public, anon, authenticated;
revoke all on function public.fn_equipos_para_recogida(bigint), public.fn_equipo_id_vigente(bigint) from public, anon;
grant execute on function public.fn_equipos_para_recogida(bigint), public.fn_equipo_id_vigente(bigint) to authenticated;

-- Catálogo editable por administración mediante la misma escritura auditada de datos maestros.
create or replace function public.fn_dato_columnas(p_tabla text, p_alta boolean)
returns text[]
language sql
immutable
security invoker
set search_path = ''
as $$
  select case p_tabla
    when 'clientes' then
      case when p_alta then array['codigo_erp'] else '{}' end
      || array['nombre', 'nombre_comercial', 'nif', 'notas', 'activo']
    when 'centros' then
      case when p_alta then array['cliente_id', 'numero'] else '{}' end
      || array['nombre', 'direccion', 'codigo_postal', 'poblacion', 'provincia', 'zona_codigo', 'zona_estado',
               'estado_direccion', 'contacto', 'telefono', 'email', 'activo']
    when 'planes' then
      case when p_alta then array['id', 'centro_id'] else '{}' end
      || array['periodicidad_meses', 'nivel_periodicidad', 'situacion', 'reclama', 'validado', 'fecha_programada',
               'nivel_detalle', 'cantidad_prevista', 'descripcion_equipos', 'donde_se_hace', 'notas', 'activo']
    when 'equipos' then
      case when p_alta then array['centro_id'] else '{}' end
      || array['modelo', 'modelo_id', 'numero_serie', 'donde_se_mantiene', 'minutos_estimados', 'activo']
    when 'modelos_equipos' then
      array['nombre', 'activo']
    when 'zonas' then
      case when p_alta then array['codigo'] else '{}' end
      || array['nombre', 'codigos_postales', 'activo']
    when 'plan_equipos' then
      case when p_alta then array['plan_id', 'equipo_id', 'alta_en'] else '{}' end
      || array['baja_en']
  end
$$;


drop function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text);
create function public.fn_trabajo_identificar(
  p_clave uuid, p_trabajo_id bigint, p_modelo text default null,
  p_numero_serie text default null, p_autor uuid default null, p_origen text default 'OFICINA',
  p_equipo_id bigint default null, p_modelo_id bigint default null
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text;
  v_autor uuid;
  v_trabajo public.trabajos;
  v_centro bigint;
  v_bloque public.trabajo_equipos;
  v_equipo public.equipos;
  v_modelo_id bigint;
  v_serie text := public.fn_equipo_normalizar(p_numero_serie);
  v_candidatos bigint[];
  v_locales bigint[];
  v_centro_anterior bigint;
  v_vinculos bigint[];
  v_vinculo bigint;
  v_movimiento bigint;
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  select a.autor into v_autor from public.fn_autor_rol(p_autor) a;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  perform pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;

  select * into v_bloque from public.trabajo_equipos te
  where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado
  order by (te.situacion in ('TERMINADO', 'ENTREGADO')), te.id
  limit 1 for update;
  if not found then
    raise exception 'No quedan equipos sin identificar en el trabajo %; si es un equipo de más, ajusta antes el alcance', p_trabajo_id;
  end if;
  select centro_id into v_centro from public.planes where id = v_trabajo.plan_id;

  if p_equipo_id is not null then
    select * into v_equipo from public.equipos
    where id = public.fn_equipo_id_vigente(p_equipo_id) and activo and centro_id = v_centro;
    if not found then raise exception 'El equipo seleccionado no está activo en el centro del trabajo'; end if;
  else
    if p_modelo_id is null then
      v_modelo_id := public.fn_equipo_modelo(p_modelo);
    else
      select id into v_modelo_id from public.modelos_equipos where id = p_modelo_id and activo;
      if not found then raise exception 'El modelo no existe o está de baja'; end if;
    end if;
    select array_agg(e.id), array_agg(e.id) filter (where e.centro_id = v_centro)
      into v_candidatos, v_locales from public.equipos e
    where e.activo and e.modelo_id = v_modelo_id and e.numero_serie_norm = v_serie;
    if cardinality(v_locales) = 1 then
      select * into v_equipo from public.equipos where id = v_locales[1];
    elsif cardinality(v_candidatos) > 1 then
      raise exception 'Hay varios equipos con ese modelo y serie. Selecciona el equipo del centro o pide a administración que revise el caso';
    elsif cardinality(v_candidatos) = 1 then
      select * into v_equipo from public.equipos where id = v_candidatos[1];
    else
      insert into public.equipos(centro_id, modelo, modelo_id, numero_serie, alta_desde, creado_por)
      values (v_centro, p_modelo, p_modelo_id, p_numero_serie,
              case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_autor)
      returning * into v_equipo;
    end if;
  end if;

  if exists (select 1 from public.trabajo_equipos te
    where te.trabajo_id = p_trabajo_id and not te.anulado and te.equipo_id = v_equipo.id) then
    raise exception 'El equipo ya está identificado en el trabajo';
  end if;

  if v_equipo.centro_id is distinct from v_centro then
    if exists (select 1 from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
      where te.equipo_id = v_equipo.id and not te.anulado and t.estado = 'ABIERTO'
        and te.situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL', 'TERMINADO')) then
      raise exception 'El equipo está fuera del centro en otro trabajo abierto. Administración debe revisar el movimiento';
    end if;
    v_centro_anterior := v_equipo.centro_id;
    update public.equipos set centro_id = v_centro where id = v_equipo.id;
    with bajas as (
      update public.plan_equipos set baja_en = greatest(alta_en, v_hoy)
      where equipo_id = v_equipo.id and baja_en is null
      returning id
    )
    select array_agg(id) into v_vinculos from bajas;
  end if;
  insert into public.plan_equipos(plan_id, equipo_id, alta_en)
  values (v_trabajo.plan_id, v_equipo.id, v_hoy)
  on conflict (plan_id, equipo_id) where baja_en is null do nothing
  returning id into v_vinculo;

  if v_equipo.centro_id is distinct from v_centro then
    insert into public.equipos_revision
      (tipo, equipo_id, centro_anterior_id, centro_nuevo_id, trabajo_id, vinculos_anteriores, vinculo_nuevo_id)
    values ('MOVIMIENTO', v_equipo.id, v_centro_anterior, v_centro, p_trabajo_id, coalesce(v_vinculos, '{}'), v_vinculo)
    returning id into v_movimiento;
  end if;

  update public.trabajo_equipos
  set cantidad = greatest(cantidad - 1, 1), anulado = (cantidad = 1),
      actualizado_por = v_autor, actualizado_en = now()
  where id = v_bloque.id;

  insert into public.trabajo_equipos
    (trabajo_id, equipo_id, cantidad, situacion, terminado_en, entregado_en, actualizado_por)
  values (p_trabajo_id, v_equipo.id, 1, v_bloque.situacion, v_bloque.terminado_en, v_bloque.entregado_en, v_autor);

  perform public.fn_evento_registrar(p_clave, 'trabajo_identificar', 'equipos', v_equipo.id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'modelo', v_equipo.modelo, 'numero_serie', v_equipo.numero_serie,
      'movimiento_id', v_movimiento, 'centro_anterior_id', v_centro_anterior, 'centro_id', v_centro),
    p_origen, v_autor);
  return v_equipo.id;
end;
$$;
revoke all on function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text, bigint, bigint) from public, anon;
grant execute on function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text, bigint, bigint) to authenticated;
create or replace function public.fn_movil_ejecutar(
  p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  case p_operacion
    when 'trabajo_abrir' then
      return to_jsonb(public.fn_trabajo_abrir(p_clave, a ->> 'plan_id', a ->> 'tipo', a ->> 'nivel_detalle',
        (a ->> 'cantidad')::integer, a ->> 'descripcion',
        coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a -> 'equipos') x), '{}'),
        p_autor, p_origen));
    when 'trabajo_recoger' then
      return to_jsonb(public.fn_trabajo_recoger(p_clave, (a ->> 'trabajo_id')::bigint, (a ->> 'fecha')::date, p_autor, p_origen));
    when 'trabajo_identificar' then
      return to_jsonb(public.fn_trabajo_identificar(p_clave, (a ->> 'trabajo_id')::bigint, a ->> 'modelo', a ->> 'numero_serie',
        p_autor, p_origen, (a ->> 'equipo_id')::bigint, (a ->> 'modelo_id')::bigint));
    when 'trabajo_equipo_terminar' then
      return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave, (a ->> 'trabajo_equipo_id')::bigint, (a ->> 'fecha')::date,
        (a ->> 'cantidad')::integer, p_autor, p_origen));
    when 'trabajo_equipo_situacion' then
      perform public.fn_trabajo_equipo_situacion(p_clave, (a ->> 'trabajo_equipo_id')::bigint, a ->> 'situacion', a ->> 'nota',
        p_autor, p_origen);
      return null;
    when 'trabajo_registrar_resultado' then
      return to_jsonb(public.fn_trabajo_registrar_resultado(p_clave, (a ->> 'trabajo_id')::bigint, (a ->> 'fecha')::date,
        (a ->> 'completo')::boolean, (a ->> 'periodicidad_confirmada')::smallint, a ->> 'notas', p_autor, p_origen));
    when 'trabajo_entregar' then
      return to_jsonb(public.fn_trabajo_entregar(p_clave, (a ->> 'trabajo_id')::bigint, (a ->> 'fecha')::date,
        (select array_agg(x::bigint) from jsonb_array_elements_text(a -> 'filas') x), p_autor, p_origen));
    when 'rectificar' then
      return to_jsonb(public.fn_rectificar(p_clave, a ->> 'tabla', (a ->> 'registro_id')::bigint, a ->> 'motivo',
        coalesce(a ->> 'situacion', 'EN_TALLER'), p_autor, p_origen));
    else
      raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion, '?');
  end case;
end $$;

-- También se puede repetir la detección en administración tras corregir modelos heredados.
create function public.fn_equipos_detectar_duplicados(p_clave uuid, p_autor uuid default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_quien record;
  v_prev text;
  v_casos bigint;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración detecta duplicados';
  end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  perform pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  insert into public.equipos_revision(tipo, equipo_id, otro_equipo_id)
  select 'DUPLICADO', a.id, b.id
  from public.equipos a join public.equipos b
    on b.id > a.id and b.modelo_id = a.modelo_id and b.numero_serie_norm = a.numero_serie_norm
  where a.activo and b.activo
  on conflict do nothing;
  get diagnostics v_casos = row_count;
  perform public.fn_evento_registrar(p_clave, 'equipos_detectar_duplicados', 'equipos_revision',
    v_casos::text, jsonb_build_object('casos_abiertos', v_casos), 'OFICINA', v_quien.autor);
  return v_casos;
end;
$$;

create function public.fn_equipo_revision_resolver(
  p_clave uuid, p_caso_id bigint, p_decision text, p_motivo text,
  p_equipo_destino_id bigint default null, p_autor uuid default null
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_quien record;
  v_prev text;
  v_caso public.equipos_revision;
  v_equipo public.equipos;
  v_destino public.equipos;
  v_otro public.equipos;
  v_fila public.trabajo_equipos;
  v_trabajo public.trabajos;
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_resultado bigint;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración resuelve la revisión de equipos';
  end if;
  if p_clave is null or nullif(trim(p_motivo), '') is null then
    raise exception 'Se requieren clave de operación y motivo';
  end if;
  if p_decision is null or p_decision not in ('UNIR', 'SE_MOVIO', 'DESHACER_MOVIMIENTO', 'SON_DISTINTOS') then
    raise exception 'Decisión no válida';
  end if;

  -- Para deshacer, se bloquea el trabajo antes del catálogo, como en la recogida.
  if p_decision = 'DESHACER_MOVIMIENTO' then
    select t.* into v_trabajo from public.trabajos t
    join public.equipos_revision r on r.trabajo_id = t.id
    where r.id = p_caso_id for update of t;
  end if;
  perform pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;

  select * into v_caso from public.equipos_revision where id = p_caso_id and resuelto_en is null for update;
  if not found then raise exception 'El caso no existe o ya está resuelto'; end if;
  select * into v_equipo from public.equipos where id = v_caso.equipo_id;
  v_resultado := v_equipo.id;

  if v_caso.tipo = 'MOVIMIENTO' then
    if p_decision = 'DESHACER_MOVIMIENTO' then
      if v_equipo.centro_id is distinct from v_caso.centro_nuevo_id or v_trabajo.estado is distinct from 'ABIERTO'
        or exists (select 1 from public.equipos_revision r
          where r.tipo = 'MOVIMIENTO' and r.equipo_id = v_equipo.id and r.id > v_caso.id)
        or exists (select 1 from public.plan_equipos pe
          where pe.equipo_id = v_equipo.id and pe.baja_en is null and pe.id is distinct from v_caso.vinculo_nuevo_id)
      then raise exception 'El equipo o el trabajo han cambiado; revisa sus vínculos antes de deshacer'; end if;

      select * into v_fila from public.trabajo_equipos
      where equipo_id = v_equipo.id and trabajo_id = v_caso.trabajo_id and not anulado for update;
      if not found or v_fila.actualizado_en is distinct from v_caso.creado_en then
        raise exception 'La unidad del trabajo ha cambiado; revisa el trabajo antes de deshacer';
      end if;
      update public.trabajo_equipos set anulado = true, actualizado_por = v_quien.autor, actualizado_en = now()
      where id = v_fila.id;
      insert into public.trabajo_equipos (trabajo_id, situacion, terminado_en, entregado_en, actualizado_por)
      values (v_fila.trabajo_id, v_fila.situacion, v_fila.terminado_en, v_fila.entregado_en, v_quien.autor);
      update public.plan_equipos set baja_en = greatest(alta_en, v_hoy) where id = v_caso.vinculo_nuevo_id;
      update public.plan_equipos set baja_en = null where id = any(v_caso.vinculos_anteriores);
      update public.equipos set centro_id = v_caso.centro_anterior_id where id = v_equipo.id;
    elsif p_decision <> 'SE_MOVIO' then
      raise exception 'Un movimiento se confirma o se deshace';
    end if;
  elsif p_decision = 'UNIR' then
    if v_caso.otro_equipo_id is not null
      and p_equipo_destino_id is distinct from v_equipo.id and p_equipo_destino_id is distinct from v_caso.otro_equipo_id
    then raise exception 'El destino tiene que ser uno de los equipos del caso'; end if;
    if p_equipo_destino_id = v_equipo.id and v_caso.otro_equipo_id is not null then
      select * into v_equipo from public.equipos where id = v_caso.otro_equipo_id;
    end if;
    select * into v_destino from public.equipos where id = p_equipo_destino_id and activo;
    if not found or not v_equipo.activo or v_destino.id = v_equipo.id then
      raise exception 'El origen y el destino deben ser equipos activos y distintos';
    end if;
    if exists (select 1 from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
      where te.equipo_id = v_equipo.id and not te.anulado and t.estado = 'ABIERTO')
      or exists (select 1 from public.equipos_revision r where r.tipo = 'MOVIMIENTO'
        and r.resuelto_en is null and r.equipo_id in (v_equipo.id, v_destino.id)) then
      raise exception 'Resuelve los movimientos y trabajos abiertos antes de unir los equipos';
    end if;

    -- Los vínculos vigentes solo se pasan al destino si pertenecen a su centro actual.
    with bajas as (
      update public.plan_equipos set baja_en = greatest(alta_en, v_hoy)
      where equipo_id = v_equipo.id and baja_en is null returning plan_id
    )
    insert into public.plan_equipos(plan_id, equipo_id, alta_en)
    select b.plan_id, v_destino.id, v_hoy from bajas b
    join public.planes p on p.id = b.plan_id where p.centro_id = v_destino.centro_id
    on conflict (plan_id, equipo_id) where baja_en is null do nothing;
    update public.equipos set activo = false, baja_en = now(), sustituido_por = v_destino.id where id = v_equipo.id;
    v_resultado := v_destino.id;
  elsif p_decision = 'SON_DISTINTOS' then
    if v_caso.otro_equipo_id is not null then
      select * into v_otro from public.equipos where id = v_caso.otro_equipo_id;
      if v_equipo.activo and v_otro.activo and v_equipo.modelo_id = v_otro.modelo_id
        and v_equipo.numero_serie_norm = v_otro.numero_serie_norm then
        raise exception 'Corrige primero el modelo o la serie: dos equipos distintos no pueden compartir identidad';
      end if;
    end if;
  else
    raise exception 'La decisión no corresponde al tipo de caso';
  end if;

  update public.equipos_revision
  set resuelto_en = now(), decision = p_decision, motivo = trim(p_motivo), resuelto_por = v_quien.autor
  where id = p_caso_id or (p_decision = 'UNIR' and resuelto_en is null
    and tipo <> 'MOVIMIENTO' and v_equipo.id in (equipo_id, otro_equipo_id));
  perform public.fn_evento_registrar(p_clave, 'equipo_revision_resolver', 'equipos_revision', v_resultado::text,
    jsonb_build_object('caso_id', p_caso_id, 'decision', p_decision, 'motivo', trim(p_motivo),
      'equipo_id', v_equipo.id, 'destino_id', v_destino.id, 'centro_anterior_id', v_caso.centro_anterior_id,
      'centro_nuevo_id', v_caso.centro_nuevo_id), 'OFICINA', v_quien.autor);
  return v_resultado;
end;
$$;

revoke all on function public.fn_equipos_detectar_duplicados(uuid, uuid),
  public.fn_equipo_revision_resolver(uuid, bigint, text, text, bigint, uuid)
  from public, anon, authenticated;
grant execute on function public.fn_equipos_detectar_duplicados(uuid, uuid),
  public.fn_equipo_revision_resolver(uuid, bigint, text, text, bigint, uuid)
  to authenticated;
