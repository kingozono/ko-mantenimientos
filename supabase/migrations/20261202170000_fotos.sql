-- KO-MTO · Encargo #41 · Fotos (segunda entrega): almacenamiento, permisos y registro idempotente.
-- · Depósito privado «fotos» en Supabase Storage: solo imágenes, 8 MB como máximo por foto.
-- · Ruta de cada foto: <tabla>/<registro_id>/<clave>.<ext>, con tabla en equipos, trabajo_equipos,
--   servicios o paradas. Una misma clave da siempre la misma ruta: repetir la subida no duplica.
-- · Técnico: sube y ve solo fotos de sus trabajos y de sus paradas. Oficina: todas.
--   Nadie las cambia ni las borra (no hay políticas de update ni delete).
-- · fn_foto_registrar(clave, ruta): idempotente por clave; la foto queda ENVIADA solo si el fichero
--   ya está en el depósito (si no, error y el móvil lo reintenta).
-- · public.fotos deja de admitir escritura directa desde la app (ni oficina): la única vía es
--   fn_foto_registrar, que comprueba el fichero y deja el evento.
-- Cambio de permisos (storage) autorizado por administración el 01/12/2026 («todos los permisos»).
-- Repositorio público: sin datos.

-- Sin escritura directa en public.fotos: ni insert ni update desde la app.
revoke insert, update on public.fotos from authenticated;
drop policy oficina_crea on public.fotos;
drop policy oficina_cambia on public.fotos;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- ¿Puede quien llama usar esta ruta? (forma de la ruta + rol + titularidad)
-- ---------------------------------------------------------------------------
create function public.fn_foto_permitida(p_ruta text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tabla    text := split_part(p_ruta, '/', 1);
  v_registro text := split_part(p_ruta, '/', 2);
  v_fichero  text := split_part(p_ruta, '/', 3);
  v_id       bigint;
begin
  if p_ruta is null or split_part(p_ruta, '/', 4) <> ''
     or v_tabla not in ('equipos', 'trabajo_equipos', 'servicios', 'paradas')
     or v_registro !~ '^[0-9]{1,18}$'
     or v_fichero !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$' then
    return false;
  end if;
  v_id := v_registro::bigint;
  if public.fn_es_oficina() then
    return case v_tabla
      when 'equipos'         then exists (select 1 from public.equipos x where x.id = v_id)
      when 'trabajo_equipos' then exists (select 1 from public.trabajo_equipos x where x.id = v_id)
      when 'servicios'       then exists (select 1 from public.servicios x where x.id = v_id)
      when 'paradas'         then exists (select 1 from public.paradas x where x.id = v_id)
    end;
  end if;
  if public.fn_es_tecnico() then
    return case v_tabla
      when 'trabajo_equipos' then exists (select 1 from public.trabajo_equipos x
                                          where x.id = v_id and public.fn_trabajo_es_mio(x.trabajo_id))
      when 'servicios'       then exists (select 1 from public.servicios x
                                          where x.id = v_id and x.trabajo_id is not null
                                            and public.fn_trabajo_es_mio(x.trabajo_id))
      when 'equipos'         then exists (select 1 from public.trabajo_equipos x
                                          where x.equipo_id = v_id and not x.anulado
                                            and public.fn_trabajo_es_mio(x.trabajo_id))
      when 'paradas'         then exists (select 1 from public.paradas p
                                          join public.salidas s on s.id = p.salida_id
                                          where p.id = v_id and s.tecnico_id = auth.uid())
    end;
  end if;
  return false;
end $$;

revoke all on function public.fn_foto_permitida(text) from public, anon;
grant execute on function public.fn_foto_permitida(text) to authenticated;   -- la usan las políticas

-- ---------------------------------------------------------------------------
-- Políticas del depósito: subir y ver; nunca cambiar ni borrar
-- ---------------------------------------------------------------------------
create policy fotos_sube on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (select public.fn_foto_permitida(name)));
create policy fotos_ve on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (select public.fn_foto_permitida(name)));

-- ---------------------------------------------------------------------------
-- Registrar una foto subida (idempotente por clave)
-- ---------------------------------------------------------------------------
create function public.fn_foto_registrar(
  p_clave uuid, p_ruta text, p_autor uuid default null, p_origen text default 'MOVIL'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien record;
  v_foto  public.fotos;
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.autor is null then
    raise exception 'Hace falta una sesión para registrar fotos';
  end if;
  -- Reintento: misma clave → misma foto (y solo la de quien la registró).
  select * into v_foto from public.fotos f where f.clave_operacion = p_clave;
  if found then
    if v_foto.ruta_storage is distinct from p_ruta or v_foto.creado_por is distinct from v_quien.autor then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_foto.id;
  end if;
  if lower(split_part(split_part(p_ruta, '/', 3), '.', 1)) <> p_clave::text then
    raise exception 'La ruta de la foto no corresponde a su clave';
  end if;
  if not public.fn_foto_permitida(p_ruta) then
    raise exception 'No se puede registrar una foto en esa ruta';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'fotos' and o.name = p_ruta) then
    raise exception 'La foto todavía no está subida: vuelve a intentarlo';
  end if;

  insert into public.fotos (ruta_storage, tabla, registro_id, estado_envio, clave_operacion, creado_por)
  values (p_ruta, split_part(p_ruta, '/', 1), split_part(p_ruta, '/', 2)::bigint, 'ENVIADA', p_clave, v_quien.autor)
  on conflict (clave_operacion) do nothing
  returning * into v_foto;
  if v_foto.id is null then
    -- Otra petición con la misma clave la registró a la vez: se devuelve esa, si es la misma foto.
    select * into v_foto from public.fotos f where f.clave_operacion = p_clave;
    if v_foto.ruta_storage is distinct from p_ruta or v_foto.creado_por is distinct from v_quien.autor then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_foto.id;
  end if;
  perform public.fn_evento_registrar(
    p_clave, 'foto_registrar', 'fotos', v_foto.id::text,
    jsonb_build_object('tabla', v_foto.tabla, 'registro_id', v_foto.registro_id), p_origen, v_quien.autor);
  return v_foto.id;
end $$;

revoke all on function public.fn_foto_registrar(uuid, text, uuid, text) from public, anon;
grant execute on function public.fn_foto_registrar(uuid, text, uuid, text) to authenticated;
