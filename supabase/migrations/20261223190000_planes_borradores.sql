-- SAT-KO · Planes SAT: borrador de cambios de fecha que autoriza administración (decisión de administración del
-- 23/12/2026, 18:58: «el programa debe mostrar un borrador y yo autorizar a moverlos de fecha […] no quiero que lo
-- cambie automáticamente sin mi autorización»). Repositorio público: sin datos.
--
-- QUÉ HACE, EN LLANO
--   Los cambios de fecha de visita (planes.fecha_programada) se apuntan en un BORRADOR con nombre. Mientras el borrador
--   está abierto no cambia NINGÚN plan: ni la fecha, ni el estado, ni nada que vea el técnico. Cuando administración lo
--   autoriza se mueven, todos a la vez o ninguno, los planes marcados.
--
--   planes_borradores         un borrador: nombre, estado (BORRADOR, AUTORIZADO, DESHECHO, DESCARTADO), quién y cuándo.
--   planes_borradores_filas   un plan dentro de un borrador: lo que tenía al añadirlo, la fecha propuesta, por qué, si está
--                             marcado para autorizar y, al final, qué pasó con él.
--   v_planes_borradores        lista e historial, con los nombres y los recuentos.
--   v_planes_borradores_filas  la revisión: cada fila con sus avisos y con lo que ha cambiado desde que se añadió. Es la
--                              ÚNICA comprobación: la usan la pantalla, la autorización y el deshacer.
--
--   fn_planes_borrador_crear / _anadir / _filas_cambiar / _filas_quitar   preparar: administración y oficina
--   fn_planes_borrador_descartar   administración cualquiera; oficina, solo los que creó ella
--   fn_planes_borrador_autorizar   SOLO administración
--   fn_planes_borrador_deshacer    SOLO administración
--
-- LO QUE NO CAMBIA
--   · El vencimiento, el estado, la prioridad y el margen salen de fn_vencimientos; aquí solo se comparan fechas.
--   · Autorizar y deshacer escriben con fn_dato_editar (la misma escritura y el mismo evento «dato_editar» que mover un
--     plan a mano, con su comprobación del valor anterior). La función no se toca.
--
-- SEGURIDADES
--   · Se autoriza lo que se ha visto: la pantalla manda plan, fecha de antes y fecha propuesta de cada fila marcada, y si
--     no coincide con el borrador (alguien lo cambió mientras tanto) no se mueve nada.
--   · Si una fila marcada cambió desde que se añadió (fecha, vencimiento o situación del plan, baja) o su fecha propuesta
--     ya ha pasado, no se mueve nada y se dice qué planes son.
--   · Un reintento con la misma clave devuelve lo mismo sin repetir nada.
--   · Deshacer devuelve la fecha anterior solo a lo que nadie ha tocado después; el resto se deja y se dice por qué.
--   · Nada se borra: quitar una fila la marca como quitada. pg_safeupdate: todo UPDATE lleva WHERE.
-- Integrar NO aplica nada: aplicarla requiere el «aprobado» expreso de administración.
-- Vuelta atrás: supabase/vueltas/vuelta_20261223190000_planes_borradores.sql (ensayo: ensayo_vuelta_20261223190000.sql).

-- ---------------------------------------------------------------------------- Tablas
create table public.planes_borradores (
  id              bigint generated always as identity primary key,
  nombre          text not null check (length(btrim(nombre)) between 3 and 80),
  estado          text not null default 'BORRADOR' check (estado in ('BORRADOR', 'AUTORIZADO', 'DESHECHO', 'DESCARTADO')),
  creado_por      uuid references public.usuarios (id),
  creado_en       timestamptz not null default now(),
  autorizado_por  uuid references public.usuarios (id),
  autorizado_en   timestamptz,
  deshecho_por    uuid references public.usuarios (id),
  deshecho_en     timestamptz,
  descartado_por  uuid references public.usuarios (id),
  descartado_en   timestamptz,
  constraint planes_borradores_estado_coherente check (
    (estado in ('AUTORIZADO', 'DESHECHO')) = (autorizado_en is not null)
    and (estado = 'DESHECHO') = (deshecho_en is not null)
    and (estado = 'DESCARTADO') = (descartado_en is not null))
);
create index planes_borradores_creado_por_idx on public.planes_borradores (creado_por);
create index planes_borradores_autorizado_por_idx on public.planes_borradores (autorizado_por);
create index planes_borradores_deshecho_por_idx on public.planes_borradores (deshecho_por);
create index planes_borradores_descartado_por_idx on public.planes_borradores (descartado_por);
comment on table public.planes_borradores is
  'Borradores de cambios de fecha de visita de los planes. Solo se escriben con las funciones fn_planes_borrador_*; ningún plan cambia hasta que administración autoriza.';

