-- Transporte de equipos por cualquier medio (cliente en persona, su mensajería, nuestra agencia, nuestro técnico, otro).
-- Parte del prototipo v2 (C-015) revisado en R-016 y R-019 (sin P0 ni P1). Esta migración cierra además los P2 de R-019:
--   P2-11  La misma clave con OTROS datos se rechaza también en enviar, llegada y estado («La clave … ya se usó con otros
--          datos»), no solo en prever: cada evento guarda en datos->'args' los argumentos de la petición y el reintento los
--          compara (transporte, fecha, filas, seguimiento / acción y nota). Un reintento idéntico devuelve lo mismo.
--   P2-12  Los eventos de transporte_estado llevan datos.trabajo_id (la cronología del plan lo usa).
--   P2-13  Qué guarda eventos.registro_id en los eventos de transporte (ver abajo).
--   P2-10  001_esquema actualizado y pruebas propias (077_transportes).
--   Autorrevisión: no se resuelve la incidencia de un transporte ANULADO (queda como estaba); la llegada de una SALIDA
--          rechaza p_filas en vez de ignorarlo en silencio.
--
-- QUÉ GUARDA eventos.registro_id (tabla = 'transportes'). NO es siempre el id del transporte:
--   transporte_prever  → el id del transporte (texto).
--   transporte_enviar  → las UNIDADES enviadas (suma de cantidades), como en la entrega.
--   transporte_llegada → las UNIDADES recibidas.
--   transporte_estado  → la ACCIÓN (INCIDENCIA, RESUELTA, ANULADO).
-- El id del transporte va SIEMPRE en eventos.datos->>'transporte_id' y el del trabajo en datos->>'trabajo_id'. El
-- reintento de cada operación devuelve exactamente ese registro_id (el valor estable de la primera vez).
--
-- Idempotencia: las 4 operaciones usan fn_evento_existente (cerrojo por clave de #433, mismo autor, misma operación; el tipo
-- del evento es el nombre de la función sin «fn_»). El rol se comprueba antes que la clave. La entrega y las recepciones
-- que se apoyan en fn_trabajo_entregar/fn_trabajo_recibir usan claves derivadas de la clave de la operación.
--
-- Decisiones D-T1…D-T6: SIGUEN ABIERTAS para el administrador; esta migración no decide ninguna. D-T2 (entrada al taller de un
-- trabajo que se hace en el centro): mientras no se decida, prever ENTRADA en ese trabajo se rechaza.
-- Reutiliza fn_trabajo_recibir (entrada) y fn_trabajo_entregar (salida): no cambia ninguna función existente.
-- No se aplica en ningún entorno: aplicarla requiere el «aprobado» expreso de administración.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215170000_transportes.sql (solo válida si aún no hay transportes).

create table public.transportes (
  id               bigint generated always as identity primary key,
  clave_operacion  uuid not null unique,
  trabajo_id       bigint not null references public.trabajos (id),
  sentido          text not null check (sentido in ('ENTRADA', 'SALIDA')),
  medio            text not null check (medio in ('CLIENTE_EN_PERSONA', 'MENSAJERIA_CLIENTE', 'AGENCIA_NUESTRA', 'TECNICO', 'OTRO')),
  agencia          text,
  seguimiento      text,
  bultos           integer check (bultos is null or bultos > 0),
  estado           text not null default 'PREVISTO' check (estado in ('PREVISTO', 'EN_CAMINO', 'RECIBIDO', 'ANULADO')),
  fecha_prevista   date,
  fecha_salida     date,
  fecha_llegada    date,
  clave_envio      uuid unique,
  clave_llegada    uuid unique,
  filas            bigint[],
  notas            text,
  incidencia       text,
  incidencia_en    timestamptz,
  creado_por       uuid references public.usuarios (id),
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  check (medio <> 'OTRO' or nullif(btrim(notas), '') is not null),
  check (estado <> 'RECIBIDO' or fecha_llegada is not null),
  check (fecha_llegada is null or fecha_salida is null or fecha_llegada >= fecha_salida),
  check ((incidencia is null) = (incidencia_en is null))
);
create index transportes_trabajo_idx on public.transportes (trabajo_id);
create index transportes_creado_por_idx on public.transportes (creado_por);

comment on table public.transportes is
  'Transporte de equipos de un trabajo (entrada al taller o salida al cliente). La incidencia es una marca con nota, no un estado.';
