-- #153: ubicación de equipos, configuración, mediciones y planos privados.
alter table public.centros
  add column ubicacion_equipos text check (char_length(ubicacion_equipos) <= 1000);

do $$
declare
  v_def text := pg_get_functiondef('public.fn_dato_columnas(text,boolean)'::regprocedure);
  v_marca constant text := '''zona_codigo'', ''zona_estado'',';
begin
  if position(v_marca in v_def) = 0 then
    raise exception 'La lista de campos del centro ha cambiado';
  end if;
  execute replace(v_def, v_marca, v_marca || ' ''ubicacion_equipos'',');
end;
$$;

-- Una fila nueva por configuración de referencia o por observación de campo.
-- La referencia vigente es la última fila sin intervención (creado_en, id).
create table public.equipos_configuraciones (
  id uuid primary key default gen_random_uuid(),
  equipo_id bigint not null references public.equipos(id),
  trabajo_equipo_id bigint references public.trabajo_equipos(id),
  consigna numeric,
  unidad_consigna text check (char_length(btrim(unidad_consigna)) between 1 and 30),
  modo text check (char_length(btrim(modo)) between 1 and 80),
  tiempos_minutos integer[],
  autor uuid not null default auth.uid() references public.usuarios(id),
  creado_en timestamptz not null default now(),
  check ((consigna is null) = (unidad_consigna is null)),
  check (consigna is null or consigna not in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)),
  check (tiempos_minutos is null or
    (array_ndims(tiempos_minutos) = 1 and array_position(tiempos_minutos, null) is null
      and 0 <= all(tiempos_minutos) and cardinality(tiempos_minutos) > 0)),
  check (consigna is not null or modo is not null or tiempos_minutos is not null)
);
create index equipos_configuraciones_equipo_idx
  on public.equipos_configuraciones(equipo_id, creado_en desc, id desc);
create index equipos_configuraciones_trabajo_equipo_idx on public.equipos_configuraciones(trabajo_equipo_id);
create index equipos_configuraciones_autor_idx on public.equipos_configuraciones(autor);

create table public.equipos_mediciones (
  id uuid primary key default gen_random_uuid(),
  equipo_id bigint not null references public.equipos(id),
  trabajo_equipo_id bigint not null references public.trabajo_equipos(id),
  magnitud text not null,
  valor numeric not null check (valor >= 0 and valor < 'Infinity'::numeric),
  unidad text not null,
  fase text not null check (fase in ('ANTES', 'DESPUES')),
  punto text not null check (char_length(btrim(punto)) between 1 and 200),
  instrumento text not null check (char_length(btrim(instrumento)) between 1 and 200),
  medido_en timestamptz not null check (isfinite(medido_en)),
  autor uuid not null default auth.uid() references public.usuarios(id),
  creado_en timestamptz not null default now(),
  check ((magnitud, unidad) in (
    ('OZONO_AIRE', 'ppm'), ('OZONO_AGUA', 'mg/L'), ('CAUDAL_AGUA', 'L/min'),
    ('CAUDAL_GAS', 'L/min'), ('PRESION', 'bar')
  ))
);
create index equipos_mediciones_equipo_idx on public.equipos_mediciones(equipo_id, medido_en);
create index equipos_mediciones_trabajo_equipo_idx on public.equipos_mediciones(trabajo_equipo_id);
create index equipos_mediciones_autor_idx on public.equipos_mediciones(autor);

alter table public.equipos_configuraciones enable row level security;
alter table public.equipos_mediciones enable row level security;
revoke all on public.equipos_configuraciones, public.equipos_mediciones from public, anon, authenticated;
grant select on public.equipos_configuraciones, public.equipos_mediciones to authenticated;
grant insert (id, equipo_id, trabajo_equipo_id, consigna, unidad_consigna, modo, tiempos_minutos)
  on public.equipos_configuraciones to authenticated;
grant insert (id, equipo_id, trabajo_equipo_id, magnitud, valor, unidad, fase, punto, instrumento, medido_en)
  on public.equipos_mediciones to authenticated;

-- La comprobación de intervención bloquea el trabajo y la fila de equipo, en ese orden.
create function public.fn_equipo_exigir_intervencion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.trabajo_equipo_id is null then
    if public.fn_mi_rol() is distinct from 'administracion' then
      raise exception 'Solo administración registra la configuración de referencia';
    end if;
    return new;
  end if;
  if public.fn_mi_rol() not in ('administracion', 'tecnico') or public.fn_mi_rol() is null then
    raise exception 'La anotación requiere un perfil de campo activo';
  end if;
  perform public.fn_trabajo_abierto((
    select te.trabajo_id from public.trabajo_equipos te where te.id = new.trabajo_equipo_id
  ));
  perform 1 from public.trabajo_equipos te
    where te.id = new.trabajo_equipo_id and te.equipo_id = new.equipo_id and not te.anulado
    for share;
  if not found then raise exception 'El equipo no corresponde a la intervención'; end if;
  return new;
end;
$$;
revoke all on function public.fn_equipo_exigir_intervencion() from public, anon, authenticated;
create trigger equipos_configuraciones_intervencion before insert on public.equipos_configuraciones
  for each row execute function public.fn_equipo_exigir_intervencion();
create trigger equipos_mediciones_intervencion before insert on public.equipos_mediciones
  for each row execute function public.fn_equipo_exigir_intervencion();

create policy configuraciones_lee on public.equipos_configuraciones for select to authenticated
  using ((select public.fn_es_oficina()) or ((select public.fn_es_tecnico())
    and (trabajo_equipo_id is null or exists (
      select 1 from public.trabajo_equipos te
      where te.id = trabajo_equipo_id and public.fn_trabajo_es_mio(te.trabajo_id)))));
create policy configuraciones_registra on public.equipos_configuraciones for insert to authenticated
  with check (autor = (select auth.uid()) and
    ((select public.fn_mi_rol()) = 'administracion' or
     ((select public.fn_es_tecnico()) and trabajo_equipo_id is not null)));
create policy mediciones_lee on public.equipos_mediciones for select to authenticated
  using ((select public.fn_es_oficina()) or exists (
    select 1 from public.trabajo_equipos te
    where te.id = trabajo_equipo_id and public.fn_trabajo_es_mio(te.trabajo_id)));
create policy mediciones_registra on public.equipos_mediciones for insert to authenticated
  with check (autor = (select auth.uid()) and (select public.fn_mi_rol()) in ('administracion', 'tecnico'));

-- El cliente registra metadatos, sube el objeto con nombre id::text y activa el plano.
-- La posición se asigna al activar. El plano sustituido conserva su objeto y su historial.
create table public.centros_planos (
  id uuid primary key default gen_random_uuid(),
  centro_id bigint not null references public.centros(id),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 255),
  posicion smallint check (posicion between 1 and 5),
  autor uuid not null default auth.uid() references public.usuarios(id),
  activado_por uuid references public.usuarios(id),
  retirado_por uuid references public.usuarios(id),
  creado_en timestamptz not null default now(),
  activado_en timestamptz,
  retirado_en timestamptz,
  check ((posicion is null) = (activado_en is null))
);
create index centros_planos_centro_idx on public.centros_planos(centro_id);
create index centros_planos_autor_idx on public.centros_planos(autor);
create unique index centros_planos_posicion_vigente_idx on public.centros_planos(centro_id, posicion)
  where retirado_en is null;
alter table public.centros_planos enable row level security;
revoke all on public.centros_planos from public, anon, authenticated;
grant select on public.centros_planos to authenticated;
grant insert (id, centro_id, nombre) on public.centros_planos to authenticated;
create policy centros_planos_lee on public.centros_planos for select to authenticated
  using ((select public.fn_es_oficina()) or (
    activado_en is not null and retirado_en is null and exists (
      select 1 from public.trabajos t join public.planes p on p.id = t.plan_id
      where p.centro_id = centros_planos.centro_id and t.estado = 'ABIERTO'
        and public.fn_trabajo_es_mio(t.id))));
create policy centros_planos_reserva on public.centros_planos for insert to authenticated
  with check ((select public.fn_es_oficina()) and autor = (select auth.uid()));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('planos-centros', 'planos-centros', false, 8388608,
  array['application/pdf', 'image/png', 'image/jpeg']);

create policy centros_planos_objetos_lee on storage.objects for select to authenticated
  using (bucket_id = 'planos-centros' and exists (
    select 1 from public.centros_planos p where p.id::text = name));
create policy centros_planos_objetos_sube on storage.objects for insert to authenticated
  with check (bucket_id = 'planos-centros' and (select public.fn_es_oficina()) and exists (
    select 1 from public.centros_planos p
    where p.id::text = name and p.activado_en is null and p.retirado_en is null));

create function public.fn_plano_activar(p_id uuid, p_posicion smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_plano public.centros_planos;
  v_anterior public.centros_planos;
  v_quien record;
  v_ahora timestamptz := now();
begin
  if not public.fn_es_oficina() then raise exception 'Perfil sin permiso para gestionar planos'; end if;
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Perfil sin permiso para gestionar planos';
  end if;
  if p_posicion is null or p_posicion not between 1 and 5 then
    raise exception 'La posición del plano debe estar entre 1 y 5';
  end if;
  select * into v_plano from public.centros_planos where id = p_id;
  if not found then raise exception 'El plano no existe'; end if;
  perform 1 from public.centros where id = v_plano.centro_id for update;
  select * into v_plano from public.centros_planos where id = p_id for update;
  if v_plano.retirado_en is not null then raise exception 'El plano está retirado'; end if;
  if v_plano.activado_en is not null then
    if v_plano.posicion = p_posicion then return; end if;
    raise exception 'El plano ya está activo en otra posición';
  end if;
  if not exists (
    select 1 from storage.objects o where o.bucket_id = 'planos-centros' and o.name = p_id::text
  ) then raise exception 'Falta subir el archivo del plano'; end if;

  select * into v_anterior from public.centros_planos
  where centro_id = v_plano.centro_id and posicion = p_posicion
    and retirado_en is null and id <> p_id
  for update;
  if found then
    update public.centros_planos
      set retirado_en = v_ahora, retirado_por = v_quien.autor
      where id = v_anterior.id;
    perform public.fn_evento_registrar(
      gen_random_uuid(), 'plano_retirar', 'centros_planos', v_anterior.id::text,
      jsonb_build_object('centro_id', v_plano.centro_id, 'posicion', p_posicion,
        'retirado_en', v_ahora, 'sustituido_por', p_id),
      'OFICINA', v_quien.autor);
  end if;
  update public.centros_planos
    set posicion = p_posicion, activado_en = v_ahora, activado_por = v_quien.autor
    where id = p_id;
  perform public.fn_evento_registrar(
    gen_random_uuid(), 'plano_activar', 'centros_planos', p_id::text,
    jsonb_build_object('centro_id', v_plano.centro_id, 'posicion', p_posicion,
      'activado_en', v_ahora, 'sustituye_a', v_anterior.id),
    'OFICINA', v_quien.autor);
end;
$$;
revoke all on function public.fn_plano_activar(uuid, smallint) from public, anon, authenticated;
grant execute on function public.fn_plano_activar(uuid, smallint) to authenticated;

create function public.fn_plano_retirar(p_clave uuid, p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_quien record;
  v_plano public.centros_planos;
  v_evento public.eventos;
  v_ahora timestamptz := now();
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Perfil sin permiso para gestionar planos';
  end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  if p_motivo is null or btrim(p_motivo) = '' then raise exception 'El motivo de retirada es obligatorio'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('plano_retirar|' || p_clave::text, 0));
  select * into v_evento from public.eventos where clave_operacion = p_clave;
  if found then
    if v_evento.tipo is distinct from 'plano_retirar'
       or v_evento.tabla is distinct from 'centros_planos'
       or v_evento.registro_id is distinct from p_id::text
       or v_evento.datos ->> 'motivo' is distinct from btrim(p_motivo)
       or v_evento.autor is distinct from v_quien.autor then
      raise exception 'La clave ya se usó con otros datos';
    end if;
    return;
  end if;

  select * into v_plano from public.centros_planos where id = p_id for update;
  if not found then raise exception 'El plano no existe'; end if;
  if v_plano.retirado_en is not null then raise exception 'El plano ya está retirado'; end if;
  update public.centros_planos set retirado_en = v_ahora, retirado_por = v_quien.autor where id = p_id;
  perform public.fn_evento_registrar(p_clave, 'plano_retirar', 'centros_planos', p_id::text,
    jsonb_build_object('centro_id', v_plano.centro_id, 'posicion', v_plano.posicion,
      'retirado_en', v_ahora, 'motivo', btrim(p_motivo)), 'OFICINA', v_quien.autor);
end;
$$;
revoke all on function public.fn_plano_retirar(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_plano_retirar(uuid, uuid, text) to authenticated;
