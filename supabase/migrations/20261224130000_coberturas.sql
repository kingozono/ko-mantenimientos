-- SAT-KO · Coberturas con parámetros: qué cubre cada una por familias de artículos, qué queda fuera según la causa, la causa de cada
-- pieza cambiada y los viajes incluidos. Primera de dos: los precios van en 20261224140000_tarifa_sat.sql.
--
-- Encargo de administración (24/12/2026), literal:
--   · 10:38 «cobertura por plan.» «la basica cubre filtros, fusibles e indicadores y en murales ambiente también lámparas y
--     transformador, que son los modelos K-100, Wall O3 25, K-1000 Wall 150, CAP-SD 40 (Wall O3 Control 50...)»
--   · 10:40 «HAy que ver si ponemos en datos o en que sitio la pamemetrizacion de las coberturas Basica y Total, y como se asigna por
--     modelo, cada una tenga un precio dependiente del tipo de servicio [...]»
--   · 10:47 «El desplazamiento va dentro del precio del servicio 1 de ida y 1 de vuelta para basico y sin limite para total.»
--     Cobertura TOTAL: «Todo menos carcasa por caida o rotura en el transporte.»
--   · 14:07 «TOTAL y la BÁSICA DIFICIL saber si es por mal uso, al menos que sea muy evidente, asi que no se incluye mal uso pero por
--     defecto si se cubre». Ninguna incluye el mal uso, pero solo cuenta si se marca expresamente; sin marcarlo es desgaste y se cubre.
--
-- Qué añade:
--   1. `coberturas`: explicación, activa, viajes de ida y de vuelta incluidos (vacío = sin límite), qué cubre (todas las piezas o solo
--      las de unas familias de artículos) y si cubre el mal uso. `coberturas_familias`: qué familias, para todos los modelos o solo para
--      los de una familia. `coberturas_exclusiones`: familia de artículo + causa que NO se cubre. `fn_cobertura_guardar`.
--      La clave no cambia: la BÁSICA sigue siendo 'SELECT'.
--   2. `modelos_equipos.familia_id` (de la misma tabla familias_articulos) y `modelo_piezas_excepciones`: la cobertura de cada pieza sale
--      de la regla y se puede poner a mano. `modelo_piezas.cubre_total/cubre_select` dejan de ser el dato y quedan como copia de lectura
--      del resultado: la app ya publicada las sigue leyendo y guardando.
--   3. `trabajo_piezas.causa` y `transporte_por`. La causa decide el cargo según la regla. Una pieza rota en el transporte queda SIEMPRE
--      por revisar, la cubra o no la cobertura, con quién llevaba el equipo.
--   4. `trabajos.viajes_incluidos` (los de la cobertura al abrir el trabajo, congelados), `v_viajes_trabajo` y la revisión de los que pasan.
--   5. Cola del móvil: `trabajo_pieza_marcar` y `trabajo_pieza_quitar`, para anotar piezas sin conexión.
--
-- Lo que NO hace:
--   · No carga ninguna familia ni ninguna exclusión: las pone administración. Hasta entonces la TOTAL cubre todo y la BÁSICA, nada.
--   · No cobra nada: lo no cubierto y los viajes de más salen en «Cargos por revisar» y decide la oficina.
--   · No calcula ninguna cobertura en un modelo sin revisar (sigue igual). Si cambia lo que cubre algo en un modelo ya revisado (la regla,
--     una familia, una excepción…), ese modelo vuelve a «sin revisar».
--
-- Permisos: qué cubre cada cobertura, la familia de un modelo y las excepciones las cambia SOLO administración (antes la oficina podía
-- cambiar las marcas de un modelo). La oficina sigue cambiando la lista de piezas y declarando revisado un modelo. El técnico, igual que
-- antes: anota las piezas de sus trabajos. anon, nada.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Necesita 20261224110000 (familias de artículos). Vuelta atrás: supabase/vueltas/vuelta_20261224130000_coberturas.sql.

-- ---------------------------------------------------------------------------
-- 1. Parámetros de cada cobertura
-- ---------------------------------------------------------------------------
alter table public.coberturas
  add column explicacion    text check (explicacion = btrim(explicacion) and length(explicacion) between 1 and 300),
  add column activa         boolean not null default true,
  add column viajes_ida     smallint check (viajes_ida between 0 and 99),
  add column viajes_vuelta  smallint check (viajes_vuelta between 0 and 99),
  add column alcance        text not null default 'FAMILIAS' check (alcance in ('TODAS', 'FAMILIAS')),
  add column cubre_mal_uso  boolean not null default false,
  add column creado_en      timestamptz not null default now(),
  add column creado_por     uuid references public.usuarios (id),
  add column actualizado_en timestamptz not null default now();
comment on table public.coberturas is
  'Coberturas de los planes (Datos → Coberturas). Nada se borra: una que ya no se usa se desactiva. Solo se escribe con fn_cobertura_guardar.';
comment on column public.coberturas.codigo is 'Clave estable (planes, trabajos y piezas la guardan). No cambia aunque cambie el nombre: la BÁSICA es SELECT.';
comment on column public.coberturas.viajes_ida is 'Viajes de ida incluidos. Vacío: sin límite.';
comment on column public.coberturas.viajes_vuelta is 'Viajes de vuelta incluidos. Vacío: sin límite.';
comment on column public.coberturas.alcance is 'TODAS: cubre todas las piezas. FAMILIAS: solo las de las familias de coberturas_familias.';
comment on column public.coberturas.cubre_mal_uso is 'Si cubre también el mal uso evidente. Por defecto, no (administración, 24/12/2026, 14:07). Ante la duda la causa es DESGASTE y se cubre: solo cuenta lo que se marca expresamente como MAL_USO.';
-- Dos coberturas pueden compartir número de orden mientras se reordenan (a igual orden, por código).
alter table public.coberturas drop constraint coberturas_orden_key;
create index coberturas_creado_por_idx on public.coberturas (creado_por);

update public.coberturas set nombre = 'Cobertura TOTAL', alcance = 'TODAS', viajes_ida = null, viajes_vuelta = null where codigo = 'TOTAL';
update public.coberturas set nombre = 'Cobertura BÁSICA', alcance = 'FAMILIAS', viajes_ida = 1, viajes_vuelta = 1 where codigo = 'SELECT';

create table public.coberturas_familias (
  id                bigint generated always as identity primary key,
  cobertura         text not null references public.coberturas (codigo),
  familia_id        bigint not null references public.familias_articulos (id),
  modelo_familia_id bigint references public.familias_articulos (id),
  alta_en           timestamptz not null default now(),
  alta_por          uuid references public.usuarios (id),
  baja_en           timestamptz,
  baja_por          uuid references public.usuarios (id),
  constraint coberturas_familias_baja check (baja_por is null or baja_en is not null)
);
comment on table public.coberturas_familias is 'Familias de artículos que cubre una cobertura (con las que cuelgan de ellas). Quitar una es una baja.';
comment on column public.coberturas_familias.modelo_familia_id is 'Vacío: en todos los modelos. Con valor: solo en los modelos de esa familia (o de las que cuelgan de ella).';
create unique index coberturas_familias_vigente on public.coberturas_familias (cobertura, familia_id, coalesce(modelo_familia_id, 0)) where baja_en is null;
create index coberturas_familias_familia_idx on public.coberturas_familias (familia_id);
create index coberturas_familias_modelo_idx on public.coberturas_familias (modelo_familia_id);

create table public.coberturas_exclusiones (
  id         bigint generated always as identity primary key,
  cobertura  text not null references public.coberturas (codigo),
  familia_id bigint not null references public.familias_articulos (id),
  causa      text not null check (causa in ('DESGASTE', 'CAIDA', 'TRANSPORTE', 'MAL_USO')),
  alta_en    timestamptz not null default now(),
  alta_por   uuid references public.usuarios (id),
  baja_en    timestamptz,
  baja_por   uuid references public.usuarios (id),
  constraint coberturas_exclusiones_baja check (baja_por is null or baja_en is not null)
);
comment on table public.coberturas_exclusiones is
  'Lo que una cobertura NO cubre según la causa: familia de artículos (con las que cuelgan de ella) + causa. Quitar una es una baja.';
