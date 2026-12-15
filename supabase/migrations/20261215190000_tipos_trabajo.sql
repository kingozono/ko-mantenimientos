-- SAT-KO · Catálogo de 13 tipos de trabajo, trabajos sin plan y un solo mantenimiento abierto por plan (encargo BD-13).
-- Decisiones de administración que recoge (15/12/2026):
--   · 10:53 · los 13 tipos desde el inicio: MTO, MTP, INC, DIA, REP, REM, PRE, EST, INS, DES, FAB, ALQ, INT.
--   · 14:48 · opción A: el índice de «un trabajo abierto por plan y tipo» queda SOLO para el mantenimiento con plan (un MTO abierto por plan).
--     REP, INC, DIA, PRE y el resto pueden tener varios abiertos en el mismo plan: dos averías = dos T.
--   · D09 (14/12) · trabajos sin plan si tienen un centro identificado; D13: FAB e INT sin cliente ni centro.
-- Las reglas por tipo (plan obligatorio/prohibido/opcional, centro obligatorio o no) son PROPUESTA del paquete del 15/12: viven en la tabla
-- trabajo_tipos (columnas plan_regla y centro_regla) y se pueden cambiar con un UPDATE de datos, sin migración de esquema.
--
-- Compatibilidad: no se renombra ningún dato histórico. trabajos.tipo conserva MANTENIMIENTO y REPARACION (equivalen a MTO y REP: la tabla
-- trabajo_tipos los une por tipo_valor) y los otros 11 tipos se guardan con su código de tres letras. Todo lo que ya compara con
-- 'MANTENIMIENTO' o 'REPARACION' (renovaciones, pedidos, vencimientos, cierres) sigue igual y los tipos nuevos no entran en esos circuitos.
--
-- Efectos sobre el esquema:
--   · trabajos.plan_id admite vacío; trabajos.centro_id nuevo (se rellena con el centro del plan en los trabajos existentes).
--   · trabajos.tipo pasa de CHECK de dos valores a clave foránea de trabajo_tipos(tipo_valor).
--   · servicios.plan_id admite vacío SOLO para la reparación (el resultado de una reparación sin plan no toca vencimientos).
--   · trabajos_uno_abierto_idx (plan_id, tipo) se sustituye por un índice parcial solo de mantenimiento (mismo nombre).
--   · fn_trabajo_abrir cambia de firma (+ p_centro_id bigint DEFAULT NULL) y se reescribe UNA vez; otras 6 funciones se repasan y cambian (sección 5).
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración, la copia del día y los pasos de #43.
-- Vuelta atrás: supabase/vueltas/vuelta_20261215190000_tipos_trabajo.sql (se niega si ya hay trabajos sin plan, tipos nuevos o abiertos duplicados).

-- ---------------------------------------------------------------------------
-- 1. Catálogo de tipos de trabajo
-- ---------------------------------------------------------------------------

create table public.trabajo_tipos (
  codigo          text primary key check (codigo ~ '^[A-Z]{3}$'),
  tipo_valor      text not null unique,   -- lo que se guarda en trabajos.tipo (MANTENIMIENTO para MTO, REPARACION para REP; el código en el resto)
  nombre          text not null,
  grupo           text not null,
  descripcion     text not null,
  orden           smallint not null unique,
  plan_regla      text not null check (plan_regla in ('OBLIGATORIO', 'PROHIBIDO', 'OPCIONAL', 'NO_REQUERIDO')),
  centro_regla    text not null check (centro_regla in ('OBLIGATORIO', 'NO_REQUERIDO')),
  activo          boolean not null default true,
  version_reglas  smallint not null default 1
);
comment on table public.trabajo_tipos is 'Catálogo de tipos de trabajo (13 desde el 15/12/2026). Las reglas de plan y centro son propuesta: se cambian con UPDATE, sin migración.';
comment on column public.trabajo_tipos.plan_regla is 'OBLIGATORIO: el trabajo exige plan. PROHIBIDO: no admite plan. OPCIONAL y NO_REQUERIDO: con o sin plan (el paquete los distingue; hoy se comportan igual).';
comment on column public.trabajo_tipos.centro_regla is 'OBLIGATORIO: el trabajo exige centro (con plan, el del plan). NO_REQUERIDO: puede no tener cliente ni centro (FAB, INT, ALQ).';

insert into public.trabajo_tipos (codigo, tipo_valor, nombre, grupo, descripcion, orden, plan_regla, centro_regla) values
  ('MTO', 'MANTENIMIENTO', 'Mantenimiento',          'Mantenimiento',                  'Mantenimiento periódico asociado a un plan.',                                                       1, 'OBLIGATORIO',  'OBLIGATORIO'),
  ('MTP', 'MTP',          'Mantenimiento puntual',  'Mantenimiento',                  'Mantenimiento solicitado sin plan contratado.',                                                     2, 'PROHIBIDO',    'OBLIGATORIO'),
  ('INC', 'INC',          'Incidencia',             'Servicio técnico',               'Comunicación y resolución de una anomalía técnica.',                                                3, 'OPCIONAL',     'OBLIGATORIO'),
  ('DIA', 'DIA',          'Diagnóstico',            'Servicio técnico',               'Identificación de averías y valoración técnica.',                                                    4, 'OPCIONAL',     'OBLIGATORIO'),
  ('REP', 'REPARACION',   'Reparación',             'Servicio técnico',               'Reparación de equipos con o sin plan.',                                                             5, 'OPCIONAL',     'OBLIGATORIO'),
  ('REM', 'REM',          'Asistencia remota',      'Servicio técnico',               'Asistencia técnica a distancia, con o sin cargo.',                                                  6, 'NO_REQUERIDO', 'OBLIGATORIO'),
  ('PRE', 'PRE',          'Presupuesto',            'Presupuestos y estudios',        'Valoración técnica y económica de una intervención, incluida la visita para presupuestar.',         7, 'OPCIONAL',     'OBLIGATORIO'),
  ('INS', 'INS',          'Instalación',            'Instalaciones',                  'Instalación y puesta en marcha de equipos.',                                                        8, 'OPCIONAL',     'OBLIGATORIO'),
  ('DES', 'DES',          'Desinstalación',         'Instalaciones',                  'Desmontaje y retirada de equipos instalados.',                                                      9, 'OPCIONAL',     'OBLIGATORIO'),
  ('EST', 'EST',          'Estudio técnico',        'Presupuestos y estudios',        'Mediciones, dimensionamiento y estudios de soluciones.',                                           10, 'OPCIONAL',     'OBLIGATORIO'),
  ('FAB', 'FAB',          'Fabricación',            'Producción y trabajos internos', 'Fabricación y montaje de equipos propios.',                                                        11, 'PROHIBIDO',    'NO_REQUERIDO'),
  ('ALQ', 'ALQ',          'Alquiler y cesión',      'Producción y trabajos internos', 'Preparación, revisión y recuperación de equipos de alquiler o préstamo.',                          12, 'NO_REQUERIDO', 'NO_REQUERIDO'),
  ('INT', 'INT',          'Trabajo interno',        'Producción y trabajos internos', 'Reparación de stock, mantenimiento interno, prototipos y otros trabajos de taller.',               13, 'PROHIBIDO',    'NO_REQUERIDO');

