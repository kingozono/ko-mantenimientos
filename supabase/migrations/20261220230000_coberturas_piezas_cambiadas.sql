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
--
-- El cargo. Una pieza NO cubierta se añade sola al pedido del trabajo (`pedido_lineas`, referencia = código del
-- artículo, PVP de referencia del catálogo). Dos casos no se pueden añadir solos y quedan anotados para la oficina, sin
-- impedir marcar la pieza: el artículo no tiene precio (PENDIENTE_PRECIO) y el trabajo ya está en un fichero de pedidos
-- enviado a Líder (PENDIENTE_PEDIDO_ENVIADO). Quitar la marca anula la línea añadida, salvo si el pedido ya salió: entonces
-- se rechaza y lo resuelve la oficina.
--
-- PERMISO NUEVO (R7, aprobado el 20/12 a las 21:04): el técnico escribe en `trabajo_piezas` y, a través de ella, añade o
-- anula líneas en `pedido_lineas` de SUS trabajos (asignados a él o sin asignar), solo abiertos, solo por estas funciones
-- (nunca escritura directa: no hay políticas de escritura). Oficina y Administración pueden hacer lo mismo.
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

-- La misma función que en 20261220210000, ahora con las dos marcas. Una marca distinta = versión nueva de la fila.
create or replace function public.fn_modelo_piezas_guardar(p_clave uuid, p_modelo_id bigint, p_piezas jsonb,
                                                p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_antes jsonb; v_despues jsonb;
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

  perform public.fn_evento_registrar(p_clave, 'modelo_piezas_guardar', 'modelos_equipos', p_modelo_id::text,
    jsonb_build_object('antes', v_antes, 'despues', v_despues, 'peticion', v_huella), p_origen, v_quien.autor);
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
  cubierta           boolean not null,
  cargo              text not null check (cargo in ('SIN_CARGO', 'EN_PEDIDO', 'PENDIENTE_PRECIO', 'PENDIENTE_PEDIDO_ENVIADO')),
  pedido_linea_id    bigint references public.pedido_lineas (id),
  anotado_por        uuid not null references public.usuarios (id),
  anotado_en         timestamptz not null default now(),
  baja_en            timestamptz,
  baja_por           uuid references public.usuarios (id),
  constraint trabajo_piezas_cargo check ((cargo = 'EN_PEDIDO') = (pedido_linea_id is not null)),
  constraint trabajo_piezas_cubierta check (not cubierta or cargo = 'SIN_CARGO'),
  constraint trabajo_piezas_baja check (baja_por is null or baja_en is not null)
);
comment on table public.trabajo_piezas is
  'Piezas cambiadas en cada equipo de un trabajo, con su cobertura y su cargo. Nada se borra: quitar una marca es una baja.';
create unique index trabajo_piezas_vigente on public.trabajo_piezas (trabajo_equipo_id, articulo_id) where baja_en is null;
create index trabajo_piezas_trabajo_idx on public.trabajo_piezas (trabajo_id) where baja_en is null;
create index trabajo_piezas_pendientes_idx on public.trabajo_piezas (cargo) where baja_en is null and cargo like 'PENDIENTE%';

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
  v_modelo bigint; v_cubierta boolean; v_cargo text; v_linea bigint; v_id bigint;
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
  v_cubierta := case t.cobertura when 'TOTAL' then mp.cubre_total when 'SELECT' then mp.cubre_select else false end;

  if v_cubierta then
    v_cargo := 'SIN_CARGO';
  elsif a.pvp_centimos is null then
    v_cargo := 'PENDIENTE_PRECIO';
  elsif exists (select 1 from public.pedidos_ficheros f where t.id = any (f.trabajo_ids) and f.estado <> 'ANULADO') then
    v_cargo := 'PENDIENTE_PEDIDO_ENVIADO';
  else
    insert into public.pedido_lineas (trabajo_id, orden, referencia, descripcion, cantidad_centesimas, pvp_centimos, autor)
    values (t.id, coalesce((select max(orden) from public.pedido_lineas where trabajo_id = t.id), 0) + 1,
            a.codigo, a.descripcion, p_cantidad * 100, a.pvp_centimos, v_quien.autor)
    returning id into v_linea;
    v_cargo := 'EN_PEDIDO';
  end if;

  insert into public.trabajo_piezas (trabajo_id, trabajo_equipo_id, articulo_id, modelo_pieza_id, cantidad, cobertura,
                                     cubierta, cargo, pedido_linea_id, anotado_por)
  values (t.id, te.id, p_articulo_id, mp.id, p_cantidad, t.cobertura, v_cubierta, v_cargo, v_linea, v_quien.autor)
  returning id into v_id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_pieza_marcar', 'trabajo_piezas', v_id::text,
    jsonb_build_object('trabajo_id', t.id, 'trabajo_equipo_id', te.id, 'articulo_id', p_articulo_id, 'cantidad', p_cantidad,
                       'cobertura', t.cobertura, 'cubierta', v_cubierta, 'cargo', v_cargo, 'pedido_linea_id', v_linea,
                       'peticion', v_huella), p_origen, v_quien.autor);
  return v_id;
