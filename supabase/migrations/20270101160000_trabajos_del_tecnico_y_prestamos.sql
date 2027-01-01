-- SAT-KO · Trabajos que abre el técnico (por confirmar) y entregar otro equipo en lugar del terminado (préstamo o cambio).
--
-- Encargo de administración (01/01/2027, 14:50: «sigue con los 3 arreglos de Yamil»). Decisiones en que se apoya:
--   · 21/12/2026: el trabajo que abre el técnico «queda pendiente de confirmar: la oficina lo revisa antes de generar pedido».
--   · 23/12/2026: el técnico abre Reparación, Diagnóstico (una reparación), Instalación y Trabajo interno. Lo elige la pantalla.
--   · 16/12/2026: el equipo que se deja «se queda» o es «préstamo»: se pregunta siempre, nunca se deduce (BD-17).
--   · 28/12/2026: se dejó un equipo prestado con el original ya terminado en el taller, y la app no lo admitía.
--
-- Qué añade:
--   1. `trabajos_por_confirmar`: una fila por cada trabajo abierto con la sesión de un técnico (también por recepción directa). La pone un
--      disparador. `fn_trabajo_confirmar` (oficina o administración) la da por buena. Mientras, no entra en un fichero de pedidos.
--   2. `fn_trabajo_entregar_otro`: con el equipo TERMINADO en el taller, se deja otro en el centro.
--        SE_QUEDA: es del cliente, entra en los planes del original y la fila queda ENTREGADA; el original pasa al almacén.
--        TEMPORAL: préstamo. El original sigue TERMINADO y por entregar, y conserva su plan. Queda en `equipos_prestamos`.
--   3. `fn_prestamo_recoger`: el prestado vuelve al almacén.
--   4. Las dos últimas, en la cola del móvil.
--
-- NO cambia permisos: el técnico ya podía abrir trabajos y leer clientes, centros y equipos. No toca trabajos, equipos ni planes que ya hay:
-- lo abierto antes no queda por confirmar. Integrar NO aplica nada: hace falta el «aplica» de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20270101160000_trabajos_del_tecnico_y_prestamos.sql.

-- 1 · Trabajos del técnico, por confirmar ------------------------------------------------------------------------------------------------
create table public.trabajos_por_confirmar (
  trabajo_id     bigint primary key references public.trabajos (id),
  abierto_por    uuid not null references public.usuarios (id),
  abierto_en     timestamptz not null default now(),
  confirmado_en  timestamptz,
  confirmado_por uuid references public.usuarios (id),
  constraint trabajos_por_confirmar_quien check ((confirmado_en is null) = (confirmado_por is null))
);
comment on table public.trabajos_por_confirmar is
  'Trabajos abiertos por un técnico. Sin confirmado_en, la oficina aún no lo ha revisado y no entra en un fichero de pedidos. Solo la escriben el disparador de trabajos y fn_trabajo_confirmar.';
create index trabajos_por_confirmar_abierto_por_idx on public.trabajos_por_confirmar (abierto_por);
create index trabajos_por_confirmar_confirmado_por_idx on public.trabajos_por_confirmar (confirmado_por);
alter table public.trabajos_por_confirmar enable row level security;
revoke all on public.trabajos_por_confirmar from public, anon, authenticated;
grant select on public.trabajos_por_confirmar to authenticated;
create policy trabajos_por_confirmar_lectura on public.trabajos_por_confirmar for select to authenticated
  using ((select public.fn_es_oficina()) or public.fn_trabajo_es_mio(trabajo_id));

create function public.fn_trabajo_marcar_por_confirmar() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.fn_es_tecnico() then
    insert into public.trabajos_por_confirmar (trabajo_id, abierto_por) values (new.id, auth.uid());
  end if;
  return null;
end $$;
revoke all on function public.fn_trabajo_marcar_por_confirmar() from public, anon, authenticated;
create trigger trabajos_por_confirmar after insert on public.trabajos
  for each row execute function public.fn_trabajo_marcar_por_confirmar();

