-- Vuelta atrás de 20261224130000_coberturas.sql (coberturas con parámetros, causa de las piezas y viajes, 24/12/2026).
--
-- SE NIEGA a correr, y dice por qué, si hay datos que la versión anterior entendería mal:
--   · planes, trabajos o piezas con una cobertura que no sea TOTAL ni SELECT (la app anterior no las conoce);
--   · piezas rotas en el transporte que la oficina todavía no ha revisado (la app anterior las enseñaría como un cargo al cliente).
-- Una pieza marcada como mal uso sigue «por revisar», pero la app anterior no enseña la causa: queda en el respaldo.
-- Los modelos conservan lo que cubría cada cobertura en cada pieza (era una copia de lectura y vuelve a ser el dato), y si estaban revisados.
-- Antes de quitar nada COPIA los parámetros, las familias, las exclusiones, las excepciones, la familia de cada modelo, la causa de cada
-- pieza y las revisiones de viajes a tablas de respaldo sin permisos para la app; se crean una vez y CADA vuelta añade lo suyo.
-- No toca los eventos. Los viajes dejan de verse. Las piezas ya anotadas conservan su cargo y su revisión.
-- Al reaplicar, los parámetros y las familias NO vuelven solos (están en el respaldo): las marcas de los modelos quedan como puestas a mano.
-- ANTES de correrla: que los móviles hayan enviado lo pendiente. Una pieza anotada en la cola después de la vuelta se rechaza (se ve en el móvil).
-- ORDEN: primero la vuelta de 20261224150000 (check), después la de 20261224140000 (tarifa) y al final esta. Con alguna de las dos aplicada
-- no debe correrse; con el check, se para sin cambiar nada.
-- Al reaplicar, los viajes hechos hasta ese momento cuentan como anteriores y no salen como cargo por revisar.
-- Se ejecuta entera en una sola transacción (psql -1 -v ON_ERROR_STOP=1), para que al negarse no quede nada a medias. Ensayo: supabase/vueltas/ensayo_vuelta_20261224130000.sql.
lock table public.planes, public.trabajos, public.trabajo_piezas, public.coberturas in share row exclusive mode;
do $$
declare v text;
begin
  select string_agg(n || ' ' || q, ', ') into v from (
    select count(*) n, 'planes' q from public.planes where cobertura not in ('TOTAL', 'SELECT')
    union all select count(*), 'trabajos' from public.trabajos where cobertura not in ('TOTAL', 'SELECT')
    union all select count(*), 'piezas anotadas' from public.trabajo_piezas where cobertura not in ('TOTAL', 'SELECT')) z where n > 0;
  if v is not null then raise exception 'No se puede volver atrás: hay % con una cobertura nueva', v; end if;
  select count(*)::text into v from public.trabajo_piezas where causa = 'TRANSPORTE' and baja_en is null and revision is null;
  if v <> '0' then raise exception 'No se puede volver atrás: hay % piezas rotas en el transporte sin revisar. Revísalas antes en «Cargos por revisar»', v; end if;
end $$;

-- Respaldo.
create table if not exists public.respaldo_vuelta_24130000 (copiado_en timestamptz not null default clock_timestamp(), que text not null, fila jsonb not null);
alter table public.respaldo_vuelta_24130000 enable row level security;
revoke all on public.respaldo_vuelta_24130000 from public, anon, authenticated;
insert into public.respaldo_vuelta_24130000 (que, fila)
  select 'coberturas', to_jsonb(x) from public.coberturas x
  union all select 'coberturas_familias', to_jsonb(x) from public.coberturas_familias x
  union all select 'coberturas_exclusiones', to_jsonb(x) from public.coberturas_exclusiones x
  union all select 'modelo_piezas_excepciones', to_jsonb(x) from public.modelo_piezas_excepciones x
  union all select 'trabajo_viajes_revisiones', to_jsonb(x) from public.trabajo_viajes_revisiones x
  union all select 'modelos_equipos', jsonb_build_object('id', x.id, 'familia_id', x.familia_id) from public.modelos_equipos x where x.familia_id is not null
  union all select 'trabajos', jsonb_build_object('id', x.id, 'viajes_incluidos', x.viajes_incluidos) from public.trabajos x where x.viajes_incluidos is not null
  union all select 'trabajo_piezas', jsonb_build_object('id', x.id, 'causa', x.causa, 'transporte_por', x.transporte_por, 'cubierta', x.cubierta)
              from public.trabajo_piezas x where x.causa <> 'DESGASTE';

-- La cola del móvil: se quitan solo las ramas añadidas, de la definición vigente.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_trabajo(text,jsonb)'::regprocedure); v_i int; v_f int;
begin
  v_i := position($a$    when 'trabajo_pieza_marcar', 'trabajo_pieza_quitar' then$a$ in v_def);
  v_f := position($a$    when 'rectificar' then$a$ in v_def);
  if v_i = 0 or v_f <= v_i then raise exception 'fn_movil_trabajo cambió: no se encuentra la rama de las piezas'; end if;
  execute left(v_def, v_i - 1) || substr(v_def, v_f);
  v_def := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  if v_def !~ E'\n    when ''trabajo_pieza_marcar'' then return [^\n]*\n    when ''trabajo_pieza_quitar'' then return [^\n]*' then
    raise exception 'fn_movil_ejecutar cambió: no se encuentran las ramas de las piezas';
  end if;
  execute regexp_replace(v_def, E'\n    when ''trabajo_pieza_marcar'' then return [^\n]*\n    when ''trabajo_pieza_quitar'' then return [^\n]*', '');
