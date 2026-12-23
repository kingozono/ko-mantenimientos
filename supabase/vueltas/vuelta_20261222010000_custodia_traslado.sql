-- Vuelta atrás de 20261222010000_custodia_traslado.sql (encargo 2A, parte 1: traslado, guarda de custodia y cierre «Pasa a otro trabajo»).
--
-- SE NIEGA A CORRER (P1 del revisor sobre c61ea70) si existe CUALQUIER fila de trabajo_equipos —de un trabajo abierto,
-- cerrado o anulado, y aunque la fila esté anulada— que la migración haya dejado con un histórico que las funciones
-- anteriores no saben leer:
--   · una baja sin reparar (baja_sin_reparar_en): fn_pedidos_contenido de antes no la distingue y facturaría ese equipo
--     como si se hubiera reparado (la REP sin resultado entera, o el equipo no reparado de una REP mixta);
--   · un traslado registrado (situación TRASLADADO, trasladado_a o traslado_de): el origen se cerró como «Pasa a otro
--     trabajo» sin servicio, y con las funciones anteriores esa fila contaría como «por entregar» o como servida.
-- Y también si hay un trabajo ABIERTO con un equipo reciclado sin reparar en el taller (la baja aún no se ha cerrado).
-- Es decir: la vuelta solo es posible mientras la migración no se haya usado para nada de esto (p. ej., justo después de
-- aplicarla). Si ya hay algún histórico, NO se vuelve atrás: se corrige hacia delante con otra migración, que decide
-- administración. Así la versión revertida nunca convive con un histórico que pudiera facturar equipos sin servicio.
-- Las filas que la versión revertida pueda crear después no tienen ese problema: con las funciones anteriores un equipo en
-- el taller no se puede dar de baja mientras su trabajo esté abierto, ni se puede cerrar un trabajo con equipos sin
-- entregar, ni trasladar (la función desaparece); el ensayo lo prueba con una REP sin resultado y una REP mixta.
--
-- Qué hace:
--   · Quita el disparador trabajo_equipos_guarda_custodia y las funciones fn_trabajo_trasladar, fn_trabajo_traslado_fila,
--     fn_trabajo_equipos_guarda_custodia, fn_equipo_baja_en_taller y fn_te_custodia.
--   · Repone EXACTAMENTE (texto de pg_get_functiondef antes de la migración) fn_trabajo_abrir, fn_equipos_ubicacion,
--     fn_trabajo_cerrar, fn_trabajo_registrar_resultado, fn_pedidos_contenido, fn_equipo_baja_bloqueos, fn_equipo_baja,
--     fn_equipo_baja_comprobar y fn_equipo_alta_de_nuevo (estas cuatro, las de #576).
--   · v_pedidos_afectados vuelve a la de main (20261223090000, #604): sin los avisos «TRASLADO DE EQUIPOS» ni «BAJA SIN
--     REPARAR», y con quién anuló el trabajo y por qué. Si está aplicada la 20261223110000 (la unión), se deshace ANTES.
--   · v_trabajos_progreso vuelve a su cálculo anterior en todas sus columnas; las cuatro columnas nuevas (trasladados,
--     pasa_a_otro_trabajo, bajas_sin_reparar y cerrable_sin_resultado) se quedan al final, solo informativas
--     (CREATE OR REPLACE VIEW no puede quitar columnas); bajas_sin_reparar queda a 0.
--
-- Qué NO deshace: las columnas trasladado_a, traslado_de, baja_sin_reparar_en y baja_sin_reparar_motivo, la situación
-- TRASLADADO en la restricción y las restricciones nuevas se conservan, para que la migración se pueda volver a aplicar
-- encima (usa «if not exists»). Como la vuelta solo corre si ninguna fila las usa, quedan vacías; las funciones anteriores
-- no las leen ni las escriben.
--
-- PROTECCIONES QUE SE PIERDEN al volver atrás (1.3 de docs/ANTES_DEL_DICTAMEN.md): vuelve a poder meterse el mismo equipo en
-- dos trabajos abiertos (B1–B6 del informe del encargo 1) y la entrega en un trabajo vuelve a borrar la custodia del otro
-- en Equipos (A9, B4); y un equipo en el taller sin reparar vuelve a no poder darse de baja mientras su trabajo esté
-- abierto (por eso no puede nacer en la versión revertida una REP sin resultado ni mixta); y vuelve a poder darse de alta
-- un equipo reciclado sin reparar cuyo trabajo sigue abierto (P1 de Codex sobre 93da3a7); y desaparecen el traslado y el
-- cierre «Pasa a otro trabajo» con traslado. La protección de facturación de las bajas sin reparar y los traslados no se
-- pierde: no hay ninguno (la vuelta se niega si los hay) y la versión revertida no puede crearlos. Nada se borra ni se corrompe; es el comportamiento de antes.
--
-- ATÓMICA Y CON BLOQUEO (P1 del revisor sobre c4ed557): todo el script va en UNA transacción (begin; … commit;) y lo
-- primero que hace es BLOQUEAR trabajo_equipos (ACCESS EXCLUSIVE) y trabajos y equipos (SHARE: nadie escribe en ellas).
-- Solo después cuenta el histórico. Una baja sin reparar o un traslado en curso sin confirmar hace ESPERAR a la vuelta y,
-- al confirmarse, la vuelta lo ve y se niega; mientras dura la vuelta nadie puede crear histórico nuevo, y el bloqueo se
-- mantiene hasta el commit, después de reponer las funciones. Si se niega (o falla cualquier sentencia), no se ha cambiado
-- nada. Se ejecuta tal cual: psql -v ON_ERROR_STOP=1 -f <este fichero>. Fallo cerrado: si alguien quitara el begin, el
-- LOCK TABLE suelto falla («solo en bloques de transacción») y la guarda comprueba además que el bloqueo es suyo.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261222010000.sql (secuencial) y
-- supabase/vueltas/ensayo_concurrencia_20261222010000.py (dos sesiones: baja sin reparar o traslado sin confirmar).

begin;

-- 1. Bloqueo ANTES de contar (no se puede colar histórico entre la comprobación y la reposición de las funciones).
lock table public.trabajo_equipos in access exclusive mode;
lock table public.trabajos, public.equipos in share mode;

do $$
declare v text; n bigint;
begin
  -- 0. Fallo cerrado: el bloqueo de trabajo_equipos tiene que ser de esta transacción.
  if not exists (select 1 from pg_locks l
                  where l.pid = pg_backend_pid() and l.locktype = 'relation' and l.granted
                    and l.relation = 'public.trabajo_equipos'::regclass and l.mode = 'AccessExclusiveLock') then
    raise exception 'Vuelta atrás detenida: falta el bloqueo de trabajo_equipos (ejecuta el fichero entero, dentro de su transacción)'
      using errcode = 'restrict_violation';
  end if;

  -- 2. Histórico que las funciones anteriores no saben leer, en cualquier trabajo (abierto, cerrado o anulado).
  select count(distinct te.trabajo_id),
         string_agg(distinct 'T-' || lpad(te.trabajo_id::text, 5, '0'), ', ')
    into n, v
  from public.trabajo_equipos te
  where te.baja_sin_reparar_en is not null
     or te.baja_sin_reparar_motivo is not null
     or te.situacion = 'TRASLADADO'
     or te.trasladado_a is not null
     or te.traslado_de is not null;
  if n > 0 then
    raise exception 'Vuelta atrás detenida: % trabajo(s) con equipos dados de baja sin reparar o trasladados (%). Con las funciones anteriores esos equipos se facturarían sin servicio: no se vuelve atrás, se corrige hacia delante', n, v
      using errcode = 'restrict_violation';
  end if;

  -- 3. Trabajos abiertos con un equipo reciclado sin reparar en el taller (baja aún sin cerrar en su trabajo).
  select string_agg(distinct 'T-' || lpad(w.id::text, 5, '0'), ', ') into v
  from public.trabajo_equipos te join public.trabajos w on w.id = te.trabajo_id
  join public.equipos e on e.id = te.equipo_id
  where not te.anulado and w.estado = 'ABIERTO'
    and te.situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL') and not e.activo and e.baja_motivo = 'RECICLAJE'
    and w.tipo is distinct from 'DES';
  if v is not null then
    raise exception 'Vuelta atrás detenida: hay trabajos abiertos con equipos dados de baja sin reparar (%). Ciérralos antes', v
      using errcode = 'restrict_violation';
  end if;
end $$;

drop trigger if exists trabajo_equipos_guarda_custodia on public.trabajo_equipos;
drop function if exists public.fn_trabajo_trasladar(uuid, bigint, bigint, bigint[], uuid, text);
drop function if exists public.fn_trabajo_traslado_fila(bigint, bigint, uuid, boolean);
drop function if exists public.fn_trabajo_equipos_guarda_custodia();

-- fn_trabajo_abrir (definición anterior)
CREATE OR REPLACE FUNCTION public.fn_trabajo_abrir(p_clave uuid, p_plan_id text, p_tipo text, p_nivel_detalle text, p_cantidad integer DEFAULT NULL::integer, p_descripcion text DEFAULT NULL::text, p_equipos bigint[] DEFAULT '{}'::bigint[], p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text, p_centro_id bigint DEFAULT NULL::bigint, p_trabajo_origen_id bigint DEFAULT NULL::bigint)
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
  v_origen record;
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

  -- Enlace con el trabajo que lleva a este (INC no resuelta → REP, PRE aceptado → INS): existe, no está anulado y es del mismo centro.
  if p_trabajo_origen_id is not null then
    select w.id, w.estado, coalesce(pl.centro_id, w.centro_id) as centro_id into v_origen
      from public.trabajos w left join public.planes pl on pl.id = w.plan_id
     where w.id = p_trabajo_origen_id;
    if not found then
      raise exception 'El trabajo de origen % no existe', p_trabajo_origen_id;
    end if;
    if v_origen.estado = 'ANULADO' then
      raise exception 'El trabajo de origen % está anulado', p_trabajo_origen_id;
    end if;
    if v_origen.centro_id is distinct from v_centro then
      raise exception 'El trabajo de origen % no es del mismo centro', p_trabajo_origen_id;
    end if;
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

  insert into public.trabajos (plan_id, centro_id, tipo, donde_se_hace, trabajo_origen_id)
  values (p_plan_id, v_centro, v_tipo.tipo_valor, v_donde, p_trabajo_origen_id)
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
                       'nivel_detalle', p_nivel_detalle, 'cantidad', v_total, 'identificados', v_n,
                       'trabajo_origen_id', p_trabajo_origen_id),
    p_origen, p_autor);
  return v_id;
