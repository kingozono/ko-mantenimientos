-- SAT-KO · Tarifa SAT y precios pactados. Segunda de dos: necesita 20261224130000_coberturas.sql y 20261224120000 (tipos de servicio).
--
-- Encargo de administración (24/12/2026), literal:
--   · 10:40 «[...] como se asigna por modelo, cada una tenga un precio dependiente del tipo de servicio SAT Ruta Centro Basico tendra un
--     precio distinto a SAT Ruta Centro TOTAL, y asi con el resto»
--   · 10:47 «El desplazamiento va dentro del precio del servicio [...]» «A los clientes que hoy pagan otro precio, se lo respetamos como
--     precio pactado.»
--
-- Qué añade:
--   1. `tarifa_grupos` y `modelos_equipos.tarifa_grupo_id`: modelos que comparten precio (los colores de uno mismo). No son los
--      grupos/modelos de artículos (`grupos_articulos`) ni se enlazan con ellos.
--   2. `tarifa_conceptos`: precios sin modelo (asistencia remota, viaje extra…). Se cargan esos dos nombres, sin precio.
--   3. `tarifa_precios`: precio por modelo o grupo + tipo de servicio + cobertura (vacía = sin cobertura), con fecha de inicio. Un precio
--      nuevo es una fila nueva; precio vacío = sin precio desde esa fecha. Es NETO, como los del pedido, y no hay precio de compra.
--   4. `plan_precios`: precio pactado por plan y modelo, con fecha y autor.
--   5. `fn_plan_precios` (qué precio toca a cada modelo de un plan y de dónde sale) y `fn_pedido_propuesta` (las líneas de siempre, con ese
--      precio): pactado del plan → tarifa vigente → último precio cobrado. Con `modelos_nombres`, un modelo se reconoce aunque se le cambie el nombre.
--   6. Cierra dos sitios por los que un técnico podía leer precios: la tabla `articulos` (PVP) y los borradores de pedido.
--
-- Lo que NO hace:
--   · No carga ningún precio. No cambia ningún pedido, borrador ni trabajo: los pedidos guardan su propio precio.
--   · No admite una tarifa con fecha pasada. En un trabajo ya abierto vale la tarifa del día en que se abrió.
--   · `fn_pedido_lineas_propuesta` no se toca: la app anterior la sigue usando y `fn_pedido_propuesta` parte de ella. Sus precios ya vienen
--     con el descuento aplicado y los de la tarifa y los pactados son netos: aquí no se descuenta nada.
--
-- Permisos: la tarifa y los pactados los cambia SOLO administración; la oficina los lee; el técnico no los ve ni por tablas ni por
-- funciones; anon, nada. El técnico deja de leer directamente `articulos` (su app no lo hace: las piezas le llegan por
-- fn_trabajo_piezas_opciones, sin precio) y los borradores le llegan sin precio (ya no se le enseñaba).
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261224140000_tarifa_sat.sql.

-- ---------------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------------
create table public.tarifa_grupos (
  id             bigint generated always as identity primary key,
  nombre         text not null check (nombre = btrim(nombre) and length(nombre) between 1 and 80),
  nombre_norm    text generated always as (public.fn_catalogo_normalizar(nombre)) stored not null,
  activo         boolean not null default true,
  creado_en      timestamptz not null default now(),
  creado_por     uuid references public.usuarios (id),
  actualizado_en timestamptz not null default now()
);
comment on table public.tarifa_grupos is 'Modelos de equipo que comparten precio en la tarifa SAT (p. ej. los colores de uno mismo). No son los grupos/modelos de artículos.';
create unique index tarifa_grupos_nombre_idx on public.tarifa_grupos (nombre_norm) where activo;
create index tarifa_grupos_creado_por_idx on public.tarifa_grupos (creado_por);
alter table public.modelos_equipos add column tarifa_grupo_id bigint references public.tarifa_grupos (id);
comment on column public.modelos_equipos.tarifa_grupo_id is 'Grupo de tarifa: el modelo toma los precios del grupo. Vacío: los suyos propios.';
create index modelos_equipos_tarifa_grupo_idx on public.modelos_equipos (tarifa_grupo_id) where tarifa_grupo_id is not null;

create table public.tarifa_conceptos (
  codigo     text primary key check (codigo ~ '^[A-Z0-9_]{1,60}$'),
  nombre     text not null check (nombre = btrim(nombre) and length(nombre) between 1 and 80),
  activo     boolean not null default true,
  creado_en  timestamptz not null default now(),
  creado_por uuid references public.usuarios (id)
);
comment on table public.tarifa_conceptos is 'Precios de la tarifa SAT que no dependen del modelo: asistencia remota, viaje extra…';
create unique index tarifa_conceptos_nombre_idx on public.tarifa_conceptos (public.fn_catalogo_normalizar(nombre)) where activo;
create index tarifa_conceptos_creado_por_idx on public.tarifa_conceptos (creado_por);
insert into public.tarifa_conceptos (codigo, nombre) values ('ASISTENCIA_REMOTA', 'Asistencia remota'), ('VIAJE_EXTRA', 'Viaje extra');

create table public.tarifa_precios (
  id              bigint generated always as identity primary key,
  modelo_id       bigint references public.modelos_equipos (id),
  grupo_id        bigint references public.tarifa_grupos (id),
  concepto        text references public.tarifa_conceptos (codigo),
  tipo_servicio   text references public.tipos_servicio (codigo),
  cobertura       text references public.coberturas (codigo),
  desde           date not null,
  precio_centimos integer check (precio_centimos between 0 and 100000000),
  alta_en         timestamptz not null default now(),
  alta_por        uuid references public.usuarios (id),
  baja_en         timestamptz,
  baja_por        uuid references public.usuarios (id),
  constraint tarifa_precios_de_uno check (num_nonnulls(modelo_id, grupo_id, concepto) = 1),
  constraint tarifa_precios_tipo check ((concepto is null) = (tipo_servicio is not null) and (concepto is null or cobertura is null)),
  constraint tarifa_precios_baja check (baja_por is null or baja_en is not null)
);
comment on table public.tarifa_precios is
  'Tarifa SAT: precio NETO por modelo o grupo, tipo de servicio y cobertura, desde una fecha. Vale el de fecha más reciente que haya llegado. Corregir uno es una baja y un alta.';
comment on column public.tarifa_precios.precio_centimos is 'Vacío: sin precio desde esa fecha.';
comment on column public.tarifa_precios.cobertura is 'Vacía: planes sin cobertura.';
create unique index tarifa_precios_vigente on public.tarifa_precios
  (coalesce(modelo_id, 0), coalesce(grupo_id, 0), coalesce(concepto, ''), coalesce(tipo_servicio, ''), coalesce(cobertura, ''), desde) where baja_en is null;
