-- SAT-KO · Cobertura TOTAL y SELECT por modelo, cobertura del plan y piezas cambiadas por el técnico (#545).
--
-- Decisiones de administración del 20/12/2026:
--   · 20:44 · El técnico marca las piezas cambiadas al cerrar un mantenimiento: SÍ. Marcar una pieza la añade sola al
--             pedido como cargo, respetando la cobertura: SÍ.
--   · 21:02 · Las modalidades se llaman «Cobertura TOTAL» y «Cobertura SELECT» (no «SAT TOTAL»).
--   · 21:04 · «Apruebo cambio de permiso para técnico y que marque las piezas» (R7, aprobado expreso).
--   · 21:12 · «Tenemos una hoja en blanco: monta lo aprobado.» Lo que cubre cada modalidad se marca por modelo, junto a
--             sus piezas, en la ficha del modelo (decisión del test del modelo: «la cobertura se define por modelo, con
--             piezas y tareas en dos listas y marca de TOTAL/SELECT en cada una, congelada en el expediente»).
--
-- Qué añade:
--   1. `coberturas`: catálogo (R6) con TOTAL y SELECT.
--   2. `modelo_piezas.cubre_total` / `cubre_select`: qué cubre cada modalidad, por pieza o trabajo incluido (los
--      artículos de servicio van en la misma composición; la pantalla los enseña como «trabajos incluidos»). Cambiar
--      una marca es una versión nueva de la fila: la anterior queda de baja (nada se borra).
--   3. `planes.cobertura`: la cobertura contratada del plan (vacía = sin cobertura). La cambia Administración
--      (`fn_plan_cobertura`), como el resto de los datos del plan.
--   4. `trabajos.cobertura`: la del plan, CONGELADA al abrir el trabajo (disparador). Los trabajos abiertos antes de esta
--      migración la toman del plan la primera vez que se marca una pieza.
--   5. `trabajo_piezas`: piezas cambiadas en cada equipo de un trabajo, con la versión del escandallo usada, si quedó
--      cubierta y qué pasó con el cargo. Nada se borra: quitar una marca es una baja.
--   6. `fn_trabajo_pieza_marcar` / `fn_trabajo_pieza_quitar` / `fn_trabajo_piezas_opciones`.
--   7. `modelos_equipos.cobertura_definida_en/por` + `fn_modelo_cobertura_definida`: Oficina o Administración declaran
--      expresamente que las coberturas de un modelo están revisadas. Sin esa marca no se calcula ninguna cobertura.
--
-- El cargo (corregido tras el dictamen del 20/12). Esta migración NO escribe en el pedido: el pedido tiene su propio
-- flujo (borrador → generar) que sustituye las líneas, y un cargo escrito por fuera se perdería o se duplicaría. La pieza
-- anotada guarda su situación económica y la oficina la ve en «Cargos por revisar»:
--   · SIN_CARGO            la cobertura del trabajo la incluye.
--   · POR_REVISAR          no la incluye (o el trabajo no tiene cobertura): es cargo; la oficina lo pasa al pedido.
--   · PENDIENTE_COBERTURA  el trabajo tiene cobertura, pero el modelo aún no tiene sus coberturas revisadas
--                          (`modelos_equipos.cobertura_definida_en`): no se sabe si es cargo (`cubierta` vacía); nunca se
--                          cobra por defecto. Cambiar después qué cubre cada modalidad quita la marca de revisadas.
-- La oficina deja constancia de lo que hizo con cada cargo (`fn_trabajo_pieza_revisar`: en el pedido / no se cobra).
-- El paso automático al pedido, integrado con el borrador y con una identidad estable por pieza, va en un cambio aparte.
--
-- PERMISO NUEVO (R7, aprobado el 20/12 a las 21:04): el técnico escribe en `trabajo_piezas` de SUS trabajos (asignados a
-- él o sin asignar), solo abiertos, solo por estas funciones (nunca escritura directa: no hay políticas de escritura).
-- No escribe en el pedido. Oficina y Administración pueden hacer lo mismo.
--
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261220230000_coberturas_piezas_cambiadas.sql.

-- ---------------------------------------------------------------------------
-- 1. Catálogo de coberturas
-- ---------------------------------------------------------------------------
create table public.coberturas (
  codigo text primary key check (codigo ~ '^[A-Z]+$'),
  nombre text not null,
  orden  smallint not null unique
);
comment on table public.coberturas is 'Modalidades de cobertura de un plan: Cobertura TOTAL y Cobertura SELECT.';
insert into public.coberturas (codigo, nombre, orden) values ('TOTAL', 'Cobertura TOTAL', 1), ('SELECT', 'Cobertura SELECT', 2);
alter table public.coberturas enable row level security;
revoke all on public.coberturas from public, anon, authenticated;
grant select on public.coberturas to authenticated;
create policy todos_leen on public.coberturas for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 2. Qué cubre cada modalidad, en la composición del modelo
-- ---------------------------------------------------------------------------
alter table public.modelo_piezas
  add column cubre_total  boolean not null default false,
  add column cubre_select boolean not null default false;
comment on column public.modelo_piezas.cubre_total is 'La pieza o trabajo entra en la Cobertura TOTAL de este modelo.';
comment on column public.modelo_piezas.cubre_select is 'La pieza o trabajo entra en la Cobertura SELECT de este modelo.';

-- Coberturas del modelo revisadas expresamente (P1 del dictamen del 20/12: la ausencia de marcas no es «no cubierto»).
alter table public.modelos_equipos
  add column cobertura_definida_en  timestamptz,
  add column cobertura_definida_por uuid references public.usuarios (id);
comment on column public.modelos_equipos.cobertura_definida_en is
  'Cuándo se declararon revisadas las coberturas TOTAL/SELECT de este modelo. Vacío: sin definir (no se calcula cobertura).';

create function public.fn_modelo_cobertura_definida(p_clave uuid, p_modelo_id bigint, p_definida boolean,
                                                    p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; m public.modelos_equipos;
  v_huella text := md5(jsonb_build_array('modelo_cobertura_definida', p_modelo_id, p_definida)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'modelo_cobertura_definida', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración definen las coberturas de un modelo';
  end if;
  if p_definida is null then raise exception 'Falta indicar si las coberturas están revisadas'; end if;
  select * into m from public.modelos_equipos where id = p_modelo_id for update;
  if not found then raise exception 'El modelo no existe'; end if;
  update public.modelos_equipos
     set cobertura_definida_en = case when p_definida then now() end,
         cobertura_definida_por = case when p_definida then v_quien.autor end
   where id = m.id;
  perform public.fn_evento_registrar(p_clave, 'modelo_cobertura_definida', 'modelos_equipos', m.id::text,
    jsonb_build_object('antes', m.cobertura_definida_en is not null, 'despues', p_definida, 'peticion', v_huella), p_origen, v_quien.autor);
  return m.id;
end $$;
revoke all on function public.fn_modelo_cobertura_definida(uuid, bigint, boolean, uuid, text) from public, anon;
grant execute on function public.fn_modelo_cobertura_definida(uuid, bigint, boolean, uuid, text) to authenticated;

-- La misma función que en 20261220210000, ahora con las dos marcas. Una marca distinta = versión nueva de la fila.
create or replace function public.fn_modelo_piezas_guardar(p_clave uuid, p_modelo_id bigint, p_piezas jsonb,
                                                p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_antes jsonb; v_despues jsonb; v_cob_cambia boolean; v_revision_anulada boolean;
  v_huella text := md5(jsonb_build_array('modelo_piezas_guardar', p_modelo_id, p_piezas)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'modelo_piezas_guardar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración cambian las piezas de un modelo';
  end if;
  perform 1 from public.modelos_equipos where id = p_modelo_id for update;
  if not found then raise exception 'El modelo no existe'; end if;
  if jsonb_typeof(p_piezas) is distinct from 'array' then raise exception 'Faltan las piezas del modelo'; end if;
  if exists (select 1 from jsonb_array_elements(p_piezas) x
             where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'articulo_id', '') !~ '^[0-9]+$'
                or (x ? 'cantidad' and (coalesce(x ->> 'cantidad', '') !~ '^[0-9]{1,3}$' or (x ->> 'cantidad')::int < 1))
                or (x ? 'cubre_total' and jsonb_typeof(x -> 'cubre_total') <> 'boolean')
                or (x ? 'cubre_select' and jsonb_typeof(x -> 'cubre_select') <> 'boolean')) then
    raise exception 'Cada pieza necesita un artículo, una cantidad entre 1 y 999 y, si se indica, qué cobertura la incluye (sí o no)';
  end if;
  if exists (select 1 from jsonb_array_elements(p_piezas) x
             where not exists (select 1 from public.articulos a where a.id = (x ->> 'articulo_id')::bigint)) then
    raise exception 'Alguna pieza no está en el catálogo de artículos';
  end if;
  if (select count(*) from jsonb_array_elements(p_piezas)) <>
     (select count(distinct x ->> 'articulo_id') from jsonb_array_elements(p_piezas) x) then
    raise exception 'Una pieza está repetida: indica su cantidad en lugar de ponerla dos veces';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', articulo_id, 'cantidad', cantidad, 'cubre_total', cubre_total,
                                               'cubre_select', cubre_select) order by orden), '[]')
    into v_antes from public.modelo_piezas where modelo_id = p_modelo_id and baja_en is null;

  -- Baja (nunca borrado) de lo vigente que ya no está igual.
  update public.modelo_piezas mp set baja_en = now(), baja_por = v_quien.autor
  where mp.modelo_id = p_modelo_id and mp.baja_en is null
    and not exists (select 1 from jsonb_array_elements(p_piezas) with ordinality as e(x, n)
                    where (x ->> 'articulo_id')::bigint = mp.articulo_id
                      and coalesce((x ->> 'cantidad')::smallint, 1) = mp.cantidad and n = mp.orden
                      and coalesce((x ->> 'cubre_total')::boolean, false) = mp.cubre_total
                      and coalesce((x ->> 'cubre_select')::boolean, false) = mp.cubre_select);
  insert into public.modelo_piezas (modelo_id, articulo_id, cantidad, orden, cubre_total, cubre_select, alta_por)
  select p_modelo_id, q.articulo_id, q.cantidad, q.orden, q.cubre_total, q.cubre_select, v_quien.autor
  from (select (x ->> 'articulo_id')::bigint as articulo_id, coalesce((x ->> 'cantidad')::smallint, 1) as cantidad,
               n::smallint as orden, coalesce((x ->> 'cubre_total')::boolean, false) as cubre_total,
               coalesce((x ->> 'cubre_select')::boolean, false) as cubre_select
        from jsonb_array_elements(p_piezas) with ordinality as e(x, n)) q
  where not exists (select 1 from public.modelo_piezas mp
                    where mp.modelo_id = p_modelo_id and mp.baja_en is null and mp.articulo_id = q.articulo_id
                      and mp.cantidad = q.cantidad and mp.orden = q.orden
                      and mp.cubre_total = q.cubre_total and mp.cubre_select = q.cubre_select);

  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', articulo_id, 'cantidad', cantidad, 'cubre_total', cubre_total,
                                               'cubre_select', cubre_select) order by orden), '[]')
    into v_despues from public.modelo_piezas where modelo_id = p_modelo_id and baja_en is null;

  -- P1-1 del dictamen del 20/12 (2.ª vuelta): la revisión de coberturas vale para lo que se revisó. Si cambia QUÉ PIEZAS
  -- hay o QUÉ CUBRE cada modalidad, la marca «coberturas revisadas» se quita y el modelo vuelve a «pendiente de revisar»
  -- (lo nuevo que se anote queda PENDIENTE_COBERTURA hasta que alguien lo vuelva a revisar). Cambiar solo la cantidad
  -- habitual o el orden no cambia las condiciones económicas: no la quita.
  v_cob_cambia := (select coalesce(jsonb_agg(jsonb_build_array(x -> 'articulo_id', x -> 'cubre_total', x -> 'cubre_select')
                                             order by (x ->> 'articulo_id')::bigint), '[]') from jsonb_array_elements(v_antes) x)
                  is distinct from
                  (select coalesce(jsonb_agg(jsonb_build_array(x -> 'articulo_id', x -> 'cubre_total', x -> 'cubre_select')
                                             order by (x ->> 'articulo_id')::bigint), '[]') from jsonb_array_elements(v_despues) x);
  if v_cob_cambia then
    update public.modelos_equipos set cobertura_definida_en = null, cobertura_definida_por = null
     where id = p_modelo_id and cobertura_definida_en is not null
    returning true into v_revision_anulada;
  end if;

  perform public.fn_evento_registrar(p_clave, 'modelo_piezas_guardar', 'modelos_equipos', p_modelo_id::text,
    jsonb_build_object('antes', v_antes, 'despues', v_despues, 'revision_coberturas_anulada', coalesce(v_revision_anulada, false),
                       'peticion', v_huella), p_origen, v_quien.autor);
  return p_modelo_id;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Cobertura del plan
