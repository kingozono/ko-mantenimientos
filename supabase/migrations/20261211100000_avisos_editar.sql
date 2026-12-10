-- KO-MTO · Encargo #299 · Editar avisos (decisión de administración del 10/12/2026).
-- Oficina y administración corrigen un aviso ya apuntado:
--   · quién llama, teléfono y descripción, siempre (abierto o cerrado); la resolución, si está cerrado;
--   · tipo y plan (o centro), solo con el aviso ABIERTO, entre INCIDENCIA, PEDIDO_MANTENIMIENTO y PRESUPUESTO,
--     con las mismas reglas que al registrarlo. Una REPARACIÓN no cambia de tipo ni de plan (ya abrió un trabajo).
-- El efecto en la prioridad se recalcula solo (fn_avisos_efecto lee el aviso vigente). Nada se borra: un evento
-- «aviso_editar» guarda el antes y el después de lo que cambió. Clave de operación + huella: un reintento no duplica.
-- El técnico no edita. Sin permisos de escritura directa sobre la tabla (RLS sin cambios).
-- Repositorio público: sin datos.

create function public.fn_aviso_editar(
  p_clave uuid, p_aviso_id bigint, p_cambios jsonb, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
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
    if v.tipo = 'REPARACION' then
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
$$;

revoke all on function public.fn_aviso_editar(uuid, bigint, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_aviso_editar(uuid, bigint, jsonb, uuid, text) to authenticated;