create index tarifa_precios_modelo_idx on public.tarifa_precios (modelo_id);
create index tarifa_precios_grupo_idx on public.tarifa_precios (grupo_id);
create index tarifa_precios_concepto_idx on public.tarifa_precios (concepto);
create index tarifa_precios_tipo_idx on public.tarifa_precios (tipo_servicio);
create index tarifa_precios_cobertura_idx on public.tarifa_precios (cobertura);

create table public.plan_precios (
  id              bigint generated always as identity primary key,
  plan_id         text not null references public.planes (id),
  modelo_id       bigint not null references public.modelos_equipos (id),
  precio_centimos integer not null check (precio_centimos between 0 and 100000000),
  nota            text check (nota = btrim(nota) and length(nota) between 1 and 300),
  alta_en         timestamptz not null default now(),
  alta_por        uuid references public.usuarios (id),
  baja_en         timestamptz,
  baja_por        uuid references public.usuarios (id),
  constraint plan_precios_baja check (baja_por is null or baja_en is not null)
);
comment on table public.plan_precios is 'Precio NETO pactado con el cliente, por plan y modelo: manda sobre la tarifa. Con fecha y autor; cambiarlo o quitarlo es una baja.';
create unique index plan_precios_vigente on public.plan_precios (plan_id, modelo_id) where baja_en is null;
create index plan_precios_modelo_idx on public.plan_precios (modelo_id);

