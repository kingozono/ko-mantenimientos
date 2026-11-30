-- KO-MTO · Encargo #10 · Trabajos, alcance y equipos (cuatro formas de detalle).
-- Operaciones: abrir, recoger, identificar, terminar, cambiar situación (en taller / parcial)
-- y ajustar alcance (motivo obligatorio). Cada operación deja una fila en `eventos` con autor
-- y una clave de operación: repetir la misma clave no repite la operación (modo avión).
-- Vista v_trabajos_progreso: alcance vigente, terminados, pendientes, completo y fecha del
-- último equipo terminado (la que renueva el plan, encargo #11).
-- Funciones SECURITY INVOKER: respetan los permisos por fila de quien llama.
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- Eventos: idempotencia
-- ---------------------------------------------------------------------------

-- Devuelve el registro creado por una operación ya registrada, o null si es nueva.
create function public.fn_evento_existente(p_clave uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select e.registro_id from public.eventos e where e.clave_operacion = p_clave;
$$;

create function public.fn_evento_registrar(
  p_clave uuid, p_tipo text, p_tabla text, p_registro text,
  p_datos jsonb, p_origen text, p_autor uuid
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
  values (p_clave, p_tipo, p_tabla, p_registro, coalesce(p_datos, '{}'::jsonb), p_origen, p_autor);
$$;

-- Comprueba que el trabajo existe y está abierto; lo bloquea para la operación.
create function public.fn_trabajo_abierto(p_trabajo_id bigint)
returns public.trabajos
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.trabajos;
begin
  select * into v from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe (o la fila de equipos no existe)', coalesce(p_trabajo_id::text, '?');
  end if;
  if v.estado <> 'ABIERTO' then
    raise exception 'El trabajo % no está abierto (estado %)', p_trabajo_id, v.estado;
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- Abrir trabajo: guarda el alcance inicial
-- ---------------------------------------------------------------------------

create function public.fn_trabajo_abrir(
  p_clave          uuid,
  p_plan_id        text,
  p_tipo           text,
  p_nivel_detalle  text,
  p_cantidad       integer  default null,
  p_descripcion    text     default null,
  p_equipos        bigint[] default '{}',
  p_autor          uuid     default null,
  p_origen         text     default 'OFICINA'
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prev   text;
  v_id     bigint;
  v_donde  text;
  v_n      integer := coalesce(cardinality(p_equipos), 0);
  v_total  integer;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  select p.donde_se_hace into v_donde from public.planes p where p.id = p_plan_id;
  if not found then
    raise exception 'El plan % no existe', p_plan_id;
  end if;
  if p_nivel_detalle in ('CANTIDAD', 'MIXTO') and p_cantidad is null then
    raise exception 'El nivel % necesita la cantidad prevista', p_nivel_detalle;
  end if;
  if p_cantidad is not null and v_n > p_cantidad then
    raise exception 'Hay % equipos identificados y la cantidad prevista es %', v_n, p_cantidad;
  end if;

  -- Alcance: la cantidad prevista; si solo hay identificados, su número; sin cantidad, null.
  v_total := coalesce(p_cantidad, nullif(v_n, 0));

  insert into public.trabajos (plan_id, tipo, donde_se_hace)
  values (p_plan_id, p_tipo, v_donde)
  returning id into v_id;

  insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, descripcion, autor)
  values (v_id, 'INICIAL', p_nivel_detalle, v_total, p_descripcion, p_autor);

  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
  select v_id, e, 1, p_autor from unnest(p_equipos) as e;

  if p_cantidad is not null and p_cantidad > v_n then
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
    values (v_id, null, p_cantidad - v_n, p_autor);
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_abrir', 'trabajos', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'tipo', p_tipo, 'nivel_detalle', p_nivel_detalle,
                       'cantidad', v_total, 'identificados', v_n),
    p_origen, p_autor);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Recoger: lo que estaba en el cliente pasa a recogido
-- ---------------------------------------------------------------------------

create function public.fn_trabajo_recoger(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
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
    return 0;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);

  update public.trabajo_equipos te
     set situacion = 'RECOGIDO', actualizado_por = p_autor, actualizado_en = now()
   where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'EN_CLIENTE';
  get diagnostics v_n = row_count;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_recoger', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('fecha', p_fecha, 'filas', v_n), p_origen, p_autor);
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Identificar un equipo del bloque sin identificar
-- ---------------------------------------------------------------------------

create function public.fn_trabajo_identificar(
  p_clave uuid, p_trabajo_id bigint, p_modelo text, p_numero_serie text default null,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prev    text;
  v_trabajo public.trabajos;
  v_centro  bigint;
  v_bloque  public.trabajo_equipos;
  v_equipo  bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);

  -- Primero un bloque que no esté terminado; si no, uno terminado.
  select * into v_bloque
  from public.trabajo_equipos te
  where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado
  order by (te.situacion in ('TERMINADO', 'ENTREGADO')), te.id
  limit 1
  for update;
  if not found then
    raise exception 'No quedan equipos sin identificar en el trabajo %; si es un equipo de más, ajusta antes el alcance', p_trabajo_id;
  end if;

  select p.centro_id into v_centro from public.planes p where p.id = v_trabajo.plan_id;

  insert into public.equipos (centro_id, modelo, numero_serie, alta_desde, creado_por)
  values (v_centro, p_modelo, p_numero_serie,
          case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, p_autor)
  returning id into v_equipo;

  insert into public.plan_equipos (plan_id, equipo_id) values (v_trabajo.plan_id, v_equipo);

  if v_bloque.cantidad > 1 then
    update public.trabajo_equipos set cantidad = cantidad - 1, actualizado_por = p_autor, actualizado_en = now()
     where id = v_bloque.id;
  else
    update public.trabajo_equipos set anulado = true, actualizado_por = p_autor, actualizado_en = now()
     where id = v_bloque.id;
  end if;

  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, terminado_en, entregado_en, actualizado_por)
  values (p_trabajo_id, v_equipo, 1, v_bloque.situacion, v_bloque.terminado_en, v_bloque.entregado_en, p_autor);

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_identificar', 'equipos', v_equipo::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'modelo', p_modelo, 'numero_serie', p_numero_serie),
    p_origen, p_autor);
  return v_equipo;
