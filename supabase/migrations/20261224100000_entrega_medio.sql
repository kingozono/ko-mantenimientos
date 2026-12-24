-- Entrega por mensajería · medio de la entrega (encargo de administración, 22/12/2026 13:06: «Este trabajo terminado se ha
-- enviado por mensajería, por eso no hay firma. Revisar y mejorar las entregas por mensajería»).
--
-- Hasta ahora la entrega solo admitía el justificante con firma del cliente o «Sin firma» con motivo. Esta migración añade el
-- MEDIO de la entrega, espejo del origen de la entrada al taller (fn_trabajo_recibir):
--   EN_MANO         (por defecto en la app) la entregamos nosotros: firma o «Sin firma» con motivo, como hasta ahora.
--   RECOGE_CLIENTE  lo recoge el cliente en el taller: firma o «Sin firma» con motivo.
--   MENSAJERIA      por mensajería o agencia nuestra: SIN firma ni justificante; agencia obligatoria, nº de seguimiento o
--                   expedición opcional; la fecha de entrega es la de envío (D-T3 = A: entregado al dárselo a la agencia).
--                   Crea el transporte de SALIDA «en camino» (tabla transportes, la de D-T1), cuya llegada se confirma después
--                   con fn_transporte_llegada como cualquier otro envío. Solo oficina y administración.
--
-- REHECHA el 24/12/2026 (antes 20261222130000, nunca aplicada). La versión anterior copiaba ENTERA fn_movil_ejecutar desde una
-- definición antigua: aplicada después de #609 habría borrado de la cola del móvil «trabajo_equipo_diagnosticar» (y, sin la
-- copia que llevaba, «recepcion_directa» de #585). Ahora ninguna función de otros se copia a ciegas: se parte SIEMPRE de la
-- definición vigente en la base al aplicar y, si no es la que se espera, la migración se para sin cambiar nada.
--
-- Qué cambia (sin cambios destructivos):
--   1. justificantes.medio_entrega (nueva, opcional): el medio de la entrega que acredita (EN_MANO o RECOGE_CLIENTE). Null en
--      recogidas y en entregas sin medio indicado. Los justificantes que ya existen no se tocan.
--   2. fn_trabajo_entregar con 9 parámetros (nueva sobrecarga, mismo nombre: fn_evento_existente identifica la operación por el
--      nombre de la función): el cuerpo es el de la definición vigente (20261221110000_recibir_trabajo_en_centro.sql, sección 7,
--      criterio de custodia) más el medio. Como aquí sí se escribe el cuerpo entero, antes se comprueba la HUELLA de la vigente:
--      si alguien la ha cambiado, se para. Reintento por clave y evento: con la misma clave devuelve lo mismo y, si el medio, la
--      agencia o el nº de seguimiento no son los de la primera vez, «La clave … ya se usó con otros datos».
--   3. fn_trabajo_entregar de 6 parámetros: misma firma y permisos; ahora llama a la de 9 sin medio (null), así que
--      fn_transporte_enviar y cualquier otra llamada anterior se comportan exactamente igual que antes.
--   4. fn_movil_ejecutar: se cambia SOLO la llamada de la rama 'trabajo_entregar', que pasa medio, agencia y seguimiento (sin
--      ellos, como antes). Al terminar se comprueba que la lista de operaciones de la cola es la misma que había.
--   5. fn_justificante_registrar: se añaden SOLO tres trozos (rechazo del justificante de una entrega por mensajería, y la
--      columna medio_entrega con su valor).
--   6. fn_capacidad_entrega_medio(): la app solo ofrece el selector de medio si el servidor ya lo admite.
-- No toca ninguna vista, ni fn_movil_trabajo, ni nada de custodia (TRASLADADO, baja sin reparar) ni de las paradas resueltas:
-- la entrega sigue moviendo solo filas TERMINADO y las paradas las resuelve su disparador, como con cualquier entrega.
-- Sin UPDATE ni DELETE nuevos (pg_safeupdate): el único UPDATE es el de la entrega, con su WHERE, igual que antes.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261224100000_entrega_medio.sql. Pruebas: supabase/tests/103_entrega_medio.sql y
-- supabase/tests/108_cola_movil_operaciones.sql (que a la cola no le falte ninguna operación).
-- Repositorio público: sin datos.

