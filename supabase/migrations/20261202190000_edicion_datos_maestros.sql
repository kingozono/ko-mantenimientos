-- KO-MTO · Encargo #108 · Edición de datos maestros por administración.
-- Decisión de administración del 01/12/2026 (docs/DECISIONES.md):
-- 1. Los datos maestros (zonas, clientes, centros, correcciones de dirección, planes, equipos y
--    equipos del plan) ya no se escriben directamente desde la app: solo con funciones de negocio
--    con clave de operación (reintentar no repite el cambio) y comprobación de concurrencia
--    (si otra persona cambió el dato desde que se abrió, se rechaza).
-- 2. fn_dato_crear / fn_dato_editar: solo administración. Cada cambio deja un evento con el valor
--    anterior y el nuevo de cada campo. Las claves (código ERP, cliente y número del centro, ID y
--    centro del plan, código de zona, plan y equipo de plan_equipos) no se editan.
-- 3. Oficina propone correcciones de dirección y contacto (fn_correccion_proponer); administración
--    las acepta o rechaza (fn_correccion_decidir). Aceptada, se aplica al centro con historial (#39).
-- 4. Nada se borra: dar de baja es `activo = false` (baja_en se pone sola) y, en plan_equipos, baja_en.
-- 5. El ID de un plan tiene que corresponder a su centro (cccc = cliente, cc = número del centro).
-- 6. «Gana la app»: un campo cambiado desde la app no lo pisa una recarga del Excel
--    (fn_cargar_excel / fn_cargar_zonas). La recarga cuenta cuántos campos respetó.
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- 1. Sin escritura directa en los datos maestros
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos',
                           'plan_equipos']
  loop
    execute format('drop policy oficina_crea on public.%I', t);
    execute format('drop policy oficina_cambia on public.%I', t);
    execute format('revoke insert, update on public.%I from authenticated', t);
  end loop;
end $$;

-- Propuestas de corrección: PROPUESTA → ACEPTADA (se aplica) o RECHAZADA
alter table public.correcciones_centro drop constraint correcciones_centro_estado_check;
alter table public.correcciones_centro add constraint correcciones_centro_estado_check
  check (estado in ('VIGENTE', 'SUSTITUIDA', 'ANULADA', 'PROPUESTA', 'ACEPTADA', 'RECHAZADA'));

-- ---------------------------------------------------------------------------
-- 2. Baja lógica: baja_en sigue a activo
-- ---------------------------------------------------------------------------
create function public.fn_dato_baja()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.activo is distinct from old.activo then
    new.baja_en := case when new.activo then null else clock_timestamp() end;
  end if;
  return new;
end;
$$;
revoke all on function public.fn_dato_baja() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['clientes', 'centros', 'planes', 'equipos'] loop
    execute format('create trigger dato_baja before update on public.%I '
                   'for each row execute function public.fn_dato_baja()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. El ID del plan corresponde a su centro (en cualquier alta o cambio, también en la carga)
-- ---------------------------------------------------------------------------
create function public.fn_plan_centro_coherente()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.centros t join public.clientes c on c.id = t.cliente_id
    where t.id = new.centro_id
      and c.codigo_erp = split_part(new.id, '-', 1) and t.numero = split_part(new.id, '-', 2)
  ) then
    raise exception 'El plan % no corresponde a su centro', new.id using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function public.fn_plan_centro_coherente() from public, anon, authenticated;

create trigger plan_centro_coherente before insert or update of id, centro_id on public.planes
  for each row execute function public.fn_plan_centro_coherente();

-- ---------------------------------------------------------------------------
-- 4. Columnas que se pueden dar en el alta y cambiar después
-- ---------------------------------------------------------------------------
create function public.fn_dato_columnas(p_tabla text, p_alta boolean)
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
      || array['modelo', 'numero_serie', 'donde_se_mantiene', 'minutos_estimados', 'activo']
    when 'zonas' then
      case when p_alta then array['codigo'] else '{}' end
      || array['nombre', 'codigos_postales', 'activo']
    when 'plan_equipos' then
      case when p_alta then array['plan_id', 'equipo_id', 'alta_en'] else '{}' end
      || array['baja_en']
  end