end $$;

-- ---------------------------------------------------------------------------
-- Terminar un equipo (o parte de un bloque)
-- ---------------------------------------------------------------------------

create function public.fn_trabajo_equipo_terminar(
  p_clave uuid, p_trabajo_equipo_id bigint, p_fecha date,
  p_cantidad integer default null, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prev text;
  v_te   public.trabajo_equipos;
  v_id   bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  -- Orden de bloqueo común a todas las operaciones: primero el trabajo, después sus equipos.
  perform public.fn_trabajo_abierto(
    (select te.trabajo_id from public.trabajo_equipos te where te.id = p_trabajo_equipo_id));
  select * into v_te from public.trabajo_equipos te where te.id = p_trabajo_equipo_id for update;
  if not found or v_te.anulado then
    raise exception 'La fila % de equipos del trabajo no existe o está anulada', p_trabajo_equipo_id;
  end if;
  if v_te.situacion in ('TERMINADO', 'ENTREGADO') then
    raise exception 'Ya está terminado';
  end if;
  if p_cantidad is not null and (v_te.equipo_id is not null or p_cantidad < 1 or p_cantidad > v_te.cantidad) then
    raise exception 'Cantidad % no válida para esta fila', p_cantidad;
  end if;

  if p_cantidad is not null and p_cantidad < v_te.cantidad then
    -- Se termina solo una parte del bloque: el resto sigue pendiente.
    update public.trabajo_equipos set cantidad = cantidad - p_cantidad, actualizado_por = p_autor, actualizado_en = now()
     where id = v_te.id;
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, terminado_en, actualizado_por)
    values (v_te.trabajo_id, null, p_cantidad, 'TERMINADO', p_fecha, p_autor)
    returning id into v_id;
  else
    update public.trabajo_equipos
       set situacion = 'TERMINADO', terminado_en = p_fecha, actualizado_por = p_autor, actualizado_en = now()
     where id = v_te.id;
    v_id := v_te.id;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_equipo_terminar', 'trabajo_equipos', v_id::text,
    jsonb_build_object('trabajo_id', v_te.trabajo_id, 'fecha', p_fecha, 'cantidad', coalesce(p_cantidad, v_te.cantidad)),
    p_origen, p_autor);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Cambiar situación sin terminar: en taller, o parcial (p. ej. espera una pieza)
