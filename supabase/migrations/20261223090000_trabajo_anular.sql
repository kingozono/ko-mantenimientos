-- SAT-KO · Anular un trabajo (encargo de administración del 23/12/2026: «quiero disponer de un botón para anular los
-- trabajos»). Repositorio público: sin datos.
--
-- Hasta hoy ninguna función pasaba un trabajo a ANULADO: la oficina solo podía cambiar el estado a mano en la tabla, sin
-- evento, sin motivo y sin tocar sus visitas. fn_trabajo_anular lo hace en UNA operación:
--   · solo administración; motivo obligatorio (mínimo 5 caracteres);
--   · solo un trabajo ABIERTO (uno CERRADO se rectifica, no se anula; uno ANULADO ya lo está);
--   · no se anula si hay equipos fuera del cliente (recogidos, en el taller, o terminados sin entregar en un trabajo de
--     taller o recibidos en el taller), si hay un transporte previsto o en camino, ni si tiene un servicio REALIZADO
--     vigente (eso se rectifica antes);
--   · el servicio PARCIAL vigente, si lo hay, queda anulado con su rectificación (autor y motivo), igual que hace
--     fn_rectificar con un servicio: el plan deja de estar en PARCIAL — COMPLETAR;
--   · sus visitas en salidas no cerradas (preparadas, confirmadas o en curso) quedan canceladas con el mismo motivo; en
--     salidas confirmadas o en curso, con fn_parada_cancelar (la vía de siempre). Una visita ya empezada a registrar
--     impide la anulación;
--   · el trabajo pasa a ANULADO (el disparador trabajos_sellar_anulacion pone anulado_en) y queda el evento
--     `trabajo_anular` con el motivo, el estado anterior y los recuentos.
-- No toca equipos (sus filas quedan como estaban: en el cliente o entregadas), alcance, piezas, pedidos ni avisos.
-- Los pedidos ya generados los avisa v_pedidos_afectados («TRABAJO ANULADO»); desde esta migración ese aviso lleva
-- también quién lo anuló y por qué (del evento). El número T-nnnnn no se reutiliza: el siguiente trabajo sigue la
-- numeración (identidad), aunque se anulen los últimos.
-- Reintento con la misma clave: devuelve el mismo trabajo sin repetir nada. Misma clave con otros datos: se rechaza.
-- pg_safeupdate: todo UPDATE lleva WHERE.
-- Integrar NO aplica nada: aplicarla requiere el «aprobado» expreso de administración.
-- Vuelta atrás: supabase/vueltas/vuelta_20261223090000_trabajo_anular.sql (ensayo: ensayo_vuelta_20261223090000.sql).

