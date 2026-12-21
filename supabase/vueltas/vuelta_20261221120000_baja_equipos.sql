-- Vuelta atrás de 20261221120000_baja_equipos.sql (baja de equipos con motivo, 21/12/2026).
--
-- NO rehúsa: lo que se registró con estas funciones ya está entero en `eventos` (tipos `equipo_baja` y
-- `equipo_alta_de_nuevo`, con motivo, nota, fecha, planes de los que salió y autor), y los eventos no se tocan.
-- Lo que se quita son solo las columnas que repetían el motivo en el equipo y el catálogo de motivos.
-- Los equipos dados de baja SIGUEN de baja (activo = false y su `baja_en`) y fuera de sus planes (`plan_equipos.baja_en`):
-- la vuelta no reactiva nada ni vuelve a meter nada en ningún plan. Queda la baja simple de siempre.
-- fn_trabajo_terminar, fn_dato_columnas y fn_dato_editar vuelven EXACTAMENTE a su definición de main anterior a esta
-- migración (texto de pg_get_functiondef). Tras la vuelta, una DES con equipos dados de baja vuelve a exigir entregarlos,
-- y Datos › Equipos vuelve a poder cambiar «Activo» (solo administración), como antes.
-- ATENCIÓN · si el PR #554 (20261221110000) se integra antes, la definición «anterior» de fn_trabajo_terminar es la suya:
-- hay que sustituir aquí la copia de abajo por la de #554.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261221120000.sql.

-- 1. Definiciones anteriores (main) de las tres funciones redefinidas.
CREATE OR REPLACE FUNCTION public.fn_trabajo_terminar(p_clave uuid, p_trabajo_id bigint, p_nota text DEFAULT NULL::text, p_resuelto text DEFAULT NULL::text, p_con_cargo boolean DEFAULT NULL::boolean, p_fecha date DEFAULT NULL::date, p_fecha_envio date DEFAULT NULL::date, p_resultado text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_equipos_nuevos jsonb DEFAULT NULL::jsonb, p_cantidad integer DEFAULT NULL::integer)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev    text;
  v_quien   record;
  v_t       public.trabajos;
  v_codigo  text;
  v_nota    text := nullif(btrim(p_nota), '');
  v_falta   bigint;
  v_cierra  boolean := true;
  v_equipos bigint[] := coalesce(p_equipos, '{}');
  v_nuevos  jsonb := p_equipos_nuevos;
  v_nuevo   jsonb;
  v_creados bigint[] := '{}';
  v_todos   bigint[];
  v_id      bigint;
  v_e       public.equipos;
  v_centro  bigint;
  v_plan    text;
