-- KO-MTO · Pendiente de #108 · Corrección de dirección también sin sesión.
-- El disparador de #39 (fn_centro_registrar_correccion) solo registraba la corrección MANUAL si
-- había sesión (auth.uid()). Una edición hecha con fn_dato_editar o fn_correccion_decidir sin
-- sesión, con p_autor (conector, tareas), cambiaba el centro pero dejaba VIGENTE la corrección
-- anterior; el fichero de pedidos usa la corrección antes que el centro, así que salía el dato viejo.
-- Ahora esas dos funciones dejan el autor en komto.autor_aplicado (como ya hace la cola del móvil)
-- y el disparador lo usa. Las cargas del Excel siguen sin sesión ni autor: no son correcciones.
-- Mismas firmas; el resto de la lógica, igual que en 20261202190000_edicion_datos_maestros.sql.
-- Repositorio público: sin datos.

create or replace function public.fn_centro_registrar_correccion()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_campo text;
  v_nuevo text;
  v_autor uuid := coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid, auth.uid());
begin
  if v_autor is null then
    return new;               -- carga o mantenimiento sin autor: no es una corrección de la app
  end if;
  foreach v_campo in array array['direccion', 'codigo_postal', 'poblacion', 'provincia',
                                 'contacto', 'telefono', 'email'] loop
    v_nuevo := to_jsonb(new) ->> v_campo;
    if v_nuevo is distinct from (to_jsonb(old) ->> v_campo) then
      update public.correcciones_centro set estado = 'SUSTITUIDA'
       where centro_id = new.id and campo = v_campo and estado = 'VIGENTE';
      -- También si se vacía: queda una corrección MANUAL con valor vacío, para que una recarga
      -- del Excel no vuelva a poner el dato que la oficina quitó.
      insert into public.correcciones_centro (centro_id, campo, valor, procedencia, autor)
      values (new.id, v_campo, coalesce(v_nuevo, ''), 'MANUAL', v_autor);
    end if;
  end loop;
  return new;
end $$;

revoke all on function public.fn_centro_registrar_correccion() from public, anon, authenticated;

create or replace function public.fn_dato_editar(
  p_clave uuid, p_tabla text, p_registro text, p_cambios jsonb, p_antes jsonb,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.fn_correccion_decidir(
  p_clave uuid, p_correccion_id bigint, p_aceptar boolean, p_autor uuid default null,
  p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev  text;
  v_quien record;
  v_cor   public.correcciones_centro;
  v_antes text;
  v_huella text := md5(jsonb_build_array('correccion_decidir', p_correccion_id, p_aceptar)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'correccion_decidir', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración acepta o rechaza correcciones';
  end if;
  select * into v_cor from public.correcciones_centro c where c.id = p_correccion_id for update;
  if not found or v_cor.estado <> 'PROPUESTA' then
    raise exception 'La corrección no existe o ya está decidida';
  end if;
  if p_aceptar is null then
    raise exception 'Falta la decisión';
  end if;

  if p_aceptar then
    execute format('select %I::text from public.centros where id = $1 for update', v_cor.campo)
      into v_antes using v_cor.centro_id;
    -- Aplicarla al centro: el disparador de #39 deja la corrección MANUAL VIGENTE con su autor
    -- (protegida frente a la recarga del Excel) y la anterior pasa a SUSTITUIDA.
    if v_antes is distinct from nullif(v_cor.valor, '') then
      perform set_config('komto.autor_aplicado', coalesce(v_quien.autor::text, ''), true);
      execute format('update public.centros set %I = $1 where id = $2', v_cor.campo)
        using nullif(v_cor.valor, ''), v_cor.centro_id;
      perform set_config('komto.autor_aplicado', '', true);
    else
      -- El centro ya tiene ese valor (p. ej. venía del Excel): se deja igualmente la confirmación
      -- como corrección MANUAL VIGENTE con autor, para que una recarga no la pise.
      update public.correcciones_centro set estado = 'SUSTITUIDA'
       where centro_id = v_cor.centro_id and campo = v_cor.campo and estado = 'VIGENTE';
      insert into public.correcciones_centro (centro_id, campo, valor, procedencia, autor)
      values (v_cor.centro_id, v_cor.campo, v_cor.valor, 'MANUAL', v_quien.autor);
    end if;
  end if;
  update public.correcciones_centro set estado = case when p_aceptar then 'ACEPTADA' else 'RECHAZADA' end
   where id = v_cor.id;

  perform public.fn_evento_registrar(
    p_clave, 'correccion_decidir', 'correcciones_centro', v_cor.id::text,
    jsonb_build_object('centro_id', v_cor.centro_id, 'campo', v_cor.campo, 'aceptada', p_aceptar,
                       'antes', v_antes, 'despues', case when p_aceptar then v_cor.valor end, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_cor.id;
end;
$$;

revoke all on function public.fn_dato_editar(uuid, text, text, jsonb, jsonb, uuid, text) from public, anon;
revoke all on function public.fn_correccion_decidir(uuid, bigint, boolean, uuid, text) from public, anon;
grant execute on function public.fn_dato_editar(uuid, text, text, jsonb, jsonb, uuid, text) to authenticated;
grant execute on function public.fn_correccion_decidir(uuid, bigint, boolean, uuid, text) to authenticated;