create table public.planes_borradores_filas (
  id                   bigint generated always as identity primary key,
  borrador_id          bigint not null references public.planes_borradores (id),
  plan_id              text not null references public.planes (id),
  -- Lo que tenía el plan al añadirlo: con esto se sabe si ha cambiado después.
  fecha_anterior       date,
  vencimiento_anterior date,
  situacion_anterior   text not null,
  fecha_partida        date,          -- la fecha que enseñaba la agenda: la programada si seguía pendiente; si no, el vencimiento
  fecha_propuesta      date not null,
  origen               text not null default 'MANUAL' check (origen in ('MANUAL', 'PROPUESTA')),
  motivo               text check (length(motivo) <= 500),
  marcada              boolean not null default true,
  creado_por           uuid references public.usuarios (id),
  creado_en            timestamptz not null default now(),
  quitada_por          uuid references public.usuarios (id),
  quitada_en           timestamptz,
  -- Al autorizar y al deshacer.
  resultado            text check (resultado in ('MOVIDA', 'NO_AUTORIZADA', 'DEVUELTA', 'NO_DEVUELTA')),
  resultado_motivo     text,
  evento_id            bigint references public.eventos (id),   -- el «dato_editar» con el que se movió
  constraint planes_borradores_filas_una_por_plan unique (borrador_id, plan_id),
  constraint planes_borradores_filas_cambia check (fecha_propuesta is distinct from fecha_anterior),
  constraint planes_borradores_filas_fecha_creible check (fecha_propuesta <= date '2099-12-31')
);
create index planes_borradores_filas_plan_idx on public.planes_borradores_filas (plan_id);
create index planes_borradores_filas_creado_por_idx on public.planes_borradores_filas (creado_por);
create index planes_borradores_filas_quitada_por_idx on public.planes_borradores_filas (quitada_por);
create index planes_borradores_filas_evento_idx on public.planes_borradores_filas (evento_id);
comment on table public.planes_borradores_filas is
  'Un plan dentro de un borrador de fechas: lo que tenía al añadirlo, la fecha propuesta y qué pasó con él.';

-- Solo lectura y solo para la oficina (administración y oficina). El técnico no ve nada: no hay política para él.
alter table public.planes_borradores enable row level security;
alter table public.planes_borradores_filas enable row level security;
create policy oficina_lee on public.planes_borradores for select to authenticated using ((select public.fn_es_oficina()));
create policy oficina_lee on public.planes_borradores_filas for select to authenticated using ((select public.fn_es_oficina()));
revoke all on public.planes_borradores, public.planes_borradores_filas from public, anon, authenticated;
grant select on public.planes_borradores, public.planes_borradores_filas to authenticated;

-- ---------------------------------------------------------------------------- Lista e historial
create view public.v_planes_borradores
with (security_invoker = true)
as
  select b.id, b.nombre, b.estado,
         b.creado_por, uc.nombre as creado_por_nombre, b.creado_en,
         ua.nombre as autorizado_por_nombre, b.autorizado_en,
         ud.nombre as deshecho_por_nombre, b.deshecho_en,
         ux.nombre as descartado_por_nombre, b.descartado_en,
         n.planes, n.marcados, n.movidos, n.devueltos, n.no_devueltos, n.primera_fecha, n.ultima_fecha
  from public.planes_borradores b
  left join public.usuarios uc on uc.id = b.creado_por
  left join public.usuarios ua on ua.id = b.autorizado_por
  left join public.usuarios ud on ud.id = b.deshecho_por
  left join public.usuarios ux on ux.id = b.descartado_por
  cross join lateral (
    select count(*)::integer as planes,
           (count(*) filter (where f.marcada))::integer as marcados,
           (count(*) filter (where f.resultado in ('MOVIDA', 'DEVUELTA', 'NO_DEVUELTA')))::integer as movidos,
           (count(*) filter (where f.resultado = 'DEVUELTA'))::integer as devueltos,
           (count(*) filter (where f.resultado = 'NO_DEVUELTA'))::integer as no_devueltos,
           min(f.fecha_propuesta) as primera_fecha, max(f.fecha_propuesta) as ultima_fecha
    from public.planes_borradores_filas f
    where f.borrador_id = b.id and f.quitada_en is null
  ) n;
comment on view public.v_planes_borradores is 'Borradores de fechas de los planes: lista e historial, con quién y cuándo.';
revoke all on public.v_planes_borradores from public, anon, authenticated;
grant select on public.v_planes_borradores to authenticated;