alter table public.trabajo_tipos enable row level security;
revoke all on public.trabajo_tipos from public, anon;
grant select on public.trabajo_tipos to authenticated;
create policy trabajo_tipos_lectura on public.trabajo_tipos for select to authenticated using (true);
-- Sin políticas de escritura: solo el propietario (migraciones) y service_role cambian el catálogo.

-- ---------------------------------------------------------------------------
-- 2. trabajos: plan opcional, centro propio, tipo del catálogo, un solo mantenimiento abierto por plan
-- ---------------------------------------------------------------------------

alter table public.trabajos add column centro_id bigint references public.centros (id);
create index trabajos_centro_id_idx on public.trabajos (centro_id);

-- Los trabajos existentes (todos con plan) toman el centro de su plan.
update public.trabajos t set centro_id = p.centro_id from public.planes p where p.id = t.plan_id;

alter table public.trabajos alter column plan_id drop not null;
alter table public.trabajos drop constraint trabajos_tipo_check;
alter table public.trabajos add constraint trabajos_tipo_fkey foreign key (tipo) references public.trabajo_tipos (tipo_valor);
-- Un trabajo con plan tiene el centro del plan; la coherencia exacta la comprueba el disparador (sección 3).
alter table public.trabajos add constraint trabajos_plan_centro_check check (plan_id is null or centro_id is not null) not valid;
alter table public.trabajos validate constraint trabajos_plan_centro_check;

-- Opción A: un solo mantenimiento ABIERTO por plan. Reparación, incidencia, diagnóstico… pueden tener varios abiertos en el mismo plan.
-- Se conserva el NOMBRE trabajos_uno_abierto_idx: la pantalla Nuevo trabajo (main b194f8c) reconoce el duplicado por ese nombre.
drop index public.trabajos_uno_abierto_idx;
create unique index trabajos_uno_abierto_idx on public.trabajos (plan_id)
  where estado = 'ABIERTO' and tipo = 'MANTENIMIENTO';

-- servicios: la reparación sin plan guarda su resultado; el mantenimiento sigue exigiendo plan. (Los vencimientos, albaranes y renovaciones
-- buscan por plan_id con igualdad: una fila sin plan no entra en ninguno.)
alter table public.servicios alter column plan_id drop not null;
alter table public.servicios add constraint servicios_plan_check check (plan_id is not null or tipo = 'REPARACION');

-- ---------------------------------------------------------------------------
-- 3. Reglas por tipo en la base de datos (red de seguridad bajo fn_trabajo_abrir y bajo los INSERT directos de oficina)
-- ---------------------------------------------------------------------------

create function public.fn_trabajo_reglas_tipo() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_regla public.trabajo_tipos;
  v_centro bigint;
begin
  select t.* into v_regla from public.trabajo_tipos t where t.tipo_valor = new.tipo;
  if not found then
    raise exception 'El tipo de trabajo % no existe', new.tipo;
  end if;
  if not v_regla.activo and (tg_op = 'INSERT' or new.tipo is distinct from old.tipo) then
    raise exception 'El tipo de trabajo % no está habilitado', v_regla.codigo;
  end if;
  if new.plan_id is not null then
    select p.centro_id into v_centro from public.planes p where p.id = new.plan_id;
    if new.centro_id is null then
      new.centro_id := v_centro;
    elsif new.centro_id is distinct from v_centro then
      raise exception 'El centro del trabajo no es el del plan %', new.plan_id;
    end if;
  end if;
  if v_regla.plan_regla = 'OBLIGATORIO' and new.plan_id is null then
    raise exception 'El trabajo % necesita un plan', v_regla.codigo;
  end if;
  if v_regla.plan_regla = 'PROHIBIDO' and new.plan_id is not null then
    raise exception 'El trabajo % no admite plan', v_regla.codigo;
  end if;
  if v_regla.centro_regla = 'OBLIGATORIO' and new.centro_id is null then
    raise exception 'El trabajo % necesita un centro', v_regla.codigo;
  end if;
  return new;
end $$;
revoke all on function public.fn_trabajo_reglas_tipo() from public, anon, authenticated;

-- Solo al crear o al cambiar tipo, plan o centro: cerrar, anular o reasignar un trabajo antiguo no revalida nada.
create trigger trabajos_reglas_tipo before insert or update of tipo, plan_id, centro_id on public.trabajos
  for each row execute function public.fn_trabajo_reglas_tipo();


-- ---------------------------------------------------------------------------
-- 4. fn_trabajo_abrir: UN solo plan de cambios (sustituye a las reescrituras de 100000, 120000, 140000 y 150000)
-- ---------------------------------------------------------------------------
-- La firma gana un último parámetro opcional (p_centro_id) para los trabajos sin plan. La antigua de 9 parámetros se retira: dejar las dos
-- haría ambigua toda llamada con 9 argumentos (fn_pedidos_preparar, fn_aviso_registrar, fn_movil_ejecutar siguen llamando con 9, sin cambios).
DROP FUNCTION public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text);