create unique index coberturas_exclusiones_vigente on public.coberturas_exclusiones (cobertura, familia_id, causa) where baja_en is null;
create index coberturas_exclusiones_familia_idx on public.coberturas_exclusiones (familia_id);

-- ---------------------------------------------------------------------------
-- 2. La familia del modelo y las excepciones por pieza
-- ---------------------------------------------------------------------------
alter table public.modelos_equipos
  add column familia_id bigint references public.familias_articulos (id),
  add column cobertura_huella text;
comment on column public.modelos_equipos.familia_id is
  'Familia del modelo (opcional), de la misma tabla que las de artículos: con ella una cobertura cubre más piezas en unos modelos que en otros.';
comment on column public.modelos_equipos.cobertura_huella is
  'Huella de lo que cubría cada cobertura en este modelo al declararlo revisado. Si lo que cubre cambia, la revisión deja de valer.';
create index modelos_equipos_familia_idx on public.modelos_equipos (familia_id) where familia_id is not null;

create table public.modelo_piezas_excepciones (
  id          bigint generated always as identity primary key,
  modelo_id   bigint not null references public.modelos_equipos (id),
  articulo_id bigint not null references public.articulos (id),
  cobertura   text not null references public.coberturas (codigo),
  cubre       boolean not null,
  alta_en     timestamptz not null default now(),
  alta_por    uuid references public.usuarios (id),
  baja_en     timestamptz,
  baja_por    uuid references public.usuarios (id),
  constraint modelo_piezas_excepciones_baja check (baja_por is null or baja_en is not null)
);
comment on table public.modelo_piezas_excepciones is
  'Cobertura puesta a mano para una pieza de un modelo: manda sobre la regla de la cobertura. Sin fila vigente, la pieza hereda la regla.';
create unique index modelo_piezas_excepciones_vigente on public.modelo_piezas_excepciones (modelo_id, articulo_id, cobertura) where baja_en is null;
create index modelo_piezas_excepciones_articulo_idx on public.modelo_piezas_excepciones (articulo_id);

do $$
declare t text;
begin
  foreach t in array array['coberturas_familias', 'coberturas_exclusiones', 'modelo_piezas_excepciones'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.fn_mi_rol()) is not null)', t || '_lectura', t);
  end loop;
end $$;

-- Qué cubre cada cobertura en cada pieza. ÚNICO sitio donde está la regla. Sin artículos, las piezas vigentes del modelo; con ellos, esos
-- (aunque aún no estén en el modelo: así la ficha enseña lo que saldría al añadirlos). Interna.
create function public.fn_coberturas_calculo(p_modelo_id bigint, p_articulos bigint[] default null)
returns table (modelo_id bigint, articulo_id bigint, cobertura text, regla boolean, excepcion boolean, cubre boolean, causas_fuera text[])
language sql stable security definer set search_path = '' as $$
  with recursive sube (familia, encima) as (          -- cada familia con ella misma y todas de las que cuelga
    select f.id, f.id from public.familias_articulos f
    union
    select s.familia, f.familia_padre_id from sube s join public.familias_articulos f on f.id = s.encima where f.familia_padre_id is not null
  ),
  piezas as (
    select mp.modelo_id, mp.articulo_id from public.modelo_piezas mp
     where p_articulos is null and mp.baja_en is null and (p_modelo_id is null or mp.modelo_id = p_modelo_id)
    union all
    select p_modelo_id, x from (select distinct unnest(p_articulos) as x) d where p_articulos is not null
  )
  select p.modelo_id, p.articulo_id, c.codigo, r.regla, e.cubre, coalesce(e.cubre, r.regla),
         array(select distinct z.causa from (
                 select ce.causa from public.coberturas_exclusiones ce join sube s on s.encima = ce.familia_id
                  where ce.cobertura = c.codigo and ce.baja_en is null and s.familia = a.familia_id
                 union all select 'MAL_USO' where not c.cubre_mal_uso) z order by z.causa)
  from piezas p
  join public.articulos a on a.id = p.articulo_id
  join public.modelos_equipos m on m.id = p.modelo_id
  cross join public.coberturas c
  cross join lateral (
    select c.alcance = 'TODAS' or exists (
      select 1 from public.coberturas_familias cf join sube s on s.encima = cf.familia_id
       where cf.cobertura = c.codigo and cf.baja_en is null and s.familia = a.familia_id
         and (cf.modelo_familia_id is null
              or exists (select 1 from sube sm where sm.familia = m.familia_id and sm.encima = cf.modelo_familia_id))) as regla) r
  left join public.modelo_piezas_excepciones e
    on e.modelo_id = p.modelo_id and e.articulo_id = p.articulo_id and e.cobertura = c.codigo and e.baja_en is null
$$;
comment on function public.fn_coberturas_calculo(bigint, bigint[]) is
  'Interna: por modelo, pieza y cobertura, lo que dice la regla, la excepción puesta a mano, el resultado y las causas que quedan fuera.';
revoke all on function public.fn_coberturas_calculo(bigint, bigint[]) from public, anon, authenticated;

create function public.fn_modelo_cobertura_huella(p_modelo_id bigint)
returns text language sql stable security definer set search_path = '' as $$
  select md5(coalesce(jsonb_agg(jsonb_build_array(q.articulo_id, q.cobertura, q.cubre, q.causas_fuera) order by q.articulo_id, q.cobertura), '[]')::text)
  from public.fn_coberturas_calculo(p_modelo_id) q
$$;
revoke all on function public.fn_modelo_cobertura_huella(bigint) from public, anon, authenticated;

-- ¿Está revisado este modelo Y sigue cubriendo lo mismo que cuando se revisó?
create function public.fn_modelo_cobertura_vigente(p_modelo_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select m.cobertura_definida_en is not null and m.cobertura_huella = public.fn_modelo_cobertura_huella(m.id)
                   from public.modelos_equipos m where m.id = p_modelo_id), false)
$$;
revoke all on function public.fn_modelo_cobertura_vigente(bigint) from public, anon, authenticated;

create function public.fn_modelo_cobertura_sellar()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.cobertura_huella := case when new.cobertura_definida_en is not null then public.fn_modelo_cobertura_huella(new.id) end;
  return new;
end $$;
revoke all on function public.fn_modelo_cobertura_sellar() from public, anon, authenticated;
create trigger modelos_equipos_cobertura_sellar before update of cobertura_definida_en on public.modelos_equipos
  for each row execute function public.fn_modelo_cobertura_sellar();

-- Las marcas que ya hubiera en los modelos se conservan: donde no coinciden con la regla, quedan como puestas a mano.
insert into public.modelo_piezas_excepciones (modelo_id, articulo_id, cobertura, cubre, alta_por)
select q.modelo_id, q.articulo_id, q.cobertura, v.marca, mp.alta_por
from public.fn_coberturas_calculo(null) q
join public.modelo_piezas mp on mp.modelo_id = q.modelo_id and mp.articulo_id = q.articulo_id and mp.baja_en is null
cross join lateral (select case q.cobertura when 'TOTAL' then mp.cubre_total when 'SELECT' then mp.cubre_select end as marca) v
where v.marca is distinct from q.regla and v.marca is not null;
update public.modelos_equipos set cobertura_definida_en = cobertura_definida_en where cobertura_definida_en is not null;   -- pone la huella

comment on column public.modelo_piezas.cubre_total is
  'Copia de lectura: si la Cobertura TOTAL cubre la pieza (regla o excepción). El dato sale de fn_coberturas_calculo.';
comment on column public.modelo_piezas.cubre_select is
  'Copia de lectura: si la Cobertura BÁSICA (código SELECT) cubre la pieza. El dato sale de fn_coberturas_calculo.';

