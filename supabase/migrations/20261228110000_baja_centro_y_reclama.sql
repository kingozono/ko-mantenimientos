-- SAT-KO · Tres arreglos del plan (administración, 28/12/2026, 10:40 a 10:44).
--
-- 1. Al dar de baja un centro, sus planes activos se dan de baja con él. Literal: «si damos de baja al centro, que de baja automaticamente al
--    plan de mantenimiento». Hasta ahora el plan seguía marcado como activo y solo dejaba de contar (baja heredada, #173).
--    · Al volver a dar de alta el centro, vuelven SOLO los planes que se dieron de baja con él; los que ya estaban de baja, no.
--    · `planes.baja_por_centro` guarda esa diferencia. Cada cambio queda como cualquier otro del plan (`dato_editar`, con `por`): sale
--      en su historial y una recarga de datos no lo pisa.
--    · Los trabajos abiertos y las visitas no se tocan: se terminan o se anulan como siempre (con la baja heredada ya era así).
--    · Los planes activos de centros que ya están de baja se ponen al día aquí, con la fecha de baja de su centro.
-- 2. «Reclama» se quita sola al cerrar un mantenimiento o una reparación del plan con resultado REALIZADO. Literal: «esta realizado, se puede
--    eliminar automaticamente que ha reclamado ?» y «arregla estas dos cosas en el programa».
--    · Solo si el trabajo se registró DESPUÉS de poner la marca y su fecha no es anterior: una reclamación posterior a la visita no se borra
--      porque la oficina cierre ese trabajo más tarde.
--    · Un trabajo anulado, parcial o sin resultado no la quita. La reclamación que viene de un aviso abierto no es esta marca: sigue hasta
--      que se cierra el aviso.
--    · Los planes con la marca que ya cumplen la regla se ponen al día aquí. También como `dato_editar`, con el trabajo.
-- 3. En los precios del plan se puede escribir una nota sin pactar un precio. Literal: «haz que pueda escribir nota».
--    · `plan_precios.precio_centimos` admite vacío si hay nota. Una nota sola no es un precio: vale la tarifa, como si no hubiera pactado.
--    · Quitar el precio sin mandar la nota quita las dos cosas, como hasta ahora.
--
-- NO cambia: la baja de un cliente (sus planes dejan de contar, como hasta ahora), el cálculo de vencimientos ni ningún permiso.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261228110000_baja_centro_y_reclama.sql.

-- ---------------------------------------------------------------------------
-- 1. El plan sigue a su centro
-- ---------------------------------------------------------------------------
alter table public.planes add column baja_por_centro boolean not null default false,
  add constraint planes_baja_por_centro check (not (activo and baja_por_centro));
comment on column public.planes.baja_por_centro is
  'El plan se dio de baja al dar de baja su centro: vuelve solo si el centro vuelve. Falso si lo dio de baja una persona.';

-- Quien da de alta un plan a mano quita la marca.
create function public.fn_plan_alta_quita_marca()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.baja_por_centro := false;
  return new;
end $$;
revoke all on function public.fn_plan_alta_quita_marca() from public, anon, authenticated;
create trigger planes_alta_quita_marca before update of activo on public.planes
  for each row when (new.activo) execute function public.fn_plan_alta_quita_marca();

create function public.fn_centro_baja_planes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_plan text;
  v_autor uuid := coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid, auth.uid());
begin
  for v_plan in
    update public.planes p set activo = new.activo, baja_por_centro = not new.activo
     where p.centro_id = new.id and case when new.activo then p.baja_por_centro else p.activo end
    returning p.id
  loop
    perform public.fn_evento_registrar(gen_random_uuid(), 'dato_editar', 'planes', v_plan,
      jsonb_build_object('campos', jsonb_build_object('activo', jsonb_build_object('antes', not new.activo, 'despues', new.activo)),
                         'por', 'CENTRO', 'centro_id', new.id), 'SISTEMA', v_autor);
  end loop;
  return null;
end $$;
comment on function public.fn_centro_baja_planes() is
  'Al dar de baja un centro, da de baja sus planes activos; al darlo de alta, devuelve los que se dieron de baja con él.';
revoke all on function public.fn_centro_baja_planes() from public, anon, authenticated;
create trigger centros_baja_planes after update of activo on public.centros
  for each row when (old.activo is distinct from new.activo) execute function public.fn_centro_baja_planes();

