-- SAT-KO · Encargo 2A «custodia completa», parte 1: traslado de un equipo entre trabajos (REP → MTP), guarda contra el
-- mismo equipo en dos trabajos, cierre de la reparación «Pasa a otro trabajo» y baja en el taller sin reparar
-- (decisiones 1 a 4 de administración del 21/12/2026).
--
-- Decisiones (21/12, aprobadas):
--   1. Traslado REP→MTP: solo desde un trabajo de origen ABIERTO; atómico, idempotente (clave de operación), copia
--      `recibido_en`. Se corrige la regla de la «última entrega» de fn_equipos_ubicacion: una entrega en un trabajo ya no
--      borra la custodia de otro.
--   2. Un equipo bajo custodia por otro trabajo abierto: el programa IMPIDE abrir o meter el mismo equipo en otro trabajo
--      (el mensaje dice en qué trabajo está y que se traslade desde allí).
--   3. La reparación cuyo equipo pasa sin reparar al mantenimiento se cierra como «Pasa a otro trabajo», sin reparar, con
--      enlace al trabajo destino; no genera servicio REPARACION/REALIZADO falso ni pedido de reparación.
--   4. Baja de un equipo en el taller sin reparar: solo con el motivo Reciclaje / achatarrado (catálogo de #576) y una nota
--      de que el cliente lo acepta; en otro caso, bloquea.
--   5. (22/12, 07:55; P2 del dictamen sobre 824041a) Los traslados solo se permiten de REPARACIÓN a MANTENIMIENTO (de plan,
--      MTO, o puntual, MTP) y de MANTENIMIENTO (MTO o MTP) a REPARACIÓN. Cualquier otro par (REP→REP, MTP→MTO,
--      DIA→REP…) se rechaza con un mensaje claro, en las dos vías (fn_trabajo_trasladar y fn_trabajo_abrir con origen
--      abierto); la comprobación está en fn_trabajo_traslado_fila, por donde pasan las dos. Abrir un trabajo enlazado a otro
--      SIN traslado (origen cerrado, o equipos que siguen en el cliente) no cambia.
--   6. (22/12, 10:18) También se permite de INCIDENCIA (INC) a REPARACIÓN: el técnico se lleva el equipo en la visita de la
--      incidencia y se repara en el taller. La INC de origen se termina después como «Pasa a otro trabajo»
--      (fn_trabajo_terminar, resuelto PASA_A_OTRO): su fila TRASLADADO no cuenta como «por entregar» ni bloquea el cierre,
--      y una INC no lleva pedido ni servicio. INC→MTO, INC→MTP, INC→INC… siguen rechazados.
--
-- Qué añade o cambia:
--   · Situación nueva TRASLADADO en trabajo_equipos («Pasó a otro trabajo»): la fila de origen deja de estar bajo custodia de
--     su trabajo sin haberse entregado. Columnas `trasladado_a` (fila destino, obligatoria con TRASLADADO) y `traslado_de`
--     (en la fila destino, la fila de origen). No se usa `origen_fila` (es de las identificaciones de bloques).
--   · fn_te_custodia (interna): el criterio de custodia de siempre en un solo sitio (recogido o en taller; parcial o
--     terminado en un trabajo del taller o con `recibido_en`).
--   · Disparador trabajo_equipos_guarda_custodia (fn_trabajo_equipos_guarda_custodia):
--       a) Una fila TRASLADADO no cambia nunca más: cualquier operación sobre ella (terminar, situación, recibir,
--          rectificar, entregar…, también las que llegan tarde por la cola del móvil) se rechaza de forma visible (P0001,
--          «El equipo pasó al trabajo T-…: anótalo allí»).
--       b) Un equipo bajo custodia de otro trabajo abierto no entra en este trabajo (alta de la fila, identificación, cambio
--          de equipo o reactivación) ni pasa aquí a custodia (recoger, recibir, llegada de un transporte, situación EN_TALLER,
--          rectificación…). Cerrojo por equipo (pg_advisory_xact_lock) para que dos sesiones no lo metan a la vez.
--          Las filas que ya estaban duplicadas antes de esta migración no se tocan ni bloquean otras operaciones suyas:
--          la guarda solo mira el paso a custodia o la entrada del equipo.
--   · fn_trabajo_traslado_fila (interna) y fn_trabajo_trasladar (operación): trasladan a un trabajo destino ABIERTO del mismo
--     centro las filas bajo custodia del origen ABIERTO. La fila destino nace EN_TALLER (o RECOGIDO si aún no ha llegado al
--     taller), con `recibido_en` copiado: el trabajo destino tiene su propio trabajo pendiente, no se da por hecho. La fila
--     de origen pasa a TRASLADADO conservando su `terminado_en` (si ya estaba reparada, la reparación cuenta como hecha).
--   · fn_trabajo_abrir: con `p_trabajo_origen_id` ABIERTO, los equipos indicados que están bajo custodia del origen se
--     trasladan en la misma operación y con la misma clave (evento trabajo_abrir con «trasladados»). Un equipo bajo
--     custodia de OTRO trabajo abierto se rechaza. Con un origen CERRADO se sigue admitiendo el enlace (como hasta ahora),
--     sin traslado.
--   · fn_equipos_ubicacion: sin las filas TRASLADADO y sin la regla de la última entrega de otro trabajo (decisión 1).
--   · v_trabajos_progreso: lo trasladado y lo dado de baja sin reparar no cuentan como pendientes de entregar; lo trasladado
--     sin terminar y lo dado de baja sin reparar salen del alcance efectivo (completo y pendientes). Columnas nuevas al
--     final: `trasladados`, `pasa_a_otro_trabajo`, `bajas_sin_reparar` y `cerrable_sin_resultado`. Un trabajo en el que no
--     queda nada (todos sus equipos pasaron a otro trabajo sin terminar o se dieron de baja sin reparar) se puede cerrar sin
--     servicio REALIZADO. (Las filas de equipos de baja solo se ven así con un perfil que lee esos equipos; el cierre es de
--     oficina y administración, que los leen todos.)
--   · fn_trabajo_cerrar: en ese caso cierra sin servicio; si algún equipo pasó a otro trabajo, como «Pasa a otro trabajo»
--     (trabajo_terminados.resuelto = 'PASA_A_OTRO', el mismo valor que ya usan INC, DIA y REM) y el evento guarda los
--     trabajos destino; si no, el evento dice BAJA_SIN_REPARAR.
--   · fn_trabajo_registrar_resultado: rechaza registrar resultado en esos trabajos (no hay servicio falso).
--   · fn_pedidos_contenido: esos trabajos no llevan pedido.
--   · v_pedidos_afectados (P1 de Codex sobre 280285b): un traslado (en el origen y, con fn_trabajo_trasladar, en el destino)
--     y una baja en el taller sin reparar avisan, como un ajuste de alcance, de los ficheros de pedidos ya generados con ese
--     trabajo («TRASLADO DE EQUIPOS» y «BAJA SIN REPARAR»: regenerar o revisar en el ERP). Mismas columnas.
--   · fn_equipo_baja bloquea las filas del equipo (FOR UPDATE) antes de comprobar y marcar, y la guarda rechaza lo que
--     llega sobre una fila marcada: terminar y reciclar a la vez se serializan (P1 de Codex sobre 280285b).
--   · fn_equipo_baja_bloqueos (#576): una fila TRASLADADO no bloquea la baja (la del destino sí).
--   · fn_equipo_baja_en_taller (interna), fn_equipo_baja y fn_equipo_baja_comprobar (#576): decisión 4. La comprobación
--     separa lo que está en el taller sin reparar («taller_sin_reparar») de los bloqueos, así que la pantalla de #576 no lo
--     bloquea y la base exige el motivo y la nota (el error se ve en la pantalla).
--   · fn_equipo_alta_de_nuevo (#576; P1 de Codex sobre 93da3a7): no se vuelve a dar de alta un equipo reciclado sin reparar
--     mientras figure así en un trabajo que siga abierto (el mensaje pide cerrarlo primero). Con el trabajo ya cerrado, sí:
--     la resolución es histórica (ver el punto siguiente) y el servicio o el cierre sin resultado no cambian.
--     Hueco: en una INC, DIA o REM (se terminan con fn_trabajo_terminar, de #576) un equipo dado de baja así sigue contando
--     como «por entregar»; no se toca fn_trabajo_terminar para no chocar con #576.
--   · (22/12; P1 del NO APROBABLE del revisor sobre 58644a3) La resolución «dado de baja sin reparar» es HISTÓRICA y se
--     guarda en la propia fila: columnas `baja_sin_reparar_en` y `baja_sin_reparar_motivo` de trabajo_equipos, que pone
--     fn_equipo_baja en la misma operación que la baja (en las filas de `taller_sin_reparar`). v_trabajos_progreso,
--     fn_trabajo_cerrar, fn_pedidos_contenido, la guarda y fn_equipo_alta_de_nuevo leen esa marca y NO el estado actual
--     del equipo (`activo`, `baja_motivo`), que se limpia al volver a darlo de alta (equipos_baja_limpiar, de #576). Así,
--     volver a dar de alta el equipo no reabre la reparación cerrada sin resultado ni la vuelve facturable, y en una
--     reparación mixta el pedido sigue contando solo lo reparado. La fila marcada no cambia nunca más (como la TRASLADADA)
--     y la marca no se quita. Sin relleno de filas anteriores: antes de esta migración la baja en el taller sin reparar
--     estaba bloqueada (#576), así que no hay filas que marcar. fn_trabajo_terminar no lee esta regla (solo opera en
--     trabajos abiertos y la DES usa su propia regla de #576): no se toca.
--
-- Cola del móvil: no hay operación nueva de la cola. Lo que ya esté en vuelo sobre una fila de origen trasladada se rechaza
-- (P0001) y la app lo muestra como rechazo; la app de hoy no envía `trabajo_origen_id` (abre sin enlace), así que no
-- traslada nada sin querer.
--
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración, la copia del día y las
-- comprobaciones previas de supabase/vueltas/comprobaciones_previas_20261222010000.sql.
-- Vuelta atrás: supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql (ensayo: ensayo_vuelta_20261222010000.sql).

-- ---------------------------------------------------------------------------
-- 1. Esquema
-- ---------------------------------------------------------------------------
-- «if not exists» y «drop … if exists»: la vuelta atrás conserva columnas y restricciones (ver su cabecera), así que la
-- migración se puede volver a aplicar después de una vuelta.
alter table public.trabajo_equipos
  add column if not exists trasladado_a bigint references public.trabajo_equipos (id),
  add column if not exists traslado_de  bigint references public.trabajo_equipos (id);
create index if not exists trabajo_equipos_trasladado_a_idx on public.trabajo_equipos (trasladado_a) where trasladado_a is not null;
create index if not exists trabajo_equipos_traslado_de_idx on public.trabajo_equipos (traslado_de) where traslado_de is not null;
comment on column public.trabajo_equipos.trasladado_a is
  'Fila del trabajo destino a la que pasó este equipo sin entregarse (situación TRASLADADO). Encargo 2A, 21/12/2026.';
comment on column public.trabajo_equipos.traslado_de is
  'En la fila destino de un traslado: la fila de origen (otro trabajo). Encargo 2A, 21/12/2026.';

alter table public.trabajo_equipos drop constraint trabajo_equipos_situacion_check;
alter table public.trabajo_equipos add constraint trabajo_equipos_situacion_check
  check (situacion = any (array['EN_CLIENTE', 'RECOGIDO', 'EN_TALLER', 'TERMINADO', 'PARCIAL', 'ENTREGADO', 'TRASLADADO']));
alter table public.trabajo_equipos drop constraint if exists trabajo_equipos_trasladado_check;
alter table public.trabajo_equipos add constraint trabajo_equipos_trasladado_check
  check ((situacion = 'TRASLADADO') = (trasladado_a is not null));
alter table public.trabajo_equipos drop constraint if exists trabajo_equipos_traslado_identificado_check;
alter table public.trabajo_equipos add constraint trabajo_equipos_traslado_identificado_check
  check ((trasladado_a is null and traslado_de is null) or equipo_id is not null);

-- Resolución histórica «dado de baja sin reparar» (P1 del revisor sobre 58644a3): la pone fn_equipo_baja y no se quita.
alter table public.trabajo_equipos
  add column if not exists baja_sin_reparar_en     timestamptz,
  add column if not exists baja_sin_reparar_motivo text references public.motivos_baja_equipo (codigo);
comment on column public.trabajo_equipos.baja_sin_reparar_en is
  'Cuándo quedó resuelta esta fila como «dado de baja sin reparar» (fn_equipo_baja, decisión 4 del encargo 2A). Histórica: no depende de que el equipo siga de baja.';
comment on column public.trabajo_equipos.baja_sin_reparar_motivo is
  'Motivo de la baja sin reparar (hoy siempre RECICLAJE). Va con baja_sin_reparar_en.';
alter table public.trabajo_equipos drop constraint if exists trabajo_equipos_baja_sin_reparar_check;
alter table public.trabajo_equipos add constraint trabajo_equipos_baja_sin_reparar_check
  check ((baja_sin_reparar_en is null) = (baja_sin_reparar_motivo is null)
         and (baja_sin_reparar_en is null or (equipo_id is not null and situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL'))));

-- ---------------------------------------------------------------------------
-- 2. Criterio de custodia (el mismo que el cierre, la ubicación y la identificación)
-- ---------------------------------------------------------------------------
create or replace function public.fn_te_custodia(p_situacion text, p_donde_se_hace text, p_recibido_en timestamptz)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_situacion in ('RECOGIDO', 'EN_TALLER')
      or (p_situacion in ('PARCIAL', 'TERMINADO') and (p_donde_se_hace = 'TALLER' or p_recibido_en is not null))
$$;
revoke all on function public.fn_te_custodia(text, text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Guarda: fila trasladada inmutable y un equipo bajo custodia de un solo trabajo abierto
-- ---------------------------------------------------------------------------
create or replace function public.fn_trabajo_equipos_guarda_custodia() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w     public.trabajos;
  v_w_old public.trabajos;
  v_x     record;
  v_dest  bigint;
  v_ve    boolean;
begin
  -- a) Lo trasladado no cambia: la operación va al trabajo destino.
  if tg_op = 'UPDATE' and old.situacion = 'TRASLADADO' then
    if (new.situacion, new.anulado, new.equipo_id, new.trabajo_id, new.cantidad, new.trasladado_a, new.terminado_en,
        new.entregado_en, new.recibido_en, new.traslado_de)
       is distinct from
       (old.situacion, old.anulado, old.equipo_id, old.trabajo_id, old.cantidad, old.trasladado_a, old.terminado_en,
        old.entregado_en, old.recibido_en, old.traslado_de) then
      select te.trabajo_id into v_dest from public.trabajo_equipos te where te.id = old.trasladado_a;
      raise exception 'El equipo pasó al trabajo T-%: anótalo allí', lpad(coalesce(v_dest::text, '?'), 5, '0');
    end if;
    return new;
  end if;

  -- a2) (decisión 4; P1 de Codex sobre dc13c47; P1 del revisor sobre 58644a3) Lo que se dio de baja en el taller sin reparar
  --     queda resuelto en su trabajo para siempre (marca baja_sin_reparar_en, que pone fn_equipo_baja): no se termina, ni
  --     se recibe, ni se entrega, ni se rectifica (tampoco lo que llegue tarde por la cola), aunque después se vuelva a dar
  --     de alta el equipo. La marca tampoco se quita ni cambia.
  --     Concurrencia (P1 de Codex sobre 280285b): fn_equipo_baja bloquea con FOR UPDATE las filas del equipo ANTES de
  --     comprobar y marcar. Si la baja va primero, esta operación espera a la fila y la vuelve a leer ya marcada (rechazo);
  --     si esta va primero, la baja espera y su comprobación ve la fila ya terminada (trabajo pendiente: bloquea). Nunca
  --     quedan las dos (TERMINADO y reciclado sin reparar).
  if tg_op = 'UPDATE' and old.baja_sin_reparar_en is not null
     and (new.situacion, new.anulado, new.equipo_id, new.trabajo_id, new.cantidad, new.trasladado_a, new.terminado_en,
          new.entregado_en, new.recibido_en, new.baja_sin_reparar_en, new.baja_sin_reparar_motivo)
         is distinct from
         (old.situacion, old.anulado, old.equipo_id, old.trabajo_id, old.cantidad, old.trasladado_a, old.terminado_en,
          old.entregado_en, old.recibido_en, old.baja_sin_reparar_en, old.baja_sin_reparar_motivo) then
    raise exception 'El equipo se dio de baja en el taller sin reparar (reciclaje): en este trabajo ya no se anota nada más';
  end if;

  -- b) Equipo bajo custodia de otro trabajo abierto.
  if new.equipo_id is null or new.anulado or new.situacion in ('TRASLADADO', 'ENTREGADO') then
    return new;
  end if;
  select * into v_w from public.trabajos w where w.id = new.trabajo_id;
  if v_w.estado is distinct from 'ABIERTO' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.equipo_id is not distinct from new.equipo_id and not old.anulado
     and old.trabajo_id = new.trabajo_id then
    -- Misma fila, mismo equipo: solo cuenta el PASO a custodia (EN_CLIENTE → RECOGIDO/EN_TALLER…).
    select * into v_w_old from public.trabajos w where w.id = old.trabajo_id;
    if public.fn_te_custodia(old.situacion, v_w_old.donde_se_hace, old.recibido_en)
       or not public.fn_te_custodia(new.situacion, v_w.donde_se_hace, new.recibido_en) then
      return new;
    end if;
  end if;

  -- Un equipo, de uno en uno: dos sesiones no lo meten a la vez en dos trabajos.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:custodia-equipo:' || new.equipo_id::text, 0));
  select x.id, x.trabajo_id, w.tecnico_id into v_x
    from public.trabajo_equipos x
    join public.trabajos w on w.id = x.trabajo_id
   where x.equipo_id = new.equipo_id and not x.anulado and x.trabajo_id <> new.trabajo_id
     and x.id is distinct from new.traslado_de
     and w.estado = 'ABIERTO'
     and public.fn_te_custodia(x.situacion, w.donde_se_hace, x.recibido_en)
   order by x.id
   limit 1;
  if found then
    -- Mismo criterio de visibilidad que fn_equipos_ubicacion: al técnico no se le dice qué trabajo ajeno lo tiene.
    v_ve := coalesce(auth.uid() is null or public.fn_es_oficina()
                     or (public.fn_es_tecnico() and (v_x.tecnico_id is null or v_x.tecnico_id = auth.uid())), false);
    if v_ve then
      raise exception 'El equipo está en el taller por el trabajo T-%: no puede estar en dos trabajos a la vez. Trasládalo desde ese trabajo',
        lpad(v_x.trabajo_id::text, 5, '0');
    end if;
    raise exception 'El equipo está en el taller por otro trabajo: no puede estar en dos trabajos a la vez. Avisa a la oficina';
  end if;
  return new;
end $$;
revoke all on function public.fn_trabajo_equipos_guarda_custodia() from public, anon, authenticated;

drop trigger if exists trabajo_equipos_guarda_custodia on public.trabajo_equipos;
create trigger trabajo_equipos_guarda_custodia
  before insert or update on public.trabajo_equipos
  for each row execute function public.fn_trabajo_equipos_guarda_custodia();

-- ---------------------------------------------------------------------------
-- 4. Traslado de una fila (interna) y operación de traslado
-- ---------------------------------------------------------------------------
-- Precondiciones que pone quien llama: los dos trabajos bloqueados (por id ascendente), ABIERTOS y del mismo centro,
-- y la fila de origen bloqueada. Devuelve el id de la fila destino.
create or replace function public.fn_trabajo_traslado_fila(p_fila_origen bigint, p_trabajo_destino bigint, p_autor uuid, p_ajustar_alcance boolean)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_o   public.trabajo_equipos;
  v_wo  public.trabajos;
  v_d   public.trabajo_equipos;
  v_sit text;
  v_al  public.trabajo_alcance;
  v_id  bigint;
  v_tdest text;
begin
  select * into v_o from public.trabajo_equipos te where te.id = p_fila_origen for update;
  select * into v_wo from public.trabajos w where w.id = v_o.trabajo_id;
  if v_o.anulado or v_o.equipo_id is null then
    raise exception 'Solo se trasladan equipos identificados';
  end if;
  if v_o.situacion = 'TRASLADADO' then
    raise exception 'El equipo ya pasó a otro trabajo';
  end if;
  if not public.fn_te_custodia(v_o.situacion, v_wo.donde_se_hace, v_o.recibido_en) then
    raise exception 'El equipo no está en el taller por el trabajo T-%: no hay nada que trasladar (situación %)',
      lpad(v_o.trabajo_id::text, 5, '0'), v_o.situacion;
  end if;
  -- Decisión de administración (22/12, P2 del dictamen sobre 824041a; ampliada a las 10:18): solo de una reparación a un
  -- mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una
  -- reparación. Aquí pasan los dos caminos del traslado (fn_trabajo_trasladar y fn_trabajo_abrir con origen abierto):
  -- cualquier otro par se rechaza.
  select w.tipo into v_tdest from public.trabajos w where w.id = p_trabajo_destino;
  if not ((v_wo.tipo = 'REPARACION' and v_tdest in ('MANTENIMIENTO', 'MTP'))
          or (v_wo.tipo in ('MANTENIMIENTO', 'MTP', 'INC') and v_tdest = 'REPARACION')) then
    -- (el número del destino no se nombra: al abrir con origen, el destino aún no existe si se rechaza)
    raise exception 'Solo se trasladan equipos de una reparación a un mantenimiento (de plan o puntual), de un mantenimiento (de plan o puntual) a una reparación o de una incidencia a una reparación: de % (T-%) a % no se puede',
      coalesce((select lower(tt.nombre) from public.trabajo_tipos tt where tt.tipo_valor = v_wo.tipo), v_wo.tipo), lpad(v_wo.id::text, 5, '0'),
      coalesce((select lower(tt.nombre) from public.trabajo_tipos tt where tt.tipo_valor = v_tdest), v_tdest);
  end if;
  -- El destino tiene su propio trabajo pendiente: entra en el taller (o recogido, si aún no ha llegado).
  v_sit := case when v_o.situacion = 'RECOGIDO' then 'RECOGIDO' else 'EN_TALLER' end;

  select * into v_d from public.trabajo_equipos te
   where te.trabajo_id = p_trabajo_destino and te.equipo_id = v_o.equipo_id and not te.anulado
   for update;
  if found then
    if v_d.situacion <> 'EN_CLIENTE' then
      raise exception 'El equipo ya está en el trabajo T-% (situación %): no se traslada', lpad(p_trabajo_destino::text, 5, '0'), v_d.situacion;
    end if;
    update public.trabajo_equipos
       set situacion = v_sit, recibido_en = v_o.recibido_en, traslado_de = v_o.id,
           actualizado_por = p_autor, actualizado_en = now()
     where id = v_d.id;
    v_id := v_d.id;
  else
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion, recibido_en, traslado_de, actualizado_por)
    values (p_trabajo_destino, v_o.equipo_id, 1, v_sit, v_o.recibido_en, v_o.id, p_autor)
    returning id into v_id;
    -- El alcance del destino crece en uno si tenía cantidad (sin cantidad, no se toca). Al abrir el destino con el equipo
    -- en la lista (fn_trabajo_abrir) el equipo ya cuenta en su alcance inicial: no se ajusta.
    select * into v_al from public.trabajo_alcance a where a.trabajo_id = p_trabajo_destino order by a.id desc limit 1;
    if p_ajustar_alcance and found and v_al.cantidad is not null then
      insert into public.trabajo_alcance (trabajo_id, tipo_registro, nivel_detalle, cantidad, descripcion, motivo, autor)
      values (p_trabajo_destino, 'AJUSTE', v_al.nivel_detalle, v_al.cantidad + 1, v_al.descripcion,
              format('Traslado desde T-%s', lpad(v_o.trabajo_id::text, 5, '0')), p_autor);
    end if;
  end if;

  update public.trabajo_equipos
     set situacion = 'TRASLADADO', trasladado_a = v_id, actualizado_por = p_autor, actualizado_en = now()
   where id = v_o.id;
  return v_id;
end $$;
revoke all on function public.fn_trabajo_traslado_fila(bigint, bigint, uuid, boolean) from public, anon, authenticated;

create or replace function public.fn_trabajo_trasladar(
  p_clave uuid, p_trabajo_origen_id bigint, p_trabajo_destino_id bigint, p_equipos bigint[],
  p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien   record;
  v_prev    text;
  v_equipos bigint[];
  v_o       public.trabajos;
  v_d       public.trabajos;
  v_w       public.trabajos;
  v_e       bigint;
  v_fila    bigint;
  v_dest    bigint;
  v_sit     text;
  v_filas   jsonb := '[]';
  v_huella  text;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('oficina', 'administracion', 'tecnico') then
    raise exception 'Tu perfil no traslada equipos entre trabajos';
  end if;
  if p_equipos is null or cardinality(p_equipos) = 0 then
    raise exception 'Indica qué equipos se trasladan';
  end if;
  if array_ndims(p_equipos) > 1 then
    raise exception 'La lista de equipos tiene que ser una lista simple, no una matriz';
  end if;
  if array_position(p_equipos, null) is not null then
    raise exception 'Hay un equipo vacío en la lista';
  end if;
  select array_agg(distinct e order by e) into v_equipos from unnest(p_equipos) e;
  v_huella := md5(jsonb_build_array('trabajo_trasladar', p_trabajo_origen_id, p_trabajo_destino_id, to_jsonb(v_equipos))::text);
  if p_trabajo_origen_id is not distinct from p_trabajo_destino_id then
    raise exception 'El trabajo de origen y el de destino son el mismo';
  end if;

  -- Bloqueo de los dos trabajos por id ascendente (mismo orden en todas las operaciones: sin interbloqueos).
  for v_w in select * from public.trabajos w where w.id in (p_trabajo_origen_id, p_trabajo_destino_id) order by w.id for update loop
    if v_w.id = p_trabajo_origen_id then v_o := v_w; else v_d := v_w; end if;
  end loop;
  if v_o.id is null then raise exception 'El trabajo de origen % no existe', coalesce(p_trabajo_origen_id::text, '?'); end if;
  if v_d.id is null then raise exception 'El trabajo de destino % no existe', coalesce(p_trabajo_destino_id::text, '?'); end if;

  -- Reintento (con los trabajos ya bloqueados): devuelve lo mismo; la misma clave con otros datos, error.
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_trasladar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;

  if v_quien.rol = 'tecnico' and ((v_o.tecnico_id is not null and v_o.tecnico_id <> v_quien.autor)
                                  or (v_d.tecnico_id is not null and v_d.tecnico_id <> v_quien.autor)) then
    raise exception 'Solo trasladas entre trabajos tuyos o sin asignar';
  end if;
  if v_o.estado <> 'ABIERTO' then
    raise exception 'Solo se traslada desde un trabajo abierto: T-% está %', lpad(v_o.id::text, 5, '0'), lower(v_o.estado);
  end if;
  if v_d.estado <> 'ABIERTO' then
    raise exception 'Solo se traslada a un trabajo abierto: T-% está %', lpad(v_d.id::text, 5, '0'), lower(v_d.estado);
  end if;
  -- P1 de Codex sobre dc13c47: la misma protección que fn_trabajo_alcance_ajustar. Un destino con su REALIZADO vigente no
  -- recibe un equipo pendiente (el servicio y la renovación quedarían mal): se rectifica antes ese servicio.
  if exists (select 1 from public.servicios s where s.trabajo_id = v_d.id and s.resultado = 'REALIZADO' and not s.anulado) then
    raise exception 'El trabajo T-% ya tiene su servicio realizado y el traslado lo dejaría incorrecto: rectifica antes ese servicio (con motivo) y vuelve a registrar el resultado cuando esté completo',
      lpad(v_d.id::text, 5, '0');
  end if;
  if coalesce((select pl.centro_id from public.planes pl where pl.id = v_o.plan_id), v_o.centro_id)
     is distinct from coalesce((select pl.centro_id from public.planes pl where pl.id = v_d.plan_id), v_d.centro_id) then
    raise exception 'Los dos trabajos tienen que ser del mismo centro';
  end if;

  foreach v_e in array v_equipos loop
    select te.id, te.situacion into v_fila, v_sit from public.trabajo_equipos te
     where te.trabajo_id = v_o.id and te.equipo_id = v_e and not te.anulado;
    if v_fila is null then
      raise exception 'El equipo % no está en el trabajo T-%', v_e, lpad(v_o.id::text, 5, '0');
    end if;
    v_dest := public.fn_trabajo_traslado_fila(v_fila, v_d.id, v_quien.autor, true);
    v_filas := v_filas || jsonb_build_object('equipo_id', v_e, 'fila_origen', v_fila, 'fila_destino', v_dest, 'situacion_origen', v_sit);
    v_fila := null;
  end loop;

  perform public.fn_evento_registrar(p_clave, 'trabajo_trasladar', 'trabajos', v_d.id::text,
    jsonb_build_object('trabajo_id', v_o.id, 'trabajo_origen_id', v_o.id, 'trabajo_destino_id', v_d.id,
                       'trasladados', v_filas, 'peticion', v_huella),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_d.id;
end $$;
revoke all on function public.fn_trabajo_trasladar(uuid, bigint, bigint, bigint[], uuid, text) from public, anon;
grant execute on function public.fn_trabajo_trasladar(uuid, bigint, bigint, bigint[], uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. fn_trabajo_abrir: traslado desde un origen abierto y guarda de custodia
--    (definición de main, 20261215200000; cambia solo lo marcado «2A»)
-- ---------------------------------------------------------------------------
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
  -- 2A
  v_quien     record;
  v_traslado  bigint[] := '{}';   -- filas del origen (bajo su custodia) que se trasladan
  v_fila      bigint;
  v_dest      bigint;
  v_trasl     jsonb := '[]';
  v_e         bigint;
  v_origen_abierto boolean := false;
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
    -- 2A: el origen se bloquea (es anterior a este trabajo: orden por id ascendente) antes de mirar su custodia.
    select w.id, w.estado, w.tecnico_id, coalesce(pl.centro_id, w.centro_id) as centro_id into v_origen
      from public.trabajos w left join public.planes pl on pl.id = w.plan_id
     where w.id = p_trabajo_origen_id
     for update of w;
    if not found then
      raise exception 'El trabajo de origen % no existe', p_trabajo_origen_id;
    end if;
    if v_origen.estado = 'ANULADO' then
      raise exception 'El trabajo de origen % está anulado', p_trabajo_origen_id;
    end if;
    if v_origen.centro_id is distinct from v_centro then
      raise exception 'El trabajo de origen % no es del mismo centro', p_trabajo_origen_id;
    end if;
    v_origen_abierto := v_origen.estado = 'ABIERTO';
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

  -- 2A (decisión 1): solo desde un origen ABIERTO se trasladan los equipos indicados que están bajo su custodia.
  if v_origen_abierto and v_n > 0 then
    select * into v_quien from public.fn_autor_rol(p_autor);
    select coalesce(array_agg(te.id order by te.id), '{}') into v_traslado
      from public.trabajo_equipos te
      join public.trabajos w on w.id = te.trabajo_id
     where te.trabajo_id = p_trabajo_origen_id and not te.anulado and te.equipo_id = any (p_equipos)
       and public.fn_te_custodia(te.situacion, w.donde_se_hace, te.recibido_en);
    if cardinality(v_traslado) > 0 and v_quien.rol = 'tecnico'
       and v_origen.tecnico_id is not null and v_origen.tecnico_id <> v_quien.autor then
      raise exception 'El trabajo de origen % no es tuyo: no puedes trasladar sus equipos', p_trabajo_origen_id;
    end if;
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

  -- 2A: los equipos que se trasladan entran ya con su situación (fn_trabajo_traslado_fila); el resto, en el cliente. Un
  -- equipo bajo custodia de OTRO trabajo abierto lo rechaza el disparador trabajo_equipos_guarda_custodia (decisión 2).
  -- (en el orden de la lista, como antes: los ids de las filas siguen ese orden)
  insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
  select v_id, x.e, 1, p_autor from unnest(p_equipos) with ordinality as x(e, o)
   where not (x.e = any (coalesce((select array_agg(te.equipo_id) from public.trabajo_equipos te where te.id = any (v_traslado)), '{}')))
   order by x.o;
  foreach v_fila in array v_traslado loop
    select te.equipo_id into v_e from public.trabajo_equipos te where te.id = v_fila;
    v_dest := public.fn_trabajo_traslado_fila(v_fila, v_id, coalesce(v_quien.autor, p_autor), false);
    v_trasl := v_trasl || jsonb_build_object('equipo_id', v_e, 'fila_origen', v_fila, 'fila_destino', v_dest);
  end loop;

  if p_cantidad is not null and p_cantidad > v_n then
    insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, actualizado_por)
    values (v_id, null, p_cantidad - v_n, p_autor);
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_abrir', 'trabajos', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'centro_id', v_centro, 'tipo', v_tipo.tipo_valor, 'codigo_tipo', v_tipo.codigo,
                       'nivel_detalle', p_nivel_detalle, 'cantidad', v_total, 'identificados', v_n,
                       'trabajo_origen_id', p_trabajo_origen_id)
      || case when cardinality(v_traslado) > 0 then jsonb_build_object('trasladados', v_trasl) else '{}'::jsonb end,
    p_origen, p_autor);
  return v_id;
end $function$;

-- ---------------------------------------------------------------------------
-- 6. fn_equipos_ubicacion: sin filas trasladadas y sin la regla de la última entrega de otro trabajo (decisión 1)
-- ---------------------------------------------------------------------------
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
           b.equipo_id, b.plan_id, b.situacion,
           b.actualizado_en, b.terminado_en, b.entregado_en,
           b.donde_se_hace, b.trabajo_id, b.visible,
           -- 2A (decisión 1): la custodia de una fila ya no la anula la entrega del equipo en OTRO trabajo. Cada fila dice
           -- dónde está el equipo según su propio trabajo; si hay una bajo custodia, manda esa.
           b.fuera,
           -- Recuento solo de los trabajos abiertos que este perfil puede ver (revisión de #131):
           -- no revela que existe un trabajo ajeno del mismo equipo.
           (count(*) filter (where b.visible) over (partition by b.equipo_id))::integer as n
    from (
      select te.equipo_id, te.id as te_id, w.plan_id, te.situacion, te.actualizado_en, te.terminado_en,
             te.entregado_en, w.donde_se_hace, w.id as trabajo_id,
             public.fn_te_custodia(te.situacion, w.donde_se_hace, te.recibido_en) as fuera,
             -- Mismo criterio que tecnico_lee / fn_trabajo_es_mio: el suyo o uno sin técnico.
             coalesce(auth.uid() is null or public.fn_es_oficina()
                      or (public.fn_es_tecnico() and (w.tecnico_id is null or w.tecnico_id = auth.uid())),
                      false) as visible
      from public.trabajo_equipos te
      join public.trabajos w on w.id = te.trabajo_id
      -- 2A: la fila trasladada ya no es del equipo en ese trabajo (está en la fila destino).
      where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is not null and te.situacion <> 'TRASLADADO'
    ) b
    order by b.equipo_id, b.fuera desc, b.actualizado_en desc, b.te_id desc
  ) u;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 7. v_trabajos_progreso: lo trasladado y lo dado de baja sin reparar (mismas columnas y cuatro nuevas al final)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_trabajos_progreso AS
WITH alcance AS (
         SELECT DISTINCT ON (a.trabajo_id) a.trabajo_id,
            a.nivel_detalle,
            a.cantidad
           FROM public.trabajo_alcance a
          ORDER BY a.trabajo_id, a.id DESC
        ), filas AS (
         SELECT te.trabajo_id, te.cantidad, te.situacion, te.equipo_id, te.terminado_en, te.recibido_en, tw.donde_se_hace, tw.tipo,
            -- 2A: pasó a otro trabajo SIN terminarse aquí (sale del alcance efectivo de este trabajo).
            (te.situacion = 'TRASLADADO'::text AND te.terminado_en IS NULL) AS trasladado_sin_terminar,
            -- 2A (decisión 4): equipo bajo nuestra custodia sin reparar, dado de baja por reciclaje con el visto bueno del
            -- cliente (fn_equipo_baja): resuelto, no se entrega ni se repara.
            -- P1 del revisor sobre 58644a3: se lee la marca HISTÓRICA de la fila (la pone fn_equipo_baja con los criterios de
            -- siempre: bajo custodia, sin reparar, no DES, motivo Reciclaje), no el estado actual del equipo: volver a darlo de
            -- alta no reabre ni vuelve facturable lo que ya se resolvió. Siempre verdadero o falso (P1 de Codex sobre dc13c47).
            (te.baja_sin_reparar_en IS NOT NULL) AS baja_sin_reparar
           FROM (public.trabajo_equipos te
             JOIN public.trabajos tw ON ((tw.id = te.trabajo_id)))
          WHERE (NOT te.anulado)
        ), equipos AS (
         SELECT f.trabajo_id,
            -- 2A: el equipo que pasó a otro trabajo YA terminado cuenta como terminado aquí (se hizo este trabajo).
            sum(f.cantidad) FILTER (WHERE (f.situacion = ANY (ARRAY['TERMINADO'::text, 'ENTREGADO'::text]))
                                       OR (f.situacion = 'TRASLADADO'::text AND f.terminado_en IS NOT NULL)) AS terminados,
            sum(f.cantidad) FILTER (WHERE (f.situacion = 'ENTREGADO'::text)) AS entregados,
            sum(f.cantidad) FILTER (WHERE (f.situacion = 'TERMINADO'::text)) AS pendientes_entrega,
            sum(f.cantidad) FILTER (WHERE (f.equipo_id IS NULL)) AS sin_identificar,
            sum(f.cantidad) FILTER (WHERE (f.equipo_id IS NOT NULL)) AS identificados,
            -- 2A: ni lo trasladado (se entrega desde el destino) ni lo dado de baja sin reparar está por entregar aquí.
            sum(f.cantidad) FILTER (WHERE ((f.situacion <> ALL (ARRAY['ENTREGADO'::text, 'TRASLADADO'::text])) AND (NOT f.baja_sin_reparar)
                                          AND ((f.donde_se_hace = 'TALLER'::text) OR (f.situacion = ANY (ARRAY['RECOGIDO'::text, 'EN_TALLER'::text])) OR (f.recibido_en IS NOT NULL)))) AS por_entregar,
            max(f.terminado_en) AS fecha_ultimo_terminado,
            sum(f.cantidad) FILTER (WHERE (f.situacion = 'TRASLADADO'::text)) AS trasladados,
            sum(f.cantidad) FILTER (WHERE f.trasladado_sin_terminar) AS trasladados_sin_terminar,
            sum(f.cantidad) FILTER (WHERE f.baja_sin_reparar) AS bajas_sin_reparar,
            sum(f.cantidad) FILTER (WHERE (NOT f.trasladado_sin_terminar) AND (NOT f.baja_sin_reparar)) AS resto
           FROM filas f
          GROUP BY f.trabajo_id
        )
 SELECT t.id AS trabajo_id,
    t.plan_id,
    t.tipo,
    t.estado,
    al.nivel_detalle,
    al.cantidad AS alcance_vigente,
    (COALESCE(e.identificados, (0)::bigint))::integer AS identificados,
    (COALESCE(e.sin_identificar, (0)::bigint))::integer AS sin_identificar,
    (COALESCE(e.terminados, (0)::bigint))::integer AS terminados,
    (GREATEST(((COALESCE(al.cantidad, 0) - q.fuera) - COALESCE(e.terminados, (0)::bigint)), (0)::bigint))::integer AS pendientes,
    (COALESCE(e.pendientes_entrega, (0)::bigint))::integer AS pendientes_entrega,
    (COALESCE(e.entregados, (0)::bigint))::integer AS entregados,
    ((al.cantidad IS NOT NULL) AND ((al.cantidad - q.fuera) > 0) AND (COALESCE(e.terminados, (0)::bigint) >= (al.cantidad - q.fuera))) AS completo,
    e.fecha_ultimo_terminado,
    (cierre.motivo IS NULL) AS se_puede_cerrar,
    cierre.motivo AS motivo_no_cerrable,
    (COALESCE(e.trasladados, (0)::bigint))::integer AS trasladados,
    (q.sin_resultado AND (COALESCE(e.trasladados_sin_terminar, (0)::bigint) > 0)) AS pasa_a_otro_trabajo,
    (COALESCE(e.bajas_sin_reparar, (0)::bigint))::integer AS bajas_sin_reparar,
    q.sin_resultado AS cerrable_sin_resultado
   FROM (((public.trabajos t
     LEFT JOIN alcance al ON ((al.trabajo_id = t.id)))
     LEFT JOIN equipos e ON ((e.trabajo_id = t.id)))
     -- fuera: lo que sale del alcance efectivo. sin_resultado (decisiones 3 y 4): TODOS sus equipos pasaron a otro trabajo
     -- sin terminarse aquí o se dieron de baja sin reparar: no queda nada que hacer ni que facturar en este trabajo. Solo en
     -- los tipos que se cierran con fn_trabajo_cerrar (los que registran servicio); el resto se termina con fn_trabajo_terminar.
     CROSS JOIN LATERAL ( SELECT (COALESCE(e.trasladados_sin_terminar, (0)::bigint) + COALESCE(e.bajas_sin_reparar, (0)::bigint)) AS fuera,
                                 ((t.tipo = ANY (ARRAY['MANTENIMIENTO'::text, 'MTP'::text, 'REPARACION'::text]))
                                  AND ((COALESCE(e.trasladados_sin_terminar, (0)::bigint) + COALESCE(e.bajas_sin_reparar, (0)::bigint)) > 0)
                                  AND (COALESCE(e.resto, (0)::bigint) = 0)) AS sin_resultado) q
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN ((auth.uid() IS NOT NULL) AND (NOT public.fn_es_oficina())) THEN 'Solo oficina y administración cierran trabajos'::text
                    WHEN (t.estado <> 'ABIERTO'::text) THEN 'El trabajo ya está cerrado'::text
                    WHEN ((NOT q.sin_resultado) AND (NOT (EXISTS ( SELECT 1
                       FROM public.servicios s
                      WHERE ((s.trabajo_id = t.id) AND (s.resultado = 'REALIZADO'::text) AND (NOT s.anulado)))))) THEN 'Falta registrar el resultado REALIZADO'::text
                    WHEN (COALESCE(e.por_entregar, (0)::bigint) > 0) THEN format('Quedan %s equipos por entregar'::text, e.por_entregar)
                    ELSE NULL::text
                END AS motivo) cierre);
ALTER VIEW public.v_trabajos_progreso SET (security_invoker = true);   -- el CREATE OR REPLACE no conserva las opciones de la vista


-- ---------------------------------------------------------------------------
-- 8. fn_trabajo_cerrar: cierre «Pasa a otro trabajo» (decisión 3). Definición de main (20261203130000) + lo marcado «2A».
-- ---------------------------------------------------------------------------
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
  -- 2A (decisiones 3 y 4)
  v_pasa    boolean;
  v_trasl   boolean;
  v_destinos jsonb;
  v_bajas   jsonb;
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

  -- 2A (decisiones 3 y 4): no queda nada que hacer aquí (todos sus equipos pasaron a otro trabajo sin terminarse o se
  -- dieron de baja sin reparar) y no hay servicio REALIZADO: se cierra sin servicio. Si alguno pasó a otro trabajo, como
  -- «Pasa a otro trabajo» (trabajo_terminados.resuelto = 'PASA_A_OTRO', el mismo valor que INC, DIA y REM), con los
  -- trabajos destino en el evento; si no, como «Dado de baja sin reparar» (solo en el evento).
  select p.cerrable_sin_resultado, p.pasa_a_otro_trabajo into v_pasa, v_trasl
  from public.v_trabajos_progreso p where p.trabajo_id = p_trabajo_id;
  v_pasa := coalesce(v_pasa, false)
            and not exists (select 1 from public.servicios s where s.trabajo_id = p_trabajo_id and s.resultado = 'REALIZADO' and not s.anulado);
  if v_pasa then
    select coalesce(jsonb_agg(distinct d.trabajo_id order by d.trabajo_id), '[]') into v_destinos
      from public.trabajo_equipos o join public.trabajo_equipos d on d.id = o.trasladado_a
     where o.trabajo_id = p_trabajo_id and not o.anulado and o.situacion = 'TRASLADADO';
    -- (la marca histórica de la fila, no el estado actual del equipo: P1 del revisor sobre 58644a3)
    select coalesce(jsonb_agg(distinct te.equipo_id order by te.equipo_id), '[]') into v_bajas
      from public.trabajo_equipos te
     where te.trabajo_id = p_trabajo_id and not te.anulado and te.baja_sin_reparar_en is not null;
    if v_trasl then
      insert into public.trabajo_terminados as x (trabajo_id, nota, resuelto, creado_por)
      values (p_trabajo_id, nullif(btrim(coalesce(p_notas, '')), ''), 'PASA_A_OTRO', v_quien.autor)
      on conflict (trabajo_id) do update
        set resuelto = 'PASA_A_OTRO', nota = coalesce(excluded.nota, x.nota), actualizado_en = now();
    end if;
  end if;

  update public.trabajos
     set estado = 'CERRADO', cerrado_en = clock_timestamp(), cerrado_por = v_quien.autor
   where id = p_trabajo_id;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_cerrar', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('notas', p_notas, 'peticion', v_huella)
      || case when v_pasa then jsonb_build_object('resultado', case when v_trasl then 'PASA_A_OTRO_TRABAJO' else 'BAJA_SIN_REPARAR' end,
                                                  'trabajos_destino', v_destinos, 'equipos_dados_de_baja', v_bajas)
              else '{}'::jsonb end,
    p_origen, v_quien.autor);
  return p_trabajo_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 9. fn_trabajo_registrar_resultado: sin servicio en un trabajo que pasó entero a otro. Definición de main (20261215200000) + «2A».
-- ---------------------------------------------------------------------------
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
  -- 2A (decisiones 3 y 4): si todos sus equipos pasaron a otro trabajo sin terminarse aquí (o se dieron de baja sin
  -- reparar), no hay resultado que registrar (ni un servicio REALIZADO o PARCIAL falso): se cierra sin resultado.
  if v_prog.cerrable_sin_resultado then
    raise exception 'No queda nada que reparar ni mantener en este trabajo (sus equipos pasaron a otro trabajo o se dieron de baja sin reparar): se cierra sin resultado';
  end if;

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

-- ---------------------------------------------------------------------------
-- 10. fn_pedidos_contenido: sin pedido de lo que pasó entero a otro trabajo. Definición de main (20261221095000) + «2A».
-- ---------------------------------------------------------------------------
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
  -- 2A (decisiones 3 y 4): un trabajo cuyos equipos pasaron todos a otro trabajo sin repararse aquí (o se dieron de baja
  -- sin reparar) no lleva pedido: no hay reparación que facturar; lo que se haga, se pide desde el trabajo destino.
  select p.trabajo_id into v_id from public.v_trabajos_progreso p
   where p.trabajo_id = any (v_ids) and p.cerrable_sin_resultado
     and not exists (select 1 from public.servicios s where s.trabajo_id = p.trabajo_id and s.resultado = 'REALIZADO' and not s.anulado)
   limit 1;
  if found then
    raise exception 'El trabajo % se cierra sin reparar nada (sus equipos pasaron a otro trabajo o se dieron de baja): no lleva pedido', v_id;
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
      -- 2A (P1 de Codex sobre 35e1065): sin los equipos que pasaron a otro trabajo sin terminarse aquí ni los dados de baja
      -- en el taller sin reparar (mismo criterio que v_trabajos_progreso: no se repararon en este trabajo). La baja sin
      -- reparar se lee de la marca histórica de la fila, no del estado actual del equipo (P1 del revisor sobre 58644a3).
      (greatest(coalesce(r.cantidad, 1) - case when r.cantidad is null then 0 else coalesce((
         select sum(te.cantidad) from public.trabajo_equipos te
          where te.trabajo_id = r.id and not te.anulado
            and ((te.situacion = 'TRASLADADO' and te.terminado_en is null)
                 or te.baja_sin_reparar_en is not null)), 0) end, 0) * 100)::text,
      p_pvp_centimos::text
    ], ';');
    v_lineas := v_lineas || c;
  end loop;

  return array_to_string(v_lineas, E'\r\n') || E'\r\n';
end $function$;

-- ---------------------------------------------------------------------------
-- 11. fn_equipo_baja_bloqueos (#576): la fila trasladada no bloquea la baja. Definición de #576 + «2A».
-- ---------------------------------------------------------------------------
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
    and te.situacion not in ('ENTREGADO', 'TRASLADADO')   -- 2A: la fila trasladada no bloquea (la del destino sí)
    and not (tt.codigo is not distinct from 'DES' and te.situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL', 'TERMINADO'))
  order by t.id;
$function$;


-- ---------------------------------------------------------------------------
-- 12. Baja de un equipo en el taller sin reparar (decisión 4): solo por reciclaje y con la nota del cliente.
--     fn_equipo_baja_en_taller (interna) y fn_equipo_baja / fn_equipo_baja_comprobar de #576 + lo marcado «2A».
-- ---------------------------------------------------------------------------
create or replace function public.fn_equipo_baja_en_taller(p_equipo_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('trabajo_id', t.id, 'tipo', t.tipo, 'codigo_tipo', tt.codigo, 'situacion', te.situacion)
                            order by t.id), '[]'::jsonb)
  from public.trabajo_equipos te
  join public.trabajos t on t.id = te.trabajo_id
  left join public.trabajo_tipos tt on tt.tipo_valor = t.tipo
  where te.equipo_id = p_equipo_id and not te.anulado and t.estado = 'ABIERTO'
    and tt.codigo is distinct from 'DES'
    and te.situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL')
    and public.fn_te_custodia(te.situacion, t.donde_se_hace, te.recibido_en)
$$;
revoke all on function public.fn_equipo_baja_en_taller(bigint) from public, anon, authenticated;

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
  v_taller jsonb;   -- 2A (decisión 4)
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
  -- 2A (P1 del revisor sobre 58644a3): primero las filas del equipo en trabajos (las que se pueden marcar) y después el
  -- equipo, para serializarse con terminar, recibir o entregar esas filas (ver la guarda a2).
  perform 1 from public.trabajo_equipos te where te.equipo_id = p_equipo_id and not te.anulado order by te.id for update;
  select * into e from public.equipos where id = p_equipo_id for update;
  if not found then raise exception 'El equipo no existe'; end if;

  v_completa := not e.activo;
  if v_completa and e.baja_motivo is not null then
    raise exception 'El equipo ya está de baja';
  end if;
  if not v_completa then
    -- 2A (decisión 4): un equipo en el taller SIN reparar (recogido, en el taller o a medias, bajo nuestra custodia, en un
    -- trabajo abierto que no es una desinstalación) solo se da de baja con el motivo «Reciclaje / achatarrado» y una nota
    -- que diga que el cliente lo acepta. Ese trabajo queda resuelto (v_trabajos_progreso: no se entrega ni se repara).
    v_taller := public.fn_equipo_baja_en_taller(e.id);
    if jsonb_array_length(v_taller) > 0 and (m.codigo <> 'RECICLAJE' or v_nota is null) then
      raise exception 'El equipo está en el taller sin reparar (T-%): solo se da de baja con el motivo «Reciclaje / achatarrado» y una nota que diga que el cliente lo acepta',
        lpad((v_taller -> 0 ->> 'trabajo_id'), 5, '0');
    end if;
    select * into b from public.fn_equipo_baja_bloqueos(e.id) x
     where not exists (select 1 from jsonb_array_elements(v_taller) t where (t ->> 'trabajo_id')::bigint = x.trabajo_id)
     limit 1;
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

  -- 2A (P1 del revisor sobre 58644a3): las filas en el taller sin reparar quedan resueltas como «dado de baja sin reparar»
  -- para siempre, con fecha y motivo, aunque después se vuelva a dar de alta el equipo.
  if jsonb_array_length(coalesce(v_taller, '[]'::jsonb)) > 0 then
    update public.trabajo_equipos te
       set baja_sin_reparar_en = now(), baja_sin_reparar_motivo = m.codigo, actualizado_por = v_quien.autor, actualizado_en = now()
     where te.equipo_id = e.id and not te.anulado and te.baja_sin_reparar_en is null
       and te.situacion in ('RECOGIDO', 'EN_TALLER', 'PARCIAL')
       and te.trabajo_id in (select (x ->> 'trabajo_id')::bigint from jsonb_array_elements(v_taller) x);
  end if;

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
                       'taller_sin_reparar', coalesce(v_taller, '[]'::jsonb),
                       'baja_en_anterior', case when v_completa then e.baja_en end,
                       'peticion', v_huella), p_origen, v_quien.autor);
  return e.id;
end $function$;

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
    -- 2A (decisión 4): lo que está en el taller sin reparar no impide la baja por reciclaje con la nota del cliente: va
    -- aparte, en «taller_sin_reparar», y no en «bloqueos» (la pantalla de hoy sigue bloqueando solo por «bloqueos»).
    'bloqueos', coalesce((select jsonb_agg(jsonb_build_object('trabajo_id', b.trabajo_id, 'tipo', b.tipo, 'codigo_tipo', b.codigo_tipo,
                                                              'situacion', b.situacion) order by b.trabajo_id)
                          from public.fn_equipo_baja_bloqueos(e.id) b
                         where not exists (select 1 from jsonb_array_elements(public.fn_equipo_baja_en_taller(e.id)) t
                                            where (t ->> 'trabajo_id')::bigint = b.trabajo_id)), '[]'),
    'taller_sin_reparar', public.fn_equipo_baja_en_taller(e.id));