-- 0. Punto de partida: fn_trabajo_entregar tiene que ser la que esta migración amplía (huella del cuerpo, sin contar espacios
--    ni saltos de línea). Consulta para mirarlo antes de aplicar (solo lectura), tiene que dar la misma huella:
--      select md5(btrim(regexp_replace(prosrc, '\s+', ' ', 'g'))) from pg_proc
--       where oid = 'public.fn_trabajo_entregar(uuid,bigint,date,bigint[],uuid,text)'::regprocedure;
do $$
declare v_huella text;
begin
  select md5(btrim(regexp_replace(p.prosrc, '\s+', ' ', 'g'))) into v_huella from pg_catalog.pg_proc p
   where p.oid = 'public.fn_trabajo_entregar(uuid,bigint,date,bigint[],uuid,text)'::regprocedure;
  if v_huella is distinct from 'd407ecc6f0b0e99f0d990b9157193086' then
    raise exception 'fn_trabajo_entregar no es la que esta migración amplía (huella %): alguien la cambió después; hay que rehacer la sección 2 sobre la vigente', v_huella;
  end if;
  if (select count(*) from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'fn_trabajo_entregar') <> 1 then
    raise exception 'Ya hay otra fn_trabajo_entregar: revisa el orden de las migraciones';
  end if;
end;
$$;

-- 1. Medio de la entrega en el justificante.
alter table public.justificantes add column medio_entrega text;
alter table public.justificantes add constraint justificantes_medio_entrega_check
  check (medio_entrega is null or (tipo = 'ENTREGA' and medio_entrega in ('EN_MANO', 'RECOGE_CLIENTE')));
comment on column public.justificantes.medio_entrega is
  'Medio de la entrega que acredita: EN_MANO o RECOGE_CLIENTE (la entrega por MENSAJERIA no lleva justificante). Null en recogidas y en entregas sin medio indicado.';

