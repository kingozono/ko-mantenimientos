-- BD-15 · Al registrar un aviso se ELIGE el tipo de trabajo que se abre (decisión del administrador, 15/12/2026).
--   · fn_aviso_registrar gana p_tipo_trabajo (código del catálogo: MTO, REP, INC, DIA, PRE, ...; al final y opcional).
--       - Sin elegir: todo igual que antes (una reparación abre REP; incidencia, pedido de mantenimiento y presupuesto no abren trabajo).
--       - Eligiendo: se abre un trabajo de ese tipo para cualquier tipo de aviso y el aviso queda enlazado a él (avisos.trabajo_id).
--         Las reglas de plan, centro y mantenimiento único las aplica fn_trabajo_abrir (catálogo de la 190000). Un aviso de reparación sigue necesitando plan.
--       - Con trabajo abierto se puede elegir técnico (antes solo la reparación).
--       - Cambia la firma (10 → 11 parámetros): se retira la anterior y se mantienen cerrojo por clave, huella, rol y permisos.
--   · fn_aviso_editar: un aviso que ya abrió un trabajo (cualquier tipo) no cambia de tipo ni de plan, como la reparación.
-- Sin cambios de esquema. Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215220000_aviso_tipo_trabajo.sql (se niega si hay avisos que abrieron un trabajo distinto de la reparación).

