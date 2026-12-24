-- SAT-KO · Check del técnico al terminar un equipo: qué piezas ha cambiado y qué tareas ha hecho, según el modelo.
--
-- Encargo de administración (24/12/2026, 12:26), literal: «prepara para cada modelo el check que va a marcar el tecnico para ver que
-- registre que ha terminado el equipo (lampara, transformador...) yo pondre en cada modelo los articulos que puede marcar. aun no hemos
-- importado los articulos, pero preparamos la base».
-- Decisión anterior de administración (20/12/2026): el técnico marca las piezas cambiadas al cerrar un mantenimiento, puede cambiar la
-- cantidad, y marcarlas será obligatorio para dar un equipo por hecho cuando funcione por la cola, también sin conexión.
-- El resto de lo que hay aquí (clases, versiones, cuándo no bloquea…) son criterios del Director y de quien lo ha implementado.
--
-- Qué añade:
--   1. `modelo_checks` y `modelo_check_lineas`: el check de cada modelo. Cada cambio es una versión nueva; las anteriores no se tocan.
--      Clase de cada línea, según el artículo: PIEZA (cambiada o no, y cuántas) o TAREA (artículo de servicio: hecha o no).
--      Obligatoria = hay que contestar, no que haya que cambiar la pieza.
--   2. `trabajo_checks` y `trabajo_check_respuestas`: el check hecho en cada equipo terminado, con su versión, quién y cuándo; o por qué se
--      terminó sin él. Rectificar el equipo lo deja como anterior, nunca lo borra.
--   3. `fn_trabajo_equipo_terminar` recibe el check (p_check, opcional) y lo guarda en la misma transacción: o entran las dos cosas o ninguna.
--      Las piezas cambiadas se anotan con fn_trabajo_pieza_marcar: la regla de cargos sigue siendo la de 20261224130000, y no hay otra.
--   4. La cola del móvil: `trabajo_equipo_terminar` admite `check` en sus datos.
--
-- Qué NO hace: no carga ningún check, no pone precios, no cambia ningún equipo ya terminado y no impide terminar a un móvil sin actualizar:
-- si no manda el check, el equipo se termina como hasta ahora y queda anotado «sin check», con su motivo.
-- Sale en los trabajos de tipo MANTENIMIENTO y MTP (mantenimiento puntual). Diagnóstico, reparación y los demás tipos siguen igual.
--
-- Permisos: el check de un modelo lo cambia SOLO administración; lo leen las cuentas activas. Lo hecho en un equipo lo leen la oficina y el
-- técnico de ese trabajo; se escribe solo al terminar, con las comprobaciones de siempre (trabajo abierto, y suyo o sin asignar). anon, nada.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Necesita 20261224130000 (coberturas). No necesita 20261224140000 (tarifa). Vuelta atrás: supabase/vueltas/vuelta_20261224150000_check_equipo.sql.

-- ---------------------------------------------------------------------------
-- 1. El check de cada modelo, por versiones
-- ---------------------------------------------------------------------------
create table public.modelo_checks (
  id        bigint generated always as identity primary key,
  modelo_id bigint not null references public.modelos_equipos (id),
  version   integer not null check (version >= 1),
  alta_en   timestamptz not null default now(),
  alta_por  uuid references public.usuarios (id),
  baja_en   timestamptz,
  baja_por  uuid references public.usuarios (id),
  constraint modelo_checks_version unique (modelo_id, version),
  constraint modelo_checks_baja check (baja_por is null or baja_en is not null)
);
comment on table public.modelo_checks is
  'Versiones del check del técnico de cada modelo. La vigente es la que no tiene baja; sin ninguna, el modelo no tiene check. Una versión no se cambia nunca.';
create unique index modelo_checks_vigente on public.modelo_checks (modelo_id) where baja_en is null;
create index modelo_checks_alta_por_idx on public.modelo_checks (alta_por);
create index modelo_checks_baja_por_idx on public.modelo_checks (baja_por);

create table public.modelo_check_lineas (
  id          bigint generated always as identity primary key,
  check_id    bigint not null references public.modelo_checks (id),
  articulo_id bigint not null references public.articulos (id),
  clase       text not null check (clase in ('PIEZA', 'TAREA')),
  descripcion text not null,
  orden       smallint not null check (orden >= 1),
  obligatorio boolean not null default true,
  constraint modelo_check_lineas_articulo unique (check_id, articulo_id),
  constraint modelo_check_lineas_orden unique (check_id, orden)
);
comment on table public.modelo_check_lineas is 'Líneas de cada versión, en orden. No cambian: si cambia el check, hay otra versión con las suyas.';
comment on column public.modelo_check_lineas.clase is 'PIEZA (cambiada o no, y cuántas) o TAREA (hecha o no). Sale de si el artículo es un servicio al guardar el check.';
comment on column public.modelo_check_lineas.descripcion is 'La del artículo al guardar el check: es lo que vio el técnico, aunque luego cambie.';
comment on column public.modelo_check_lineas.obligatorio is 'El técnico tiene que contestar. No quiere decir que tenga que cambiar la pieza ni hacer la tarea.';
create index modelo_check_lineas_articulo_idx on public.modelo_check_lineas (articulo_id);