-- 2. Entrega con medio.
create function public.fn_trabajo_entregar(
  p_clave uuid, p_trabajo_id bigint, p_fecha date, p_filas bigint[], p_autor uuid, p_origen text,
  p_medio text, p_agencia text, p_seguimiento text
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
  v_centro boolean;
  -- 22/12/2026: medio de la entrega y datos del envío (vacíos → null).
  v_medio      text := nullif(btrim(p_medio), '');
  v_agencia    text := nullif(btrim(p_agencia), '');
  v_seg        text := nullif(btrim(p_seguimiento), '');
  v_datos      jsonb;
  v_transporte bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    -- Reintento con la misma clave: mismo medio y mismos datos del envío que la primera vez, o se rechaza (como en los
    -- transportes). Una entrega anterior sin medio guardado cuenta como «sin medio».
    select e.datos into v_datos from public.eventos e where e.clave_operacion = p_clave;
    if v_datos ->> 'medio' is distinct from v_medio or v_datos ->> 'agencia' is distinct from v_agencia
       or v_datos ->> 'seguimiento' is distinct from v_seg then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return v_prev::integer;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);   -- bloquea el trabajo
  select t.donde_se_hace = 'CENTRO' into v_centro from public.trabajos t where t.id = p_trabajo_id;
  v_centro := coalesce(v_centro, false);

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

  -- Medio de la entrega (22/12/2026), espejo del origen de la entrada al taller:
  --   EN_MANO         la entregamos nosotros (técnico u oficina) al cliente: justificante con firma o «Sin firma» y su motivo.
  --   RECOGE_CLIENTE  el cliente viene a recogerla al taller: justificante con firma o «Sin firma», como en mano.
  --   MENSAJERIA      la enviamos por mensajería o agencia nuestra: sin firma; consta la agencia (obligatoria) y el nº de
  --                   seguimiento o expedición (opcional). La fecha de entrega es la de envío: se da por entregado al dárselo
  --                   a la agencia (D-T3 = A). Queda un transporte de SALIDA «en camino» y la llegada se confirma después
  --                   con fn_transporte_llegada. Solo oficina y administración (como el resto de los transportes).
  --   null            sin medio indicado: entregas desde una app anterior o desde fn_transporte_enviar (el medio está en el transporte).
  if v_medio is not null and v_medio not in ('EN_MANO', 'RECOGE_CLIENTE', 'MENSAJERIA') then
    raise exception 'Medio de entrega no válido: % (EN_MANO, RECOGE_CLIENTE o MENSAJERIA)', v_medio;
  end if;
  if v_medio is distinct from 'MENSAJERIA' and (v_agencia is not null or v_seg is not null) then
    raise exception 'La agencia y el nº de seguimiento solo van en una entrega por mensajería';
  end if;
  if v_medio = 'MENSAJERIA' then
    if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
      raise exception 'Solo oficina y administración registran un envío por mensajería';
    end if;
    if v_agencia is null then
      raise exception 'Falta la agencia o mensajería del envío';
    end if;
    if length(v_agencia) > 100 then
      raise exception 'El nombre de la agencia es demasiado largo (máximo 100 caracteres)';
    end if;
    if v_seg is not null and length(v_seg) > 100 then
      raise exception 'El nº de seguimiento es demasiado largo (máximo 100 caracteres)';
    end if;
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
    -- Trabajo del centro: lo terminado que no está bajo custodia del taller se mantuvo en el cliente y no se entrega.
    if v_centro then
      select array_agg(te.id order by te.id) into v_malas
      from public.trabajo_equipos te
      where te.id = any (v_filas) and te.recibido_en is null;
      if v_malas is not null then
        raise exception 'Algún equipo se ha mantenido en el centro y no está en el taller: no se entrega (%)',
          array_to_string(v_malas, ', ');
      end if;
    end if;
  end if;

  if exists (select 1 from public.trabajo_equipos te
             where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
               and (not v_centro or te.recibido_en is not null)
               and (v_filas is null or te.id = any (v_filas)) and te.terminado_en > p_fecha) then
    raise exception 'No se puede entregar antes de terminar';
  end if;

  with u as (
    update public.trabajo_equipos te
       set situacion = 'ENTREGADO', entregado_en = p_fecha, actualizado_por = p_autor, actualizado_en = now()
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
       and (not v_centro or te.recibido_en is not null)
       and (v_filas is null or te.id = any (v_filas))
    returning te.id)
  select count(*)::integer, array_agg(u.id order by u.id) into v_n, v_ids from u;
  if v_n = 0 then
    raise exception 'No hay equipos terminados que entregar';
  end if;

  -- Por mensajería: el transporte de SALIDA de esos equipos, ya «en camino» desde la fecha de envío (D-T3 = A). Su clave se
  -- deriva de la de la entrega: un reintento no llega hasta aquí (devuelve antes) y no se duplica.
  if v_medio = 'MENSAJERIA' then
    insert into public.transportes (clave_operacion, trabajo_id, sentido, medio, agencia, seguimiento, contenido, estado,
                                    fecha_salida, clave_envio, filas, creado_por)
    values (md5(p_clave::text || ':transporte')::uuid, p_trabajo_id, 'SALIDA', 'AGENCIA_NUESTRA', v_agencia, v_seg, 'EQUIPOS',
            'EN_CAMINO', p_fecha, p_clave, v_ids,
            -- Al aplicar una anotación en conflicto, quien la anotó (como en el resto de tablas con autoría); si no, quien opera.
            coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid, v_quien.autor))
    returning id into v_transporte;
  end if;

  -- El evento guarda el medio (y, por mensajería, la agencia, el nº de seguimiento y el transporte) solo si se indicó: las
  -- entregas sin medio quedan exactamente como antes.
  perform public.fn_evento_registrar(
    p_clave, 'trabajo_entregar', 'trabajos', v_n::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'fecha', p_fecha, 'filas', v_n, 'ids', to_jsonb(v_ids))
      || jsonb_strip_nulls(jsonb_build_object('medio', v_medio, 'agencia', v_agencia, 'seguimiento', v_seg,
                                              'transporte_id', v_transporte)),
    p_origen, p_autor);
  return v_n;
end $$;

revoke all on function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text, text, text, text) from public, anon;
grant execute on function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text, text, text, text) to authenticated;

