-- SAT-KO · Los avisos del cliente se enganchan a su trabajo y se cierran solos al entregar.
--
-- Encargo de administración (01/01/2027, 15:26) y sus decisiones (16:31): el aviso se cierra solo AL ENTREGAR, y «no se ha notado el fallo»
-- también lo cierra, con la nota guardada. Análisis: claude/KO-SAT_Analisis_cierre_de_avisos_2027-01-01.md.
--
--   1. Enganche: al abrir un trabajo, los avisos abiertos de ese plan (o de ese centro, si no llevan plan) quedan enlazados a él; al anotar un
--      aviso, se enlaza al trabajo abierto que aún no esté entregado. Un presupuesto no se engancha.
--   2. Respuesta del técnico (fn_aviso_responder): RESUELTO, NO_SE_NOTA o SIGUE, con nota. También por la cola del móvil («aviso_responder»).
--   3. Cierre solo, con la resolución escrita, cuando todo está entregado (o mantenido en el centro) o el trabajo se cierra:
--        pedido de mantenimiento: sin preguntar · incidencia y reparación: con RESUELTO o NO_SE_NOTA.
--      En una incidencia, un diagnóstico o una asistencia remota vale el «¿Resuelto?» con que se terminan.
--      Con SIGUE o sin respuesta NO se cierra: queda «por decidir» (por_decidir_desde) y sale en el Panel.
--   4. Si el trabajo se anula, el aviso se suelta. Un aviso por decidir pasa al trabajo siguiente que se abra.
--   5. Al cerrarse solo el último aviso de incidencia, se quita también la marca «Reclama» del plan, si es anterior al trabajo.
--   6. Una incidencia o una reparación se pueden anotar en un centro sin plan.
--
-- NO cambia permisos: el técnico ya leía los avisos de sus trabajos. No toca los avisos que ya hay. Integrar NO aplica nada.
-- Va DESPUÉS de 20270101160000. Vuelta atrás: supabase/vueltas/vuelta_20270101170000_avisos_cierre_automatico.sql.

alter table public.avisos
  add column enganchado        boolean not null default false,
  add column respuesta         text check (respuesta in ('RESUELTO', 'NO_SE_NOTA', 'SIGUE')),
  add column respuesta_nota    text,
  add column respuesta_por     uuid references public.usuarios (id),
  add column respuesta_en      timestamptz,
  add column por_decidir_desde timestamptz;
alter table public.avisos add constraint avisos_respuesta_completa
  check ((respuesta is null) = (respuesta_en is null) and (respuesta is not null or respuesta_nota is null));
create index avisos_respuesta_por_idx on public.avisos (respuesta_por);
comment on column public.avisos.enganchado is 'El enlace con el trabajo lo puso la app (no lo abrió el propio aviso).';
comment on column public.avisos.por_decidir_desde is 'El trabajo ya está entregado o cerrado y el aviso no se ha podido cerrar solo: decide la oficina.';
-- Un aviso de reparación ya no exige plan (las reparaciones sin plan existen desde D09).
alter table public.avisos drop constraint avisos_check1;

create or replace view public.v_avisos with (security_invoker = true) as
 select a.id, a.tipo, a.estado, a.recibido_en, a.plan_id, a.centro_id, cl.codigo_erp as cliente_codigo, cl.nombre as cliente,
    ce.numero as centro_numero, ce.nombre as centro, ce.poblacion, a.quien_llama, a.telefono, a.descripcion, a.trabajo_id,
    a.presupuesto_enviado_en, a.resolucion, a.cerrado_en,
    (current_date - ((a.recibido_en at time zone 'Europe/Madrid'))::date) as dias_abierto,
    a.enganchado, a.respuesta, a.respuesta_nota, a.respuesta_en, a.por_decidir_desde
   from public.avisos a join public.centros ce on ce.id = a.centro_id join public.clientes cl on cl.id = ce.cliente_id;

