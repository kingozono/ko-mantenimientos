-- SAT-KO · Calendario laboral: los días que no se trabaja, de toda la empresa o de una persona.
--
-- Encargo de administración (29/12/2026, 14:18): «carga el calendario anual [del técnico] en la app, para saber y estimar cuando podremos
-- entregar los equipos que se recojan hoy». Decisiones del 16/12/2026 (preguntas 111 a 114):
--   · Guarda SOLO si se trabaja o no. De una persona no se guarda el motivo: una baja es un dato de salud y aquí no entra.
--   · Los festivos se ponen una vez para toda la empresa; encima, los días de cada persona.
--   · Lo cambia solo administración. Oficina lo ve para planificar. Cada persona ve los festivos y sus propios días, no los de otros.
--
-- Qué añade:
--   1. `dias_no_laborables`: de una fecha a otra, para toda la empresa (`persona` vacía, con su nombre) o para una persona (sin texto).
--   2. `fn_calendario_anadir`: añade varios de una vez. Repetir uno que ya está no lo duplica.
--   3. `fn_calendario_quitar`: lo quita sin borrarlo (queda quién y cuándo).
-- Los sábados y domingos no se guardan: ya se sabe que no se trabaja.
--
-- NO cambia nada de lo que hay: ni salidas, ni planes, ni fechas, ni el registro de jornada. La app avisa; no bloquea ni mueve nada.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Los días reales se cargan después de aplicarla, nunca desde el repositorio (es público).
-- Vuelta atrás: supabase/vueltas/vuelta_20261229150000_calendario_laboral.sql.

create table public.dias_no_laborables (
  id           bigint generated always as identity primary key,
  persona      uuid references public.usuarios (id),
  desde        date not null,
  hasta        date not null,
  nombre       text check (nombre = btrim(nombre) and length(nombre) between 1 and 80),
  creado_en    timestamptz not null default now(),
  creado_por   uuid not null references public.usuarios (id),
  quitado_en   timestamptz,
  quitado_por  uuid references public.usuarios (id),
  constraint dias_no_laborables_fechas check (hasta >= desde and hasta - desde <= 366 and desde >= date '2020-01-01' and hasta <= date '2099-12-31'),
  -- De la empresa, con nombre («Reyes»). De una persona, nunca: no se guarda el motivo.
  constraint dias_no_laborables_nombre check ((persona is null) = (nombre is not null)),
  constraint dias_no_laborables_quitado check ((quitado_en is null) = (quitado_por is null))
);
comment on table public.dias_no_laborables is
  'Días que no se trabaja: de toda la empresa (persona vacía, con nombre) o de una persona (sin motivo, a propósito). Nada se borra: se quita. Solo se escribe con fn_calendario_anadir y fn_calendario_quitar.';
create unique index dias_no_laborables_vigente_idx on public.dias_no_laborables (persona, desde, hasta) nulls not distinct where quitado_en is null;
create index dias_no_laborables_creado_por_idx on public.dias_no_laborables (creado_por);
create index dias_no_laborables_quitado_por_idx on public.dias_no_laborables (quitado_por);

alter table public.dias_no_laborables enable row level security;
revoke all on public.dias_no_laborables from public, anon, authenticated;
grant select on public.dias_no_laborables to authenticated;
create policy dias_no_laborables_lectura on public.dias_no_laborables for select to authenticated
  using ((select public.fn_es_oficina()) or ((select public.fn_mi_rol()) is not null and (persona is null or persona = (select auth.uid()))));

