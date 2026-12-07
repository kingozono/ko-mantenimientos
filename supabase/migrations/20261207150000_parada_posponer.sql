-- Posponer una parada con motivo y notas (#235, decisión de administración 07/12/2026).
-- El técnico (móvil, también sin conexión por la cola) o la oficina/administración (PC) marcan la parada
-- como APLAZADA con motivo (CENTRO_CERRADO, CLIENTE_SOLICITA, OTRO; con OTRO la nota es obligatoria) y notas.
-- La nueva fecha la pone la oficina con la reprogramación enlazada de siempre (#27, #94); no se pide fecha
-- prevista. No toca pedidos, trabajos, servicios ni vencimientos. Repositorio público: sin datos.

alter table public.paradas
  add column aplazada_motivo text check (aplazada_motivo in ('CENTRO_CERRADO', 'CLIENTE_SOLICITA', 'OTRO')),
  add column aplazada_notas  text,
  add column aplazada_en     timestamptz,
  add column aplazada_por    uuid references public.usuarios (id),
  add constraint paradas_aplazada_otro_con_nota
    check (aplazada_motivo is distinct from 'OTRO' or length(btrim(coalesce(aplazada_notas, ''))) > 0);
create index paradas_aplazada_por_idx on public.paradas (aplazada_por);

create function public.fn_parada_posponer(
  p_clave uuid, p_parada_id bigint, p_motivo text, p_notas text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien  record;
  v_prev   text;
  v_parada public.paradas;
  v_salida public.salidas;
  v_notas  text := nullif(btrim(coalesce(p_notas, '')), '');
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null then raise exception 'Usuario sin perfil activo'; end if;
  if p_motivo is null or p_motivo not in ('CENTRO_CERRADO', 'CLIENTE_SOLICITA', 'OTRO') then
    raise exception 'Motivo no válido: %', coalesce(p_motivo, '(vacío)');
  end if;
  if p_motivo = 'OTRO' and v_notas is null then
    raise exception 'Con el motivo «Otro» hay que escribir una nota';
  end if;

  select * into v_parada from public.paradas where id = p_parada_id for update;
  if not found then raise exception 'La parada % no existe', p_parada_id; end if;
  select * into v_salida from public.salidas where id = v_parada.salida_id for update;
  if v_salida.estado in ('CERRADA', 'ANULADA') then
    raise exception 'La salida está %: no se puede posponer la parada', lower(v_salida.estado);
  end if;
  if v_quien.rol = 'tecnico' and v_salida.tecnico_id is distinct from v_quien.autor then
    raise exception 'La parada no es de una salida tuya';
  end if;
  if v_parada.confirmacion = 'APLAZADA' then
    raise exception 'La parada ya está aplazada';
  end if;

  update public.paradas
     set confirmacion = 'APLAZADA', aplazada_motivo = p_motivo, aplazada_notas = v_notas,
         aplazada_en = coalesce(nullif(current_setting('komto.hecho_en', true), '')::timestamptz, now()),
         aplazada_por = v_quien.autor
   where id = v_parada.id;

  perform public.fn_evento_registrar(
    p_clave, 'parada_posponer', 'paradas', v_parada.id::text,
    jsonb_build_object('salida_id', v_parada.salida_id, 'plan_id', v_parada.plan_id, 'motivo', p_motivo,
                       'notas', v_notas, 'confirmacion_anterior', v_parada.confirmacion),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_parada.id;
end $$;

revoke all on function public.fn_parada_posponer(uuid, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_parada_posponer(uuid, bigint, text, text, uuid, text) to authenticated;

-- Cola del móvil: nueva operación «parada_posponer». No va contra un trabajo (no abre conflictos de trabajo):
-- la propia función rechaza una salida cerrada o una parada ya aplazada.
create or replace function public.fn_movil_trabajo(p_operacion text, p_args jsonb)
returns bigint language plpgsql stable security invoker set search_path = '' as $fn_resolver$
declare v_destino bigint;
begin
  case p_operacion
    when 'trabajo_abrir', 'parada_posponer' then return null;
    when 'trabajo_recoger', 'trabajo_identificar', 'trabajo_registrar_resultado', 'trabajo_entregar',
         'trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir' then
      return (p_args ->> 'trabajo_id')::bigint;
    when 'trabajo_equipo_terminar', 'trabajo_equipo_situacion' then
      select te.trabajo_id into v_destino from public.trabajo_equipos te
       where te.id = (p_args ->> 'trabajo_equipo_id')::bigint;
    when 'rectificar' then
      if p_args ->> 'tabla' = 'trabajo_equipos' then
        select te.trabajo_id into v_destino from public.trabajo_equipos te
         where te.id = (p_args ->> 'registro_id')::bigint;
      elsif p_args ->> 'tabla' = 'servicios' then
        select sv.trabajo_id into v_destino from public.servicios sv
         where sv.id = (p_args ->> 'registro_id')::bigint;
      end if;
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion, '?');
  end case;
  if p_args ? 'trabajo_id' and (p_args ->> 'trabajo_id')::bigint is distinct from v_destino then
    raise exception 'Argumentos incompatibles: el trabajo indicado no es el del registro';
  end if;
  return v_destino;
end;
$fn_resolver$;

create or replace function public.fn_movil_ejecutar(
  p_clave uuid, p_operacion text, p_args jsonb, p_autor uuid, p_origen text
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare a jsonb := coalesce(p_args, '{}'::jsonb);
begin
  case p_operacion
    when 'trabajo_abrir' then return to_jsonb(public.fn_trabajo_abrir(p_clave,a->>'plan_id',a->>'tipo',a->>'nivel_detalle',
      (a->>'cantidad')::integer,a->>'descripcion',coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(a->'equipos') x),'{}'),p_autor,p_origen));
    when 'trabajo_recoger' then return to_jsonb(public.fn_trabajo_recoger(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,p_autor,p_origen));
    when 'trabajo_identificar' then return to_jsonb(public.fn_trabajo_identificar(p_clave,(a->>'trabajo_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'equipo_id')::bigint,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_terminar' then return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'fecha')::date,(a->>'cantidad')::integer,p_autor,p_origen));
    when 'trabajo_equipo_situacion' then perform public.fn_trabajo_equipo_situacion(p_clave,(a->>'trabajo_equipo_id')::bigint,a->>'situacion',a->>'nota',p_autor,p_origen); return null;
    when 'trabajo_registrar_resultado' then return to_jsonb(public.fn_trabajo_registrar_resultado(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(a->>'completo')::boolean,(a->>'periodicidad_confirmada')::smallint,a->>'notas',p_autor,p_origen));
    when 'trabajo_entregar' then return to_jsonb(public.fn_trabajo_entregar(p_clave,(a->>'trabajo_id')::bigint,(a->>'fecha')::date,(select array_agg(x::bigint) from jsonb_array_elements_text(a->'filas') x),p_autor,p_origen));
    when 'trabajo_equipo_intercambiar' then return to_jsonb(public.fn_trabajo_equipo_intercambiar(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',(a->>'fecha')::date,p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'trabajo_equipo_sustituir' then return to_jsonb(public.fn_trabajo_equipo_sustituir(p_clave,(a->>'trabajo_id')::bigint,(a->>'trabajo_equipo_id')::bigint,(a->>'equipo_retirado_id')::bigint,a->>'modelo',a->>'numero_serie',p_autor,p_origen,(a->>'modelo_id')::bigint));
    when 'rectificar' then return to_jsonb(public.fn_rectificar(p_clave,a->>'tabla',(a->>'registro_id')::bigint,a->>'motivo',coalesce(a->>'situacion','EN_TALLER'),p_autor,p_origen));
    when 'parada_posponer' then return to_jsonb(public.fn_parada_posponer(p_clave,(a->>'parada_id')::bigint,a->>'motivo',a->>'notas',p_autor,p_origen));
    else raise exception 'Operación del móvil desconocida: %', coalesce(p_operacion,'?');
  end case;
end;
$$;