comment on column public.transportes.filas is
  'Filas de trabajo_equipos que viajan (se rellenan al enviar o al recibir).';

alter table public.transportes enable row level security;
-- Hereda la RLS de trabajos: se ve el transporte de los trabajos que el usuario ve.
create policy transportes_leer on public.transportes for select to authenticated
  using (exists (select 1 from public.trabajos t where t.id = trabajo_id));
grant select on public.transportes to authenticated;

-- Solo oficina y administración con perfil activo gestionan transportes. Devuelve el autor.
create function public.fn_transporte_rol() returns uuid language plpgsql stable set search_path = '' as $$
declare v record;
begin
  select * into v from public.fn_autor_rol(null);
  if v.rol is null or v.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración gestionan transportes';
  end if;
  return v.autor;
end $$;

-- Reintento con la misma clave: los argumentos tienen que ser los de la primera vez (P2-11).
create function public.fn_transporte_misma_peticion(p_clave uuid, p_args jsonb) returns void
language plpgsql stable set search_path = '' as $$
begin
  if (select e.datos -> 'args' from public.eventos e where e.clave_operacion = p_clave) is distinct from p_args then
    raise exception 'La clave % ya se usó con otros datos', p_clave;
  end if;
end $$;

create function public.fn_transporte_prever(
  p_clave uuid, p_trabajo_id bigint, p_sentido text, p_medio text,
  p_agencia text default null, p_seguimiento text default null, p_bultos integer default null,
  p_fecha_prevista date default null, p_notas text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_autor uuid; v_prev text; v_id bigint; v_trabajo public.trabajos; v_datos jsonb;
begin
  v_autor := public.fn_transporte_rol();
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_datos := jsonb_build_object('trabajo_id', p_trabajo_id, 'sentido', p_sentido, 'medio', p_medio,
    'agencia', nullif(btrim(p_agencia), ''), 'seguimiento', nullif(btrim(p_seguimiento), ''), 'bultos', p_bultos,
    'fecha_prevista', p_fecha_prevista, 'notas', nullif(btrim(p_notas), ''));
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    if (select e.datos from public.eventos e where e.clave_operacion = p_clave) - 'transporte_id' is distinct from v_datos then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_prev::bigint;
  end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  if p_sentido = 'ENTRADA' and v_trabajo.donde_se_hace <> 'TALLER' then
    raise exception 'El trabajo % se hace en el centro: sus equipos no pueden entrar al taller (pendiente de decisión)', p_trabajo_id;
  end if;
  insert into public.transportes (clave_operacion, trabajo_id, sentido, medio, agencia, seguimiento, bultos,
    fecha_prevista, notas, creado_por)
  values (p_clave, p_trabajo_id, p_sentido, p_medio, v_datos->>'agencia', v_datos->>'seguimiento', p_bultos,
    p_fecha_prevista, v_datos->>'notas', v_autor)
  returning id into v_id;
  -- registro_id = el id del transporte (texto).
  perform public.fn_evento_registrar(p_clave, 'transporte_prever', 'transportes', v_id::text,
    v_datos || jsonb_build_object('transporte_id', v_id), 'OFICINA', v_autor);
  return v_id;
end $$;

create function public.fn_transporte_enviar(
  p_clave uuid, p_transporte_id bigint, p_fecha date, p_filas bigint[] default null, p_seguimiento text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_autor uuid; v_prev text; v_t public.transportes; v_n integer; v_ids bigint[]; v_args jsonb;
  v_k uuid := md5(p_clave::text || ':entrega')::uuid;
begin
  v_autor := public.fn_transporte_rol();
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_args := jsonb_build_object('transporte_id', p_transporte_id, 'fecha', p_fecha, 'filas', to_jsonb(p_filas),
    'seguimiento', nullif(btrim(p_seguimiento), ''));
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    perform public.fn_transporte_misma_peticion(p_clave, v_args);
    return v_prev::integer;
  end if;
  select * into v_t from public.transportes where id = p_transporte_id for update;
  if not found then raise exception 'El transporte % no existe', p_transporte_id; end if;
  if v_t.sentido <> 'SALIDA' then raise exception 'El transporte % es de entrada, no de salida', v_t.id; end if;
  if v_t.estado <> 'PREVISTO' then raise exception 'El transporte % ya no está previsto (estado %)', v_t.id, v_t.estado; end if;
  perform public.fn_trabajo_entregar(v_k, v_t.trabajo_id, p_fecha, p_filas, v_autor, 'OFICINA');
  select array_agg(x::bigint order by x::bigint) into v_ids
  from public.eventos e, jsonb_array_elements_text(e.datos -> 'ids') x where e.clave_operacion = v_k;
  select coalesce(sum(te.cantidad), 0)::integer into v_n from public.trabajo_equipos te where te.id = any (v_ids);
  update public.transportes
  set estado = case when v_t.medio = 'CLIENTE_EN_PERSONA' then 'RECIBIDO' else 'EN_CAMINO' end,
      fecha_llegada = case when v_t.medio = 'CLIENTE_EN_PERSONA' then p_fecha end,
      fecha_salida = p_fecha, clave_envio = p_clave, filas = v_ids,
      seguimiento = coalesce(nullif(btrim(p_seguimiento), ''), seguimiento), actualizado_en = now()
  where id = v_t.id;
  -- registro_id = las UNIDADES enviadas (no el id del transporte, que va en datos.transporte_id).
  perform public.fn_evento_registrar(p_clave, 'transporte_enviar', 'transportes', v_n::text,
    jsonb_build_object('transporte_id', v_t.id, 'trabajo_id', v_t.trabajo_id, 'fecha', p_fecha, 'ids', to_jsonb(v_ids),
      'args', v_args), 'OFICINA', v_autor);
  return v_n;
end $$;

create function public.fn_transporte_llegada(
  p_clave uuid, p_transporte_id bigint, p_fecha date, p_filas bigint[] default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_autor uuid; v_prev text; v_t public.transportes; v_fila record; v_n integer := 0; v_ids bigint[] := '{}';
  v_origen text; v_hoy date := (now() at time zone 'Europe/Madrid')::date; v_args jsonb;
begin
  v_autor := public.fn_transporte_rol();
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_args := jsonb_build_object('transporte_id', p_transporte_id, 'fecha', p_fecha, 'filas', to_jsonb(p_filas));
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    perform public.fn_transporte_misma_peticion(p_clave, v_args);
    return v_prev::integer;
  end if;
  select * into v_t from public.transportes where id = p_transporte_id for update;
  if not found then raise exception 'El transporte % no existe', p_transporte_id; end if;
  if p_fecha is null or p_fecha > v_hoy then raise exception 'Fecha de llegada no válida'; end if;
  if v_t.sentido = 'SALIDA' then
    -- La llegada de un envío confirma lo que salió: no admite elegir filas (antes se ignoraban en silencio).
    if p_filas is not null then
      raise exception 'La llegada de un envío no admite filas: se reciben las que salieron';
    end if;
    if v_t.estado <> 'EN_CAMINO' then raise exception 'El envío % no está en camino (estado %)', v_t.id, v_t.estado; end if;
    select coalesce(sum(te.cantidad), 0)::integer into v_n from public.trabajo_equipos te where te.id = any (v_t.filas);
    v_ids := v_t.filas;
  else
    if v_t.estado not in ('PREVISTO', 'EN_CAMINO') then
      raise exception 'El transporte % no está pendiente de llegar (estado %)', v_t.id, v_t.estado;
    end if;
    v_origen := case v_t.medio when 'AGENCIA_NUESTRA' then 'RECOGIDA_AGENCIA' when 'MENSAJERIA_CLIENTE' then 'MENSAJERIA_CLIENTE'
      when 'CLIENTE_EN_PERSONA' then 'CLIENTE_EN_PERSONA' else 'OTRO' end;
    -- Sin filas indicadas solo entra lo que sigue en el cliente: un equipo RECOGIDO por nuestro técnico no se absorbe.
    for v_fila in select te.id, te.cantidad from public.trabajo_equipos te
      where te.trabajo_id = v_t.trabajo_id and not te.anulado
        and ((p_filas is null and te.situacion = 'EN_CLIENTE')
          or (te.id = any (p_filas) and te.situacion in ('EN_CLIENTE', 'RECOGIDO')))
      order by te.id loop
      v_ids := v_ids || public.fn_trabajo_recibir(md5(p_clave::text || ':' || v_fila.id)::uuid, v_fila.id, null, v_origen,
        coalesce(v_t.notas, 'Transporte ' || v_t.id), v_autor, 'OFICINA');
      v_n := v_n + v_fila.cantidad;
    end loop;
    if v_n = 0 then raise exception 'No hay equipos pendientes de llegar en el trabajo %', v_t.trabajo_id; end if;
  end if;
  update public.transportes set estado = 'RECIBIDO', fecha_llegada = p_fecha, clave_llegada = p_clave,
    filas = v_ids, actualizado_en = now() where id = v_t.id;
  -- registro_id = las UNIDADES recibidas (el reintento devuelve el mismo valor).
  perform public.fn_evento_registrar(p_clave, 'transporte_llegada', 'transportes', v_n::text,
    jsonb_build_object('transporte_id', v_t.id, 'trabajo_id', v_t.trabajo_id, 'sentido', v_t.sentido, 'fecha', p_fecha,
      'ids', to_jsonb(v_ids), 'args', v_args), 'OFICINA', v_autor);
  return v_n;
end $$;

create function public.fn_transporte_estado(p_clave uuid, p_transporte_id bigint, p_accion text, p_notas text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_autor uuid; v_prev text; v_t public.transportes; v_nota text := nullif(btrim(p_notas), ''); v_args jsonb;
begin
  v_autor := public.fn_transporte_rol();
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_args := jsonb_build_object('transporte_id', p_transporte_id, 'accion', p_accion, 'nota', v_nota);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    perform public.fn_transporte_misma_peticion(p_clave, v_args);
    return v_prev;
  end if;
  if p_accion is null or p_accion not in ('INCIDENCIA', 'RESUELTA', 'ANULADO') then raise exception 'Acción no válida: %', p_accion; end if;
  if v_nota is null then raise exception 'Hace falta una nota'; end if;
  select * into v_t from public.transportes where id = p_transporte_id for update;
  if not found then raise exception 'El transporte % no existe', p_transporte_id; end if;
  if p_accion = 'ANULADO' then
    if v_t.estado <> 'PREVISTO' then raise exception 'Solo se anula un transporte que aún no ha salido'; end if;
    update public.transportes set estado = 'ANULADO', actualizado_en = now() where id = v_t.id;
  elsif p_accion = 'INCIDENCIA' then
    if v_t.estado = 'ANULADO' then raise exception 'El transporte % está anulado', v_t.id; end if;
    update public.transportes set incidencia = v_nota, incidencia_en = now(), actualizado_en = now() where id = v_t.id;
  else
    if v_t.estado = 'ANULADO' then raise exception 'El transporte % está anulado', v_t.id; end if;
    if v_t.incidencia is null then raise exception 'El transporte % no tiene incidencia abierta', v_t.id; end if;
    update public.transportes set incidencia = null, incidencia_en = null, actualizado_en = now() where id = v_t.id;
  end if;
  -- registro_id = la ACCIÓN. trabajo_id en datos (P2-12): la cronología del plan lo necesita.
  perform public.fn_evento_registrar(p_clave, 'transporte_estado', 'transportes', p_accion,
    jsonb_build_object('transporte_id', v_t.id, 'trabajo_id', v_t.trabajo_id, 'accion', p_accion, 'nota', v_nota,
      'estado', v_t.estado, 'args', v_args), 'OFICINA', v_autor);
  return p_accion;
end $$;

revoke all on function public.fn_transporte_rol() from public, anon, authenticated;
revoke all on function public.fn_transporte_misma_peticion(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fn_transporte_prever(uuid, bigint, text, text, text, text, integer, date, text) from public, anon;
revoke all on function public.fn_transporte_enviar(uuid, bigint, date, bigint[], text) from public, anon;
revoke all on function public.fn_transporte_llegada(uuid, bigint, date, bigint[]) from public, anon;
revoke all on function public.fn_transporte_estado(uuid, bigint, text, text) from public, anon;
grant execute on function public.fn_transporte_prever(uuid, bigint, text, text, text, text, integer, date, text) to authenticated;
grant execute on function public.fn_transporte_enviar(uuid, bigint, date, bigint[], text) to authenticated;
grant execute on function public.fn_transporte_llegada(uuid, bigint, date, bigint[]) to authenticated;
grant execute on function public.fn_transporte_estado(uuid, bigint, text, text) to authenticated;