-- Dónde está hoy ese equipo: su fila vigente, siguiendo los traslados de un trabajo a otro. null si se pierde el rastro.
create function public.fn_fila_vigente(p_fila bigint) returns bigint language plpgsql stable security definer set search_path = '' as $$
declare v_f public.trabajo_equipos; v_id bigint := p_fila; v_i integer := 0;
begin
  loop
    select te.* into v_f from public.trabajo_equipos te where te.id = v_id;
    if not found then return null; end if;
    if v_f.situacion <> 'TRASLADADO' then return v_f.id; end if;
    -- La fila de ese equipo en el trabajo de destino (al rectificar, su fila es otra; si se dejó otro en su lugar, el original consta
    -- como retirado).
    select te.id into v_id from public.trabajo_equipos te
     where te.trabajo_id = (select d.trabajo_id from public.trabajo_equipos d where d.id = v_f.trasladado_a)
       and v_f.equipo_id in (te.equipo_id, te.retirado_equipo_id) and not te.anulado
     order by te.id desc limit 1;
    v_i := v_i + 1;
    if v_id is null or v_i > 20 then return null; end if;
  end loop;
end $$;
-- ¿Está devuelto al cliente? Entregado o, en un trabajo del centro, mantenido allí. Si pasó a otro trabajo, se mira en ese.
create function public.fn_fila_devuelta(p_fila bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select te.situacion = 'ENTREGADO' or (te.situacion = 'TERMINADO' and not public.fn_te_custodia(te.situacion, t.donde_se_hace, te.recibido_en))
    from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id where te.id = public.fn_fila_vigente(p_fila)), false)
$$;
-- El trabajo y los que siguieron con sus equipos.
create function public.fn_trabajo_cadena(p_trabajo_id bigint) returns setof bigint language sql stable security definer set search_path = '' as $$
  with recursive c(id) as (
    select p_trabajo_id
    union
    select d.trabajo_id from c join public.trabajo_equipos o on o.trabajo_id = c.id and o.situacion = 'TRASLADADO' and not o.anulado
      join public.trabajo_equipos d on d.id = o.trasladado_a)
  select c.id from c
$$;
-- Todos los equipos del trabajo. Sin equipos anotados, no se afirma.
create function public.fn_trabajo_todo_devuelto(p_trabajo_id bigint) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(public.fn_fila_devuelta(te.id)), false) from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id and not te.anulado
$$;

-- ¿Ese trabajo atiende ese aviso? Mismo centro y, si los dos llevan plan, el mismo plan. Según el tipo.
create function public.fn_aviso_lo_atiende(p_aviso public.avisos, p_trabajo public.trabajos) returns boolean language sql stable security definer set search_path = '' as $$
  select p_aviso.centro_id = coalesce((select pl.centro_id from public.planes pl where pl.id = p_trabajo.plan_id), p_trabajo.centro_id)
     and (p_aviso.plan_id is null or p_trabajo.plan_id is null or p_aviso.plan_id = p_trabajo.plan_id)
     and case p_aviso.tipo
           when 'PEDIDO_MANTENIMIENTO' then p_trabajo.tipo in ('MANTENIMIENTO', 'MTP')
           when 'INCIDENCIA' then p_trabajo.tipo in ('MANTENIMIENTO', 'MTP', 'REPARACION', 'INC', 'DIA', 'REM')
           when 'REPARACION' then p_trabajo.tipo in ('MANTENIMIENTO', 'MTP', 'REPARACION', 'INC', 'DIA', 'REM')
           else false end
$$;

create function public.fn_aviso_enganchar(p_aviso_id bigint, p_trabajo_id bigint, p_autor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_antes bigint; v_plan text;
begin
  select a.trabajo_id, a.plan_id into v_antes, v_plan from public.avisos a where a.id = p_aviso_id;
  update public.avisos set trabajo_id = p_trabajo_id, enganchado = p_trabajo_id is not null, respuesta = null, respuesta_nota = null,
    respuesta_por = null, respuesta_en = null, por_decidir_desde = null where id = p_aviso_id;
  perform public.fn_evento_registrar(gen_random_uuid(), 'aviso_enganchar', 'avisos', p_aviso_id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'trabajo_anterior_id', v_antes, 'plan_id', v_plan), 'SISTEMA', p_autor);
end $$;