-- ---------------------------------------------------------------------------
-- 2. «Reclama» se quita al atender el plan
-- ---------------------------------------------------------------------------
-- Interna. Quita la marca del plan de ese trabajo si el trabajo la atiende. Devuelve si la ha quitado.
create function public.fn_plan_reclama_atender(p_trabajo_id bigint, p_autor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_plan text; v_marcada timestamptz;
begin
  select p.id into v_plan from public.trabajos t join public.planes p on p.id = t.plan_id
   where t.id = p_trabajo_id and t.estado = 'CERRADO' and t.tipo in ('MANTENIMIENTO', 'REPARACION') and p.reclama for update of p;
  if not found then return false; end if;
  -- Cuándo se marcó. Sin evento (venía de la carga inicial): antes que cualquier trabajo de la app.
  select max(e.registrado_en) into v_marcada from public.eventos e
   where e.tabla = 'planes' and e.registro_id = v_plan and e.tipo = 'dato_editar' and e.datos -> 'campos' -> 'reclama' -> 'despues' = 'true';
  if not exists (select 1 from public.servicios s
                  where s.trabajo_id = p_trabajo_id and s.resultado = 'REALIZADO' and not s.anulado
                    and (v_marcada is null
                         or (s.creado_en > v_marcada and s.fecha >= (v_marcada at time zone 'Europe/Madrid')::date))) then
    return false;
  end if;
  update public.planes set reclama = false where id = v_plan;
  perform public.fn_evento_registrar(gen_random_uuid(), 'dato_editar', 'planes', v_plan,
    jsonb_build_object('campos', '{"reclama": {"antes": true, "despues": false}}'::jsonb, 'por', 'TRABAJO', 'trabajo_id', p_trabajo_id, 'marcada_en', v_marcada), 'SISTEMA', p_autor);
  return true;
end $$;
comment on function public.fn_plan_reclama_atender(bigint, uuid) is
  'Interna: al cerrar un mantenimiento o una reparación REALIZADO posterior a la marca, quita «Reclama» del plan y lo anota.';
revoke all on function public.fn_plan_reclama_atender(bigint, uuid) from public, anon, authenticated;

create function public.fn_trabajo_cerrado_reclama()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.fn_plan_reclama_atender(new.id, new.cerrado_por);
  return null;
end $$;
revoke all on function public.fn_trabajo_cerrado_reclama() from public, anon, authenticated;
create trigger trabajos_cerrado_reclama after update of estado on public.trabajos
  for each row when (new.estado = 'CERRADO' and old.estado is distinct from new.estado and new.plan_id is not null)
  execute function public.fn_trabajo_cerrado_reclama();

-- ---------------------------------------------------------------------------
-- 3. Nota sin precio pactado
-- ---------------------------------------------------------------------------
alter table public.plan_precios alter column precio_centimos drop not null,
  drop constraint if exists plan_precios_precio_vigente,   -- la que deja la vuelta atrás
  add constraint plan_precios_algo check (precio_centimos is not null or nota is not null);
comment on column public.plan_precios.precio_centimos is 'Vacío: solo hay una nota y vale la tarifa.';

-- fn_plan_precios_guardar: tres cambios sobre la definición vigente. Se para si alguno no se encuentra una sola vez.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_plan_precios_guardar(uuid,jsonb,uuid,text)'::regprocedure);
  c record;
begin
  for c in select * from (values
    ('else a.nota end;', 'when v_precio is null and a.precio_centimos is not null then null else a.nota end;'),
    ('and (v_precio is null or v_nota is not distinct from a.nota) then continue;', 'and v_nota is not distinct from a.nota then continue;'),
    ('if v_precio is not null then', 'if v_precio is not null or v_nota is not null then')) z(antes, despues)
  loop
    if length(v_def) - length(replace(v_def, c.antes, '')) <> length(c.antes) then
      raise exception 'fn_plan_precios_guardar cambió: no se encuentra una sola vez «%»', c.antes;
    end if;
    v_def := replace(v_def, c.antes, c.despues);
  end loop;
  execute v_def;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Lo que ya está así
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select p.id, c.id as centro_id, c.baja_en from public.planes p join public.centros c on c.id = p.centro_id where p.activo and not c.activo loop
    update public.planes set activo = false, baja_por_centro = true where id = r.id;
    update public.planes set baja_en = coalesce(r.baja_en, baja_en) where id = r.id;   -- la fecha, la de su centro
    perform public.fn_evento_registrar(gen_random_uuid(), 'dato_editar', 'planes', r.id,
      jsonb_build_object('campos', '{"activo": {"antes": true, "despues": false}}'::jsonb, 'por', 'CENTRO', 'centro_id', r.centro_id, 'puesta_al_dia', true), 'SISTEMA', null);
  end loop;
  for r in select t.id from public.trabajos t join public.planes p on p.id = t.plan_id where p.reclama and t.estado = 'CERRADO' order by t.id loop
    perform public.fn_plan_reclama_atender(r.id, null);
  end loop;
end $$;