-- ---------------------------------------------------------------------------
-- 2. El check hecho en cada equipo terminado
-- ---------------------------------------------------------------------------
create table public.trabajo_checks (
  id                bigint generated always as identity primary key,
  trabajo_id        bigint not null references public.trabajos (id),
  trabajo_equipo_id bigint not null references public.trabajo_equipos (id),
  equipo_id         bigint references public.equipos (id),
  check_id          bigint references public.modelo_checks (id),
  sin_check         text check (sin_check in ('BLOQUE', 'SIN_IDENTIFICAR', 'SIN_MODELO', 'MODELO_SIN_CHECK', 'SIN_LEER', 'APP_ANTERIOR')),
  ninguna_pieza     boolean not null default false,
  version_anterior  boolean not null default false,
  otro_modelo       boolean not null default false,
  repetido          boolean not null default false,
  clave_operacion   uuid not null,
  hecho_por         uuid references public.usuarios (id),
  hecho_en          timestamptz not null default now(),
  registrado_en     timestamptz not null default now(),
  baja_en           timestamptz,
  rectificacion_id  bigint references public.rectificaciones (id),
  constraint trabajo_checks_uno_u_otro check ((check_id is null) = (sin_check is not null)),
  constraint trabajo_checks_baja check ((baja_en is null) = (rectificacion_id is null))
);
comment on table public.trabajo_checks is
  'Un registro por equipo terminado: el check que se hizo, con su versión, o por qué se terminó sin él. Solo lo escribe fn_trabajo_equipo_terminar.';
comment on column public.trabajo_checks.sin_check is
  'Por qué no hay check: BLOQUE (varios sin identificar), SIN_IDENTIFICAR, SIN_MODELO, MODELO_SIN_CHECK, SIN_LEER (sin conexión y sin copia en el móvil) o APP_ANTERIOR (lo mandó una app que no conoce el check).';
comment on column public.trabajo_checks.ninguna_pieza is 'El técnico marcó expresamente «No he cambiado ninguna pieza».';
comment on column public.trabajo_checks.version_anterior is 'Al llegar, el check del modelo ya había cambiado: vale la versión que vio el técnico (check_id).';
comment on column public.trabajo_checks.otro_modelo is 'Al llegar, el equipo ya tenía otro modelo que el del check que vio el técnico. La oficina lo ve.';
comment on column public.trabajo_checks.repetido is 'El técnico repitió lo del equipo anterior del mismo modelo, después de verlo.';
comment on column public.trabajo_checks.clave_operacion is 'La del evento trabajo_equipo_terminar con el que se guardó.';
comment on column public.trabajo_checks.hecho_en is 'Cuándo lo hizo el técnico (la hora del móvil); registrado_en, cuándo llegó.';
comment on column public.trabajo_checks.baja_en is 'El equipo se rectificó (rectificacion_id): este check queda como anterior.';
create unique index trabajo_checks_vigente on public.trabajo_checks (trabajo_equipo_id) where baja_en is null;
create index trabajo_checks_te_idx on public.trabajo_checks (trabajo_equipo_id);
create index trabajo_checks_trabajo_idx on public.trabajo_checks (trabajo_id);
create index trabajo_checks_equipo_idx on public.trabajo_checks (equipo_id);
create index trabajo_checks_check_idx on public.trabajo_checks (check_id);
create index trabajo_checks_hecho_por_idx on public.trabajo_checks (hecho_por);
create index trabajo_checks_rectificacion_idx on public.trabajo_checks (rectificacion_id) where rectificacion_id is not null;
-- El autor, como en las demás tablas: la sesión o, si la oficina aplica una anotación en conflicto, el técnico que la hizo.
create trigger sellar_autor before insert on public.trabajo_checks for each row execute function public.fn_sellar_autor('hecho_por');

create table public.trabajo_check_respuestas (
  id               bigint generated always as identity primary key,
  trabajo_check_id bigint not null references public.trabajo_checks (id),
  trabajo_id       bigint not null references public.trabajos (id),
  linea_id         bigint not null references public.modelo_check_lineas (id),
  respuesta        text not null check (respuesta in ('SI', 'NO')),
  cantidad         smallint check (cantidad between 1 and 999),
  causa            text check (causa in ('DESGASTE', 'CAIDA', 'TRANSPORTE', 'MAL_USO')),
  transporte_por   text check (transporte_por in ('KING_OZONO', 'AGENCIA', 'CLIENTE')),
  trabajo_pieza_id bigint references public.trabajo_piezas (id),
  aviso            text check (aviso in ('CARGO_REVISADO', 'SIGUE_ANOTADA')),
  constraint trabajo_check_respuestas_linea unique (trabajo_check_id, linea_id),
  constraint trabajo_check_respuestas_pieza check ((cantidad is null) = (causa is null) and (respuesta = 'SI' or cantidad is null)
                                                   and (causa is not distinct from 'TRANSPORTE') = (transporte_por is not null))
);
comment on table public.trabajo_check_respuestas is
  'Lo que contestó el técnico en cada línea: SI (pieza cambiada, tarea hecha) o NO. Una línea sin fila es una no obligatoria que no contestó.';
comment on column public.trabajo_check_respuestas.trabajo_pieza_id is 'La pieza anotada en trabajo_piezas, que es la que lleva el cargo.';
comment on column public.trabajo_check_respuestas.aviso is
  'CARGO_REVISADO: la oficina ya había revisado el cargo de esa pieza y no se ha cambiado. SIGUE_ANOTADA: dijo que no, pero otra persona la había anotado.';
create index trabajo_check_respuestas_trabajo_idx on public.trabajo_check_respuestas (trabajo_id);
create index trabajo_check_respuestas_linea_idx on public.trabajo_check_respuestas (linea_id);
create index trabajo_check_respuestas_pieza_idx on public.trabajo_check_respuestas (trabajo_pieza_id) where trabajo_pieza_id is not null;

