-- #162. Borradores de pedidos en trabajos abiertos y operaciones reservadas.
create table public.pedido_borradores (
  trabajo_id bigint primary key references public.trabajos (id),
  lineas jsonb not null check (jsonb_typeof(lineas) = 'array'),
  revision integer not null check (revision > 0),
  autor uuid not null references public.usuarios (id),
  actualizado_en timestamptz not null default now()
);
alter table public.pedido_borradores enable row level security;
revoke all on public.pedido_borradores from public, anon, authenticated;

create function public.fn_pedido_borrador_abrir(p_trabajo_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_trabajo public.trabajos;
  v_borrador public.pedido_borradores;
  v_lineas jsonb;
begin
  select * into v_quien from public.fn_autor_rol(null);
  select * into v_trabajo from public.trabajos where id = p_trabajo_id;
  if v_quien.rol is null or v_trabajo.estado is distinct from 'ABIERTO'
     or (v_quien.rol = 'tecnico' and v_trabajo.tecnico_id is not null
         and v_trabajo.tecnico_id <> v_quien.autor) then
    raise exception 'Trabajo fuera de tu ámbito de pedidos';
  end if;
  select * into v_borrador from public.pedido_borradores where trabajo_id = p_trabajo_id;
  select coalesce(jsonb_agg(jsonb_build_object('referencia', referencia, 'descripcion', descripcion,
    'cantidad_centesimas', cantidad_centesimas, 'pvp_centimos', pvp_centimos) order by orden, id), '[]'::jsonb)
    into v_lineas from public.pedido_lineas where trabajo_id = p_trabajo_id and not anulada;
  return jsonb_build_object('revision', coalesce(v_borrador.revision, 0), 'plan_id', v_trabajo.plan_id,
    'lineas', coalesce(v_borrador.lineas, v_lineas),
    'bloqueado', exists (select 1 from public.pedidos_ficheros
      where p_trabajo_id = any(trabajo_ids) and estado <> 'ANULADO'));
end;
$$;

create function public.fn_pedido_borrador_guardar(
  p_clave uuid, p_trabajo_id bigint, p_revision integer, p_lineas jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_actual jsonb;
  v_lineas jsonb;
  v_previo text;
  v_revision integer;
  v_huella text := md5(jsonb_build_array(p_trabajo_id, p_revision, p_lineas)::text);
begin
  select * into v_quien from public.fn_autor_rol(null);
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_clave::text, 0));
  perform 1 from public.trabajos where id = p_trabajo_id for update;
  v_actual := public.fn_pedido_borrador_abrir(p_trabajo_id);
  v_previo := public.fn_dato_reintento(p_clave, 'pedido_borrador_guardar', v_huella);
  if v_previo is not null then return v_previo::integer; end if;
  if (v_actual->>'bloqueado')::boolean then
    raise exception 'El trabajo ya está en un fichero de pedidos vigente';
  end if;
  v_revision := (v_actual->>'revision')::integer;
  if p_revision is distinct from v_revision then
    raise exception 'El borrador ha cambiado. Vuelve a abrirlo antes de guardar';
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El pedido necesita al menos una línea';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_lineas) as x(referencia text, cantidad_centesimas integer,
    pvp_centimos integer) where nullif(btrim(referencia), '') is null or coalesce(cantidad_centesimas, 0) <= 0
      or pvp_centimos < 0 or (v_quien.rol = 'tecnico' and pvp_centimos is not null)) then
    raise exception 'Líneas incorrectas o cambios de precio sin permiso';
  end if;
  if (select count(distinct upper(btrim(x->>'referencia'))) from jsonb_array_elements(p_lineas) x)
       <> jsonb_array_length(p_lineas) then
    raise exception 'Introduce una línea por referencia';
  end if;

  select jsonb_agg(jsonb_build_object('referencia', btrim(x->>'referencia'),
    'descripcion', btrim(coalesce(x->>'descripcion', '')), 'cantidad_centesimas', x->'cantidad_centesimas',
    'pvp_centimos', case when v_quien.rol <> 'tecnico' then x->'pvp_centimos' else (
      select anterior->'pvp_centimos' from jsonb_array_elements(v_actual->'lineas') anterior
      where upper(btrim(anterior->>'referencia')) = upper(btrim(x->>'referencia')) limit 1
    ) end) order by orden)
    into v_lineas from jsonb_array_elements(p_lineas) with ordinality as entrada(x, orden);
  v_revision := v_revision + 1;
  insert into public.pedido_borradores (trabajo_id, lineas, revision, autor)
    values (p_trabajo_id, v_lineas, v_revision, v_quien.autor)
    on conflict (trabajo_id) do update set lineas = excluded.lineas, revision = excluded.revision,
      autor = excluded.autor, actualizado_en = now();
  perform public.fn_evento_registrar(p_clave, 'pedido_borrador_guardar', 'pedido_borradores', v_revision::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'peticion', v_huella),
    case when v_quien.rol = 'tecnico' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_revision;
