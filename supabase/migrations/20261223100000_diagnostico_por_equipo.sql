-- SAT-KO · Diagnóstico por equipo (encargo 3 de la implantación del móvil V1.2; diseño validado por administración el
-- 23/12/2026 a las 11:09).
--
-- Decisión de administración (23/12): el presupuesto se hace en la oficina. En el móvil basta con el diagnóstico; la oficina,
-- con el detalle del diagnóstico, elabora el presupuesto valorado. Este cambio NO crea presupuestos ni importes.
--
-- Qué añade:
--   1. `trabajo_diagnosticos`: el diagnóstico de cada equipo (fila de `trabajo_equipos`) de un trabajo de Reparación (REP) o
--      Diagnóstico (DIA): qué le pasa, causa, qué haría falta (piezas y trabajo) y horas estimadas, con autor y fecha.
--      Corregirlo no borra nada: el nuevo sustituye al anterior (que queda con `sustituido_en/por`) y lo enlaza (`sustituye_a`).
--      Las fotos NO van aquí: se usan las fotos de siempre de la fila (`fotos`, tabla `trabajo_equipos`, fn_foto_registrar).
--   2. `fn_trabajo_equipo_diagnosticar(p_clave, …)`: única vía de escritura. Idempotente por clave (misma clave y mismos datos
--      devuelven el mismo diagnóstico; misma clave con otros datos, error). La usan la oficina (llamada directa) y el móvil
--      (cola sin conexión: operación `trabajo_equipo_diagnosticar` de fn_movil_enviar).
--   3. fn_movil_trabajo y fn_movil_ejecutar: la operación nueva entra en la cola, con su trabajo resuelto por la fila (así,
--      si la oficina cierra o rectifica el trabajo mientras el móvil estaba sin red, queda en conflicto y decide la oficina).
--      No se copian enteras: se añade UNA rama a la definición vigente en la base (ver sección 3), para no pisar otros PR.
--      En fn_movil_trabajo la rama es propia y solo resuelve el trabajo si quien envía tiene acceso a él.
--
-- Estado visible: un equipo con diagnóstico vigente es «Diagnosticado · presupuesto en oficina». Se deduce de la tabla; no
-- cambia `trabajo_equipos.situacion` (el equipo sigue en el taller, en su situación de siempre) ni cierra el trabajo.
--
-- Permisos (coherentes con las piezas cambiadas, 20261220230000, y con el resto de las operaciones del técnico):
--   · escriben, solo por la función y solo en trabajos ABIERTOS: oficina y administración en cualquiera; el técnico en los
--     suyos (asignados a él o sin asignar: fn_trabajo_piezas_acceso, la misma regla que fn_trabajo_es_mio);
--   · leen: oficina y administración, todo; el técnico, los de sus trabajos (fn_trabajo_es_mio). Sin escritura directa.
--   NO es un permiso nuevo sobre datos que existían: es una tabla nueva con la misma regla que ya tienen sus trabajos.
--   · a quien no tiene acceso se le da SIEMPRE la misma negativa («Ese equipo no está en tus trabajos»), antes de mirar si la
--     fila existe o está anulada, tanto en la función como por la cola del móvil (sin número de trabajo y sin conflicto).
--     Que la fila está anulada solo se le dice a quien sí tiene acceso al trabajo.
--
-- Decisión pendiente de administración (se deja la opción conservadora): diagnosticar NO cierra el trabajo DIA ni el REP.
-- El trabajo sigue abierto hasta que la oficina decida (terminar el diagnóstico, pasar a reparación…).
--
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261223100000_diagnostico_por_equipo.sql.

-- ---------------------------------------------------------------------------
-- 1. Diagnósticos
-- ---------------------------------------------------------------------------
create table public.trabajo_diagnosticos (
  id                 bigint generated always as identity primary key,
  trabajo_id         bigint not null references public.trabajos (id),
  trabajo_equipo_id  bigint not null references public.trabajo_equipos (id),
  averia             text not null check (btrim(averia) <> '' and length(averia) <= 4000),   -- qué le pasa al equipo
  causa              text check (causa is null or (btrim(causa) <> '' and length(causa) <= 4000)),
  necesita           text check (necesita is null or (btrim(necesita) <> '' and length(necesita) <= 4000)),  -- piezas y trabajo
  horas_estimadas    numeric(5,2) check (horas_estimadas is null or horas_estimadas between 0 and 999),
  autor              uuid not null references public.usuarios (id),
  diagnosticado_en   timestamptz not null default now(),   -- hora en que se hizo (la del móvil si llegó por la cola)
  registrado_en      timestamptz not null default now(),   -- hora en que llegó al servidor
  origen             text not null default 'OFICINA' check (origen in ('MOVIL', 'OFICINA')),
  sustituye_a        bigint references public.trabajo_diagnosticos (id),
  sustituido_en      timestamptz,
  sustituido_por     uuid references public.usuarios (id),
  constraint trabajo_diagnosticos_sustitucion check ((sustituido_en is null) = (sustituido_por is null))
);
comment on table public.trabajo_diagnosticos is
  'Diagnóstico de cada equipo de un trabajo REP o DIA (avería, causa, qué haría falta, horas). La oficina lo usa para el presupuesto. Nada se borra: un diagnóstico nuevo sustituye al anterior.';