-- p_dias: [{persona: uuid o null, desde, hasta, nombre}]. Devuelve cuántos ha añadido (los que ya estaban no se repiten).
create function public.fn_calendario_anadir(p_clave uuid, p_dias jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; d jsonb; v_persona uuid; v_desde date; v_hasta date; v_nombre text; v_id bigint; v_ids bigint[] := '{}';
  v_huella text := md5(jsonb_build_array('calendario_anadir', p_dias)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'calendario_anadir', v_huella);
  if v_prev is not null then return v_prev::integer; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia el calendario laboral'; end if;
  if jsonb_typeof(p_dias) is distinct from 'array' or jsonb_array_length(p_dias) not between 1 and 400 then
    raise exception 'Faltan los días que añadir (400 como mucho de una vez)';
  end if;
  for d in select x from jsonb_array_elements(p_dias) x loop
    if jsonb_typeof(d) is distinct from 'object' or exists (select 1 from jsonb_object_keys(d) k where k not in ('persona', 'desde', 'hasta', 'nombre')) then
      raise exception 'Un día trae campos desconocidos';
    end if;
    if coalesce(d ->> 'desde', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(d ->> 'hasta', d ->> 'desde') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Falta la fecha de un día, o no es una fecha';
    end if;
    v_desde := (d ->> 'desde')::date;
    v_hasta := coalesce(d ->> 'hasta', d ->> 'desde')::date;
    v_persona := (d ->> 'persona')::uuid;
    v_nombre := nullif(btrim(regexp_replace(coalesce(d ->> 'nombre', ''), '\s+', ' ', 'g')), '');
    if v_hasta < v_desde then raise exception 'El último día (%) es anterior al primero (%)', to_char(v_hasta, 'DD/MM/YYYY'), to_char(v_desde, 'DD/MM/YYYY'); end if;
    if v_hasta - v_desde > 366 then raise exception 'Son demasiados días seguidos: un año como mucho'; end if;
    if v_persona is null and v_nombre is null then raise exception 'Un día de toda la empresa necesita un nombre'; end if;
    if length(v_nombre) > 80 then raise exception 'El nombre es demasiado largo (80 letras como mucho)'; end if;
    if v_persona is not null and v_nombre is not null then raise exception 'De una persona no se guarda el motivo: solo los días'; end if;
    if v_persona is not null and not exists (select 1 from public.usuarios u where u.id = v_persona) then raise exception 'Esa persona no existe'; end if;
    insert into public.dias_no_laborables (persona, desde, hasta, nombre, creado_por)
    values (v_persona, v_desde, v_hasta, v_nombre, v_quien.autor)
    on conflict (persona, desde, hasta) where quitado_en is null do nothing returning id into v_id;
    if v_id is not null then v_ids := v_ids || v_id; end if;
    v_id := null;
  end loop;
  perform public.fn_evento_registrar(p_clave, 'calendario_anadir', 'dias_no_laborables', cardinality(v_ids)::text,
    jsonb_build_object('ids', to_jsonb(v_ids), 'peticion', v_huella), p_origen, v_quien.autor);
  return cardinality(v_ids);
end $$;
comment on function public.fn_calendario_anadir(uuid, jsonb, uuid, text) is 'Añade días que no se trabaja, de la empresa o de una persona. Solo administración. No repite los que ya están.';

create function public.fn_calendario_quitar(p_clave uuid, p_id bigint, p_autor uuid default null, p_origen text default 'OFICINA')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; v_huella text := md5(jsonb_build_array('calendario_quitar', p_id)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'calendario_quitar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then raise exception 'Solo administración cambia el calendario laboral'; end if;
  update public.dias_no_laborables set quitado_en = now(), quitado_por = v_quien.autor where id = p_id and quitado_en is null;
  if not found then raise exception 'Ese día ya no está en el calendario: actualiza la pantalla'; end if;
  perform public.fn_evento_registrar(p_clave, 'calendario_quitar', 'dias_no_laborables', p_id::text,
    jsonb_build_object('peticion', v_huella), p_origen, v_quien.autor);
  return p_id;
end $$;
comment on function public.fn_calendario_quitar(uuid, bigint, uuid, text) is 'Quita unos días del calendario laboral, sin borrarlos. Solo administración.';

revoke all on function public.fn_calendario_anadir(uuid, jsonb, uuid, text), public.fn_calendario_quitar(uuid, bigint, uuid, text) from public, anon;
grant execute on function public.fn_calendario_anadir(uuid, jsonb, uuid, text), public.fn_calendario_quitar(uuid, bigint, uuid, text) to authenticated;