-- Pone al día la copia de lectura (cada cambio es una versión nueva de la fila, como siempre) y quita «revisado» a los modelos en los que
-- ha cambiado lo que cubre algo. Con p_avisar deja un evento por modelo. Devuelve cuántos han dejado de estar revisados. Interna.
create function public.fn_coberturas_refrescar(p_modelo_id bigint default null, p_motivo text default null, p_autor uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare m record; v_n integer := 0;
begin
  with nuevo as (
    select q.modelo_id, q.articulo_id, bool_or(q.cubre) filter (where q.cobertura = 'TOTAL') as t, bool_or(q.cubre) filter (where q.cobertura = 'SELECT') as s
    from public.fn_coberturas_calculo(p_modelo_id) q group by 1, 2
  ), baja as (
    update public.modelo_piezas mp set baja_en = now(), baja_por = p_autor
    from nuevo n where n.modelo_id = mp.modelo_id and n.articulo_id = mp.articulo_id and mp.baja_en is null
      and (mp.cubre_total, mp.cubre_select) is distinct from (n.t, n.s)
    returning mp.modelo_id, mp.articulo_id, mp.cantidad, mp.orden, n.t, n.s
  )
  select coalesce(jsonb_agg(to_jsonb(b)), '[]') as filas into m from baja b;
  -- En otra sentencia: los índices únicos de las filas vigentes tienen que ver ya las bajas.
  insert into public.modelo_piezas (modelo_id, articulo_id, cantidad, orden, cubre_total, cubre_select, alta_por)
  select x.modelo_id, x.articulo_id, x.cantidad, x.orden, x.t, x.s, p_autor
  from jsonb_to_recordset(m.filas) as x(modelo_id bigint, articulo_id bigint, cantidad smallint, orden smallint, t boolean, s boolean);

  for m in
    update public.modelos_equipos me set cobertura_definida_en = null, cobertura_definida_por = null
     where me.cobertura_definida_en is not null and (p_modelo_id is null or me.id = p_modelo_id)
       and me.cobertura_huella is distinct from public.fn_modelo_cobertura_huella(me.id)
    returning me.id
  loop
    v_n := v_n + 1;
    if p_motivo is not null then
      perform public.fn_evento_registrar(gen_random_uuid(), 'modelo_cobertura_caducada', 'modelos_equipos', m.id::text,
        jsonb_build_object('motivo', p_motivo), 'SISTEMA', p_autor);
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.fn_coberturas_refrescar(bigint, text, uuid) from public, anon, authenticated;

-- Un artículo cambia de familia, o una familia pasa a colgar de otra: puede cambiar lo que se cubre.
create function public.fn_coberturas_al_cambiar_familia()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_modelo bigint;
begin
  if tg_table_name = 'articulos' then
    for v_modelo in select distinct mp.modelo_id from public.modelo_piezas mp where mp.articulo_id = new.id and mp.baja_en is null loop
      perform public.fn_coberturas_refrescar(v_modelo, 'Un artículo ha cambiado de familia', auth.uid());
    end loop;
  else
    perform public.fn_coberturas_refrescar(null, 'Una familia de artículos cuelga ahora de otra', auth.uid());
  end if;
  return null;
end $$;
revoke all on function public.fn_coberturas_al_cambiar_familia() from public, anon, authenticated;
create trigger articulos_coberturas after update of familia_id on public.articulos
  for each row when (old.familia_id is distinct from new.familia_id) execute function public.fn_coberturas_al_cambiar_familia();
create trigger familias_articulos_coberturas after update of familia_padre_id on public.familias_articulos
  for each row when (old.familia_padre_id is distinct from new.familia_padre_id) execute function public.fn_coberturas_al_cambiar_familia();

-- ---------------------------------------------------------------------------
-- 3. Crear y cambiar coberturas (solo administración)
--    p_cobertura: {codigo, nombre, explicacion, activa, orden, viajes_ida, viajes_vuelta, alcance, cubre_mal_uso,
--    familias: [{familia_id, modelo_familia_id}], exclusiones: [{familia_id, causa}]}. Sin código la crea; con él cambia SOLO las claves
--    que vienen. Una lista que viene sustituye a la anterior entera. Devuelve el código.
-- ---------------------------------------------------------------------------
create function public.fn_cobertura_guardar(p_clave uuid, p_cobertura jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; a public.coberturas; n public.coberturas; v_antes jsonb; v_base text; i int := 0; v_modelos int; k text;
  v_huella text := md5(jsonb_build_array('cobertura_guardar', p_cobertura)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'cobertura_guardar', v_huella);
  if v_prev is not null then return v_prev; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración crea o cambia coberturas'; end if;
  if jsonb_typeof(p_cobertura) is distinct from 'object' then raise exception 'Faltan los datos de la cobertura'; end if;
  if exists (select 1 from jsonb_object_keys(p_cobertura) x where x not in ('codigo', 'nombre', 'explicacion', 'activa', 'orden',
             'viajes_ida', 'viajes_vuelta', 'alcance', 'cubre_mal_uso', 'familias', 'exclusiones')) then
    raise exception 'La cobertura trae campos desconocidos';
  end if;
  foreach k in array array['activa', 'cubre_mal_uso'] loop
    if p_cobertura ? k and jsonb_typeof(p_cobertura -> k) is distinct from 'boolean' then raise exception '«%» tiene que ser sí o no', k; end if;
  end loop;
  foreach k in array array['viajes_ida', 'viajes_vuelta'] loop
    if p_cobertura ->> k is not null and p_cobertura ->> k !~ '^[0-9]{1,2}$' then
      raise exception 'Los viajes incluidos tienen que ser un número entre 0 y 99, o quedar vacíos si no hay límite';
    end if;
  end loop;
  if p_cobertura ? 'orden' and coalesce(p_cobertura ->> 'orden', '') !~ '^[1-9][0-9]{0,3}$' then
    raise exception 'El orden tiene que ser un número entre 1 y 9999';
  end if;
  foreach k in array array['familias', 'exclusiones'] loop
    if p_cobertura ? k and (jsonb_typeof(p_cobertura -> k) is distinct from 'array'
         or exists (select 1 from jsonb_array_elements(p_cobertura -> k) x where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'familia_id', '') !~ '^[0-9]{1,18}$'
                    or coalesce(x ->> 'modelo_familia_id', '0') !~ '^[0-9]{1,18}$')) then
      raise exception 'Cada familia de la cobertura tiene que ser una de las que hay en Datos';
    end if;
  end loop;

  lock table public.coberturas in share row exclusive mode;      -- de una en una: dos altas a la vez no crean dos iguales
  if p_cobertura ->> 'codigo' is not null then
    select * into a from public.coberturas where codigo = p_cobertura ->> 'codigo' for update;
    if not found then raise exception 'La cobertura no existe'; end if;
    n := a;
  else
    n.activa := true; n.cubre_mal_uso := false; n.alcance := 'FAMILIAS';
    if not (p_cobertura ? 'viajes_ida' and p_cobertura ? 'viajes_vuelta') then
      raise exception 'Di cuántos viajes de ida y de vuelta incluye, o que no hay límite';
    end if;
    select least(coalesce(max(c.orden), 0) + 1, 9999) into n.orden from public.coberturas c;
  end if;
  if p_cobertura ? 'nombre' then n.nombre := btrim(regexp_replace(p_cobertura ->> 'nombre', '\s+', ' ', 'g')); end if;
  if p_cobertura ? 'explicacion' then n.explicacion := nullif(btrim(p_cobertura ->> 'explicacion', E' \t\r\n'), ''); end if;
  if p_cobertura ? 'activa' then n.activa := (p_cobertura ->> 'activa')::boolean; end if;
  if p_cobertura ? 'cubre_mal_uso' then n.cubre_mal_uso := (p_cobertura ->> 'cubre_mal_uso')::boolean; end if;
  if p_cobertura ? 'orden' then n.orden := (p_cobertura ->> 'orden')::smallint; end if;
  if p_cobertura ? 'viajes_ida' then n.viajes_ida := (p_cobertura ->> 'viajes_ida')::smallint; end if;
  if p_cobertura ? 'viajes_vuelta' then n.viajes_vuelta := (p_cobertura ->> 'viajes_vuelta')::smallint; end if;
  if p_cobertura ? 'alcance' then n.alcance := p_cobertura ->> 'alcance'; end if;

  if coalesce(n.nombre, '') = '' then raise exception 'La cobertura necesita un nombre'; end if;
  if length(n.nombre) > 60 then raise exception 'El nombre es demasiado largo (60 letras como mucho)'; end if;
  if length(n.explicacion) > 300 then raise exception 'La explicación es demasiado larga (300 letras como mucho)'; end if;
  if n.alcance is null or n.alcance not in ('TODAS', 'FAMILIAS') then raise exception 'Di si cubre todas las piezas o solo las de unas familias'; end if;
  if n.activa and exists (select 1 from public.coberturas c where c.activa and c.codigo is distinct from a.codigo
                          and public.fn_catalogo_normalizar(c.nombre) = public.fn_catalogo_normalizar(n.nombre)) then
    raise exception 'Ya hay una cobertura que se llama «%»', n.nombre;
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_cobertura -> 'familias', '[]') || coalesce(p_cobertura -> 'exclusiones', '[]')) x
             cross join lateral (values (x ->> 'familia_id'), (x ->> 'modelo_familia_id')) f(id)
             where f.id is not null and not exists (select 1 from public.familias_articulos fa where fa.id = f.id::bigint)) then
    raise exception 'Alguna familia no existe: vuelve a abrir la cobertura';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_cobertura -> 'exclusiones', '[]')) x
             where coalesce(x ->> 'causa', '') not in ('DESGASTE', 'CAIDA', 'TRANSPORTE', 'MAL_USO')) then
    raise exception 'Cada exclusión necesita su causa';
  end if;

  if a.codigo is null then
    -- La clave son solo letras (así es la columna desde el principio). Sale del nombre y no cambia nunca.
    v_base := left(regexp_replace(upper(public.fn_catalogo_normalizar(regexp_replace(n.nombre, '^\s*cobertura\s+', '', 'i'))), '[^A-Z]', '', 'g'), 30);
    if v_base = '' then v_base := 'COBERTURA'; end if;
    n.codigo := v_base;
    while exists (select 1 from public.coberturas c where c.codigo = n.codigo) loop
      i := i + 1; n.codigo := v_base || repeat('X', i);
    end loop;
    insert into public.coberturas (codigo, nombre, orden, explicacion, activa, viajes_ida, viajes_vuelta, alcance, cubre_mal_uso, creado_por)
    values (n.codigo, n.nombre, n.orden, n.explicacion, n.activa, n.viajes_ida, n.viajes_vuelta, n.alcance, n.cubre_mal_uso, v_quien.autor);
  else
    v_antes := public.fn_cobertura_json(a.codigo);
    update public.coberturas set nombre = n.nombre, orden = n.orden, explicacion = n.explicacion, activa = n.activa, viajes_ida = n.viajes_ida,
      viajes_vuelta = n.viajes_vuelta, alcance = n.alcance, cubre_mal_uso = n.cubre_mal_uso, actualizado_en = now() where codigo = a.codigo;
  end if;

  if p_cobertura ? 'familias' then
    update public.coberturas_familias cf set baja_en = now(), baja_por = v_quien.autor
     where cf.cobertura = n.codigo and cf.baja_en is null
       and not exists (select 1 from jsonb_array_elements(p_cobertura -> 'familias') x where (x ->> 'familia_id')::bigint = cf.familia_id
                         and (x ->> 'modelo_familia_id')::bigint is not distinct from cf.modelo_familia_id);
    insert into public.coberturas_familias (cobertura, familia_id, modelo_familia_id, alta_por)
    select distinct n.codigo, (x ->> 'familia_id')::bigint, (x ->> 'modelo_familia_id')::bigint, v_quien.autor from jsonb_array_elements(p_cobertura -> 'familias') x
    on conflict (cobertura, familia_id, coalesce(modelo_familia_id, 0)) where baja_en is null do nothing;
  end if;
  if p_cobertura ? 'exclusiones' then
    update public.coberturas_exclusiones ce set baja_en = now(), baja_por = v_quien.autor
     where ce.cobertura = n.codigo and ce.baja_en is null
       and not exists (select 1 from jsonb_array_elements(p_cobertura -> 'exclusiones') x where (x ->> 'familia_id')::bigint = ce.familia_id and x ->> 'causa' = ce.causa);
    insert into public.coberturas_exclusiones (cobertura, familia_id, causa, alta_por)
    select distinct n.codigo, (x ->> 'familia_id')::bigint, x ->> 'causa', v_quien.autor from jsonb_array_elements(p_cobertura -> 'exclusiones') x
    on conflict (cobertura, familia_id, causa) where baja_en is null do nothing;
  end if;

  v_modelos := public.fn_coberturas_refrescar(null, 'Ha cambiado lo que cubre «' || n.nombre || '»', v_quien.autor);
  perform public.fn_evento_registrar(p_clave, 'cobertura_guardar', 'coberturas', n.codigo,
    jsonb_build_object('antes', v_antes, 'despues', public.fn_cobertura_json(n.codigo), 'modelos_por_revisar', v_modelos, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return n.codigo;
end $$;
comment on function public.fn_cobertura_guardar(uuid, jsonb, uuid, text) is
  'Crea una cobertura o cambia los datos que se indiquen (también desactivarla, sus familias y sus exclusiones). Solo administración.';

create function public.fn_cobertura_json(p_codigo text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(c) || jsonb_build_object(
    'familias', (select coalesce(jsonb_agg(jsonb_build_object('familia_id', cf.familia_id, 'modelo_familia_id', cf.modelo_familia_id) order by cf.id), '[]')
                 from public.coberturas_familias cf where cf.cobertura = c.codigo and cf.baja_en is null),
    'exclusiones', (select coalesce(jsonb_agg(jsonb_build_object('familia_id', ce.familia_id, 'causa', ce.causa) order by ce.id), '[]')
                    from public.coberturas_exclusiones ce where ce.cobertura = c.codigo and ce.baja_en is null))
  from public.coberturas c where c.codigo = p_codigo
$$;
revoke all on function public.fn_cobertura_json(text) from public, anon, authenticated;
revoke all on function public.fn_cobertura_guardar(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_cobertura_guardar(uuid, jsonb, uuid, text) to authenticated;

-- Lo que lee Datos → Coberturas: cada una con sus familias, sus exclusiones y cuántos planes la tienen (también los de baja).
create view public.v_coberturas with (security_invoker = true) as
  select c.codigo, c.nombre, c.explicacion, c.activa, c.orden, c.viajes_ida, c.viajes_vuelta, c.alcance, c.cubre_mal_uso,
    (select count(*) from public.planes p where p.cobertura = c.codigo)::integer as planes,
    (select coalesce(jsonb_agg(jsonb_build_object('familia_id', cf.familia_id, 'modelo_familia_id', cf.modelo_familia_id) order by cf.id), '[]')
       from public.coberturas_familias cf where cf.cobertura = c.codigo and cf.baja_en is null) as familias,
    (select coalesce(jsonb_agg(jsonb_build_object('familia_id', ce.familia_id, 'causa', ce.causa) order by ce.id), '[]')
       from public.coberturas_exclusiones ce where ce.cobertura = c.codigo and ce.baja_en is null) as exclusiones
  from public.coberturas c;
revoke all on public.v_coberturas from public, anon, authenticated;
grant select on public.v_coberturas to authenticated;

-- Una cobertura desactivada se conserva donde está y no se pone en más planes. Vale para cualquier vía de escritura.
create function public.fn_plan_cobertura_activa()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_nombre text;
begin
  select c.nombre into v_nombre from public.coberturas c where c.codigo = new.cobertura and not c.activa;
  if found then raise exception '«%» está desactivada: elige otra cobertura', v_nombre; end if;
  return new;
end $$;
revoke all on function public.fn_plan_cobertura_activa() from public, anon, authenticated;
create trigger planes_cobertura_activa before update of cobertura on public.planes
  for each row when (new.cobertura is not null and old.cobertura is distinct from new.cobertura) execute function public.fn_plan_cobertura_activa();
create trigger planes_cobertura_activa_alta before insert on public.planes
  for each row when (new.cobertura is not null) execute function public.fn_plan_cobertura_activa();

-- ---------------------------------------------------------------------------
-- 4. La ficha del modelo
-- ---------------------------------------------------------------------------
create function public.fn_modelo_familia_guardar(p_clave uuid, p_modelo_id bigint, p_familia_id bigint, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; m public.modelos_equipos; v_n int;
  v_huella text := md5(jsonb_build_array('modelo_familia_guardar', p_modelo_id, p_familia_id)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'modelo_familia_guardar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia la familia de un modelo'; end if;
  select * into m from public.modelos_equipos where id = p_modelo_id for update;
  if not found then raise exception 'El modelo no existe'; end if;
  if p_familia_id is not null and not exists (select 1 from public.familias_articulos f where f.id = p_familia_id
                                              and (f.activo or f.id is not distinct from m.familia_id)) then
    raise exception 'Esa familia no existe o está desactivada';
  end if;
  update public.modelos_equipos set familia_id = p_familia_id where id = m.id;
  v_n := public.fn_coberturas_refrescar(m.id, null, v_quien.autor);
  perform public.fn_evento_registrar(p_clave, 'modelo_familia_guardar', 'modelos_equipos', m.id::text,
    jsonb_build_object('antes', m.familia_id, 'despues', p_familia_id, 'revision_coberturas_anulada', v_n > 0, 'peticion', v_huella), p_origen, v_quien.autor);
  return m.id;
end $$;
revoke all on function public.fn_modelo_familia_guardar(uuid, bigint, bigint, uuid, text) from public, anon;
grant execute on function public.fn_modelo_familia_guardar(uuid, bigint, bigint, uuid, text) to authenticated;

-- Lo que enseña la ficha del modelo: por pieza y cobertura, la regla, la excepción y las causas que quedan fuera. Oficina y administración.
create function public.fn_modelo_coberturas(p_modelo_id bigint, p_articulos bigint[] default null)
returns table (articulo_id bigint, cobertura text, regla boolean, excepcion boolean, cubre boolean, causas_fuera text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.fn_es_oficina() then raise exception 'Solo oficina y administración ven las coberturas de un modelo'; end if;
  return query select q.articulo_id, q.cobertura, q.regla, q.excepcion, q.cubre, q.causas_fuera
               from public.fn_coberturas_calculo(p_modelo_id, p_articulos) q;
end $$;
revoke all on function public.fn_modelo_coberturas(bigint, bigint[]) from public, anon;
grant execute on function public.fn_modelo_coberturas(bigint, bigint[]) to authenticated;

-- La misma función que en 20261220230000, con las excepciones. Cada pieza puede traer:
--   · excepciones: {"TOTAL": false…} — la app nueva: las coberturas puestas a mano de esa pieza, todas; las que no salen, heredan la regla;
--   · cubre_total / cubre_select — la app anterior: solo cuenta si es distinto de lo que se veía, y entonces queda puesto a mano;
--   · nada: se conserva lo que hubiera (en una pieza nueva, la regla).
-- Cambiar una cobertura es cosa de administración. Si la oficina añade una pieza con la app anterior, sus casillas no cuentan: sale la regla.
create or replace function public.fn_modelo_piezas_guardar(p_clave uuid, p_modelo_id bigint, p_piezas jsonb,
                                                p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_antes jsonb; v_despues jsonb; v_exc jsonb; v_n int;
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
                or (x ? 'cubre_select' and jsonb_typeof(x -> 'cubre_select') <> 'boolean')
                or (x ? 'excepciones' and jsonb_typeof(x -> 'excepciones') <> 'object')) then
    raise exception 'Cada pieza necesita un artículo, una cantidad entre 1 y 999 y, si se indica, qué cobertura la incluye (sí o no)';
  end if;
  if exists (select 1 from jsonb_array_elements(p_piezas) x cross join lateral jsonb_each(coalesce(x -> 'excepciones', '{}')) e
             where jsonb_typeof(e.value) <> 'boolean' or not exists (select 1 from public.coberturas c where c.codigo = e.key)) then
    raise exception 'Alguna excepción no dice sí o no, o es de una cobertura que no existe';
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

  -- Cómo tienen que quedar las excepciones de las piezas que siguen: [{articulo_id, cobertura, cubre}], con cubre vacío = heredar.
  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', z.articulo_id, 'cobertura', z.cobertura, 'cubre', z.quiere)), '[]') into v_exc
  from (
    select q.articulo_id, q.cobertura, q.excepcion,
           case when x ? 'excepciones' then (x -> 'excepciones' ->> q.cobertura)::boolean
                when m.marca is null or (m.marca = q.cubre and ya.si) or (not ya.si and v_quien.rol <> 'administracion') then q.excepcion
                when m.marca = q.regla then null
                else m.marca end as quiere
    from public.fn_coberturas_calculo(p_modelo_id, array(select (y ->> 'articulo_id')::bigint from jsonb_array_elements(p_piezas) y)) q
    join jsonb_array_elements(p_piezas) x on (x ->> 'articulo_id')::bigint = q.articulo_id
    cross join lateral (select case q.cobertura when 'TOTAL' then (x ->> 'cubre_total')::boolean when 'SELECT' then (x ->> 'cubre_select')::boolean end as marca) m
    cross join lateral (select exists (select 1 from public.modelo_piezas mp where mp.modelo_id = p_modelo_id and mp.articulo_id = q.articulo_id and mp.baja_en is null) as si) ya
  ) z where z.quiere is distinct from z.excepcion;
  if jsonb_array_length(v_exc) > 0 and v_quien.rol <> 'administracion' then
    raise exception 'Solo administración cambia qué cubre cada cobertura en un modelo';
  end if;

  -- Baja (nunca borrado) de lo vigente que ya no está igual.
  update public.modelo_piezas mp set baja_en = now(), baja_por = v_quien.autor
  where mp.modelo_id = p_modelo_id and mp.baja_en is null
    and not exists (select 1 from jsonb_array_elements(p_piezas) with ordinality as e(x, n)
                    where (x ->> 'articulo_id')::bigint = mp.articulo_id
                      and coalesce((x ->> 'cantidad')::smallint, 1) = mp.cantidad and n = mp.orden);
  update public.modelo_piezas_excepciones ex set baja_en = now(), baja_por = v_quien.autor
  where ex.modelo_id = p_modelo_id and ex.baja_en is null
    and (exists (select 1 from jsonb_array_elements(v_exc) y where (y ->> 'articulo_id')::bigint = ex.articulo_id and y ->> 'cobertura' = ex.cobertura)
         or not exists (select 1 from jsonb_array_elements(p_piezas) y where (y ->> 'articulo_id')::bigint = ex.articulo_id));
  insert into public.modelo_piezas_excepciones (modelo_id, articulo_id, cobertura, cubre, alta_por)
  select p_modelo_id, (y ->> 'articulo_id')::bigint, y ->> 'cobertura', (y ->> 'cubre')::boolean, v_quien.autor
  from jsonb_array_elements(v_exc) y where y ->> 'cubre' is not null;
  insert into public.modelo_piezas (modelo_id, articulo_id, cantidad, orden, cubre_total, cubre_select, alta_por)
  select p_modelo_id, q.articulo_id, q.cantidad, q.orden, c.t, c.s, v_quien.autor
  from (select (x ->> 'articulo_id')::bigint as articulo_id, coalesce((x ->> 'cantidad')::smallint, 1) as cantidad, n::smallint as orden
        from jsonb_array_elements(p_piezas) with ordinality as e(x, n)) q
  join (select k.articulo_id, bool_or(k.cubre) filter (where k.cobertura = 'TOTAL') as t, bool_or(k.cubre) filter (where k.cobertura = 'SELECT') as s
        from public.fn_coberturas_calculo(p_modelo_id, array(select (y ->> 'articulo_id')::bigint from jsonb_array_elements(p_piezas) y)) k group by 1) c
    on c.articulo_id = q.articulo_id
  where not exists (select 1 from public.modelo_piezas mp where mp.modelo_id = p_modelo_id and mp.baja_en is null and mp.articulo_id = q.articulo_id);

  -- Las copias de lo que ha cambiado de cobertura y, si ya no cubre lo mismo que cuando se revisó, la marca «revisadas» se quita. Cambiar
  -- solo la cantidad habitual o el orden no cambia las condiciones económicas: no la quita.
  v_n := public.fn_coberturas_refrescar(p_modelo_id, null, v_quien.autor);
  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', articulo_id, 'cantidad', cantidad, 'cubre_total', cubre_total,
                                               'cubre_select', cubre_select) order by orden), '[]')
    into v_despues from public.modelo_piezas where modelo_id = p_modelo_id and baja_en is null;
  perform public.fn_evento_registrar(p_clave, 'modelo_piezas_guardar', 'modelos_equipos', p_modelo_id::text,
    jsonb_build_object('antes', v_antes, 'despues', v_despues, 'excepciones', v_exc, 'revision_coberturas_anulada', v_n > 0,
                       'peticion', v_huella), p_origen, v_quien.autor);
  return p_modelo_id;
end $$;

-- ---------------------------------------------------------------------------
-- 5. La causa de cada pieza cambiada
-- ---------------------------------------------------------------------------
alter table public.trabajo_piezas
  add column causa          text not null default 'DESGASTE' check (causa in ('DESGASTE', 'CAIDA', 'TRANSPORTE', 'MAL_USO')),
  add column transporte_por text check (transporte_por in ('KING_OZONO', 'AGENCIA', 'CLIENTE')),
  add constraint trabajo_piezas_transporte check ((causa = 'TRANSPORTE') = (transporte_por is not null)),
  drop constraint trabajo_piezas_cubierta,
  -- Como antes (cubierta = sin cargo), salvo lo roto en el transporte: queda por revisar aunque esté cubierto.
  add constraint trabajo_piezas_cubierta check ((cubierta is null) = (cargo = 'PENDIENTE_COBERTURA')
    and (cubierta is null or cubierta = (cargo = 'SIN_CARGO') or (causa = 'TRANSPORTE' and cargo = 'POR_REVISAR')));
comment on column public.trabajo_piezas.causa is 'Por qué se cambió: DESGASTE, CAIDA (caída o golpe), TRANSPORTE (rotura en el transporte) o MAL_USO. Lo anotado sin decirla es DESGASTE.';
comment on column public.trabajo_piezas.transporte_por is 'Solo con causa TRANSPORTE: quién llevaba el equipo (King-Ozono, la agencia o el cliente).';

-- La misma función que en 20261220230000 con dos parámetros más, los dos con valor por defecto: los móviles sin actualizar siguen llamando
-- igual (desgaste). Lo que ya estuviera en camino con la forma anterior conserva su huella y se reconoce al reintentarlo.
drop function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text);
create function public.fn_trabajo_pieza_marcar(p_clave uuid, p_trabajo_equipo_id bigint, p_articulo_id bigint,
                                               p_cantidad integer default 1, p_autor uuid default null,
                                               p_origen text default 'MOVIL', p_causa text default 'DESGASTE', p_transporte_por text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; te public.trabajo_equipos; t public.trabajos; mp public.modelo_piezas; a public.articulos;
  v_modelo bigint; v_cubierta boolean; v_cargo text; v_id bigint; v_causa text := coalesce(p_causa, 'DESGASTE');
  v_huella text := md5((jsonb_build_array('trabajo_pieza_marcar', p_trabajo_equipo_id, p_articulo_id, p_cantidad)
                        || case when v_causa = 'DESGASTE' and p_transporte_por is null then '[]' else jsonb_build_array(v_causa, p_transporte_por) end)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_pieza_marcar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.autor is null or v_quien.rol is null then raise exception 'Hay que entrar con una cuenta'; end if;
  if p_cantidad is null or p_cantidad not between 1 and 999 then raise exception 'La cantidad tiene que estar entre 1 y 999'; end if;
  if v_causa not in ('DESGASTE', 'CAIDA', 'TRANSPORTE', 'MAL_USO') then raise exception 'Causa desconocida'; end if;
  if v_causa = 'TRANSPORTE' and coalesce(p_transporte_por, '') not in ('KING_OZONO', 'AGENCIA', 'CLIENTE') then
    raise exception 'Di quién llevaba el equipo: King-Ozono, la agencia o el cliente';
  end if;
  if v_causa <> 'TRANSPORTE' and p_transporte_por is not null then raise exception 'Quién llevaba el equipo solo se dice en una rotura en el transporte'; end if;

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
  elsif not public.fn_modelo_cobertura_vigente(v_modelo) then
    v_cubierta := null; v_cargo := 'PENDIENTE_COBERTURA';          -- coberturas del modelo sin revisar: no se sabe
  else
    select q.cubre and v_causa <> all (q.causas_fuera) into v_cubierta
      from public.fn_coberturas_calculo(v_modelo, array[p_articulo_id]) q where q.cobertura = t.cobertura;
    -- Rota en el transporte: la oficina la mira siempre (puede ser de King-Ozono o de la agencia). Nunca pasa en silencio.
    v_cargo := case when v_cubierta and v_causa <> 'TRANSPORTE' then 'SIN_CARGO' else 'POR_REVISAR' end;
  end if;

  insert into public.trabajo_piezas (trabajo_id, trabajo_equipo_id, articulo_id, modelo_pieza_id, cantidad, cobertura,
                                     cubierta, cargo, anotado_por, causa, transporte_por)
  values (t.id, te.id, p_articulo_id, mp.id, p_cantidad, t.cobertura, v_cubierta, v_cargo, v_quien.autor, v_causa, p_transporte_por)
  returning id into v_id;
  perform public.fn_evento_registrar(p_clave, 'trabajo_pieza_marcar', 'trabajo_piezas', v_id::text,
    jsonb_build_object('trabajo_id', t.id, 'trabajo_equipo_id', te.id, 'articulo_id', p_articulo_id, 'cantidad', p_cantidad,
                       'cobertura', t.cobertura, 'cubierta', v_cubierta, 'cargo', v_cargo, 'causa', v_causa, 'transporte_por', p_transporte_por,
                       'peticion', v_huella), p_origen, v_quien.autor);
  return v_id;
end $$;
comment on function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text, text, text) is
  'Anota una pieza cambiada en un equipo del trabajo, con su causa, su cobertura y su situación económica (no escribe en el pedido).';
revoke all on function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text, text, text) from public, anon;
grant execute on function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text, text, text) to authenticated;

-- La misma función que en 20261220230000 con la regla nueva y cinco columnas más al final (la app anterior no las mira).
-- causas_fuera: con qué causas la pieza NO está cubierta (para decirlo también sin conexión). causas: las que se pueden elegir;
-- «mal uso» solo se ofrece si alguna cobertura activa lo trata aparte.
drop function public.fn_trabajo_piezas_opciones(bigint);
create function public.fn_trabajo_piezas_opciones(p_trabajo_equipo_id bigint)
returns table (articulo_id bigint, codigo text, descripcion text, es_servicio boolean, cantidad_habitual smallint,
               cobertura text, cubierta boolean, anotada_id bigint, anotada_cantidad smallint, cargo text, en_escandallo boolean,
               cobertura_nombre text, causas text[], causas_fuera text[], anotada_causa text, anotada_transporte_por text)
language plpgsql stable security definer set search_path = '' as $$
declare v_quien record; te public.trabajo_equipos; t public.trabajos; v_modelo bigint; v_cob text; v_definida boolean; v_nombre text; v_causas text[];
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
  v_definida := public.fn_modelo_cobertura_vigente(v_modelo);
  select c.nombre into v_nombre from public.coberturas c where c.codigo = v_cob;
  v_causas := array['DESGASTE', 'CAIDA', 'TRANSPORTE'] || case when exists (
      select 1 from public.coberturas c where c.activa and not c.cubre_mal_uso
      union all select 1 from public.coberturas_exclusiones ce where ce.causa = 'MAL_USO' and ce.baja_en is null)
    then array['MAL_USO'] else '{}'::text[] end;
  return query
    select a.id, a.codigo, a.descripcion, coalesce(a.es_servicio, false), mp.cantidad, v_cob,
           case when v_cob is null then false                      -- sin cobertura contratada: no está cubierta
                when not v_definida then null                     -- coberturas del modelo sin revisar: no se sabe
                else coalesce(q.cubre and 'DESGASTE' <> all (q.causas_fuera), false) end,
           tp.id, tp.cantidad, tp.cargo, true, v_nombre, v_causas,
           case when v_cob is null or not v_definida then '{}'::text[] when q.cubre then q.causas_fuera else v_causas end, tp.causa, tp.transporte_por
    from public.modelo_piezas mp
    join public.articulos a on a.id = mp.articulo_id
    left join public.fn_coberturas_calculo(v_modelo) q on q.articulo_id = mp.articulo_id and q.cobertura = v_cob
    left join public.trabajo_piezas tp on tp.trabajo_equipo_id = te.id and tp.articulo_id = a.id and tp.baja_en is null
    where mp.modelo_id = v_modelo and mp.baja_en is null and not coalesce(a.es_servicio, false)
    union all
    -- Anotadas y vigentes cuya pieza ya no está en el escandallo actual: se ven con la versión con que se anotaron.
    select a.id, a.codigo, a.descripcion, coalesce(a.es_servicio, false), mpv.cantidad, tp.cobertura, tp.cubierta,
           tp.id, tp.cantidad, tp.cargo, false, c.nombre, v_causas, '{}'::text[], tp.causa, tp.transporte_por
    from public.trabajo_piezas tp
    join public.articulos a on a.id = tp.articulo_id
    join public.modelo_piezas mpv on mpv.id = tp.modelo_pieza_id
    left join public.coberturas c on c.codigo = tp.cobertura
    where tp.trabajo_equipo_id = te.id and tp.baja_en is null
      and not exists (select 1 from public.modelo_piezas mp2 where mp2.modelo_id = v_modelo and mp2.articulo_id = tp.articulo_id and mp2.baja_en is null);
end $$;
revoke all on function public.fn_trabajo_piezas_opciones(bigint) from public, anon;
grant execute on function public.fn_trabajo_piezas_opciones(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Cola del móvil: anotar y quitar piezas sin conexión
--    Mismo método que 20261223100000: se AÑADEN ramas a la definición VIGENTE, sin copiarla, y se para si no se encuentra el punto.
--    La rama de fn_movil_trabajo solo resuelve el trabajo si quien envía tiene acceso a él; si no, la negativa la da la propia función.
--    Quitar va por equipo y artículo, no por número de anotación: sin conexión, la anotación todavía no tiene número.
-- ---------------------------------------------------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_trabajo(text,jsonb)'::regprocedure);
  v_ancla text := $a$    when 'rectificar' then$a$;
  v_rama text := $a$    when 'trabajo_pieza_marcar', 'trabajo_pieza_quitar' then
      select te.trabajo_id into v_destino from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
       where te.id = (p_args ->> 'trabajo_equipo_id')::bigint
         and (auth.uid() is null or public.fn_mi_rol() in ('administracion', 'oficina')
              or (public.fn_mi_rol() = 'tecnico' and (t.tecnico_id is null or t.tecnico_id = auth.uid())));
$a$;
begin
  if position('trabajo_pieza_marcar' in v_def) > 0 then
    raise exception 'fn_movil_trabajo ya conoce trabajo_pieza_marcar: revisa el orden de las migraciones';
  end if;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception 'fn_movil_trabajo cambió: no se encuentra una sola vez la rama de «rectificar»';
  end if;
  execute replace(v_def, v_ancla, v_rama || v_ancla);
end;
$$;

do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_ancla text := E'\n    else raise exception ''Operación del móvil desconocida';
  v_rama text := $a$
    when 'trabajo_pieza_marcar' then return to_jsonb(public.fn_trabajo_pieza_marcar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'articulo_id')::bigint,coalesce((a->>'cantidad')::integer,1),p_autor,p_origen,coalesce(a->>'causa','DESGASTE'),a->>'transporte_por'));
    when 'trabajo_pieza_quitar' then return to_jsonb(public.fn_trabajo_pieza_quitar(p_clave,(select tp.id from public.trabajo_piezas tp where tp.trabajo_equipo_id=(a->>'trabajo_equipo_id')::bigint and tp.articulo_id=(a->>'articulo_id')::bigint and tp.baja_en is null),p_autor,p_origen));$a$;
begin
  if position('trabajo_pieza_marcar' in v_def) > 0 then
    raise exception 'fn_movil_ejecutar ya conoce trabajo_pieza_marcar: revisa el orden de las migraciones';
  end if;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception 'fn_movil_ejecutar cambió: no se encuentra una sola vez el final de la lista de operaciones';
  end if;
  execute replace(v_def, v_ancla, v_rama || v_ancla);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Viajes
--    Recogida = 1 de ida. Entrega = 1 de vuelta. Mantenimiento en el centro = 1 de ida y 1 de vuelta. Dos paradas del mismo trabajo en la
--    misma salida son un solo viaje. Cuenta la parada con su acción registrada desde ella o, si la hizo la oficina, resuelta como HECHA.
--    Visita fallida: hoy la app no guarda de quién fue la culpa, así que lo prudente es no contarla NUNCA sola: ni las pospuestas, ni las
--    canceladas, ni un mantenimiento «No realizado» ese día. Si había que cobrarla, la oficina lo hace a mano.
-- ---------------------------------------------------------------------------
alter table public.trabajos add column viajes_incluidos jsonb;
comment on column public.trabajos.viajes_incluidos is
  'Viajes incluidos por la cobertura al abrir el trabajo, congelados: {"ida": 1, "vuelta": 1}; nulo dentro = sin límite. Vacío: sin cobertura, o abierto antes de esto.';
-- Los trabajos que ya existen: sus viajes hechos hasta ahora no se revisan, porque nadie los contaba. Los de después, como en cualquier otro.
-- (Con el valor por defecto se rellenan sin tocar las filas ni disparar nada; luego se quita: un trabajo nuevo lo lleva vacío.)
alter table public.trabajos add column viajes_desde timestamptz default now();
alter table public.trabajos alter column viajes_desde drop default;
comment on column public.trabajos.viajes_desde is 'Trabajo anterior a los viajes: solo salen «de más» los hechos después de este momento. Vacío: todos.';
create function public.fn_trabajo_fijar_viajes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.viajes_incluidos is not null then
    new.viajes_incluidos := old.viajes_incluidos;
  else
    new.viajes_incluidos := (select jsonb_build_object('ida', c.viajes_ida, 'vuelta', c.viajes_vuelta) from public.coberturas c where c.codigo = new.cobertura);
  end if;
  return new;
end $$;
revoke all on function public.fn_trabajo_fijar_viajes() from public, anon, authenticated;
-- Se llama después de trabajos_fijar_cobertura (los disparadores van por orden alfabético): ya ve la cobertura del trabajo.
create trigger trabajos_fijar_viajes before insert or update of cobertura, viajes_incluidos on public.trabajos
  for each row execute function public.fn_trabajo_fijar_viajes();

create table public.trabajo_viajes_revisiones (
  parada_id    bigint primary key references public.paradas (id),
  trabajo_id   bigint not null references public.trabajos (id),
  revision     text not null check (revision in ('EN_PEDIDO', 'NO_SE_COBRA')),
  nota         text,
  revisada_en  timestamptz not null default now(),
  revisada_por uuid not null references public.usuarios (id),
  constraint trabajo_viajes_revisiones_nota check (revision <> 'NO_SE_COBRA' or coalesce(btrim(nota), '') <> '')
);
comment on table public.trabajo_viajes_revisiones is 'Qué hizo la oficina con un viaje que pasa de los incluidos: ya está en el pedido o no se cobra (con motivo).';
create index trabajo_viajes_revisiones_trabajo_idx on public.trabajo_viajes_revisiones (trabajo_id);
create index trabajo_viajes_revisiones_por_idx on public.trabajo_viajes_revisiones (revisada_por);
alter table public.trabajo_viajes_revisiones enable row level security;
revoke all on public.trabajo_viajes_revisiones from public, anon, authenticated;
grant select on public.trabajo_viajes_revisiones to authenticated;
create policy oficina_lee on public.trabajo_viajes_revisiones for select to authenticated using ((select public.fn_es_oficina()));

create index eventos_parada_idx on public.eventos ((datos ->> 'parada_id')) where datos ? 'parada_id';

create view public.v_viajes_trabajo with (security_invoker = true) as
  with registradas as (          -- paradas con su acción registrada desde ellas (el móvil dice en qué parada se hizo) y cuándo
    select p.id, p.trabajo_id, p.accion, h.hecha_en from public.paradas p
    cross join lateral (
      select min(e.ocurrido_en) as hecha_en from public.eventos e where e.datos ? 'parada_id' and e.datos ->> 'parada_id' = p.id::text
        and e.tipo = any (case p.accion when 'RECOGIDA' then array['trabajo_recoger'] when 'ENTREGA' then array['trabajo_entregar']
                                        else array['trabajo_registrar_resultado', 'trabajo_equipo_terminar'] end)) h
    where p.trabajo_id is not null and h.hecha_en is not null
  ),
  hechas as (
    select p.id as parada_id, p.trabajo_id, p.plan_id, p.accion, p.salida_id, s.fecha, t.estado as trabajo_estado, t.cobertura, c.nombre as cobertura_nombre,
           coalesce(t.viajes_incluidos, jsonb_build_object('ida', c.viajes_ida, 'vuelta', c.viajes_vuelta)) as incluidos,
           -- Hecha antes de que se contaran los viajes. Resuelta por la oficina: cuenta el día de la salida, que es cuando se fue.
           coalesce(coalesce((select r.hecha_en from registradas r where r.id = p.id), s.fecha::timestamp at time zone 'Europe/Madrid') <= t.viajes_desde, false) as previa
    from public.paradas p
    join public.salidas s on s.id = p.salida_id and s.estado <> 'ANULADA'
    join public.trabajos t on t.id = p.trabajo_id and t.estado <> 'ANULADO'
    join public.coberturas c on c.codigo = t.cobertura
    where p.accion in ('RECOGIDA', 'ENTREGA', 'MANTENIMIENTO_CENTRO')
      and p.cancelada_en is null and p.confirmacion <> 'APLAZADA'
      and (exists (select 1 from registradas r where r.id = p.id)
           -- Resuelta sin registro propio (lo hizo la oficina): una sola por acción, y ninguna si consta que se hizo desde otra parada.
           or (p.resuelta_como = 'HECHA'
               and not exists (select 1 from registradas r where r.trabajo_id = p.trabajo_id and r.accion = p.accion)
               and not exists (select 1 from public.paradas o where o.trabajo_id = p.trabajo_id and o.accion = p.accion and o.resuelta_como = 'HECHA' and o.id < p.id)))
      and not (p.accion = 'MANTENIMIENTO_CENTRO'
               and exists (select 1 from public.servicios sv where sv.trabajo_id = t.id and sv.resultado = 'NO REALIZADO' and sv.fecha = s.fecha and not sv.anulado))
  ),
  sentidos as (
    select h.*, h.accion <> 'ENTREGA' and row_number() over (partition by h.trabajo_id, h.salida_id, h.accion <> 'ENTREGA' order by h.parada_id) = 1 as ida,
           h.accion <> 'RECOGIDA' and row_number() over (partition by h.trabajo_id, h.salida_id, h.accion <> 'RECOGIDA' order by h.parada_id) = 1 as vuelta
    from hechas h
  ),
  cuenta as (
    select x.*, (x.incluidos ->> 'ida')::int as idas_incluidas, (x.incluidos ->> 'vuelta')::int as vueltas_incluidas,
           count(*) filter (where x.ida) over w as idas, count(*) filter (where x.vuelta) over w as vueltas
    from sentidos x window w as (partition by x.trabajo_id order by x.fecha, x.parada_id rows unbounded preceding)
  )
  select q.parada_id, q.trabajo_id, q.plan_id, q.accion, q.fecha, q.trabajo_estado, q.cobertura, q.cobertura_nombre,
         q.idas::integer, q.vueltas::integer, q.idas_incluidas, q.vueltas_incluidas,
         coalesce(q.ida and q.idas > q.idas_incluidas, false) and not q.previa as ida_de_mas, coalesce(q.vuelta and q.vueltas > q.vueltas_incluidas, false) and not q.previa as vuelta_de_mas,
         coalesce((q.ida and q.idas > q.idas_incluidas) or (q.vuelta and q.vueltas > q.vueltas_incluidas), false) and not q.previa as de_mas,
         r.revision, r.nota
  from cuenta q left join public.trabajo_viajes_revisiones r on r.parada_id = q.parada_id;
comment on view public.v_viajes_trabajo is
  'Viajes hechos en cada trabajo con cobertura, frente a los que incluye. de_mas: pasa de lo incluido y lo revisa la oficina. Nada se cobra solo.';
revoke all on public.v_viajes_trabajo from public, anon, authenticated;
grant select on public.v_viajes_trabajo to authenticated;

create function public.fn_viaje_revisar(p_clave uuid, p_parada_id bigint, p_revision text, p_nota text default null,
                                        p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v record; v_nota text := nullif(btrim(p_nota), '');
  v_huella text := md5(jsonb_build_array('viaje_revisar', p_parada_id, p_revision, v_nota)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'viaje_revisar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then raise exception 'Solo oficina y administración revisan los cargos'; end if;
  if p_revision is null or p_revision not in ('EN_PEDIDO', 'NO_SE_COBRA') then raise exception 'Revisión desconocida'; end if;
  if p_revision = 'NO_SE_COBRA' and v_nota is null then raise exception 'Explica por qué no se cobra'; end if;
  perform 1 from public.paradas where id = p_parada_id for update;
  select * into v from public.v_viajes_trabajo x where x.parada_id = p_parada_id;
  if not found or not v.de_mas then raise exception 'Ese viaje no pasa de los incluidos: no hay cargo que revisar'; end if;
  if v.revision is not null then raise exception 'Ese viaje ya está revisado'; end if;
  if p_revision = 'EN_PEDIDO' and v_nota is null and v.trabajo_estado <> 'ABIERTO' then
    raise exception 'El trabajo ya está cerrado: indica la referencia del pedido de Líder en el que has pasado el cargo';
  end if;
  insert into public.trabajo_viajes_revisiones (parada_id, trabajo_id, revision, nota, revisada_por) values (p_parada_id, v.trabajo_id, p_revision, v_nota, v_quien.autor);
  perform public.fn_evento_registrar(p_clave, 'viaje_revisar', 'paradas', p_parada_id::text,
    jsonb_build_object('trabajo_id', v.trabajo_id, 'revision', p_revision, 'nota', v_nota, 'peticion', v_huella), p_origen, v_quien.autor);
  return p_parada_id;
end $$;
revoke all on function public.fn_viaje_revisar(uuid, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_viaje_revisar(uuid, bigint, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Arreglo de #641 (P2 de R-105): si una familia cambia de nombre justo mientras otro guarda un artículo suyo, el artículo podía quedarse
-- con el nombre antiguo. Quien guarda o importa artículos toma primero la tabla de familias en modo compartido, y quien cambia una familia
-- ya la toma en exclusiva antes de tocar nada: van uno detrás de otro y ninguno espera teniendo algo que el otro necesita. Varios pueden
-- guardar artículos a la vez. Lo demás de las dos funciones es igual.
-- ---------------------------------------------------------------------------
do $$
declare
  f regprocedure; v_def text;
  v_antes constant text := E'\n  select * into v_quien from public.fn_autor_rol(p_autor);';
  v_cerrojo constant text := E'\n  lock table public.familias_articulos in share mode;   -- antes que ningún artículo';
begin
  foreach f in array array['public.fn_articulo_guardar(uuid,jsonb,uuid,text)', 'public.fn_articulos_importar(uuid,jsonb,uuid,text,boolean)']::regprocedure[] loop
    v_def := pg_get_functiondef(f);
    if strpos(v_def, v_cerrojo) > 0 then continue; end if;
    if length(v_def) - length(replace(v_def, v_antes, '')) <> length(v_antes) then raise exception '% cambió: no se encuentra una sola vez dónde poner el cerrojo', f; end if;
    execute replace(v_def, v_antes, v_cerrojo || v_antes);
  end loop;
end $$;