-- Cierra los avisos de un trabajo que ya esté devuelto o cerrado, o los deja «por decidir».
create function public.fn_avisos_atender(p_trabajo_id bigint, p_autor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_t public.trabajos; v_a public.avisos; v_devuelto boolean; v_texto text; v_terminado date; v_entregado date; v_marcada timestamptz; v_espera boolean;
begin
  if not exists (select 1 from public.avisos a where a.trabajo_id = p_trabajo_id and a.estado = 'ABIERTO' and a.tipo <> 'PRESUPUESTO') then return; end if;
  select * into v_t from public.trabajos t where t.id = p_trabajo_id;
  v_devuelto := public.fn_trabajo_todo_devuelto(p_trabajo_id);
  -- Algún equipo sigue en otro trabajo abierto, aunque haya pasado por varios.
  v_espera := exists (select 1 from public.trabajo_equipos o join public.trabajo_equipos d on d.id = public.fn_fila_vigente(o.id) join public.trabajos w on w.id = d.trabajo_id
    where o.trabajo_id = p_trabajo_id and not o.anulado and o.situacion = 'TRASLADADO' and w.estado = 'ABIERTO' and not public.fn_fila_devuelta(o.id));
  for v_a in select * from public.avisos a where a.trabajo_id = p_trabajo_id and a.estado = 'ABIERTO' and a.tipo <> 'PRESUPUESTO' order by a.id for update loop
    if v_t.estado = 'ANULADO' then continue; end if;
    -- Cerrado con equipos que siguen en otro trabajo abierto (uno o varios): se espera a que se devuelvan todos.
    if v_t.estado = 'CERRADO' and not v_devuelto and v_espera then
      update public.avisos set por_decidir_desde = null where id = v_a.id and por_decidir_desde is not null;
      continue;
    end if;
    -- Incidencia, diagnóstico y asistencia remota ya preguntan «¿Resuelto?» al terminarlos: no se pregunta dos veces.
    -- «Pasa a otro trabajo» no es una respuesta: el aviso queda por decidir y se engancha al trabajo que se abra después.
    if v_t.estado = 'CERRADO' and v_a.respuesta is null then
      update public.avisos a set respuesta = 'RESUELTO', respuesta_nota = nullif(btrim(tm.nota), ''),
          respuesta_por = tm.creado_por, respuesta_en = now()
        from public.trabajo_terminados tm where tm.trabajo_id = p_trabajo_id and tm.resuelto = 'RESUELTO' and a.id = v_a.id;
      select * into v_a from public.avisos a where a.id = v_a.id;
    end if;
    if not v_devuelto and v_t.estado <> 'CERRADO' then
      -- Aún no toca (o se ha rectificado la entrega).
      update public.avisos set por_decidir_desde = null where id = v_a.id and por_decidir_desde is not null;
    elsif v_a.respuesta in ('RESUELTO', 'NO_SE_NOTA') or (v_a.tipo = 'PEDIDO_MANTENIMIENTO' and v_a.respuesta is null
            and (v_devuelto or exists (select 1 from public.servicios s where s.trabajo_id = p_trabajo_id and s.resultado = 'REALIZADO' and not s.anulado))) then
      select max(te.terminado_en), max(te.entregado_en) into v_terminado, v_entregado
        from public.trabajo_equipos te where te.trabajo_id = p_trabajo_id and not te.anulado;
      v_texto := coalesce((select tt.nombre from public.trabajo_tipos tt where tt.tipo_valor = v_t.tipo), v_t.tipo)
        || ' T-' || lpad(p_trabajo_id::text, 5, '0')
        || case when v_terminado is not null then ', terminado el ' || to_char(v_terminado, 'DD/MM/YYYY') else '' end
        || case when v_entregado is not null then ', entregado el ' || to_char(v_entregado, 'DD/MM/YYYY') else '' end || '.'
        || case when v_a.respuesta is null then '' else ' ' || coalesce((select u.nombre from public.usuarios u where u.id = v_a.respuesta_por), 'Técnico') || ': '
             || case v_a.respuesta when 'RESUELTO' then 'resuelto.' else 'no se ha notado el fallo.' end || coalesce(' ' || v_a.respuesta_nota, '') end;
      update public.avisos set estado = 'CERRADO', resolucion = v_texto, cerrado_en = clock_timestamp(), cerrado_por = coalesce(p_autor, v_a.respuesta_por),
        por_decidir_desde = null where id = v_a.id;
      perform public.fn_evento_registrar(gen_random_uuid(), 'aviso_cerrar', 'avisos', v_a.id::text,
        jsonb_build_object('tipo', v_a.tipo, 'plan_id', v_a.plan_id, 'por', 'TRABAJO', 'trabajo_id', p_trabajo_id, 'respuesta', v_a.respuesta), 'SISTEMA', p_autor);
      -- La marca «Reclama» del plan: si no quedan incidencias abiertas y se puso antes de abrir este trabajo.
      if v_a.tipo = 'INCIDENCIA' and v_a.plan_id is not null
         and not exists (select 1 from public.avisos o where o.plan_id = v_a.plan_id and o.tipo = 'INCIDENCIA' and o.estado = 'ABIERTO') then
        select max(e.registrado_en) into v_marcada from public.eventos e
         where e.tabla = 'planes' and e.registro_id = v_a.plan_id and e.tipo = 'dato_editar' and e.datos -> 'campos' -> 'reclama' -> 'despues' = 'true';
        if v_marcada is null or v_marcada <= v_t.abierto_en then
          update public.planes set reclama = false where id = v_a.plan_id and reclama;
          if found then
            perform public.fn_evento_registrar(gen_random_uuid(), 'dato_editar', 'planes', v_a.plan_id,
              jsonb_build_object('campos', '{"reclama": {"antes": true, "despues": false}}'::jsonb, 'por', 'AVISO', 'aviso_id', v_a.id, 'trabajo_id', p_trabajo_id,
                'marcada_en', v_marcada), 'SISTEMA', p_autor);
          end if;
        end if;
      end if;
    else
      update public.avisos set por_decidir_desde = now() where id = v_a.id and por_decidir_desde is null;
    end if;
  end loop;
end $$;

-- Los avisos de los trabajos de los que vinieron sus equipos: se cierran cuando se devuelve el último, esté donde esté.
create function public.fn_avisos_atender_origen(p_trabajo_id bigint, p_autor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  for v_id in
    with recursive o as (
      select te.trabajo_id from public.trabajo_equipos d join public.trabajo_equipos te on te.trasladado_a = d.id and te.situacion = 'TRASLADADO' and not te.anulado
       where d.trabajo_id = p_trabajo_id
      union
      select te.trabajo_id from o join public.trabajo_equipos d on d.trabajo_id = o.trabajo_id
        join public.trabajo_equipos te on te.trasladado_a = d.id and te.situacion = 'TRASLADADO' and not te.anulado)
    select distinct o.trabajo_id from o where o.trabajo_id <> p_trabajo_id order by 1
  loop
    perform public.fn_avisos_atender(v_id, p_autor);
  end loop;
end $$;

-- Disparadores ----------------------------------------------------------------------------------------------------------------------------
create function public.fn_aviso_buscar_trabajo() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_t bigint;
begin
  if new.estado <> 'ABIERTO' then return null; end if;
  if tg_op = 'UPDATE' and not (new.enganchado or new.trabajo_id is null) then return null; end if;
  if tg_op = 'INSERT' and new.trabajo_id is not null then return null; end if;
  select t.id into v_t from public.trabajos t
   where t.estado = 'ABIERTO' and public.fn_aviso_lo_atiende(new, t) and not public.fn_trabajo_todo_devuelto(t.id)
   order by (t.plan_id is not distinct from new.plan_id) desc, t.id desc limit 1;
  if v_t is distinct from new.trabajo_id then perform public.fn_aviso_enganchar(new.id, v_t, new.autor); end if;
  return null;
end $$;
create trigger avisos_enganchar_alta after insert on public.avisos for each row execute function public.fn_aviso_buscar_trabajo();
create trigger avisos_enganchar_cambio after update of tipo, plan_id, centro_id on public.avisos for each row
  when (old.tipo is distinct from new.tipo or old.plan_id is distinct from new.plan_id or old.centro_id is distinct from new.centro_id)
  execute function public.fn_aviso_buscar_trabajo();

create function public.fn_trabajo_recoge_avisos() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if new.estado <> 'ABIERTO' then return null; end if;
  for v_id in select a.id from public.avisos a where a.estado = 'ABIERTO' and (a.trabajo_id is null or a.por_decidir_desde is not null)
      and public.fn_aviso_lo_atiende(a, new) order by a.id for update loop
    perform public.fn_aviso_enganchar(v_id, new.id, auth.uid());
  end loop;
  return null;
end $$;
create trigger trabajos_recoge_avisos after insert on public.trabajos for each row execute function public.fn_trabajo_recoge_avisos();

create function public.fn_trabajo_equipos_avisos() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Anular una fila no cierra nada: es el paso intermedio de rectificar, y su sustituta llega después (por eso también al insertar).
  if new.anulado then return null; end if;
  if tg_op = 'UPDATE' and old.situacion is not distinct from new.situacion and old.anulado is not distinct from new.anulado then return null; end if;
  perform public.fn_avisos_atender(new.trabajo_id, new.actualizado_por);
  perform public.fn_avisos_atender_origen(new.trabajo_id, new.actualizado_por);
  return null;
end $$;
create trigger trabajo_equipos_avisos after insert or update of situacion, anulado on public.trabajo_equipos for each row
  execute function public.fn_trabajo_equipos_avisos();

create function public.fn_trabajo_estado_avisos() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if new.estado = 'CERRADO' then perform public.fn_avisos_atender(new.id, new.cerrado_por);
    perform public.fn_avisos_atender_origen(new.id, new.cerrado_por);
  elsif new.estado = 'ANULADO' then
    for v_id in select a.id from public.avisos a where a.trabajo_id = new.id and a.estado = 'ABIERTO' order by a.id for update loop
      perform public.fn_aviso_enganchar(v_id, null, auth.uid());
    end loop;
  end if;
  return null;
end $$;
create trigger trabajos_estado_avisos after update of estado on public.trabajos for each row
  when (old.estado is distinct from new.estado) execute function public.fn_trabajo_estado_avisos();

-- La respuesta ----------------------------------------------------------------------------------------------------------------------------
create function public.fn_aviso_responder(p_clave uuid, p_aviso_id bigint, p_trabajo_id bigint, p_respuesta text, p_nota text default null,
  p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_quien record; v_t public.trabajos; v_a public.avisos; v_nota text := nullif(btrim(p_nota), '');
  v_huella text := md5(jsonb_build_array('aviso_responder', p_aviso_id, p_trabajo_id, p_respuesta, p_nota)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'aviso_responder', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina', 'tecnico') then raise exception 'Perfil sin permiso para contestar un aviso'; end if;
  if p_respuesta is null or p_respuesta not in ('RESUELTO', 'NO_SE_NOTA', 'SIGUE') then raise exception 'Respuesta no válida: %', coalesce(p_respuesta, '?'); end if;
  if p_respuesta = 'SIGUE' and v_nota is null then raise exception 'Si el fallo sigue, escribe qué pasa'; end if;
  if length(v_nota) > 1000 then raise exception 'La nota es demasiado larga (máximo 1000 caracteres)'; end if;
  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found or (v_quien.rol = 'tecnico' and v_t.tecnico_id is not null and v_t.tecnico_id <> v_quien.autor) then
    raise exception 'El trabajo % no existe o no es tuyo', coalesce(p_trabajo_id::text, '?');
  end if;
  select * into v_a from public.avisos a where a.id = p_aviso_id for update;
  -- Desde el trabajo del aviso o desde el que tiene ahora sus equipos (puede ser de otro técnico).
  if not found or v_a.trabajo_id is null or p_trabajo_id not in (select public.fn_trabajo_cadena(v_a.trabajo_id)) then raise exception 'Ese aviso no es de este trabajo'; end if;
  if v_a.tipo = 'PRESUPUESTO' then raise exception 'Un presupuesto no se contesta aquí'; end if;
  -- Lo cerró la oficina antes de llegar la respuesta del móvil: queda en la cronología y no cambia el aviso.
  if v_a.estado = 'ABIERTO' then
    update public.avisos set respuesta = p_respuesta, respuesta_nota = v_nota, respuesta_por = v_quien.autor, respuesta_en = now() where id = p_aviso_id;
  end if;
  perform public.fn_evento_registrar(p_clave, 'aviso_responder', 'avisos', p_aviso_id::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'plan_id', v_a.plan_id, 'respuesta', p_respuesta, 'nota', v_nota, 'ya_cerrado', v_a.estado = 'CERRADO',
      'peticion', v_huella), p_origen, v_quien.autor);
  if v_a.trabajo_id is not null then perform public.fn_avisos_atender(v_a.trabajo_id, v_quien.autor); end if;
  return p_aviso_id;
end $$;

-- Lo que ven las pantallas del técnico: los avisos abiertos de cada trabajo y de los trabajos de los que vinieron sus equipos. La función
-- filtra por quien pregunta: la oficina, todos; el técnico, los de SUS trabajos (`en`). No cambia las políticas de `avisos`.
create function public.fn_avisos_por_trabajo() returns table (id bigint, trabajo_id bigint, en bigint, tipo text, descripcion text, quien_llama text,
  recibido_en timestamptz, respuesta text, respuesta_nota text) language sql stable security definer set search_path = '' as $$
  select a.id, a.trabajo_id, c.en, a.tipo, a.descripcion, a.quien_llama, a.recibido_en, a.respuesta, a.respuesta_nota
    from public.avisos a cross join lateral public.fn_trabajo_cadena(a.trabajo_id) as c(en)
   where a.estado = 'ABIERTO' and a.tipo <> 'PRESUPUESTO' and a.trabajo_id is not null
     and ((select public.fn_es_oficina()) or public.fn_trabajo_es_mio(c.en))
$$;
create view public.v_avisos_trabajo with (security_invoker = true) as select * from public.fn_avisos_por_trabajo();
revoke all on public.v_avisos_trabajo from public, anon, authenticated;
grant select on public.v_avisos_trabajo to authenticated, service_role;
revoke all on function public.fn_avisos_por_trabajo() from public, anon;
grant execute on function public.fn_avisos_por_trabajo() to authenticated, service_role;

revoke all on function public.fn_fila_vigente(bigint), public.fn_trabajo_cadena(bigint), public.fn_fila_devuelta(bigint), public.fn_trabajo_todo_devuelto(bigint), public.fn_aviso_lo_atiende(public.avisos, public.trabajos), public.fn_aviso_enganchar(bigint, bigint, uuid),
  public.fn_avisos_atender(bigint, uuid), public.fn_avisos_atender_origen(bigint, uuid), public.fn_aviso_buscar_trabajo(), public.fn_trabajo_recoge_avisos(), public.fn_trabajo_equipos_avisos(),
  public.fn_trabajo_estado_avisos() from public, anon, authenticated;
revoke all on function public.fn_aviso_responder(uuid, bigint, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_aviso_responder(uuid, bigint, bigint, text, text, uuid, text) to authenticated, service_role;

-- Funciones vigentes: se cambian solo los trozos necesarios, sin copiarlas ------------------------------------------------------------------
create function pg_temp.cambiar(p_fn regprocedure, p_de text, p_a text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_de, ''))) <> length(p_de) then raise exception '% cambió: no se encuentra una sola vez «%»', p_fn, p_de; end if;
  execute replace(v, p_de, p_a);
end $$;
select pg_temp.cambiar('public.fn_aviso_registrar(uuid,text,text,bigint,text,text,text,uuid,text,uuid,text)',
E'    if p_tipo = ''REPARACION'' then\n      raise exception ''Una reparación necesita el plan'';\n    end if;\n', '');
select pg_temp.cambiar('public.fn_aviso_registrar(uuid,text,text,bigint,text,text,text,uuid,text,uuid,text)',
E'    -- Una incidencia o un pedido de mantenimiento cuentan en vencimientos: sin plan no tendrían efecto.\n    if p_tipo in (''INCIDENCIA'', ''PEDIDO_MANTENIMIENTO'') then\n      raise exception ''Una incidencia o un pedido de mantenimiento necesitan el plan'';',
E'    -- Un pedido de mantenimiento es de un plan. Una incidencia o una reparación pueden ser de un centro sin plan (01/01/2027).\n    if p_tipo = ''PEDIDO_MANTENIMIENTO'' then\n      raise exception ''Un pedido de mantenimiento necesita el plan'';');
select pg_temp.cambiar('public.fn_aviso_editar(uuid,bigint,jsonb,uuid,text)',
E'      if n.tipo in (''INCIDENCIA'', ''PEDIDO_MANTENIMIENTO'') then\n        raise exception ''Una incidencia o un pedido de mantenimiento necesitan el plan'';',
E'      if n.tipo = ''PEDIDO_MANTENIMIENTO'' then\n        raise exception ''Un pedido de mantenimiento necesita el plan'';');
select pg_temp.cambiar('public.fn_aviso_editar(uuid,bigint,jsonb,uuid,text)', 'or v.trabajo_id is not null then', 'or (v.trabajo_id is not null and not v.enganchado) then');
select pg_temp.cambiar('public.fn_movil_trabajo(text,jsonb)', '''trabajo_abrir'', ''parada_posponer'', ''salida_reordenar'' then return null;',
  '''trabajo_abrir'', ''parada_posponer'', ''salida_reordenar'', ''aviso_responder'' then return null;');
select pg_temp.cambiar('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)', '    else raise exception ''Operación del móvil desconocida: %'', coalesce(p_operacion,''?'');',
  '    when ''aviso_responder'' then return to_jsonb(public.fn_aviso_responder(p_clave,(a->>''aviso_id'')::bigint,(a->>''trabajo_id'')::bigint,a->>''respuesta'',a->>''nota'',p_autor,p_origen));'
  || E'\n' || '    else raise exception ''Operación del móvil desconocida: %'', coalesce(p_operacion,''?'');');
drop function pg_temp.cambiar(regprocedure, text, text);