-- ---------------------------------------------------------------------------

create function public.fn_trabajo_equipo_situacion(
  p_clave uuid, p_trabajo_equipo_id bigint, p_situacion text, p_nota text default null,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_te public.trabajo_equipos;
begin
  if public.fn_evento_existente(p_clave) is not null then
    return;
  end if;
  if p_situacion not in ('EN_TALLER', 'PARCIAL') then
    raise exception 'Situación % no permitida aquí (terminar y entregar tienen su propia operación)', p_situacion;
  end if;
  -- Orden de bloqueo común a todas las operaciones: primero el trabajo, después sus equipos.
  perform public.fn_trabajo_abierto(
    (select te.trabajo_id from public.trabajo_equipos te where te.id = p_trabajo_equipo_id));
  select * into v_te from public.trabajo_equipos te where te.id = p_trabajo_equipo_id for update;
  if not found or v_te.anulado then
    raise exception 'La fila % de equipos del trabajo no existe o está anulada', p_trabajo_equipo_id;
  end if;
  if v_te.situacion in ('TERMINADO', 'ENTREGADO') then
    raise exception 'Está terminado: para deshacerlo hay que rectificar';
  end if;

  update public.trabajo_equipos
     set situacion = p_situacion, actualizado_por = p_autor, actualizado_en = now()
   where id = v_te.id;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_equipo_situacion', 'trabajo_equipos', v_te.id::text,
    jsonb_build_object('trabajo_id', v_te.trabajo_id, 'situacion', p_situacion, 'nota', p_nota),
    p_origen, p_autor);
end $$;

-- ---------------------------------------------------------------------------
-- Ajustar alcance (motivo obligatorio)
-- ---------------------------------------------------------------------------

create function public.fn_trabajo_alcance_ajustar(
  p_clave uuid, p_trabajo_id bigint, p_cantidad integer, p_motivo text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_nivel   text;
  v_activos integer;
  v_exceso  integer;
  v_fila    record;
  v_quita   integer;
begin
  if public.fn_evento_existente(p_clave) is not null then
    return p_cantidad;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);
  if p_cantidad is null or p_cantidad < 0 then
    raise exception 'La cantidad del alcance tiene que ser 0 o más';
  end if;
  if length(trim(coalesce(p_motivo, ''))) = 0 then
    raise exception 'El ajuste de alcance necesita un motivo';
  end if;

  select a.nivel_detalle into v_nivel
  from public.trabajo_alcance a
  where a.trabajo_id = p_trabajo_id and a.tipo_registro = 'INICIAL';

  insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, motivo, autor)
  values (p_trabajo_id, 'AJUSTE', coalesce(v_nivel, 'CANTIDAD'), p_cantidad, p_motivo, p_autor);

  select coalesce(sum(te.cantidad), 0) into v_activos
  from public.trabajo_equipos te
  where te.trabajo_id = p_trabajo_id and not te.anulado;

  if p_cantidad > v_activos then
    -- Equipos de más: un bloque sin identificar en el cliente.
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
    values (p_trabajo_id, null, p_cantidad - v_activos, p_autor);
  elsif p_cantidad < v_activos then
    -- Equipos de menos: se descuentan de los bloques sin identificar,
    -- primero de los no terminados. Un equipo identificado se quita rectificando.
    v_exceso := v_activos - p_cantidad;
    for v_fila in
      select te.id, te.cantidad
      from public.trabajo_equipos te
      where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado
      order by (te.situacion in ('TERMINADO', 'ENTREGADO')), te.id desc
      for update
    loop
      exit when v_exceso = 0;
      v_quita := least(v_exceso, v_fila.cantidad);
      if v_quita = v_fila.cantidad then
        update public.trabajo_equipos set anulado = true, actualizado_por = p_autor, actualizado_en = now()
         where id = v_fila.id;
      else
        update public.trabajo_equipos set cantidad = cantidad - v_quita, actualizado_por = p_autor, actualizado_en = now()
         where id = v_fila.id;
      end if;
      v_exceso := v_exceso - v_quita;
    end loop;
    if v_exceso > 0 then
      raise exception 'Para quitar un equipo identificado del trabajo hay que rectificar su registro';
    end if;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_alcance_ajustar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('cantidad', p_cantidad, 'motivo', p_motivo), p_origen, p_autor);
  return p_cantidad;
