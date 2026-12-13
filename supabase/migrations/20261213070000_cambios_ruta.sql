-- Cambios en una ruta en marcha (#297, encargo aprobado por administración el 10/12/2026). Repositorio público: sin datos.
-- Técnico: reordenar las paradas PENDIENTES de su salida en curso (lo iniciado, aplazado o cancelado no se mueve).
-- Oficina y administración: cambiar la hora de una visita de hoy (misma parada, mismo pedido) o cancelarla con
-- motivo (queda visible como cancelada; no toca trabajo, pedido, contrato, equipos, servicios ni vencimientos).
-- Otro día: se sigue usando la reprogramación enlazada de siempre (#27, #94).
-- Sin sobrescrituras silenciosas: reordenar exige el orden que vio quien reordena; una visita cancelada no se
-- reactiva ni se pospone (tampoco desde una anotación antigua del móvil). Todo deja evento con actor, momento,
-- antes/después y motivo. Sin cambios en permisos de tablas.

alter table public.paradas
  add column cancelada_en     timestamptz,
  add column cancelada_por    uuid references public.usuarios (id),
  add column cancelada_motivo text,
  add constraint paradas_cancelada_con_motivo check (
    (cancelada_en is null and cancelada_motivo is null and cancelada_por is null)
    or (cancelada_en is not null and length(btrim(coalesce(cancelada_motivo, ''))) > 0));
create index paradas_cancelada_por_idx on public.paradas (cancelada_por);

-- Una visita cancelada no se reactiva ni cambia (ni por función ni por escritura directa de la oficina).
create function public.fn_parada_cancelada_fija()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.cancelada_en is not null and (
       new.cancelada_en is null or new.confirmacion is distinct from old.confirmacion
       or new.cita_hora is distinct from old.cita_hora or new.salida_id is distinct from old.salida_id) then
    raise exception 'La visita está cancelada: no se puede reactivar, posponer ni cambiar';
  end if;
  return new;
end $$;
create trigger paradas_cancelada_fija before update on public.paradas
  for each row execute function public.fn_parada_cancelada_fija();

-- Parada ya iniciada: su trabajo tiene algún registro de campo desde el día de su salida (recogida, identificación,
-- entrega, terminar, resultado, no realizado, recibir, intercambio o sustitución). Una iniciada no se mueve,
-- no cambia de hora y no se cancela.
-- Cuenta SOLO el trabajo ENLAZADO a la parada. Una visita añadida desde el plan, sin trabajo enlazado, queda
-- enlazada al trabajo en el momento del primer registro de campo de ese plan mientras la visita está en una
-- salida en curso (disparador `eventos_enlazar_parada`, más abajo). Así:
--   · la visita empezada sigue fija aunque se cierre su trabajo y se abra otro del mismo plan;
--   · una visita nueva (creada después) no hereda la actividad del trabajo anterior;
--   · un trabajo anterior del plan, con registros antes de que existiera la visita, no la bloquea.
create function public.fn_parada_iniciada(p_parada_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
    join public.eventos e on (e.datos ->> 'trabajo_id' = p.trabajo_id::text
                               or (e.tabla = 'trabajos' and e.registro_id = p.trabajo_id::text))
    where p.id = p_parada_id and p.trabajo_id is not null
      and e.tipo in ('trabajo_recoger', 'trabajo_identificar', 'trabajo_entregar', 'trabajo_equipo_terminar',
                     'trabajo_registrar_resultado', 'trabajo_no_realizado', 'trabajo_recibir',
                     'trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir')
      and e.registrado_en >= (s.fecha::timestamp at time zone 'Europe/Madrid'));
$$;

-- #310 (postura B): el evento guarda la visita desde la que se hizo la operación, si la operación la trae
-- (`komto.parada_id`, que fija fn_movil_ejecutar para cada operación de la cola). Igual que antes en todo lo demás.
create or replace function public.fn_evento_registrar(
  p_clave uuid, p_tipo text, p_tabla text, p_registro text,
  p_datos jsonb, p_origen text, p_autor uuid
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor, ocurrido_en)
  values (p_clave, p_tipo, p_tabla, p_registro,
          coalesce(p_datos, '{}'::jsonb)
            || case when coalesce(current_setting('komto.parada_id', true), '') ~ '^[0-9]+$'
                         and not (coalesce(p_datos, '{}'::jsonb) ? 'parada_id')
                    then jsonb_build_object('parada_id', current_setting('komto.parada_id', true)::bigint)
                    else '{}'::jsonb end,
          p_origen, p_autor,
          coalesce(nullif(current_setting('komto.hecho_en', true), '')::timestamptz, now()));
$$;
revoke all on function public.fn_evento_registrar(uuid, text, text, text, jsonb, text, uuid) from public, anon, authenticated;

-- Enlaza la visita sin trabajo a SU trabajo al registrarse en campo. Candidatas: las paradas de ese plan, sin
-- trabajo enlazado, ni aplazadas ni canceladas, en salidas confirmadas o en curso cuyo día ya ha llegado.
-- Solo si hay EXACTAMENTE UNA candidata se sabe que el registro es de esa visita y se enlaza. Con dos o más
-- (dos citas activas del mismo plan) es ambiguo: no se enlaza ninguna por coincidencia de plan (P1 sobre
-- 28ad2dd). Solo rellena un hueco (trabajo_id nulo): no cambia ningún enlace existente. Interna.
create function public.fn_evento_enlazar_parada()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_trabajo bigint; v_plan text; v_paradas bigint[];
begin
  if new.tipo not in ('trabajo_recoger', 'trabajo_identificar', 'trabajo_entregar', 'trabajo_equipo_terminar',
                      'trabajo_registrar_resultado', 'trabajo_no_realizado', 'trabajo_recibir',
                      'trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir') then
    return null;
  end if;
  v_trabajo := coalesce(case when new.datos ->> 'trabajo_id' ~ '^[0-9]+$' then (new.datos ->> 'trabajo_id')::bigint end,
                        case when new.tabla = 'trabajos' and new.registro_id ~ '^[0-9]+$' then new.registro_id::bigint end);
  if v_trabajo is null then return null; end if;
  select w.plan_id into v_plan from public.trabajos w where w.id = v_trabajo;
  if v_plan is null then return null; end if;
  -- Postura B (#310): si el registro dice desde qué visita se hizo (`parada_id`, lo manda la pantalla de campo
  -- al entrar desde la ruta), se enlaza EXACTAMENTE esa, si es del mismo plan, sigue sin trabajo y está activa.
  -- Con dos citas del mismo plan, la registrada queda protegida y la otra sigue libre.
  if new.datos ->> 'parada_id' ~ '^[0-9]+$' then
    update public.paradas p set trabajo_id = v_trabajo
      from public.salidas s
     where p.id = (new.datos ->> 'parada_id')::bigint and s.id = p.salida_id
       and p.plan_id = v_plan and p.trabajo_id is null
       and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
       and s.estado in ('CONFIRMADA', 'EN_CURSO')
       and (s.fecha::timestamp at time zone 'Europe/Madrid') <= new.registrado_en
       -- Solo una visita de la ruta de quien registra (o si registra oficina/administración): un técnico no enlaza
       -- una parada de la salida de otro técnico (P1 sobre e60091b).
       and (s.tecnico_id = new.autor
            or exists (select 1 from public.usuarios u
                        where u.id = new.autor and u.activo and u.rol in ('administracion', 'oficina')));
    -- Con visita explícita NUNCA se busca por coincidencia de plan: si ya estaba enlazada (segundo registro desde la
    -- misma visita) o no es válida, no se enlaza ninguna otra (P1 sobre 66a710c).
    return null;
  end if;
  -- Sin visita indicada (P1 de R13 sobre d60776a): si el trabajo ya tiene su visita enlazada (la que se registró desde
  -- la ruta), no se enlaza OTRA cita del mismo plan: la otra sigue libre e independiente (postura A).
  if exists (select 1 from public.paradas p
              where p.trabajo_id = v_trabajo and p.cancelada_en is null and p.confirmacion <> 'APLAZADA') then
    return null;
  end if;
  select array_agg(p.id) into v_paradas
    from public.paradas p join public.salidas s on s.id = p.salida_id
   where p.plan_id = v_plan and p.trabajo_id is null
     and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
     and s.estado in ('CONFIRMADA', 'EN_CURSO')
     and (s.fecha::timestamp at time zone 'Europe/Madrid') <= new.registrado_en
     -- Tampoco por plan se enlaza la visita de la ruta de otro técnico (P1 sobre 746a4a1): solo las salidas de
     -- quien registra, salvo que registre oficina/administración (o un proceso sin autor).
     and (new.autor is null or s.tecnico_id = new.autor
          or exists (select 1 from public.usuarios u
                      where u.id = new.autor and u.activo and u.rol in ('administracion', 'oficina')));
  if coalesce(array_length(v_paradas, 1), 0) = 1 then
    update public.paradas set trabajo_id = v_trabajo where id = v_paradas[1] and trabajo_id is null;
  end if;
  return null;
end $$;
revoke all on function public.fn_evento_enlazar_parada() from public, anon, authenticated;
create trigger eventos_enlazar_parada after insert on public.eventos
  for each row execute function public.fn_evento_enlazar_parada();

-- Paradas que se pueden mover en una salida, en su orden actual (la app las pide para ofrecer «Reordenar»).
-- El técnico solo las de sus salidas; oficina y administración, las de cualquiera.
create function public.fn_salida_movibles(p_salida_id bigint)
returns bigint[] language plpgsql stable security definer set search_path = '' as $$
declare v_quien record; v_tecnico uuid;
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null then raise exception 'Usuario sin perfil activo'; end if;
  select s.tecnico_id into v_tecnico from public.salidas s where s.id = p_salida_id;
  if v_quien.rol = 'tecnico' and v_tecnico is distinct from v_quien.autor then raise exception 'La salida no es tuya'; end if;
  return (select coalesce(array_agg(p.id order by p.orden), '{}') from public.paradas p
          where p.salida_id = p_salida_id and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
            and not public.fn_parada_iniciada(p.id));
end $$;

create function public.fn_salida_reordenar(
  p_clave uuid, p_salida_id bigint, p_antes bigint[], p_nuevo bigint[],
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev    text;
  v_quien   record;
  v_salida  public.salidas;
  v_actual  bigint[];
  v_huecos  smallint[];
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null then raise exception 'Usuario sin perfil activo'; end if;
  select * into v_salida from public.salidas where id = p_salida_id for update;
  if not found then raise exception 'La salida % no existe', p_salida_id; end if;
  if v_salida.estado not in ('CONFIRMADA', 'EN_CURSO') then
    raise exception 'Solo se reordena una salida en curso';
  end if;
  if v_quien.rol = 'tecnico' and v_salida.tecnico_id is distinct from v_quien.autor then
    raise exception 'La salida no es tuya';
  end if;
  select coalesce(array_agg(p.id order by p.orden), '{}') into v_actual from public.paradas p
   where p.salida_id = p_salida_id and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
     and not public.fn_parada_iniciada(p.id);
  -- Sin sobrescribir en silencio: el orden que vio quien reordena tiene que seguir siendo el actual.
  if coalesce(p_antes, '{}') is distinct from v_actual then
    raise exception 'La ruta ha cambiado desde que la abriste: actualízala y vuelve a ordenar';
  end if;
  if p_nuevo is null or cardinality(p_nuevo) <> cardinality(v_actual)
     or (select array_agg(x order by x) from unnest(p_nuevo) x) is distinct from (select array_agg(x order by x) from unnest(v_actual) x) then
    raise exception 'El nuevo orden tiene que llevar las mismas paradas pendientes, cada una una vez';
  end if;

  -- Las movibles se reparten los mismos puestos que ocupaban; las fijas no cambian de puesto.
  select array_agg(p.orden order by p.orden) into v_huecos from public.paradas p where p.id = any(v_actual);
  update public.paradas set orden = orden + 16000 where id = any(v_actual);   -- evita choques con unique(salida_id, orden)
  update public.paradas p set orden = v_huecos[n.pos]
    from unnest(p_nuevo) with ordinality as n(id, pos) where p.id = n.id;

  perform public.fn_evento_registrar(
    p_clave, 'salida_reordenar', 'salidas', p_salida_id::text,
    jsonb_build_object('antes', to_jsonb(v_actual), 'despues', to_jsonb(p_nuevo)),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return p_salida_id;
end $$;

-- Comprobaciones comunes de oficina y administración sobre una visita de una salida en curso.
create function public.fn_parada_para_cambiar(p_parada_id bigint, p_rol text)
returns public.paradas language plpgsql security definer set search_path = '' as $$
declare v_parada public.paradas; v_salida public.salidas;
begin
  if p_rol is null or p_rol not in ('oficina', 'administracion') then
    raise exception 'Solo oficina y administración cambian o cancelan una visita';
  end if;
  select * into v_parada from public.paradas where id = p_parada_id for update;
  if not found then raise exception 'La parada % no existe', p_parada_id; end if;
  select * into v_salida from public.salidas where id = v_parada.salida_id for update;
  if v_salida.estado not in ('CONFIRMADA', 'EN_CURSO') then
    raise exception 'Solo en una salida en curso';
  end if;
  if v_parada.cancelada_en is not null then raise exception 'La visita ya está cancelada'; end if;
  if v_parada.confirmacion = 'APLAZADA' then raise exception 'La visita está aplazada: usa la reprogramación'; end if;
  if public.fn_parada_iniciada(v_parada.id) then
    raise exception 'La visita ya se ha empezado a registrar: no se cambia ni se cancela';
  end if;
  return v_parada;
end $$;

create function public.fn_parada_cambiar_hora(
  p_clave uuid, p_parada_id bigint, p_cita_hora time, p_motivo text default null,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare v_prev text; v_quien record; v_parada public.paradas;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  v_parada := public.fn_parada_para_cambiar(p_parada_id, v_quien.rol);
  if p_cita_hora is not distinct from v_parada.cita_hora then raise exception 'La hora es la misma'; end if;
  -- Misma parada (mismo id, mismo trabajo y mismo pedido): solo cambia la hora.
  update public.paradas set cita_hora = p_cita_hora where id = v_parada.id;
  perform public.fn_evento_registrar(
    p_clave, 'parada_cambiar_hora', 'paradas', v_parada.id::text,
    jsonb_build_object('salida_id', v_parada.salida_id, 'plan_id', v_parada.plan_id,
                       'antes', v_parada.cita_hora, 'despues', p_cita_hora, 'motivo', nullif(btrim(coalesce(p_motivo, '')), '')),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_parada.id;
end $$;

create function public.fn_parada_cancelar(
  p_clave uuid, p_parada_id bigint, p_motivo text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare v_prev text; v_quien record; v_parada public.paradas; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_motivo is null then raise exception 'Para cancelar una visita hay que escribir el motivo'; end if;
  v_parada := public.fn_parada_para_cambiar(p_parada_id, v_quien.rol);
  -- Solo la parada: no se tocan trabajo, pedido, contrato, equipos, servicios ni vencimientos.
  update public.paradas
     set cancelada_en = coalesce(nullif(current_setting('komto.hecho_en', true), '')::timestamptz, now()),
         cancelada_por = v_quien.autor, cancelada_motivo = v_motivo
   where id = v_parada.id;
  perform public.fn_evento_registrar(
    p_clave, 'parada_cancelar', 'paradas', v_parada.id::text,
    jsonb_build_object('salida_id', v_parada.salida_id, 'plan_id', v_parada.plan_id, 'trabajo_id', v_parada.trabajo_id,
                       'motivo', v_motivo, 'confirmacion_anterior', v_parada.confirmacion, 'cita_hora', v_parada.cita_hora),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_parada.id;
end $$;

revoke all on function public.fn_parada_cancelada_fija(), public.fn_parada_para_cambiar(bigint, text),
  public.fn_parada_iniciada(bigint) from public, anon, authenticated;
revoke all on function public.fn_salida_movibles(bigint),
  public.fn_salida_reordenar(uuid, bigint, bigint[], bigint[], uuid, text),
  public.fn_parada_cambiar_hora(uuid, bigint, time, text, uuid, text),
  public.fn_parada_cancelar(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_salida_movibles(bigint),
  public.fn_salida_reordenar(uuid, bigint, bigint[], bigint[], uuid, text),
  public.fn_parada_cambiar_hora(uuid, bigint, time, text, uuid, text),
  public.fn_parada_cancelar(uuid, bigint, text, uuid, text) to authenticated;

-- Cola del móvil: el técnico reordena también sin cobertura («salida_reordenar»). Al reconectar, si la oficina
-- cambió la ruta, la propia función lo rechaza (orden visto ≠ actual) y el técnico lo ve en «Enviado».
-- Estas dos funciones se reescriben enteras con su texto vigente + la operación: fn_movil_trabajo desde
-- 20261207180000_mantenimiento_centro y fn_movil_ejecutar desde 20261213010000_auditoria_recogida_entrega (#358).
-- La migración va después de las de la auditoría del 13/12 (antes 20261211090000) para no deshacerlas ni que la pisen.
create or replace function public.fn_movil_trabajo(p_operacion text, p_args jsonb)
returns bigint language plpgsql stable security invoker set search_path = '' as $fn_resolver$
declare v_destino bigint;
begin
  case p_operacion
    when 'trabajo_abrir', 'parada_posponer', 'salida_reordenar' then return null;
    when 'trabajo_recoger', 'trabajo_identificar', 'trabajo_registrar_resultado', 'trabajo_entregar',
         'trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir', 'trabajo_no_realizado' then
      return (p_args ->> 'trabajo_id')::bigint;
    when 'trabajo_equipo_terminar', 'trabajo_equipo_situacion', 'trabajo_recibir' then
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


-- #310 sobre main 553a376: se conserva la fila elegida al identificar (#368: trabajo_equipo_id, situacion, cantidad).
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

-- #310 · P0 de R13 sobre e8d73d3: una visita CANCELADA no cuenta para el cierre de salida. No atribuye la recogida a su
-- salida ni compite con otra salida del mismo día; y una salida en curso con la visita cancelada no esconde lo recogido en
-- v_recogidos_sin_salida (queda a la vista para confirmar la llegada). Misma regla que ya tienen las aplazadas.
create or replace function public.fn_salida_cerrar(p_clave uuid, p_salida_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien   record;
  v_evento  public.eventos;
  v_salida  public.salidas;
  v_trabajos bigint[];   -- filas que trae esta salida (procedencia acreditada)
  v_dudosos  bigint[];
  v_filas_dudosas bigint[];
  v_n       integer;
  v_huella  text := md5(jsonb_build_array('salida_cerrar', p_salida_id)::text);
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Perfil sin permiso para cerrar una salida';
  end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('salida_cerrar|' || p_clave::text, 0));
  select * into v_evento from public.eventos where clave_operacion = p_clave;
  if found then
    if v_evento.tipo is distinct from 'salida_cerrar'
       or v_evento.registro_id is distinct from p_salida_id::text
       or v_evento.autor is distinct from v_quien.autor
       or v_evento.datos ->> 'peticion' is distinct from v_huella then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return coalesce((v_evento.datos ->> 'equipos')::integer, 0);
  end if;

  select * into v_salida from public.salidas where id = p_salida_id for update;
  if not found then raise exception 'La salida no existe'; end if;
  if v_salida.estado not in ('CONFIRMADA', 'EN_CURSO') then
    raise exception 'Solo se puede cerrar una salida confirmada (estado actual: %)', v_salida.estado;
  end if;

  with candidatas as (
    -- Filas recogidas de trabajos abiertos de taller que esta salida podría traer por sus paradas.
    select distinct te.id, te.trabajo_id
      from public.paradas p
      join public.trabajos t
        on t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
       and (t.id = p.trabajo_id or (p.trabajo_id is null and t.plan_id = p.plan_id))
      join public.trabajo_equipos te on te.trabajo_id = t.id and not te.anulado and te.situacion = 'RECOGIDO'
     where p.salida_id = p_salida_id and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
  ), acreditadas as (
    -- La recogida de ESA fila es de esta salida y de ninguna otra que también cubra su trabajo.
    select c.id, c.trabajo_id from candidatas c
     where public.fn_recogida_fila_de_salida(p_salida_id, c.id)
       and not exists (
         select 1 from public.paradas p2
           join public.salidas s2 on s2.id = p2.salida_id
           join public.trabajos t2 on t2.id = c.trabajo_id
          where p2.salida_id <> p_salida_id and s2.estado <> 'ANULADA'
            and p2.accion = 'RECOGIDA' and p2.confirmacion <> 'APLAZADA' and p2.cancelada_en is null
            and (p2.trabajo_id = c.trabajo_id or (p2.trabajo_id is null and p2.plan_id = t2.plan_id))
            and public.fn_recogida_fila_de_salida(s2.id, c.id))
  )
  select coalesce((select array_agg(id order by id) from acreditadas), '{}'),
         coalesce((select array_agg(distinct trabajo_id order by trabajo_id) from candidatas where id not in (select id from acreditadas)), '{}'),
         coalesce((select array_agg(id order by id) from candidatas where id not in (select id from acreditadas)), '{}')
    into v_trabajos, v_dudosos, v_filas_dudosas;

  with llegados as (
    update public.trabajo_equipos te
       set situacion = 'EN_TALLER', actualizado_por = v_quien.autor, actualizado_en = now()
     where te.id = any (v_trabajos) and not te.anulado and te.situacion = 'RECOGIDO'
     returning coalesce(te.cantidad, 1) as cantidad
  )
  select coalesce(sum(cantidad), 0)::integer into v_n from llegados;

  update public.salidas set estado = 'CERRADA' where id = p_salida_id;

  perform public.fn_evento_registrar(p_clave, 'salida_cerrar', 'salidas', p_salida_id::text,
    jsonb_build_object('salida_id', p_salida_id, 'equipos', v_n,
                       'trabajos', (select coalesce(jsonb_agg(distinct te.trabajo_id), '[]'::jsonb) from public.trabajo_equipos te where te.id = any (v_trabajos)),
                       'filas', to_jsonb(v_trabajos),
                       'sin_resolver', to_jsonb(v_dudosos), 'filas_sin_resolver', to_jsonb(v_filas_dudosas), 'peticion', v_huella),
    'OFICINA', v_quien.autor);
  return v_n;
end;
$$;
revoke all on function public.fn_salida_cerrar(uuid, bigint) from public, anon, authenticated;
grant execute on function public.fn_salida_cerrar(uuid, bigint) to authenticated;

create or replace view public.v_recogidos_sin_salida with (security_invoker = true) as
select te.id as trabajo_equipo_id, te.trabajo_id, t.plan_id, te.cantidad,
       exists (
         select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
          where s.estado = 'CERRADA' and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
            and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id))
            and exists (select 1 from public.eventos e where e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos'
                          and e.registro_id = t.id::text and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', te.id))
                          and (e.datos ->> 'fecha')::date = s.fecha
                          and (s.tecnico_id is null or e.autor = s.tecnico_id))
       ) as tras_cierre
  from public.trabajo_equipos te
  join public.trabajos t on t.id = te.trabajo_id
 where not te.anulado and te.situacion = 'RECOGIDO'
   and t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
   -- Fuera solo si una salida en curso la va a traer con procedencia acreditada (su fecha y su técnico).
   and not exists (
     select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
      where s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO') and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA' and p.cancelada_en is null
        and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id))
        and exists (select 1 from public.eventos e where e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos'
                      and e.registro_id = t.id::text and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', te.id))
                      and (e.datos ->> 'fecha')::date = s.fecha
                      and (s.tecnico_id is null or e.autor = s.tecnico_id)));