end;
$$;

create function public.fn_pedido_borrador_generar(p_clave uuid, p_trabajo_id bigint, p_revision integer, p_fecha date)
returns table (fichero_id bigint, nombre_fichero text, contenido bytea)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_lineas jsonb;
  v_trabajo public.trabajos;
  v_revision integer;
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion') then
    raise exception 'Solo oficina y administración generan pedidos';
  end if;
  if p_clave is null or p_fecha is null then raise exception 'Faltan la clave o la fecha del pedido'; end if;
  -- Mismo orden de bloqueo que fn_pedidos_generar: clave, después trabajo.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedidos_generar|' || p_clave::text, 0));
  if exists (select 1 from public.eventos where clave_operacion = p_clave) then
    if not exists (select 1 from public.eventos where clave_operacion = p_clave
      and tipo = 'pedidos_generar' and autor = v_quien.autor and datos->'trabajos' = to_jsonb(array[p_trabajo_id])
      and datos->>'fecha' = p_fecha::text) then
      raise exception 'La clave ya se usó con otros datos';
    end if;
    return query select * from public.fn_pedidos_generar(p_clave, array[p_trabajo_id], p_fecha, '', 0, v_quien.autor);
    return;
  end if;
  select * into v_trabajo from public.trabajos where id = p_trabajo_id for update;
  if v_trabajo.estado is distinct from 'ABIERTO' then
    raise exception 'El trabajo no está abierto';
  end if;
  select lineas, revision into v_lineas, v_revision from public.pedido_borradores where trabajo_id = p_trabajo_id;
  if v_revision is null or p_revision is distinct from v_revision then
    raise exception 'Guarda el borrador vigente antes de generar';
  end if;
  perform public.fn_pedido_lineas_guardar(md5(p_clave::text || '|borrador')::uuid, p_trabajo_id,
    v_lineas, v_trabajo.su_pedido, v_quien.autor);
  return query select * from public.fn_pedidos_generar(p_clave, array[p_trabajo_id], p_fecha, '', 0, v_quien.autor);
end;
$$;

revoke all on function public.fn_pedido_borrador_abrir(bigint) from public, anon;
revoke all on function public.fn_pedido_borrador_guardar(uuid, bigint, integer, jsonb) from public, anon;
revoke all on function public.fn_pedido_borrador_generar(uuid, bigint, integer, date) from public, anon;
grant execute on function public.fn_pedido_borrador_abrir(bigint) to authenticated;
grant execute on function public.fn_pedido_borrador_guardar(uuid, bigint, integer, jsonb) to authenticated;
grant execute on function public.fn_pedido_borrador_generar(uuid, bigint, integer, date) to authenticated;

-- Las funciones públicas conservan las firmas y las reglas de exportación.

