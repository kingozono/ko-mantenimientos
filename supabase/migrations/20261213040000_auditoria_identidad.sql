-- KO-MTO · Auditoría 13/12, encargo #361 (P0-02 y P0-03). Repositorio público: sin datos.
--
-- P0-02. Identificar ponía la serie en la PRIMERA fila sin identificar del trabajo, no en la que tenía el técnico
--   delante: tras recibir en el taller 1 de un bloque de 2, la serie acababa en la unidad que seguía en el cliente.
--   Ahora la identificación puede decir qué fila física es (`trabajo_equipo_id`). Se valida que sea del trabajo,
--   siga sin identificar y no esté anulada; si ya no está así (se dividió o se identificó), se rechaza con un
--   mensaje para volver a elegir. Sin fila (anotaciones anteriores): como hasta ahora.
--   Corrección defensiva (dictamen R13 sobre 9471f69, encargo «se valida el trabajo, la situación y la cantidad»):
--   · con fila, la app manda también la situación y la cantidad que vio; si la fila ya no está así (se dividió por una
--     recepción, se movió, otro dispositivo identificó antes una unidad), se rechaza y las unidades siguen sin
--     identificar: solo se confirma el equipo cuya fila y procedencia coinciden con lo que vio el técnico;
--   · sin fila, solo se identifica si no hay duda: todas las unidades sin identificar del trabajo están en la misma
--     situación. Si están en sitios distintos (unas en el cliente, otras en el taller…), no se adivina: se rechaza y
--     se pide elegir la unidad. La anotación queda en el móvil como rechazada, con el motivo; no se borra nada.
-- P0-03. Una pegatina del taller (KO-nnnnn) se podía reutilizar si al primer equipo se le cambiaba el número de
--   serie. Ahora cada pegatina queda reservada para siempre al primer equipo que la llevó (pegatinas_taller), con
--   fecha y autor, y con fecha y autor si después deja de llevarla. Ningún otro equipo puede volver a usarla; el
--   mismo equipo sí puede recuperarla (corrección de un error). Se cargan las pegatinas que ya llevan los equipos.