do $$
declare t text;
begin
  foreach t in array array['tarifa_grupos', 'tarifa_conceptos', 'tarifa_precios', 'plan_precios'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy oficina_lee on public.%I for select to authenticated using ((select public.fn_es_oficina()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Qué precio toca
-- ---------------------------------------------------------------------------
-- La tarifa en vigor en una fecha y, si lo hay, el próximo cambio ya puesto. Interna.
create function public.fn_tarifa_en(p_fecha date)
returns table (modelo_id bigint, grupo_id bigint, concepto text, tipo_servicio text, cobertura text, precio_centimos integer, desde date,
               proximo_centimos integer, proximo_desde date)
language sql stable security definer set search_path = '' as $$
  with v as (
    select t.*, row_number() over (partition by t.modelo_id, t.grupo_id, t.concepto, t.tipo_servicio, t.cobertura, t.desde <= p_fecha
                                   order by case when t.desde <= p_fecha then p_fecha - t.desde else t.desde - p_fecha end) as n
    from public.tarifa_precios t where t.baja_en is null
  ),
  hoy as (select * from v where v.n = 1 and v.desde <= p_fecha), luego as (select * from v where v.n = 1 and v.desde > p_fecha)
  select coalesce(h.modelo_id, l.modelo_id), coalesce(h.grupo_id, l.grupo_id), coalesce(h.concepto, l.concepto), coalesce(h.tipo_servicio, l.tipo_servicio),
         coalesce(h.cobertura, l.cobertura), h.precio_centimos, h.desde, l.precio_centimos, l.desde
  from hoy h full join luego l
    on (coalesce(h.modelo_id, 0), coalesce(h.grupo_id, 0), coalesce(h.concepto, ''), coalesce(h.tipo_servicio, ''), coalesce(h.cobertura, ''))
     = (coalesce(l.modelo_id, 0), coalesce(l.grupo_id, 0), coalesce(l.concepto, ''), coalesce(l.tipo_servicio, ''), coalesce(l.cobertura, ''))
$$;
revoke all on function public.fn_tarifa_en(date) from public, anon, authenticated;

create function public.fn_hoy_madrid() returns date language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('komto.hoy_pruebas', true), '')::date, (now() at time zone 'Europe/Madrid')::date)
$$;
revoke all on function public.fn_hoy_madrid() from public, anon, authenticated;

create function public.fn_tarifa_lista(p_fecha date default null)
returns table (modelo_id bigint, grupo_id bigint, concepto text, tipo_servicio text, cobertura text, precio_centimos integer, desde date,
               proximo_centimos integer, proximo_desde date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.fn_es_oficina() then raise exception 'Solo oficina y administración ven la tarifa'; end if;
  return query select * from public.fn_tarifa_en(coalesce(p_fecha, public.fn_hoy_madrid()));
end $$;
revoke all on function public.fn_tarifa_lista(date) from public, anon;
grant execute on function public.fn_tarifa_lista(date) to authenticated;

-- Los modelos de cada plan (los de sus equipos y los que tengan precio pactado), con el pactado y la tarifa que les toca.
--   · sin plan: todos los planes activos (Datos → Tarifa SAT → Precios pactados y su Excel);
--   · con trabajo: la cobertura congelada del trabajo y la tarifa del día en que se abrió, no la de hoy.
create function public.fn_plan_precios(p_plan_id text default null, p_trabajo_id bigint default null)
returns table (plan_id text, cliente text, centro text, modelo_id bigint, modelo text, equipos integer, tipo_servicio text, cobertura text,
               pactado_centimos integer, pactado_en timestamptz, pactado_por text, pactado_nota text,
               tarifa_centimos integer, tarifa_desde date, tarifa_grupo text)
language plpgsql stable security definer set search_path = '' as $$
declare t public.trabajos; v_plan text := p_plan_id; v_fecha date := public.fn_hoy_madrid();
begin
  if not public.fn_es_oficina() then raise exception 'Solo oficina y administración ven los precios'; end if;
  if p_trabajo_id is not null then
    select * into t from public.trabajos w where w.id = p_trabajo_id;
    if t.plan_id is null or (p_plan_id is not null and p_plan_id <> t.plan_id) then return; end if;
    v_plan := t.plan_id; v_fecha := (t.abierto_en at time zone 'Europe/Madrid')::date;
  end if;
  return query
  with uno as (
    select pe.plan_id, e.modelo_id, count(*)::integer as n from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id
     where pe.baja_en is null and e.activo and e.modelo_id is not null and (v_plan is null or pe.plan_id = v_plan) group by 1, 2
    union all
    select pp.plan_id, pp.modelo_id, 0 from public.plan_precios pp where pp.baja_en is null and (v_plan is null or pp.plan_id = v_plan)
  ), filas as (select u.plan_id, u.modelo_id, max(u.n) as n from uno u group by 1, 2)
  select p.id, cl.nombre, ce.nombre, m.id, m.nombre, f.n, p.modalidad_sat, x.cob, pp.precio_centimos, pp.alta_en, us.nombre, pp.nota,
         ta.precio_centimos, case when ta.precio_centimos is not null then ta.desde end, g.nombre
  from filas f
  join public.planes p on p.id = f.plan_id and (v_plan is not null or p.activo)
  join public.modelos_equipos m on m.id = f.modelo_id
  left join public.centros ce on ce.id = p.centro_id
  left join public.clientes cl on cl.id = ce.cliente_id
  left join public.plan_precios pp on pp.plan_id = p.id and pp.modelo_id = m.id and pp.baja_en is null
  left join public.usuarios us on us.id = pp.alta_por
  left join public.tarifa_grupos g on g.id = m.tarifa_grupo_id
  cross join lateral (select case when t.cobertura_fijada_en is not null then t.cobertura else p.cobertura end as cob) x
  left join public.fn_tarifa_en(v_fecha) ta
    on ta.tipo_servicio = p.modalidad_sat and ta.cobertura is not distinct from x.cob
   and case when m.tarifa_grupo_id is not null then ta.grupo_id = m.tarifa_grupo_id else ta.modelo_id = m.id end
  order by p.id, m.nombre;
end $$;
revoke all on function public.fn_plan_precios(text, bigint) from public, anon;
grant execute on function public.fn_plan_precios(text, bigint) to authenticated;

-- Nombres que tuvo cada modelo y hasta cuándo. Una línea del servicio partida por modelo se escribe «Servicio · Modelo», y en un pedido ya
-- hecho queda el nombre de entonces: con esto se sigue sabiendo de qué modelo es aunque se le cambie. No la lee la app.
create table if not exists public.modelos_nombres (
  id        bigint generated always as identity primary key,
  modelo_id bigint not null references public.modelos_equipos (id),
  nombre    text not null,
  hasta     timestamptz not null default clock_timestamp()
);
comment on table public.modelos_nombres is 'Nombres anteriores de los modelos de equipo, con la fecha hasta la que valieron. Los apunta un disparador.';
create index if not exists modelos_nombres_modelo_idx on public.modelos_nombres (modelo_id, hasta);
alter table public.modelos_nombres enable row level security;
revoke all on public.modelos_nombres from public, anon, authenticated;
create or replace function public.fn_modelo_nombre_anterior()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.modelos_nombres (modelo_id, nombre) values (old.id, old.nombre);
  return null;
end $$;
revoke all on function public.fn_modelo_nombre_anterior() from public, anon, authenticated;
create or replace trigger modelos_equipos_nombre_anterior after update of nombre on public.modelos_equipos
  for each row when (old.nombre is distinct from new.nombre) execute function public.fn_modelo_nombre_anterior();

-- De una línea «Servicio · Modelo»: el modelo y el nombre con que está escrito. Nada si no es de ninguno. Con fecha, manda quien se llamaba
-- así ese día (dos modelos pueden haber usado el mismo nombre); sin fecha, el nombre de ahora y luego el más reciente. Internas.
create or replace function public.fn_pedido_linea_partida(p_descripcion text, p_en timestamptz default null)
returns table (modelo_id bigint, nombre text) language sql stable security definer set search_path = '' as $$
  with nombres as (
    select m.id, m.nombre, (select max(a.hasta) from public.modelos_nombres a where a.modelo_id = m.id) as desde, 'infinity'::timestamptz as hasta from public.modelos_equipos m
    union all
    select a.modelo_id, a.nombre, lag(a.hasta) over (partition by a.modelo_id order by a.hasta, a.id), a.hasta from public.modelos_nombres a
  )
  select n.id, n.nombre from nombres n
   where right(p_descripcion, length(n.nombre) + 3) = ' · ' || n.nombre and length(p_descripcion) > length(n.nombre) + 3
   order by coalesce(p_en, 'infinity'::timestamptz) <= n.hasta and (n.desde is null or coalesce(p_en, 'infinity'::timestamptz) > n.desde) desc,
            length(n.nombre) desc, n.hasta desc, n.id limit 1 $$;
revoke all on function public.fn_pedido_linea_partida(text, timestamptz) from public, anon, authenticated;
create or replace function public.fn_pedido_linea_modelo(p_descripcion text)
returns bigint language sql stable security definer set search_path = '' as $$ select x.modelo_id from public.fn_pedido_linea_partida(p_descripcion) x $$;
revoke all on function public.fn_pedido_linea_modelo(text) from public, anon, authenticated;

-- Las líneas que se proponen para el pedido de un plan. Parte de las de siempre (fn_pedido_lineas_propuesta) y cambia el precio de la línea
-- del servicio por el pactado o el de tarifa de cada modelo. Solo si no hay duda de cuál es: la única referencia que hay, la que ya iba
-- partida por modelo o la única de un artículo de servicio, con tantas unidades como equipos tiene el plan. Con varios modelos sale una
-- línea por modelo, con las mismas unidades.
--   · Si el pedido anterior ya iba partido por modelo, esas líneas se reconocen y se vuelven a juntar: cuentan como una sola.
--   · Un modelo sin pactado ni tarifa conserva lo último que se le cobró A ÉL. Si solo se sabe el precio de otro modelo, queda sin precio.
--   · Nunca se propone una línea de un modelo que el plan no tiene, venga de su pedido anterior o del de otro plan del cliente.
--   · Si las unidades del pedido partido ya no cuadran con los equipos, cada modelo que sigue conserva las suyas, los nuevos van con sus
--     equipos y todas llevan `aviso`.
--   · Una referencia repetida en el pedido anterior conserva en cada línea su propio precio: el último «por referencia» sería el de otra.
-- Si hay duda no se toca nada, y si el plan tiene pactado o tarifa sin aplicar, las líneas de servicio llevan `aviso`: nunca un precio
-- antiguo sin decirlo.
create function public.fn_pedido_propuesta(p_plan_id text)
returns table (orden smallint, referencia text, descripcion text, cantidad_centesimas integer, pvp_centimos integer, origen text,
               precio_plan_id text, precio_fecha date, precio_origen text, aviso text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_equipos int; v_sin_modelo int; v_modelos int; v_con_precio int;
  v_sin_aplicar constant text := 'Este plan tiene precio pactado o de tarifa y no se ha podido aplicar aquí: no se sabe qué línea es de cada modelo. Revisa el precio.';
  v_unidades constant text := 'Los equipos del plan no son los del último pedido: revisa las líneas y las unidades.';
begin
  if not public.fn_es_oficina() then raise exception 'Solo oficina y administración preparan pedidos'; end if;
  select count(*), count(*) filter (where e.modelo_id is null) into v_equipos, v_sin_modelo
    from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id where pe.plan_id = p_plan_id and pe.baja_en is null and e.activo;
  select count(*), count(*) filter (where coalesce(x.pactado_centimos, x.tarifa_centimos) is not null) into v_modelos, v_con_precio
    from public.fn_plan_precios(p_plan_id) x where x.equipos > 0;
  return query
  with precios as (select * from public.fn_plan_precios(p_plan_id) x where x.equipos > 0),
  ultimo as (      -- el mismo pedido del que salen las líneas de siempre
    select w.id from public.trabajos w
     where w.plan_id = p_plan_id and w.estado <> 'ANULADO' and exists (select 1 from public.pedido_lineas pl where pl.trabajo_id = w.id and not pl.anulada)
     order by w.abierto_en desc, w.id desc limit 1
  ), base as (
    select l.*, upper(btrim(l.referencia)) as ref, l.origen = 'ULTIMO_PEDIDO_PLAN' as propia, m.modelo_id as linea_modelo,
           case when m.modelo_id is null then l.descripcion else left(l.descripcion, length(l.descripcion) - length(m.nombre) - 3) end as servicio,
           m.modelo_id is not null and not exists (select 1 from precios x where x.modelo_id = m.modelo_id) as ajena,
           count(*) over (partition by upper(btrim(l.referencia))) as veces
      from public.fn_pedido_lineas_propuesta(p_plan_id) l
      -- Cuándo se escribió la línea: el modelo es el que se llamaba así ese día.
      left join lateral (select max(pl.creado_en) as en from public.pedido_lineas pl join public.trabajos w on w.id = pl.trabajo_id
                          where w.plan_id = case when l.origen = 'ULTIMO_PEDIDO_PLAN' then p_plan_id else l.precio_plan_id end and w.estado <> 'ANULADO' and not pl.anulada
                            and upper(btrim(pl.referencia)) = upper(btrim(l.referencia)) and pl.descripcion = l.descripcion) e on true
      left join lateral public.fn_pedido_linea_partida(l.descripcion, coalesce(e.en, l.precio_fecha::timestamptz)) m on true
  ), lineas as (
    select b.orden::int as o, b.ref, b.referencia, b.linea_modelo, b.propia, b.ajena, b.descripcion, b.cantidad_centesimas, b.origen, b.servicio,
           case when z.nada then null else coalesce(su.pvp_centimos, b.pvp_centimos) end as pvp,
           case when z.nada then null when su.id is null then b.precio_plan_id else p_plan_id end as de_plan,
           case when z.nada then null when su.id is null then b.precio_fecha else su.creado_en::date end as de_fecha,
           case when z.nada then null when su.id is null then b.precio_origen else 'PEDIDO' end as de_origen
      from base b
      -- El precio de otro plan por un modelo que este no tiene no dice nada de este.
      cross join lateral (select b.ajena and not b.propia as nada) z
      -- Su propio precio: si la referencia se repite en este pedido, o en el del plan del que venía el último precio.
      left join lateral (
        select pl.id, pl.pvp_centimos, pl.creado_en from public.pedido_lineas pl join ultimo u on u.id = pl.trabajo_id
         where b.propia and not pl.anulada and pl.orden = b.orden and upper(btrim(pl.referencia)) = b.ref and pl.descripcion = b.descripcion
           and (b.veces > 1 or b.linea_modelo is not null
                or exists (select 1 from public.pedido_lineas o join public.trabajos w on w.id = o.trabajo_id
                            where w.plan_id = b.precio_plan_id and w.estado <> 'ANULADO' and not o.anulada and upper(btrim(o.referencia)) = b.ref
                            group by o.trabajo_id having count(*) > 1))
         order by pl.id desc limit 1) su on true
  ), refs as (
    select g.ref, min(g.o) as o, sum(g.cantidad_centesimas) as unidades, bool_or(g.cantidad_centesimas is null) as sin_unidades,
           bool_or(g.linea_modelo is not null) as con_modelo, bool_and(g.propia) as propia, count(*) = 1 or (count(distinct g.linea_modelo) = count(*) and count(distinct g.servicio) = 1) as clara,
           count(*) over () as cuantas, sum(case when bool_or(g.linea_modelo is not null) then 1 else 0 end) over () as partidas,
           exists (select 1 from public.articulos a where upper(a.codigo) = g.ref and a.es_servicio) as es_servicio
      from lineas g group by g.ref
  ), posibles as (
    select r.ref, r.o, r.con_modelo and r.propia as partida,
           (not r.sin_unidades and r.unidades = v_equipos * 100) or (r.sin_unidades and (r.cuantas = 1 or (r.con_modelo and r.partidas = 1))) as cuadra
      from refs r
     where r.clara and v_equipos > 0 and v_sin_modelo = 0 and (v_con_precio > 0 or r.con_modelo) and (r.cuantas = 1 or r.con_modelo or r.es_servicio)
  ), elegida as (       -- la referencia del servicio, si no hay duda: la única que cuadra o, si no cuadra ninguna, la única que ya iba partida
    select c.ref, c.o, c.cuadra from posibles c where c.cuadra and (select count(*) from posibles q where q.cuadra) = 1
    union all
    select c.ref, c.o, false from posibles c where c.partida and not exists (select 1 from posibles q where q.cuadra) and (select count(*) from posibles q where q.partida) = 1
  ), salida as (
    -- Lo que no es la línea del servicio, como siempre. Con duda, tampoco se nombra un modelo que el plan no tiene (si se conocen sus equipos).
    select l.o, 0 as sub, l.referencia, case when z.quitar then l.servicio else l.descripcion end as d, l.cantidad_centesimas, case when not z.quitar then l.pvp end as pvp, l.origen,
           case when not z.quitar then l.de_plan end as de_plan, case when not z.quitar then l.de_fecha end as de_fecha, case when not z.quitar then l.de_origen end as de_origen,
           case when not exists (select 1 from elegida) and (z.quitar or (v_con_precio > 0 and (r.cuantas = 1 or r.con_modelo or r.es_servicio))) then v_sin_aplicar end as aviso
      from lineas l join refs r on r.ref = l.ref
      cross join lateral (select l.ajena and (not l.propia or (v_equipos > 0 and v_sin_modelo = 0)) as quitar) z
     where not exists (select 1 from elegida e where e.ref = l.ref)
    union all
    -- Partida y sin cuadrar: los modelos que siguen, con sus unidades; los nuevos, con sus equipos; los que ya no están, fuera.
    select coalesce(l.o, e.o), case when l.o is null then 100 + (row_number() over (order by x.modelo))::int else 0 end, c.referencia, c.servicio || ' · ' || x.modelo,
           case when l.o is null then x.equipos * 100 else l.cantidad_centesimas end, coalesce(x.pactado_centimos, x.tarifa_centimos, l.pvp), c.origen,
           case when coalesce(x.pactado_centimos, x.tarifa_centimos) is null then l.de_plan end,
           case when x.pactado_centimos is not null then (x.pactado_en at time zone 'Europe/Madrid')::date when x.tarifa_centimos is not null then x.tarifa_desde else l.de_fecha end,
           case when x.pactado_centimos is not null then 'PACTADO' when x.tarifa_centimos is not null then 'TARIFA' else l.de_origen end, v_unidades
      from elegida e
      join lateral (select n.referencia, n.servicio, n.origen from lineas n where n.ref = e.ref order by n.o limit 1) c on true
      cross join precios x left join lineas l on l.ref = e.ref and l.linea_modelo = x.modelo_id
     where not e.cuadra
    union all
    -- El servicio: una línea por modelo del plan.
    select e.o, (row_number() over (order by x.modelo))::int, c.referencia,
           case when v_modelos > 1 then c.servicio || ' · ' || x.modelo else c.servicio end, x.equipos * 100,
           coalesce(x.pactado_centimos, x.tarifa_centimos, suya.pvp), c.origen,
           case when coalesce(x.pactado_centimos, x.tarifa_centimos) is null then suya.de_plan end,
           case when x.pactado_centimos is not null then (x.pactado_en at time zone 'Europe/Madrid')::date when x.tarifa_centimos is not null then x.tarifa_desde else suya.de_fecha end,
           case when x.pactado_centimos is not null then 'PACTADO' when x.tarifa_centimos is not null then 'TARIFA' else suya.de_origen end, null
      from elegida e
      join lateral (select l.referencia, l.servicio, l.origen from lineas l where l.ref = e.ref order by l.o limit 1) c on true
      cross join precios x
      left join lateral (select l.pvp, l.de_plan, l.de_fecha, l.de_origen from lineas l
                          where l.ref = e.ref and (l.linea_modelo = x.modelo_id or l.linea_modelo is null) order by l.o limit 1) suya on true
     where e.cuadra
    union all
    -- El cliente no tiene ningún pedido ni albarán: una línea por modelo con precio; la referencia la pone la oficina.
    select 1, (row_number() over (order by x.modelo))::int, '', 'Mantenimiento ' || x.modelo, x.equipos * 100, coalesce(x.pactado_centimos, x.tarifa_centimos), 'TARIFA', null,
           case when x.pactado_centimos is not null then (x.pactado_en at time zone 'Europe/Madrid')::date else x.tarifa_desde end,
           case when x.pactado_centimos is not null then 'PACTADO' when x.tarifa_centimos is not null then 'TARIFA' end, null
      from precios x where not exists (select 1 from base) and v_con_precio > 0 and v_sin_modelo = 0
  )
  select (row_number() over (order by z.o, z.sub))::smallint, z.referencia, z.d, z.cantidad_centesimas, z.pvp, z.origen, z.de_plan, z.de_fecha, z.de_origen, z.aviso
  from salida z order by 1;
end $$;
revoke all on function public.fn_pedido_propuesta(text) from public, anon;
grant execute on function public.fn_pedido_propuesta(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Escritura (solo administración)
-- ---------------------------------------------------------------------------
-- p_grupo: {id, nombre, activo, modelos: [números]}. Sin id lo crea. La lista de modelos que viene sustituye a la anterior.
create function public.fn_tarifa_grupo_guardar(p_clave uuid, p_grupo jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; a public.tarifa_grupos; n public.tarifa_grupos; v_antes jsonb; v_modelos bigint[]; v_otro text;
  v_huella text := md5(jsonb_build_array('tarifa_grupo_guardar', p_grupo)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'tarifa_grupo_guardar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia la tarifa'; end if;
  if jsonb_typeof(p_grupo) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p_grupo) k where k not in ('id', 'nombre', 'activo', 'modelos'))
     or (p_grupo ? 'modelos' and (jsonb_typeof(p_grupo -> 'modelos') <> 'array' or exists (select 1 from jsonb_array_elements_text(p_grupo -> 'modelos') x where x !~ '^[0-9]{1,18}$')))
     or (p_grupo ? 'activo' and jsonb_typeof(p_grupo -> 'activo') <> 'boolean') then
    raise exception 'Los datos del grupo no están completos';
  end if;
  lock table public.tarifa_grupos in share row exclusive mode;
  if p_grupo ->> 'id' is not null then
    select * into a from public.tarifa_grupos where id = (p_grupo ->> 'id')::bigint for update;
    if not found then raise exception 'El grupo no existe'; end if;
    n := a;
  else n.activo := true; end if;
  if p_grupo ? 'nombre' then n.nombre := btrim(regexp_replace(p_grupo ->> 'nombre', '\s+', ' ', 'g')); end if;
  if p_grupo ? 'activo' then n.activo := (p_grupo ->> 'activo')::boolean; end if;
  if coalesce(n.nombre, '') = '' or length(n.nombre) > 80 then raise exception 'El grupo necesita un nombre de 80 letras como mucho'; end if;
  if n.activo and exists (select 1 from public.tarifa_grupos g where g.activo and g.id is distinct from a.id and g.nombre_norm = public.fn_catalogo_normalizar(n.nombre)) then
    raise exception 'Ya hay un grupo que se llama «%»', n.nombre;
  end if;
  if p_grupo ? 'modelos' then
    v_modelos := array(select x::bigint from jsonb_array_elements_text(p_grupo -> 'modelos') x);
    if exists (select 1 from unnest(v_modelos) x where not exists (select 1 from public.modelos_equipos m where m.id = x)) then raise exception 'Algún modelo no existe'; end if;
    select string_agg(m.nombre || ' (' || g.nombre || ')', ', ' order by m.nombre) into v_otro
      from public.modelos_equipos m join public.tarifa_grupos g on g.id = m.tarifa_grupo_id where m.id = any (v_modelos) and g.id is distinct from a.id;
    if v_otro is not null then raise exception 'Ya están en otro grupo: %. Quítalos antes de ese', v_otro; end if;
  end if;
  if a.id is null then
    insert into public.tarifa_grupos (nombre, activo, creado_por) values (n.nombre, n.activo, v_quien.autor) returning * into n;
  else
    v_antes := to_jsonb(a) || jsonb_build_object('modelos', array(select m.id from public.modelos_equipos m where m.tarifa_grupo_id = a.id order by 1));
    update public.tarifa_grupos set nombre = n.nombre, activo = n.activo, actualizado_en = now() where id = a.id returning * into n;
  end if;
  if v_modelos is not null then
    update public.modelos_equipos set tarifa_grupo_id = null where tarifa_grupo_id = n.id and id <> all (v_modelos);
    update public.modelos_equipos set tarifa_grupo_id = n.id where id = any (v_modelos) and tarifa_grupo_id is distinct from n.id;
  end if;
  if not n.activo and exists (select 1 from public.modelos_equipos m where m.tarifa_grupo_id = n.id) then
    raise exception 'El grupo todavía tiene modelos: quítalos antes de desactivarlo';
  end if;
  perform public.fn_evento_registrar(p_clave, 'tarifa_grupo_guardar', 'tarifa_grupos', n.id::text, jsonb_build_object('antes', v_antes,
    'despues', to_jsonb(n) || jsonb_build_object('modelos', array(select m.id from public.modelos_equipos m where m.tarifa_grupo_id = n.id order by 1)), 'peticion', v_huella), p_origen, v_quien.autor);
  return n.id;
end $$;

-- p_concepto: {codigo, nombre, activo}. Sin código lo crea y el código sale del nombre.
create function public.fn_tarifa_concepto_guardar(p_clave uuid, p_concepto jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; a public.tarifa_conceptos; n public.tarifa_conceptos; v_base text; i int := 1;
  v_huella text := md5(jsonb_build_array('tarifa_concepto_guardar', p_concepto)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'tarifa_concepto_guardar', v_huella);
  if v_prev is not null then return v_prev; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia la tarifa'; end if;
  if jsonb_typeof(p_concepto) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p_concepto) k where k not in ('codigo', 'nombre', 'activo'))
     or (p_concepto ? 'activo' and jsonb_typeof(p_concepto -> 'activo') <> 'boolean') then raise exception 'Los datos del concepto no están completos'; end if;
  lock table public.tarifa_conceptos in share row exclusive mode;
  if p_concepto ->> 'codigo' is not null then
    select * into a from public.tarifa_conceptos where codigo = p_concepto ->> 'codigo' for update;
    if not found then raise exception 'El concepto no existe'; end if;
    n := a;
  else n.activo := true; end if;
  if p_concepto ? 'nombre' then n.nombre := btrim(regexp_replace(p_concepto ->> 'nombre', '\s+', ' ', 'g')); end if;
  if p_concepto ? 'activo' then n.activo := (p_concepto ->> 'activo')::boolean; end if;
  if public.fn_tipo_servicio_normalizar(n.nombre) is null or length(n.nombre) > 80 then raise exception 'El concepto necesita un nombre de 80 letras como mucho'; end if;
  if n.activo and exists (select 1 from public.tarifa_conceptos c where c.activo and c.codigo is distinct from a.codigo
                          and public.fn_catalogo_normalizar(c.nombre) = public.fn_catalogo_normalizar(n.nombre)) then raise exception 'Ya hay un concepto que se llama «%»', n.nombre; end if;
  if a.codigo is null then
    v_base := btrim(left(public.fn_tipo_servicio_normalizar(n.nombre, '_'), 50), '_'); n.codigo := v_base;
    while exists (select 1 from public.tarifa_conceptos c where c.codigo = n.codigo) loop i := i + 1; n.codigo := v_base || '_' || i; end loop;
    insert into public.tarifa_conceptos (codigo, nombre, activo, creado_por) values (n.codigo, n.nombre, n.activo, v_quien.autor) returning * into n;
  else
    update public.tarifa_conceptos set nombre = n.nombre, activo = n.activo where codigo = a.codigo returning * into n;
  end if;
  perform public.fn_evento_registrar(p_clave, 'tarifa_concepto_guardar', 'tarifa_conceptos', n.codigo,
    jsonb_build_object('antes', case when a.codigo is not null then to_jsonb(a) end, 'despues', to_jsonb(n), 'peticion', v_huella), p_origen, v_quien.autor);
  return n.codigo;
end $$;

-- Varios precios a la vez (la tabla o un Excel), todo o nada, desde una fecha que no sea pasada.
-- p_cambios: [{modelo_id | grupo_id | concepto, tipo_servicio, cobertura, precio_centimos (vacío = sin precio), antes}].
-- «antes»: el precio que se veía en esa casilla. Si ya no es ese, no se guarda nada. Devuelve cuántas casillas han cambiado.
create function public.fn_tarifa_guardar(p_clave uuid, p_desde date, p_cambios jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; x jsonb; c record; v_hay integer; v_antes integer; v_n int := 0; v_hechos jsonb := '[]';
  v_huella text := md5(jsonb_build_array('tarifa_guardar', p_desde, p_cambios)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'tarifa_guardar', v_huella);
  if v_prev is not null then return (select (e.datos ->> 'cambios')::int from public.eventos e where e.clave_operacion = p_clave); end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia la tarifa'; end if;
  if p_desde is null or p_desde < public.fn_hoy_madrid() then raise exception 'La tarifa tiene que empezar hoy o más adelante: lo anterior no se toca'; end if;
  if p_desde > public.fn_hoy_madrid() + 1100 then raise exception 'La fecha de inicio es demasiado lejana'; end if;
  if jsonb_typeof(p_cambios) is distinct from 'array' or jsonb_array_length(p_cambios) not between 1 and 20000 then raise exception 'No hay precios que guardar'; end if;
  if exists (select 1 from jsonb_array_elements(p_cambios) y where jsonb_typeof(y) <> 'object' or not y ? 'precio_centimos'
             or coalesce(y ->> 'precio_centimos', '0') !~ '^[0-9]{1,9}$' or coalesce(y ->> 'antes', '0') !~ '^[0-9]{1,9}$'
             or coalesce(y ->> 'modelo_id', '0') !~ '^[0-9]{1,18}$' or coalesce(y ->> 'grupo_id', '0') !~ '^[0-9]{1,18}$'
             or num_nonnulls(y ->> 'modelo_id', y ->> 'grupo_id', y ->> 'concepto') <> 1) then
    raise exception 'Cada precio necesita su modelo, grupo o concepto y un importe en céntimos (o vacío, si no hay precio)';
  end if;
  if (select count(*) from jsonb_array_elements(p_cambios)) <> (select count(distinct (y ->> 'modelo_id', y ->> 'grupo_id', y ->> 'concepto', y ->> 'tipo_servicio', y ->> 'cobertura'))
      from jsonb_array_elements(p_cambios) y) then raise exception 'Hay una casilla repetida'; end if;
  lock table public.tarifa_precios in share row exclusive mode;
  for x in select y from jsonb_array_elements(p_cambios) y loop
    select (x ->> 'modelo_id')::bigint as modelo, (x ->> 'grupo_id')::bigint as grupo, x ->> 'concepto' as concepto, x ->> 'tipo_servicio' as tipo,
           x ->> 'cobertura' as cob, (x ->> 'precio_centimos')::integer as precio into c;
    if c.concepto is not null then
      if not exists (select 1 from public.tarifa_conceptos k where k.codigo = c.concepto) then raise exception 'El concepto % no existe', c.concepto; end if;
      if c.tipo is not null or c.cob is not null then raise exception 'Un precio sin modelo no lleva tipo de servicio ni cobertura'; end if;
    else
      if not exists (select 1 from public.tipos_servicio k where k.codigo = c.tipo) then raise exception 'Falta el tipo de servicio de un precio, o no existe'; end if;
      if c.cob is not null and not exists (select 1 from public.coberturas k where k.codigo = c.cob) then raise exception 'La cobertura % no existe', c.cob; end if;
      if c.grupo is not null and not exists (select 1 from public.tarifa_grupos k where k.id = c.grupo and k.activo) then raise exception 'Un grupo de la tarifa no existe o está desactivado'; end if;
      if c.modelo is not null then
        if not exists (select 1 from public.modelos_equipos k where k.id = c.modelo) then raise exception 'Un modelo de la tarifa no existe'; end if;
        if exists (select 1 from public.modelos_equipos k where k.id = c.modelo and k.tarifa_grupo_id is not null) then
          raise exception 'El modelo «%» toma el precio de su grupo: cámbialo en el grupo', (select k.nombre from public.modelos_equipos k where k.id = c.modelo);
        end if;
      end if;
    end if;
    -- Lo que valdría ese día sin este cambio, y lo que había antes de ese día.
    select t.precio_centimos into v_hay from public.tarifa_precios t where t.baja_en is null and t.modelo_id is not distinct from c.modelo and t.grupo_id is not distinct from c.grupo
       and t.concepto is not distinct from c.concepto and t.tipo_servicio is not distinct from c.tipo and t.cobertura is not distinct from c.cob and t.desde <= p_desde order by t.desde desc limit 1;
    if x ? 'antes' and (x ->> 'antes')::integer is distinct from v_hay then
      raise exception 'La tarifa ha cambiado mientras la mirabas: vuelve a abrirla. No se ha guardado nada';
    end if;
    if c.precio is not distinct from v_hay then continue; end if;
    update public.tarifa_precios t set baja_en = now(), baja_por = v_quien.autor where t.baja_en is null and t.modelo_id is not distinct from c.modelo and t.grupo_id is not distinct from c.grupo
       and t.concepto is not distinct from c.concepto and t.tipo_servicio is not distinct from c.tipo and t.cobertura is not distinct from c.cob and t.desde = p_desde;
    select t.precio_centimos into v_antes from public.tarifa_precios t where t.baja_en is null and t.modelo_id is not distinct from c.modelo and t.grupo_id is not distinct from c.grupo
       and t.concepto is not distinct from c.concepto and t.tipo_servicio is not distinct from c.tipo and t.cobertura is not distinct from c.cob and t.desde < p_desde order by t.desde desc limit 1;
    if c.precio is distinct from v_antes then
      insert into public.tarifa_precios (modelo_id, grupo_id, concepto, tipo_servicio, cobertura, desde, precio_centimos, alta_por)
      values (c.modelo, c.grupo, c.concepto, c.tipo, c.cob, p_desde, c.precio, v_quien.autor);
    end if;
    v_n := v_n + 1;
    v_hechos := v_hechos || jsonb_build_array((x - 'antes') || jsonb_build_object('antes', v_hay));
  end loop;
  perform public.fn_evento_registrar(p_clave, 'tarifa_guardar', 'tarifa_precios', p_desde::text,
    jsonb_build_object('desde', p_desde, 'cambios', v_n, 'precios', v_hechos, 'peticion', v_huella), p_origen, v_quien.autor);
  return v_n;
end $$;

-- Precios pactados, uno o muchos, todo o nada. p_cambios: [{plan_id, modelo_id, precio_centimos (vacío = quitarlo), nota, antes}].
create function public.fn_plan_precios_guardar(p_clave uuid, p_cambios jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; x jsonb; a public.plan_precios; v_precio integer; v_nota text; v_n int := 0; v_hechos jsonb := '[]';
  v_huella text := md5(jsonb_build_array('plan_precios_guardar', p_cambios)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'plan_precios_guardar', v_huella);
  if v_prev is not null then return (select (e.datos ->> 'cambios')::int from public.eventos e where e.clave_operacion = p_clave); end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia los precios pactados'; end if;
  if jsonb_typeof(p_cambios) is distinct from 'array' or jsonb_array_length(p_cambios) not between 1 and 20000 then raise exception 'No hay precios que guardar'; end if;
  if exists (select 1 from jsonb_array_elements(p_cambios) y where jsonb_typeof(y) <> 'object' or not y ? 'precio_centimos' or coalesce(y ->> 'precio_centimos', '0') !~ '^[0-9]{1,9}$'
             or coalesce(y ->> 'antes', '0') !~ '^[0-9]{1,9}$' or coalesce(y ->> 'modelo_id', '') !~ '^[0-9]{1,18}$' or y ->> 'plan_id' is null or length(btrim(y ->> 'nota')) > 300) then
    raise exception 'Cada precio pactado necesita su plan, su modelo y un importe en céntimos (o vacío, para quitarlo)';
  end if;
  if (select count(*) from jsonb_array_elements(p_cambios)) <> (select count(distinct (y ->> 'plan_id', y ->> 'modelo_id')) from jsonb_array_elements(p_cambios) y) then
    raise exception 'Hay un plan y modelo repetidos';
  end if;
  lock table public.plan_precios in share row exclusive mode;
  for x in select y from jsonb_array_elements(p_cambios) y loop
    if not exists (select 1 from public.planes p where p.id = x ->> 'plan_id') then raise exception 'El plan % no existe', x ->> 'plan_id'; end if;
    if not exists (select 1 from public.modelos_equipos m where m.id = (x ->> 'modelo_id')::bigint) then raise exception 'Un modelo no existe'; end if;
    select * into a from public.plan_precios pp where pp.plan_id = x ->> 'plan_id' and pp.modelo_id = (x ->> 'modelo_id')::bigint and pp.baja_en is null;
    if x ? 'antes' and (x ->> 'antes')::integer is distinct from a.precio_centimos then
      raise exception 'El precio pactado del plan % ha cambiado mientras lo mirabas: vuelve a abrirlo. No se ha guardado nada', x ->> 'plan_id';
    end if;
    v_precio := (x ->> 'precio_centimos')::integer;
    v_nota := case when x ? 'nota' then nullif(btrim(x ->> 'nota'), '') else a.nota end;
    if v_precio is not distinct from a.precio_centimos and (v_precio is null or v_nota is not distinct from a.nota) then continue; end if;
    update public.plan_precios set baja_en = now(), baja_por = v_quien.autor where id = a.id;
    if v_precio is not null then
      insert into public.plan_precios (plan_id, modelo_id, precio_centimos, nota, alta_por) values (x ->> 'plan_id', (x ->> 'modelo_id')::bigint, v_precio, v_nota, v_quien.autor);
    end if;
    v_n := v_n + 1;
    v_hechos := v_hechos || jsonb_build_array(jsonb_build_object('plan_id', x ->> 'plan_id', 'modelo_id', x -> 'modelo_id', 'antes', a.precio_centimos, 'despues', v_precio, 'nota', v_nota));
  end loop;
  perform public.fn_evento_registrar(p_clave, 'plan_precios_guardar', 'plan_precios', case when jsonb_array_length(p_cambios) = 1 then p_cambios -> 0 ->> 'plan_id' else 'varios' end,
    jsonb_build_object('cambios', v_n, 'precios', v_hechos, 'peticion', v_huella), p_origen, v_quien.autor);
  return v_n;
end $$;
do $$
declare f regprocedure;
begin
  foreach f in array array['public.fn_tarifa_grupo_guardar(uuid,jsonb,uuid,text)', 'public.fn_tarifa_concepto_guardar(uuid,jsonb,uuid,text)',
                           'public.fn_tarifa_guardar(uuid,date,jsonb,uuid,text)', 'public.fn_plan_precios_guardar(uuid,jsonb,uuid,text)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. El técnico no lee precios por ningún camino
-- ---------------------------------------------------------------------------
drop policy todos_leen on public.articulos;
create policy oficina_lee on public.articulos for select to authenticated using ((select public.fn_es_oficina()));

-- Borradores de pedido: la lectura de siempre pasa a ser interna (con el precio, que hace falta para conservarlo cuando el técnico guarda
-- cantidades) y la que se llama desde la app se lo quita al técnico. No se copian enteras: salen de la definición vigente.
do $$
declare v_def text := pg_get_functiondef('public.fn_pedido_borrador_abrir(bigint)'::regprocedure);
begin
  execute replace(v_def, 'FUNCTION public.fn_pedido_borrador_abrir(', 'FUNCTION public.fn_pedido_borrador_leer(');
  v_def := pg_get_functiondef('public.fn_pedido_borrador_guardar(uuid,bigint,integer,jsonb)'::regprocedure);
  if (length(v_def) - length(replace(v_def, 'public.fn_pedido_borrador_abrir(p_trabajo_id)', ''))) <> length('public.fn_pedido_borrador_abrir(p_trabajo_id)') then
    raise exception 'fn_pedido_borrador_guardar cambió: no se encuentra una sola vez la lectura del borrador';
  end if;
  execute replace(v_def, 'public.fn_pedido_borrador_abrir(p_trabajo_id)', 'public.fn_pedido_borrador_leer(p_trabajo_id)');
end $$;

-- El borrador admite el servicio partido por modelo: la misma referencia en varias líneas, solo si cada una es de un modelo distinto
-- («Servicio · Modelo»). Lo demás sigue igual: una línea por referencia. Cuando guarda el técnico, cada línea conserva el precio de su modelo.
-- Son dos cambios sobre la definición vigente; si ya están (al reaplicar tras una vuelta atrás), no se repiten.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_pedido_borrador_guardar(uuid,bigint,integer,jsonb)'::regprocedure);
  c record;
begin
  for c in select * from (values
    ($a$  if (select count(distinct upper(btrim(x->>'referencia'))) from jsonb_array_elements(p_lineas) x)
       <> jsonb_array_length(p_lineas) then
    raise exception 'Introduce una línea por referencia';$a$,
     $b$  if exists (select 1 from jsonb_array_elements(p_lineas) x group by upper(btrim(x->>'referencia'))
              having count(*) > 1 and count(distinct public.fn_pedido_linea_modelo(btrim(x->>'descripcion'))) <> count(*)) then
    raise exception 'Introduce una línea por referencia (solo se repite si cada línea es de un modelo distinto)';$b$),
    ($a$      where upper(btrim(anterior->>'referencia')) = upper(btrim(x->>'referencia')) limit 1$a$,
     $b$      where upper(btrim(anterior->>'referencia')) = upper(btrim(x->>'referencia'))
        and (public.fn_pedido_linea_modelo(btrim(anterior->>'descripcion')) is not distinct from public.fn_pedido_linea_modelo(btrim(x->>'descripcion'))
             or 1 = all (select count(*) from jsonb_array_elements(v_actual->'lineas') r where upper(btrim(r->>'referencia')) = upper(btrim(x->>'referencia'))
                         union all select count(*) from jsonb_array_elements(p_lineas) r where upper(btrim(r->>'referencia')) = upper(btrim(x->>'referencia'))))
      limit 1$b$)) z(antes, despues)
  loop
    if strpos(v_def, c.despues) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, c.antes, ''))) <> length(c.antes) then raise exception 'fn_pedido_borrador_guardar cambió: no se encuentra una sola vez «%»', left(btrim(c.antes), 60); end if;
    v_def := replace(v_def, c.antes, c.despues);
  end loop;
  execute v_def;
end $$;
revoke all on function public.fn_pedido_borrador_leer(bigint) from public, anon, authenticated;
create or replace function public.fn_pedido_borrador_abrir(p_trabajo_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb := public.fn_pedido_borrador_leer(p_trabajo_id);
begin
  if public.fn_es_oficina() or auth.uid() is null then return v; end if;
  return v || jsonb_build_object('lineas', (select coalesce(jsonb_agg(l || '{"pvp_centimos": null}' order by n), '[]') from jsonb_array_elements(v -> 'lineas') with ordinality as x(l, n)));
end $$;
