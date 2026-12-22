-- Parada resuelta sola cuando su acción ya está hecha o su trabajo ya no está abierto (aprobado por administración el
-- 22/12/2026, 16:27). Repositorio público: sin datos.
--
-- PROBLEMA. La oficina registra desde el PC la entrega (o la recogida) de un trabajo, o lo cierra o lo anula, y la parada
-- de ese trabajo en la salida de hoy se queda «Sin confirmar»: el técnico la ve pendiente (con botones y «Posponer») y el
-- seguimiento la cuenta como no hecha.
--
-- QUÉ HACE. Una parada PENDIENTE (ni resuelta, ni cancelada, ni aplazada) de una salida NO cerrada (PREPARADA, CONFIRMADA o
-- EN_CURSO) queda resuelta sola, en la misma transacción que el cambio, con evento «parada_resuelta»:
--   · HECHA, si su acción ya está hecha: ENTREGA con todo lo que había que entregar entregado; RECOGIDA con todo lo previsto
--     recogido; y, con el trabajo ya cerrado o anulado, basta con que algo se entregara o recogiera. Mantenimiento en el
--     centro, reparación y presupuesto: HECHA cuando el trabajo se CIERRA (cerrarlo exige el resultado). Guarda quién
--     (`resuelta_por`) y cuándo (`resuelta_en`).
--   · NO_HACE_FALTA, si el trabajo se cerró o se anuló sin esa acción: además se CANCELA con el motivo «Ya no hace falta:
--     el trabajo T-nnnnn se cerró/anuló» (`cancelada_*`), así todo lo que ya excluye una parada cancelada (seguimiento,
--     cierre de salida, enlace de visitas, ordenar, cambiar la hora) la excluye también.
-- No cambia `confirmacion` (la llamada al cliente es otro dato) ni toca trabajos, equipos, servicios, pedidos o vencimientos.
--
-- MECANISMO: disparadores AFTER sobre `trabajos` (estado), `trabajo_equipos` (situación, fila nueva) y `paradas` (cuando se
-- enlaza su trabajo), que llaman a una sola función común, `fn_paradas_resolver`. Se elige el disparador y no llamar a la
-- función desde cada operación porque el estado cambia por muchos caminos (fn_trabajo_entregar, recoger, terminar, cerrar,
-- rectificar, conflictos, transportes, la anulación por la API de tablas…): así ninguno se queda fuera y no hay que redefinir
-- fn_movil_ejecutar ni fn_trabajo_entregar (que también redefinen PR abiertos). Los AFTER de fila se ejecutan al terminar
-- cada sentencia: ven el UPDATE entero de varias filas.
-- ESTADOS INTERMEDIOS (P1 de Codex sobre 9455104): una operación en varias sentencias puede pasar por un estado que no es el
-- final. El caso conocido es ANULAR una fila y después insertar su sustituta (fn_rectificar, intercambiar): entre medias
-- puede no quedar nada por entregar. Por eso ANULAR una fila no resuelve nada; lo decide la fila sustituta al insertarse,
-- o el cierre o la anulación del trabajo. (Se descartó diferir los disparadores al final de la transacción: impediría
-- cualquier ALTER TABLE posterior en la misma transacción —«pending trigger events»— en migraciones futuras y pruebas.)
--
-- Idempotente: solo toca paradas aún pendientes y el evento lleva una clave fija por parada (una parada se resuelve una
-- sola vez). Una parada resuelta ya no se pospone, ni se cancela, ni cambia de salida (disparador `paradas_resuelta_fija`).
-- pg_safeupdate: todo UPDATE lleva WHERE.
--
-- CORRECCIÓN DE DATOS (al final): resuelve las paradas que ya estén pendientes en ese caso al aplicar la migración, con la
-- misma función, y lo cuenta en un NOTICE. Sin identificadores fijos.

-- 1. Columnas ----------------------------------------------------------------------------------------------------------

alter table public.paradas
  add column resuelta_en   timestamptz,
  add column resuelta_por  uuid references public.usuarios (id),
  add column resuelta_como text check (resuelta_como in ('HECHA', 'NO_HACE_FALTA')),
  add constraint paradas_resuelta_coherente check (
    (resuelta_como is null and resuelta_en is null and resuelta_por is null)
    or (resuelta_como = 'HECHA' and resuelta_en is not null and cancelada_en is null)
    or (resuelta_como = 'NO_HACE_FALTA' and resuelta_en is not null and cancelada_en is not null));
create index paradas_resuelta_por_idx on public.paradas (resuelta_por);

comment on column public.paradas.resuelta_como is
  'HECHA: su acción ya se hizo (desde la oficina o desde el móvil). NO_HACE_FALTA: el trabajo se cerró o anuló sin esa acción (además queda cancelada con motivo).';