-- ===== P0-02 =====
drop function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text, bigint, bigint);
create function public.fn_trabajo_identificar(
  p_clave uuid, p_trabajo_id bigint, p_modelo text default null,
  p_numero_serie text default null, p_autor uuid default null, p_origen text default 'OFICINA',
  p_equipo_id bigint default null, p_modelo_id bigint default null, p_trabajo_equipo_id bigint default null,
  p_situacion text default null, p_cantidad integer default null
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text;
  v_autor uuid;
  v_trabajo public.trabajos;
  v_centro bigint;
  v_bloque public.trabajo_equipos;
  v_equipo public.equipos;
  v_modelo_id bigint;
  v_serie text := public.fn_equipo_normalizar(p_numero_serie);
  v_candidatos bigint[];
  v_locales bigint[];
  v_centro_anterior bigint;
  v_vinculos bigint[];
  v_vinculo bigint;
  v_movimiento bigint;
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  select a.autor into v_autor from public.fn_autor_rol(p_autor) a;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  perform pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;

  if p_trabajo_equipo_id is not null then
    -- #361 (P0-02): la fila física que eligió el técnico (en el cliente, en el taller…), no la primera por orden.
    select * into v_bloque from public.trabajo_equipos te
    where te.id = p_trabajo_equipo_id and te.trabajo_id = p_trabajo_id
    for update;
    if not found or v_bloque.anulado or v_bloque.equipo_id is not null
       or (p_situacion is not null and v_bloque.situacion is distinct from p_situacion)
       or (p_cantidad is not null and v_bloque.cantidad is distinct from p_cantidad) then
      raise exception 'Los equipos elegidos ya no están así (se han dividido, identificado o anulado). Vuelve a abrir el trabajo y elige de nuevo';
    end if;
  else
    -- Anotaciones anteriores sin fila elegida: solo si todas las unidades sin identificar están en el mismo sitio.
    if (select count(distinct te.situacion) from public.trabajo_equipos te
         where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado) > 1 then
      raise exception 'Hay equipos sin identificar en sitios distintos (en el cliente, en el taller…): no se sabe cuál es. Vuelve a abrir el trabajo y elige el equipo';
    end if;
    select * into v_bloque from public.trabajo_equipos te
    where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado
    order by (te.situacion in ('TERMINADO', 'ENTREGADO')), te.id
    limit 1 for update;
    if not found then
      raise exception 'No quedan equipos sin identificar en el trabajo %; si es un equipo de más, ajusta antes el alcance', p_trabajo_id;
    end if;
  end if;
  select centro_id into v_centro from public.planes where id = v_trabajo.plan_id;

  if p_equipo_id is not null then
    select * into v_equipo from public.equipos
    where id = public.fn_equipo_id_vigente(p_equipo_id) and activo and centro_id = v_centro;
    if not found then raise exception 'El equipo seleccionado no está activo en el centro del trabajo'; end if;
  else
    if p_modelo_id is null then
      v_modelo_id := public.fn_equipo_modelo(p_modelo);
    else
      select id into v_modelo_id from public.modelos_equipos where id = p_modelo_id and activo;
      if not found then raise exception 'El modelo no existe o está de baja'; end if;
    end if;
    select array_agg(e.id), array_agg(e.id) filter (where e.centro_id = v_centro)
      into v_candidatos, v_locales from public.equipos e
    where e.activo and e.modelo_id = v_modelo_id and e.numero_serie_norm = v_serie;
    if cardinality(v_locales) = 1 then
      select * into v_equipo from public.equipos where id = v_locales[1];
    elsif cardinality(v_candidatos) > 1 then
      raise exception 'Hay varios equipos con ese modelo y serie. Selecciona el equipo del centro o pide a administración que revise el caso';
    elsif cardinality(v_candidatos) = 1 then
      select * into v_equipo from public.equipos where id = v_candidatos[1];
    else
      insert into public.equipos(centro_id, modelo, modelo_id, numero_serie, alta_desde, creado_por)
      values (v_centro, p_modelo, p_modelo_id, p_numero_serie,
              case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_autor)
      returning * into v_equipo;
    end if;
  end if;

  if exists (select 1 from public.trabajo_equipos te
    where te.trabajo_id = p_trabajo_id and not te.anulado and te.equipo_id = v_equipo.id) then
    raise exception 'El equipo ya está identificado en el trabajo';
  end if;

  if v_equipo.centro_id is distinct from v_centro then
    if exists (
      select 1 from public.fn_equipos_ubicacion() u
      where u.equipo_id = v_equipo.id and (u.situacion in ('RECOGIDO', 'EN_TALLER')
        or (u.situacion in ('PARCIAL', 'TERMINADO') and u.donde_se_hace = 'TALLER'))
    ) then
      raise exception 'El equipo está fuera del centro en otro trabajo abierto. Administración debe revisar el movimiento';
    end if;
    v_centro_anterior := v_equipo.centro_id;
    update public.equipos set centro_id = v_centro where id = v_equipo.id;
    with bajas as (
      update public.plan_equipos set baja_en = greatest(alta_en, v_hoy)
      where equipo_id = v_equipo.id and baja_en is null
      returning id
    )
    select array_agg(id) into v_vinculos from bajas;
  end if;
  insert into public.plan_equipos(plan_id, equipo_id, alta_en)
  values (v_trabajo.plan_id, v_equipo.id, v_hoy)
  on conflict (plan_id, equipo_id) where baja_en is null do nothing
  returning id into v_vinculo;

  if v_equipo.centro_id is distinct from v_centro then
    insert into public.equipos_revision
      (tipo, equipo_id, centro_anterior_id, centro_nuevo_id, trabajo_id, vinculos_anteriores, vinculo_nuevo_id)
    values ('MOVIMIENTO', v_equipo.id, v_centro_anterior, v_centro, p_trabajo_id, coalesce(v_vinculos, '{}'), v_vinculo)
    returning id into v_movimiento;
  end if;

  update public.trabajo_equipos
  set cantidad = greatest(cantidad - 1, 1), anulado = (cantidad = 1),
      actualizado_por = v_autor, actualizado_en = now()
  where id = v_bloque.id;

  insert into public.trabajo_equipos
    (trabajo_id, equipo_id, cantidad, situacion, terminado_en, entregado_en, actualizado_por)
  values (p_trabajo_id, v_equipo.id, 1, v_bloque.situacion, v_bloque.terminado_en, v_bloque.entregado_en, v_autor);

  perform public.fn_evento_registrar(p_clave, 'trabajo_identificar', 'equipos', v_equipo.id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'modelo', v_equipo.modelo, 'numero_serie', v_equipo.numero_serie,
      'movimiento_id', v_movimiento, 'trabajo_equipo_id', v_bloque.id, 'centro_anterior_id', v_centro_anterior, 'centro_id', v_centro),
    p_origen, v_autor);
  return v_equipo.id;