begin
  -- Cerrojo por clave y «usuario sin perfil activo»: fn_evento_existente. Un reintento devuelve el mismo trabajo.
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  -- Terminan los tres perfiles (decisión del administrador, 15/12 23:12). El técnico, solo los trabajos suyos o sin asignar.
  if v_quien.rol is null or v_quien.rol not in ('tecnico', 'oficina', 'administracion') then
    raise exception 'Tu perfil no termina trabajos';
  end if;

  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  if v_quien.rol = 'tecnico' and v_t.tecnico_id is not null and v_t.tecnico_id <> v_quien.autor then
    raise exception 'El trabajo % no es tuyo', p_trabajo_id;
  end if;
  if v_t.estado <> 'ABIERTO' then
    raise exception 'El trabajo % no está abierto (estado %)', p_trabajo_id, v_t.estado;
  end if;
  select tt.codigo into v_codigo from public.trabajo_tipos tt where tt.tipo_valor = v_t.tipo;

  if array_ndims(v_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;
  if array_position(v_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;

  -- Equipos nuevos: [{modelo, numero_serie}, ...] (instalados, alquilados o fabricados que se quedan).
  if v_nuevos is not null and jsonb_typeof(v_nuevos) = 'null' then v_nuevos := null; end if;
  if v_nuevos is not null then
    if jsonb_typeof(v_nuevos) <> 'array' then
      raise exception 'Los equipos nuevos tienen que ser una lista';
    end if;
    for v_nuevo in select * from jsonb_array_elements(v_nuevos) loop
      if jsonb_typeof(v_nuevo) <> 'object' or nullif(btrim(v_nuevo ->> 'modelo'), '') is null
         or nullif(btrim(v_nuevo ->> 'numero_serie'), '') is null then
        raise exception 'Cada equipo nuevo necesita modelo y número de serie';
      end if;
    end loop;
  end if;
  -- BD-17: instalar o desinstalar POR CANTIDAD, sin identificar los equipos (decisión del administrador, 16/12 10:19: falta registrar el 99% del parque).
  if p_cantidad is not null then
    if v_codigo not in ('INS', 'DES') then
      raise exception 'La cantidad solo se indica al instalar o desinstalar';
    end if;
    if p_cantidad <= 0 then
      raise exception 'La cantidad tiene que ser mayor que cero';
    end if;
    if cardinality(v_equipos) + jsonb_array_length(coalesce(v_nuevos, '[]')) > 0 then
      raise exception 'O se indican los equipos o se indica la cantidad, no las dos cosas';
    end if;
  end if;
  if v_codigo not in ('INS', 'DES', 'ALQ', 'FAB') and (cardinality(v_equipos) > 0 or jsonb_array_length(coalesce(v_nuevos, '[]')) > 0) then
    raise exception 'Un trabajo de este tipo no lleva equipos al terminar';
  end if;
  if v_codigo = 'DES' and jsonb_array_length(coalesce(v_nuevos, '[]')) > 0 then
    raise exception 'En una desinstalación se retiran equipos que ya existen: no se dan de alta nuevos';
  end if;
  if v_codigo = 'FAB' and cardinality(v_equipos) > 0 then
    raise exception 'En una fabricación se dan de alta equipos nuevos (los que se quedan), no equipos que ya existen';
  end if;

  case v_codigo
    when 'INC', 'DIA', 'REM' then
      if v_nota is null then
        raise exception 'Falta la nota de cierre';
      end if;
      if p_resuelto is null or p_resuelto not in ('RESUELTO', 'PASA_A_OTRO') then
        raise exception 'Hay que indicar si está resuelto (RESUELTO) o pasa a otro trabajo (PASA_A_OTRO)';
      end if;
      -- Con o sin cargo lo marca solo la oficina (o administración), al terminar o después (fn_trabajo_remoto_cargo): decide si lleva pedido.
      if p_con_cargo is not null and (v_codigo <> 'REM' or v_quien.rol = 'tecnico') then
        raise exception 'Solo la oficina marca si la asistencia remota es con cargo';
      end if;
    when 'INS', 'DES' then
      if p_fecha is null then
        raise exception 'Falta la fecha de la %', case v_codigo when 'INS' then 'instalación' else 'desinstalación' end;
      end if;
      if cardinality(v_equipos) + jsonb_array_length(coalesce(v_nuevos, '[]')) = 0 then
        -- Sin lista: solo por cantidad, y solo si el trabajo no tiene ningún equipo identificado (si lo tiene, hay trazabilidad que registrar y
        -- aceptar una cantidad la tiraría).
        if p_cantidad is null then
          raise exception 'Faltan los equipos %', case v_codigo when 'INS' then 'instalados' else 'retirados' end;
        end if;
        if exists (select 1 from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id and te.equipo_id is not null and not te.anulado) then
          raise exception 'El trabajo tiene equipos identificados: hay que indicarlos al terminar, no solo la cantidad';
        end if;
      end if;
      select x into v_falta from unnest(v_equipos) x where not exists (select 1 from public.equipos q where q.id = x) limit 1;
      if v_falta is not null then
        raise exception 'El equipo % no existe', v_falta;
      end if;
    when 'PRE', 'EST' then
      if p_fecha_envio is null then
        raise exception 'Falta la fecha de envío';
      end if;
      if p_resultado is null or p_resultado not in ('ACEPTADO', 'RECHAZADO', 'PENDIENTE') then
        raise exception 'Hay que indicar el resultado: ACEPTADO, RECHAZADO o PENDIENTE';
      end if;
      -- Pendiente: se anotan los datos y el trabajo sigue abierto hasta que haya respuesta.
      v_cierra := p_resultado <> 'PENDIENTE';
    when 'FAB', 'ALQ', 'INT' then
      if v_nota is null then
        raise exception 'Falta la nota de cierre';
      end if;
      if v_codigo = 'ALQ' then
        select x into v_falta from unnest(v_equipos) x where not exists (select 1 from public.equipos q where q.id = x) limit 1;
        if v_falta is not null then
          raise exception 'El equipo % no existe', v_falta;
        end if;
      end if;
    else
      raise exception 'Un trabajo de tipo % no se termina aquí: se termina con su resultado y su cierre', coalesce(v_codigo, v_t.tipo);
  end case;

  -- R-067 P1-1 (corregido por R-059): no se cierra con equipos del trabajo que estén FÍSICAMENTE fuera del cliente o sin entregar, sea cual sea
  -- donde_se_hace (un trabajo sin plan nace en el taller y sus equipos pueden no haberse movido nunca):
  --   · RECOGIDO o EN_TALLER: siempre bloquea (el equipo ya salió del cliente).
  --   · TERMINADO o PARCIAL: bloquea si el trabajo es del taller (falta entregarlo).
  --   · EN_CLIENTE (nunca recogido) y ENTREGADO: no bloquean.
  -- Así un INC, DIA, REM… no deja un equipo recogido sin trabajo abierto, y un trabajo cuyos equipos nunca pasaron por el taller se termina sin inventar una recogida.
  if v_cierra then
    select coalesce(sum(te.cantidad), 0) into v_falta from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado
       and (te.situacion in ('RECOGIDO', 'EN_TALLER')
            or (te.situacion in ('PARCIAL', 'TERMINADO') and v_t.donde_se_hace = 'TALLER'));
    if v_falta > 0 then
      raise exception 'Quedan % equipos por entregar', v_falta;
    end if;
  end if;

  -- Equipos (decisión del administrador, 15/12 23:20).
  if v_codigo in ('INS', 'DES', 'ALQ', 'FAB') and (cardinality(v_equipos) > 0 or jsonb_array_length(coalesce(v_nuevos, '[]')) > 0) then
    v_centro := coalesce((select pl.centro_id from public.planes pl where pl.id = v_t.plan_id), v_t.centro_id);
    if v_codigo <> 'FAB' and v_centro is null then
      raise exception 'El trabajo % no tiene centro: no se pueden dar de alta ni de baja equipos', p_trabajo_id;
    end if;
    if v_codigo = 'DES' then
      -- BAJA en el centro y fuera de su plan.
      foreach v_id in array v_equipos loop
        select * into v_e from public.equipos q where q.id = v_id for update;
        if not v_e.activo then
          raise exception 'El equipo % ya está de baja', v_id;
        end if;
        if v_e.centro_id is distinct from v_centro then
          raise exception 'El equipo % no está en el centro del trabajo', v_id;
        end if;
        update public.equipos set activo = false where id = v_id;
        update public.plan_equipos pe set baja_en = greatest(pe.alta_en, p_fecha) where pe.equipo_id = v_id and pe.baja_en is null;
      end loop;
    else
      -- INS y ALQ: equipos que ya existen, al centro. (FAB: solo equipos nuevos.)
      foreach v_id in array v_equipos loop
        select * into v_e from public.equipos q where q.id = v_id for update;
        if not v_e.activo then
          raise exception 'El equipo % está de baja', v_id;
        end if;
        if v_e.centro_id is not null and v_e.centro_id <> v_centro then
          raise exception 'El equipo % está en otro centro', v_id;
        end if;
        update public.equipos set centro_id = v_centro, en_alquiler = (en_alquiler or v_codigo = 'ALQ') where id = v_id;
      end loop;
      -- Equipos nuevos: ALTA. En FAB, sin centro (propios, listos para instalar, alquilar o mantener).
      if v_nuevos is not null then
        for v_nuevo in select * from jsonb_array_elements(v_nuevos) loop
          insert into public.equipos (centro_id, modelo, numero_serie, alta_desde, en_alquiler)
          values (case when v_codigo = 'FAB' then null else v_centro end, btrim(v_nuevo ->> 'modelo'), btrim(v_nuevo ->> 'numero_serie'),
                  case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_codigo = 'ALQ')
          returning id into v_id;
          v_creados := v_creados || v_id;
        end loop;
      end if;
      -- INS: listos para su mantenimiento. Entran en el plan del trabajo o, sin plan, en el único plan activo del centro.
      -- Sin ninguno, se quedan en el centro y los recoge el plan que se cree desde esta instalación.
      if v_codigo = 'INS' then
        v_plan := v_t.plan_id;
        if v_plan is null then
          select case when count(*) = 1 then min(pl.id) end into v_plan from public.planes pl where pl.centro_id = v_centro and pl.activo;
        end if;
        if v_plan is not null then
          insert into public.plan_equipos (plan_id, equipo_id, alta_en)
          select v_plan, e, p_fecha from unnest(v_equipos || v_creados) e
          on conflict (plan_id, equipo_id) where baja_en is null do nothing;
        end if;
      end if;
    end if;
  end if;
  v_todos := v_equipos || v_creados;

  insert into public.trabajo_terminados as x (trabajo_id, nota, resuelto, con_cargo, fecha, fecha_envio, resultado, equipos, cantidad_sin_identificar, creado_por)
  values (p_trabajo_id, v_nota,
          case when v_codigo in ('INC', 'DIA', 'REM') then p_resuelto end,
          case when v_codigo = 'REM' then p_con_cargo end,
          case when v_codigo in ('INS', 'DES') then p_fecha end,
          case when v_codigo in ('PRE', 'EST') then p_fecha_envio end,
          case when v_codigo in ('PRE', 'EST') then p_resultado end,
          case when v_codigo in ('INS', 'DES', 'ALQ', 'FAB') then v_todos else '{}' end,
          case when v_codigo in ('INS', 'DES') then p_cantidad end,
          v_quien.autor)
  on conflict (trabajo_id) do update
    set nota = coalesce(excluded.nota, x.nota), resuelto = excluded.resuelto, con_cargo = excluded.con_cargo, fecha = excluded.fecha,
        fecha_envio = excluded.fecha_envio, resultado = excluded.resultado, equipos = excluded.equipos, cantidad_sin_identificar = excluded.cantidad_sin_identificar, actualizado_en = now();

  if v_cierra then
    update public.trabajos set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor where id = p_trabajo_id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_terminar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('codigo_tipo', v_codigo, 'cerrado', v_cierra, 'nota', v_nota, 'resuelto', p_resuelto, 'con_cargo', p_con_cargo,
                       'resultado', p_resultado, 'fecha', p_fecha, 'fecha_envio', p_fecha_envio, 'equipos', to_jsonb(v_equipos), 'equipos_creados', to_jsonb(v_creados), 'cantidad', p_cantidad),
    p_origen, v_quien.autor);
  return p_trabajo_id;
end $function$;

CREATE OR REPLACE FUNCTION public.fn_dato_columnas(p_tabla text, p_alta boolean)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_tabla
    when 'clientes' then
      case when p_alta then array['codigo_erp'] else '{}' end
      || array['nombre', 'nombre_comercial', 'nif', 'notas', 'activo', 'tipo']
    when 'centros' then
      case when p_alta then array['cliente_id', 'numero'] else '{}' end
      || array['nombre', 'direccion', 'codigo_postal', 'poblacion', 'provincia', 'zona_codigo', 'zona_estado', 'ubicacion_equipos',
               'estado_direccion', 'contacto', 'telefono', 'email', 'activo', 'telefono_movil', 'horario', 'comentario_tecnico']
    when 'planes' then
      case when p_alta then array['id', 'centro_id'] else '{}' end
      || array['periodicidad_meses', 'nivel_periodicidad', 'situacion', 'reclama', 'validado', 'fecha_programada',
               'nivel_detalle', 'cantidad_prevista', 'descripcion_equipos', 'donde_se_hace', 'notas', 'activo', 'modalidad_sat']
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
$function$;

CREATE OR REPLACE FUNCTION public.fn_dato_editar(p_clave uuid, p_tabla text, p_registro text, p_cambios jsonb, p_antes jsonb, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

-- 2. Lo que añadió la migración.
drop function public.fn_equipo_alta_de_nuevo(uuid, bigint, text, uuid, text);
drop function public.fn_equipo_baja(uuid, bigint, text, text, uuid, text);
drop function public.fn_equipo_baja_comprobar(bigint);
drop function public.fn_equipo_baja_bloqueos(bigint);
drop trigger equipos_baja_limpiar on public.equipos;
drop function public.fn_equipo_baja_limpiar();
alter table public.equipos drop constraint equipos_baja_datos;
drop index public.equipos_baja_motivo_idx;
drop index public.equipos_baja_por_idx;
alter table public.equipos drop column baja_por, drop column baja_nota, drop column baja_motivo;
drop table public.motivos_baja_equipo;