-- ---------------------------------------------------------------------------
alter table public.planes add column cobertura text references public.coberturas (codigo);
comment on column public.planes.cobertura is 'Cobertura contratada: TOTAL, SELECT o vacía (sin cobertura). La cambia Administración.';

create function public.fn_plan_cobertura(p_clave uuid, p_plan_id text, p_cobertura text, p_autor uuid default null,
                                         p_origen text default 'OFICINA')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_antes text;
  v_huella text := md5(jsonb_build_array('plan_cobertura', p_plan_id, p_cobertura)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'plan_cobertura', v_huella);
  if v_prev is not null then return v_prev; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia la cobertura de un plan'; end if;
  if p_cobertura is not null and not exists (select 1 from public.coberturas where codigo = p_cobertura) then
    raise exception 'Cobertura desconocida';
  end if;
  select cobertura into v_antes from public.planes where id = p_plan_id for update;
  if not found then raise exception 'El plan no existe'; end if;
  update public.planes set cobertura = p_cobertura where id = p_plan_id;
  perform public.fn_evento_registrar(p_clave, 'plan_cobertura', 'planes', p_plan_id,
    jsonb_build_object('campos', jsonb_build_object('cobertura', jsonb_build_object('antes', v_antes, 'despues', p_cobertura)),
                       'peticion', v_huella), p_origen, v_quien.autor);
  return p_plan_id;