create function public.fn_trabajo_anular(
  p_clave uuid, p_trabajo_id bigint, p_motivo text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien     record;
  v_prev      text;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_origen    text := case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end;
  v_huella    text;
  v_t         public.trabajos;
  v_fuera     bigint;
  v_trans     integer;
  v_parcial   public.servicios;
  v_rect      bigint;
  v_par       record;
  v_canceladas bigint[] := '{}';
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  -- Reintentos simultáneos con la misma clave: de uno en uno; el segundo ve lo que dejó el primero
  -- (mismo cerrojo que 20261215130000_cerrojo_por_clave.sql).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sat-ko:' || p_clave::text, 0));

  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración anula trabajos';
  end if;

  v_huella := md5(jsonb_build_array('trabajo_anular', p_trabajo_id, v_motivo)::text);
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_anular', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  if length(v_motivo) < 5 then
    raise exception 'Para anular un trabajo hay que escribir el motivo (mínimo 5 caracteres)';
  end if;

  -- Mismo bloqueo del trabajo que cierre, entrega, resultado y rectificación.
  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', p_trabajo_id;
  end if;
  if v_t.estado = 'CERRADO' then
    raise exception 'El trabajo T-% está cerrado: se rectifica, no se anula', lpad(v_t.id::text, 5, '0');
  end if;
  if v_t.estado <> 'ABIERTO' then
    raise exception 'El trabajo T-% ya está anulado', lpad(v_t.id::text, 5, '0');
  end if;

  -- Equipos fuera del cliente: no se anula un trabajo con equipos que hay que devolver.
  select coalesce(sum(te.cantidad), 0) into v_fuera
    from public.trabajo_equipos te
   where te.trabajo_id = v_t.id and not te.anulado
     and (te.situacion in ('RECOGIDO', 'EN_TALLER')
          or (te.situacion in ('PARCIAL', 'TERMINADO') and (v_t.donde_se_hace = 'TALLER' or te.recibido_en is not null)));
  if v_fuera > 0 then
    raise exception 'No se puede anular: el trabajo tiene % equipo(s) fuera del cliente (recogidos, en el taller o terminados sin entregar). Entrégalos o rectifica antes de anular', v_fuera;
  end if;

  select count(*) into v_trans
    from public.transportes tr
   where tr.trabajo_id = v_t.id and tr.estado in ('PREVISTO', 'EN_CAMINO');
  if v_trans > 0 then
    raise exception 'No se puede anular: el trabajo tiene % transporte(s) previsto(s) o en camino. Anúlalos o recíbelos antes', v_trans;
  end if;

  if exists (select 1 from public.servicios s
              where s.trabajo_id = v_t.id and s.resultado = 'REALIZADO' and not s.anulado) then
    raise exception 'No se puede anular: el trabajo tiene registrado su servicio REALIZADO. Rectifícalo antes o cierra el trabajo';
  end if;

  -- Servicio PARCIAL vigente: se anula con su rectificación, como fn_rectificar con un servicio.
  select * into v_parcial from public.servicios s
   where s.trabajo_id = v_t.id and s.resultado = 'PARCIAL' and not s.anulado
   for update;
  if found then
    update public.servicios set anulado = true where id = v_parcial.id;
    insert into public.rectificaciones (tabla, registro_id, motivo, autor)
    values ('servicios', v_parcial.id, 'Trabajo anulado: ' || v_motivo, v_quien.autor)
    returning id into v_rect;
  end if;

  -- Visitas del trabajo en salidas no cerradas: se cancelan con el mismo motivo.
  for v_par in
    select p.id, p.orden, s.estado as salida_estado, s.fecha
      from public.paradas p
      join public.salidas s on s.id = p.salida_id
     where p.trabajo_id = v_t.id
       and s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO')
       and p.cancelada_en is null
       and p.confirmacion <> 'APLAZADA'
     order by p.id
  loop
    if public.fn_parada_iniciada(v_par.id) then
      raise exception 'No se puede anular: la visita % de la salida del % ya se ha empezado a registrar',
        v_par.orden, to_char(v_par.fecha, 'DD/MM/YYYY');
    end if;
    if v_par.salida_estado in ('CONFIRMADA', 'EN_CURSO') then
      perform public.fn_parada_cancelar(
        md5('trabajo_anular:' || p_clave::text || ':parada:' || v_par.id)::uuid,
        v_par.id, 'Trabajo anulado: ' || v_motivo, v_quien.autor, v_origen);
    else
      -- Salida PREPARADA: fn_parada_cancelar solo admite salidas en curso; se cancela con las mismas columnas y el
      -- mismo evento.
      update public.paradas
         set cancelada_en = now(), cancelada_por = v_quien.autor, cancelada_motivo = 'Trabajo anulado: ' || v_motivo
       where id = v_par.id;
      perform public.fn_evento_registrar(
        md5('trabajo_anular:' || p_clave::text || ':parada:' || v_par.id)::uuid,
        'parada_cancelar', 'paradas', v_par.id::text,
        jsonb_build_object('salida_id', (select p.salida_id from public.paradas p where p.id = v_par.id),
                           'plan_id', v_t.plan_id, 'trabajo_id', v_t.id,
                           'motivo', 'Trabajo anulado: ' || v_motivo, 'salida_estado', v_par.salida_estado),
        v_origen, v_quien.autor);
    end if;
    v_canceladas := v_canceladas || v_par.id;
  end loop;

  update public.trabajos set estado = 'ANULADO' where id = v_t.id;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_anular', 'trabajos', v_t.id::text,
    jsonb_build_object('motivo', v_motivo, 'estado_anterior', v_t.estado, 'plan_id', v_t.plan_id, 'tipo', v_t.tipo,
                       'paradas_canceladas', to_jsonb(v_canceladas),
                       'n_paradas_canceladas', coalesce(array_length(v_canceladas, 1), 0),
                       'servicio_parcial_anulado', v_parcial.id, 'rectificacion_id', v_rect,
                       'peticion', v_huella),
    v_origen, v_quien.autor);
  return v_t.id;
end $$;

revoke all on function public.fn_trabajo_anular(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_anular(uuid, bigint, text, uuid, text) to authenticated;

comment on function public.fn_trabajo_anular(uuid, bigint, text, uuid, text) is
  'Anula un trabajo ABIERTO (solo administración, con motivo): cancela sus visitas en salidas no cerradas y su PARCIAL vigente.';

-- Aviso de pedidos afectados: el «TRABAJO ANULADO» lleva quién y por qué, del evento trabajo_anular (si lo hay; un
-- trabajo anulado a mano antes de esta función sigue saliendo, sin autor ni motivo). Mismas columnas y mismo resto.
create or replace view public.v_pedidos_afectados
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
  select t.id, 'TRABAJO ANULADO', t.anulado_en, ea.autor, ea.motivo
  from public.trabajos t
  left join lateral (
    select e.autor, e.datos ->> 'motivo' as motivo
    from public.eventos e
    where e.tipo = 'trabajo_anular' and e.tabla = 'trabajos' and e.registro_id = t.id::text
    order by e.id desc
    limit 1
  ) ea on true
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