do $$
declare t text;
begin
  foreach t in array array['modelo_checks', 'modelo_check_lineas', 'trabajo_checks', 'trabajo_check_respuestas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['modelo_checks', 'modelo_check_lineas'] loop
    execute format('create policy %I on public.%I for select to authenticated using ((select public.fn_mi_rol()) is not null)', t || '_lectura', t);
  end loop;
  foreach t in array array['trabajo_checks', 'trabajo_check_respuestas'] loop
    execute format('create policy oficina_lee on public.%I for select to authenticated using ((select public.fn_es_oficina()))', t);
    execute format('create policy tecnico_lee on public.%I for select to authenticated using (public.fn_trabajo_es_mio(trabajo_id))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Poner el check de un modelo (solo administración)
-- ---------------------------------------------------------------------------
create function public.fn_modelo_check_json(p_modelo_id bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', l.articulo_id, 'clase', l.clase, 'descripcion', l.descripcion,
                                               'obligatorio', l.obligatorio) order by l.orden), '[]')
  from public.modelo_checks c join public.modelo_check_lineas l on l.check_id = c.id where c.modelo_id = p_modelo_id and c.baja_en is null
$$;
revoke all on function public.fn_modelo_check_json(bigint) from public, anon, authenticated;

-- Interna: deja el check del modelo como dice la lista [{articulo_id, obligatorio}], en ese orden. Si no cambia nada, no hay versión nueva.
create function public.fn_modelo_check_poner(p_modelo_id bigint, p_lineas jsonb, p_autor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_antes jsonb; v_despues jsonb; v_version int; v_id bigint; v_mal text;
begin
  if jsonb_typeof(p_lineas) is distinct from 'array' then raise exception 'Faltan las líneas del check'; end if;
  if jsonb_array_length(p_lineas) > 60 then raise exception 'El check es demasiado largo (60 líneas como mucho)'; end if;
  if exists (select 1 from jsonb_array_elements(p_lineas) x
             where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'articulo_id', '') !~ '^[0-9]{1,18}$'
                or jsonb_typeof(coalesce(x -> 'obligatorio', 'true')) <> 'boolean') then
    raise exception 'Cada línea del check necesita su artículo y, si se indica, si es obligatoria (sí o no)';
  end if;
  if (select count(*) <> count(distinct x ->> 'articulo_id') from jsonb_array_elements(p_lineas) x) then
    raise exception 'Hay un artículo repetido en el check';
  end if;
  select string_agg(coalesce(a.codigo, x ->> 'articulo_id'), ', ') into v_mal
    from jsonb_array_elements(p_lineas) x left join public.articulos a on a.id = (x ->> 'articulo_id')::bigint
   where not exists (select 1 from public.modelo_piezas mp where mp.modelo_id = p_modelo_id and mp.baja_en is null and mp.articulo_id = (x ->> 'articulo_id')::bigint);
  if v_mal is not null then raise exception 'En el check solo van artículos del modelo. Añádelos antes a sus piezas: %', v_mal; end if;

  v_antes := public.fn_modelo_check_json(p_modelo_id);
  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', a.id, 'clase', case when coalesce(a.es_servicio, false) then 'TAREA' else 'PIEZA' end,
                                               'descripcion', a.descripcion, 'obligatorio', coalesce((e.x ->> 'obligatorio')::boolean, true)) order by e.n), '[]')
    into v_despues from jsonb_array_elements(p_lineas) with ordinality e(x, n) join public.articulos a on a.id = (e.x ->> 'articulo_id')::bigint;
  if v_despues is distinct from v_antes then
    update public.modelo_checks set baja_en = now(), baja_por = p_autor where modelo_id = p_modelo_id and baja_en is null;
    if jsonb_array_length(v_despues) > 0 then
      select coalesce(max(c.version), 0) + 1 into v_version from public.modelo_checks c where c.modelo_id = p_modelo_id;
      insert into public.modelo_checks (modelo_id, version, alta_por) values (p_modelo_id, v_version, p_autor) returning id into v_id;
      insert into public.modelo_check_lineas (check_id, articulo_id, clase, descripcion, orden, obligatorio)
      select v_id, (e.x ->> 'articulo_id')::bigint, e.x ->> 'clase', e.x ->> 'descripcion', e.n, (e.x ->> 'obligatorio')::boolean
        from jsonb_array_elements(v_despues) with ordinality e(x, n);
    end if;
  end if;
  return jsonb_build_object('antes', v_antes, 'despues', v_despues, 'version', v_version);
end $$;
revoke all on function public.fn_modelo_check_poner(bigint, jsonb, uuid) from public, anon, authenticated;