drop function public.fn_aviso_registrar(uuid, text, text, bigint, text, text, text, uuid, text, uuid);
CREATE OR REPLACE FUNCTION public.fn_aviso_registrar(p_clave uuid, p_tipo text, p_plan_id text, p_centro_id bigint, p_quien_llama text, p_telefono text, p_descripcion text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_tecnico_id uuid DEFAULT NULL::uuid, p_tipo_trabajo text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev    text;
  v_quien   record;
  v_centro  bigint;
  v_trabajo bigint;
  v_id      bigint;
  v_tt      public.trabajo_tipos;
  v_huella  text := md5((jsonb_build_array('aviso_registrar', p_tipo, p_plan_id, p_centro_id, p_quien_llama,
                                           p_telefono, p_descripcion)
                         || case when p_tecnico_id is null then '[]'::jsonb else jsonb_build_array(p_tecnico_id) end
                         || case when p_tipo_trabajo is null then '[]'::jsonb else jsonb_build_array(p_tipo_trabajo) end)::text);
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
  -- Tipo de trabajo que se abre: el que se ELIGE (código del catálogo) o, sin elegir, el de siempre (una reparación abre REP; los demás avisos no abren).
  if p_tipo_trabajo is not null then
    select t.* into v_tt from public.trabajo_tipos t
     where t.codigo = upper(btrim(p_tipo_trabajo)) or t.tipo_valor = upper(btrim(p_tipo_trabajo));
    if not found then
      raise exception 'El tipo de trabajo % no existe', p_tipo_trabajo;
    end if;
    if not v_tt.activo then
      raise exception 'El tipo de trabajo % no está habilitado', v_tt.codigo;
    end if;
  elsif p_tipo = 'REPARACION' then
    select t.* into v_tt from public.trabajo_tipos t where t.codigo = 'REP';
  end if;
  if p_tecnico_id is not null then
    if v_tt.codigo is null then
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

  -- Abre el trabajo del tipo elegido (con su propia clave, derivada de la del aviso: un reintento no duplica). Las reglas de plan y centro
  -- de cada tipo las aplica fn_trabajo_abrir (catálogo).
  if v_tt.codigo is not null then
    v_trabajo := public.fn_trabajo_abrir(md5(p_clave::text || '|trabajo')::uuid, p_plan_id, v_tt.codigo,
                                         'SIN_CANTIDAD', null, btrim(p_descripcion), '{}', v_quien.autor, p_origen,
                                         p_centro_id => v_centro);
    perform public.fn_trabajo_poner_elegido(v_trabajo, p_tecnico_id);
  end if;

  insert into public.avisos (tipo, centro_id, plan_id, quien_llama, telefono, descripcion, trabajo_id, autor)
  values (p_tipo, v_centro, p_plan_id, nullif(btrim(p_quien_llama), ''), nullif(btrim(p_telefono), ''),
          btrim(p_descripcion), v_trabajo, v_quien.autor)
  returning id into v_id;

  perform public.fn_evento_registrar(
    p_clave, 'aviso_registrar', 'avisos', v_id::text,
    jsonb_build_object('tipo', p_tipo, 'plan_id', p_plan_id, 'centro_id', v_centro, 'trabajo_id', v_trabajo,
                       'tecnico_elegido', p_tecnico_id, 'tipo_trabajo', v_tt.codigo, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end;
$function$;
revoke all on function public.fn_aviso_registrar(uuid, text, text, bigint, text, text, text, uuid, text, uuid, text) from public, anon;
grant execute on function public.fn_aviso_registrar(uuid, text, text, bigint, text, text, text, uuid, text, uuid, text) to authenticated;

CREATE OR REPLACE FUNCTION public.fn_aviso_editar(p_clave uuid, p_aviso_id bigint, p_cambios jsonb, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev    text;
  v_quien   record;
  v         public.avisos;
  n         public.avisos;
  k         text;
  v_antes   jsonb := '{}';
  v_despues jsonb := '{}';
  v_huella  text := md5(jsonb_build_array('aviso_editar', p_aviso_id, p_cambios)::text);
  v_texto   text;
begin
  v_prev := public.fn_dato_reintento(p_clave, 'aviso_editar', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración editan avisos';
  end if;
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'object' or p_cambios = '{}'::jsonb then
    raise exception 'No hay cambios';
  end if;
  for k in select jsonb_object_keys(p_cambios) loop
    if k not in ('quien_llama', 'telefono', 'descripcion', 'resolucion', 'tipo', 'plan_id', 'centro_id') then
      raise exception 'Ese dato del aviso no se edita: %', k;
    end if;
  end loop;

  select * into v from public.avisos a where a.id = p_aviso_id for update;
  if not found then
    raise exception 'El aviso no existe';
  end if;
  n := v;

  -- Textos: siempre.
  if p_cambios ? 'quien_llama' then n.quien_llama := nullif(btrim(p_cambios ->> 'quien_llama'), ''); end if;
  if p_cambios ? 'telefono' then n.telefono := nullif(btrim(p_cambios ->> 'telefono'), ''); end if;
  if p_cambios ? 'descripcion' then
    v_texto := nullif(btrim(p_cambios ->> 'descripcion'), '');
    if v_texto is null then raise exception 'Falta la descripción del aviso'; end if;
    n.descripcion := v_texto;
  end if;
  if p_cambios ? 'resolucion' then
    if v.estado <> 'CERRADO' then raise exception 'La resolución solo se edita en un aviso cerrado'; end if;
    v_texto := nullif(btrim(p_cambios ->> 'resolucion'), '');
    if v_texto is null then raise exception 'Falta la resolución'; end if;
    n.resolucion := v_texto;
  end if;

  -- Tipo y plan: solo abierto y nunca en una reparación.
  if p_cambios ?| array['tipo', 'plan_id', 'centro_id'] then
    if v.estado <> 'ABIERTO' then
      raise exception 'El tipo y el plan solo se cambian con el aviso abierto';
    end if;
    if v.tipo = 'REPARACION' or v.trabajo_id is not null then
      raise exception 'Una reparación no cambia de tipo ni de plan: ya abrió un trabajo. Cierra el aviso y gestiona el trabajo';
    end if;
    if p_cambios ? 'tipo' then
      n.tipo := p_cambios ->> 'tipo';
      if n.tipo is null or n.tipo not in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO', 'PRESUPUESTO') then
        raise exception 'El aviso solo puede pasar a incidencia, pedido de mantenimiento o presupuesto';
      end if;
      if n.tipo <> 'PRESUPUESTO' and v.presupuesto_enviado_en is not null then
        raise exception 'El presupuesto ya consta como enviado: no cambia de tipo';
      end if;
    end if;
    if p_cambios ? 'plan_id' then n.plan_id := nullif(btrim(p_cambios ->> 'plan_id'), ''); end if;
    if n.plan_id is not null then
      select p.centro_id into n.centro_id from public.planes p where p.id = n.plan_id;
      if not found then raise exception 'El plan % no existe', n.plan_id; end if;
      if p_cambios ? 'centro_id' and (p_cambios ->> 'centro_id')::bigint is distinct from n.centro_id then
        raise exception 'El plan % no es de ese centro', n.plan_id;
      end if;
    else
      if n.tipo in ('INCIDENCIA', 'PEDIDO_MANTENIMIENTO') then
        raise exception 'Una incidencia o un pedido de mantenimiento necesitan el plan';
      end if;
      if p_cambios ? 'centro_id' then
        select c.id into n.centro_id from public.centros c where c.id = (p_cambios ->> 'centro_id')::bigint;
        if n.centro_id is null then raise exception 'Hay que indicar el plan o el centro'; end if;
      end if;
    end if;
  end if;

  -- Antes y después, solo de lo que cambia.
  for k in select unnest(array['tipo', 'plan_id', 'centro_id', 'quien_llama', 'telefono', 'descripcion', 'resolucion']) loop
    if to_jsonb(v) -> k is distinct from to_jsonb(n) -> k then
      v_antes := v_antes || jsonb_build_object(k, to_jsonb(v) -> k);
      v_despues := v_despues || jsonb_build_object(k, to_jsonb(n) -> k);
    end if;
  end loop;
  if v_despues = '{}'::jsonb then
    raise exception 'No hay cambios';
  end if;

  update public.avisos
     set tipo = n.tipo, plan_id = n.plan_id, centro_id = n.centro_id, quien_llama = n.quien_llama,
         telefono = n.telefono, descripcion = n.descripcion, resolucion = n.resolucion
   where id = v.id;

  perform public.fn_evento_registrar(
    p_clave, 'aviso_editar', 'avisos', v.id::text,
    jsonb_build_object('antes', v_antes, 'despues', v_despues, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v.id;
end;
$function$;