-- 2. Una parada resuelta no se pospone, ni se cancela, ni cambia de salida, acción, trabajo, plan ni resolución -------------

create function public.fn_parada_resuelta_fija()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.resuelta_como is not null and (
       new.resuelta_como is distinct from old.resuelta_como or new.resuelta_en is distinct from old.resuelta_en
       or new.resuelta_por is distinct from old.resuelta_por or new.salida_id is distinct from old.salida_id
       or (new.confirmacion = 'APLAZADA' and old.confirmacion is distinct from 'APLAZADA')
       or new.cancelada_en is distinct from old.cancelada_en
       -- La resolución es de ESA acción y ESE trabajo: cambiarlos heredaría una resolución que no es suya (P1 de Codex sobre
       -- 9455104). Para otra visita, se añade una parada nueva.
       or new.accion is distinct from old.accion or new.trabajo_id is distinct from old.trabajo_id
       or new.plan_id is distinct from old.plan_id) then
    raise exception 'La parada ya está resuelta: no se puede posponer, cancelar ni cambiar (para otra visita, añade una parada nueva)';
  end if;
  return new;
end $$;
revoke all on function public.fn_parada_resuelta_fija() from public, anon, authenticated;
create trigger paradas_resuelta_fija before update on public.paradas
  for each row execute function public.fn_parada_resuelta_fija();