create function public.fn_modelo_check_guardar(p_clave uuid, p_modelo_id bigint, p_lineas jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_cambio jsonb;
  v_huella text := md5(jsonb_build_array('modelo_check_guardar', p_modelo_id, p_lineas)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'modelo_check_guardar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia el check de un modelo'; end if;
  perform 1 from public.modelos_equipos where id = p_modelo_id for update;
  if not found then raise exception 'El modelo no existe'; end if;
  v_cambio := public.fn_modelo_check_poner(p_modelo_id, p_lineas, v_quien.autor);
  perform public.fn_evento_registrar(p_clave, 'modelo_check_guardar', 'modelos_equipos', p_modelo_id::text,
    v_cambio || jsonb_build_object('peticion', v_huella), p_origen, v_quien.autor);
  return p_modelo_id;
end $$;
comment on function public.fn_modelo_check_guardar(uuid, bigint, jsonb, uuid, text) is
  'Deja el check del técnico de un modelo como dice la lista (vacía: el modelo se queda sin check). Solo administración.';
revoke all on function public.fn_modelo_check_guardar(uuid, bigint, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_modelo_check_guardar(uuid, bigint, jsonb, uuid, text) to authenticated;

-- Copiar el check de otro modelo: AÑADE al final lo que falte, sin quitar ni cambiar lo que ya hay. p_check_id es la versión que se enseñó:
-- si ya no es la vigente, se niega. Lo que no está en las piezas de este modelo solo entra con p_anadir_piezas, y entonces también en ellas.
create function public.fn_modelo_check_copiar(p_clave uuid, p_modelo_id bigint, p_check_id bigint, p_anadir_piezas boolean default false,
                                              p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; c public.modelo_checks; v_nuevas jsonb; v_cambio jsonb; v_piezas int;
  v_huella text := md5(jsonb_build_array('modelo_check_copiar', p_modelo_id, p_check_id, p_anadir_piezas)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'modelo_check_copiar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia el check de un modelo'; end if;
  perform 1 from public.modelos_equipos where id = p_modelo_id for update;
  if not found then raise exception 'El modelo no existe'; end if;
  select * into c from public.modelo_checks where id = p_check_id for share;
  if not found then raise exception 'El check que se quiere copiar no existe'; end if;
  if c.baja_en is not null then raise exception 'El check del otro modelo ha cambiado: vuelve a elegirlo para ver lo que se añade'; end if;
  if c.modelo_id = p_modelo_id then raise exception 'Elige otro modelo'; end if;

  if coalesce(p_anadir_piezas, false) then
    -- Solo las piezas que faltan, detrás de las que ya hay. Las coberturas que hubiera puestas a mano se conservan.
    select jsonb_agg(jsonb_build_object('articulo_id', l.articulo_id, 'cantidad', coalesce(mp.cantidad, 1)) order by l.orden), count(*) into v_nuevas, v_piezas
      from public.modelo_check_lineas l
      left join public.modelo_piezas mp on mp.modelo_id = c.modelo_id and mp.articulo_id = l.articulo_id and mp.baja_en is null
     where l.check_id = c.id and not exists (select 1 from public.modelo_piezas x where x.modelo_id = p_modelo_id and x.articulo_id = l.articulo_id and x.baja_en is null);
    if v_piezas > 0 then
      perform public.fn_modelo_piezas_guardar(md5(p_clave::text || ':piezas')::uuid, p_modelo_id,
        (select coalesce(jsonb_agg(jsonb_build_object('articulo_id', mp.articulo_id, 'cantidad', mp.cantidad) order by mp.orden), '[]')
           from public.modelo_piezas mp where mp.modelo_id = p_modelo_id and mp.baja_en is null) || v_nuevas, v_quien.autor, p_origen);
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('articulo_id', q.articulo_id, 'obligatorio', q.obligatorio) order by q.de, q.orden), '[]') into v_nuevas
  from (
    select 1 as de, l.orden, l.articulo_id, l.obligatorio from public.modelo_checks m join public.modelo_check_lineas l on l.check_id = m.id
     where m.modelo_id = p_modelo_id and m.baja_en is null
    union all
    select 2, l.orden, l.articulo_id, l.obligatorio from public.modelo_check_lineas l
     where l.check_id = c.id and not exists (select 1 from public.modelo_checks m join public.modelo_check_lineas y on y.check_id = m.id
                                             where m.modelo_id = p_modelo_id and m.baja_en is null and y.articulo_id = l.articulo_id)
  ) q
  where exists (select 1 from public.modelo_piezas mp where mp.modelo_id = p_modelo_id and mp.baja_en is null and mp.articulo_id = q.articulo_id);
  v_cambio := public.fn_modelo_check_poner(p_modelo_id, v_nuevas, v_quien.autor);
  perform public.fn_evento_registrar(p_clave, 'modelo_check_copiar', 'modelos_equipos', p_modelo_id::text,
    v_cambio || jsonb_build_object('de_modelo_id', c.modelo_id, 'de_version', c.version, 'piezas_anadidas', coalesce(v_piezas, 0), 'peticion', v_huella),
    p_origen, v_quien.autor);
  return p_modelo_id;
end $$;
revoke all on function public.fn_modelo_check_copiar(uuid, bigint, bigint, boolean, uuid, text) from public, anon;
grant execute on function public.fn_modelo_check_copiar(uuid, bigint, bigint, boolean, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Lo que ve el técnico antes de terminar
-- ---------------------------------------------------------------------------
create function public.fn_trabajo_lleva_check(p_tipo text)
returns boolean language sql immutable security definer set search_path = '' as $$ select coalesce(p_tipo in ('MANTENIMIENTO', 'MTP'), false) $$;
comment on function public.fn_trabajo_lleva_check(text) is 'Tipos de trabajo en los que sale el check. ÚNICO sitio donde se decide.';
revoke all on function public.fn_trabajo_lleva_check(text) from public, anon;
grant execute on function public.fn_trabajo_lleva_check(text) to authenticated;   -- la usa la vista, que mira con los permisos de quien consulta

-- Por qué un equipo no tiene check que hacer. Vacío: lo tiene. Interna.
create function public.fn_trabajo_check_motivo(p_te public.trabajo_equipos)
returns text language sql stable security definer set search_path = '' as $$
  select case when p_te.equipo_id is null then case when p_te.cantidad > 1 then 'BLOQUE' else 'SIN_IDENTIFICAR' end
              when e.modelo_id is null then 'SIN_MODELO'
              when not exists (select 1 from public.modelo_checks c where c.modelo_id = e.modelo_id and c.baja_en is null) then 'MODELO_SIN_CHECK' end
  from (select 1) uno left join public.equipos e on e.id = p_te.equipo_id
$$;
revoke all on function public.fn_trabajo_check_motivo(public.trabajo_equipos) from public, anon, authenticated;

-- De golpe para todos los equipos de la pantalla: así el móvil los guarda y el check funciona después sin conexión. Los de trabajos ajenos
-- no salen. Sin precios. sin_check: NO_APLICA (otro tipo de trabajo) o el motivo; vacío, hay que hacer el check.
create function public.fn_trabajo_checks_opciones(p_filas bigint[])
returns table (trabajo_equipo_id bigint, equipo_id bigint, modelo_id bigint, modelo text, sin_check text, check_id bigint, version integer,
               causas text[], lineas jsonb, otras jsonb, anterior jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare v_quien record;
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null then raise exception 'Hay que entrar con una cuenta'; end if;
  if cardinality(p_filas) > 500 then raise exception 'Demasiados equipos a la vez'; end if;
  return query
    with mias as materialized (          -- primero qué filas puede ver; lo demás, solo de esas
      select f.id, t.tipo from public.trabajo_equipos f join public.trabajos t on t.id = f.trabajo_id
       where f.id = any (p_filas) and not f.anulado and public.fn_trabajo_piezas_acceso(v_quien.autor, v_quien.rol, t)
    )
    select te.id, te.equipo_id, e.modelo_id, m.nombre, s.motivo, c.id, c.version, coalesce(o.causas, array['DESGASTE']), l.lineas, coalesce(o.otras, '[]'), a.anterior
    from mias
    join public.trabajo_equipos te on te.id = mias.id
    left join public.equipos e on e.id = te.equipo_id
    left join public.modelos_equipos m on m.id = e.modelo_id
    cross join lateral (select case when public.fn_trabajo_lleva_check(mias.tipo) then public.fn_trabajo_check_motivo(te) else 'NO_APLICA' end as motivo) s
    left join public.modelo_checks c on c.modelo_id = e.modelo_id and c.baja_en is null and s.motivo is null
    -- Las piezas del equipo tal como las da fn_trabajo_piezas_opciones: cantidad habitual, causas que se ofrecen y lo que ya esté anotado.
    left join lateral (
      select jsonb_object_agg(p.articulo_id, jsonb_build_object('habitual', p.cantidad_habitual, 'cantidad', p.anotada_cantidad, 'causa', p.anotada_causa,
                                                                'transporte_por', p.anotada_transporte_por, 'anotada', p.anotada_id is not null)) as piezas,
             min(p.causas) as causas,
             jsonb_agg(jsonb_build_object('articulo_id', p.articulo_id, 'descripcion', p.descripcion, 'cantidad', p.anotada_cantidad) order by p.descripcion)
               filter (where p.anotada_id is not null and not exists (select 1 from public.modelo_check_lineas y where y.check_id = c.id and y.articulo_id = p.articulo_id)) as otras
      from public.fn_trabajo_piezas_opciones(te.id) p where c.id is not null) o on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('linea_id', y.id, 'articulo_id', y.articulo_id, 'clase', y.clase, 'descripcion', y.descripcion, 'obligatorio', y.obligatorio,
                                          'habitual', coalesce((o.piezas -> y.articulo_id::text ->> 'habitual')::int, 1),
                                          'anotada', case when (o.piezas -> y.articulo_id::text ->> 'anotada')::boolean
                                                          then (o.piezas -> y.articulo_id::text) - 'habitual' - 'anotada' end) order by y.orden) as lineas
      from public.modelo_check_lineas y where y.check_id = c.id) l on true
    -- Lo que se contestó antes de rectificar, por artículo (el check puede haber cambiado mientras tanto).
    left join lateral (
      select jsonb_agg(jsonb_build_object('articulo_id', y.articulo_id, 'respuesta', r.respuesta, 'cantidad', r.cantidad, 'causa', r.causa, 'transporte_por', r.transporte_por)) as anterior
      from public.trabajo_check_respuestas r join public.modelo_check_lineas y on y.id = r.linea_id
      where c.id is not null and r.trabajo_check_id = (select x.id from public.trabajo_checks x where x.trabajo_id = te.trabajo_id and x.equipo_id = te.equipo_id
                                                        and x.baja_en is not null and x.check_id is not null order by x.id desc limit 1)) a on true;
end $$;
comment on function public.fn_trabajo_checks_opciones(bigint[]) is 'El check de cada equipo indicado (o por qué no tiene), con lo ya anotado. Solo lee. Sin precios.';
revoke all on function public.fn_trabajo_checks_opciones(bigint[]) from public, anon;
grant execute on function public.fn_trabajo_checks_opciones(bigint[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Guardar el check al terminar. Interna: la llama fn_trabajo_equipo_terminar, con el trabajo ya bloqueado y comprobado.
--    p_check: {check_id, ninguna, repetido, respuestas: [{linea_id, respuesta: "SI"|"NO", cantidad, causa, transporte_por, quitar}]}
--             o {sin_check: "SIN_LEER" | "MODELO_SIN_CHECK"} (lo que vio la app) o vacío (app anterior).
--    `quitar`: el técnico vio la pieza ya anotada y ha dicho que no. Sin eso, un NO no quita lo que anotó otra persona: queda avisado.
-- ---------------------------------------------------------------------------
create function public.fn_trabajo_check_registrar(p_clave uuid, p_trabajo_equipo_id bigint, p_check jsonb, p_autor uuid, p_origen text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  te public.trabajo_equipos; t public.trabajos; c public.modelo_checks; tp public.trabajo_piezas; l record;
  v_modelo bigint; v_motivo text; v_id bigint; v_falta text; v_pieza bigint; v_aviso text; v_causa text; v_cantidad int;
  v_ninguna boolean := coalesce(p_check -> 'ninguna' = 'true', false);
  v_hecho timestamptz := coalesce(nullif(current_setting('komto.hecho_en', true), '')::timestamptz, now());
begin
  select * into te from public.trabajo_equipos where id = p_trabajo_equipo_id;
  select * into t from public.trabajos where id = te.trabajo_id;

  -- Sin check: el equipo se termina igual y queda dicho por qué.
  if jsonb_typeof(p_check) is distinct from 'object' or p_check ->> 'check_id' is null then
    if not public.fn_trabajo_lleva_check(t.tipo) then return null; end if;
    v_motivo := coalesce(public.fn_trabajo_check_motivo(te),
                         case when p_check ->> 'sin_check' in ('SIN_LEER', 'MODELO_SIN_CHECK') then p_check ->> 'sin_check' end, 'APP_ANTERIOR');
    insert into public.trabajo_checks (trabajo_id, trabajo_equipo_id, equipo_id, sin_check, clave_operacion, hecho_por, hecho_en)
    values (t.id, te.id, te.equipo_id, v_motivo, p_clave, p_autor, v_hecho) returning id into v_id;
    return v_id;
  end if;

  if te.equipo_id is null then raise exception 'Para hacer el check, el equipo tiene que estar identificado'; end if;
  if p_check ->> 'check_id' !~ '^[0-9]{1,18}$' then raise exception 'Ese check no existe'; end if;
  select * into c from public.modelo_checks where id = (p_check ->> 'check_id')::bigint;
  if not found then raise exception 'Ese check no existe'; end if;
  select e.modelo_id into v_modelo from public.equipos e where e.id = te.equipo_id;
  if jsonb_typeof(p_check -> 'respuestas') is distinct from 'array' then raise exception 'Faltan las respuestas del check'; end if;
  if exists (select 1 from jsonb_array_elements(p_check -> 'respuestas') x
             where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'linea_id', '') !~ '^[0-9]{1,18}$' or coalesce(x ->> 'respuesta', '') not in ('SI', 'NO')
                or coalesce(x ->> 'cantidad', '1') !~ '^[1-9][0-9]{0,2}$') then
    raise exception 'Alguna respuesta del check no se entiende';
  end if;
  if (select count(*) <> count(distinct x ->> 'linea_id') from jsonb_array_elements(p_check -> 'respuestas') x)
     or exists (select 1 from jsonb_array_elements(p_check -> 'respuestas') x
                where not exists (select 1 from public.modelo_check_lineas y where y.check_id = c.id and y.id = (x ->> 'linea_id')::bigint)) then
    raise exception 'Las respuestas no son las de ese check';
  end if;
  select string_agg(y.descripcion, ', ' order by y.orden) into v_falta from public.modelo_check_lineas y
   where y.check_id = c.id and y.obligatorio
     and not exists (select 1 from jsonb_array_elements(p_check -> 'respuestas') x where (x ->> 'linea_id')::bigint = y.id);
  if v_falta is not null then raise exception 'Falta contestar en el check: %', v_falta; end if;
  if v_ninguna and exists (select 1 from jsonb_array_elements(p_check -> 'respuestas') x join public.modelo_check_lineas y on y.id = (x ->> 'linea_id')::bigint
                           where y.clase = 'PIEZA' and x ->> 'respuesta' = 'SI') then
    raise exception 'El check dice que no se ha cambiado ninguna pieza, pero hay piezas marcadas como cambiadas';
  end if;

  insert into public.trabajo_checks (trabajo_id, trabajo_equipo_id, equipo_id, check_id, ninguna_pieza, version_anterior, otro_modelo, repetido,
                                     clave_operacion, hecho_por, hecho_en)
  values (t.id, te.id, te.equipo_id, c.id, v_ninguna, c.baja_en is not null, c.modelo_id is distinct from v_modelo, coalesce(p_check -> 'repetido' = 'true', false),
          p_clave, p_autor, v_hecho)
  returning id into v_id;

  for l in select y.id, y.articulo_id, y.clase, x.x from jsonb_array_elements(p_check -> 'respuestas') x(x)
             join public.modelo_check_lineas y on y.id = (x.x ->> 'linea_id')::bigint order by y.orden loop
    v_pieza := null; v_aviso := null; v_causa := null; v_cantidad := null;
    if l.clase = 'PIEZA' then
      select * into tp from public.trabajo_piezas z where z.trabajo_equipo_id = te.id and z.articulo_id = l.articulo_id and z.baja_en is null;
      if l.x ->> 'respuesta' = 'SI' then
        v_causa := coalesce(l.x ->> 'causa', 'DESGASTE'); v_cantidad := coalesce((l.x ->> 'cantidad')::int, 1);
        if tp.id is not null and (tp.cantidad, tp.causa, tp.transporte_por) is not distinct from (v_cantidad::smallint, v_causa, l.x ->> 'transporte_por') then
          v_pieza := tp.id;                                              -- ya estaba anotada igual: vale
        elsif tp.id is not null and tp.revision is not null then
          v_pieza := tp.id; v_aviso := 'CARGO_REVISADO';                 -- la oficina ya decidió sobre ella: no se toca, y se ve
        else
          if tp.id is not null then
            perform public.fn_trabajo_pieza_quitar(md5(p_clave::text || ':quitar:' || l.id)::uuid, tp.id, p_autor, p_origen);
          end if;
          -- La línea que vio el técnico: si la pieza ya no está en el modelo, vale la última vez que estuvo.
          perform set_config('komto.check_linea', l.id::text, true);
          v_pieza := public.fn_trabajo_pieza_marcar(md5(p_clave::text || ':marcar:' || l.id)::uuid, te.id, l.articulo_id, v_cantidad, p_autor, p_origen,
                                                    v_causa, l.x ->> 'transporte_por');
          perform set_config('komto.check_linea', '', true);
        end if;
      elsif tp.id is not null then
        if l.x -> 'quitar' = 'true' and tp.revision is null then
          perform public.fn_trabajo_pieza_quitar(md5(p_clave::text || ':quitar:' || l.id)::uuid, tp.id, p_autor, p_origen);
        else
          v_pieza := tp.id; v_aviso := case when tp.revision is not null then 'CARGO_REVISADO' else 'SIGUE_ANOTADA' end;
        end if;
      end if;
    end if;
    insert into public.trabajo_check_respuestas (trabajo_check_id, trabajo_id, linea_id, respuesta, cantidad, causa, transporte_por, trabajo_pieza_id, aviso)
    values (v_id, t.id, l.id, l.x ->> 'respuesta', v_cantidad, v_causa, case when v_causa = 'TRANSPORTE' then l.x ->> 'transporte_por' end, v_pieza, v_aviso);
  end loop;

  -- «Ninguna» se dice expresamente: no se deduce de que no venga nada.
  if not v_ninguna and exists (select 1 from public.modelo_check_lineas y where y.check_id = c.id and y.clase = 'PIEZA')
     and not exists (select 1 from public.trabajo_piezas z where z.trabajo_equipo_id = te.id and z.baja_en is null) then
    raise exception 'Di qué piezas has cambiado o marca «No he cambiado ninguna pieza»';
  end if;
  return v_id;
end $$;
revoke all on function public.fn_trabajo_check_registrar(uuid, bigint, jsonb, uuid, text) from public, anon, authenticated;

-- fn_trabajo_pieza_marcar (20261224130000): solo cambia de dónde sale la pieza cuando llega con un check cuya línea ya no está en el modelo.
-- Se toca la definición vigente y se para si no se encuentra el punto.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_trabajo_pieza_marcar(uuid,bigint,bigint,integer,uuid,text,text,text)'::regprocedure);
  v_ancla text := $a$  if not found then raise exception 'Esa pieza no está en el escandallo del modelo del equipo'; end if;$a$;
  v_rama text := $a$  if not found and coalesce(current_setting('komto.check_linea', true), '') ~ '^[0-9]+$' then
    select x.* into mp from public.modelo_check_lineas l join public.modelo_checks c on c.id = l.check_id
      join public.modelo_piezas x on x.modelo_id = c.modelo_id and x.articulo_id = l.articulo_id
     where l.id = current_setting('komto.check_linea', true)::bigint and l.articulo_id = p_articulo_id
     order by (x.baja_en is null) desc, x.id desc limit 1;
  end if;
$a$;
begin
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 or position('komto.check_linea' in v_def) > 0 then
    raise exception 'fn_trabajo_pieza_marcar cambió: no se encuentra una sola vez la comprobación del escandallo';
  end if;
  execute replace(v_def, v_ancla, v_rama || v_ancla);
end;
$$;

-- fn_trabajo_equipo_terminar: la VIGENTE (se comprueba su huella) con un parámetro más, opcional, y una llamada antes de acabar. Todo lo
-- demás es el texto que ya había, tomado de la base. Quien la llame sin el check, igual que antes.
do $$
declare
  v_def text; v_nueva text;
  v_firma text := $a$p_origen text DEFAULT 'OFICINA'::text)$a$;
  v_fin text := E'    p_origen, p_autor);\n  return v_id;\nend';
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.fn_trabajo_equipo_terminar(uuid,bigint,date,integer,uuid,text)'::regprocedure)
     is distinct from '4040c7a98495baeb4250e825b00e0e9c' then
    raise exception 'fn_trabajo_equipo_terminar no es la que se esperaba: revisa qué ha cambiado antes de aplicar';
  end if;
  v_def := pg_get_functiondef('public.fn_trabajo_equipo_terminar(uuid,bigint,date,integer,uuid,text)'::regprocedure);
  v_nueva := replace(replace(v_def, v_firma, $a$p_origen text DEFAULT 'OFICINA'::text, p_check jsonb DEFAULT NULL::jsonb)$a$),
    v_fin, E'    p_origen, p_autor);\n  perform public.fn_trabajo_check_registrar(p_clave, v_id, p_check, p_autor, p_origen);\n  return v_id;\nend');
  if length(v_nueva) <> length(v_def) + length($a$, p_check jsonb DEFAULT NULL::jsonb$a$)
                        + length(E'  perform public.fn_trabajo_check_registrar(p_clave, v_id, p_check, p_autor, p_origen);\n') then
    raise exception 'fn_trabajo_equipo_terminar cambió: no se encuentra dónde guardar el check';
  end if;
  drop function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text);
  execute v_nueva;
end;
$$;
comment on function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text, jsonb) is
  'Termina un equipo (o parte de un bloque) y, en la misma transacción, guarda su check o por qué no lo hay.';
revoke all on function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text, jsonb) from public, anon;
grant execute on function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text, jsonb) to authenticated;

