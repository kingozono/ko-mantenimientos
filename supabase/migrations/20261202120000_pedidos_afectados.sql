-- KO-MTO · Encargo #51 · Pedidos afectados por una rectificación.
-- Un fichero de pedidos queda afectado si, después de generarlo, uno de sus trabajos se rectifica,
-- se le ajusta el alcance o se anula. Qué hacer:
--   GENERADO (aún no importado en el ERP) → REGENERAR: basta generar otro fichero con ese trabajo.
--   IMPORTADO_LIDER (ya importado)        → REVISAR EN EL ERP: el pedido ya existe allí.
-- Si ya se generó un fichero más reciente con ese trabajo después del cambio, el aviso desaparece.
-- No se escribe en el ERP. Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- Marcar un fichero como importado en el ERP (solo administración / oficina)
-- ---------------------------------------------------------------------------
create function public.fn_pedidos_marcar_importado(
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
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo la oficina marca ficheros de pedidos como importados';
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

revoke all on function public.fn_pedidos_marcar_importado(uuid, bigint, timestamptz, uuid, text) from public, anon;
grant execute on function public.fn_pedidos_marcar_importado(uuid, bigint, timestamptz, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Aviso: ficheros afectados y qué hacer
-- ---------------------------------------------------------------------------
create view public.v_pedidos_afectados
with (security_invoker = true) as
with cambios as (
  -- Rectificaciones (con su momento)
  select (e.datos ->> 'trabajo_id')::bigint as trabajo_id,
         'RECTIFICACION'::text as cambio,
         e.registrado_en as cambiado_en,
         e.autor,
         e.datos ->> 'motivo' as motivo
  from public.eventos e
  where e.tipo = 'rectificar' and e.datos ? 'trabajo_id' and e.datos ->> 'trabajo_id' is not null
  union all
  -- Ajustes de alcance
  select e.registro_id::bigint, 'AJUSTE DE ALCANCE', e.registrado_en, e.autor, e.datos ->> 'motivo'
  from public.eventos e
  where e.tipo = 'trabajo_alcance_ajustar'
  union all
  -- Trabajo anulado: cuenta como cambio posterior a cualquier fichero
  select t.id, 'TRABAJO ANULADO', null::timestamptz, null::uuid, null::text
  from public.trabajos t
  where t.estado = 'ANULADO'
)
select
  f.id                    as fichero_id,
  f.nombre_fichero,
  f.estado                as estado_fichero,
  f.generado_en,
  f.importado_en,
  c.trabajo_id,
  t.plan_id,
  c.cambio,
  c.cambiado_en,
  c.autor,
  c.motivo,
  case f.estado when 'GENERADO' then 'REGENERAR' else 'REVISAR EN EL ERP' end as accion
from public.pedidos_ficheros f
cross join lateral unnest(f.trabajo_ids) as ft(trabajo_id)
join cambios c on c.trabajo_id = ft.trabajo_id
join public.trabajos t on t.id = c.trabajo_id
where f.estado <> 'ANULADO'
  and (c.cambiado_en is null or c.cambiado_en > f.generado_en)
  -- Ya regenerado: hay un fichero posterior al cambio con ese trabajo
  and not exists (
    select 1 from public.pedidos_ficheros f2
    where f2.id <> f.id and f2.estado <> 'ANULADO'
      and c.trabajo_id = any (f2.trabajo_ids)
      and f2.generado_en > f.generado_en
      and (c.cambiado_en is null or f2.generado_en > c.cambiado_en)
      and c.cambio <> 'TRABAJO ANULADO'
  );

revoke all on public.v_pedidos_afectados from public, anon;
grant select on public.v_pedidos_afectados to authenticated;
