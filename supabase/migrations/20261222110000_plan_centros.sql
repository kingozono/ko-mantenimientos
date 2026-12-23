-- SAT-KO · Plan multicentro · FASE 1: centros adicionales cubiertos por un plan (PROPUESTA, 22/12/2026).
--
-- Por qué: hay clientes con muchos centros y UN SOLO contrato anual (caso tipo: un operador con decenas de puntos de
-- servicio y un plan único). Hoy `planes.centro_id` es obligatorio y el plan pertenece a un solo centro. Administración
-- quiere «plan único para este y otros casos que se puedan dar a futuro». Diseño completo y fases:
-- docs/propuestas/plan_multicentro_y_campana.md.
--
-- Qué hace esta fase (sin cambios destructivos y sin tocar ninguna función existente):
--   · `plan_centros`: los centros ADICIONALES que cubre un plan. El centro «principal» sigue siendo `planes.centro_id`
--     (el del ID `cccc-cc-pp`, el de la agenda y el del pedido), así que nada de lo que ya existe cambia de significado.
--     Cada fila es una cobertura con alta y, si se quita, baja con motivo; nunca se borra. Un centro vigente una sola
--     vez por plan.
--   · Coherencia (disparador `plan_centros_coherente`): el centro adicional es del MISMO cliente que el plan y no es su
--     centro principal.
--   · `v_plan_centros` (security_invoker): el principal y los adicionales vigentes, con `es_principal`. Es lo que leerán
--     las pantallas.
--   · `fn_plan_centro_anadir` y `fn_plan_centro_quitar`: solo oficina y administración, con el patrón de siempre
--     (idempotencia por clave con `fn_dato_reintento`, `fn_autor_rol`, evento con `fn_evento_registrar`, security
--     definer, search_path vacío, revoke y grant). Las dos toman, ANTES de leer el reintento, el cerrojo de transacción
--     por clave de 20261215130000 (pg_advisory_xact_lock(hashtextextended('sat-ko:' || clave, 0)), como el #588): dos
--     peticiones simultáneas con la misma clave se atienden de una en una y la segunda recibe el mismo id (o el rechazo
--     «ya se usó con otros datos»), nunca «ya cubre ese centro» ni «no cubre ese centro». Quitar exige motivo y rehúsa si el plan aún tiene equipos vigentes de
--     ese centro (primero se sacan del plan). Añadir exige además que el plan esté en situación ACTIVO (decisión de
--     administración del 22/12/2026); quitar no, para poder limpiar planes que ya no están ACTIVOS.
--   · Permisos: oficina, administración y técnico LEEN (como `planes`); nadie escribe directamente.
--
-- Qué NO hace (fases siguientes, ver la propuesta): no cambia la apertura del trabajo, las paradas, la sustitución, la
-- agenda, los pedidos ni la custodia. Hasta la fase 2, un centro adicional solo queda registrado y visible.
--
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261222110000_plan_centros.sql (ensayo: ensayo_vuelta_20261222110000.sql).

-- ---------------------------------------------------------------------------
-- 1. Tabla
-- ---------------------------------------------------------------------------
create table public.plan_centros (
  id          bigint generated always as identity primary key,
  plan_id     text not null references public.planes (id),
  centro_id   bigint not null references public.centros (id),
  alta_en     date not null default ((now() at time zone 'Europe/Madrid')::date),
  baja_en     date,
  baja_motivo text,
  nota        text,
  creado_por  uuid references public.usuarios (id),
  creado_en   timestamptz not null default now(),
  baja_por    uuid references public.usuarios (id),
  constraint plan_centros_fechas check (baja_en is null or baja_en >= alta_en),
  constraint plan_centros_baja_datos check ((baja_en is null) = (baja_motivo is null)
                                            and (baja_en is not null or baja_por is null)),
  constraint plan_centros_motivo_longitud check (char_length(baja_motivo) between 1 and 500),
  constraint plan_centros_nota_longitud check (char_length(nota) <= 500)
);
comment on table public.plan_centros is
  'Centros ADICIONALES que cubre un plan (plan multicentro). El principal sigue siendo planes.centro_id. Nunca se borra: se da de baja con motivo.';
comment on column public.plan_centros.alta_en is 'Desde qué día cubre el plan este centro.';
comment on column public.plan_centros.baja_en is 'Día en que el plan deja de cubrirlo (vacío: vigente).';
comment on column public.plan_centros.baja_motivo is 'Por qué deja de cubrirlo (obligatorio con la baja).';

create unique index plan_centros_vigente_idx on public.plan_centros (plan_id, centro_id) where baja_en is null;
create index plan_centros_plan_id_idx on public.plan_centros (plan_id);
create index plan_centros_centro_id_idx on public.plan_centros (centro_id);
create index plan_centros_creado_por_idx on public.plan_centros (creado_por) where creado_por is not null;
create index plan_centros_baja_por_idx on public.plan_centros (baja_por) where baja_por is not null;

alter table public.plan_centros enable row level security;
revoke all on public.plan_centros from public, anon, authenticated;
grant select on public.plan_centros to authenticated;
create policy oficina_lee on public.plan_centros for select to authenticated using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.plan_centros for select to authenticated using ((select public.fn_es_tecnico()));

-- ---------------------------------------------------------------------------
-- 2. Coherencia: mismo cliente y distinto del principal; los datos de la fila no cambian después
-- ---------------------------------------------------------------------------
create function public.fn_plan_centros_coherente()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_principal bigint; v_cliente_plan bigint; v_cliente_centro bigint;
begin
  if tg_op = 'UPDATE' and (new.plan_id is distinct from old.plan_id or new.centro_id is distinct from old.centro_id
                           or new.alta_en is distinct from old.alta_en or new.creado_por is distinct from old.creado_por
                           or new.creado_en is distinct from old.creado_en) then
    raise exception 'Una cobertura de centro no cambia de plan, de centro ni de alta: se da de baja y se crea otra'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and old.baja_en is not null then
    raise exception 'Esta cobertura ya está dada de baja' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    select p.centro_id, c.cliente_id into v_principal, v_cliente_plan
      from public.planes p join public.centros c on c.id = p.centro_id where p.id = new.plan_id;
    select c.cliente_id into v_cliente_centro from public.centros c where c.id = new.centro_id;
    if v_cliente_plan is distinct from v_cliente_centro then
      raise exception 'El centro no es del mismo cliente que el plan %', new.plan_id using errcode = 'check_violation';
    end if;
    if new.centro_id = v_principal then
      raise exception 'Ese centro ya es el principal del plan %', new.plan_id using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.fn_plan_centros_coherente() from public, anon, authenticated;
create trigger plan_centros_coherente before insert or update on public.plan_centros
  for each row execute function public.fn_plan_centros_coherente();

-- ---------------------------------------------------------------------------
-- 3. Vista para las pantallas: principal + adicionales vigentes
-- ---------------------------------------------------------------------------
create view public.v_plan_centros with (security_invoker = true) as
  select p.id as plan_id, p.centro_id, true as es_principal, null::date as alta_en, null::bigint as plan_centro_id
    from public.planes p
  union all
  select pc.plan_id, pc.centro_id, false, pc.alta_en, pc.id
    from public.plan_centros pc
   where pc.baja_en is null;
comment on view public.v_plan_centros is
  'Centros que cubre cada plan: el principal (planes.centro_id) y los adicionales vigentes de plan_centros.';
revoke all on public.v_plan_centros from public, anon, authenticated;
grant select on public.v_plan_centros to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Añadir un centro al plan (oficina y administración)
-- ---------------------------------------------------------------------------
create function public.fn_plan_centro_anadir(p_clave uuid, p_plan_id text, p_centro_id bigint, p_nota text default null,
                                             p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_plan public.planes; v_centro public.centros; v_id bigint;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_huella text := md5(jsonb_build_array('plan_centro_anadir', p_plan_id, p_centro_id, nullif(btrim(coalesce(p_nota, '')), ''))::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000, como el #588); el
  -- segundo espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo id o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'plan_centro_anadir', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración cambian los centros de un plan';
  end if;
  -- Cerrojo del plan: dos altas a la vez del mismo centro no pasan las dos (además manda el índice único).
  select * into v_plan from public.planes where id = p_plan_id for update;
  if not found then raise exception 'El plan % no existe', coalesce(p_plan_id, '?'); end if;
  perform public.fn_plan_exigir_activo(p_plan_id);   -- baja lógica del plan, su centro o su cliente
  -- Decisión de administración (22/12/2026): solo se añaden centros a planes en situación ACTIVO (no A RECUPERAR, CANAL,
  -- TRASPASADO…). Quitar un centro de un plan que ya no está ACTIVO sí se permite, para poder limpiar.
  if v_plan.situacion is distinct from 'ACTIVO' then
    raise exception 'Solo se añaden centros a planes en situación ACTIVO: el plan % está en «%»', p_plan_id, coalesce(v_plan.situacion, '?')
      using errcode = 'check_violation';
  end if;
  select * into v_centro from public.centros where id = p_centro_id;
  if not found then raise exception 'El centro no existe'; end if;
  if not v_centro.activo then raise exception 'El centro está de baja'; end if;
  if exists (select 1 from public.plan_centros pc where pc.plan_id = p_plan_id and pc.centro_id = p_centro_id and pc.baja_en is null) then
    raise exception 'El plan % ya cubre ese centro', p_plan_id;
  end if;
  if v_nota is not null and char_length(v_nota) > 500 then raise exception 'La nota no puede pasar de 500 caracteres'; end if;

  insert into public.plan_centros (plan_id, centro_id, alta_en, nota, creado_por)
  values (p_plan_id, p_centro_id, v_hoy, v_nota, v_quien.autor)   -- el disparador comprueba cliente y principal
  returning id into v_id;

  perform public.fn_evento_registrar(p_clave, 'plan_centro_anadir', 'plan_centros', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'centro_id', p_centro_id, 'alta_en', v_hoy, 'nota', v_nota, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end $$;
comment on function public.fn_plan_centro_anadir(uuid, text, bigint, text, uuid, text) is
  'Añade un centro adicional (del mismo cliente) a un plan ACTIVO y de alta. Oficina y administración. Devuelve el id de plan_centros.';
revoke all on function public.fn_plan_centro_anadir(uuid, text, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_plan_centro_anadir(uuid, text, bigint, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Quitar un centro del plan (oficina y administración, con motivo)
-- ---------------------------------------------------------------------------
create function public.fn_plan_centro_quitar(p_clave uuid, p_plan_id text, p_centro_id bigint, p_motivo text,
                                             p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_fila public.plan_centros; v_n integer;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_huella text := md5(jsonb_build_array('plan_centro_quitar', p_plan_id, p_centro_id, nullif(btrim(coalesce(p_motivo, '')), ''))::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000, como el #588); el
  -- segundo espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo id o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'plan_centro_quitar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración cambian los centros de un plan';
  end if;
  if v_motivo is null then raise exception 'Explica por qué el plan deja de cubrir este centro'; end if;
  if char_length(v_motivo) > 500 then raise exception 'El motivo no puede pasar de 500 caracteres'; end if;
  perform 1 from public.planes where id = p_plan_id for update;
  if not found then raise exception 'El plan % no existe', coalesce(p_plan_id, '?'); end if;
  select * into v_fila from public.plan_centros pc
   where pc.plan_id = p_plan_id and pc.centro_id = p_centro_id and pc.baja_en is null for update;
  if not found then
    if exists (select 1 from public.planes p where p.id = p_plan_id and p.centro_id = p_centro_id) then
      raise exception 'El centro principal no se quita: es el del plan %', p_plan_id;
    end if;
    raise exception 'El plan % no cubre ese centro', p_plan_id;
  end if;
  -- Equipos de ese centro aún en el plan: primero se sacan (no se dejan equipos cubiertos en un centro no cubierto).
  select count(*) into v_n from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id
   where pe.plan_id = p_plan_id and pe.baja_en is null and e.centro_id = p_centro_id;
  if v_n > 0 then
    raise exception 'El plan % aún tiene % equipo(s) de ese centro: sácalos del plan antes de quitar el centro', p_plan_id, v_n;
  end if;

  update public.plan_centros set baja_en = greatest(alta_en, v_hoy), baja_motivo = v_motivo, baja_por = v_quien.autor
   where id = v_fila.id;

  perform public.fn_evento_registrar(p_clave, 'plan_centro_quitar', 'plan_centros', v_fila.id::text,
    jsonb_build_object('plan_id', p_plan_id, 'centro_id', p_centro_id, 'baja_en', greatest(v_fila.alta_en, v_hoy),
                       'motivo', v_motivo, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_fila.id;
end $$;
comment on function public.fn_plan_centro_quitar(uuid, text, bigint, text, uuid, text) is
  'Da de baja (con motivo) un centro adicional de un plan, esté o no ACTIVO (para poder limpiar). Rehúsa si el plan aún tiene equipos vigentes de ese centro.';
revoke all on function public.fn_plan_centro_quitar(uuid, text, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_plan_centro_quitar(uuid, text, bigint, text, uuid, text) to authenticated;
