-- KO-MTO · Encargo #320 · Firma del cliente en el móvil al recoger y al entregar (justificante).
-- · Un justificante por operación de recogida o de entrega (la clave de ese registro): firma del cliente
--   (PNG en el depósito privado «firmas») o «Sin firma» con motivo. Nunca se atribuye una firma que no hay.
-- · Acredita ESA recogida o entrega: guarda la fecha de la operación y el conjunto de equipos registrado
--   (copia de las filas en ese momento). Una entrega parcial tiene su propio justificante.
-- · Idempotente por clave: reintentar no duplica el justificante, ni la recogida, ni la entrega.
--   Si la operación aún no consta en el servidor, error «todavía no está registrada» y el móvil reintenta.
-- · Lectura: técnico, solo de sus trabajos; oficina y administración, todos. Sin enlaces públicos: el
--   depósito es privado y solo deja ver a esos perfiles. Nadie cambia ni borra (sin update ni delete).
-- · No toca vencimientos ni pedidos. fn_trabajo_entregar solo añade a su evento las filas entregadas ('ids').
-- Permisos nuevos (depósito y tabla nuevos): requiere el «aprobado» de administración para producción.
-- · #322 (Adenda 01): guarda el TEXTO exacto que se enseñó y aceptó el cliente (texto_aceptado). Las anotaciones
--   anteriores que no lo traen quedan sin texto (se sabe que vieron el texto general de entonces).
-- · #322 (vuelta autorizada 13/12 14:54): el justificante conserva las unidades de SU operación y no se duplica:
--   - los registros de una misma operación van uno detrás de otro (bloqueo por operación): un reintento que llega
--     mientras el primero aún no ha terminado encuentra el ya hecho y devuelve el mismo, sin error de duplicado;
--   - un reintento con la misma clave y otras unidades (cantidad o filas) se rechaza, como con otro texto;
--   - una recogida sin filas del móvil (anotaciones anteriores) toma las filas que movió ESA recogida (su evento),
--     no las de otra recogida del mismo trabajo; sin ese detalle (recogidas antiguas), como antes.
-- · fn_capacidad_justificantes: el móvil solo ofrece la firma si el servidor ya tiene todo esto; si no, la
--   recogida y la entrega se anotan como siempre.
-- Repositorio público: sin datos.

create table public.justificantes (
  id                bigint generated always as identity primary key,
  clave_operacion   uuid not null unique,                    -- la del justificante (reintentos)
  operacion_clave   uuid not null unique,                    -- la del registro de recogida o entrega
  tipo              text not null check (tipo in ('RECOGIDA', 'ENTREGA')),
  trabajo_id        bigint not null references public.trabajos (id),
  fecha             date not null,                           -- la de la recogida o entrega
  firmado           boolean not null,
  ruta_storage      text,
  motivo_sin_firma  text,
  cantidad_firmada  integer not null check (cantidad_firmada > 0),   -- lo que vio el cliente al firmar
  equipos           jsonb not null default '[]',             -- filas registradas: id, equipo, modelo, serie, cantidad
  -- Lo que vio el cliente al firmar, tal cual lo mostró el móvil (texto y cantidad de cada línea). No cambia aunque
  -- la ficha del trabajo cambie antes de sincronizar (P1 de revisión sobre 7efbf50).
  equipos_vistos    jsonb not null default '[]' check (jsonb_typeof(equipos_vistos) = 'array'),
  -- #322: el texto que vio y aceptó el cliente, tal cual (sin él: anotación anterior a este dato).
  -- #322: lo que movió de verdad la recogida (su evento), para cruzarlo con lo firmado. Null: entrega o anterior.
  equipos_movidos   jsonb,
  texto_aceptado    text check (texto_aceptado is null or length(texto_aceptado) between 1 and 2000),
  -- #322 (turno de Dot, 14/12): qué acredita la FIRMA, sin textos nuevos. Solo un justificante firmado acredita algo:
  -- recogida = TRASLADO (autoriza llevarse los equipos indicados) y, solo en un mantenimiento firmado con la cláusula
  -- de renovación idéntica a la del móvil, ENCARGO (el pedido de renovación de ese texto); entrega = DEVOLUCION. «Sin firma» deja constancia del
  -- movimiento y de su motivo, pero no acredita consentimiento ni encargo (acredita vacío).
  acredita          text[] not null default '{}'
                    check (acredita <@ array['TRASLADO', 'ENCARGO', 'DEVOLUCION']::text[]),
  -- De dónde salen los equipos: OPERACION (los de ESA recogida o entrega: los del móvil o los de su evento, aunque la
  -- lista esté vacía) o SIN_DETALLE (recogida antigua sin detalle: no se atribuyen los equipos del plan; lista vacía).
  detalle_equipos   text not null default 'OPERACION' check (detalle_equipos in ('OPERACION', 'SIN_DETALLE')),
  creado_por        uuid not null references public.usuarios (id),
  creado_en         timestamptz not null default now(),
  check ((firmado and ruta_storage is not null and motivo_sin_firma is null)
      or (not firmado and ruta_storage is null and length(trim(coalesce(motivo_sin_firma, ''))) >= 3))
);
create index justificantes_trabajo_idx on public.justificantes (trabajo_id);
create index justificantes_creado_por_idx on public.justificantes (creado_por);

