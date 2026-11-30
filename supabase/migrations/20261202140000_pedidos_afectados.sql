-- KO-MTO · Encargo #51 · Pedidos afectados por una rectificación.
-- Va después de 20261202130000_permisos_tablas (concede aquí el permiso de lectura de la vista).
-- Un fichero de pedidos queda afectado si, después de generarlo, uno de sus trabajos se rectifica,
-- se le ajusta el alcance o se anula. Qué hacer:
--   GENERADO (aún no importado en el ERP) → REGENERAR: basta generar otro fichero con ese trabajo
--     (el aviso desaparece). Si el trabajo se anuló → RETIRAR el fichero (fn_pedidos_retirar) y,
--     si quedan trabajos vigentes, generar otro con ellos.
--   IMPORTADO_LIDER (ya importado)        → REVISAR EN EL ERP: el pedido ya existe allí. El aviso
--     sigue aunque se genere otro fichero, hasta confirmar la revisión (fn_pedidos_confirmar_revision).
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

revoke all on function public.fn_pedidos_marcar_importado(uuid, bigint, timestamptz, uuid, text) from public, anon;
grant execute on function public.fn_pedidos_marcar_importado(uuid, bigint, timestamptz, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Momento de la anulación de un trabajo (lo pone la base de datos, no quien edita)
-- ---------------------------------------------------------------------------
alter table public.trabajos add column anulado_en timestamptz;

create function public.fn_trabajo_sellar_anulacion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.estado = 'ANULADO' then
    if tg_op = 'UPDATE' and old.estado = 'ANULADO' then
      new.anulado_en := old.anulado_en;          -- ya anulado: no se toca
    else
      new.anulado_en := clock_timestamp();       -- se anula ahora
    end if;
  else
    new.anulado_en := null;
  end if;
  return new;
end $$;

revoke all on function public.fn_trabajo_sellar_anulacion() from public, anon, authenticated;

create trigger trabajos_sellar_anulacion
  before insert or update on public.trabajos
  for each row execute function public.fn_trabajo_sellar_anulacion();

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
  -- Trabajo anulado, con su momento (sin momento: anulado antes de existir anulado_en, cuenta siempre)
  select t.id, 'TRABAJO ANULADO', t.anulado_en, null::uuid, null::text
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
  case
    when f.estado = 'GENERADO' and c.cambio = 'TRABAJO ANULADO' then 'RETIRAR Y REGENERAR SIN ESE TRABAJO'
    when f.estado = 'GENERADO' then 'REGENERAR'
    else 'REVISAR EN EL ERP'
  end as accion
from public.pedidos_ficheros f
cross join lateral unnest(f.trabajo_ids) as ft(trabajo_id)
join cambios c on c.trabajo_id = ft.trabajo_id
join public.trabajos t on t.id = c.trabajo_id
where f.estado <> 'ANULADO'
  and (c.cambiado_en is null or c.cambiado_en > f.generado_en)
  -- Pendiente de importar y ya regenerado: hay un fichero posterior al cambio con ese trabajo.
  -- (No vale para un fichero ya importado: el pedido sigue en el ERP hasta que se revise allí.)
  and not (f.estado = 'GENERADO' and c.cambio <> 'TRABAJO ANULADO' and exists (
    select 1 from public.pedidos_ficheros f2
    where f2.id <> f.id and f2.estado <> 'ANULADO'
      and c.trabajo_id = any (f2.trabajo_ids)
      and f2.generado_en > f.generado_en
      and (c.cambiado_en is null or f2.generado_en > c.cambiado_en)))
  -- Importado y revisado en el ERP después del cambio
  and not (f.estado = 'IMPORTADO_LIDER' and exists (
    select 1 from public.eventos r
    where r.tipo = 'pedidos_confirmar_revision' and r.registro_id = f.id::text
      and (c.cambiado_en is null or r.registrado_en >= c.cambiado_en)));

revoke all on public.v_pedidos_afectados from public, anon;
grant select on public.v_pedidos_afectados to authenticated;

-- ---------------------------------------------------------------------------
-- Retirar un fichero aún no importado (p. ej. con un trabajo anulado). Después, si quedan trabajos
-- vigentes, se genera otro con fn_pedidos_generar. Solo oficina.
-- ---------------------------------------------------------------------------
create function public.fn_pedidos_retirar(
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
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo la oficina retira ficheros de pedidos';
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

revoke all on function public.fn_pedidos_retirar(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_pedidos_retirar(uuid, bigint, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Confirmar que se revisó en el ERP un fichero ya importado: los avisos de cambios anteriores a la
-- confirmación desaparecen. Solo oficina.
-- ---------------------------------------------------------------------------
create function public.fn_pedidos_confirmar_revision(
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
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo la oficina confirma revisiones de pedidos';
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

revoke all on function public.fn_pedidos_confirmar_revision(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_pedidos_confirmar_revision(uuid, bigint, text, uuid, text) to authenticated;