CREATE FUNCTION public.fn_trabajo_abrir(p_clave uuid, p_plan_id text, p_tipo text, p_nivel_detalle text, p_cantidad integer DEFAULT NULL::integer, p_descripcion text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_centro_id bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev   text;
  v_tipo   public.trabajo_tipos;
  v_centro bigint;
  v_falta  bigint;
  v_id     bigint;
  v_donde  text := 'TALLER';
  v_n      integer := coalesce(cardinality(p_equipos), 0);
  v_total  integer;
begin
  -- Cerrojo por clave (20261215130000) y «usuario sin perfil activo»: lo hace fn_evento_existente. Un reintento devuelve el mismo trabajo.
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;

  -- Tipo: acepta el código del catálogo (MTO, REP…) o el valor guardado (MANTENIMIENTO, REPARACION). Las reglas salen del catálogo.
  select t.* into v_tipo from public.trabajo_tipos t
   where t.codigo = upper(btrim(p_tipo)) or t.tipo_valor = upper(btrim(p_tipo));
  if not found then
    raise exception 'El tipo de trabajo % no existe', coalesce(p_tipo, '(vacío)');
  end if;
  if not v_tipo.activo then
    raise exception 'El tipo de trabajo % no está habilitado', v_tipo.codigo;
  end if;
  if v_tipo.plan_regla = 'OBLIGATORIO' and p_plan_id is null then
    raise exception 'El trabajo % necesita un plan', v_tipo.codigo;
  end if;
  if v_tipo.plan_regla = 'PROHIBIDO' and p_plan_id is not null then
    raise exception 'El trabajo % no admite plan', v_tipo.codigo;
  end if;

  if p_plan_id is not null then
    select p.donde_se_hace, p.centro_id into v_donde, v_centro from public.planes p where p.id = p_plan_id;
    if not found then
      raise exception 'El plan % no existe', p_plan_id;
    end if;
    if p_centro_id is not null and p_centro_id is distinct from v_centro then
      raise exception 'El centro indicado no es el del plan %', p_plan_id;
    end if;
  else
    v_centro := p_centro_id;
    if v_centro is not null and not exists (select 1 from public.centros c where c.id = v_centro) then
      raise exception 'El centro % no existe', v_centro;
    end if;
  end if;
  if v_centro is null and v_tipo.centro_regla = 'OBLIGATORIO' then
    raise exception 'El trabajo % necesita un centro', v_tipo.codigo;
  end if;

  -- SEG: la lista de equipos tiene que ser de una sola dimensión (P2-1 del revisor sobre #434; 20261215150000).
  if array_ndims(p_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;

  -- SEG: un hueco vacío (NULL) en la lista de equipos se rechaza con su propio mensaje (P2-1 del revisor sobre #425).
  if array_position(p_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;

  -- SEG: un equipo que no existe tiene su propio mensaje (seguimiento de #421).
  select x.equipo_id into v_falta from unnest(p_equipos) as x(equipo_id)
   where x.equipo_id is not null and not exists (select 1 from public.equipos q where q.id = x.equipo_id)
   limit 1;
  if v_falta is not null then
    raise exception 'El equipo % no existe', v_falta;
  end if;

  -- SEG: cada equipo identificado tiene que ser del centro del trabajo o, si hay plan, estar en el plan (sin baja). Todos los roles.
  if exists (
       select 1 from unnest(p_equipos) as x(equipo_id)
         join public.equipos q on q.id = x.equipo_id
        where (q.centro_id is distinct from v_centro
               and not exists (select 1 from public.plan_equipos pe
                                where pe.plan_id = p_plan_id and pe.equipo_id = x.equipo_id and pe.baja_en is null))) then
    if p_plan_id is null then
      raise exception 'Hay equipos que no son del centro del trabajo';
    end if;
    raise exception 'Hay equipos que no son del centro del plan %', p_plan_id;
  end if;
  if p_nivel_detalle in ('CANTIDAD', 'MIXTO') and p_cantidad is null then
    raise exception 'El nivel % necesita la cantidad prevista', p_nivel_detalle;
  end if;
  if p_cantidad is not null and v_n > p_cantidad then
    raise exception 'Hay % equipos identificados y la cantidad prevista es %', v_n, p_cantidad;
  end if;

  -- Alcance: la cantidad prevista; si solo hay identificados, su número; sin cantidad, null.
  v_total := coalesce(p_cantidad, nullif(v_n, 0));

  -- Mensaje propio (castellano) en vez del 23505 en bruto. Se detecta DESPUÉS del cerrojo por clave: un reintento de la misma clave
  -- ya habrá vuelto antes con su trabajo. Mismo código 23505 y el nombre del índice en el texto: la app lo sigue reconociendo.
  -- Dos claves distintas a la vez pueden pasar esta comprobación: ahí sigue mandando el índice único.
  if v_tipo.tipo_valor = 'MANTENIMIENTO' and p_plan_id is not null
     and exists (select 1 from public.trabajos t where t.plan_id = p_plan_id and t.tipo = 'MANTENIMIENTO' and t.estado = 'ABIERTO') then
    raise exception 'Este plan ya tiene abierto un mantenimiento (trabajos_uno_abierto_idx)'
      using errcode = '23505', constraint = 'trabajos_uno_abierto_idx';
  end if;

  insert into public.trabajos (plan_id, centro_id, tipo, donde_se_hace)
  values (p_plan_id, v_centro, v_tipo.tipo_valor, v_donde)
  returning id into v_id;

  insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, descripcion, autor)
  values (v_id, 'INICIAL', p_nivel_detalle, v_total, p_descripcion, p_autor);

  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
  select v_id, e, 1, p_autor from unnest(p_equipos) as e;

  if p_cantidad is not null and p_cantidad > v_n then
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
    values (v_id, null, p_cantidad - v_n, p_autor);
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_abrir', 'trabajos', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'centro_id', v_centro, 'tipo', v_tipo.tipo_valor, 'codigo_tipo', v_tipo.codigo,
                       'nivel_detalle', p_nivel_detalle, 'cantidad', v_total, 'identificados', v_n),
    p_origen, p_autor);
  return v_id;
end $function$;

revoke all on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint) from public, anon;
grant execute on function public.fn_trabajo_abrir(uuid, text, text, text, integer, text, bigint[], uuid, text, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Funciones repasadas que cambian (create or replace: conservan SECURITY DEFINER, search_path y permisos)
-- ---------------------------------------------------------------------------

-- 5.1 Reabrir un trabajo cerrado al aplicar un conflicto: el choque «ya hay otro abierto» solo existe para el mantenimiento.
CREATE OR REPLACE FUNCTION public.fn_conflicto_resolver(p_clave uuid, p_conflicto_id bigint, p_decision text, p_resolucion text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien  record;
  v_conf   public.conflictos;
  v_ev     public.eventos;
  v_res    jsonb;
  v_args   jsonb;
  v_trab   public.trabajos;
  v_reab   boolean := false;
  v_clave_aplicada uuid;
  v_previo public.eventos;
begin
  -- Primero quién llama; después, si es un reintento, solo el de la misma persona y operación.
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol = 'tecnico' then
    raise exception 'Solo administración resuelve conflictos';
  end if;
  select * into v_previo from public.eventos e where e.clave_operacion = p_clave;
  if found then
    if v_previo.tipo <> 'conflicto_resolver' or (auth.uid() is not null and v_previo.autor is distinct from auth.uid()) then
      raise exception 'La clave % ya se usó en otra operación', p_clave;
    end if;
    return v_previo.datos -> 'resultado';
  end if;
  if p_decision not in ('APLICAR', 'DESCARTAR') then
    raise exception 'Decisión % no válida (APLICAR o DESCARTAR)', coalesce(p_decision, '?');
  end if;
  if length(trim(coalesce(p_resolucion, ''))) = 0 then
    raise exception 'Resolver un conflicto necesita una explicación';
  end if;

  select * into v_conf from public.conflictos c where c.id = p_conflicto_id for update;
  if not found then
    raise exception 'El conflicto % no existe', p_conflicto_id;
  end if;
  if v_conf.estado <> 'ABIERTO' then
    raise exception 'El conflicto % ya está resuelto', p_conflicto_id;
  end if;
  select * into v_ev from public.eventos e where e.id = v_conf.evento_movil_id;

  if p_decision = 'APLICAR' then
    v_args := coalesce(v_ev.datos -> 'args', '{}'::jsonb);
    if v_args ? 'trabajo_equipo_id' then
      v_args := jsonb_set(v_args, '{trabajo_equipo_id}',
        to_jsonb(public.fn_trabajo_equipo_vigente((v_args ->> 'trabajo_equipo_id')::bigint)));
    end if;
    if v_ev.datos ->> 'operacion' = 'rectificar' and v_args ->> 'tabla' = 'trabajo_equipos' then
      v_args := jsonb_set(v_args, '{registro_id}',
        to_jsonb(public.fn_trabajo_equipo_vigente((v_args ->> 'registro_id')::bigint)));
    end if;

    select * into v_trab from public.trabajos t where t.id = v_conf.trabajo_id for update;
    -- El destino de la anotación (ya traducido a la fila vigente) tiene que ser el trabajo del conflicto.
    if public.fn_movil_trabajo(v_ev.datos ->> 'operacion', v_args) is distinct from v_conf.trabajo_id then
      raise exception 'La anotación del conflicto % no corresponde a su trabajo: no se aplica', v_conf.id;
    end if;
    if v_trab.estado = 'CERRADO' then
      -- Opción A (15/12): solo el mantenimiento tiene «un abierto por plan». Los demás tipos admiten varios abiertos en el mismo plan.
      if v_trab.tipo = 'MANTENIMIENTO' and exists (select 1 from public.trabajos t2
                 where t2.plan_id = v_trab.plan_id and t2.tipo = 'MANTENIMIENTO' and t2.estado = 'ABIERTO') then
        raise exception 'Hay otro trabajo abierto del mismo plan y tipo: no se puede aplicar sobre el cerrado';
      end if;
      update public.trabajos set estado = 'ABIERTO', cerrado_en = null where id = v_trab.id;
      v_reab := true;
    end if;

    -- Se aplica como anotación del técnico que la hizo, con una clave nueva que queda enlazada en la
    -- resolución. Los registros que crea llevan como autor al técnico; quien autoriza, en el conflicto.
    v_clave_aplicada := gen_random_uuid();
    perform set_config('komto.autor_aplicado', coalesce(v_ev.autor::text, ''), true);
    v_res := public.fn_movil_ejecutar(v_clave_aplicada, v_ev.datos ->> 'operacion', v_args, v_ev.autor, 'MOVIL');
    perform set_config('komto.autor_aplicado', '', true);

    if v_reab then
      update public.trabajos
         set estado = 'CERRADO', cerrado_en = v_trab.cerrado_en, cerrado_por = v_trab.cerrado_por
       where id = v_trab.id;
    end if;
  end if;

  update public.conflictos
     set estado = 'RESUELTO', resolucion = p_decision || ': ' || trim(p_resolucion),
         resuelto_por = v_quien.autor, resuelto_en = now()
   where id = v_conf.id;

  perform public.fn_evento_registrar(
    p_clave, 'conflicto_resolver', 'conflictos', v_conf.id::text,
    jsonb_build_object('decision', p_decision, 'resultado', v_res, 'args_aplicados', v_args,
                       'reabierto_para_aplicar', v_reab, 'evento_original', v_ev.id,
                       'clave_aplicada', v_clave_aplicada, 'autor_original', v_ev.autor),
    p_origen, v_quien.autor);
  return v_res;
end $function$;

-- 5.2 Resultado: solo mantenimiento y reparación (los demás tipos aún no tienen dónde guardarlo); la reparación puede no tener plan.
CREATE OR REPLACE FUNCTION public.fn_trabajo_registrar_resultado(p_clave uuid, p_trabajo_id bigint, p_fecha date, p_completo boolean DEFAULT NULL::boolean, p_periodicidad_confirmada smallint DEFAULT NULL::smallint, p_notas text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev       text;
  v_trabajo    public.trabajos;
  v_prog       record;
  v_completo   boolean;
  v_resultado  text;
  v_renov      date;
  v_id         bigint;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  -- Solo mantenimiento y reparación guardan resultado en servicios (su tipo está limitado a esos dos). El resto de tipos no simula éxito.
  if v_trabajo.tipo not in ('MANTENIMIENTO', 'REPARACION') then
    raise exception 'El registro del resultado de un trabajo de tipo % aún no está habilitado', v_trabajo.tipo;
  end if;

  select * into v_prog from public.v_trabajos_progreso vp where vp.trabajo_id = p_trabajo_id;

  if v_prog.alcance_vigente is null then
    -- Sin cantidad: lo dice el técnico.
    if p_completo is null then
      raise exception 'Trabajo sin cantidad: hay que indicar si está completo';
    end if;
    v_completo := p_completo;
  else
    v_completo := v_prog.completo;
    if p_completo is not null and p_completo <> v_completo then
      raise exception 'Los equipos dicen % y se ha indicado %: revisa los equipos del trabajo',
        case when v_completo then 'completo' else 'no completo' end,
        case when p_completo then 'completo' else 'no completo' end;
    end if;
  end if;

  if v_completo then
    v_resultado := 'REALIZADO';
    if v_trabajo.tipo = 'MANTENIMIENTO' then
      -- Renueva el día en que se terminó el último equipo (sin cantidad: la fecha indicada).
      v_renov := coalesce(v_prog.fecha_ultimo_terminado, p_fecha);
    end if;
    if exists (select 1 from public.servicios s
               where s.trabajo_id = p_trabajo_id and s.resultado = 'REALIZADO' and not s.anulado) then
      raise exception 'El trabajo % ya tiene registrado su servicio realizado', p_trabajo_id;
    end if;
    insert into public.servicios
      (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion, periodicidad_confirmada, notas, creado_por)
    values
      (v_trabajo.plan_id, p_trabajo_id, v_trabajo.tipo, 'REALIZADO', p_fecha, v_renov,
       p_periodicidad_confirmada, p_notas, p_autor)
    returning id into v_id;
  else
    v_resultado := 'PARCIAL';
    -- Un solo parcial vigente por trabajo: si ya existe, se reutiliza.
    select s.id into v_id from public.servicios s
     where s.trabajo_id = p_trabajo_id and s.resultado = 'PARCIAL' and not s.anulado;
    if v_id is null then
      insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, notas, creado_por)
      values (v_trabajo.plan_id, p_trabajo_id, v_trabajo.tipo, 'PARCIAL', p_fecha, p_notas, p_autor)
      returning id into v_id;
    end if;
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_registrar_resultado', 'servicios', v_id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'resultado', v_resultado, 'fecha', p_fecha,
                       'fecha_renovacion', v_renov),
    p_origen, p_autor);
  return v_id;
end $function$;

-- 5.3 Pedidos: un trabajo sin plan o de otro tipo se rechaza con su motivo (antes el join con planes lo descartaba en silencio).
CREATE OR REPLACE FUNCTION public.fn_pedidos_contenido(p_trabajo_ids bigint[], p_fecha date, p_referencia text DEFAULT ''::text, p_pvp_centimos integer DEFAULT 0)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_ids     bigint[];
  v_id      bigint;
  v_lineas  text[] := '{}';
  r         record;
  c         text;
begin
  select array_agg(distinct t order by t) into v_ids
  from unnest(p_trabajo_ids) t where t is not null;
  if v_ids is null then
    raise exception 'No hay trabajos para el fichero de pedidos';
  end if;
  if p_fecha is null then
    raise exception 'Falta la fecha del pedido';
  end if;
  if p_pvp_centimos is null or p_pvp_centimos < 0 then
    raise exception 'El precio (en céntimos) no puede ser negativo ni vacío';
  end if;

  select t into v_id from unnest(v_ids) t
  where not exists (select 1 from public.trabajos w where w.id = t) limit 1;
  if found then
    raise exception 'El trabajo % no existe (o no tienes permiso para verlo)', v_id;
  end if;
  select w.id into v_id from public.trabajos w where w.id = any (v_ids) and w.estado = 'ANULADO' limit 1;
  if found then
    raise exception 'El trabajo % está anulado: no lleva pedido', v_id;
  end if;
  -- Sin plan o de un tipo distinto de mantenimiento/reparación: sin pedido (D17: el pedido sin plan está pendiente de probar en Líder).
  -- Antes del cambio el join con planes lo descartaba en silencio; ahora se rechaza con su motivo.
  select w.id into v_id from public.trabajos w
   where w.id = any (v_ids) and (w.plan_id is null or w.tipo not in ('MANTENIMIENTO', 'REPARACION')) limit 1;
  if found then
    raise exception 'El trabajo % no lleva pedido: solo los de mantenimiento y reparación con plan (el pedido sin plan está pendiente de decisión)', v_id;
  end if;
  -- Alcance vigente 0 (ajustado a cero): no hay nada que pedir. Sin cantidad (null) sí: va 1.
  select a.trabajo_id into v_id
  from (
    select distinct on (x.trabajo_id) x.trabajo_id, x.cantidad
    from public.trabajo_alcance x
    where x.trabajo_id = any (v_ids)
    order by x.trabajo_id, x.id desc
  ) a
  where a.cantidad = 0
  limit 1;
  if found then
    raise exception 'El trabajo % tiene el alcance en 0: no lleva pedido', v_id;
  end if;

  for r in
    with alcance as (
      -- Alcance vigente: el último registro (el id respeta el orden de aplicación).
      select distinct on (a.trabajo_id) a.trabajo_id, a.cantidad, a.descripcion
      from public.trabajo_alcance a
      where a.trabajo_id = any (v_ids)
      order by a.trabajo_id, a.id desc
    )
    select
      w.id, w.plan_id, w.tipo,
      cl.codigo_erp, ce.numero, w.su_pedido,
      -- Zona del ERP: dos niveles (NN.NN); un código de tres niveles se recorta (#117).
      case when ce.zona_codigo is null then ''
           else array_to_string((string_to_array(ce.zona_codigo, '.'))[1:2], '.') end as zona_erp,
      coalesce(ce.nombre, cl.nombre)                       as nombre,
      coalesce(k.direccion, ce.direccion)                  as direccion,
      coalesce(k.codigo_postal, ce.codigo_postal)          as codigo_postal,
      coalesce(k.poblacion, ce.poblacion)                  as poblacion,
      coalesce(k.provincia, ce.provincia)                  as provincia,
      coalesce(k.telefono, ce.telefono)                    as telefono,
      coalesce(k.email, ce.email)                          as email,
      coalesce(k.contacto, ce.contacto)                    as contacto,
      al.cantidad,
      coalesce(al.descripcion, p.descripcion_equipos)      as descripcion
    from public.trabajos w
    join public.planes p    on p.id = w.plan_id
    join public.centros ce  on ce.id = p.centro_id
    join public.clientes cl on cl.id = ce.cliente_id
    left join alcance al    on al.trabajo_id = w.id
    left join lateral (
      select
        max(cc.valor) filter (where cc.campo = 'direccion')      as direccion,
        max(cc.valor) filter (where cc.campo = 'codigo_postal')  as codigo_postal,
        max(cc.valor) filter (where cc.campo = 'poblacion')      as poblacion,
        max(cc.valor) filter (where cc.campo = 'provincia')      as provincia,
        max(cc.valor) filter (where cc.campo = 'telefono')       as telefono,
        max(cc.valor) filter (where cc.campo = 'email')          as email,
        max(cc.valor) filter (where cc.campo = 'contacto')       as contacto
      from public.correcciones_centro cc
      where cc.centro_id = ce.id and cc.estado = 'VIGENTE'
    ) k on true
    where w.id = any (v_ids)
    order by w.id
  loop
    -- Cabecera: 24 campos
    c := array_to_string(array[
      '1',                                                                   -- 1 TIPO
      upper(replace('C' || r.codigo_erp || 'X' || r.numero, ' ', '')),       -- 2 NIF de la dirección
      public.fn_pedidos_campo(r.nombre),                                     -- 3 NOMBRE
      public.fn_pedidos_campo(r.direccion),                                  -- 4 DIRECCIÓN
      public.fn_pedidos_campo(r.codigo_postal),                              -- 5 CP
      public.fn_pedidos_campo(r.poblacion),                                  -- 6 POBLACIÓN
      public.fn_pedidos_campo(r.provincia),                                  -- 7 PROVINCIA
      public.fn_pedidos_campo(r.telefono),                                   -- 8 TELEFONO
      '',                                                                    -- 9 MOVIL
      '',                                                                    -- 10 FAX
      '',                                                                    -- 11 E-MAIL: siempre vacío (#53)
      coalesce(nullif(public.fn_pedidos_campo(r.su_pedido), ''),
               'SAT ' || extract(year from p_fecha)::int::text),             -- 12 SPEDIDO: el del cliente o SAT año
      '1',                                                                   -- 13 ESDIRECCION
      (r.codigo_erp::integer)::text,                                         -- 14 CODCLIENTE
      public.fn_pedidos_campo(r.contacto),                                   -- 15 CONTACTO
      to_char(p_fecha, 'DD-MM-YYYY'),                                        -- 16 FECHAPEDIDO
      '',                                                                    -- 17 FECHAENTREGA
      'KO-MTO trabajo ' || r.id::text,                                       -- 18 COMENTARIO
      r.plan_id,                                                             -- 19 SREFENCIA
      '0',                                                                   -- 20 LISTAPRECIOS
      '0',                                                                   -- 21 CODTRANSPOR
      'ES',                                                                  -- 22 PAIS (ISO 2 letras)
      public.fn_pedidos_campo(r.zona_erp),                                   -- 23 ZONA (dos niveles)
      '2'                                                                     -- 24 SERIE del pedido (servicios)
    ], ';');
    v_lineas := v_lineas || c;

    -- Líneas guardadas para el trabajo (#117): una por artículo, con su cantidad y precio.
    if exists (select 1 from public.pedido_lineas pl where pl.trabajo_id = r.id and not pl.anulada) then
      for c in
        select array_to_string(array[
          '2',
          public.fn_pedidos_campo(pl.referencia),
          public.fn_pedidos_campo(pl.descripcion),
          pl.cantidad_centesimas::text,
          pl.pvp_centimos::text
        ], ';')
        from public.pedido_lineas pl
        where pl.trabajo_id = r.id and not pl.anulada
        order by pl.orden, pl.id
      loop
        v_lineas := v_lineas || c;
      end loop;
      continue;
    end if;

    -- Sin líneas guardadas: una línea (comportamiento de #50). Línea: 5 campos. Sin cantidad en el alcance (null) → 1 (se factura «mantenimiento equipos
    -- de ozono»). El alcance 0 ya se ha rechazado arriba.
    c := array_to_string(array[
      '2',
      public.fn_pedidos_campo(p_referencia),
      public.fn_pedidos_campo(
        case r.tipo when 'REPARACION' then 'Reparación equipos de ozono' else 'Mantenimiento equipos de ozono' end
        || coalesce(' · ' || nullif(btrim(r.descripcion), ''), '')),
      (coalesce(r.cantidad, 1) * 100)::text,
      p_pvp_centimos::text
    ], ';');
    v_lineas := v_lineas || c;
  end loop;

  return array_to_string(v_lineas, E'\r\n') || E'\r\n';
end $function$;

-- 5.4 Identificar un equipo del bloque: el centro sale del trabajo si no hay plan; sin plan no se da de alta en plan_equipos.
CREATE OR REPLACE FUNCTION public.fn_trabajo_identificar(p_clave uuid, p_trabajo_id bigint, p_modelo text DEFAULT NULL::text, p_numero_serie text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_equipo_id bigint DEFAULT NULL::bigint, p_modelo_id bigint DEFAULT NULL::bigint, p_trabajo_equipo_id bigint DEFAULT NULL::bigint, p_situacion text DEFAULT NULL::text, p_cantidad integer DEFAULT NULL::integer)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev text;
  v_autor uuid;
  v_trabajo public.trabajos;
  v_centro bigint;
  v_bloque public.trabajo_equipos;
  v_equipo public.equipos;
  v_modelo_id bigint;
  v_serie text := public.fn_equipo_normalizar(p_numero_serie);
  v_candidatos bigint[];
  v_locales bigint[];
  v_centro_anterior bigint;
  v_vinculos bigint[];
  v_vinculo bigint;
  v_movimiento bigint;
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  select a.autor into v_autor from public.fn_autor_rol(p_autor) a;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  perform pg_advisory_xact_lock(152, 1);
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;

  if p_trabajo_equipo_id is not null then
    -- #361 (P0-02): la fila física que eligió el técnico (en el cliente, en el taller…), no la primera por orden.
    select * into v_bloque from public.trabajo_equipos te
    where te.id = p_trabajo_equipo_id and te.trabajo_id = p_trabajo_id
    for update;
    if not found or v_bloque.anulado or v_bloque.equipo_id is not null
       or (p_situacion is not null and v_bloque.situacion is distinct from p_situacion)
       or (p_cantidad is not null and v_bloque.cantidad is distinct from p_cantidad) then
      raise exception 'Los equipos elegidos ya no están así (se han dividido, identificado o anulado). Vuelve a abrir el trabajo y elige de nuevo';
    end if;
  else
    -- Anotaciones anteriores sin fila elegida: solo si todas las unidades sin identificar están en el mismo sitio.
    if (select count(distinct te.situacion) from public.trabajo_equipos te
         where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado) > 1 then
      raise exception 'Hay equipos sin identificar en sitios distintos (en el cliente, en el taller…): no se sabe cuál es. Vuelve a abrir el trabajo y elige el equipo';
    end if;
    select * into v_bloque from public.trabajo_equipos te
    where te.trabajo_id = p_trabajo_id and te.equipo_id is null and not te.anulado
    order by (te.situacion in ('TERMINADO', 'ENTREGADO')), te.id
    limit 1 for update;
    if not found then
      raise exception 'No quedan equipos sin identificar en el trabajo %; si es un equipo de más, ajusta antes el alcance', p_trabajo_id;
    end if;
  end if;
  select coalesce((select p.centro_id from public.planes p where p.id = v_trabajo.plan_id), v_trabajo.centro_id) into v_centro;
  if v_centro is null then
    raise exception 'El trabajo no tiene centro: no se pueden identificar equipos';
  end if;

  if p_equipo_id is not null then
    select * into v_equipo from public.equipos
    where id = public.fn_equipo_id_vigente(p_equipo_id) and activo and centro_id = v_centro;
    if not found then raise exception 'El equipo seleccionado no está activo en el centro del trabajo'; end if;
  else
    if p_modelo_id is null then
      v_modelo_id := public.fn_equipo_modelo(p_modelo);
    else
      select id into v_modelo_id from public.modelos_equipos where id = p_modelo_id and activo;
      if not found then raise exception 'El modelo no existe o está de baja'; end if;
    end if;
    select array_agg(e.id), array_agg(e.id) filter (where e.centro_id = v_centro)
      into v_candidatos, v_locales from public.equipos e
    where e.activo and e.modelo_id = v_modelo_id and e.numero_serie_norm = v_serie;
    if cardinality(v_locales) = 1 then
      select * into v_equipo from public.equipos where id = v_locales[1];
    elsif cardinality(v_candidatos) > 1 then
      raise exception 'Hay varios equipos con ese modelo y serie. Selecciona el equipo del centro o pide a administración que revise el caso';
    elsif cardinality(v_candidatos) = 1 then
      select * into v_equipo from public.equipos where id = v_candidatos[1];
    else
      insert into public.equipos(centro_id, modelo, modelo_id, numero_serie, alta_desde, creado_por)
      values (v_centro, p_modelo, p_modelo_id, p_numero_serie,
              case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_autor)
      returning * into v_equipo;
    end if;
  end if;

  if exists (select 1 from public.trabajo_equipos te
    where te.trabajo_id = p_trabajo_id and not te.anulado and te.equipo_id = v_equipo.id) then
    raise exception 'El equipo ya está identificado en el trabajo';
  end if;

  if v_equipo.centro_id is distinct from v_centro then
    if exists (
      select 1 from public.fn_equipos_ubicacion() u
      where u.equipo_id = v_equipo.id and (u.situacion in ('RECOGIDO', 'EN_TALLER')
        or (u.situacion in ('PARCIAL', 'TERMINADO') and u.donde_se_hace = 'TALLER'))
    ) then
      raise exception 'El equipo está fuera del centro en otro trabajo abierto. Administración debe revisar el movimiento';
    end if;
    v_centro_anterior := v_equipo.centro_id;
    update public.equipos set centro_id = v_centro where id = v_equipo.id;
    with bajas as (
      update public.plan_equipos set baja_en = greatest(alta_en, v_hoy)
      where equipo_id = v_equipo.id and baja_en is null
      returning id
    )
    select array_agg(id) into v_vinculos from bajas;
  end if;
  if v_trabajo.plan_id is not null then
    insert into public.plan_equipos(plan_id, equipo_id, alta_en)
    values (v_trabajo.plan_id, v_equipo.id, v_hoy)
    on conflict (plan_id, equipo_id) where baja_en is null do nothing
    returning id into v_vinculo;
  end if;

  if v_equipo.centro_id is distinct from v_centro then
    insert into public.equipos_revision
      (tipo, equipo_id, centro_anterior_id, centro_nuevo_id, trabajo_id, vinculos_anteriores, vinculo_nuevo_id)
    values ('MOVIMIENTO', v_equipo.id, v_centro_anterior, v_centro, p_trabajo_id, coalesce(v_vinculos, '{}'), v_vinculo)
    returning id into v_movimiento;
  end if;

  update public.trabajo_equipos
  set cantidad = greatest(cantidad - 1, 1), anulado = (cantidad = 1),
      actualizado_por = v_autor, actualizado_en = now()
  where id = v_bloque.id;

  insert into public.trabajo_equipos
    (trabajo_id, equipo_id, cantidad, situacion, terminado_en, entregado_en, actualizado_por)
  values (p_trabajo_id, v_equipo.id, 1, v_bloque.situacion, v_bloque.terminado_en, v_bloque.entregado_en, v_autor);

  perform public.fn_evento_registrar(p_clave, 'trabajo_identificar', 'equipos', v_equipo.id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'modelo', v_equipo.modelo, 'numero_serie', v_equipo.numero_serie,
      'movimiento_id', v_movimiento, 'trabajo_equipo_id', v_bloque.id, 'centro_anterior_id', v_centro_anterior, 'centro_id', v_centro),
    p_origen, v_autor);
  return v_equipo.id;
end;
$function$;

-- 5.5 Equipos que se pueden recoger: el centro sale del trabajo si no hay plan.
CREATE OR REPLACE FUNCTION public.fn_equipos_para_recogida(p_trabajo_id bigint)
 RETURNS TABLE(equipo_id bigint, modelo_id bigint, modelo text, numero_serie text, del_plan boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select e.id, e.modelo_id, coalesce(m.nombre, e.modelo), e.numero_serie, pe.id is not null
  from public.trabajos t
  left join public.planes p on p.id = t.plan_id
  join public.equipos e on e.centro_id = coalesce(p.centro_id, t.centro_id)
  left join public.modelos_equipos m on m.id = e.modelo_id
  left join public.plan_equipos pe on pe.plan_id = t.plan_id and pe.equipo_id = e.id and pe.baja_en is null
  where t.id = p_trabajo_id and t.estado = 'ABIERTO' and e.activo
    and ((select public.fn_es_oficina()) or (select public.fn_es_tecnico()) and (t.tecnico_id is null or t.tecnico_id = (select auth.uid())))
    and not exists (select 1 from public.trabajo_equipos te where te.trabajo_id = t.id and te.equipo_id = e.id and not te.anulado)
  order by (pe.id is not null) desc, coalesce(m.nombre, e.modelo), e.numero_serie, e.id;
$function$;

-- 5.6 Enlazar la visita de la ruta con el trabajo: sin visita explícita, solo si el trabajo es el único abierto del plan.
CREATE OR REPLACE FUNCTION public.fn_evento_enlazar_parada()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
     -- Con varios trabajos abiertos en el mismo plan (varias averías, opción A del 15/12) «el trabajo del plan» ya no es único:
     -- sin visita explícita no se adivina cuál es; solo se enlaza si es el único abierto del plan.
     and (select count(*) from public.trabajos x where x.plan_id = v_plan and x.estado = 'ABIERTO') = 1
     -- Tampoco por plan se enlaza la visita de la ruta de otro técnico (P1 sobre 746a4a1): solo las salidas de
     -- quien registra, salvo que registre oficina/administración (o un proceso sin autor).
     and (new.autor is null or s.tecnico_id = new.autor
          or exists (select 1 from public.usuarios u
                      where u.id = new.autor and u.activo and u.rol in ('administracion', 'oficina')));
  if coalesce(array_length(v_paradas, 1), 0) = 1 then
    update public.paradas set trabajo_id = v_trabajo where id = v_paradas[1] and trabajo_id is null;
  end if;
  return null;
end $function$;

-- 5.7 Equipos en Taller: la fila «por cantidad» de un trabajo sin plan toma el centro del trabajo (antes quedaba vacío). Mismas columnas y orden.
create or replace view public.v_equipos_situacion
with (security_invoker = true)
as
with ub as (
  select * from public.fn_equipos_ubicacion()
),
identificados as (
  select e.id as equipo_id, e.modelo, e.numero_serie, 1 as cantidad,
         coalesce(ub.situacion, 'EN_CLIENTE') as situacion, ub.situacion_desde,
         ub.terminado_en, ub.entregado_en, ub.trabajo_id as trabajo_ubicacion,
         coalesce(ub.trabajo_visible, true) as trabajo_visible,   -- sin trabajo abierto: nada que ocultar
         coalesce(ub.trabajos_abiertos, case when ub.equipo_id is null then 0 end) as trabajos_abiertos,
         -- #403 (revisión preventiva): si el equipo está en un trabajo que este perfil VE, el plan es el de ese
         -- trabajo, aunque sea vacío: una reparación sin plan NO hereda el plan, el vencimiento ni la prioridad del
         -- plan activo al que pertenece el equipo. Sin trabajo, o con un trabajo que el perfil no ve (solo ubicación),
         -- se mantiene lo de siempre: el plan vigente del equipo.
         case when ub.equipo_id is not null and ub.trabajo_visible then ub.plan_id
              else coalesce(ub.plan_id, pe.plan_id) end as plan_id,
         coalesce(ub.donde_se_hace, e.donde_se_mantiene) as donde_se_hace,
         e.centro_id as centro_equipo
  from public.equipos e
  left join ub on ub.equipo_id = e.id
  left join lateral (
    select x.plan_id from public.plan_equipos x
    where x.equipo_id = e.id and x.baja_en is null
    order by x.alta_en desc, x.id desc limit 1
  ) pe on true
  where (ub.equipo_id is not null) or (e.activo and pe.plan_id is not null)
),
filas as (
  select null::bigint as fila_id, i.equipo_id, i.modelo, i.numero_serie, i.cantidad, i.situacion,
         i.situacion_desde, i.terminado_en, i.entregado_en, i.trabajos_abiertos, i.plan_id,
         w.id as trabajo_id, i.trabajo_visible,
         w.tipo as trabajo_tipo, i.donde_se_hace, w.tecnico_id, i.centro_equipo
  from identificados i
  left join public.trabajos w on w.id = i.trabajo_ubicacion
  union all
  -- Filas sin equipo identificado (por cantidad) de los trabajos abiertos visibles.
  select te.id, null::bigint, null::text, null::text, te.cantidad, te.situacion,
         te.actualizado_en, te.terminado_en, te.entregado_en, 1, w.plan_id,
         w.id, true, w.tipo, w.donde_se_hace, w.tecnico_id, w.centro_id
  from public.trabajo_equipos te
  join public.trabajos w on w.id = te.trabajo_id
  where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is null
)
select
  f.fila_id,
  f.equipo_id,
  f.modelo,
  f.numero_serie,
  f.cantidad,
  f.situacion,
  f.situacion_desde,
  ((now() at time zone 'Europe/Madrid')::date - (f.situacion_desde at time zone 'Europe/Madrid')::date) as dias_en_situacion,
  f.terminado_en,
  f.entregado_en,
  f.trabajos_abiertos,
  f.trabajo_id,
  f.trabajo_visible,
  f.trabajo_tipo,
  f.donde_se_hace,
  f.tecnico_id,
  f.plan_id,
  ce.id            as centro_id,
  cl.codigo_erp    as cliente_codigo,
  cl.nombre        as cliente,
  ce.numero        as centro_numero,
  ce.nombre        as centro,
  ce.poblacion,
  ce.zona_codigo,
  pr.alcance_vigente,
  pr.terminados    as trabajo_terminados,
  pr.pendientes    as trabajo_pendientes,
  pr.pendientes_entrega as trabajo_pendientes_entrega,
  v.vencimiento,
  v.dias           as dias_vencimiento,
  v.estado         as estado_plan,
  v.prioridad
from filas f
-- #403 (primer corte): sin plan, la fila NO se pierde. El centro sale del plan y, si no hay plan, del equipo
-- identificado (custodia). Una fila por cantidad de un trabajo sin plan queda con centro vacío hasta que el
-- trabajo tenga su propio centro (D09, migración aparte). Con los datos actuales, ver la cabecera: la única
-- diferencia es el equipo sin plan_equipos activo en un trabajo que el perfil no ve, que ya no se pierde.
left join public.planes p   on p.id = f.plan_id
left join public.centros ce on ce.id = coalesce(p.centro_id, f.centro_equipo)
left join public.clientes cl on cl.id = ce.cliente_id
left join public.v_trabajos_progreso pr on pr.trabajo_id = f.trabajo_id
left join public.v_vencimientos v on v.plan_id = f.plan_id;