end $$;
revoke all on function public.fn_plan_cobertura(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.fn_plan_cobertura(uuid, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Cobertura del trabajo, congelada al abrirlo
-- ---------------------------------------------------------------------------
alter table public.trabajos
  add column cobertura text references public.coberturas (codigo),
  add column cobertura_fijada_en timestamptz;
comment on column public.trabajos.cobertura is 'Cobertura del plan en el momento de abrir el trabajo (congelada). Vacía: sin cobertura.';

create function public.fn_trabajo_fijar_cobertura()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.cobertura_fijada_en is null then
    if new.cobertura is null and new.plan_id is not null then
      select p.cobertura into new.cobertura from public.planes p where p.id = new.plan_id;
    end if;
    new.cobertura_fijada_en := now();
  end if;
  return new;
end $$;
revoke all on function public.fn_trabajo_fijar_cobertura() from public, anon, authenticated;
create trigger trabajos_fijar_cobertura before insert on public.trabajos
  for each row execute function public.fn_trabajo_fijar_cobertura();

-- ---------------------------------------------------------------------------
-- 5. Piezas cambiadas
-- ---------------------------------------------------------------------------
create table public.trabajo_piezas (
  id                 bigint generated always as identity primary key,
  trabajo_id         bigint not null references public.trabajos (id),
  trabajo_equipo_id  bigint not null references public.trabajo_equipos (id),
  articulo_id        bigint not null references public.articulos (id),
  modelo_pieza_id    bigint not null references public.modelo_piezas (id),   -- la versión del escandallo que se usó
  cantidad           smallint not null default 1 check (cantidad between 1 and 999),
  cobertura          text references public.coberturas (codigo),           -- la del trabajo en ese momento
  cubierta           boolean,                    -- sí / no / vacío = aún no se sabe (P1-3 del dictamen: pendiente)
  cargo              text not null check (cargo in ('SIN_CARGO', 'POR_REVISAR', 'PENDIENTE_COBERTURA')),
  anotado_por        uuid not null references public.usuarios (id),
  anotado_en         timestamptz not null default now(),
  baja_en            timestamptz,
  baja_por           uuid references public.usuarios (id),
  -- P1-2 del dictamen del 20/12 (2.ª vuelta): qué hizo la oficina con un cargo por revisar o pendiente, quién y cuándo.
  revision           text check (revision in ('EN_PEDIDO', 'NO_SE_COBRA')),
  revision_nota      text,
  revisada_en        timestamptz,
  revisada_por       uuid references public.usuarios (id),
  constraint trabajo_piezas_cubierta check ((cubierta is null) = (cargo = 'PENDIENTE_COBERTURA')
                                            and (cubierta is null or cubierta = (cargo = 'SIN_CARGO'))),
  constraint trabajo_piezas_revision check ((revision is null) = (revisada_en is null) and (revision is null) = (revisada_por is null)
                                            and (revision is null or cargo <> 'SIN_CARGO')
                                            and (revision is distinct from 'NO_SE_COBRA' or coalesce(btrim(revision_nota), '') <> '')),
  constraint trabajo_piezas_baja check (baja_por is null or baja_en is not null)
);
comment on table public.trabajo_piezas is
  'Piezas cambiadas en cada equipo de un trabajo, con su cobertura y su cargo. Nada se borra: quitar una marca es una baja.';
create unique index trabajo_piezas_vigente on public.trabajo_piezas (trabajo_equipo_id, articulo_id) where baja_en is null;
create index trabajo_piezas_trabajo_idx on public.trabajo_piezas (trabajo_id) where baja_en is null;
create index trabajo_piezas_cargos_idx on public.trabajo_piezas (cargo) where baja_en is null and cargo <> 'SIN_CARGO';

alter table public.trabajo_piezas enable row level security;
revoke all on public.trabajo_piezas from public, anon, authenticated;
grant select on public.trabajo_piezas to authenticated;
create policy oficina_lee on public.trabajo_piezas for select to authenticated using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.trabajo_piezas for select to authenticated using (public.fn_trabajo_es_mio(trabajo_id));

-- ¿Puede esta persona anotar piezas en este trabajo? Oficina y Administración, en cualquiera; el técnico, en los suyos
-- (asignados a él o sin asignar). Interna.
create function public.fn_trabajo_piezas_acceso(p_autor uuid, p_rol text, p_trabajo public.trabajos)
returns boolean language sql stable security invoker set search_path = '' as $$
  select p_rol in ('administracion', 'oficina')
      or (p_rol = 'tecnico' and (p_trabajo.tecnico_id is null or p_trabajo.tecnico_id = p_autor));
$$;
revoke all on function public.fn_trabajo_piezas_acceso(uuid, text, public.trabajos) from public, anon, authenticated;

create function public.fn_trabajo_pieza_marcar(p_clave uuid, p_trabajo_equipo_id bigint, p_articulo_id bigint,
                                               p_cantidad integer default 1, p_autor uuid default null,
                                               p_origen text default 'MOVIL')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; te public.trabajo_equipos; t public.trabajos; mp public.modelo_piezas; a public.articulos;
  v_modelo bigint; v_cubierta boolean; v_cargo text; v_id bigint;
  v_huella text := md5(jsonb_build_array('trabajo_pieza_marcar', p_trabajo_equipo_id, p_articulo_id, p_cantidad)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_pieza_marcar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.autor is null or v_quien.rol is null then raise exception 'Hay que entrar con una cuenta'; end if;
  if p_cantidad is null or p_cantidad not between 1 and 999 then raise exception 'La cantidad tiene que estar entre 1 y 999'; end if;

  select * into te from public.trabajo_equipos where id = p_trabajo_equipo_id;
  if not found or te.anulado then raise exception 'Ese equipo no está en el trabajo'; end if;
  select * into t from public.trabajos where id = te.trabajo_id for update;
  if not public.fn_trabajo_piezas_acceso(v_quien.autor, v_quien.rol, t) then raise exception 'Ese trabajo no es tuyo'; end if;
  if t.estado <> 'ABIERTO' then raise exception 'Solo se anotan piezas en trabajos abiertos'; end if;
  if te.equipo_id is null then raise exception 'Para anotar piezas, el equipo tiene que estar identificado'; end if;
  select e.modelo_id into v_modelo from public.equipos e where e.id = te.equipo_id;
  if v_modelo is null then raise exception 'El equipo no tiene modelo: no se sabe qué piezas lleva'; end if;
  select * into mp from public.modelo_piezas
   where modelo_id = v_modelo and articulo_id = p_articulo_id and baja_en is null;
  if not found then raise exception 'Esa pieza no está en el escandallo del modelo del equipo'; end if;
  if exists (select 1 from public.trabajo_piezas
             where trabajo_equipo_id = te.id and articulo_id = p_articulo_id and baja_en is null) then
    raise exception 'Esa pieza ya está anotada en este equipo';
  end if;
  select * into a from public.articulos where id = p_articulo_id;

  -- Trabajos abiertos antes de las coberturas: la toman del plan ahora y queda fijada.
  if t.cobertura_fijada_en is null then
    update public.trabajos w set cobertura = (select p.cobertura from public.planes p where p.id = w.plan_id),
                                 cobertura_fijada_en = now()
     where w.id = t.id returning * into t;
  end if;
  if t.cobertura is null then
    v_cubierta := false; v_cargo := 'POR_REVISAR';                 -- sin cobertura contratada: es cargo
  elsif not exists (select 1 from public.modelos_equipos me where me.id = v_modelo and me.cobertura_definida_en is not null) then
    v_cubierta := null; v_cargo := 'PENDIENTE_COBERTURA';          -- coberturas del modelo sin revisar: no se sabe
  else
    v_cubierta := case t.cobertura when 'TOTAL' then mp.cubre_total when 'SELECT' then mp.cubre_select else false end;
    v_cargo := case when v_cubierta then 'SIN_CARGO' else 'POR_REVISAR' end;
  end if;

  insert into public.trabajo_piezas (trabajo_id, trabajo_equipo_id, articulo_id, modelo_pieza_id, cantidad, cobertura,
                                     cubierta, cargo, anotado_por)
  values (t.id, te.id, p_articulo_id, mp.id, p_cantidad, t.cobertura, v_cubierta, v_cargo, v_quien.autor)
  returning id into v_id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_pieza_marcar', 'trabajo_piezas', v_id::text,
    jsonb_build_object('trabajo_id', t.id, 'trabajo_equipo_id', te.id, 'articulo_id', p_articulo_id, 'cantidad', p_cantidad,
                       'cobertura', t.cobertura, 'cubierta', v_cubierta, 'cargo', v_cargo,
                       'peticion', v_huella), p_origen, v_quien.autor);
  return v_id;
end $$;
comment on function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text) is
  'Anota una pieza cambiada en un equipo del trabajo, con su cobertura y su situación económica (no escribe en el pedido).';
revoke all on function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text) to authenticated;