-- ---------------------------------------------------------------------------- La revisión, fila a fila
create view public.v_planes_borradores_filas
with (security_invoker = true)
as
  with hoy as (select (now() at time zone 'Europe/Madrid')::date as dia)
  select f.id, f.borrador_id, b.estado as borrador_estado, f.plan_id,
         cl.nombre as cliente, p.centro_id, ce.nombre as centro, ce.poblacion,
         ce.zona_codigo, z.nombre as zona_nombre, ce.zona_estado,
         ve.vencimiento, v.margen_dias, v.estado as plan_estado,
         f.fecha_anterior, f.fecha_partida, f.fecha_propuesta, p.fecha_programada as fecha_actual,
         (f.fecha_propuesta - f.fecha_partida) as desplazamiento,
         f.origen, f.motivo, f.marcada, f.resultado, f.resultado_motivo,
         -- Avisos: no impiden autorizar, administración decide.
         coalesce(abs(f.fecha_propuesta - ve.vencimiento) > v.margen_dias, false) as fuera_de_margen,
         coalesce(f.fecha_propuesta > ve.vencimiento, false) as pasa_del_vencimiento,
         coalesce(tr.ids, '{}'::bigint[]) as trabajos_abiertos,
         coalesce(pa.salidas, '[]'::jsonb) as salidas,
         coalesce(pa.confirmada, false) as visita_confirmada,
         (ce.zona_codigo is null) as sin_zona,
         (ce.zona_codigo is not null and coalesce(ce.zona_estado in ('PROPUESTA', 'REVISAR'), false)) as zona_por_confirmar,
         (v.nivel_periodicidad = 'SIN CONFIRMAR' or v.periodicidad_origen = 'POR DEFECTO (12)') as periodicidad_sin_confirmar,
         coalesce(ob.nombres, '{}'::text[]) as otros_borradores,
         -- Lo que SÍ impide autorizar la fila: algo cambió desde que se añadió, o la fecha propuesta ya pasó.
         case when b.estado = 'BORRADOR' then array_remove(array[
           case when p.fecha_programada is distinct from f.fecha_anterior then 'FECHA' end,
           case when v.vencimiento is distinct from f.vencimiento_anterior then 'VENCIMIENTO' end,
           case when p.situacion is distinct from f.situacion_anterior then 'SITUACION' end,
           case when not v.activo_efectivo then 'BAJA' end], null)
           else '{}'::text[] end as cambios,
         (b.estado = 'BORRADOR' and f.fecha_propuesta < hoy.dia) as fecha_pasada,
         -- Lote autorizado: por qué no se le puede devolver la fecha anterior (nulo: sí se puede).
         case when b.estado = 'AUTORIZADO' and f.resultado = 'MOVIDA' then
           case
             when p.fecha_programada is distinct from f.fecha_propuesta
               or exists (select 1 from public.eventos e
                           where e.tabla = 'planes' and e.registro_id = f.plan_id and e.tipo = 'dato_editar'
                             and e.id > f.evento_id and e.datos -> 'campos' ? 'fecha_programada') then 'FECHA'
             when exists (select 1 from public.servicios s
                           where s.plan_id = f.plan_id and not s.anulado and s.creado_en > b.autorizado_en) then 'RESULTADO'
             when not v.activo_efectivo then 'BAJA'
           end
         end as no_se_devuelve
  from public.planes_borradores_filas f
  cross join hoy
  join public.planes_borradores b on b.id = f.borrador_id
  join public.planes p on p.id = f.plan_id
  join public.centros ce on ce.id = p.centro_id
  join public.clientes cl on cl.id = ce.cliente_id
  left join public.zonas z on z.codigo = ce.zona_codigo
  join public.fn_vencimientos((now() at time zone 'Europe/Madrid')::date) v on v.plan_id = f.plan_id
  -- El vencimiento de hoy mientras se prepara; en el historial, el que había al decidir.
  cross join lateral (select case when b.estado = 'BORRADOR' then v.vencimiento else f.vencimiento_anterior end as vencimiento) ve
  left join lateral (
    select array_agg(t.id order by t.id) as ids
    from public.trabajos t where t.plan_id = f.plan_id and t.estado = 'ABIERTO'
  ) tr on true
  left join lateral (
    -- Visitas del plan que siguen vivas en una salida sin cerrar.
    select jsonb_agg(jsonb_build_object('salida_id', s.id, 'fecha', s.fecha, 'estado', s.estado,
                                        'confirmacion', pr.confirmacion) order by s.fecha, pr.id) as salidas,
           bool_or(pr.confirmacion = 'CONFIRMADA') as confirmada
    from public.paradas pr
    join public.salidas s on s.id = pr.salida_id
    where pr.plan_id = f.plan_id and s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO')
      and pr.cancelada_en is null and pr.resuelta_en is null and pr.confirmacion <> 'APLAZADA'
  ) pa on true
  left join lateral (
    select array_agg(b2.nombre order by b2.id) as nombres
    from public.planes_borradores_filas f2
    join public.planes_borradores b2 on b2.id = f2.borrador_id
    where f2.plan_id = f.plan_id and f2.borrador_id <> f.borrador_id and f2.quitada_en is null and b2.estado = 'BORRADOR'
  ) ob on true
  where f.quitada_en is null;
comment on view public.v_planes_borradores_filas is
  'Revisión de un borrador de fechas: cada plan con su fecha actual y propuesta, los avisos y lo que ha cambiado desde que se añadió.';
revoke all on public.v_planes_borradores_filas from public, anon, authenticated;
grant select on public.v_planes_borradores_filas to authenticated;

