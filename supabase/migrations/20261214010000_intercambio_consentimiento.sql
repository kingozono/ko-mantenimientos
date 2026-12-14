-- KO-MTO · #381 (P1 de R13 sobre 04638f0c): un intercambio en un mantenimiento solo se registra con un consentimiento
-- verificable en el servidor. Si no lo hay, se rechaza SOLO el intercambio (el móvil lo muestra como no aplicado) y el
-- resto de la visita sigue su curso: recogida, justificante y reintentos como siempre.
--   · Plan con política CONTRATO y su referencia: autorización previa por contrato.
--   · Si no: la firma del cliente en ESTA visita, subida antes al depósito privado «firmas» (<trabajo_id>/<clave>.png,
--     del mismo trabajo). fn_movil_ejecutar pasa su ruta al disparador; la existencia del fichero es la evidencia.
--   · NO_AUTORIZADO: nunca. Política pendiente (NULL) o POR_VISITA sin firma: no.
-- Un reintento con la misma clave devuelve lo ya registrado (no vuelve a pasar por aquí). Repositorio público: sin datos.

create or replace function public.fn_movil_ejecutar(
  p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  -- #310: la visita desde la que se hizo la operación (opcional) pasa a los datos del evento, SOLO si es de una salida
  -- de quien registra (o si registra oficina/administración). Una visita ajena no se guarda (P1 sobre 2335fa5).
  perform set_config('komto.parada_id', coalesce((
    select p.id::text
      from public.paradas p
      join public.salidas s on s.id = p.salida_id
     where a ->> 'parada_id' ~ '^[0-9]+$'
       and p.id = (a ->> 'parada_id')::bigint
       and (s.tecnico_id = p_autor
            or exists (select 1 from public.usuarios u
                        where u.id = p_autor and u.activo and u.rol in ('administracion', 'oficina')))), ''), true);
  -- #381 (P1 de R13 sobre 04638f0): la firma de ESTA visita para un intercambio, ya subida al depósito «firmas»
  -- (<trabajo_id>/<clave>.png del mismo trabajo). La comprueba el disparador de trabajo_equipos; sin ella, '' .
  perform set_config('komto.intercambio_firma', case
    when p_operacion = 'trabajo_equipo_intercambiar' and a ->> 'trabajo_id' ~ '^[0-9]{1,18}$'
     and a ->> 'firma_ruta' ~ ('^' || (a ->> 'trabajo_id') || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$')
    then a ->> 'firma_ruta' else '' end, true);
  case p_operacion
    when 'trabajo_abrir' then return to_jsonb(public.fn_trabajo_abrir(p_clave,a->>'plan_id',a->>'tipo',a->>'nivel_detalle',
      (a->>'cantidad')::integer,a->>'descripcion',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen));
    when 'trabajo_recoger' then return to_jsonb(public.fn_trabajo_recoger(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,p_autor,p_origen,
      case when a ? 'filas' then a->'filas' end));
    when 'trabajo_identificar' then return to_jsonb(public.fn_trabajo_identificar(p_clave,(a->>'trabajo_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'equipo_id')::bigint,(a->>'modelo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',(a->>'cantidad')::integer));
    when 'trabajo_equipo_terminar' then return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'fecha')::date,(a->>'cantidad')::integer,p_autor,p_origen));
    when 'trabajo_equipo_situacion' then perform public.fn_trabajo_equipo_situacion(p_clave,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',a->>'nota',p_autor,p_origen); return null;
    when 'trabajo_registrar_resultado' then return to_jsonb(public.fn_trabajo_registrar_resultado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(a->>'completo')::boolean,(a->>'periodicidad_confirmada')::smallint,a->>'notas',p_autor,p_origen));
    when 'trabajo_entregar' then
      if jsonb_typeof(a->'filas') is distinct from 'array' or jsonb_array_length(a->'filas') = 0 then
        raise exception 'La entrega no indica qué equipos se entregan: no se ha entregado nada. Vuelve a registrarla eligiendo los equipos';
      end if;
      return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen));
    when 'trabajo_equipo_intercambiar' then return to_jsonb(public.fn_trabajo_equipo_intercambiar(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',(a->>'fecha')::date,p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_sustituir' then return to_jsonb(public.fn_trabajo_equipo_sustituir(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'rectificar' then return to_jsonb(public.fn_rectificar(p_clave,a->>'tabla',(a->>'registro_id')::bigint,a->>'motivo',coalesce(a->>'situacion','EN_TALLER'),p_autor,p_origen));
    when 'parada_posponer' then return to_jsonb(public.fn_parada_posponer(p_clave,(a->>'parada_id')::bigint,a->>'motivo',a->>'notas',p_autor,p_origen));
    when 'trabajo_recibir' then return to_jsonb(public.fn_trabajo_recibir(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'cantidad')::integer,a->>'origen_entrada',a->>'notas',p_autor,p_origen));
    when 'trabajo_no_realizado' then return to_jsonb(public.fn_trabajo_no_realizado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,a->>'notas',p_autor,p_origen));
    when 'salida_reordenar' then return to_jsonb(public.fn_salida_reordenar(p_clave,(a->>'salida_id')::bigint,
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'antes') with ordinality t(x, o)),
      (select array_agg(x::bigint order by o) from jsonb_array_elements_text(a->'nuevo') with ordinality t(x, o)),p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$$;

create or replace function public.fn_comprobar_politica_intercambio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_politica text;
  v_referencia text;
  v_firma text := coalesce(current_setting('komto.intercambio_firma', true), '');
begin
  if new.retirado_equipo_id is null or old.retirado_equipo_id is not null then return new; end if;
  select p.politica_intercambio, p.referencia_intercambio into v_politica, v_referencia
    from public.trabajos t join public.planes p on p.id = t.plan_id
   where t.id = new.trabajo_id and t.tipo = 'MANTENIMIENTO';
  if not found then return new; end if;   -- reparación (sustitución, #177): fuera de esta regla
  if v_politica = 'NO_AUTORIZADO' then raise exception 'Este plan no admite intercambios'; end if;
  if v_politica = 'CONTRATO' and length(btrim(coalesce(v_referencia, ''))) >= 3 then return new; end if;
  if v_firma <> '' and split_part(v_firma, '/', 1) = new.trabajo_id::text
     and exists (select 1 from storage.objects o where o.bucket_id = 'firmas' and o.name = v_firma) then
    return new;
  end if;
  raise exception 'Intercambio pospuesto: falta la firma del cliente en esta visita o la autorización por contrato';
end $$;
revoke all on function public.fn_comprobar_politica_intercambio() from public, anon, authenticated;
