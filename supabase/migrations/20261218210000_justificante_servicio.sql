-- KO-MTO · F-17 · Justificante firmado del mantenimiento hecho en el centro.
--
-- El problema (visto en producción el 18/12/2026): en un mantenimiento en el centro la app no ofrecía
-- firmar. Ese día se registraron ocho justificantes firmados —todos de recogidas y entregas— y del
-- único mantenimiento en centro de la jornada, ninguno. El servicio queda sin ninguna prueba de que
-- se hizo, y es justo el caso donde más falta hace: el técnico trabaja delante del cliente, no se
-- lleva nada, y cuando se va no queda rastro firmado de la visita.
--
-- La base tampoco lo permitía: `justificantes_tipo_check` solo admitía RECOGIDA y ENTREGA.
--
-- Qué cambia aquí:
-- · tipo admite además SERVICIO (el mantenimiento hecho en el centro).
-- · `acredita` admite además SERVICIO: una firma de este tipo acredita que el servicio se prestó
--   sobre los equipos indicados. No es un traslado (nada se mueve) ni una devolución.
-- · `fn_justificante_registrar` acepta la operación `trabajo_registrar_resultado`, además de la
--   recogida y la entrega.
-- · `fn_capacidad_justificante_servicio`: el móvil pregunta por ESTA capacidad antes de ofrecer la
--   firma del servicio. No vale la capacidad general de justificantes: un servidor con la versión
--   anterior la responde que sí y luego rechaza el tipo SERVICIO, y un rechazo no se reintenta.
--
-- Lo que NO cambia: permisos, políticas, depósito de firmas, ni el comportamiento de recogidas y
-- entregas. Un justificante sigue sin poder cambiarse ni borrarse, y sigue siendo uno por operación.
-- Repositorio público: sin datos.

-- 1. Los dos límites de la tabla.
alter table public.justificantes drop constraint justificantes_tipo_check;
alter table public.justificantes add constraint justificantes_tipo_check
  check (tipo in ('RECOGIDA', 'ENTREGA', 'SERVICIO'));

alter table public.justificantes drop constraint justificantes_acredita_check;
alter table public.justificantes add constraint justificantes_acredita_check
  check (acredita <@ array['TRASLADO', 'ENCARGO', 'DEVOLUCION', 'SERVICIO']::text[]);

-- 2. La función, con la tercera operación.
-- Igual que en 20261213050000_justificantes.sql salvo donde se indica «F-17».
create or replace function public.fn_justificante_registrar(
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
  -- F-17: además de la recogida y la entrega, el resultado de un mantenimiento hecho en el centro.
  if v_ev.tipo not in ('trabajo_recoger', 'trabajo_entregar', 'trabajo_registrar_resultado') then
    raise exception 'El justificante solo es de una recogida, una entrega o un servicio hecho en el centro';
  end if;
  v_tipo := case v_ev.tipo
              when 'trabajo_recoger'  then 'RECOGIDA'
              when 'trabajo_entregar' then 'ENTREGA'
              else 'SERVICIO' end;
  -- La recogida guarda el trabajo en registro_id; la entrega y el resultado, en datos.trabajo_id (su registro_id
  -- es el nº de filas y el id del servicio, respectivamente).
  v_trabajo := case when v_ev.tipo = 'trabajo_recoger' and v_ev.registro_id ~ '^[0-9]{1,18}$' then v_ev.registro_id::bigint
                    when v_ev.datos ->> 'trabajo_id' ~ '^[0-9]{1,18}$' then (v_ev.datos ->> 'trabajo_id')::bigint end;
  if v_trabajo is null then
    raise exception 'No se sabe de qué trabajo es esa recogida o entrega';
  end if;
  v_fecha := coalesce((v_ev.datos ->> 'fecha')::date, (v_ev.ocurrido_en at time zone 'Europe/Madrid')::date);

  -- F-17: el justificante de servicio es solo del mantenimiento hecho en el CENTRO. Un resultado de un
  -- trabajo de taller no lo lleva: allí lo que se firma es la entrega.
  if v_tipo = 'SERVICIO' and not exists (
       select 1 from public.trabajos t
        where t.id = v_trabajo and t.tipo = 'MANTENIMIENTO' and t.donde_se_hace = 'CENTRO') then
    raise exception 'El justificante de servicio es solo de un mantenimiento hecho en el centro';
  end if;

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
  elsif v_tipo = 'SERVICIO' then
    -- F-17: en el centro los equipos no se mueven, así que no hay nada que cuadrar con un traslado: valen las
    -- filas que se le enseñaron al cliente (ya se ha comprobado arriba que son de este trabajo). Un trabajo sin
    -- equipos contados (nivel «sin cantidad») firma sin lista: queda la cantidad que escribió el técnico.
    if cardinality(v_filas) = 0 then
      v_detalle := 'SIN_DETALLE';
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
                     -- F-17: la firma de un servicio en el centro acredita que el mantenimiento se prestó sobre
                     -- esos equipos. Nada se traslada ni se devuelve, así que no lleva TRASLADO ni DEVOLUCION.
                     when v_tipo = 'SERVICIO' then array['SERVICIO']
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

-- 3. La capacidad propia del justificante de servicio (P1 del dictamen de #525).
-- Igual que fn_capacidad_justificantes, pero solo existe desde esta migración: un servidor anterior
-- responde «no existe la función» y el móvil, con eso, no ofrece la firma del servicio en vez de
-- encolar una que ese servidor rechazaría definitivamente.
create function public.fn_capacidad_justificante_servicio()
returns boolean language sql stable security invoker set search_path = ''
as $$ select true $$;
revoke all on function public.fn_capacidad_justificante_servicio() from public, anon;
grant execute on function public.fn_capacidad_justificante_servicio() to authenticated;
