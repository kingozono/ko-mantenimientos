-- Vuelta atrás de 20261224100000_entrega_medio.sql (entrega por mensajería · medio de la entrega).
--
-- Quita SOLO lo que añadió la migración, sobre las definiciones vigentes, sin pisar cambios de otros:
--   · fn_movil_ejecutar: la llamada de 'trabajo_entregar' vuelve a la de antes; las demás operaciones no se tocan.
--   · fn_justificante_registrar: se quitan los tres trozos añadidos.
--   · fn_trabajo_entregar: la de 6 parámetros recupera su cuerpo (el de 20261221110000, sección 7) y se quita la de 9. Como aquí
--     sí se escribe un cuerpo entero, antes se comprueba la huella de las dos: si alguien las cambió después, se para.
--   · se quitan fn_capacidad_entrega_medio y la columna justificantes.medio_entrega.
-- Si algo no es lo que dejó la migración, se para con un aviso claro. Ejecutar SIEMPRE en una sola transacción
-- (psql --single-transaction -v ON_ERROR_STOP=1), para que un paro no deje la vuelta a medias.
--
-- SE NIEGA si ya hay alguna entrega con medio (en su evento o en un justificante), algún transporte creado por una entrega
-- por mensajería o alguna entrega con medio del móvil en conflicto sin resolver: eso son datos registrados, y en este proyecto
-- los datos no se borran sin decisión expresa. Los eventos ya registrados se quedan (son historia). Sin UPDATE ni DELETE
-- sueltos (pg_safeupdate): el único UPDATE es el de la entrega, con su WHERE.

do $$
begin
  if exists (select 1 from public.justificantes where medio_entrega is not null)
     or exists (select 1 from public.eventos where tipo = 'trabajo_entregar' and datos ? 'medio')
     or exists (select 1 from public.transportes tr
                where tr.clave_envio is not null and tr.clave_operacion = md5(tr.clave_envio::text || ':transporte')::uuid) then
    raise exception 'Ya hay entregas registradas con medio (o envíos por mensajería): la vuelta atrás perdería ese dato. Decide antes qué hacer con ellas.';
  end if;
  if exists (select 1 from public.conflictos c join public.eventos e on e.id = c.evento_movil_id
             where c.estado = 'ABIERTO' and e.datos ->> 'operacion' = 'trabajo_entregar' and e.datos -> 'args' ? 'medio') then
    raise exception 'Hay entregas del móvil con medio en conflicto sin resolver: resuélvelas antes de deshacer la migración.';
  end if;
  if (select array_agg(md5(btrim(regexp_replace(p.prosrc, '\s+', ' ', 'g'))) order by p.pronargs) from pg_catalog.pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.proname = 'fn_trabajo_entregar')
     is distinct from array['43cd831c48f69905262725b87404214d', '701398c3cb7e03ae58cdda9d90256868'] then
    raise exception 'fn_trabajo_entregar ha cambiado después de la 20261224100000: la vuelta atrás pisaría ese cambio. Hay que rehacerla sobre la vigente.';
  end if;
end $$;

-- fn_movil_ejecutar: solo la llamada de la entrega.
do $do$
declare
  v_def   text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_antes text[] := array(select m[1] from regexp_matches(v_def, 'when ''([a-z_]+)'' then', 'g') m);
  v_busca text := $t$      -- 22/12/2026 (entrega por mensajería): pasa también el medio de la entrega y, por mensajería, la agencia y el nº de
      -- seguimiento. Sin «medio» (anotación de una app anterior) la entrega queda como antes, sin medio indicado.
      return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen,
        a->>'medio',a->>'agencia',a->>'seguimiento'));$t$;
  v_pone  text := $t$      return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen));$t$;
begin
  if (length(v_def) - length(replace(v_def, v_busca, ''))) / length(v_busca) <> 1 then
    raise exception 'fn_movil_ejecutar no tiene la llamada de la entrega con medio: revisa qué la cambió';
  end if;
  execute replace(v_def, v_busca, v_pone);
  v_def := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  if array(select m[1] from regexp_matches(v_def, 'when ''([a-z_]+)'' then', 'g') m) is distinct from v_antes then
    raise exception 'fn_movil_ejecutar perdería operaciones de la cola del móvil: no se deshace';
  end if;
end;
$do$;

-- fn_justificante_registrar: solo los tres trozos.
do $do$
declare
  v_def   text := pg_get_functiondef('public.fn_justificante_registrar(uuid,uuid,bigint[],integer,text,text,uuid,text,jsonb,text)'::regprocedure);
  v_busca text[] := array[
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
  v_pone  text[] := array[
$t$  v_tipo := case v_ev.tipo when 'trabajo_recoger' then 'RECOGIDA' else 'ENTREGA' end;
$t$,
$t$ detalle_equipos, creado_por)
  values ($t$,
$t$ v_acredita, v_detalle, v_quien.autor)
  returning$t$];
begin
  for i in 1 .. cardinality(v_busca) loop
    if (length(v_def) - length(replace(v_def, v_busca[i], ''))) / length(v_busca[i]) <> 1 then
      raise exception 'fn_justificante_registrar cambió: no se encuentra una sola vez el trozo % de la entrega con medio', i;
    end if;
    v_def := replace(v_def, v_busca[i], v_pone[i]);
  end loop;
  execute v_def;
end;
$do$;

-- fn_trabajo_entregar de 6 parámetros: la definición anterior, completa (deja de llamar a la de 9).
create or replace function public.fn_trabajo_entregar(p_clave uuid, p_trabajo_id bigint, p_fecha date, p_filas bigint[] DEFAULT NULL::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev   text;
  v_n      integer;
  v_filas  bigint[];
  v_malas  bigint[];
  v_quien  record;
  v_hoy    date;
  v_ids    bigint[];
  v_centro boolean;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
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

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_entregar', 'trabajos', v_n::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'fecha', p_fecha, 'filas', v_n, 'ids', to_jsonb(v_ids)), p_origen, p_autor);
  return v_n;
end $function$;

drop function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text, text, text, text);
drop function public.fn_capacidad_entrega_medio();
alter table public.justificantes drop constraint justificantes_medio_entrega_check;
alter table public.justificantes drop column medio_entrega;