create function public.fn_trabajo_confirmar(p_clave uuid, p_trabajo_id bigint, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_quien record; v_t public.trabajos;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    if v_prev::bigint is distinct from p_trabajo_id then raise exception 'La clave % ya se usó con otros datos', p_clave; end if;
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo la oficina confirma los trabajos que abre el técnico';
  end if;
  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then raise exception 'El trabajo % no existe', p_trabajo_id; end if;
  if v_t.estado = 'ANULADO' then raise exception 'El trabajo % está anulado', p_trabajo_id; end if;
  if not exists (select 1 from public.trabajos_por_confirmar c where c.trabajo_id = p_trabajo_id) then
    raise exception 'El trabajo % no lo abrió un técnico: no hay nada que confirmar', p_trabajo_id;
  end if;
  update public.trabajos_por_confirmar set confirmado_en = now(), confirmado_por = v_quien.autor
   where trabajo_id = p_trabajo_id and confirmado_en is null;
  if not found then raise exception 'El trabajo % ya está confirmado', p_trabajo_id; end if;
  perform public.fn_evento_registrar(p_clave, 'trabajo_confirmar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id), p_origen, v_quien.autor);
  return p_trabajo_id;
end $$;

-- «La oficina lo revisa antes de generar pedido» (21/12): un fichero de pedidos no admite trabajos sin confirmar.
create function public.fn_pedidos_ficheros_confirmados() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_mal bigint;
begin
  select c.trabajo_id into v_mal from public.trabajos_por_confirmar c
   where c.trabajo_id = any (new.trabajo_ids) and c.confirmado_en is null order by c.trabajo_id limit 1;
  if v_mal is not null then
    raise exception 'El trabajo T-% lo abrió el técnico y la oficina aún no lo ha confirmado: confírmalo en su ficha antes de generar el pedido',
      lpad(v_mal::text, 5, '0');
  end if;
  return new;
end $$;
revoke all on function public.fn_pedidos_ficheros_confirmados() from public, anon, authenticated;
create trigger pedidos_ficheros_confirmados before insert on public.pedidos_ficheros
  for each row execute function public.fn_pedidos_ficheros_confirmados();

-- 2 · Entregar otro equipo en lugar del terminado ------------------------------------------------------------------------------------------
create table public.equipos_prestamos (
  id                 bigint generated always as identity primary key,
  trabajo_id         bigint not null references public.trabajos (id),
  trabajo_equipo_id  bigint not null references public.trabajo_equipos (id),
  equipo_prestado_id bigint not null references public.equipos (id),
  equipo_original_id bigint not null references public.equipos (id),
  centro_id          bigint not null references public.centros (id),
  dejado_en          date not null,
  dejado_por         uuid not null references public.usuarios (id),
  recogido_en        date,
  recogido_por       uuid references public.usuarios (id),
  creado_en          timestamptz not null default now(),
  constraint equipos_prestamos_distintos check (equipo_prestado_id <> equipo_original_id),
  constraint equipos_prestamos_recogido check ((recogido_en is null) = (recogido_por is null) and (recogido_en is null or recogido_en >= dejado_en))
);
comment on table public.equipos_prestamos is
  'Equipos nuestros dejados en un centro mientras el original, ya terminado, sigue en el taller. Sin recogido_en, sigue en el centro. Solo la escriben fn_trabajo_entregar_otro y fn_prestamo_recoger.';
create unique index equipos_prestamos_fila_idx on public.equipos_prestamos (trabajo_equipo_id) where recogido_en is null;
create unique index equipos_prestamos_prestado_idx on public.equipos_prestamos (equipo_prestado_id) where recogido_en is null;
create index equipos_prestamos_trabajo_idx on public.equipos_prestamos (trabajo_id);
create index equipos_prestamos_original_idx on public.equipos_prestamos (equipo_original_id);
create index equipos_prestamos_centro_idx on public.equipos_prestamos (centro_id);
create index equipos_prestamos_dejado_por_idx on public.equipos_prestamos (dejado_por);
create index equipos_prestamos_recogido_por_idx on public.equipos_prestamos (recogido_por);
alter table public.equipos_prestamos enable row level security;
revoke all on public.equipos_prestamos from public, anon, authenticated;
grant select on public.equipos_prestamos to authenticated;
create policy equipos_prestamos_lectura on public.equipos_prestamos for select to authenticated
  using ((select public.fn_es_oficina()) or public.fn_trabajo_es_mio(trabajo_id));

-- Fecha de la visita: como la entrega (#247). No futura; hasta 30 días atrás, salvo administración.
create function public.fn_fecha_visita_valida(p_fecha date, p_rol text) returns date language plpgsql stable set search_path = '' as $$
declare v_hoy date := coalesce(nullif(current_setting('komto.hoy_pruebas', true), '')::date, (now() at time zone 'Europe/Madrid')::date);
begin
  if p_fecha is null then raise exception 'Falta la fecha'; end if;
  if p_fecha > v_hoy then raise exception 'La fecha no puede ser posterior a hoy'; end if;
  if p_rol is distinct from 'administracion' and p_fecha < v_hoy - 30 then
    raise exception 'Solo administración puede anotar algo de hace más de 30 días';
  end if;
  return p_fecha;
end $$;
revoke all on function public.fn_fecha_visita_valida(date, text) from public, anon, authenticated;

create function public.fn_trabajo_entregar_otro(p_clave uuid, p_trabajo_id bigint, p_trabajo_equipo_id bigint, p_equipo_retirado_id bigint,
  p_modelo text, p_numero_serie text, p_fecha date, p_cobertura text, p_autor uuid default null, p_origen text default 'OFICINA',
  p_modelo_id bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_quien record; v_prev text; v_trabajo public.trabajos; v_fila public.trabajo_equipos; v_centro bigint; v_nuevo bigint;
  v_centro_anterior bigint; v_movimiento bigint; v_vinculos bigint[] := '{}'; v_planes text[] := '{}'; v_heredados bigint[] := '{}'; v_prestamo bigint;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina', 'tecnico') then
    raise exception 'Perfil sin permiso para entregar otro equipo';
  end if;
  if p_cobertura is null or p_cobertura not in ('SE_QUEDA', 'TEMPORAL') then
    raise exception 'Hay que decidir si el equipo que dejas se queda en el centro (SE_QUEDA) o es un préstamo (TEMPORAL)';
  end if;
  perform public.fn_fecha_visita_valida(p_fecha, v_quien.rol);
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);            -- lo bloquea; el técnico, solo los suyos
  perform pg_catalog.pg_advisory_xact_lock(152, 1);                -- como el resto de cambios de equipos
  select * into v_fila from public.trabajo_equipos te
   where te.id = p_trabajo_equipo_id and te.trabajo_id = p_trabajo_id and not te.anulado for update;
  if not found or v_fila.equipo_id is null or v_fila.equipo_id is distinct from p_equipo_retirado_id then
    raise exception 'La fila no corresponde al equipo que se iba a entregar';
  end if;
  if v_fila.situacion <> 'TERMINADO' or not public.fn_te_custodia(v_fila.situacion, v_trabajo.donde_se_hace, v_fila.recibido_en) then
    raise exception 'El equipo original tiene que estar terminado en el taller';
  end if;
  if v_fila.terminado_en > p_fecha then raise exception 'No se puede entregar antes de terminar'; end if;
  -- Por el equipo y no solo por la fila: al rectificar, la fila es otra y el préstamo sigue.
  if exists (select 1 from public.equipos_prestamos p where (p.trabajo_equipo_id = p_trabajo_equipo_id or p.equipo_original_id = p_equipo_retirado_id) and p.recogido_en is null) then
    raise exception 'Ya hay un equipo prestado en lugar de este: recógelo antes de dejar otro';
  end if;
  v_centro := coalesce((select pl.centro_id from public.planes pl where pl.id = v_trabajo.plan_id), v_trabajo.centro_id);
  if v_centro is null then raise exception 'El trabajo no tiene centro donde dejar el equipo'; end if;
  if p_cobertura = 'SE_QUEDA' and exists (select 1 from public.plan_equipos pe
       where pe.equipo_id = p_equipo_retirado_id and pe.baja_en is null and pe.alta_en > p_fecha) then
    raise exception 'La fecha (%) es anterior al alta del equipo original en un plan: corrige la fecha', p_fecha;
  end if;

  select c.equipo_colocado_id, c.centro_anterior_id, c.movimiento_id into v_nuevo, v_centro_anterior, v_movimiento
    from public.fn_equipo_colocar_en_centro(v_centro, case when p_cobertura = 'SE_QUEDA' then v_trabajo.plan_id end, p_trabajo_id,
      p_modelo, p_modelo_id, p_numero_serie, p_fecha, v_quien.autor, p_origen) c;
  if v_nuevo = p_equipo_retirado_id then raise exception 'El equipo que dejas tiene que ser distinto del original'; end if;
  if exists (select 1 from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id and te.equipo_id = v_nuevo and not te.anulado) then
    raise exception 'El equipo que dejas ya está en este trabajo';
  end if;
  if exists (select 1 from public.equipos_prestamos p where p.equipo_prestado_id = v_nuevo and p.recogido_en is null) then
    raise exception 'Ese equipo está prestado en otro centro: recógelo antes';
  end if;

  if p_cobertura = 'SE_QUEDA' then
    with bajas as (
      update public.plan_equipos set baja_en = p_fecha where equipo_id = p_equipo_retirado_id and baja_en is null returning id, plan_id
    ) select coalesce(array_agg(id), '{}'), coalesce(array_agg(distinct plan_id), '{}') into v_vinculos, v_planes from bajas;
    with nuevos as (
      insert into public.plan_equipos (plan_id, equipo_id, alta_en) select pl, v_nuevo, p_fecha from unnest(v_planes) pl
      on conflict (plan_id, equipo_id) where baja_en is null do nothing returning id
    ) select coalesce(array_agg(id), '{}') into v_heredados from nuevos;
    update public.equipos set en_alquiler = false where id = v_nuevo and en_alquiler;
    update public.equipos set centro_id = null where id = p_equipo_retirado_id;
    -- El día en que se terminó no cambia: es el que renueva el plan.
    update public.trabajo_equipos set equipo_id = v_nuevo, retirado_equipo_id = p_equipo_retirado_id, situacion = 'ENTREGADO',
      entregado_en = p_fecha, actualizado_por = v_quien.autor, actualizado_en = now() where id = p_trabajo_equipo_id;
  else
    update public.equipos set en_alquiler = true where id = v_nuevo;
    insert into public.equipos_prestamos (trabajo_id, trabajo_equipo_id, equipo_prestado_id, equipo_original_id, centro_id, dejado_en, dejado_por)
    values (p_trabajo_id, p_trabajo_equipo_id, v_nuevo, p_equipo_retirado_id, v_centro, p_fecha, v_quien.autor) returning id into v_prestamo;
  end if;

  perform public.fn_evento_registrar(p_clave, 'trabajo_entregar_otro', 'trabajo_equipos', p_trabajo_equipo_id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'plan_id', v_trabajo.plan_id, 'cobertura', p_cobertura, 'fecha', p_fecha,
      'equipo_original_id', p_equipo_retirado_id, 'equipo_dejado_id', v_nuevo, 'centro_id', v_centro, 'centro_anterior_id', v_centro_anterior,
      'movimiento_id', v_movimiento, 'prestamo_id', v_prestamo, 'vinculos_retirados', to_jsonb(v_vinculos),
      'planes_heredados', to_jsonb(v_planes), 'vinculos_heredados', to_jsonb(v_heredados)), p_origen, v_quien.autor);
  return p_trabajo_equipo_id;
end $$;

-- 3 · Recoger el prestado ------------------------------------------------------------------------------------------------------------------
create function public.fn_prestamo_recoger(p_clave uuid, p_trabajo_id bigint, p_prestamo_id bigint, p_fecha date, p_autor uuid default null,
  p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_quien record; v_prev text; v_t public.trabajos; v_p public.equipos_prestamos;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina', 'tecnico') then
    raise exception 'Perfil sin permiso para recoger un equipo prestado';
  end if;
  -- El trabajo puede estar ya cerrado: el prestado se puede recoger después. El técnico, solo los suyos.
  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found or (v_quien.rol = 'tecnico' and v_t.tecnico_id is not null and v_t.tecnico_id <> v_quien.autor) then
    raise exception 'El trabajo % no existe o no es tuyo', p_trabajo_id;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(152, 1);
  select * into v_p from public.equipos_prestamos p where p.id = p_prestamo_id and p.trabajo_id = p_trabajo_id for update;
  if not found then raise exception 'Ese préstamo no es de este trabajo'; end if;
  if v_p.recogido_en is not null then raise exception 'Ese equipo prestado ya está recogido'; end if;
  perform public.fn_fecha_visita_valida(p_fecha, v_quien.rol);
  if p_fecha < v_p.dejado_en then raise exception 'No se puede recoger antes de haberlo dejado'; end if;
  if exists (select 1 from public.plan_equipos pe where pe.equipo_id = v_p.equipo_prestado_id and pe.baja_en is null) then
    raise exception 'El equipo prestado está ahora en un plan de mantenimiento: la oficina tiene que sacarlo antes del plan';
  end if;
  update public.equipos set en_alquiler = false, centro_id = case when centro_id = v_p.centro_id then null else centro_id end
   where id = v_p.equipo_prestado_id;
  update public.equipos_prestamos set recogido_en = p_fecha, recogido_por = v_quien.autor where id = p_prestamo_id;
  perform public.fn_evento_registrar(p_clave, 'prestamo_recoger', 'equipos_prestamos', p_prestamo_id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'prestamo_id', p_prestamo_id, 'equipo_id', v_p.equipo_prestado_id, 'centro_id', v_p.centro_id,
      'fecha', p_fecha), p_origen, v_quien.autor);
  return p_prestamo_id;
end $$;

revoke all on function public.fn_trabajo_confirmar(uuid, bigint, uuid, text),
  public.fn_trabajo_entregar_otro(uuid, bigint, bigint, bigint, text, text, date, text, uuid, text, bigint),
  public.fn_prestamo_recoger(uuid, bigint, bigint, date, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_confirmar(uuid, bigint, uuid, text),
  public.fn_trabajo_entregar_otro(uuid, bigint, bigint, bigint, text, text, date, text, uuid, text, bigint),
  public.fn_prestamo_recoger(uuid, bigint, bigint, date, uuid, text) to authenticated, service_role;

-- 4 · La cola del móvil: se parte de la definición VIGENTE y se añaden dos operaciones, sin copiarla (prueba 108) ------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_de  text := '    else raise exception ''Operación del móvil desconocida: %'', coalesce(p_operacion,''?'');';
  v_t   text := pg_get_functiondef('public.fn_movil_trabajo(text,jsonb)'::regprocedure);
  v_tde text := '''trabajo_equipo_sustituir'', ''trabajo_no_realizado'' then';
begin
  if (length(v_def) - length(replace(v_def, v_de, ''))) <> length(v_de) then
    raise exception 'fn_movil_ejecutar cambió: no se encuentra una sola vez su final';
  end if;
  if (length(v_t) - length(replace(v_t, v_tde, ''))) <> length(v_tde) then
    raise exception 'fn_movil_trabajo cambió: no se encuentra una sola vez la lista de operaciones con trabajo';
  end if;
  execute replace(v_def, v_de,
    '    when ''trabajo_entregar_otro'' then return to_jsonb(public.fn_trabajo_entregar_otro(p_clave,(a->>''trabajo_id'')::bigint,(a->>''trabajo_equipo_id'')::bigint,(a->>''equipo_retirado_id'')::bigint,a->>''modelo'',a->>''numero_serie'',(a->>''fecha'')::date,a->>''cobertura'',p_autor,p_origen,(a->>''modelo_id'')::bigint));' || E'\n' ||
    '    when ''prestamo_recoger'' then return to_jsonb(public.fn_prestamo_recoger(p_clave,(a->>''trabajo_id'')::bigint,(a->>''prestamo_id'')::bigint,(a->>''fecha'')::date,p_autor,p_origen));' || E'\n' || v_de);
  execute replace(v_t, v_tde, '''trabajo_equipo_sustituir'', ''trabajo_no_realizado'', ''trabajo_entregar_otro'', ''prestamo_recoger'' then');
end $$;