$$;
revoke all on function public.fn_dato_columnas(text, boolean) from public, anon, authenticated;

-- Reintento: la clave ya usada solo vale para la MISMA petición: mismo autor, misma operación y
-- misma huella de datos. Si no, se rechaza (no se devuelve un éxito que no corresponde).
create function public.fn_dato_reintento(p_clave uuid, p_tipo text, p_huella text)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v public.eventos;
begin
  if auth.uid() is not null and public.fn_mi_rol() is null then
    raise exception 'Usuario sin perfil activo';
  end if;
  if p_clave is null then
    raise exception 'Falta la clave de la operación';
  end if;
  select * into v from public.eventos e where e.clave_operacion = p_clave;
  if not found then
    return null;
  end if;
  if (auth.uid() is not null and v.autor is distinct from auth.uid()) or v.tipo is distinct from p_tipo
     or v.datos ->> 'peticion' is distinct from p_huella then
    raise exception 'La clave % ya se usó con otros datos', p_clave;
  end if;
  return v.registro_id;
end;
$$;
revoke all on function public.fn_dato_reintento(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Alta de un dato maestro (solo administración)
-- ---------------------------------------------------------------------------
create function public.fn_dato_crear(
  p_clave uuid, p_tabla text, p_datos jsonb, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev    text;
  v_quien   record;
  v_validas text[] := public.fn_dato_columnas(p_tabla, true);
  v_datos   jsonb := coalesce(p_datos, '{}'::jsonb);
  v_cols    text[];
  v_clave   text := case p_tabla when 'zonas' then 'codigo' else 'id' end;
  v_fila    jsonb;
  v_id      text;
  v_partes  text[];
  v_huella  text := md5(jsonb_build_array('dato_crear', p_tabla, p_datos)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'dato_crear', v_huella);
  if v_prev is not null then
    return v_prev;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración da de alta datos maestros';
  end if;
  if v_validas is null then
    raise exception 'No se pueden dar de alta datos en %', coalesce(p_tabla, '?');
  end if;
  if jsonb_typeof(v_datos) <> 'object' then
    raise exception 'Los datos del alta tienen que ser un objeto';
  end if;
  select array_agg(k order by k) into v_cols from jsonb_object_keys(v_datos) k;
  if v_cols is null or not v_cols <@ v_validas then
    raise exception 'Campos no permitidos en el alta de %: %', p_tabla,
      array_to_string(array(select unnest(coalesce(v_cols, '{}')) except select unnest(v_validas)), ', ');
  end if;

  -- Comprobaciones propias de cada tabla
  if p_tabla = 'zonas' then
    -- Nivel y zona padre salen del código: 99 → nivel 1; 99.01 → nivel 2, padre 99; 99.01.01 → nivel 3.
    v_partes := string_to_array(v_datos ->> 'codigo', '.');
    v_datos := v_datos || jsonb_build_object(
      'nivel', cardinality(v_partes),
      'codigo_padre', case when cardinality(v_partes) > 1
                           then array_to_string(v_partes[1:cardinality(v_partes) - 1], '.') end);
    if cardinality(v_partes) > 1 and not exists (
      select 1 from public.zonas z where z.codigo = v_datos ->> 'codigo_padre') then
      raise exception 'La zona padre % no existe', v_datos ->> 'codigo_padre';
    end if;
    v_cols := v_cols || array['nivel', 'codigo_padre'];
  elsif p_tabla = 'plan_equipos' then
    if not exists (
      select 1 from public.planes p join public.equipos e on e.centro_id = p.centro_id
      where p.id = v_datos ->> 'plan_id' and e.id = (v_datos ->> 'equipo_id')::bigint) then
      raise exception 'El equipo no es del centro del plan';
    end if;
  end if;

  execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) r '
                 'returning to_jsonb(%I.*)',
                 p_tabla, (select string_agg(format('%I', c), ', ') from unnest(v_cols) c),
                 (select string_agg(format('r.%I', c), ', ') from unnest(v_cols) c), p_tabla, p_tabla)
    into v_fila using v_datos;
  v_id := v_fila ->> v_clave;

  perform public.fn_evento_registrar(
    p_clave, 'dato_crear', p_tabla, v_id,
    jsonb_build_object('campos', (select jsonb_object_agg(c, jsonb_build_object('antes', null, 'despues', v_fila -> c))
                                  from unnest(v_cols) c), 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Cambio de un dato maestro (solo administración)
--    p_cambios: {campo: valor nuevo}. p_antes: {campo: valor que se vio al abrir}; si alguno ya no
--    coincide, otra persona lo cambió entretanto y no se guarda nada.
-- ---------------------------------------------------------------------------
create function public.fn_dato_editar(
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
    execute format('update public.%I t set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1) r) '
                   'where t.%I::text = $2',
                   p_tabla, (select string_agg(format('%I', c), ', ') from unnest(v_cambian) c),
                   (select string_agg(format('r.%I', c), ', ') from unnest(v_cambian) c), p_tabla, v_clave)
      using v_nuevo, p_registro;
  end if;

  select coalesce(jsonb_object_agg(c, jsonb_build_object('antes', v_actual -> c, 'despues', v_nuevo -> c)), '{}')
    into v_campos from unnest(coalesce(v_cambian, '{}')) c;
  perform public.fn_evento_registrar(
    p_clave, 'dato_editar', p_tabla, p_registro, jsonb_build_object('campos', v_campos, 'peticion', v_huella), p_origen, v_quien.autor);
  return p_registro;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Propuestas de corrección de dirección y contacto
-- ---------------------------------------------------------------------------
create function public.fn_correccion_proponer(
  p_clave uuid, p_centro_id bigint, p_campo text, p_valor text, p_autor uuid default null,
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
  v_id    bigint;
  v_huella text := md5(jsonb_build_array('correccion_proponer', p_centro_id, p_campo, p_valor)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'correccion_proponer', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración proponen correcciones';
  end if;
  if not exists (select 1 from public.centros t where t.id = p_centro_id) then
    raise exception 'El centro no existe';
  end if;
  -- El campo lo valida el CHECK de correcciones_centro (dirección y datos de contacto)
  insert into public.correcciones_centro (centro_id, campo, valor, procedencia, estado, autor)
  values (p_centro_id, p_campo, coalesce(btrim(p_valor), ''), 'MANUAL', 'PROPUESTA', v_quien.autor)
  returning id into v_id;
  perform public.fn_evento_registrar(
    p_clave, 'correccion_proponer', 'correcciones_centro', v_id::text,
    jsonb_build_object('centro_id', p_centro_id, 'campo', p_campo, 'peticion', v_huella), p_origen, v_quien.autor);
  return v_id;
end;
$$;

create function public.fn_correccion_decidir(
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
      execute format('update public.centros set %I = $1 where id = $2', v_cor.campo)
        using nullif(v_cor.valor, ''), v_cor.centro_id;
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

revoke all on function public.fn_dato_crear(uuid, text, jsonb, uuid, text) from public, anon;
revoke all on function public.fn_dato_editar(uuid, text, text, jsonb, jsonb, uuid, text) from public, anon;
revoke all on function public.fn_correccion_proponer(uuid, bigint, text, text, uuid, text) from public, anon;
revoke all on function public.fn_correccion_decidir(uuid, bigint, boolean, uuid, text) from public, anon;
grant execute on function public.fn_dato_crear(uuid, text, jsonb, uuid, text) to authenticated;
grant execute on function public.fn_dato_editar(uuid, text, text, jsonb, jsonb, uuid, text) to authenticated;
grant execute on function public.fn_correccion_proponer(uuid, bigint, text, text, uuid, text) to authenticated;
grant execute on function public.fn_correccion_decidir(uuid, bigint, boolean, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. «Gana la app» en la recarga del Excel
--    Solo actúa con ko.carga = 'on' (lo ponen las funciones de carga). Los campos con evento de alta
--    o cambio desde la app conservan su valor; si al final la fila no cambia, no se toca.
--    (Las direcciones aceptadas ya las protege fn_campo_protegido de #39.)
-- ---------------------------------------------------------------------------
create function migracion.fn_carga_respeta_app()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_nuevo jsonb := to_jsonb(new);
  v_viejo jsonb := to_jsonb(old);
  v_campo text;
  n       integer := 0;
begin
  for v_campo in
    select distinct k
    from public.eventos e, jsonb_object_keys(e.datos -> 'campos') k
    where e.tabla = tg_table_name and e.registro_id = v_viejo ->> tg_argv[0]
      and e.tipo in ('dato_crear', 'dato_editar')
  loop
    if v_viejo ? v_campo and v_nuevo -> v_campo is distinct from v_viejo -> v_campo then
      v_nuevo := jsonb_set(v_nuevo, array[v_campo], v_viejo -> v_campo);
      n := n + 1;
    end if;
  end loop;

  if n > 0 then
    perform set_config('ko.respetados',
                       (coalesce(nullif(current_setting('ko.respetados', true), ''), '0')::integer + n)::text, true);
    new := jsonb_populate_record(new, v_nuevo);
  end if;
  if to_jsonb(new) = v_viejo then
    return null;                                  -- nada que cambiar: la fila no se toca
  end if;
  return new;
end;
$$;
revoke all on function migracion.fn_carga_respeta_app() from public, anon, authenticated, service_role;

do $$
declare r record;
begin
  for r in select * from (values ('zonas', 'codigo'), ('clientes', 'id'), ('centros', 'id'),
                                 ('planes', 'id')) v(tabla, clave)
  loop
    execute format('create trigger carga_respeta_app before update on public.%I for each row '
                   'when (current_setting(''ko.carga'', true) = ''on'') '
                   'execute function migracion.fn_carga_respeta_app(%L)', r.tabla, r.clave);
  end loop;
end $$;

-- Las funciones de carga pasan a ser envoltorios que activan la protección y añaden el recuento
-- `respetados_app` al resultado. El cuerpo anterior se conserva tal cual con otro nombre.
alter function migracion.fn_cargar_excel(jsonb) rename to fn_cargar_excel_base;
alter function migracion.fn_cargar_zonas(jsonb) rename to fn_cargar_zonas_base;

create function migracion.fn_cargar_excel(p_datos jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  perform set_config('ko.carga', 'on', true);
  perform set_config('ko.respetados', '0', true);
  v_res := migracion.fn_cargar_excel_base(p_datos);
  v_res := v_res || jsonb_build_object('respetados_app', current_setting('ko.respetados')::integer);
  perform set_config('ko.carga', 'off', true);
  return v_res;
end;
$$;
revoke all on function migracion.fn_cargar_excel(jsonb) from public, anon, authenticated, service_role;
revoke all on function migracion.fn_cargar_excel_base(jsonb) from public, anon, authenticated, service_role;

create function migracion.fn_cargar_zonas(p_datos jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  perform set_config('ko.carga', 'on', true);
  perform set_config('ko.respetados', '0', true);
  v_res := migracion.fn_cargar_zonas_base(p_datos);
  v_res := v_res || jsonb_build_object('respetados_app', current_setting('ko.respetados')::integer);
  perform set_config('ko.carga', 'off', true);
  return v_res;
end;
$$;
revoke all on function migracion.fn_cargar_zonas(jsonb) from public, anon, authenticated, service_role;
revoke all on function migracion.fn_cargar_zonas_base(jsonb) from public, anon, authenticated, service_role;

comment on function migracion.fn_cargar_excel(jsonb) is
  'Carga del Excel (#18/#39) respetando los campos cambiados desde la app (#108).';
comment on function migracion.fn_cargar_zonas(jsonb) is
  'Carga de zonas y CP (#40) respetando los campos cambiados desde la app (#108).';
