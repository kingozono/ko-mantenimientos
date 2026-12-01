-- KO-MTO · Encargo #108 · Edición de datos maestros por administración.
-- Decisión de administración del 01/12/2026 (docs/DECISIONES.md):
-- 1. Solo `administracion` crea o cambia datos maestros (zonas, clientes, centros, correcciones de
--    dirección, planes, equipos y equipos del plan). Oficina y técnico, solo lectura.
--    Las funciones de negocio (SECURITY DEFINER) siguen funcionando igual para todos.
-- 2. Cada cambio hecho desde la app deja un evento con el valor anterior y el nuevo de cada campo.
-- 3. Nada se borra: dar de baja es `activo = false`; `baja_en` se pone sola.
-- 4. Las claves (código ERP, cliente y número del centro, ID y centro del plan, código de zona) no se
--    cambian desde la app: romperían el ID cccc-cc-pp y los enlaces.
-- 5. «Gana la app»: un campo cambiado desde la app no lo pisa una recarga del Excel
--    (fn_cargar_excel / fn_cargar_zonas). La recarga cuenta cuántos campos respetó.
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- 1. Escritura directa: de oficina a administración
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos',
                           'plan_equipos']
  loop
    execute format('drop policy oficina_crea on public.%I', t);
    execute format('drop policy oficina_cambia on public.%I', t);
    execute format('create policy admin_crea on public.%I for insert to authenticated '
                   'with check ((select public.fn_mi_rol()) = ''administracion'')', t);
    execute format('create policy admin_cambia on public.%I for update to authenticated '
                   'using ((select public.fn_mi_rol()) = ''administracion'') '
                   'with check ((select public.fn_mi_rol()) = ''administracion'')', t);
  end loop;
end $$;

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
-- 3. Claves fijas desde la app (TG_ARGV: columnas que no cambian)
-- ---------------------------------------------------------------------------
create function public.fn_dato_claves_fijas()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_nuevo jsonb := to_jsonb(new);
  v_viejo jsonb := to_jsonb(old);
  v_col   text;
begin
  foreach v_col in array tg_argv loop
    if v_nuevo -> v_col is distinct from v_viejo -> v_col then
      raise exception 'No se puede cambiar % de % desde la app', v_col, tg_table_name
        using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.fn_dato_claves_fijas() from public, anon, authenticated;

create trigger dato_claves_fijas before update on public.clientes for each row
  when (current_user = 'authenticated') execute function public.fn_dato_claves_fijas('codigo_erp', 'creado_en');
create trigger dato_claves_fijas before update on public.centros for each row
  when (current_user = 'authenticated') execute function public.fn_dato_claves_fijas('cliente_id', 'numero', 'creado_en');
create trigger dato_claves_fijas before update on public.planes for each row
  when (current_user = 'authenticated') execute function public.fn_dato_claves_fijas('id', 'centro_id', 'creado_en');
create trigger dato_claves_fijas before update on public.zonas for each row
  when (current_user = 'authenticated') execute function public.fn_dato_claves_fijas('codigo', 'nivel');
create trigger dato_claves_fijas before update on public.equipos for each row
  when (current_user = 'authenticated') execute function public.fn_dato_claves_fijas('creado_en', 'alta_desde');
create trigger dato_claves_fijas before update on public.plan_equipos for each row
  when (current_user = 'authenticated') execute function public.fn_dato_claves_fijas('plan_id', 'equipo_id');

-- ---------------------------------------------------------------------------
-- 4. Historial: un evento por alta o cambio hecho directamente desde la app
--    (current_user = authenticated; dentro de las funciones de negocio es el propietario y no aplica).
--    TG_ARGV[0]: columna que identifica el registro.
-- ---------------------------------------------------------------------------
create function public.fn_dato_editado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nuevo  jsonb := to_jsonb(new);
  v_viejo  jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  v_campos jsonb;
begin
  select coalesce(jsonb_object_agg(k, jsonb_build_object('antes', v_viejo -> k, 'despues', v_nuevo -> k)), '{}')
    into v_campos
  from jsonb_object_keys(v_nuevo) k
  where k not in ('creado_en', 'baja_en', 'creado_por')
    and (tg_op = 'INSERT' or v_nuevo -> k is distinct from v_viejo -> k);

  if v_campos = '{}'::jsonb then
    return null;
  end if;

  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
  values (gen_random_uuid(),
          case tg_op when 'INSERT' then 'DATO_CREADO' else 'DATO_EDITADO' end,
          tg_table_name, v_nuevo ->> tg_argv[0],
          jsonb_build_object('campos', v_campos), 'OFICINA', auth.uid());
  return null;
end;
$$;
revoke all on function public.fn_dato_editado() from public, anon, authenticated;

do $$
declare r record;
begin
  for r in select * from (values ('zonas', 'codigo'), ('clientes', 'id'), ('centros', 'id'),
                                 ('planes', 'id'), ('equipos', 'id'), ('plan_equipos', 'id')) v(tabla, clave)
  loop
    execute format('create trigger dato_editado after insert or update on public.%I for each row '
                   'when (current_user = ''authenticated'') execute function public.fn_dato_editado(%L)',
                   r.tabla, r.clave);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. «Gana la app» en la recarga del Excel
--    Solo actúa con ko.carga = 'on' (lo ponen las funciones de carga). Los campos con un evento
--    DATO_CREADO o DATO_EDITADO conservan su valor; si al final la fila no cambia, no se toca.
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
      and e.tipo in ('DATO_CREADO', 'DATO_EDITADO')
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