-- La cola del móvil: el check va dentro de `trabajo_equipo_terminar`. Sin él (móvil anterior), la función lo anota «sin check».
-- Si se viene de una vuelta atrás, se quita el aviso que esta deja para los checks que lleguen tarde.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_ancla text := $a$public.fn_trabajo_equipo_terminar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'fecha')::date,(a->>'cantidad')::integer,p_autor,p_origen)$a$;
  v_vuelta text := $a$if a->'check'->>'check_id' is not null then raise exception 'El check del equipo no está disponible ahora: vuelve a terminarlo y anota las piezas aparte'; end if; $a$;
begin
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception 'fn_movil_ejecutar cambió: no se encuentra una sola vez la llamada que termina un equipo';
  end if;
  execute replace(replace(v_def, v_vuelta, ''), v_ancla, left(v_ancla, -1) || $a$,a->'check')$a$);
end;
$$;

-- Rectificar un equipo terminado: su check deja de ser el vigente y se conserva. Al volver a terminarlo se hace otro.
create function public.fn_rectificacion_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.tabla = 'trabajo_equipos' then
    update public.trabajo_checks set baja_en = now(), rectificacion_id = new.id where trabajo_equipo_id = new.registro_id and baja_en is null;
  end if;
  return new;
end $$;
revoke all on function public.fn_rectificacion_check() from public, anon, authenticated;
create trigger rectificaciones_check after insert on public.rectificaciones for each row execute function public.fn_rectificacion_check();