end;
$$;
revoke all on function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text, bigint, bigint, bigint, text, integer) from public, anon;
grant execute on function public.fn_trabajo_identificar(uuid, bigint, text, text, uuid, text, bigint, bigint, bigint, text, integer) to authenticated;

-- La cola del móvil pasa la fila elegida, con la situación y la cantidad vistas (copia de 20261213010000 con ese único cambio).
create or replace function public.fn_movil_ejecutar(
  p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  case p_operacion
    when 'trabajo_abrir' then return to_jsonb(public.fn_trabajo_abrir(p_clave,a->>'plan_id',a->>'tipo',a->>'nivel_detalle',
      (a->>'cantidad')::integer,a->>'descripcion',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen));
    when 'trabajo_recoger' then return to_jsonb(public.fn_trabajo_recoger(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,p_autor,p_origen,
      case when a ? 'filas' then a->'filas' end));
    when 'trabajo_identificar' then return to_jsonb(public.fn_trabajo_identificar(p_clave,(a->>'trabajo_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'equipo_id')::bigint,(a->>'modelo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',(a->>'cantidad')::integer));
    when 'trabajo_equipo_terminar' then return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'fecha')::date,(a->>'cantidad')::integer,p_autor,p_origen));
    when 'trabajo_equipo_situacion' then perform public.fn_trabajo_equipo_situacion(p_clave,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',a->>'nota',p_autor,p_origen); return null;
    when 'trabajo_registrar_resultado' then return to_jsonb(public.fn_trabajo_registrar_resultado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(a->>'completo')::boolean,(a->>'periodicidad_confirmada')::smallint,a->>'notas',p_autor,p_origen));
    when 'trabajo_entregar' then
      if jsonb_typeof(a->'filas') is distinct from 'array' or jsonb_array_length(a->'filas') = 0 then
        raise exception 'La entrega no indica qué equipos se entregan: no se ha entregado nada. Vuelve a registrarla eligiendo los equipos';
      end if;
      return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen));
    when 'trabajo_equipo_intercambiar' then return to_jsonb(public.fn_trabajo_equipo_intercambiar(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',(a->>'fecha')::date,p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_sustituir' then return to_jsonb(public.fn_trabajo_equipo_sustituir(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'rectificar' then return to_jsonb(public.fn_rectificar(p_clave,a->>'tabla',(a->>'registro_id')::bigint,a->>'motivo',coalesce(a->>'situacion','EN_TALLER'),p_autor,p_origen));
    when 'parada_posponer' then return to_jsonb(public.fn_parada_posponer(p_clave,(a->>'parada_id')::bigint,a->>'motivo',a->>'notas',p_autor,p_origen));
    when 'trabajo_recibir' then return to_jsonb(public.fn_trabajo_recibir(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'cantidad')::integer,a->>'origen_entrada',a->>'notas',p_autor,p_origen));
    when 'trabajo_no_realizado' then return to_jsonb(public.fn_trabajo_no_realizado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,a->>'notas',p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$$;
revoke execute on function public.fn_movil_ejecutar(uuid, text, jsonb, uuid, text) from authenticated;


-- ===== P0-03 =====
create table public.pegatinas_taller (
  codigo        text primary key check (codigo ~ '^KO-[0-9]{5}$'),
  equipo_id     bigint not null references public.equipos (id),
  asignada_en   timestamptz not null default now(),
  asignada_por  uuid references public.usuarios (id),
  retirada_en   timestamptz,
  retirada_por  uuid references public.usuarios (id)
);
comment on table public.pegatinas_taller is
  'Auditoría P0-03 (#361): cada pegatina del taller queda reservada para siempre al primer equipo que la llevó.';
create index pegatinas_taller_equipo_id_idx on public.pegatinas_taller (equipo_id);
create index pegatinas_taller_asignada_por_idx on public.pegatinas_taller (asignada_por);
create index pegatinas_taller_retirada_por_idx on public.pegatinas_taller (retirada_por);
alter table public.pegatinas_taller enable row level security;
-- Solo perfiles activos (como modelos_equipos): una sesión válida de un perfil desactivado no lee nada.
create policy pegatinas_taller_lectura on public.pegatinas_taller for select to authenticated
  using ((select public.fn_mi_rol()) is not null);
revoke all on public.pegatinas_taller from public, anon, authenticated;
grant select on public.pegatinas_taller to authenticated;

-- Pegatinas que ya llevan los equipos (incluidos los de baja): quedan reservadas a su equipo.
insert into public.pegatinas_taller (codigo, equipo_id)
select e.numero_serie, e.id from public.equipos e where e.numero_serie ~ '^KO-[0-9]{5}$';

-- Comprobación: además de que no la lleve otro equipo ahora, que no la haya llevado nunca otro equipo.
create or replace function public.fn_equipo_pegatina_unica()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.numero_serie ~ '^KO-[0-9]{5}$' and (tg_op = 'INSERT' or new.numero_serie is distinct from old.numero_serie)
     and (exists (select 1 from public.equipos e where e.numero_serie = new.numero_serie and e.id <> new.id)
          or exists (select 1 from public.pegatinas_taller p where p.codigo = new.numero_serie and p.equipo_id <> new.id)) then
    raise exception 'Esa pegatina ya está en otro equipo. Comprueba el número o usa otra pegatina.';
  end if;
  return new;
end $$;

-- Registro: al ponerla se reserva (o se recupera, si es del mismo equipo); al quitarla queda la fecha y el autor.
create function public.fn_equipo_pegatina_registrar()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_autor uuid := auth.uid();
begin
  if tg_op = 'UPDATE' and old.numero_serie ~ '^KO-[0-9]{5}$' and new.numero_serie is distinct from old.numero_serie then
    update public.pegatinas_taller set retirada_en = now(), retirada_por = v_autor
     where codigo = old.numero_serie and equipo_id = new.id;
  end if;
  if new.numero_serie ~ '^KO-[0-9]{5}$' and (tg_op = 'INSERT' or new.numero_serie is distinct from old.numero_serie) then
    insert into public.pegatinas_taller (codigo, equipo_id, asignada_por) values (new.numero_serie, new.id, v_autor)
    on conflict (codigo) do update set retirada_en = null, retirada_por = null
      where public.pegatinas_taller.equipo_id = excluded.equipo_id;
    if not found then
      raise exception 'Esa pegatina ya está en otro equipo. Comprueba el número o usa otra pegatina.';
    end if;
  end if;
  return null;
end $$;
revoke all on function public.fn_equipo_pegatina_registrar() from public, anon, authenticated;
create trigger equipos_pegatina_registrar after insert or update of numero_serie on public.equipos
  for each row execute function public.fn_equipo_pegatina_registrar();