comment on column public.trabajo_diagnosticos.necesita is 'Qué haría falta: piezas y trabajo necesarios (texto del técnico, sin precios).';
comment on column public.trabajo_diagnosticos.horas_estimadas is 'Tiempo de trabajo estimado, en horas (vacío: sin estimar).';
create unique index trabajo_diagnosticos_vigente on public.trabajo_diagnosticos (trabajo_equipo_id) where sustituido_en is null;
create index trabajo_diagnosticos_trabajo_idx on public.trabajo_diagnosticos (trabajo_id);
create index trabajo_diagnosticos_autor_idx on public.trabajo_diagnosticos (autor);
create index trabajo_diagnosticos_sustituye_idx on public.trabajo_diagnosticos (sustituye_a);
create index trabajo_diagnosticos_sustituido_por_idx on public.trabajo_diagnosticos (sustituido_por);

alter table public.trabajo_diagnosticos enable row level security;
revoke all on public.trabajo_diagnosticos from public, anon, authenticated;
grant select on public.trabajo_diagnosticos to authenticated;
create policy oficina_lee on public.trabajo_diagnosticos for select to authenticated using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.trabajo_diagnosticos for select to authenticated using (public.fn_trabajo_es_mio(trabajo_id));
-- Sin políticas de escritura: solo fn_trabajo_equipo_diagnosticar escribe.

-- Autor: el de la sesión; al aplicar una anotación en conflicto, el técnico que la anotó (komto.autor_aplicado), como en el
-- resto de tablas con autoría. No cambia después.
create trigger sellar_autor before insert on public.trabajo_diagnosticos
  for each row execute function public.fn_sellar_autor('autor');
create trigger autoria_inmutable before update on public.trabajo_diagnosticos
  for each row execute function public.fn_autoria_inmutable('autor');