-- ---------------------------------------------------------------------------- Ayudas internas
-- Clave, reintentos en fila, quién es y si puede. p_solo_admin: autorizar y deshacer.
create function public.fn_planes_borrador_quien(p_clave uuid, p_autor uuid, p_solo_admin boolean, out autor uuid, out rol text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  -- Dos envíos a la vez con la misma clave: de uno en uno (como 20261215130000_cerrojo_por_clave.sql).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sat-ko:' || p_clave::text, 0));
  select q.autor, q.rol into autor, rol from public.fn_autor_rol(p_autor) q;
  if p_solo_admin and rol is distinct from 'administracion' then
    raise exception 'Solo administración autoriza o deshace los cambios de fecha de los planes';
  end if;
  if rol is null or rol not in ('administracion', 'oficina') then
    raise exception 'Solo administración y oficina preparan borradores de fechas';
  end if;
end $$;
revoke all on function public.fn_planes_borrador_quien(uuid, uuid, boolean) from public, anon, authenticated;

-- Bloquea un borrador que sigue abierto.
create function public.fn_planes_borrador_abierto(p_borrador_id bigint)
returns public.planes_borradores
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.planes_borradores;
begin
  select * into v from public.planes_borradores b where b.id = p_borrador_id for update;
  if not found then raise exception 'El borrador % no existe', p_borrador_id; end if;
  if v.estado <> 'BORRADOR' then
    raise exception 'El borrador «%» ya está %: no se puede cambiar', v.nombre, lower(v.estado);
  end if;
  return v;
end $$;
revoke all on function public.fn_planes_borrador_abierto(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------- Preparar
create function public.fn_planes_borrador_crear(
  p_clave uuid, p_nombre text, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien  record;
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_huella text := md5(jsonb_build_array('planes_borrador_crear', v_nombre)::text);
  v_prev   text;
  v_id     bigint;
begin
  select * into v_quien from public.fn_planes_borrador_quien(p_clave, p_autor, false);
  v_prev := public.fn_dato_reintento(p_clave, 'planes_borrador_crear', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  if length(v_nombre) not between 3 and 80 then
    raise exception 'Ponle un nombre al borrador (entre 3 y 80 letras)';
  end if;
  insert into public.planes_borradores (nombre, creado_por) values (v_nombre, v_quien.autor) returning id into v_id;
  perform public.fn_evento_registrar(p_clave, 'planes_borrador_crear', 'planes_borradores', v_id::text,
    jsonb_build_object('nombre', v_nombre, 'peticion', v_huella), p_origen, v_quien.autor);
  return v_id;
end $$;

-- p_filas: [{"plan_id": "9001-01-01", "antes": null | "aaaa-mm-dd", "fecha": "aaaa-mm-dd", "origen": "MANUAL", "motivo": null}]
-- «antes» es la fecha programada que veía quien lo añade: si ya no es esa, no se añade nada. Un plan que ya estaba en el
-- borrador cambia su propuesta y se vuelve a tomar como está ahora.
create function public.fn_planes_borrador_anadir(
  p_clave uuid, p_borrador_id bigint, p_filas jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien  record;
  v_huella text := md5(jsonb_build_array('planes_borrador_anadir', p_borrador_id, p_filas)::text);
  v_hoy    date := (now() at time zone 'Europe/Madrid')::date;
  v_mal    text;
  v_n      integer;
  v_planes text[];
begin
  select * into v_quien from public.fn_planes_borrador_quien(p_clave, p_autor, false);
  if jsonb_typeof(p_filas) is distinct from 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'No hay ningún plan que añadir';
  end if;
  if public.fn_dato_reintento(p_clave, 'planes_borrador_anadir', v_huella) is not null then
    return jsonb_array_length(p_filas);
  end if;
  perform public.fn_planes_borrador_abierto(p_borrador_id);

  select array_agg(e ->> 'plan_id' order by e ->> 'plan_id'), count(*) into v_planes, v_n from jsonb_array_elements(p_filas) e;
  if exists (select 1 from jsonb_array_elements(p_filas) e
              where not (e ? 'antes') or coalesce(e ->> 'plan_id', '') = '' or coalesce(e ->> 'fecha', '') = '') then
    raise exception 'A cada plan le hace falta su código, la fecha que tenía y la fecha propuesta';
  end if;
  if (select count(distinct x) from unnest(v_planes) x) <> v_n then
    raise exception 'Hay un plan repetido en la lista';
  end if;

  select string_agg(x, ', ') into v_mal from unnest(v_planes) x where not exists (select 1 from public.planes p where p.id = x);
  if v_mal is not null then raise exception 'No existe el plan %', v_mal; end if;
  select string_agg(e ->> 'plan_id', ', ' order by e ->> 'plan_id') into v_mal
    from jsonb_array_elements(p_filas) e where (e ->> 'fecha')::date < v_hoy;
  if v_mal is not null then raise exception 'La fecha propuesta no puede ser anterior a hoy (%)', v_mal; end if;
  select string_agg(p.id, ', ' order by p.id) into v_mal
    from jsonb_array_elements(p_filas) e join public.planes p on p.id = e ->> 'plan_id'
   where p.fecha_programada is distinct from (e ->> 'antes')::date;
  if v_mal is not null then
    raise exception 'Otra persona ha cambiado la fecha de % desde que lo abriste: vuelve a cargarlo', v_mal
      using errcode = 'serialization_failure';
  end if;
  select string_agg(p.id, ', ' order by p.id) into v_mal
    from jsonb_array_elements(p_filas) e join public.planes p on p.id = e ->> 'plan_id'
   where p.fecha_programada = (e ->> 'fecha')::date;
  if v_mal is not null then raise exception 'La fecha propuesta es la que ya tiene el plan (%)', v_mal; end if;
  select string_agg(p.id, ', ' order by p.id) into v_mal
    from public.planes p join public.centros ce on ce.id = p.centro_id join public.clientes cl on cl.id = ce.cliente_id
   where p.id = any (v_planes) and not (p.activo and ce.activo and cl.activo);
  if v_mal is not null then raise exception 'El plan % está de baja (él, su centro o su cliente)', v_mal; end if;

  insert into public.planes_borradores_filas as f
         (borrador_id, plan_id, fecha_anterior, vencimiento_anterior, situacion_anterior, fecha_partida,
          fecha_propuesta, origen, motivo, creado_por)
  select p_borrador_id, p.id, p.fecha_programada, v.vencimiento, p.situacion,
         case when p.fecha_programada >= v_hoy
                or v.estado in ('PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR', 'PARCIAL — COMPLETAR')
              then coalesce(p.fecha_programada, v.vencimiento) else v.vencimiento end,
         (e ->> 'fecha')::date, coalesce(e ->> 'origen', 'MANUAL'), nullif(btrim(coalesce(e ->> 'motivo', '')), ''), v_quien.autor
    from jsonb_array_elements(p_filas) e
    join public.planes p on p.id = e ->> 'plan_id'
    join public.fn_vencimientos(v_hoy) v on v.plan_id = p.id
  on conflict (borrador_id, plan_id) do update
     set fecha_anterior = excluded.fecha_anterior, vencimiento_anterior = excluded.vencimiento_anterior,
         situacion_anterior = excluded.situacion_anterior, fecha_partida = excluded.fecha_partida,
         fecha_propuesta = excluded.fecha_propuesta, origen = excluded.origen, motivo = excluded.motivo,
         marcada = true, creado_por = excluded.creado_por, creado_en = now(), quitada_por = null, quitada_en = null;

  perform public.fn_evento_registrar(p_clave, 'planes_borrador_anadir', 'planes_borradores', p_borrador_id::text,
    jsonb_build_object('filas', p_filas, 'peticion', v_huella), p_origen, v_quien.autor);
  return v_n;
end $$;

-- p_cambios, con lo que haga falta: {"fecha": "aaaa-mm-dd"} · {"marcada": true|false} · {"revisada": true}
-- «revisada»: he visto lo que ha cambiado; se toma el plan como está ahora y se mantiene la fecha propuesta.
create function public.fn_planes_borrador_filas_cambiar(
  p_clave uuid, p_borrador_id bigint, p_planes text[], p_cambios jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien  record;
  v_huella text := md5(jsonb_build_array('planes_borrador_cambiar', p_borrador_id, to_jsonb(p_planes), p_cambios)::text);
  v_hoy    date := (now() at time zone 'Europe/Madrid')::date;
  v_n      integer := (select count(distinct x) from unnest(p_planes) x);
  v_mal    text;
begin
  select * into v_quien from public.fn_planes_borrador_quien(p_clave, p_autor, false);
  if public.fn_dato_reintento(p_clave, 'planes_borrador_cambiar', v_huella) is not null then return v_n; end if;
  if jsonb_typeof(p_cambios) is distinct from 'object' or p_cambios = '{}'::jsonb
     or p_cambios - array['fecha', 'marcada', 'revisada'] <> '{}'::jsonb then
    raise exception 'En un borrador solo se cambian la fecha propuesta, la marca y la revisión';
  end if;
  perform public.fn_planes_borrador_abierto(p_borrador_id);
  if v_n = 0 or v_n <> (select count(*) from public.planes_borradores_filas f
                         where f.borrador_id = p_borrador_id and f.plan_id = any (p_planes) and f.quitada_en is null) then
    raise exception 'Alguno de esos planes ya no está en el borrador: vuelve a cargarlo' using errcode = 'serialization_failure';
  end if;

  if coalesce((p_cambios ->> 'revisada')::boolean, false) then
    select string_agg(p.id, ', ' order by p.id) into v_mal
      from public.planes p join public.centros ce on ce.id = p.centro_id join public.clientes cl on cl.id = ce.cliente_id
     where p.id = any (p_planes) and not (p.activo and ce.activo and cl.activo);
    if v_mal is not null then raise exception 'El plan % está de baja: quítalo del borrador', v_mal; end if;
    select string_agg(f.plan_id, ', ' order by f.plan_id) into v_mal
      from public.planes_borradores_filas f join public.planes p on p.id = f.plan_id
     where f.borrador_id = p_borrador_id and f.plan_id = any (p_planes) and p.fecha_programada = f.fecha_propuesta;
    if v_mal is not null then raise exception 'El plan % ya tiene la fecha propuesta: quítalo del borrador', v_mal; end if;
    update public.planes_borradores_filas f
       set fecha_anterior = p.fecha_programada, vencimiento_anterior = v.vencimiento, situacion_anterior = p.situacion,
           fecha_partida = case when p.fecha_programada >= v_hoy
                                  or v.estado in ('PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR', 'PARCIAL — COMPLETAR')
                                then coalesce(p.fecha_programada, v.vencimiento) else v.vencimiento end
      from public.planes p join public.fn_vencimientos(v_hoy) v on v.plan_id = p.id
     where f.borrador_id = p_borrador_id and f.plan_id = any (p_planes) and p.id = f.plan_id;
  end if;

  if p_cambios ? 'fecha' then
    if (p_cambios ->> 'fecha') is null or (p_cambios ->> 'fecha')::date < v_hoy then
      raise exception 'La fecha propuesta no puede ser anterior a hoy';
    end if;
    select string_agg(f.plan_id, ', ' order by f.plan_id) into v_mal
      from public.planes_borradores_filas f
     where f.borrador_id = p_borrador_id and f.plan_id = any (p_planes) and f.fecha_anterior = (p_cambios ->> 'fecha')::date;
    if v_mal is not null then raise exception 'La fecha propuesta es la que ya tiene el plan (%)', v_mal; end if;
    -- La razón de la propuesta del programa deja de valer si la fecha la pone una persona.
    update public.planes_borradores_filas f
       set fecha_propuesta = (p_cambios ->> 'fecha')::date, origen = 'MANUAL', motivo = null
     where f.borrador_id = p_borrador_id and f.plan_id = any (p_planes)
       and f.fecha_propuesta <> (p_cambios ->> 'fecha')::date;
  end if;

  if p_cambios ? 'marcada' then
    update public.planes_borradores_filas f set marcada = coalesce((p_cambios ->> 'marcada')::boolean, false)
     where f.borrador_id = p_borrador_id and f.plan_id = any (p_planes);
  end if;

  perform public.fn_evento_registrar(p_clave, 'planes_borrador_cambiar', 'planes_borradores', p_borrador_id::text,
    jsonb_build_object('planes', to_jsonb(p_planes), 'cambios', p_cambios, 'peticion', v_huella), p_origen, v_quien.autor);
  return v_n;
end $$;

create function public.fn_planes_borrador_filas_quitar(
  p_clave uuid, p_borrador_id bigint, p_planes text[], p_autor uuid default null, p_origen text default 'OFICINA')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien  record;
  v_huella text := md5(jsonb_build_array('planes_borrador_quitar', p_borrador_id, to_jsonb(p_planes))::text);
begin
  select * into v_quien from public.fn_planes_borrador_quien(p_clave, p_autor, false);
  if public.fn_dato_reintento(p_clave, 'planes_borrador_quitar', v_huella) is not null then
    return coalesce(cardinality(p_planes), 0);
  end if;
  perform public.fn_planes_borrador_abierto(p_borrador_id);
  update public.planes_borradores_filas f set quitada_en = now(), quitada_por = v_quien.autor
   where f.borrador_id = p_borrador_id and f.plan_id = any (p_planes) and f.quitada_en is null;
  if not found then raise exception 'Esos planes ya no están en el borrador'; end if;
  perform public.fn_evento_registrar(p_clave, 'planes_borrador_quitar', 'planes_borradores', p_borrador_id::text,
    jsonb_build_object('planes', to_jsonb(p_planes), 'peticion', v_huella), p_origen, v_quien.autor);
  return cardinality(p_planes);
end $$;

create function public.fn_planes_borrador_descartar(
  p_clave uuid, p_borrador_id bigint, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien  record;
  v_huella text := md5(jsonb_build_array('planes_borrador_descartar', p_borrador_id)::text);
  v_b      public.planes_borradores;
begin
  select * into v_quien from public.fn_planes_borrador_quien(p_clave, p_autor, false);
  if public.fn_dato_reintento(p_clave, 'planes_borrador_descartar', v_huella) is not null then return p_borrador_id; end if;
  v_b := public.fn_planes_borrador_abierto(p_borrador_id);
  if v_quien.rol <> 'administracion' and v_b.creado_por is distinct from v_quien.autor then
    raise exception 'Este borrador lo creó otra persona: solo lo descarta ella o administración';
  end if;
  update public.planes_borradores set estado = 'DESCARTADO', descartado_en = now(), descartado_por = v_quien.autor
   where id = p_borrador_id;
  perform public.fn_evento_registrar(p_clave, 'planes_borrador_descartar', 'planes_borradores', p_borrador_id::text,
    jsonb_build_object('nombre', v_b.nombre, 'peticion', v_huella), p_origen, v_quien.autor);
  return p_borrador_id;
end $$;

-- ---------------------------------------------------------------------------- Autorizar (solo administración)
-- p_filas: lo que administración tiene delante, [{"plan_id", "antes", "fecha"}] de cada fila marcada.
create function public.fn_planes_borrador_autorizar(
  p_clave uuid, p_borrador_id bigint, p_filas jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien    record;
  v_b        public.planes_borradores;
  v_f        record;
  v_mal      text;
  v_n        integer := 0;
  v_clave    uuid;
  -- Sin importar en qué orden mande la pantalla las filas.
  v_vistas   jsonb;
  v_marcadas jsonb;
  v_huella   text;
begin
  select * into v_quien from public.fn_planes_borrador_quien(p_clave, p_autor, true);
  if jsonb_typeof(p_filas) is distinct from 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'No hay ningún plan marcado que autorizar';
  end if;
  select jsonb_agg(jsonb_build_array(e ->> 'plan_id', (e ->> 'antes')::date, (e ->> 'fecha')::date) order by e ->> 'plan_id')
    into v_vistas from jsonb_array_elements(p_filas) e;
  v_huella := md5(jsonb_build_array('planes_borrador_autorizar', p_borrador_id, v_vistas)::text);
  if public.fn_dato_reintento(p_clave, 'planes_borrador_autorizar', v_huella) is not null then
    return jsonb_build_object('borrador_id', p_borrador_id, 'movidos', jsonb_array_length(v_vistas));
  end if;

  v_b := public.fn_planes_borrador_abierto(p_borrador_id);
  select jsonb_agg(jsonb_build_array(f.plan_id, f.fecha_anterior, f.fecha_propuesta) order by f.plan_id)
    into v_marcadas from public.planes_borradores_filas f
   where f.borrador_id = p_borrador_id and f.quitada_en is null and f.marcada;
  if v_marcadas is distinct from v_vistas then
    raise exception 'El borrador ha cambiado desde que lo abriste: no se ha movido nada. Vuelve a revisarlo'
      using errcode = 'serialization_failure';
  end if;

  -- Los planes, bloqueados siempre en el mismo orden; a partir de aquí nadie los cambia hasta terminar.
  perform 1 from public.planes p
    where p.id in (select f.plan_id from public.planes_borradores_filas f
                    where f.borrador_id = p_borrador_id and f.quitada_en is null and f.marcada)
    order by p.id for update;
  select string_agg(v.plan_id, ', ' order by v.plan_id) into v_mal
    from public.v_planes_borradores_filas v
   where v.borrador_id = p_borrador_id and v.marcada and v.cambios <> '{}'::text[];
  if v_mal is not null then
    raise exception 'No se ha movido nada: han cambiado desde que se pusieron en el borrador: %. Revísalos o quítalos', v_mal
      using errcode = 'serialization_failure';
  end if;
  select string_agg(v.plan_id, ', ' order by v.plan_id) into v_mal
    from public.v_planes_borradores_filas v
   where v.borrador_id = p_borrador_id and v.marcada and v.fecha_pasada;
  if v_mal is not null then
    raise exception 'No se ha movido nada: la fecha propuesta ya ha pasado en %. Cámbiala o quítalos', v_mal;
  end if;

  for v_f in
    select f.id, f.plan_id, f.fecha_anterior, f.fecha_propuesta from public.planes_borradores_filas f
     where f.borrador_id = p_borrador_id and f.quitada_en is null and f.marcada
     order by f.plan_id
  loop
    v_clave := md5('planes_borrador_autorizar:' || p_clave::text || ':' || v_f.plan_id)::uuid;
    perform public.fn_dato_editar(v_clave, 'planes', v_f.plan_id,
      jsonb_build_object('fecha_programada', v_f.fecha_propuesta),
      jsonb_build_object('fecha_programada', v_f.fecha_anterior), v_quien.autor, p_origen);
    update public.planes_borradores_filas
       set resultado = 'MOVIDA', evento_id = (select e.id from public.eventos e where e.clave_operacion = v_clave)
     where id = v_f.id;
    v_n := v_n + 1;
  end loop;
  update public.planes_borradores_filas set resultado = 'NO_AUTORIZADA'
   where borrador_id = p_borrador_id and quitada_en is null and not marcada;
  update public.planes_borradores set estado = 'AUTORIZADO', autorizado_en = now(), autorizado_por = v_quien.autor
   where id = p_borrador_id;

  perform public.fn_evento_registrar(p_clave, 'planes_borrador_autorizar', 'planes_borradores', p_borrador_id::text,
    jsonb_build_object('nombre', v_b.nombre, 'filas', v_vistas, 'movidos', v_n, 'peticion', v_huella), p_origen, v_quien.autor);
  return jsonb_build_object('borrador_id', p_borrador_id, 'movidos', v_n);
end $$;

-- ---------------------------------------------------------------------------- Deshacer (solo administración)
create function public.fn_planes_borrador_deshacer(
  p_clave uuid, p_borrador_id bigint, p_autor uuid default null, p_origen text default 'OFICINA')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien    record;
  v_b        public.planes_borradores;
  v_f        record;
  v_huella   text := md5(jsonb_build_array('planes_borrador_deshacer', p_borrador_id)::text);
  v_devuelve integer := 0;
  v_no       jsonb;
begin
  select * into v_quien from public.fn_planes_borrador_quien(p_clave, p_autor, true);
  if public.fn_dato_reintento(p_clave, 'planes_borrador_deshacer', v_huella) is null then
    select * into v_b from public.planes_borradores b where b.id = p_borrador_id for update;
    if not found then raise exception 'El borrador % no existe', p_borrador_id; end if;
    if v_b.estado <> 'AUTORIZADO' then
      raise exception 'Solo se deshace un borrador autorizado: «%» está %', v_b.nombre, lower(v_b.estado);
    end if;
    perform 1 from public.planes p
      where p.id in (select f.plan_id from public.planes_borradores_filas f
                      where f.borrador_id = p_borrador_id and f.resultado = 'MOVIDA')
      order by p.id for update;

    -- Primero se decide todo con la misma comprobación que enseña la pantalla; después se escribe.
    update public.planes_borradores_filas f
       set resultado = case when v.no_se_devuelve is null then 'DEVUELTA' else 'NO_DEVUELTA' end,
           resultado_motivo = v.no_se_devuelve
      from public.v_planes_borradores_filas v
     where v.borrador_id = p_borrador_id and v.resultado = 'MOVIDA' and f.id = v.id;
    for v_f in
      select f.plan_id, f.fecha_anterior, f.fecha_propuesta from public.planes_borradores_filas f
       where f.borrador_id = p_borrador_id and f.resultado = 'DEVUELTA'
       order by f.plan_id
    loop
      perform public.fn_dato_editar(md5('planes_borrador_deshacer:' || p_clave::text || ':' || v_f.plan_id)::uuid,
        'planes', v_f.plan_id,
        jsonb_build_object('fecha_programada', v_f.fecha_anterior),
        jsonb_build_object('fecha_programada', v_f.fecha_propuesta), v_quien.autor, p_origen);
      v_devuelve := v_devuelve + 1;
    end loop;
    if v_devuelve = 0 then
      raise exception 'No se puede deshacer: todos los planes de «%» han cambiado después de autorizarlo', v_b.nombre;
    end if;
    update public.planes_borradores set estado = 'DESHECHO', deshecho_en = now(), deshecho_por = v_quien.autor
     where id = p_borrador_id;
    perform public.fn_evento_registrar(p_clave, 'planes_borrador_deshacer', 'planes_borradores', p_borrador_id::text,
      jsonb_build_object('nombre', v_b.nombre, 'devueltos', v_devuelve, 'peticion', v_huella), p_origen, v_quien.autor);
  end if;

  select count(*) filter (where f.resultado = 'DEVUELTA'),
         coalesce(jsonb_agg(jsonb_build_object('plan_id', f.plan_id, 'motivo', f.resultado_motivo) order by f.plan_id)
                  filter (where f.resultado = 'NO_DEVUELTA'), '[]'::jsonb)
    into v_devuelve, v_no
    from public.planes_borradores_filas f where f.borrador_id = p_borrador_id;
  return jsonb_build_object('borrador_id', p_borrador_id, 'devueltos', v_devuelve, 'no_devueltos', v_no);
end $$;

-- ---------------------------------------------------------------------------- Permisos
revoke all on function public.fn_planes_borrador_crear(uuid, text, uuid, text) from public, anon;
revoke all on function public.fn_planes_borrador_anadir(uuid, bigint, jsonb, uuid, text) from public, anon;
revoke all on function public.fn_planes_borrador_filas_cambiar(uuid, bigint, text[], jsonb, uuid, text) from public, anon;
revoke all on function public.fn_planes_borrador_filas_quitar(uuid, bigint, text[], uuid, text) from public, anon;
revoke all on function public.fn_planes_borrador_descartar(uuid, bigint, uuid, text) from public, anon;
revoke all on function public.fn_planes_borrador_autorizar(uuid, bigint, jsonb, uuid, text) from public, anon;
revoke all on function public.fn_planes_borrador_deshacer(uuid, bigint, uuid, text) from public, anon;
grant execute on function public.fn_planes_borrador_crear(uuid, text, uuid, text) to authenticated;
grant execute on function public.fn_planes_borrador_anadir(uuid, bigint, jsonb, uuid, text) to authenticated;
grant execute on function public.fn_planes_borrador_filas_cambiar(uuid, bigint, text[], jsonb, uuid, text) to authenticated;
grant execute on function public.fn_planes_borrador_filas_quitar(uuid, bigint, text[], uuid, text) to authenticated;
grant execute on function public.fn_planes_borrador_descartar(uuid, bigint, uuid, text) to authenticated;
grant execute on function public.fn_planes_borrador_autorizar(uuid, bigint, jsonb, uuid, text) to authenticated;
grant execute on function public.fn_planes_borrador_deshacer(uuid, bigint, uuid, text) to authenticated;
comment on function public.fn_planes_borrador_autorizar(uuid, bigint, jsonb, uuid, text) is
  'Mueve de fecha los planes marcados de un borrador, todos o ninguno, con fn_dato_editar. Solo administración.';
comment on function public.fn_planes_borrador_deshacer(uuid, bigint, uuid, text) is
  'Devuelve la fecha anterior a los planes de un borrador autorizado que nadie ha cambiado después. Solo administración.';