end $$;

-- Guardar e importar artículos, como en 20261224110000: sin el cerrojo de las familias.
do $$
declare f regprocedure; v_cerrojo constant text := E'\n  lock table public.familias_articulos in share mode;   -- antes que ningún artículo';
begin
  foreach f in array array['public.fn_articulo_guardar(uuid,jsonb,uuid,text)', 'public.fn_articulos_importar(uuid,jsonb,uuid,text,boolean)']::regprocedure[] loop
    execute replace(pg_get_functiondef(f), v_cerrojo, '');
  end loop;
end $$;

-- Viajes.
drop function public.fn_viaje_revisar(uuid, bigint, text, text, uuid, text);
drop view public.v_viajes_trabajo;
drop index public.eventos_parada_idx;
drop table public.trabajo_viajes_revisiones;
drop trigger trabajos_fijar_viajes on public.trabajos;
drop function public.fn_trabajo_fijar_viajes();
alter table public.trabajos drop column viajes_incluidos, drop column viajes_desde;

-- Piezas: vuelven las funciones de 20261220230000 (iguales). Una pieza rota en el transporte y cubierta pasa a «no cubierta»: ya está revisada.
drop function public.fn_trabajo_pieza_marcar(uuid, bigint, bigint, integer, uuid, text, text, text);
drop function public.fn_trabajo_piezas_opciones(bigint);
alter table public.trabajo_piezas drop constraint trabajo_piezas_cubierta;
update public.trabajo_piezas set cubierta = false where causa = 'TRANSPORTE' and cubierta;
alter table public.trabajo_piezas drop constraint trabajo_piezas_transporte, drop column causa, drop column transporte_por,
  add constraint trabajo_piezas_cubierta check ((cubierta is null) = (cargo = 'PENDIENTE_COBERTURA')
                                                and (cubierta is null or cubierta = (cargo = 'SIN_CARGO')));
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

-- Modelos: un modelo marcado como revisado que ya no cubra lo mismo pierde la marca antes de quitar la huella que lo dice.
update public.modelos_equipos me set cobertura_definida_en = null, cobertura_definida_por = null
 where me.cobertura_definida_en is not null and not public.fn_modelo_cobertura_vigente(me.id);
drop trigger articulos_coberturas on public.articulos;
drop trigger familias_articulos_coberturas on public.familias_articulos;
drop trigger modelos_equipos_cobertura_sellar on public.modelos_equipos;
drop function public.fn_coberturas_al_cambiar_familia();
drop function public.fn_modelo_familia_guardar(uuid, bigint, bigint, uuid, text);
drop function public.fn_modelo_coberturas(bigint, bigint[]);
drop function public.fn_cobertura_guardar(uuid, jsonb, uuid, text);
drop function public.fn_cobertura_json(text);
drop function public.fn_coberturas_refrescar(bigint, text, uuid);
drop function public.fn_modelo_cobertura_sellar();
drop function public.fn_modelo_cobertura_vigente(bigint);
drop function public.fn_modelo_cobertura_huella(bigint);
drop function public.fn_coberturas_calculo(bigint, bigint[]);
drop table public.modelo_piezas_excepciones;
alter table public.modelos_equipos drop column familia_id, drop column cobertura_huella;
comment on column public.modelo_piezas.cubre_total is 'La pieza o trabajo entra en la Cobertura TOTAL de este modelo.';
comment on column public.modelo_piezas.cubre_select is 'La pieza o trabajo entra en la Cobertura SELECT de este modelo.';

-- Coberturas: quedan las dos de siempre, con su nombre y su orden.
drop trigger planes_cobertura_activa on public.planes;
drop trigger planes_cobertura_activa_alta on public.planes;
drop function public.fn_plan_cobertura_activa();
drop view public.v_coberturas;
drop table public.coberturas_exclusiones;
drop table public.coberturas_familias;
delete from public.coberturas where codigo not in ('TOTAL', 'SELECT');      -- sin usar en ningún sitio, y copiadas en el respaldo
update public.coberturas set nombre = 'Cobertura ' || codigo, orden = case codigo when 'TOTAL' then 1 else 2 end where codigo in ('TOTAL', 'SELECT');
alter table public.coberturas drop column explicacion, drop column activa, drop column viajes_ida, drop column viajes_vuelta, drop column alcance,
  drop column cubre_mal_uso, drop column creado_en, drop column creado_por, drop column actualizado_en, add constraint coberturas_orden_key unique (orden);
comment on table public.coberturas is 'Modalidades de cobertura de un plan: Cobertura TOTAL y Cobertura SELECT.';
comment on column public.coberturas.codigo is null;