-- ---------------------------------------------------------------------------
-- 6. Lo que ve la oficina: cada equipo terminado con su check o por qué no lo tiene, y los checks anteriores a una rectificación.
--    Los terminados sin registro propio también salen: identificado después de terminarse (vale el motivo del bloque), cambiado por otro en
--    la visita (INTERCAMBIO) o terminado antes de que existiera el check (ANTERIOR).
-- ---------------------------------------------------------------------------
-- El nombre de un artículo, sin su precio: el técnico no lee la tabla `articulos` (20261224140000) y tiene que ver qué piezas anotó.
create or replace function public.fn_articulo_descripcion(p_articulo_id bigint)
returns text language sql stable security definer set search_path = '' as $$
  select a.descripcion from public.articulos a where a.id = p_articulo_id and public.fn_mi_rol() is not null $$;
revoke all on function public.fn_articulo_descripcion(bigint) from public, anon;
grant execute on function public.fn_articulo_descripcion(bigint) to authenticated;

create view public.v_trabajo_checks with (security_invoker = true) as
  with filas as (
    select tc.id as trabajo_check_id, tc.trabajo_id, tc.trabajo_equipo_id, tc.equipo_id, tc.check_id, tc.sin_check, tc.ninguna_pieza, tc.version_anterior,
           tc.otro_modelo, tc.repetido, tc.hecho_por, tc.hecho_en, tc.registrado_en, tc.baja_en, te.cantidad, te.terminado_en
      from public.trabajo_checks tc join public.trabajo_equipos te on te.id = tc.trabajo_equipo_id
     where tc.baja_en is not null or not te.anulado
    union all
    select null, te.trabajo_id, te.id, te.equipo_id, null,
           case when te.retirado_equipo_id is not null then 'INTERCAMBIO' else coalesce(b.sin_check, 'ANTERIOR') end,
           false, false, false, false, null, null, null, null, te.cantidad, te.terminado_en
      from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
      left join public.trabajo_checks b on b.trabajo_equipo_id = te.origen_fila and b.sin_check is not null and b.baja_en is null
     where te.situacion in ('TERMINADO', 'ENTREGADO') and not te.anulado and public.fn_trabajo_lleva_check(t.tipo) and t.estado <> 'ANULADO'
       and not exists (select 1 from public.trabajo_checks x where x.trabajo_equipo_id = te.id and x.baja_en is null)
  )
  select f.*, e.modelo, e.numero_serie, c.version, u.nombre as hecho_por_nombre,
         (select coalesce(jsonb_agg(jsonb_build_object('descripcion', l.descripcion, 'clase', l.clase, 'obligatorio', l.obligatorio, 'respuesta', r.respuesta,
                                                       'cantidad', r.cantidad, 'causa', r.causa, 'transporte_por', r.transporte_por, 'aviso', r.aviso,
                                                       'quitada', r.respuesta = 'SI' and tp.baja_en is not null) order by l.orden), '[]')
            from public.modelo_check_lineas l
            left join public.trabajo_check_respuestas r on r.linea_id = l.id and r.trabajo_check_id = f.trabajo_check_id
            left join public.trabajo_piezas tp on tp.id = r.trabajo_pieza_id
           where l.check_id = f.check_id) as lineas,
         -- Piezas anotadas en el equipo que no salen en el check (antes, después o con el panel «Piezas cambiadas»).
         (select coalesce(jsonb_agg(jsonb_build_object('descripcion', public.fn_articulo_descripcion(tp.articulo_id), 'cantidad', tp.cantidad, 'causa', tp.causa) order by tp.id), '[]')
            from public.trabajo_piezas tp
           where f.baja_en is null and tp.trabajo_equipo_id = f.trabajo_equipo_id and tp.baja_en is null
             and not exists (select 1 from public.trabajo_check_respuestas r where r.trabajo_check_id = f.trabajo_check_id and r.trabajo_pieza_id = tp.id)) as otras
    from filas f
    left join public.equipos e on e.id = f.equipo_id
    left join public.modelo_checks c on c.id = f.check_id
    left join public.usuarios u on u.id = f.hecho_por;
comment on view public.v_trabajo_checks is
  'Equipos terminados con su check, o por qué no lo tienen (sin_check). Con baja_en, el check anterior a una rectificación. Sin precios.';
revoke all on public.v_trabajo_checks from public, anon, authenticated;
grant select on public.v_trabajo_checks to authenticated;