-- 3. La de 6 parámetros (misma firma y permisos): entrega sin medio indicado, exactamente como antes.
create or replace function public.fn_trabajo_entregar(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
  p_filas bigint[] default null,          -- null = todas las filas entregables del trabajo (en uno del centro, las bajo custodia)
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.fn_trabajo_entregar(p_clave, p_trabajo_id, p_fecha, p_filas, p_autor, p_origen, null::text, null::text, null::text);
end $$;

-- 4. Cola del móvil: la entrega pasa el medio. Se cambia UNA llamada en la definición VIGENTE (la que haya en la base al
--    aplicar), sin copiar la función: mismo procedimiento que 20261223100000_diagnostico_por_equipo.sql. Si la llamada no está
--    exactamente una vez, se para. create or replace conserva modo (SECURITY INVOKER), search_path vacío y permisos.
do $do$
declare
  v_def    text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_antes  text[] := array(select m[1] from regexp_matches(v_def, 'when ''([a-z_]+)'' then', 'g') m);
  v_busca  text := $t$      return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen));$t$;
  v_pone   text := $t$      -- 22/12/2026 (entrega por mensajería): pasa también el medio de la entrega y, por mensajería, la agencia y el nº de
      -- seguimiento. Sin «medio» (anotación de una app anterior) la entrega queda como antes, sin medio indicado.
      return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen,
        a->>'medio',a->>'agencia',a->>'seguimiento'));$t$;
begin
  if (length(v_def) - length(replace(v_def, v_busca, ''))) / length(v_busca) <> 1 then
    raise exception 'fn_movil_ejecutar cambió: no se encuentra una sola vez la llamada de «trabajo_entregar»';
  end if;
  execute replace(v_def, v_busca, v_pone);
  -- La cola tiene que seguir conociendo las mismas operaciones, en el mismo orden.
  v_def := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  if cardinality(v_antes) = 0 or array(select m[1] from regexp_matches(v_def, 'when ''([a-z_]+)'' then', 'g') m) is distinct from v_antes then
    raise exception 'fn_movil_ejecutar perdería operaciones de la cola del móvil: no se aplica';
  end if;
end;
$do$;

-- 5. Justificante: no en una entrega por mensajería; guarda el medio de la entrega. Tres trozos sobre la definición vigente,
--    cada uno exactamente una vez, o se para.
do $do$
declare
  v_def   text := pg_get_functiondef('public.fn_justificante_registrar(uuid,uuid,bigint[],integer,text,text,uuid,text,jsonb,text)'::regprocedure);
  v_busca text[] := array[
$t$  v_tipo := case v_ev.tipo when 'trabajo_recoger' then 'RECOGIDA' else 'ENTREGA' end;
$t$,
$t$ detalle_equipos, creado_por)
  values ($t$,
$t$ v_acredita, v_detalle, v_quien.autor)
  returning$t$];
  v_pone  text[] := array[
$t$  v_tipo := case v_ev.tipo when 'trabajo_recoger' then 'RECOGIDA' else 'ENTREGA' end;
  -- 22/12/2026: una entrega por mensajería no lleva firma ni «Sin firma»: lo que consta es el envío (agencia y nº de
  -- seguimiento, en transportes). Se rechaza antes que nada para que no quede un justificante que no corresponde.
  if v_tipo = 'ENTREGA' and v_ev.datos ->> 'medio' = 'MENSAJERIA' then
    raise exception 'Una entrega por mensajería no lleva justificante de firma: consta el envío (agencia y nº de seguimiento)';
  end if;
$t$,
$t$ detalle_equipos, creado_por,
                                    medio_entrega)
  values ($t$,
$t$ v_acredita, v_detalle, v_quien.autor,
          -- 22/12/2026: el medio de ESA entrega (EN_MANO o RECOGE_CLIENTE), tal como lo guardó su evento; null en recogidas
          -- y en entregas sin medio indicado (anteriores o hechas desde un transporte).
          case when v_tipo = 'ENTREGA' then v_ev.datos ->> 'medio' end)
  returning$t$];
begin
  for i in 1 .. cardinality(v_busca) loop
    if (length(v_def) - length(replace(v_def, v_busca[i], ''))) / length(v_busca[i]) <> 1 then
      raise exception 'fn_justificante_registrar cambió: no se encuentra una sola vez el trozo % que se amplía', i;
    end if;
    v_def := replace(v_def, v_busca[i], v_pone[i]);
  end loop;
  execute v_def;
end;
$do$;

-- 6. La app pregunta si el servidor admite el medio de la entrega, sin llamar a nada que escriba.
create function public.fn_capacidad_entrega_medio()
returns boolean language sql stable security invoker set search_path = ''
as $$ select true $$;
revoke all on function public.fn_capacidad_entrega_medio() from public, anon;
grant execute on function public.fn_capacidad_entrega_medio() to authenticated;