create function public.fn_trabajo_pieza_quitar(p_clave uuid, p_trabajo_pieza_id bigint, p_autor uuid default null,
                                               p_origen text default 'MOVIL')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; tp public.trabajo_piezas; t public.trabajos;
  v_huella text := md5(jsonb_build_array('trabajo_pieza_quitar', p_trabajo_pieza_id)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_pieza_quitar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.autor is null or v_quien.rol is null then raise exception 'Hay que entrar con una cuenta'; end if;
  select * into tp from public.trabajo_piezas where id = p_trabajo_pieza_id for update;
  if not found or tp.baja_en is not null then raise exception 'Esa pieza no está anotada'; end if;
  select * into t from public.trabajos where id = tp.trabajo_id for update;
  if not public.fn_trabajo_piezas_acceso(v_quien.autor, v_quien.rol, t) then raise exception 'Ese trabajo no es tuyo'; end if;
  if t.estado <> 'ABIERTO' then raise exception 'Solo se quitan piezas en trabajos abiertos'; end if;
  if tp.revision is not null then
    raise exception 'La oficina ya ha revisado el cargo de esa pieza: pídele que la corrija';
  end if;
  update public.trabajo_piezas set baja_en = now(), baja_por = v_quien.autor where id = tp.id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_pieza_quitar', 'trabajo_piezas', tp.id::text,
    jsonb_build_object('trabajo_id', t.id, 'trabajo_equipo_id', tp.trabajo_equipo_id, 'articulo_id', tp.articulo_id,
                       'peticion', v_huella), p_origen, v_quien.autor);
  return tp.id;