create or replace function public.fn_pedidos_marcar_importado(
  p_clave uuid, p_fichero_id bigint, p_importado_en timestamptz default now(),
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer   -- pedidos_ficheros no admite escritura directa (#17): solo por esta función
set search_path = ''
as $$
declare
  v_quien record;
  v_f     public.pedidos_ficheros;
begin
  -- Primero quién llama; un reintento solo vale para el mismo fichero.
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' or (auth.uid() is not null and v_quien.rol is distinct from 'administracion') then
    raise exception 'Solo administración puede realizar esta operación del pedido';
  end if;
  if public.fn_evento_existente(p_clave) is not null then
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = p_clave and e.registro_id = p_fichero_id::text) then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return p_fichero_id;
  end if;
  select * into v_f from public.pedidos_ficheros f where f.id = p_fichero_id for update;
  if not found then
    raise exception 'El fichero de pedidos % no existe', p_fichero_id;
  end if;
  -- Con el fichero bloqueado se vuelve a mirar la clave: si otra petición con la misma clave lo
  -- confirmó mientras se esperaba, esta devuelve lo mismo.
  if public.fn_evento_existente(p_clave) is not null then
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = p_clave and e.registro_id = p_fichero_id::text) then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_f.id;
  end if;
  if v_f.estado <> 'GENERADO' then
    raise exception 'El fichero % está %: solo se marca como importado uno GENERADO', v_f.nombre_fichero, v_f.estado;
  end if;
  if p_importado_en is null or p_importado_en < v_f.generado_en then
    raise exception 'La fecha de importación no puede ser anterior a la de generación';
  end if;

  update public.pedidos_ficheros set estado = 'IMPORTADO_LIDER', importado_en = p_importado_en where id = v_f.id;
  perform public.fn_evento_registrar(
    p_clave, 'pedidos_marcar_importado', 'pedidos_ficheros', v_f.id::text,
    jsonb_build_object('importado_en', p_importado_en), p_origen, v_quien.autor);
  return v_f.id;
end $$;

create or replace function public.fn_pedidos_retirar(
  p_clave uuid, p_fichero_id bigint, p_motivo text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_f     public.pedidos_ficheros;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' or (auth.uid() is not null and v_quien.rol is distinct from 'administracion') then
    raise exception 'Solo administración puede realizar esta operación del pedido';
  end if;
  select * into v_f from public.pedidos_ficheros f where f.id = p_fichero_id for update;
  if not found then
    raise exception 'El fichero de pedidos % no existe', p_fichero_id;
  end if;
  -- Reintento (comprobado con el fichero bloqueado): solo para el mismo fichero.
  if public.fn_evento_existente(p_clave) is not null then
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = p_clave and e.registro_id = p_fichero_id::text) then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_f.id;
  end if;
  if length(trim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'Retirar un fichero de pedidos necesita un motivo';
  end if;
  if v_f.estado = 'IMPORTADO_LIDER' then
    raise exception 'El fichero % ya está importado en el ERP: revisa allí el pedido', v_f.nombre_fichero;
  end if;
  if v_f.estado <> 'GENERADO' then
    raise exception 'El fichero % ya está retirado', v_f.nombre_fichero;
  end if;

  update public.pedidos_ficheros set estado = 'ANULADO' where id = v_f.id;
  perform public.fn_evento_registrar(
    p_clave, 'pedidos_retirar', 'pedidos_ficheros', v_f.id::text,
    jsonb_build_object('motivo', trim(p_motivo)), p_origen, v_quien.autor);
  return v_f.id;
end $$;

create or replace function public.fn_pedidos_confirmar_revision(
  p_clave uuid, p_fichero_id bigint, p_nota text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_f     public.pedidos_ficheros;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' or (auth.uid() is not null and v_quien.rol is distinct from 'administracion') then
    raise exception 'Solo administración puede realizar esta operación del pedido';
  end if;
  select * into v_f from public.pedidos_ficheros f where f.id = p_fichero_id for update;
  if not found then
    raise exception 'El fichero de pedidos % no existe', p_fichero_id;
  end if;
  if public.fn_evento_existente(p_clave) is not null then
    if not exists (select 1 from public.eventos e
                   where e.clave_operacion = p_clave and e.registro_id = p_fichero_id::text) then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_f.id;
  end if;
  if length(trim(coalesce(p_nota, ''))) = 0 then
    raise exception 'Confirmar la revisión necesita una nota (qué se hizo en el ERP)';
  end if;
  if v_f.estado <> 'IMPORTADO_LIDER' then
    raise exception 'El fichero % no está importado: no hay nada que revisar en el ERP', v_f.nombre_fichero;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'pedidos_confirmar_revision', 'pedidos_ficheros', v_f.id::text,
    jsonb_build_object('nota', trim(p_nota)), p_origen, v_quien.autor);
  return v_f.id;
end $$;