end $function$;

-- ---------------------------------------------------------------------------
-- 13. v_pedidos_afectados: los traslados y las bajas sin reparar también avisan de los ficheros de pedidos ya generados
--     (P1 de Codex sobre 280285b). Definición de main (20261202140000) + lo marcado «2A»; mismas columnas.
-- ---------------------------------------------------------------------------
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
  select t.id, 'TRABAJO ANULADO', t.anulado_en, null::uuid, null::text
  from public.trabajos t
  where t.estado = 'ANULADO'
  union all
  -- 2A: el trabajo de origen de un traslado (fn_trabajo_trasladar o apertura con traslado) pierde lo trasladado
  select (e.datos ->> 'trabajo_origen_id')::bigint, 'TRASLADO DE EQUIPOS', e.registrado_en, e.autor,
         format('Equipos trasladados de T-%s a T-%s', lpad(e.datos ->> 'trabajo_origen_id', 5, '0'), lpad(e.registro_id, 5, '0'))
  from public.eventos e
  where e.tipo in ('trabajo_trasladar', 'trabajo_abrir') and e.datos ? 'trasladados' and e.datos ->> 'trabajo_origen_id' is not null
  union all
  -- 2A: el destino que ya existía (fn_trabajo_trasladar) gana lo trasladado (al abrir con traslado, el destino es nuevo)
  select e.registro_id::bigint, 'TRASLADO DE EQUIPOS', e.registrado_en, e.autor,
         format('Equipos trasladados de T-%s a T-%s', lpad(e.datos ->> 'trabajo_origen_id', 5, '0'), lpad(e.registro_id, 5, '0'))
  from public.eventos e
  where e.tipo = 'trabajo_trasladar'
  union all
  -- 2A (decisión 4): baja en el taller sin reparar (el trabajo deja de reparar ese equipo)
  select (b ->> 'trabajo_id')::bigint, 'BAJA SIN REPARAR', e.registrado_en, e.autor, e.datos ->> 'motivo_nombre'
  from public.eventos e
  cross join lateral jsonb_array_elements(case when jsonb_typeof(e.datos -> 'taller_sin_reparar') = 'array'
                                              then e.datos -> 'taller_sin_reparar' else '[]'::jsonb end) b
  where e.tipo = 'equipo_baja'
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