end $$;

-- ---------------------------------------------------------------------------
-- Progreso de cada trabajo
-- ---------------------------------------------------------------------------

create view public.v_trabajos_progreso
with (security_invoker = true)
as
  with alcance as (
    select distinct on (a.trabajo_id) a.trabajo_id, a.nivel_detalle, a.cantidad
    from public.trabajo_alcance a
    -- El id respeta el orden real de aplicación (bajo el bloqueo del trabajo); creado_en no.
    order by a.trabajo_id, a.id desc
  ),
  equipos as (
    select
      te.trabajo_id,
      sum(te.cantidad) filter (where te.situacion in ('TERMINADO', 'ENTREGADO'))      as terminados,
      sum(te.cantidad) filter (where te.situacion = 'ENTREGADO')                      as entregados,
      sum(te.cantidad) filter (where te.situacion = 'TERMINADO')                      as pendientes_entrega,
      sum(te.cantidad) filter (where te.equipo_id is null)                            as sin_identificar,
      sum(te.cantidad) filter (where te.equipo_id is not null)                        as identificados,
      max(te.terminado_en)                                                            as fecha_ultimo_terminado
    from public.trabajo_equipos te
    where not te.anulado
    group by te.trabajo_id
  )
  select
    t.id                                            as trabajo_id,
    t.plan_id,
    t.tipo,
    t.estado,
    al.nivel_detalle,
    al.cantidad                                     as alcance_vigente,
    coalesce(e.identificados, 0)::integer           as identificados,
    coalesce(e.sin_identificar, 0)::integer         as sin_identificar,
    coalesce(e.terminados, 0)::integer              as terminados,
    greatest(coalesce(al.cantidad, 0) - coalesce(e.terminados, 0), 0)::integer as pendientes,
    coalesce(e.pendientes_entrega, 0)::integer      as pendientes_entrega,
    coalesce(e.entregados, 0)::integer              as entregados,
    -- Completo: lo terminado cubre el alcance vigente (sin cantidad: lo decide el servicio, #11).
    (al.cantidad is not null and al.cantidad > 0 and coalesce(e.terminados, 0) >= al.cantidad) as completo,
    e.fecha_ultimo_terminado
  from public.trabajos t
  left join alcance al on al.trabajo_id = t.id
  left join equipos e on e.trabajo_id = t.id;

comment on view public.v_trabajos_progreso is
  'Alcance vigente, terminados, pendientes y fecha del último equipo terminado de cada trabajo.';

-- ---------------------------------------------------------------------------
-- Permisos: nada para anónimos
-- ---------------------------------------------------------------------------

revoke all on function public.fn_evento_existente(uuid) from public, anon;
revoke all on function public.fn_evento_registrar(uuid, text, text, text, jsonb, text, uuid) from public, anon;
revoke all on function public.fn_trabajo_abierto(bigint) from public, anon;
revoke all on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text) from public, anon;
revoke all on function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text) from public, anon;
revoke all on function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text) from public, anon;
revoke all on function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text) from public, anon;
revoke all on function public.fn_trabajo_equipo_situacion(uuid, bigint, text, text, uuid, text) from public, anon;
revoke all on function public.fn_trabajo_alcance_ajustar(uuid, bigint, integer, text, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text) to authenticated;
grant execute on function public.fn_trabajo_recoger(uuid, bigint, date, uuid, text) to authenticated;
grant execute on function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text) to authenticated;
grant execute on function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text) to authenticated;
grant execute on function public.fn_trabajo_equipo_situacion(uuid, bigint, text, text, uuid, text) to authenticated;
grant execute on function public.fn_trabajo_alcance_ajustar(uuid, bigint, integer, text, uuid, text) to authenticated;
revoke all on public.v_trabajos_progreso from anon;