alter table public.justificantes enable row level security;
revoke all on public.justificantes from anon;
revoke insert, update, delete, truncate on public.justificantes from authenticated;
grant select on public.justificantes to authenticated;
create policy oficina_lee on public.justificantes for select to authenticated
  using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.justificantes for select to authenticated
  using ((select public.fn_es_tecnico()) and public.fn_trabajo_es_mio(trabajo_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('firmas', 'firmas', false, 1048576, array['image/png'])
on conflict (id) do nothing;

-- ¿Puede quien llama usar esta ruta del depósito «firmas»? Forma: <trabajo_id>/<clave>.png.
create function public.fn_firma_permitida(p_ruta text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_registro text := split_part(p_ruta, '/', 1);
  v_fichero  text := split_part(p_ruta, '/', 2);
  v_id       bigint;
begin
  if p_ruta is null or split_part(p_ruta, '/', 3) <> ''
     or v_registro !~ '^[0-9]{1,18}$'
     or v_fichero !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$' then
    return false;
  end if;
  v_id := v_registro::bigint;
  if public.fn_es_oficina() then
    return exists (select 1 from public.trabajos t where t.id = v_id);
  end if;
  if public.fn_es_tecnico() then
    return public.fn_trabajo_es_mio(v_id);
  end if;
  return false;
end $$;
revoke all on function public.fn_firma_permitida(text) from public, anon;
grant execute on function public.fn_firma_permitida(text) to authenticated;   -- la usan las políticas

create policy firmas_sube on storage.objects for insert to authenticated
  with check (bucket_id = 'firmas' and (select public.fn_firma_permitida(name)));
create policy firmas_ve on storage.objects for select to authenticated
  using (bucket_id = 'firmas' and (select public.fn_firma_permitida(name)));

-- Entrega (#320): el evento guarda también QUÉ filas entregó esa operación ('ids'), para que el justificante de
-- una entrega parcial acredite exactamente sus equipos (dos entregas del mismo día y tamaño no se confunden).
-- Resto idéntico a 20261207170000_entrega_fecha.sql (misma firma, mismos permisos).
create or replace function public.fn_trabajo_entregar(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
  p_filas bigint[] default null,          -- null = todas las filas terminadas del trabajo
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_n      integer;
  v_filas  bigint[];
  v_malas  bigint[];
  v_quien  record;
  v_hoy    date;
  v_ids    bigint[];
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::integer;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);   -- bloquea el trabajo

  -- Fecha de entrega (#247): no futura; hasta 30 días atrás salvo administración, sin límite. «Hoy» es el día
  -- en España según el SERVIDOR (no la hora del móvil, que la pone el dispositivo y no sirve para un límite).
  -- `komto.hoy_pruebas` solo lo fijan las pruebas pgTAP (fechas fijas); la API no puede fijar ajustes.
  select * into v_quien from public.fn_autor_rol(p_autor);
  v_hoy := coalesce(nullif(current_setting('komto.hoy_pruebas', true), '')::date, (now() at time zone 'Europe/Madrid')::date);
  if p_fecha is null then
    raise exception 'Falta la fecha de entrega';
  end if;
  if p_fecha > v_hoy then
    raise exception 'La fecha de entrega no puede ser posterior a hoy';
  end if;
  if v_quien.rol is distinct from 'administracion' and p_fecha < v_hoy - 30 then
    raise exception 'Solo administración puede registrar una entrega de hace más de 30 días';
  end if;

  if p_filas is not null then
    select array_agg(distinct f order by f) into v_filas from unnest(p_filas) f where f is not null;
    if v_filas is null then
      raise exception 'No hay equipos terminados que entregar';
    end if;
    perform 1 from public.trabajo_equipos te where te.id = any (v_filas) for update;
    select array_agg(f order by f) into v_malas
    from unnest(v_filas) f
    where not exists (select 1 from public.trabajo_equipos te
                      where te.id = f and te.trabajo_id = p_trabajo_id
                        and not te.anulado and te.situacion = 'TERMINADO');
    if v_malas is not null then
      raise exception 'Algún equipo ya no se puede entregar (ha cambiado desde que se anotó): %',
        array_to_string(v_malas, ', ');
      -- Código por defecto (P0001 → HTTP 400): la cola del móvil lo trata como RECHAZO visible.
      -- No se usa 40001, que la API traduce a 409 y la cola tomaría por «ya registrado».
    end if;
  end if;

  if exists (select 1 from public.trabajo_equipos te
             where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
               and (v_filas is null or te.id = any (v_filas)) and te.terminado_en > p_fecha) then
    raise exception 'No se puede entregar antes de terminar';
  end if;

  with u as (
    update public.trabajo_equipos te
       set situacion = 'ENTREGADO', entregado_en = p_fecha, actualizado_por = p_autor, actualizado_en = now()
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
       and (v_filas is null or te.id = any (v_filas))
    returning te.id)
  select count(*)::integer, array_agg(u.id order by u.id) into v_n, v_ids from u;
  if v_n = 0 then
    raise exception 'No hay equipos terminados que entregar';
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_entregar', 'trabajos', v_n::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'fecha', p_fecha, 'filas', v_n, 'ids', to_jsonb(v_ids)), p_origen, p_autor);
  return v_n;
end $$;

-- Registrar el justificante de una recogida o entrega ya registrada (idempotente por clave).
--   p_operacion  clave del registro de recogida (trabajo_recoger) o entrega (trabajo_entregar)
--   p_filas      filas que se le mostraron al cliente (en una entrega, las entregadas en ESA operación)
--   p_cantidad   unidades que vio el cliente
--   p_ruta       firma subida (<trabajo_id>/<p_clave>.png), o null si «Sin firma»
--   p_motivo     motivo de «Sin firma» (obligatorio sin firma; prohibido con firma)
create function public.fn_justificante_registrar(
  p_clave uuid, p_operacion uuid, p_filas bigint[], p_cantidad integer,
  p_ruta text default null, p_motivo text default null,
  p_autor uuid default null, p_origen text default 'MOVIL',
  p_vistos jsonb default null, p_texto text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien   record;
  v_j       public.justificantes;
  v_ev      public.eventos;
  v_trabajo bigint;
  v_tipo    text;
  v_fecha   date;
  v_filas   bigint[];
  v_equipos jsonb;
  v_motivo  text := nullif(trim(coalesce(p_motivo, '')), '');
  v_vistos  jsonb;
  v_acredita text[];
  v_detalle text := 'OPERACION';
  v_clausula constant text := 'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.';
begin
  if p_texto is not null and length(btrim(p_texto)) > 2000 then
    raise exception 'El texto del justificante es demasiado largo';
  end if;
  -- Lo que vio el cliente: lista de {texto, cantidad} (máx. 500 líneas, texto de 1 a 200 caracteres, cantidad > 0).
  if p_vistos is not null and jsonb_typeof(p_vistos) <> 'array' then
    raise exception 'La lista de equipos que vio el cliente no es válida';
  end if;
  if jsonb_array_length(coalesce(p_vistos, '[]')) > 500 or exists (
       select 1 from jsonb_array_elements(coalesce(p_vistos, '[]')) x
        where jsonb_typeof(x) <> 'object' or length(btrim(coalesce(x ->> 'texto', ''))) not between 1 and 200
           or coalesce(x ->> 'cantidad', '') !~ '^[0-9]{1,4}$' or (x ->> 'cantidad')::integer <= 0
           or (x ? 'equipo_id' and jsonb_typeof(x -> 'equipo_id') <> 'null' and coalesce(x ->> 'equipo_id', '') !~ '^[1-9][0-9]{0,17}$')) then
    raise exception 'La lista de equipos que vio el cliente no es válida';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('texto', btrim(x ->> 'texto'), 'cantidad', (x ->> 'cantidad')::integer)
                            || case when x ->> 'equipo_id' ~ '^[1-9][0-9]{0,17}$'
                                    then jsonb_build_object('equipo_id', (x ->> 'equipo_id')::bigint) else '{}'::jsonb end
                            order by o), '[]')
    into v_vistos from jsonb_array_elements(coalesce(p_vistos, '[]')) with ordinality as t(x, o);

  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.autor is null then
    raise exception 'Hace falta una sesión para registrar el justificante';
  end if;

  -- Un registro de cada vez por operación: el reintento simultáneo espera y encuentra el ya hecho.
  perform pg_advisory_xact_lock(320, hashtext(coalesce(p_operacion::text, '')));
  select coalesce(array_agg(distinct f order by f), '{}') into v_filas from unnest(coalesce(p_filas, '{}')) f where f is not null;

  -- Reintento: misma clave → mismo justificante (y solo el de quien lo registró), con las mismas unidades.
  select * into v_j from public.justificantes j where j.clave_operacion = p_clave;
  if found then
    if v_j.operacion_clave is distinct from p_operacion or v_j.ruta_storage is distinct from p_ruta
       or v_j.cantidad_firmada is distinct from p_cantidad
       or (cardinality(v_filas) > 0 and v_filas is distinct from
             (select coalesce(array_agg((x ->> 'id')::bigint order by (x ->> 'id')::bigint), '{}')
                from jsonb_array_elements(v_j.equipos) x))
       or v_j.motivo_sin_firma is distinct from v_motivo or v_j.creado_por is distinct from v_quien.autor
       or v_j.equipos_vistos is distinct from v_vistos
       or v_j.texto_aceptado is distinct from nullif(btrim(p_texto), '') then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_j.id;
  end if;

  if (p_ruta is null) = (v_motivo is null) then
    raise exception 'El justificante lleva la firma del cliente o el motivo de «Sin firma» (uno de los dos)';
  end if;
  if v_motivo is not null and length(v_motivo) < 3 then
    raise exception 'Escribe el motivo de «Sin firma»';
  end if;
  if p_cantidad is null or p_cantidad <= 0 then
    raise exception 'El justificante tiene que incluir algún equipo';
  end if;

  select * into v_ev from public.eventos e where e.clave_operacion = p_operacion;
  if not found then
    raise exception 'La recogida o entrega todavía no está registrada: vuelve a intentarlo';
  end if;
  if v_ev.tipo not in ('trabajo_recoger', 'trabajo_entregar') then
    raise exception 'El justificante solo es de una recogida o de una entrega';
  end if;
  v_tipo := case v_ev.tipo when 'trabajo_recoger' then 'RECOGIDA' else 'ENTREGA' end;
  -- La recogida guarda el trabajo en registro_id; la entrega, en datos.trabajo_id (su registro_id es el nº de filas).
  v_trabajo := case when v_ev.tipo = 'trabajo_recoger' and v_ev.registro_id ~ '^[0-9]{1,18}$' then v_ev.registro_id::bigint
                    when v_ev.datos ->> 'trabajo_id' ~ '^[0-9]{1,18}$' then (v_ev.datos ->> 'trabajo_id')::bigint end;
  if v_trabajo is null then
    raise exception 'No se sabe de qué trabajo es esa recogida o entrega';
  end if;
  v_fecha := coalesce((v_ev.datos ->> 'fecha')::date, (v_ev.ocurrido_en at time zone 'Europe/Madrid')::date);

  -- Oficina y administración: cualquiera. Técnico: solo sus trabajos (los suyos o sin técnico, como fn_trabajo_es_mio).
  if not (v_quien.rol in ('oficina', 'administracion')
          or (v_quien.rol = 'tecnico' and exists (select 1 from public.trabajos t where t.id = v_trabajo
                                                  and (t.tecnico_id = v_quien.autor or t.tecnico_id is null)))) then
    raise exception 'No puedes registrar el justificante de este trabajo';
  end if;
  if exists (select 1 from public.justificantes j where j.operacion_clave = p_operacion) then
    raise exception 'Esta recogida o entrega ya tiene su justificante';
  end if;

  if exists (select 1 from unnest(v_filas) f
             where not exists (select 1 from public.trabajo_equipos te where te.id = f and te.trabajo_id = v_trabajo)) then
    raise exception 'Algún equipo del justificante no es de este trabajo';
  end if;
  if v_tipo = 'ENTREGA' then
    -- Las filas de ESTA entrega: todas entregadas en su fecha y tantas como registró la operación.
    -- Con 'ids' en el evento (entregas desde esta migración), exactamente esas; sin él (entregas anteriores), las
    -- comprobaciones de siempre: entregadas en su fecha y tantas como registró la operación.
    if cardinality(v_filas) = 0
       or (v_ev.datos ? 'ids' and v_filas is distinct from
             (select coalesce(array_agg(x::bigint order by x::bigint), '{}') from jsonb_array_elements_text(v_ev.datos -> 'ids') x))
       or cardinality(v_filas) <> coalesce((v_ev.datos ->> 'filas')::integer, -1)
       or exists (select 1 from public.trabajo_equipos te where te.id = any (v_filas)
                  and (te.anulado or te.situacion <> 'ENTREGADO' or te.entregado_en is distinct from v_fecha)) then
      raise exception 'Los equipos del justificante no coinciden con los de esa entrega';
    end if;
  elsif cardinality(v_filas) = 0 and jsonb_typeof(v_ev.datos -> 'equipos') = 'array' then
    -- Recogida sin filas del móvil: las que movió ESA recogida (su evento), no las de otra recogida del trabajo.
    select coalesce(array_agg(distinct te.id order by te.id), '{}') into v_filas
      from jsonb_array_elements(v_ev.datos -> 'equipos') x
      join public.trabajo_equipos te on te.id = (x ->> 'fila')::bigint and te.trabajo_id = v_trabajo;
  elsif cardinality(v_filas) = 0 then
    -- Recogida sin filas del móvil y sin detalle en su evento (recogidas antiguas): no se sabe qué movió. No se
    -- atribuyen los equipos del plan o del trabajo: lista vacía y SIN_DETALLE (antes se tomaban todas las filas).
    -- Con filas del móvil se guardan EXACTAMENTE esas (las que se enseñaron al firmar), aunque la ficha haya cambiado
    -- antes de sincronizar (P1 de revisión sobre 5bfaf38); ya se ha comprobado que son de este trabajo.
    v_detalle := 'SIN_DETALLE';
  end if;

  -- La unidad real de cada línea (equipo, modelo y serie). En una entrega, además, si es el MISMO equipo que se recogió
  -- en esa fila (según el evento de su recogida) o un EQUIVALENTE revisado (otro equipo, o la fila tiene un equipo
  -- retirado por intercambio o sustitución, #177); sin unidad identificada o sin constancia de lo recogido: SIN_CONSTANCIA.
  select coalesce(jsonb_agg(jsonb_build_object('id', te.id, 'equipo_id', te.equipo_id, 'modelo', e.modelo,
                                                'numero_serie', e.numero_serie, 'cantidad', te.cantidad)
                            || case when v_tipo = 'ENTREGA' then jsonb_build_object(
                                 'entrega', case when te.equipo_id is null then 'SIN_CONSTANCIA'
                                                 when r.recogido is not null and r.recogido = te.equipo_id then 'MISMO'
                                                 when r.recogido is not null or te.retirado_equipo_id is not null then 'EQUIVALENTE'
                                                 else 'SIN_CONSTANCIA' end,
                                 'recogido_equipo_id', case when te.equipo_id is not null
                                                             and coalesce(r.recogido, te.retirado_equipo_id) is distinct from te.equipo_id
                                                            then coalesce(r.recogido, te.retirado_equipo_id) end)
                                    else '{}'::jsonb end
                            order by te.id), '[]')
    into v_equipos
    from public.trabajo_equipos te
    left join public.equipos e on e.id = te.equipo_id
    left join lateral (
      select (x ->> 'equipo_id')::bigint as recogido
        from public.eventos ev, jsonb_array_elements(case when jsonb_typeof(ev.datos -> 'equipos') = 'array'
                                                          then ev.datos -> 'equipos' else '[]'::jsonb end) x
       where ev.tipo = 'trabajo_recoger' and ev.tabla = 'trabajos' and ev.registro_id = te.trabajo_id::text
         and x ->> 'fila' ~ '^[0-9]{1,18}$' and (x ->> 'fila')::bigint = te.id
         and x ->> 'equipo_id' ~ '^[0-9]{1,18}$'
       order by ev.id desc limit 1) r on true
   where te.id = any (v_filas);
  v_acredita := case when p_ruta is null then '{}'::text[]          -- sin firma: constancia y motivo, nada acreditado
                     when v_tipo = 'ENTREGA' then array['DEVOLUCION']
                     -- P1 de R13 sobre 38136e1: ENCARGO solo con la cláusula de renovación aceptada, idéntica a la que
                     -- enseña el móvil (TEXTO_RECOGIDA_MANTENIMIENTO). El texto general o cualquier otro: solo TRASLADO.
                     when btrim(coalesce(p_texto, '')) = v_clausula
                          and exists (select 1 from public.trabajos t where t.id = v_trabajo and t.tipo = 'MANTENIMIENTO')
                       then array['TRASLADO', 'ENCARGO']
                     else array['TRASLADO'] end;

  if p_ruta is not null then
    if p_ruta <> (v_trabajo::text || '/' || p_clave::text || '.png') then
      raise exception 'La ruta de la firma no corresponde a su trabajo y su clave';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'firmas' and o.name = p_ruta) then
      raise exception 'La firma todavía no está subida: vuelve a intentarlo';
    end if;
  end if;

  insert into public.justificantes (clave_operacion, operacion_clave, tipo, trabajo_id, fecha, firmado, ruta_storage,
                                    motivo_sin_firma, cantidad_firmada, equipos, equipos_vistos, equipos_movidos, texto_aceptado, acredita, detalle_equipos, creado_por)
  values (p_clave, p_operacion, v_tipo, v_trabajo, v_fecha, p_ruta is not null, p_ruta, v_motivo, p_cantidad,
          v_equipos, v_vistos, case when v_tipo = 'RECOGIDA' then v_ev.datos -> 'equipos' end, nullif(btrim(p_texto), ''), v_acredita, v_detalle, v_quien.autor)
  returning * into v_j;

  perform public.fn_evento_registrar(
    p_clave, 'justificante_registrar', 'justificantes', v_j.id::text,
    jsonb_build_object('trabajo_id', v_trabajo, 'tipo', v_tipo, 'operacion', p_operacion, 'firmado', v_j.firmado),
    p_origen, v_quien.autor);
  return v_j.id;
end $$;

revoke all on function public.fn_justificante_registrar(uuid, uuid, bigint[], integer, text, text, uuid, text, jsonb, text) from public, anon;
grant execute on function public.fn_justificante_registrar(uuid, uuid, bigint[], integer, text, text, uuid, text, jsonb, text) to authenticated;

-- #322: el móvil pregunta si el servidor guarda justificantes, sin llamar a nada que escriba.
create function public.fn_capacidad_justificantes()
returns boolean language sql stable security invoker set search_path = ''
as $$ select true $$;
revoke all on function public.fn_capacidad_justificantes() from public, anon;
grant execute on function public.fn_capacidad_justificantes() to authenticated;