-- ---------------------------------------------------------------------------
-- 14. fn_equipo_alta_de_nuevo (#576): no se deshace la baja de un equipo reciclado sin reparar mientras su trabajo siga
--     abierto (P1 de Codex sobre 93da3a7; P1 del revisor sobre 58644a3). Definición de #576 (20261221120000) + lo marcado «2A».
--     Desde la corrección del P1 del revisor sobre 58644a3, la resolución «dado de baja sin reparar» es histórica (marca
--     baja_sin_reparar_en de la fila): volver a dar de alta el equipo ya NO cambia lo que cuentan v_trabajos_progreso, el
--     cierre ni el pedido de ese trabajo. Por eso:
--       · con el trabajo ya CERRADO (con o sin servicio REALIZADO) se admite: la reparación cerrada sin resultado sigue sin
--         resultado y sin pedido, y el REALIZADO de un mantenimiento o reparación mixta sigue completo y cubriendo solo lo
--         reparado (antes se rechazaba con un REALIZADO vigente porque la vista leía el estado actual del equipo);
--       · con el trabajo ABIERTO se sigue rechazando: la fila marcada ya no admite operaciones y el equipo, activo otra vez,
--         seguiría «en el taller» por ese trabajo; primero se cierra el trabajo.
--     Bloqueos: los trabajos afectados con FOR SHARE (por id ascendente) y después el equipo con FOR UPDATE.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_equipo_alta_de_nuevo(p_clave uuid, p_equipo_id bigint, p_motivo text,
                                                         p_autor uuid DEFAULT NULL::uuid, p_origen text DEFAULT 'OFICINA'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev text; v_quien record; e public.equipos;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_huella text := md5(jsonb_build_array('equipo_alta_de_nuevo', p_equipo_id, nullif(btrim(coalesce(p_motivo, '')), ''))::text);
  v_t record;   -- 2A
begin
  v_prev := public.fn_dato_reintento(p_clave, 'equipo_alta_de_nuevo', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración vuelve a dar de alta un equipo';
  end if;
  if v_motivo is null then raise exception 'Explica por qué se vuelve a dar de alta'; end if;
  -- 2A: primero los trabajos en los que figura el equipo (mismo orden que las operaciones de trabajo: trabajo y luego equipo).
  perform 1 from public.trabajos w
   where w.id in (select te.trabajo_id from public.trabajo_equipos te where te.equipo_id = p_equipo_id and not te.anulado)
   order by w.id
   for share;
  select * into e from public.equipos where id = p_equipo_id for update;
  if not found then raise exception 'El equipo no existe'; end if;
  if e.activo then raise exception 'El equipo no está de baja'; end if;
  if e.sustituido_por is not null then
    raise exception 'Este equipo fue sustituido por otro: no se vuelve a dar de alta';
  end if;

  -- 2A (P1 de Codex sobre 93da3a7; P1 del revisor sobre 58644a3): dado de baja en el taller sin reparar en un trabajo que
  -- sigue abierto (marca histórica de la fila, no el motivo actual del equipo).
  select w.id into v_t
    from public.trabajo_equipos te
    join public.trabajos w on w.id = te.trabajo_id
   where te.equipo_id = e.id and not te.anulado and te.baja_sin_reparar_en is not null
     and w.estado = 'ABIERTO'
   order by w.id
   limit 1;
  if found then
    raise exception 'El equipo se dio de baja sin reparar (reciclaje) en el trabajo T-%, que sigue abierto y cuenta con esa baja: cierra primero ese trabajo y después vuelve a darlo de alta',
      lpad(v_t.id::text, 5, '0');
  end if;

  update public.equipos set activo = true where id = e.id;   -- equipos_baja_limpiar quita motivo, nota y quién

  perform public.fn_evento_registrar(p_clave, 'equipo_alta_de_nuevo', 'equipos', e.id::text,
    jsonb_build_object('motivo', v_motivo,
                       'baja_anterior', jsonb_build_object('motivo', e.baja_motivo, 'nota', e.baja_nota, 'baja_en', e.baja_en,
                                                           'baja_por', e.baja_por),
                       'peticion', v_huella), p_origen, v_quien.autor);
  return e.id;
end $function$;
