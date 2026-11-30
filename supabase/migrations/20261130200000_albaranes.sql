-- KO-MTO · Encargo #14 · Albaranes del ERP: vinculación (maestro §5).
-- · Importar: un lote de albaranes (ya leído por la app) entra una sola vez; reimportar = cero cambios.
-- · Propuesta: un albarán de serie 2 del mismo plan, entre la recogida y 30 días después de la
--   entrega, se propone para el servicio ya registrado (v_albaranes_propuestas).
-- · Vincular: une el albarán al servicio. Nunca crea otro servicio ni mueve el vencimiento
--   (un albarán importado no renueva nunca; uno vinculado tampoco). Fuera de plazo es manual y
--   queda en el historial con los días de retraso.
-- · Sin servicio que lo explique: servicio nuevo marcado para revisión.
-- · Entregar: los equipos terminados pasan a entregados (cierra la ventana de la propuesta).
-- Solo administración vincula, importa o crea el servicio por albarán.
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- Rol de quien opera: con sesión manda auth.uid(); p_autor solo cuenta sin sesión.
-- ---------------------------------------------------------------------------
create function public.fn_autor_rol(p_autor uuid, out autor uuid, out rol text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  autor := coalesce(auth.uid(), p_autor);
  if autor is not null then
    select u.rol into rol from public.usuarios u where u.id = autor and u.activo;
    if rol is null then
      raise exception 'Usuario sin perfil activo';
    end if;
  end if;
end $$;

revoke all on function public.fn_autor_rol(uuid) from public, anon;
grant execute on function public.fn_autor_rol(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Entregar equipos terminados
-- ---------------------------------------------------------------------------
create function public.fn_trabajo_entregar(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
  p_filas bigint[] default null,          -- null = todas las filas terminadas del trabajo
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prev text;
  v_n    integer;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::integer;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);
  if exists (select 1 from public.trabajo_equipos te
             where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
               and (p_filas is null or te.id = any (p_filas)) and te.terminado_en > p_fecha) then
    raise exception 'No se puede entregar antes de terminar';
  end if;

  update public.trabajo_equipos te
     set situacion = 'ENTREGADO', entregado_en = p_fecha, actualizado_por = p_autor, actualizado_en = now()
   where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
     and (p_filas is null or te.id = any (p_filas));
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'No hay equipos terminados que entregar';
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_entregar', 'trabajos', v_n::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'fecha', p_fecha, 'filas', v_n), p_origen, p_autor);
  return v_n;
end $$;

revoke all on function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text) from public, anon;
grant execute on function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Ventana en que un albarán se propone para el servicio de un trabajo
-- desde = recogida (o apertura); hasta = entrega + 30 días. Entrega: la de todos los equipos; en el
-- centro o sin filas de equipos (sin cantidad), el día del último terminado o, si no lo hay, el del
-- REALIZADO. Sin entrega todavía, la ventana sigue abierta (hasta = null).
-- ---------------------------------------------------------------------------
create view public.v_trabajos_ventana_albaran
with (security_invoker = true) as
with recogida as (
  select e.registro_id::bigint as trabajo_id, min((e.datos ->> 'fecha')::date) as fecha
  from public.eventos e
  where e.tipo = 'trabajo_recoger'
  group by e.registro_id
),
equipos as (
  select te.trabajo_id,
         sum(te.cantidad)                                                as total,
         sum(te.cantidad) filter (where te.situacion = 'ENTREGADO')      as entregados,
         max(te.entregado_en)                                            as ultima_entrega
  from public.trabajo_equipos te
  where not te.anulado
  group by te.trabajo_id
),
realizado as (
  select s.trabajo_id, coalesce(s.fecha_renovacion, s.fecha) as fecha
  from public.servicios s
  where s.trabajo_id is not null and s.resultado = 'REALIZADO' and not s.anulado
),
fechas as (
  select
    t.id                                              as trabajo_id,
    t.plan_id,
    coalesce(r.fecha, (t.abierto_en at time zone 'Europe/Madrid')::date) as desde,
    case
      when e.total > 0 and e.entregados = e.total then e.ultima_entrega
      when (t.donde_se_hace = 'CENTRO' or coalesce(e.total, 0) = 0) and re.trabajo_id is not null
        then coalesce(p.fecha_ultimo_terminado, re.fecha)
    end                                               as entrega
  from public.trabajos t
  left join recogida r on r.trabajo_id = t.id
  left join equipos e on e.trabajo_id = t.id
  left join realizado re on re.trabajo_id = t.id
  left join public.v_trabajos_progreso p on p.trabajo_id = t.id
  where t.estado <> 'ANULADO'
)
select f.trabajo_id, f.plan_id, f.desde, f.entrega, f.entrega + 30 as hasta
from fechas f;

revoke all on public.v_trabajos_ventana_albaran from public, anon;
grant select on public.v_trabajos_ventana_albaran to authenticated;

-- ---------------------------------------------------------------------------
-- Propuestas: albaranes importados de serie 2 sin vincular con un servicio que los explica
-- (REALIZADO antes que PARCIAL; el más reciente primero).
-- ---------------------------------------------------------------------------
create view public.v_albaranes_propuestas
with (security_invoker = true) as
select distinct on (a.id)
  a.id          as albaran_id,
  a.serie,
  a.numero,
  a.fecha,
  a.plan_id,
  s.id          as servicio_id,
  s.resultado,
  s.trabajo_id,
  v.desde,
  v.hasta
from public.albaranes a
join public.servicios s
  on s.plan_id = a.plan_id and not s.anulado and s.trabajo_id is not null
 and s.resultado in ('REALIZADO', 'PARCIAL')
join public.v_trabajos_ventana_albaran v on v.trabajo_id = s.trabajo_id
where a.origen = 'IMPORTADO'
  and a.serie = '2'
  and a.servicio_id is null
  and a.fecha >= v.desde
  and (v.hasta is null or a.fecha <= v.hasta)
order by a.id, (s.resultado = 'REALIZADO') desc, s.fecha desc, s.id desc;

revoke all on public.v_albaranes_propuestas from public, anon;
grant select on public.v_albaranes_propuestas to authenticated;

-- ---------------------------------------------------------------------------
-- Importar un lote de albaranes del ERP
-- p_lote: [{serie, numero, fecha, cliente (código ERP), plan_id («Su Ref.»), unidades, importe, conceptos}]
-- Un albarán ya importado (misma serie y número) no se toca. Devuelve {nuevos, repetidos, sin_plan}.
-- ---------------------------------------------------------------------------
create function public.fn_albaranes_importar(
  p_clave uuid, p_lote jsonb, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_quien    record;
  v_nuevos   integer := 0;
  v_total    integer;
  v_sin_plan integer := 0;
  v_fila     jsonb;
  v_plan     text;
  v_id       bigint;
  v_res      jsonb;
begin
  if exists (select 1 from public.eventos e where e.clave_operacion = p_clave) then
    return (select e.datos -> 'resultado' from public.eventos e where e.clave_operacion = p_clave);
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración importa albaranes';
  end if;
  if jsonb_typeof(p_lote) is distinct from 'array' then
    raise exception 'El lote de albaranes tiene que ser una lista';
  end if;
  v_total := jsonb_array_length(p_lote);

  for v_fila in select x from jsonb_array_elements(p_lote) as x loop
    if coalesce(v_fila ->> 'numero', '') = '' or (v_fila ->> 'fecha') is null then
      raise exception 'Albarán sin número o sin fecha: %', coalesce(v_fila ->> 'numero', '?');
    end if;
    select p.id into v_plan from public.planes p where p.id = nullif(trim(v_fila ->> 'plan_id'), '');
    v_id := null;
    insert into public.albaranes (serie, numero, fecha, cliente_id, plan_id, unidades, importe, conceptos, origen)
    values (
      coalesce(nullif(trim(v_fila ->> 'serie'), ''), '2'),
      trim(v_fila ->> 'numero'),
      (v_fila ->> 'fecha')::date,
      (select c.id from public.clientes c where c.codigo_erp = nullif(trim(v_fila ->> 'cliente'), '')),
      v_plan,
      (v_fila ->> 'unidades')::integer,
      (v_fila ->> 'importe')::numeric,
      v_fila ->> 'conceptos',
      'IMPORTADO')
    on conflict (serie, numero) do nothing
    returning id into v_id;
    if v_id is not null then
      v_nuevos := v_nuevos + 1;
      if v_plan is null then
        v_sin_plan := v_sin_plan + 1;
      end if;
    end if;
  end loop;

  v_res := jsonb_build_object('nuevos', v_nuevos, 'repetidos', v_total - v_nuevos, 'sin_plan', v_sin_plan);
  perform public.fn_evento_registrar(
    p_clave, 'albaranes_importar', 'albaranes', null,
    jsonb_build_object('resultado', v_res), p_origen, v_quien.autor);
  return v_res;
end $$;

revoke all on function public.fn_albaranes_importar(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_albaranes_importar(uuid, jsonb, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Vincular un albarán a un servicio ya registrado (no crea servicio ni mueve el vencimiento)
-- Dentro de la ventana: vínculo propuesto. Fuera: vínculo manual con los días de retraso
-- (días entre la entrega y el albarán).
-- ---------------------------------------------------------------------------
create function public.fn_albaran_vincular(
  p_clave uuid, p_albaran_id bigint, p_servicio_id bigint,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_quien   record;
  v_alb     public.albaranes;
  v_serv    public.servicios;
  v_ven     record;
  v_manual  boolean;
  v_dias    integer;
begin
  if public.fn_evento_existente(p_clave) is not null then
    return p_albaran_id;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración vincula albaranes';
  end if;

  select * into v_serv from public.servicios s where s.id = p_servicio_id;
  if not found or v_serv.anulado then
    raise exception 'El servicio % no existe o está anulado', p_servicio_id;
  end if;
  select * into v_alb from public.albaranes a where a.id = p_albaran_id for update;
  if not found then
    raise exception 'El albarán % no existe', p_albaran_id;
  end if;
  if v_alb.servicio_id is not null then
    raise exception 'El albarán ya está vinculado al servicio %', v_alb.servicio_id;
  end if;
  if v_alb.plan_id is not null and v_alb.plan_id <> v_serv.plan_id then
    raise exception 'El albarán es del plan % y el servicio del plan %', v_alb.plan_id, v_serv.plan_id;
  end if;

  select * into v_ven from public.v_trabajos_ventana_albaran v where v.trabajo_id = v_serv.trabajo_id;
  v_manual := not (v_alb.origen = 'IMPORTADO' and v_alb.serie = '2' and v_ven.trabajo_id is not null
                   and v_alb.fecha >= v_ven.desde and (v_ven.hasta is null or v_alb.fecha <= v_ven.hasta));
  if v_manual and v_ven.entrega is not null then
    v_dias := v_alb.fecha - v_ven.entrega;
  end if;

  update public.albaranes
     set servicio_id = v_serv.id, plan_id = coalesce(plan_id, v_serv.plan_id),
         vinculado_en = now(), vinculado_por = v_quien.autor,
         vinculo_manual = v_manual, dias_retraso = v_dias
   where id = v_alb.id;

  perform public.fn_evento_registrar(
    p_clave, 'albaran_vincular', 'albaranes', v_alb.id::text,
    jsonb_build_object('servicio_id', v_serv.id, 'manual', v_manual, 'dias_retraso', v_dias),
    p_origen, v_quien.autor);
  return v_alb.id;
end $$;

revoke all on function public.fn_albaran_vincular(uuid, bigint, bigint, uuid, text) from public, anon;
grant execute on function public.fn_albaran_vincular(uuid, bigint, bigint, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Albarán sin servicio que lo explique (p. ej. mantenimiento hecho fuera de la app):
-- servicio nuevo REALIZADO, marcado para revisión, y el albarán vinculado a él.
-- No se permite si hay un servicio propuesto: entonces se vincula.
-- ---------------------------------------------------------------------------
create function public.fn_albaran_sin_servicio(
  p_clave uuid, p_albaran_id bigint, p_tipo text default 'MANTENIMIENTO', p_notas text default null,
  p_confirmar_nuevo boolean default false,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_alb    public.albaranes;
  v_id     bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración crea servicios desde un albarán';
  end if;

  select * into v_alb from public.albaranes a where a.id = p_albaran_id for update;
  if not found then
    raise exception 'El albarán % no existe', p_albaran_id;
  end if;
  if v_alb.servicio_id is not null then
    raise exception 'El albarán ya está vinculado al servicio %', v_alb.servicio_id;
  end if;
  if v_alb.plan_id is null then
    raise exception 'El albarán no tiene plan: indica su plan antes de crear el servicio';
  end if;
  if exists (select 1 from public.v_albaranes_propuestas pr where pr.albaran_id = v_alb.id) then
    raise exception 'Hay un servicio que explica este albarán: vincúlalo en lugar de crear otro';
  end if;
  -- Un albarán tardío no es un servicio nuevo: si cae dentro del periodo que cubre un servicio de un
  -- trabajo del plan (desde la recogida hasta su renovación + periodicidad), se vincula a mano a ese
  -- servicio. Crear otro exige que administración lo confirme expresamente, con nota.
  if not p_confirmar_nuevo and exists (
    select 1
    from public.servicios s
    join public.v_trabajos_ventana_albaran v on v.trabajo_id = s.trabajo_id
    join public.planes pl on pl.id = s.plan_id
    where s.plan_id = v_alb.plan_id and not s.anulado and s.trabajo_id is not null
      and s.resultado in ('REALIZADO', 'PARCIAL')
      and v_alb.fecha >= v.desde
      and v_alb.fecha < (coalesce(s.fecha_renovacion, s.fecha)
                         + make_interval(months => coalesce(s.periodicidad_confirmada, pl.periodicidad_meses, 12)))::date
  ) then
    raise exception 'Hay un servicio del plan que puede explicarlo: vincúlalo a mano';
  end if;
  if p_confirmar_nuevo and length(trim(coalesce(p_notas, ''))) = 0 then
    raise exception 'Para crear otro servicio pese a haber uno que puede explicarlo, indica el motivo en la nota';
  end if;

  insert into public.servicios (plan_id, tipo, resultado, fecha, fecha_renovacion, origen, revisar, notas, creado_por)
  values (v_alb.plan_id, p_tipo, 'REALIZADO', v_alb.fecha,
          case when p_tipo = 'MANTENIMIENTO' then v_alb.fecha end,
          'EXTERNO_REVISAR', true, p_notas, v_quien.autor)
  returning id into v_id;

  update public.albaranes
     set servicio_id = v_id, vinculado_en = now(), vinculado_por = v_quien.autor
   where id = v_alb.id;

  perform public.fn_evento_registrar(
    p_clave, 'albaran_sin_servicio', 'servicios', v_id::text,
    jsonb_build_object('albaran_id', v_alb.id, 'tipo', p_tipo, 'confirmado_nuevo', p_confirmar_nuevo), p_origen, v_quien.autor);
  return v_id;
end $$;

revoke all on function public.fn_albaran_sin_servicio(uuid, bigint, text, text, boolean, uuid, text) from public, anon;
grant execute on function public.fn_albaran_sin_servicio(uuid, bigint, text, text, boolean, uuid, text) to authenticated;