end $$;
comment on function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text) is
  'Anota una pieza cambiada en un equipo del trabajo. Si la cobertura no la incluye, la añade sola al pedido como cargo.';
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
  if tp.pedido_linea_id is not null then
    if exists (select 1 from public.pedidos_ficheros f where t.id = any (f.trabajo_ids) and f.estado <> 'ANULADO') then
      raise exception 'El cargo de esa pieza ya salió en el pedido enviado a Líder: lo corrige la oficina';
    end if;
    update public.pedido_lineas set anulada = true where id = tp.pedido_linea_id;
  end if;
  update public.trabajo_piezas set baja_en = now(), baja_por = v_quien.autor where id = tp.id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_pieza_quitar', 'trabajo_piezas', tp.id::text,
    jsonb_build_object('trabajo_id', t.id, 'trabajo_equipo_id', tp.trabajo_equipo_id, 'articulo_id', tp.articulo_id,
                       'pedido_linea_anulada', tp.pedido_linea_id, 'peticion', v_huella), p_origen, v_quien.autor);
  return tp.id;
end $$;
revoke all on function public.fn_trabajo_pieza_quitar(uuid, bigint, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_pieza_quitar(uuid, bigint, uuid, text) to authenticated;

-- Lo que la pantalla necesita para un equipo: las piezas de su modelo, si las cubre la cobertura del trabajo y si ya
-- están anotadas. Mismo acceso que marcar. Sin modelo o sin escandallo, no devuelve nada (la pantalla lo explica).
create function public.fn_trabajo_piezas_opciones(p_trabajo_equipo_id bigint)
returns table (articulo_id bigint, codigo text, descripcion text, es_servicio boolean, cantidad_habitual smallint,
               cobertura text, cubierta boolean, anotada_id bigint, anotada_cantidad smallint, cargo text)
language plpgsql stable security definer set search_path = '' as $$
declare v_quien record; te public.trabajo_equipos; t public.trabajos; v_modelo bigint; v_cob text;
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
  return query
    select a.id, a.codigo, a.descripcion, coalesce(a.es_servicio, false), mp.cantidad, v_cob,
           case v_cob when 'TOTAL' then mp.cubre_total when 'SELECT' then mp.cubre_select else false end,
           tp.id, tp.cantidad, tp.cargo
    from public.modelo_piezas mp
    join public.articulos a on a.id = mp.articulo_id
    left join public.trabajo_piezas tp on tp.trabajo_equipo_id = te.id and tp.articulo_id = a.id and tp.baja_en is null
    where mp.modelo_id = v_modelo and mp.baja_en is null and not coalesce(a.es_servicio, false)
    order by mp.orden;
end $$;
revoke all on function public.fn_trabajo_piezas_opciones(bigint) from public, anon;
grant execute on function public.fn_trabajo_piezas_opciones(bigint) to authenticated;