-- 3. Función común -----------------------------------------------------------------------------------------------------
-- Resuelve las paradas pendientes del trabajo (o solo `p_parada_id`) en salidas no cerradas. Devuelve cuántas resolvió.
-- `p_correccion`: la usa la corrección de datos; quién y cuándo salen de lo ya registrado (último evento de la acción o el
-- cierre del trabajo) y el evento va con origen MIGRACION. Si no, quién es la sesión (o `p_autor`) y cuándo es ahora.
-- Interna: no se concede a nadie.
create function public.fn_paradas_resolver(
  p_trabajo_id bigint, p_parada_id bigint default null, p_autor uuid default null, p_correccion boolean default false
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t            public.trabajos;
  v_p            record;
  v_n            integer := 0;
  v_entregados   bigint;
  v_por_entregar bigint;
  v_recogidos    bigint;
  v_en_cliente   bigint;
  v_alcance      integer;
  v_hecha        boolean;
  v_como         text;
  v_motivo       text;
  v_actor        uuid;
  v_cuando       timestamptz;
begin
  if p_trabajo_id is null then return 0; end if;
  -- Salida rápida: casi siempre no hay ninguna parada pendiente de ese trabajo.
  if not exists (
    select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
     where p.trabajo_id = p_trabajo_id and (p_parada_id is null or p.id = p_parada_id)
       and p.resuelta_como is null and p.cancelada_en is null and p.confirmacion <> 'APLAZADA'
       and s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO')) then
    return 0;
  end if;
  select * into v_t from public.trabajos where id = p_trabajo_id;
  if not found then return 0; end if;

  -- Lo mismo que cuenta v_trabajos_progreso: «por entregar» es lo no entregado que el taller tiene que devolver.
  select coalesce(sum(te.cantidad) filter (where te.situacion = 'ENTREGADO'), 0),
         coalesce(sum(te.cantidad) filter (where te.situacion not in ('ENTREGADO', 'TRASLADADO')
                                             and (v_t.donde_se_hace = 'TALLER' or te.situacion in ('RECOGIDO', 'EN_TALLER')
                                                  or te.recibido_en is not null)), 0),
         coalesce(sum(te.cantidad) filter (where te.situacion <> 'EN_CLIENTE'), 0),
         coalesce(sum(te.cantidad) filter (where te.situacion = 'EN_CLIENTE'), 0)
    into v_entregados, v_por_entregar, v_recogidos, v_en_cliente
    from public.trabajo_equipos te
   where te.trabajo_id = p_trabajo_id and not te.anulado;
  select a.cantidad into v_alcance from public.trabajo_alcance a where a.trabajo_id = p_trabajo_id order by a.id desc limit 1;

  for v_p in
    select p.id, p.salida_id, p.plan_id, p.accion, p.confirmacion
      from public.paradas p join public.salidas s on s.id = p.salida_id
     where p.trabajo_id = p_trabajo_id and (p_parada_id is null or p.id = p_parada_id)
       and p.resuelta_como is null and p.cancelada_en is null and p.confirmacion <> 'APLAZADA'
       and s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO')
     order by p.id
     for update of p
  loop
    v_hecha := case v_p.accion
      when 'ENTREGA' then v_entregados > 0 and (v_t.estado <> 'ABIERTO' or v_por_entregar = 0)
      when 'RECOGIDA' then v_recogidos > 0 and (v_t.estado <> 'ABIERTO'
                                                or (v_en_cliente = 0 and v_alcance is not null and v_recogidos >= v_alcance))
      else v_t.estado = 'CERRADO'
    end;
    if v_hecha then
      v_como := 'HECHA';
      v_motivo := null;
    elsif v_t.estado in ('CERRADO', 'ANULADO') then
      v_como := 'NO_HACE_FALTA';
      v_motivo := format('Ya no hace falta: el trabajo T-%s se %s',
                         case when length(v_t.id::text) >= 5 then v_t.id::text else lpad(v_t.id::text, 5, '0') end,
                         case v_t.estado when 'CERRADO' then 'cerró' else 'anuló' end);
    else
      continue;   -- trabajo abierto y la acción aún no está hecha (o está a medias): sigue pendiente
    end if;

    v_actor := null;
    v_cuando := null;
    if p_correccion then
      if v_como = 'HECHA' and v_p.accion in ('ENTREGA', 'RECOGIDA') then
        select e.autor, e.ocurrido_en into v_actor, v_cuando
          from public.eventos e
         where e.tipo = case v_p.accion when 'ENTREGA' then 'trabajo_entregar' else 'trabajo_recoger' end
           and (e.datos ->> 'trabajo_id' = p_trabajo_id::text
                or (e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos' and e.registro_id = p_trabajo_id::text))
         order by e.ocurrido_en desc, e.id desc
         limit 1;
      end if;
      if v_cuando is null then
        if v_t.estado = 'CERRADO' then v_actor := v_t.cerrado_por; v_cuando := v_t.cerrado_en;
        elsif v_t.estado = 'ANULADO' then v_cuando := v_t.anulado_en;
        end if;
      end if;
    else
      v_actor := coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid, auth.uid(), p_autor);
      v_cuando := nullif(current_setting('komto.hecho_en', true), '')::timestamptz;
    end if;
    v_cuando := coalesce(v_cuando, now());
    if v_actor is not null and not exists (select 1 from public.usuarios u where u.id = v_actor) then
      v_actor := null;
    end if;

    if v_como = 'HECHA' then
      update public.paradas
         set resuelta_como = 'HECHA', resuelta_en = v_cuando, resuelta_por = v_actor
       where id = v_p.id and resuelta_como is null and cancelada_en is null;
    else
      update public.paradas
         set resuelta_como = 'NO_HACE_FALTA', resuelta_en = v_cuando, resuelta_por = v_actor,
             cancelada_en = v_cuando, cancelada_por = v_actor, cancelada_motivo = v_motivo
       where id = v_p.id and resuelta_como is null and cancelada_en is null;
    end if;
    if found then
      insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor, ocurrido_en)
      values (md5('parada_resuelta|' || v_p.id::text)::uuid, 'parada_resuelta', 'paradas', v_p.id::text,
              jsonb_build_object('salida_id', v_p.salida_id, 'plan_id', v_p.plan_id, 'trabajo_id', p_trabajo_id,
                                 'accion', v_p.accion, 'como', v_como, 'motivo', v_motivo,
                                 'trabajo_estado', v_t.estado, 'confirmacion', v_p.confirmacion,
                                 'correccion', p_correccion),
              case when p_correccion then 'MIGRACION' else 'SISTEMA' end, v_actor, v_cuando)
      on conflict (clave_operacion) do nothing;
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.fn_paradas_resolver(bigint, bigint, uuid, boolean) from public, anon, authenticated;

-- 4. Disparadores ------------------------------------------------------------------------------------------------------

-- El trabajo se cierra o se anula.
create function public.fn_trabajos_resolver_paradas()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.fn_paradas_resolver(new.id, null, new.cerrado_por, false);
  return null;
end $$;
revoke all on function public.fn_trabajos_resolver_paradas() from public, anon, authenticated;
create trigger trabajos_resolver_paradas after update of estado on public.trabajos
  for each row when (new.estado in ('CERRADO', 'ANULADO') and old.estado is distinct from new.estado)
  execute function public.fn_trabajos_resolver_paradas();

-- Cambia la situación de un equipo del trabajo (recogida, entrega…), entra una fila nueva (sustituta de una rectificación o un
-- intercambio) o una fila anulada vuelve a estar vigente.
create function public.fn_trabajo_equipos_resolver_paradas()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Anular una fila no resuelve nada (estado intermedio de rectificar o intercambiar: la sustituta llega después).
  if new.anulado then return null; end if;
  if tg_op = 'UPDATE' and new.situacion is not distinct from old.situacion and new.anulado is not distinct from old.anulado
     and new.trabajo_id is not distinct from old.trabajo_id then
    return null;
  end if;
  perform public.fn_paradas_resolver(new.trabajo_id, null, new.actualizado_por, false);
  return null;
end $$;
revoke all on function public.fn_trabajo_equipos_resolver_paradas() from public, anon, authenticated;
create trigger trabajo_equipos_resolver_paradas after insert or update of situacion, anulado, trabajo_id on public.trabajo_equipos
  for each row execute function public.fn_trabajo_equipos_resolver_paradas();

-- Una visita sin trabajo queda enlazada a su trabajo (p. ej. por el primer registro de campo): si ese trabajo ya tiene la
-- acción hecha, o ya no está abierto, la visita se resuelve igual.
create function public.fn_paradas_resolver_al_enlazar()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.fn_paradas_resolver(new.trabajo_id, new.id, null, false);
  return null;
end $$;
revoke all on function public.fn_paradas_resolver_al_enlazar() from public, anon, authenticated;
create trigger paradas_resolver_al_enlazar after update of trabajo_id on public.paradas
  for each row when (new.trabajo_id is not null and old.trabajo_id is distinct from new.trabajo_id)
  execute function public.fn_paradas_resolver_al_enlazar();

-- 5. «Quitar de mi ruta» (móvil) ---------------------------------------------------------------------------------------
-- El técnico (en una salida suya) o la oficina quitan una parada cuyo trabajo ya está cerrado o anulado. Hace lo mismo que
-- el disparador (que normalmente ya la habrá resuelto): queda HECHA o NO_HACE_FALTA. Con el trabajo abierto se rechaza
-- (eso sigue siendo cosa de la oficina: cancelar con motivo o reprogramar). Reintentar con la misma clave no repite nada.
create function public.fn_parada_quitar_de_ruta(p_clave uuid, p_parada_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_parada public.paradas;
  v_salida public.salidas;
  v_estado text;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null then raise exception 'Usuario sin perfil activo'; end if;
  select * into v_parada from public.paradas where id = p_parada_id for update;
  if not found then raise exception 'La parada % no existe', p_parada_id; end if;
  select * into v_salida from public.salidas where id = v_parada.salida_id;
  if v_quien.rol = 'tecnico' and v_salida.tecnico_id is distinct from v_quien.autor then
    raise exception 'La parada no es de una salida tuya';
  end if;
  if v_quien.rol not in ('tecnico', 'oficina', 'administracion') then
    raise exception 'Perfil sin permiso para quitar una parada';
  end if;
  if v_salida.estado not in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO') then
    raise exception 'La salida está cerrada: no se cambia la parada';
  end if;
  if v_parada.resuelta_como is null and v_parada.cancelada_en is null then
    if v_parada.confirmacion = 'APLAZADA' then raise exception 'La parada está aplazada: la reprograma la oficina'; end if;
    select t.estado into v_estado from public.trabajos t where t.id = v_parada.trabajo_id;
    if v_estado is null or v_estado not in ('CERRADO', 'ANULADO') then
      raise exception 'El trabajo de esta parada sigue abierto: avisa a la oficina';
    end if;
    perform public.fn_paradas_resolver(v_parada.trabajo_id, v_parada.id, v_quien.autor, false);
  end if;
  insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor)
  values (p_clave, 'parada_quitar_de_ruta', 'paradas', v_parada.id::text,
          jsonb_build_object('salida_id', v_parada.salida_id, 'trabajo_id', v_parada.trabajo_id,
                             'ya_resuelta', v_parada.resuelta_como is not null or v_parada.cancelada_en is not null),
          case when v_quien.rol = 'tecnico' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_parada.id;
end $$;
revoke all on function public.fn_parada_quitar_de_ruta(uuid, bigint) from public, anon;
grant execute on function public.fn_parada_quitar_de_ruta(uuid, bigint) to authenticated;

-- 6. Corrección de datos: paradas que ya están pendientes en ese caso -----------------------------------------------------

do $$
declare
  v_trabajo bigint;
  v_total   integer := 0;
begin
  for v_trabajo in
    select distinct p.trabajo_id
      from public.paradas p join public.salidas s on s.id = p.salida_id
     where p.trabajo_id is not null and p.resuelta_como is null and p.cancelada_en is null and p.confirmacion <> 'APLAZADA'
       and s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO')
     order by p.trabajo_id
  loop
    v_total := v_total + public.fn_paradas_resolver(v_trabajo, null, null, true);
  end loop;
  raise notice 'Corrección de paradas: % resueltas (% hechas, % ya no hacían falta)', v_total,
    (select count(*) from public.eventos where tipo = 'parada_resuelta' and origen = 'MIGRACION' and registrado_en = now() and datos ->> 'como' = 'HECHA'),
    (select count(*) from public.eventos where tipo = 'parada_resuelta' and origen = 'MIGRACION' and registrado_en = now() and datos ->> 'como' = 'NO_HACE_FALTA');
end $$;