end $$;
revoke all on function public.fn_trabajo_pieza_quitar(uuid, bigint, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_pieza_quitar(uuid, bigint, uuid, text) to authenticated;

-- P1-2 del dictamen del 20/12 (2.ª vuelta): Oficina o Administración dejan constancia de qué han hecho con un cargo por
-- revisar o pendiente de cobertura: «ya está en el pedido» o «no se cobra» (con el motivo). Una vez revisado no cambia
-- ni se puede quitar la pieza: así la lista no invita a pasar el mismo cargo dos veces. No escribe en el pedido.
create function public.fn_trabajo_pieza_revisar(p_clave uuid, p_trabajo_pieza_id bigint, p_revision text,
                                                p_nota text default null, p_autor uuid default null,
                                                p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; tp public.trabajo_piezas;
  v_huella text := md5(jsonb_build_array('trabajo_pieza_revisar', p_trabajo_pieza_id, p_revision, nullif(btrim(p_nota), ''))::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_pieza_revisar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración revisan los cargos';
  end if;
  if p_revision is null or p_revision not in ('EN_PEDIDO', 'NO_SE_COBRA') then raise exception 'Revisión desconocida'; end if;
  if p_revision = 'NO_SE_COBRA' and coalesce(btrim(p_nota), '') = '' then raise exception 'Explica por qué no se cobra'; end if;
  select * into tp from public.trabajo_piezas where id = p_trabajo_pieza_id for update;
  if not found or tp.baja_en is not null then raise exception 'Esa pieza no está anotada'; end if;
  if tp.cargo = 'SIN_CARGO' then raise exception 'Esa pieza está cubierta: no hay cargo que revisar'; end if;
  if tp.revision is not null then raise exception 'Ese cargo ya está revisado'; end if;
  -- P1-1 del dictamen del 20/12 (3.ª vuelta): el cierre técnico no espera al económico. Con el trabajo ya cerrado, el borrador de
  -- pedido no se puede abrir (fn_pedido_borrador_abrir exige ABIERTO): la oficina pasa el cargo a mano en Líder y deja aquí la
  -- referencia del pedido. Sin reabrir el trabajo ni duplicar el expediente.
  if p_revision = 'EN_PEDIDO' and coalesce(btrim(p_nota), '') = ''
     and exists (select 1 from public.trabajos w where w.id = tp.trabajo_id and w.estado <> 'ABIERTO') then
    raise exception 'El trabajo ya está cerrado: indica la referencia del pedido de Líder en el que has pasado el cargo';
  end if;
  update public.trabajo_piezas set revision = p_revision, revision_nota = nullif(btrim(p_nota), ''),
         revisada_en = now(), revisada_por = v_quien.autor
   where id = tp.id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_pieza_revisar', 'trabajo_piezas', tp.id::text,
    jsonb_build_object('trabajo_id', tp.trabajo_id, 'articulo_id', tp.articulo_id, 'cargo', tp.cargo, 'revision', p_revision,
                       'nota', nullif(btrim(p_nota), ''), 'peticion', v_huella), p_origen, v_quien.autor);
  return tp.id;
end $$;
comment on function public.fn_trabajo_pieza_revisar(uuid, bigint, text, text, uuid, text) is
  'Oficina o Administración anotan qué hicieron con un cargo por revisar: ya está en el pedido o no se cobra (con motivo).';
revoke all on function public.fn_trabajo_pieza_revisar(uuid, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_pieza_revisar(uuid, bigint, text, text, uuid, text) to authenticated;

-- Lo que la pantalla necesita para un equipo: las piezas vigentes de su modelo y, además, las ya anotadas aunque hayan
-- salido del escandallo después (P1 del dictamen del 20/12), con la cobertura que les corresponde y si están anotadas.
-- Mismo acceso que marcar. Sin modelo ni anotaciones, no devuelve nada (la pantalla no enseña el bloque).
create function public.fn_trabajo_piezas_opciones(p_trabajo_equipo_id bigint)
returns table (articulo_id bigint, codigo text, descripcion text, es_servicio boolean, cantidad_habitual smallint,
               cobertura text, cubierta boolean, anotada_id bigint, anotada_cantidad smallint, cargo text, en_escandallo boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_quien record; te public.trabajo_equipos; t public.trabajos; v_modelo bigint; v_cob text; v_definida boolean;
begin
  select * into v_quien from public.fn_autor_rol(null);
  select * into te from public.trabajo_equipos where id = p_trabajo_equipo_id;
  if not found then return; end if;
  select * into t from public.trabajos where id = te.trabajo_id;
  if v_quien.rol is null or not public.fn_trabajo_piezas_acceso(v_quien.autor, v_quien.rol, t) then
    raise exception 'Ese trabajo no es tuyo';
  end if;
  select e.modelo_id into v_modelo from public.equipos e where e.id = te.equipo_id;
  v_cob := case when t.cobertura_fijada_en is null then (select p.cobertura from public.planes p where p.id = t.plan_id) else t.cobertura end;
  v_definida := exists (select 1 from public.modelos_equipos me where me.id = v_modelo and me.cobertura_definida_en is not null);
  return query
    select a.id, a.codigo, a.descripcion, coalesce(a.es_servicio, false), mp.cantidad, v_cob,
           case when v_cob is null then false                      -- sin cobertura contratada: no está cubierta
                when not v_definida then null                     -- P1-3: coberturas del modelo sin revisar: no se sabe
                when v_cob = 'TOTAL' then mp.cubre_total when v_cob = 'SELECT' then mp.cubre_select else false end,
           tp.id, tp.cantidad, tp.cargo, true
    from public.modelo_piezas mp
    join public.articulos a on a.id = mp.articulo_id
    left join public.trabajo_piezas tp on tp.trabajo_equipo_id = te.id and tp.articulo_id = a.id and tp.baja_en is null
    where mp.modelo_id = v_modelo and mp.baja_en is null and not coalesce(a.es_servicio, false)
    union all
    -- Anotadas y vigentes cuya pieza ya no está en el escandallo actual: se ven con la versión con que se anotaron.
    select a.id, a.codigo, a.descripcion, coalesce(a.es_servicio, false), mpv.cantidad, tp.cobertura, tp.cubierta,
           tp.id, tp.cantidad, tp.cargo, false
    from public.trabajo_piezas tp
    join public.articulos a on a.id = tp.articulo_id
    join public.modelo_piezas mpv on mpv.id = tp.modelo_pieza_id
    where tp.trabajo_equipo_id = te.id and tp.baja_en is null
      and not exists (select 1 from public.modelo_piezas mp2 where mp2.modelo_id = v_modelo and mp2.articulo_id = tp.articulo_id and mp2.baja_en is null);
end $$;
revoke all on function public.fn_trabajo_piezas_opciones(bigint) from public, anon;
grant execute on function public.fn_trabajo_piezas_opciones(bigint) to authenticated;

-- P1 de Codex (21/12, sobre 997b867): «Rectificar» (fn_rectificar) anula la fila de trabajo_equipos y crea otra para el mismo
-- equipo, y deja constancia en rectificaciones (registro_id = la anulada, sustituto_id = la nueva). Las piezas anotadas y
-- vigentes pasan a la fila nueva: así se siguen viendo marcadas y volver a marcarlas no crea otra anotación ni otro cargo.
-- Solo si la nueva es del mismo trabajo y del mismo equipo; las piezas dadas de baja se quedan donde estaban (historial).
create function public.fn_rectificacion_piezas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tabla = 'trabajo_equipos' and new.sustituto_id is not null then
    update public.trabajo_piezas tp
       set trabajo_equipo_id = new.sustituto_id
      from public.trabajo_equipos vieja, public.trabajo_equipos nueva
     where tp.trabajo_equipo_id = new.registro_id and tp.baja_en is null
       and vieja.id = new.registro_id and nueva.id = new.sustituto_id
       and nueva.trabajo_id = vieja.trabajo_id and nueva.equipo_id is not distinct from vieja.equipo_id;
  end if;
  return new;
end $$;
revoke all on function public.fn_rectificacion_piezas() from public, anon, authenticated;
create trigger rectificaciones_piezas after insert on public.rectificaciones
  for each row execute function public.fn_rectificacion_piezas();