-- ---------------------------------------------------------------------------
-- 2. Registrar (o corregir) el diagnóstico de un equipo
-- ---------------------------------------------------------------------------
create function public.fn_trabajo_equipo_diagnosticar(
  p_clave uuid, p_trabajo_equipo_id bigint, p_averia text, p_causa text default null, p_necesita text default null,
  p_horas numeric default null, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; te public.trabajo_equipos; t public.trabajos; v_anterior public.trabajo_diagnosticos;
  v_id bigint; v_averia text := nullif(btrim(p_averia), ''); v_causa text := nullif(btrim(p_causa), '');
  v_necesita text := nullif(btrim(p_necesita), '');
  v_huella text;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  -- Reintentos simultáneos con la misma clave: de uno en uno (el mismo cerrojo que fn_movil_enviar, reentrante).
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_huella := md5(jsonb_build_array('trabajo_equipo_diagnosticar', p_trabajo_equipo_id, v_averia, v_causa, v_necesita, p_horas)::text);
  v_prev := public.fn_dato_reintento(p_clave, 'trabajo_equipo_diagnosticar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;

  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.autor is null or v_quien.rol is null then raise exception 'Hay que entrar con una cuenta'; end if;
  if v_averia is null then raise exception 'Escribe qué le pasa al equipo'; end if;
  if length(v_averia) > 4000 or length(coalesce(v_causa, '')) > 4000 or length(coalesce(v_necesita, '')) > 4000 then
    raise exception 'El texto es demasiado largo (4000 caracteres como máximo por apartado)';
  end if;
  if p_horas is not null and (p_horas < 0 or p_horas > 999 or p_horas <> round(p_horas, 2)) then
    raise exception 'Las horas estimadas tienen que estar entre 0 y 999 (con dos decimales como mucho)';
  end if;
  if p_origen is null or p_origen not in ('MOVIL', 'OFICINA') then raise exception 'Origen desconocido'; end if;

  -- Permiso ANTES de decir nada de la fila: a quien no tiene acceso, la misma negativa exista o no, esté anulada o vigente
  -- (no se revela si la fila existe ni su estado). La anulación solo se cuenta a quien sí tiene acceso al trabajo.
  select * into te from public.trabajo_equipos where id = p_trabajo_equipo_id;
  if found then select * into t from public.trabajos where id = te.trabajo_id for update; end if;
  if te.id is null or t.id is null or not public.fn_trabajo_piezas_acceso(v_quien.autor, v_quien.rol, t) then
    raise exception 'Ese equipo no está en tus trabajos';
  end if;
  -- Releída con el trabajo ya bloqueado (la anulación pudo llegar entre la primera lectura y el cerrojo).
  select * into te from public.trabajo_equipos where id = p_trabajo_equipo_id;
  if te.anulado then raise exception 'Ese equipo no está en el trabajo'; end if;
  if t.estado <> 'ABIERTO' then raise exception 'Solo se diagnostica en trabajos abiertos'; end if;
  if t.tipo not in ('REPARACION', 'DIA') then
    raise exception 'El diagnóstico es de los trabajos de reparación y de diagnóstico';
  end if;

  -- Corregir = sustituir (nada se borra). Con el trabajo bloqueado, no hay dos vigentes a la vez.
  select * into v_anterior from public.trabajo_diagnosticos
   where trabajo_equipo_id = te.id and sustituido_en is null for update;
  if found then
    update public.trabajo_diagnosticos set sustituido_en = now(), sustituido_por = v_quien.autor
     where id = v_anterior.id and sustituido_en is null;
  end if;
  insert into public.trabajo_diagnosticos (trabajo_id, trabajo_equipo_id, averia, causa, necesita, horas_estimadas, autor,
                                           diagnosticado_en, origen, sustituye_a)
  values (t.id, te.id, v_averia, v_causa, v_necesita, p_horas, v_quien.autor,
          coalesce(nullif(current_setting('komto.hecho_en', true), '')::timestamptz, now()), p_origen, v_anterior.id)
  returning id into v_id;

  perform public.fn_evento_registrar(p_clave, 'trabajo_equipo_diagnosticar', 'trabajo_diagnosticos', v_id::text,
    jsonb_build_object('trabajo_id', t.id, 'trabajo_equipo_id', te.id, 'equipo_id', te.equipo_id,
                       'horas_estimadas', p_horas, 'sustituye_a', v_anterior.id, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end $$;
comment on function public.fn_trabajo_equipo_diagnosticar(uuid, bigint, text, text, text, numeric, uuid, text) is
  'Registra (o corrige, sustituyendo) el diagnóstico de un equipo de un trabajo REP o DIA abierto. Idempotente por clave. No crea presupuestos ni cierra el trabajo.';
revoke all on function public.fn_trabajo_equipo_diagnosticar(uuid, bigint, text, text, text, numeric, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_equipo_diagnosticar(uuid, bigint, text, text, text, numeric, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Cola del móvil: la operación nueva
-- ---------------------------------------------------------------------------
-- Se AÑADE una línea a la definición VIGENTE de cada función (la que haya en la base al aplicar), sin copiarlas enteras: así
-- no se pisan los cambios de otros PR abiertos que también las redefinen (p. ej. la entrega por mensajería). Mismo
-- procedimiento que 20261203190000 con fn_dato_columnas. Si el punto de anclaje no está, se para (no se aplica a ciegas).
-- create or replace conserva modo (SECURITY INVOKER), search_path vacío y permisos de las dos funciones.
-- fn_movil_trabajo: rama PROPIA (no se suma a las de fila) que solo resuelve el trabajo si quien envía tiene acceso a él
-- (oficina y administración, en cualquiera; el técnico, en los suyos o sin asignar: la regla de fn_trabajo_piezas_acceso).
-- Si no, devuelve null y la negativa la da fn_trabajo_equipo_diagnosticar, la misma para una fila ajena vigente, anulada o
-- inexistente: la cola no revela con «El trabajo N no es tuyo» ni con un conflicto que la fila existe ni su estado.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_trabajo(text,jsonb)'::regprocedure);
  v_ancla text := $a$    when 'rectificar' then$a$;
  v_rama text := $a$    when 'trabajo_equipo_diagnosticar' then
      select te.trabajo_id into v_destino from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id
       where te.id = (p_args ->> 'trabajo_equipo_id')::bigint
         and (auth.uid() is null or public.fn_mi_rol() in ('administracion', 'oficina')
              or (public.fn_mi_rol() = 'tecnico' and (t.tecnico_id is null or t.tecnico_id = auth.uid())));
$a$;
begin
  if position('trabajo_equipo_diagnosticar' in v_def) > 0 then
    raise exception 'fn_movil_trabajo ya conoce trabajo_equipo_diagnosticar: revisa el orden de las migraciones';
  end if;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception 'fn_movil_trabajo cambió: no se encuentra una sola vez la rama de «rectificar»';
  end if;
  execute replace(v_def, v_ancla, v_rama || v_ancla);
end;
$$;

do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_ancla text := E'\n    else raise exception ''Operación del móvil desconocida';
begin
  if position('trabajo_equipo_diagnosticar' in v_def) > 0 then
    raise exception 'fn_movil_ejecutar ya conoce trabajo_equipo_diagnosticar: revisa el orden de las migraciones';
  end if;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception 'fn_movil_ejecutar cambió: no se encuentra una sola vez el final de la lista de operaciones';
  end if;
  execute replace(v_def, v_ancla, E'\n    when ''trabajo_equipo_diagnosticar'' then return to_jsonb(public.fn_trabajo_equipo_diagnosticar(p_clave,(a->>''trabajo_equipo_id'')::bigint,a->>''averia'',a->>''causa'',a->>''necesita'',(a->>''horas_estimadas'')::numeric,p_autor,p_origen));' || v_ancla);
end;
$$;