end $function$;

-- fn_equipos_ubicacion (definición anterior)
CREATE OR REPLACE FUNCTION public.fn_equipos_ubicacion()
 RETURNS TABLE(equipo_id bigint, plan_id text, situacion text, situacion_desde timestamp with time zone, terminado_en date, entregado_en date, donde_se_hace text, trabajo_id bigint, trabajo_visible boolean, trabajos_abiertos integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is not null and public.fn_mi_rol() is null then
    return;                   -- cuenta sin perfil activo: nada
  end if;
  -- Los datos del trabajo (id, plan, fechas, lugar y recuento) solo si el perfil puede verlo (oficina,
  -- su técnico o, si no tiene técnico, cualquier técnico); si no, solo la ubicación física;
  -- la ubicación sí, para todos (revisión de #131).
  return query
  select u.equipo_id,
         case when u.visible then u.plan_id end,
         -- Sin acceso al trabajo: solo la ubicación física (en el taller o en el cliente)
         case when u.visible then u.situacion
              when u.fuera then 'EN_TALLER' else 'EN_CLIENTE' end,
         case when u.visible then u.actualizado_en end,
         case when u.visible then u.terminado_en end,
         case when u.visible then u.entregado_en end,
         case when u.visible then u.donde_se_hace end,
         case when u.visible then u.trabajo_id end,
         u.visible,
         case when u.visible then u.n end
  from (
    select distinct on (b.equipo_id)
           b.equipo_id, b.plan_id,
           -- Estado de taller anterior a una entrega (de otro trabajo, aunque ya esté cerrado): el
           -- equipo ya volvió al cliente, así que sale como ENTREGADO (revisión de #131).
           case when b.fuera and b.ultima_entrega is not null and b.actualizado_en <= b.ultima_entrega
                then 'ENTREGADO' else b.situacion end as situacion,
           b.actualizado_en, b.terminado_en, b.entregado_en,
           b.donde_se_hace, b.trabajo_id, b.visible,
           -- Una entrega posterior deja sin valor los estados de taller anteriores de otro trabajo
           -- (revisión de #131). Solo ENTREGADO cuenta como entrega: TERMINADO en el CENTRO no.
           (b.fuera and (b.ultima_entrega is null or b.actualizado_en > b.ultima_entrega)) as fuera,
           -- Recuento solo de los trabajos abiertos que este perfil puede ver (revisión de #131):
           -- no revela que existe un trabajo ajeno del mismo equipo.
           (count(*) filter (where b.visible) over (partition by b.equipo_id))::integer as n
    from (
      select te.equipo_id, te.id as te_id, w.plan_id, te.situacion, te.actualizado_en, te.terminado_en,
             te.entregado_en, w.donde_se_hace, w.id as trabajo_id,
             -- Fuera del cliente: recogido o en taller, o parcial/terminado en un trabajo de TALLER
             -- (en un trabajo en el CENTRO, terminado significa mantenido allí).
             (te.situacion in ('RECOGIDO', 'EN_TALLER')
              or (te.situacion in ('PARCIAL', 'TERMINADO') and (w.donde_se_hace = 'TALLER' or te.recibido_en is not null))) as fuera,
             -- Mismo criterio que tecnico_lee / fn_trabajo_es_mio: el suyo o uno sin técnico.
             coalesce(auth.uid() is null or public.fn_es_oficina()
                      or (public.fn_es_tecnico() and (w.tecnico_id is null or w.tecnico_id = auth.uid())),
                      false) as visible,
             -- Última entrega del equipo en cualquier trabajo (abierto o ya cerrado)
             (select max(x.actualizado_en) from public.trabajo_equipos x
               where x.equipo_id = te.equipo_id and not x.anulado and x.situacion = 'ENTREGADO') as ultima_entrega
      from public.trabajo_equipos te
      join public.trabajos w on w.id = te.trabajo_id
      where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is not null
    ) b
    order by b.equipo_id,
             (b.fuera and (b.ultima_entrega is null or b.actualizado_en > b.ultima_entrega)) desc,
             b.actualizado_en desc, b.te_id desc
  ) u;
end;
$function$;

-- fn_trabajo_cerrar (definición anterior)
CREATE OR REPLACE FUNCTION public.fn_trabajo_cerrar(p_clave uuid, p_trabajo_id bigint, p_notas text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien record;
  v_previo text;
  v_motivo text;
  v_huella text := md5(jsonb_build_array('trabajo_cerrar', p_trabajo_id, p_notas)::text);
begin
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion') then
    raise exception 'Solo oficina y administración cierran trabajos';
  end if;

  -- El cierre comparte el bloqueo del trabajo con entrega, resultado y rectificación.
  perform 1 from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo no existe';
  end if;

  -- El reintento concurrente lee el evento una vez liberado el bloqueo.
  v_previo := public.fn_dato_reintento(p_clave, 'trabajo_cerrar', v_huella);
  if v_previo is not null then
    return v_previo::bigint;
  end if;

  select p.motivo_no_cerrable into v_motivo
  from public.v_trabajos_progreso p where p.trabajo_id = p_trabajo_id;
  if v_motivo is not null then
    raise exception '%', v_motivo;
  end if;

  update public.trabajos
     set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor
   where id = p_trabajo_id;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_cerrar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('notas', p_notas, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return p_trabajo_id;
end;
$function$;

-- fn_trabajo_registrar_resultado (definición anterior)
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
  v_tipo_serv  text;
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  v_trabajo := public.fn_trabajo_abierto(p_trabajo_id);
  -- Mantenimiento, mantenimiento puntual (MTP) y reparación guardan resultado en servicios. El MTP se guarda como servicio de MANTENIMIENTO sin plan
  -- (no mueve vencimientos hasta que se le ofrezca y cree un plan). El resto de tipos se terminan con fn_trabajo_terminar: no simulan un resultado.
  if v_trabajo.tipo not in ('MANTENIMIENTO', 'MTP', 'REPARACION') then
    raise exception 'El registro del resultado de un trabajo de tipo % aún no está habilitado', v_trabajo.tipo;
  end if;
  v_tipo_serv := case v_trabajo.tipo when 'MTP' then 'MANTENIMIENTO' else v_trabajo.tipo end;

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
    if v_tipo_serv = 'MANTENIMIENTO' then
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
      (v_trabajo.plan_id, p_trabajo_id, v_tipo_serv, 'REALIZADO', p_fecha, v_renov,
       p_periodicidad_confirmada, p_notas, p_autor)
    returning id into v_id;
  else
    v_resultado := 'PARCIAL';
    -- Un solo parcial vigente por trabajo: si ya existe, se reutiliza.
    select s.id into v_id from public.servicios s
     where s.trabajo_id = p_trabajo_id and s.resultado = 'PARCIAL' and not s.anulado;
    if v_id is null then
      insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, notas, creado_por)
      values (v_trabajo.plan_id, p_trabajo_id, v_tipo_serv, 'PARCIAL', p_fecha, p_notas, p_autor)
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

-- fn_pedidos_contenido (definición anterior)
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
  -- Llevan pedido: mantenimiento, reparación, instalación, desinstalación, presupuesto (solo aceptado); la asistencia remota solo si se marcó CON cargo al terminar.
  -- Incidencia, diagnóstico, estudio técnico, mantenimiento puntual, fabricación, alquiler y trabajo interno no llevan. Con o sin plan (sin plan, campo 19 = T-nnnnn).
  select w.id into v_id from public.trabajos w
   where w.id = any (v_ids)
     and not (w.tipo in ('MANTENIMIENTO', 'REPARACION', 'INS', 'DES')
              or (w.tipo = 'PRE' and exists (select 1 from public.trabajo_terminados tt where tt.trabajo_id = w.id and tt.resultado = 'ACEPTADO'))
              or (w.tipo = 'REM' and exists (select 1 from public.trabajo_terminados tt where tt.trabajo_id = w.id and tt.con_cargo is true)))
   limit 1;
  if found then
    raise exception 'El trabajo % no lleva pedido: solo mantenimiento, reparación, instalación, desinstalación, presupuesto aceptado y asistencia remota con cargo', v_id;
  end if;
  select w.id into v_id from public.trabajos w left join public.planes pl on pl.id = w.plan_id
   where w.id = any (v_ids) and coalesce(pl.centro_id, w.centro_id) is null limit 1;
  if found then
    raise exception 'El trabajo % no tiene centro: no lleva pedido', v_id;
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
    left join public.planes p on p.id = w.plan_id
    join public.centros ce  on ce.id = coalesce(p.centro_id, w.centro_id)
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
      coalesce(r.plan_id, 'T-' || lpad(r.id::text, 5, '0')),                 -- 19 SREFENCIA: el plan o, sin plan, el número de trabajo T-nnnnn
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
        case r.tipo when 'REPARACION' then 'Reparación equipos de ozono'
                    when 'INS' then 'Instalación equipos de ozono'
                    when 'DES' then 'Desinstalación equipos de ozono'
                    when 'PRE' then 'Presupuesto equipos de ozono'
                    when 'REM' then 'Asistencia remota equipos de ozono'
                    else 'Mantenimiento equipos de ozono' end
        || coalesce(' · ' || nullif(btrim(r.descripcion), ''), '')),
      (coalesce(r.cantidad, 1) * 100)::text,
      p_pvp_centimos::text
    ], ';');
    v_lineas := v_lineas || c;
  end loop;

  return array_to_string(v_lineas, E'\r\n') || E'\r\n';
end $function$;

-- fn_equipo_baja_bloqueos (definición anterior)
CREATE OR REPLACE FUNCTION public.fn_equipo_baja_bloqueos(p_equipo_id bigint)
 RETURNS TABLE(trabajo_id bigint, tipo text, codigo_tipo text, situacion text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select t.id, t.tipo, tt.codigo, te.situacion
  from public.trabajo_equipos te
  join public.trabajos t on t.id = te.trabajo_id
  left join public.trabajo_tipos tt on tt.tipo_valor = t.tipo
  where te.equipo_id = p_equipo_id and not te.anulado
    and t.estado = 'ABIERTO'
    and te.situacion <> 'ENTREGADO'
    and not (tt.codigo is not distinct from 'DES' and te.situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL', 'TERMINADO'))
  order by t.id;
$function$;

-- fn_equipo_baja (definición anterior)
CREATE OR REPLACE FUNCTION public.fn_equipo_baja(p_clave uuid, p_equipo_id bigint, p_motivo text, p_nota text DEFAULT NULL::text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev text; v_quien record; e public.equipos; m public.motivos_baja_equipo; b record;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_planes jsonb; v_completa boolean;
  v_huella text := md5(jsonb_build_array('equipo_baja', p_equipo_id, p_motivo, nullif(btrim(coalesce(p_nota, '')), ''))::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'equipo_baja', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración dan de baja un equipo';
  end if;
  select * into m from public.motivos_baja_equipo where codigo = p_motivo and activo;
  if not found then raise exception 'Elige el motivo de la baja'; end if;
  if m.exige_nota and v_nota is null then
    raise exception 'Con el motivo «%» hay que escribir una nota', m.nombre;
  end if;
  select * into e from public.equipos where id = p_equipo_id for update;
  if not found then raise exception 'El equipo no existe'; end if;

  v_completa := not e.activo;
  if v_completa and e.baja_motivo is not null then
    raise exception 'El equipo ya está de baja';
  end if;
  if not v_completa then
    select * into b from public.fn_equipo_baja_bloqueos(e.id) limit 1;
    if found then
      if b.codigo_tipo = 'DES' then
        raise exception 'El equipo sigue instalado según la desinstalación T-%: termínala (lo da de baja) y después indica aquí el motivo',
          lpad(b.trabajo_id::text, 5, '0');
      end if;
      raise exception 'El equipo tiene trabajo pendiente en T-% (%): ciérralo o entrégalo antes de darlo de baja',
        lpad(b.trabajo_id::text, 5, '0'), coalesce((select tt.nombre from public.trabajo_tipos tt where tt.tipo_valor = b.tipo), b.tipo);
    end if;
  end if;

  update public.equipos
     set activo = false, baja_motivo = m.codigo, baja_nota = v_nota, baja_por = v_quien.autor
   where id = e.id;

  -- Sale de sus planes (los vínculos no se borran: se les pone fecha de baja).
  with fuera as (
    update public.plan_equipos pe set baja_en = greatest(pe.alta_en, v_hoy)
     where pe.equipo_id = e.id and pe.baja_en is null
    returning pe.plan_id
  )
  select coalesce(jsonb_agg(plan_id order by plan_id), '[]') into v_planes from fuera;

  perform public.fn_evento_registrar(p_clave, 'equipo_baja', 'equipos', e.id::text,
    jsonb_build_object('motivo', m.codigo, 'motivo_nombre', m.nombre, 'nota', v_nota, 'fecha', v_hoy, 'planes', v_planes,
                       'completa_baja_anterior', v_completa,
                       'baja_en_anterior', case when v_completa then e.baja_en end,
                       'peticion', v_huella), p_origen, v_quien.autor);
  return e.id;
end $function$;

-- fn_equipo_baja_comprobar (definición anterior)
CREATE OR REPLACE FUNCTION public.fn_equipo_baja_comprobar(p_equipo_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_quien record; e public.equipos;
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración dan de baja un equipo';
  end if;
  select * into e from public.equipos where id = p_equipo_id;
  if not found then raise exception 'El equipo no existe'; end if;
  return jsonb_build_object(
    'activo', e.activo,
    'baja_motivo', e.baja_motivo,
    'planes', coalesce((select jsonb_agg(jsonb_build_object('plan_id', pe.plan_id, 'alta_en', pe.alta_en) order by pe.plan_id)
                        from public.plan_equipos pe where pe.equipo_id = e.id and pe.baja_en is null), '[]'),
    'bloqueos', coalesce((select jsonb_agg(jsonb_build_object('trabajo_id', b.trabajo_id, 'tipo', b.tipo, 'codigo_tipo', b.codigo_tipo,
                                                              'situacion', b.situacion) order by b.trabajo_id)
                          from public.fn_equipo_baja_bloqueos(e.id) b), '[]'));
end $function$;

-- fn_equipo_alta_de_nuevo (definición anterior, la de #576: sin la guarda del servicio que cuenta con la baja)
CREATE OR REPLACE FUNCTION public.fn_equipo_alta_de_nuevo(p_clave uuid, p_equipo_id bigint, p_motivo text, p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev text; v_quien record; e public.equipos;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_huella text := md5(jsonb_build_array('equipo_alta_de_nuevo', p_equipo_id, nullif(btrim(coalesce(p_motivo, '')), ''))::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'equipo_alta_de_nuevo', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración vuelve a dar de alta un equipo';
  end if;
  if v_motivo is null then raise exception 'Explica por qué se vuelve a dar de alta'; end if;
  select * into e from public.equipos where id = p_equipo_id for update;
  if not found then raise exception 'El equipo no existe'; end if;
  if e.activo then raise exception 'El equipo no está de baja'; end if;
  if e.sustituido_por is not null then
    raise exception 'Este equipo fue sustituido por otro: no se vuelve a dar de alta';
  end if;

  update public.equipos set activo = true where id = e.id;   -- equipos_baja_limpiar quita motivo, nota y quién

  perform public.fn_evento_registrar(p_clave, 'equipo_alta_de_nuevo', 'equipos', e.id::text,
    jsonb_build_object('motivo', v_motivo,
                       'baja_anterior', jsonb_build_object('motivo', e.baja_motivo, 'nota', e.baja_nota, 'baja_en', e.baja_en,
                                                           'baja_por', e.baja_por),
                       'peticion', v_huella), p_origen, v_quien.autor);
  return e.id;
end $function$;

drop function if exists public.fn_equipo_baja_en_taller(bigint);

-- v_trabajos_progreso (cálculo anterior + las cuatro columnas informativas al final)
CREATE OR REPLACE VIEW public.v_trabajos_progreso AS
WITH alcance AS (
         SELECT DISTINCT ON (a.trabajo_id) a.trabajo_id,
            a.nivel_detalle,
            a.cantidad
           FROM trabajo_alcance a
          ORDER BY a.trabajo_id, a.id DESC
        ), equipos AS (
         SELECT te.trabajo_id,
            sum(te.cantidad) FILTER (WHERE te.situacion = ANY (ARRAY['TERMINADO'::text, 'ENTREGADO'::text])) AS terminados,
            sum(te.cantidad) FILTER (WHERE te.situacion = 'ENTREGADO'::text) AS entregados,
            sum(te.cantidad) FILTER (WHERE te.situacion = 'TERMINADO'::text) AS pendientes_entrega,
            sum(te.cantidad) FILTER (WHERE te.equipo_id IS NULL) AS sin_identificar,
            sum(te.cantidad) FILTER (WHERE te.equipo_id IS NOT NULL) AS identificados,
            sum(te.cantidad) FILTER (WHERE te.situacion <> 'ENTREGADO'::text) AS no_entregados,
            sum(te.cantidad) FILTER (WHERE te.situacion <> 'ENTREGADO'::text AND (tw.donde_se_hace = 'TALLER'::text OR (te.situacion = ANY (ARRAY['RECOGIDO'::text, 'EN_TALLER'::text])) OR te.recibido_en IS NOT NULL)) AS por_entregar,
            max(te.terminado_en) AS fecha_ultimo_terminado,
            sum(te.cantidad) FILTER (WHERE te.situacion = 'TRASLADADO'::text) AS trasladados,
            sum(te.cantidad) FILTER (WHERE te.situacion = 'TRASLADADO'::text AND te.terminado_en IS NULL) AS trasladados_sin_terminar,
            sum(te.cantidad) FILTER (WHERE te.situacion <> 'TRASLADADO'::text OR te.terminado_en IS NOT NULL) AS resto
           FROM trabajo_equipos te
             JOIN trabajos tw ON tw.id = te.trabajo_id
          WHERE NOT te.anulado
          GROUP BY te.trabajo_id
        )
 SELECT t.id AS trabajo_id,
    t.plan_id,
    t.tipo,
    t.estado,
    al.nivel_detalle,
    al.cantidad AS alcance_vigente,
    COALESCE(e.identificados, 0::bigint)::integer AS identificados,
    COALESCE(e.sin_identificar, 0::bigint)::integer AS sin_identificar,
    COALESCE(e.terminados, 0::bigint)::integer AS terminados,
    GREATEST(COALESCE(al.cantidad, 0) - COALESCE(e.terminados, 0::bigint), 0::bigint)::integer AS pendientes,
    COALESCE(e.pendientes_entrega, 0::bigint)::integer AS pendientes_entrega,
    COALESCE(e.entregados, 0::bigint)::integer AS entregados,
    al.cantidad IS NOT NULL AND al.cantidad > 0 AND COALESCE(e.terminados, 0::bigint) >= al.cantidad AS completo,
    e.fecha_ultimo_terminado,
    cierre.motivo IS NULL AS se_puede_cerrar,
    cierre.motivo AS motivo_no_cerrable,
    COALESCE(e.trasladados, 0::bigint)::integer AS trasladados,
    COALESCE(e.trasladados_sin_terminar, 0::bigint) > 0 AND COALESCE(e.resto, 0::bigint) = 0 AS pasa_a_otro_trabajo,
    0 AS bajas_sin_reparar,
    COALESCE(e.trasladados_sin_terminar, 0::bigint) > 0 AND COALESCE(e.resto, 0::bigint) = 0 AS cerrable_sin_resultado
   FROM trabajos t
     LEFT JOIN alcance al ON al.trabajo_id = t.id
     LEFT JOIN equipos e ON e.trabajo_id = t.id
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN auth.uid() IS NOT NULL AND NOT fn_es_oficina() THEN 'Solo oficina y administración cierran trabajos'::text
                    WHEN t.estado <> 'ABIERTO'::text THEN 'El trabajo ya está cerrado'::text
                    WHEN NOT (EXISTS ( SELECT 1
                       FROM servicios s
                      WHERE s.trabajo_id = t.id AND s.resultado = 'REALIZADO'::text AND NOT s.anulado)) THEN 'Falta registrar el resultado REALIZADO'::text
                    WHEN COALESCE(e.por_entregar, 0::bigint) > 0 THEN format('Quedan %s equipos por entregar'::text, e.por_entregar)
                    ELSE NULL::text
                END AS motivo) cierre;
ALTER VIEW public.v_trabajos_progreso SET (security_invoker = true);

-- v_pedidos_afectados: la de main (20261223090000, #604), sin los avisos de traslado ni de baja sin reparar.
create or replace view public.v_pedidos_afectados
with (security_invoker = true) as
with cambios as (
  -- Rectificaciones (con su momento)
  select (e.datos ->> 'trabajo_id')::bigint as trabajo_id,
         'RECTIFICACION'::text as cambio,
         e.registrado_en as cambiado_en,
         e.autor,
         e.datos ->> 'motivo' as motivo
  from public.eventos e
  where e.tipo = 'rectificar' and e.datos ? 'trabajo_id' and e.datos ->> 'trabajo_id' is not null
  union all
  -- Ajustes de alcance
  select e.registro_id::bigint, 'AJUSTE DE ALCANCE', e.registrado_en, e.autor, e.datos ->> 'motivo'
  from public.eventos e
  where e.tipo = 'trabajo_alcance_ajustar'
  union all
  -- Trabajo anulado, con su momento (sin momento: anulado antes de existir anulado_en, cuenta siempre)
  select t.id, 'TRABAJO ANULADO', t.anulado_en, ea.autor, ea.motivo
  from public.trabajos t
  left join lateral (
    select e.autor, e.datos ->> 'motivo' as motivo
    from public.eventos e
    where e.tipo = 'trabajo_anular' and e.tabla = 'trabajos' and e.registro_id = t.id::text
    order by e.id desc
    limit 1
  ) ea on true
  where t.estado = 'ANULADO'
)
select
  f.id                    as fichero_id,
  f.nombre_fichero,
  f.estado                as estado_fichero,
  f.generado_en,
  f.importado_en,
  c.trabajo_id,
  t.plan_id,
  c.cambio,
  c.cambiado_en,
  c.autor,
  c.motivo,
  case
    when f.estado = 'GENERADO' and c.cambio = 'TRABAJO ANULADO' then 'RETIRAR Y REGENERAR SIN ESE TRABAJO'
    when f.estado = 'GENERADO' then 'REGENERAR'
    else 'REVISAR EN EL ERP'
  end as accion
from public.pedidos_ficheros f
cross join lateral unnest(f.trabajo_ids) as ft(trabajo_id)
join cambios c on c.trabajo_id = ft.trabajo_id
join public.trabajos t on t.id = c.trabajo_id
where f.estado <> 'ANULADO'
  and (c.cambiado_en is null or c.cambiado_en > f.generado_en)
  -- Pendiente de importar y ya regenerado: hay un fichero posterior al cambio con ese trabajo.
  -- (No vale para un fichero ya importado: el pedido sigue en el ERP hasta que se revise allí.)
  and not (f.estado = 'GENERADO' and c.cambio <> 'TRABAJO ANULADO' and exists (
    select 1 from public.pedidos_ficheros f2
    where f2.id <> f.id and f2.estado <> 'ANULADO'
      and c.trabajo_id = any (f2.trabajo_ids)
      and f2.generado_en > f.generado_en
      and (c.cambiado_en is null or f2.generado_en > c.cambiado_en)))
  -- Importado y revisado en el ERP después del cambio
  and not (f.estado = 'IMPORTADO_LIDER' and exists (
    select 1 from public.eventos r
    where r.tipo = 'pedidos_confirmar_revision' and r.registro_id = f.id::text
      and (c.cambiado_en is null or r.registrado_en >= c.cambiado_en)));

drop function if exists public.fn_te_custodia(text, text, timestamptz);

commit;
