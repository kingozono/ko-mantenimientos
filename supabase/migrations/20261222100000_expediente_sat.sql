-- SAT-KO · Expediente SAT · FASE 1 (solo base de datos; sin pantallas). Encargo del Director del 22/12/2026.
--
-- Qué es: el EXPEDIENTE SAT agrupa todo lo que pasa con una avería o reclamación de un cliente en un centro, desde que
-- entra (llamada, aviso) hasta que se cierra: síntoma, urgencia, equipos afectados, causa, quién paga y los trabajos
-- (INC, DIA, REP, PRE, MTP…) que se abren para resolverla. Los trabajos siguen siendo lo que son hoy (T-nnnnn); el
-- expediente es una carpeta por encima que los enlaza (columna opcional `trabajos.expediente_id`).
--
-- Qué añade (nada destructivo; no cambia ninguna tabla, función, vista ni política existente salvo la columna nueva
-- y un disparador nuevo en `trabajos`):
--   1. `expedientes_sat`: código legible E-nnnnn, cliente, centro, aviso de origen (opcional), síntoma, urgencia,
--      causa (opcional), quién paga, estado, reclamación (trabajo anterior que se reclama, opcional), fechas y autor.
--   2. `expediente_equipos`: equipos afectados. Identificados (equipo_id) o en bloque sin identificar (descripción +
--      cantidad). Nunca se borran: se anulan con autor, fecha y motivo.
--   3. `trabajos.expediente_id` (opcional). Solo se cambia con las funciones de esta migración: el disparador
--      `trabajos_expediente_guarda` rechaza cambiarlo por escritura directa (la oficina conserva su política
--      «oficina_cambia» sobre `trabajos` para todo lo demás) y vigila que un trabajo enlazado no cambie de centro.
--      El disparador diferido `trabajos_expediente_cerrado` impide que un expediente CERRADO quede con un trabajo
--      ABIERTO, venga de donde venga la reapertura (escritura directa de la oficina o cualquier función): primero
--      Administración reabre el expediente. Se comprueba al confirmar la transacción, así que la reapertura
--      momentánea de fn_conflicto_resolver (reabre, aplica la anotación y vuelve a cerrar) sigue funcionando.
--   4. Funciones de negocio (patrón de siempre: clave de operación con `fn_dato_reintento`, `fn_autor_rol`, evento con
--      `fn_evento_registrar`, security definer, search_path vacío, revoke a public/anon y grant a authenticated).
--      Cada una toma, ANTES de leer el reintento, el cerrojo de transacción por clave de 20261215130000
--      (pg_advisory_xact_lock(hashtextextended('sat-ko:' || clave, 0))): dos peticiones simultáneas con la misma clave
--      se atienden de una en una y la segunda recibe el mismo expediente (o el rechazo si trae otros datos), nunca un
--      error de unicidad de eventos.clave_operacion. fn_dato_reintento no se toca (ya está en producción):
--        fn_expediente_crear, fn_expediente_desde_aviso, fn_expediente_clasificar, fn_expediente_estado,
--        fn_expediente_enlazar_trabajo, fn_expediente_desenlazar_trabajo, fn_expediente_equipo_anadir,
--        fn_expediente_equipo_quitar, fn_expediente_causa. Oficina y Administración, todas. El TÉCNICO (decisión de administración del
--        22/12/2026) también CREA expedientes (fn_expediente_crear y fn_expediente_desde_aviso), con las reglas que
--        tiene hoy para abrir trabajos: cualquier centro (los ve todos, como en fn_trabajo_abrir), sin «quién paga» ni
--        urgencia («quién paga» queda PENDIENTE_VALORAR y la urgencia NORMAL: son de la oficina, igual que la urgencia
--        de los trabajos en #540), la reclamación solo de un trabajo que él ve (suyo o sin asignar) y, desde
--        un aviso, solo si ve el aviso (su trabajo es suyo o está sin asignar). Además puede AÑADIR equipos a un
--        expediente que abrió él mientras siga ABIERTO o EN_CURSO (el técnico en el centro es quien ve qué equipos
--        fallan; es dato de entrada, como el síntoma). La CAUSA (decisión de administración del 22/12/2026, 14:16) la
--        puede anotar el técnico al crear y después, con fn_expediente_causa, en un expediente que abrió él mientras
--        siga ABIERTO o EN_CURSO. Lo demás (clasificar quién paga y urgencia, estados, anular, cerrar, enlazar o
--        desenlazar trabajos y quitar equipos) sigue siendo solo de Oficina y Administración.
--        Anular: Oficina y Administración, siempre con motivo. Reabrir un expediente CERRADO: solo Administración
--        (igual que D15 con los partes).
--   5. Lectura (RLS): Oficina y Administración, todo. Técnico: los expedientes que abrió él y los que tienen algún
--      trabajo suyo o sin asignar (mismo criterio que `fn_trabajo_es_mio`), y sus equipos. Nadie escribe directamente en las tablas nuevas.
--
-- Estados: ABIERTO → EN_CURSO → RESUELTO → CERRADO; ANULADO desde cualquiera salvo CERRADO.
--   · Enlazar el primer trabajo pasa un ABIERTO a EN_CURSO solo.
--   · RESUELTO → EN_CURSO (reabrir): Oficina y Administración. CERRADO → EN_CURSO: solo Administración, motivo obligatorio.
--   · CERRADO exige venir de RESUELTO, «quién paga» decidido (no PENDIENTE_VALORAR) y ningún trabajo enlazado ABIERTO.
--   · ANULADO exige motivo y que no quede ningún trabajo enlazado (se desenlazan antes, con motivo).
--   · CERRADO y ANULADO no admiten cambios (clasificar, equipos, enlaces) hasta reabrir; ANULADO es definitivo.
--   · Un trabajo enlazado a un expediente CERRADO no vuelve a ABIERTO hasta que Administración reabra el expediente.
-- Técnico: en lo que no es suyo recibe siempre la misma negativa («No puedes modificar este expediente»), exista o no
-- el expediente y esté como esté: la autorización se comprueba antes que el estado y no revela nada de lo ajeno.
-- Quién paga: PENDIENTE_VALORAR (por defecto) · FACTURABLE · CONTRATO_SAT · GARANTIA · CORTESIA.
-- Causa (opcional): DESGASTE · DANO_MAL_USO · INTERVENCION_ANTERIOR · FABRICACION · INDETERMINADA.
-- Urgencia: URGENTE · ALTA · NORMAL (los mismos tres niveles que #540; cuando la urgencia de los trabajos esté en main,
-- se puede pasar a clave ajena de su catálogo).
--
-- No toca fn_trabajo_abrir, fn_aviso_registrar ni ninguna pantalla: abrir un trabajo dentro de un expediente se hace en
-- dos pasos (abrir el trabajo y enlazarlo). Integrar NO aplica nada: aplicarla en producción requiere el «aprobado»
-- expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261222100000_expediente_sat.sql.
-- Repositorio público: sin datos.

-- ---------------------------------------------------------------------------
-- 1. Expedientes
-- ---------------------------------------------------------------------------
create table public.expedientes_sat (
  id                      bigint generated always as identity primary key,
  codigo                  text generated always as ('E-' || lpad(id::text, greatest(5, length(id::text)), '0')) stored unique,
  cliente_id              bigint not null references public.clientes (id),
  centro_id               bigint not null references public.centros (id),
  aviso_id                bigint references public.avisos (id),
  sintoma                 text not null check (btrim(sintoma) <> ''),
  urgencia                text not null default 'NORMAL' check (urgencia in ('URGENTE', 'ALTA', 'NORMAL')),
  causa                   text check (causa in ('DESGASTE', 'DANO_MAL_USO', 'INTERVENCION_ANTERIOR', 'FABRICACION', 'INDETERMINADA')),
  quien_paga              text not null default 'PENDIENTE_VALORAR'
                          check (quien_paga in ('PENDIENTE_VALORAR', 'FACTURABLE', 'CONTRATO_SAT', 'GARANTIA', 'CORTESIA')),
  estado                  text not null default 'ABIERTO'
                          check (estado in ('ABIERTO', 'EN_CURSO', 'RESUELTO', 'CERRADO', 'ANULADO')),
  reclamacion_trabajo_id  bigint references public.trabajos (id),
  creado_en               timestamptz not null default now(),
  creado_por              uuid references public.usuarios (id),
  resuelto_en             timestamptz,
  cerrado_en              timestamptz,
  cerrado_por             uuid references public.usuarios (id),
  anulado_en              timestamptz,
  anulado_por             uuid references public.usuarios (id),
  anulado_motivo          text,
  constraint expedientes_sat_resuelto_check check ((estado in ('RESUELTO', 'CERRADO')) = (resuelto_en is not null)),
  constraint expedientes_sat_cerrado_check check ((estado = 'CERRADO') = (cerrado_en is not null)),
  constraint expedientes_sat_anulado_check check ((estado = 'ANULADO') = (anulado_en is not null)),
  constraint expedientes_sat_anulado_motivo_check check (estado <> 'ANULADO' or btrim(coalesce(anulado_motivo, '')) <> ''),
  constraint expedientes_sat_cerrar_quien_paga_check check (estado <> 'CERRADO' or quien_paga <> 'PENDIENTE_VALORAR')
);
create index expedientes_sat_cliente_id_idx on public.expedientes_sat (cliente_id);
create index expedientes_sat_centro_id_idx on public.expedientes_sat (centro_id);
create index expedientes_sat_reclamacion_idx on public.expedientes_sat (reclamacion_trabajo_id);
create index expedientes_sat_creado_por_idx on public.expedientes_sat (creado_por);
create index expedientes_sat_cerrado_por_idx on public.expedientes_sat (cerrado_por);
create index expedientes_sat_anulado_por_idx on public.expedientes_sat (anulado_por);
create index expedientes_sat_vivos_idx on public.expedientes_sat (estado) where estado in ('ABIERTO', 'EN_CURSO', 'RESUELTO');
-- Un aviso da como mucho UN expediente vigente (uno anulado no cuenta: se puede volver a crear).
create unique index expedientes_sat_aviso_idx on public.expedientes_sat (aviso_id) where aviso_id is not null and estado <> 'ANULADO';
comment on table public.expedientes_sat is
  'Expediente SAT (fase 1, 22/12/2026): una avería o reclamación de un cliente en un centro, con sus equipos, causa, quién paga y los trabajos enlazados.';
comment on column public.expedientes_sat.codigo is 'Código legible E-nnnnn, sale del id (no se renumera).';
comment on column public.expedientes_sat.reclamacion_trabajo_id is 'Trabajo anterior que el cliente reclama (opcional). Del mismo cliente.';

-- ---------------------------------------------------------------------------
-- 2. Equipos del expediente
-- ---------------------------------------------------------------------------
create table public.expediente_equipos (
  id              bigint generated always as identity primary key,
  expediente_id   bigint not null references public.expedientes_sat (id),
  equipo_id       bigint references public.equipos (id),
  descripcion     text,
  cantidad        integer not null default 1 check (cantidad > 0),
  creado_en       timestamptz not null default now(),
  creado_por      uuid references public.usuarios (id),
  anulado         boolean not null default false,
  anulado_en      timestamptz,
  anulado_por     uuid references public.usuarios (id),
  anulado_motivo  text,
  -- Identificado: un equipo, cantidad 1. Sin identificar: descripción obligatoria y cantidad.
  constraint expediente_equipos_forma_check check (
    (equipo_id is not null and cantidad = 1) or (equipo_id is null and btrim(coalesce(descripcion, '')) <> '')),
  constraint expediente_equipos_anulado_check check (
    anulado = (anulado_en is not null) and (not anulado or btrim(coalesce(anulado_motivo, '')) <> ''))
);
create index expediente_equipos_expediente_idx on public.expediente_equipos (expediente_id);
create index expediente_equipos_equipo_idx on public.expediente_equipos (equipo_id);
create index expediente_equipos_creado_por_idx on public.expediente_equipos (creado_por);
create index expediente_equipos_anulado_por_idx on public.expediente_equipos (anulado_por);
create unique index expediente_equipos_uno_idx on public.expediente_equipos (expediente_id, equipo_id)
  where equipo_id is not null and not anulado;
comment on table public.expediente_equipos is
  'Equipos afectados por un expediente SAT: identificados o en bloque sin identificar. No se borran: se anulan con motivo.';

-- ---------------------------------------------------------------------------
-- 3. Enlace del trabajo con su expediente
-- ---------------------------------------------------------------------------
alter table public.trabajos add column expediente_id bigint references public.expedientes_sat (id);
create index trabajos_expediente_id_idx on public.trabajos (expediente_id);
comment on column public.trabajos.expediente_id is
  'Expediente SAT al que pertenece el trabajo (opcional). Solo lo cambian fn_expediente_enlazar_trabajo y fn_expediente_desenlazar_trabajo.';

-- Guarda: expediente_id solo cambia desde las funciones de enlace (marcan `komto.expediente_enlace` en la transacción,
-- un ajuste que la API no permite fijar). Además, un trabajo enlazado no puede cambiar a otro centro.
create function public.fn_trabajos_expediente_guarda()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_centro bigint;
begin
  if (tg_op = 'INSERT' and new.expediente_id is not null)
     or (tg_op = 'UPDATE' and new.expediente_id is distinct from old.expediente_id) then
    if coalesce(current_setting('komto.expediente_enlace', true), '') <> 'si' then
      raise exception 'El expediente de un trabajo solo se cambia con «Enlazar» o «Desenlazar» del expediente';
    end if;
  end if;
  if new.expediente_id is not null then
    select e.centro_id into v_centro from public.expedientes_sat e where e.id = new.expediente_id;
    if new.centro_id is distinct from v_centro then
      raise exception 'El trabajo debe ser del mismo centro que su expediente';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.fn_trabajos_expediente_guarda() from public, anon, authenticated;
create trigger trabajos_expediente_guarda before insert or update of expediente_id, centro_id on public.trabajos
  for each row execute function public.fn_trabajos_expediente_guarda();

-- Un expediente CERRADO no queda con trabajos ABIERTOS. Cualquier camino que pase un trabajo enlazado a ABIERTO
-- (escritura directa de la oficina con «oficina_cambia», una futura reapertura D15 o cualquier función) se rechaza si
-- su expediente está CERRADO: antes, Administración reabre el expediente (fn_expediente_estado → EN_CURSO).
-- Diferido hasta el final de la transacción: mira el estado FINAL del trabajo, de modo que una reapertura momentánea
-- dentro de una misma operación que vuelve a cerrarlo (fn_conflicto_resolver) no se rechaza. Bloquea el expediente
-- en modo compartido para no cruzarse con un cierre simultáneo (fn_expediente_estado lo bloquea FOR UPDATE).
create function public.fn_trabajos_expediente_cerrado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t    public.trabajos;
  v_exp  public.expedientes_sat;
begin
  select * into v_t from public.trabajos t where t.id = new.id;
  if not found or v_t.estado <> 'ABIERTO' or v_t.expediente_id is null then
    return null;
  end if;
  select * into v_exp from public.expedientes_sat e where e.id = v_t.expediente_id for share;
  if v_exp.estado = 'CERRADO' then
    raise exception 'El trabajo T-% está en el expediente %, que está cerrado: pide a Administración que reabra antes el expediente',
      lpad(v_t.id::text, 5, '0'), v_exp.codigo;
  end if;
  return null;
end $$;
revoke all on function public.fn_trabajos_expediente_cerrado() from public, anon, authenticated;
create constraint trigger trabajos_expediente_cerrado after update of estado on public.trabajos
  deferrable initially deferred
  for each row when (new.estado = 'ABIERTO' and new.expediente_id is not null)
  execute function public.fn_trabajos_expediente_cerrado();

-- ---------------------------------------------------------------------------
-- 4. Permisos de lectura (RLS) y sin escritura directa
-- ---------------------------------------------------------------------------
-- Expediente del técnico de la sesión: lo abrió él o tiene algún trabajo suyo o sin asignar (como fn_trabajo_es_mio).
create function public.fn_expediente_es_mio(p_expediente_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.fn_es_tecnico()
     and (exists (select 1 from public.expedientes_sat e
                  where e.id = p_expediente_id and e.creado_por = auth.uid())
          or exists (select 1 from public.trabajos t
                     where t.expediente_id = p_expediente_id and (t.tecnico_id = auth.uid() or t.tecnico_id is null)));
$$;
revoke all on function public.fn_expediente_es_mio(bigint) from public, anon;
grant execute on function public.fn_expediente_es_mio(bigint) to authenticated;

alter table public.expedientes_sat enable row level security;
alter table public.expediente_equipos enable row level security;
revoke all on public.expedientes_sat from public, anon, authenticated;
revoke all on public.expediente_equipos from public, anon, authenticated;
grant select on public.expedientes_sat to authenticated;
grant select on public.expediente_equipos to authenticated;
create policy oficina_lee on public.expedientes_sat for select to authenticated
  using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.expedientes_sat for select to authenticated
  using (public.fn_expediente_es_mio(id));
create policy oficina_lee on public.expediente_equipos for select to authenticated
  using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.expediente_equipos for select to authenticated
  using (public.fn_expediente_es_mio(expediente_id));

-- ---------------------------------------------------------------------------
-- 5. Ayudantes internos (sin permiso para nadie con sesión)
-- ---------------------------------------------------------------------------
-- Comprueba el rol (Oficina o Administración; también Técnico si p_tecnico) y devuelve autor y rol.
create function public.fn_expediente_quien(p_autor uuid, p_tecnico boolean, out autor uuid, out rol text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select * into v from public.fn_autor_rol(p_autor);
  if v.rol is null or not (v.rol in ('administracion', 'oficina') or (p_tecnico and v.rol = 'tecnico')) then
    raise exception 'Solo oficina y administración gestionan expedientes SAT';
  end if;
  autor := v.autor;
  rol := v.rol;
end $$;
revoke all on function public.fn_expediente_quien(uuid, boolean) from public, anon, authenticated;

-- Bloquea el expediente y exige que admita cambios (ni CERRADO ni ANULADO).
create function public.fn_expediente_vivo(p_expediente_id bigint)
returns public.expedientes_sat
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.expedientes_sat;
begin
  select * into v from public.expedientes_sat e where e.id = p_expediente_id for update;
  if not found then
    raise exception 'El expediente % no existe', coalesce(p_expediente_id::text, '?');
  end if;
  if v.estado in ('CERRADO', 'ANULADO') then
    raise exception 'El expediente % está %: no admite cambios', v.codigo, lower(v.estado);
  end if;
  return v;
end $$;
revoke all on function public.fn_expediente_vivo(bigint) from public, anon, authenticated;

-- Técnico: bloquea un expediente que abrió él y sigue ABIERTO o EN_CURSO. La autorización va en la misma consulta que
-- el estado: si no es suyo, está cerrado, anulado o resuelto, o no existe, la respuesta es siempre la misma y no
-- revela nada de un expediente ajeno.
create function public.fn_expediente_del_tecnico(p_expediente_id bigint, p_autor uuid)
returns public.expedientes_sat
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.expedientes_sat;
begin
  select * into v from public.expedientes_sat e
   where e.id = p_expediente_id and e.creado_por = p_autor and e.estado in ('ABIERTO', 'EN_CURSO')
     for update;
  if not found or p_autor is null then
    raise exception 'No puedes modificar este expediente';
  end if;
  return v;
end $$;
revoke all on function public.fn_expediente_del_tecnico(bigint, uuid) from public, anon, authenticated;

-- Añade una fila de equipo ({"equipo_id": n} o {"descripcion": "...", "cantidad": n}) al expediente ya bloqueado.
create function public.fn_expediente_equipo_insertar(p_expediente public.expedientes_sat, p_fila jsonb, p_autor uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_equipo  bigint;
  v_desc    text;
  v_cant    integer;
  v_e       public.equipos;
  v_id      bigint;
begin
  if p_fila is null or jsonb_typeof(p_fila) <> 'object' then
    raise exception 'Cada equipo del expediente es un objeto con equipo_id, o con descripción y cantidad';
  end if;
  v_equipo := nullif(p_fila ->> 'equipo_id', '')::bigint;
  v_desc := nullif(btrim(coalesce(p_fila ->> 'descripcion', '')), '');
  v_cant := coalesce(nullif(p_fila ->> 'cantidad', '')::integer, 1);
  if v_equipo is not null then
    if v_cant <> 1 then
      raise exception 'Un equipo identificado cuenta como uno';
    end if;
    select * into v_e from public.equipos e where e.id = v_equipo;
    if not found then
      raise exception 'El equipo % no existe', v_equipo;
    end if;
    if not v_e.activo then
      raise exception 'El equipo % está de baja', v_equipo;
    end if;
    if v_e.centro_id is distinct from p_expediente.centro_id then
      raise exception 'El equipo % no es del centro del expediente', v_equipo;
    end if;
    if exists (select 1 from public.expediente_equipos x
               where x.expediente_id = p_expediente.id and x.equipo_id = v_equipo and not x.anulado) then
      raise exception 'El equipo % ya está en el expediente', v_equipo;
    end if;
  else
    if v_desc is null then
      raise exception 'Un equipo sin identificar necesita una descripción';
    end if;
    if v_cant < 1 then
      raise exception 'La cantidad debe ser al menos 1';
    end if;
  end if;
  insert into public.expediente_equipos (expediente_id, equipo_id, descripcion, cantidad, creado_por)
  values (p_expediente.id, v_equipo, case when v_equipo is null then v_desc end, v_cant, p_autor)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.fn_expediente_equipo_insertar(public.expedientes_sat, jsonb, uuid) from public, anon, authenticated;

-- Alta común a crear y crear desde un aviso (ya comprobado el rol, que llega en p_rol). Devuelve el id.
-- Técnico: sin «quién paga» (PENDIENTE_VALORAR) ni urgencia (NORMAL); la causa sí; solo reclama trabajos que ve.
create function public.fn_expediente_insertar(
  p_centro_id bigint, p_aviso_id bigint, p_sintoma text, p_urgencia text, p_quien_paga text, p_causa text,
  p_reclamacion_trabajo_id bigint, p_equipos jsonb, p_autor uuid, p_rol text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente  bigint;
  v_rec      public.trabajos;
  v_rec_cli  bigint;
  v_exp      public.expedientes_sat;
  v_fila     jsonb;
begin
  select c.cliente_id into v_cliente from public.centros c where c.id = p_centro_id;
  if v_cliente is null then
    raise exception 'Hay que indicar el centro';
  end if;
  if nullif(btrim(coalesce(p_sintoma, '')), '') is null then
    raise exception 'Falta el síntoma';
  end if;
  if p_rol = 'tecnico'
     and (coalesce(p_quien_paga, 'PENDIENTE_VALORAR') <> 'PENDIENTE_VALORAR' or coalesce(p_urgencia, 'NORMAL') <> 'NORMAL') then
    raise exception 'El técnico no pone quién paga ni la urgencia: los pone la oficina';
  end if;
  if p_reclamacion_trabajo_id is not null then
    select * into v_rec from public.trabajos t where t.id = p_reclamacion_trabajo_id;
    -- Técnico: misma negativa si el trabajo no existe o no lo ve (ni suyo ni sin asignar): no revela trabajos ajenos.
    if p_rol = 'tecnico' and (not found or (v_rec.tecnico_id is not null and v_rec.tecnico_id <> p_autor)) then
      raise exception 'No puedes reclamar ese trabajo';
    end if;
    if not found then
      raise exception 'El trabajo reclamado % no existe', p_reclamacion_trabajo_id;
    end if;
    if v_rec.estado = 'ANULADO' then
      raise exception 'El trabajo reclamado T-% está anulado', lpad(v_rec.id::text, 5, '0');
    end if;
    select c.cliente_id into v_rec_cli from public.centros c where c.id = v_rec.centro_id;
    if v_rec_cli is distinct from v_cliente then
      raise exception 'El trabajo reclamado T-% no es de este cliente', lpad(v_rec.id::text, 5, '0');
    end if;
  end if;
  if p_equipos is not null and jsonb_typeof(p_equipos) <> 'array' then
    raise exception 'Los equipos van en una lista';
  end if;

  insert into public.expedientes_sat (cliente_id, centro_id, aviso_id, sintoma, urgencia, quien_paga, causa,
                                      reclamacion_trabajo_id, creado_por)
  values (v_cliente, p_centro_id, p_aviso_id, btrim(p_sintoma), coalesce(p_urgencia, 'NORMAL'),
          coalesce(p_quien_paga, 'PENDIENTE_VALORAR'), p_causa, p_reclamacion_trabajo_id, p_autor)
  returning * into v_exp;

  for v_fila in select * from jsonb_array_elements(coalesce(p_equipos, '[]'::jsonb)) loop
    perform public.fn_expediente_equipo_insertar(v_exp, v_fila, p_autor);
  end loop;
  return v_exp.id;
end $$;
revoke all on function public.fn_expediente_insertar(bigint, bigint, text, text, text, text, bigint, jsonb, uuid, text)
  from public, anon, authenticated;

-- Enlaza un trabajo con el expediente ya bloqueado y vivo. ABIERTO pasa a EN_CURSO.
create function public.fn_expediente_enlazar_interno(p_expediente public.expedientes_sat, p_trabajo_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.trabajos;
begin
  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  if v_t.estado = 'ANULADO' then
    raise exception 'El trabajo T-% está anulado', lpad(v_t.id::text, 5, '0');
  end if;
  if v_t.expediente_id is not null then
    if v_t.expediente_id = p_expediente.id then
      raise exception 'El trabajo T-% ya está en este expediente', lpad(v_t.id::text, 5, '0');
    end if;
    raise exception 'El trabajo T-% ya está en otro expediente', lpad(v_t.id::text, 5, '0');
  end if;
  if v_t.centro_id is distinct from p_expediente.centro_id then
    raise exception 'El trabajo T-% no es del centro del expediente', lpad(v_t.id::text, 5, '0');
  end if;
  perform set_config('komto.expediente_enlace', 'si', true);
  update public.trabajos set expediente_id = p_expediente.id where id = v_t.id;
  perform set_config('komto.expediente_enlace', '', true);
  if p_expediente.estado = 'ABIERTO' then
    update public.expedientes_sat set estado = 'EN_CURSO' where id = p_expediente.id;
  end if;
end $$;
revoke all on function public.fn_expediente_enlazar_interno(public.expedientes_sat, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Crear un expediente
-- ---------------------------------------------------------------------------
create function public.fn_expediente_crear(
  p_clave uuid, p_centro_id bigint, p_sintoma text, p_urgencia text default 'NORMAL',
  p_quien_paga text default 'PENDIENTE_VALORAR', p_causa text default null, p_reclamacion_trabajo_id bigint default null,
  p_equipos jsonb default '[]', p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_id     bigint;
  v_huella text := md5(jsonb_build_array('expediente_crear', p_centro_id, p_sintoma, p_urgencia, p_quien_paga, p_causa,
                                         p_reclamacion_trabajo_id, p_equipos)::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_crear', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, true);
  v_id := public.fn_expediente_insertar(p_centro_id, null, p_sintoma, p_urgencia, p_quien_paga, p_causa,
                                        p_reclamacion_trabajo_id, p_equipos, v_quien.autor, v_quien.rol);
  perform public.fn_evento_registrar(p_clave, 'expediente_crear', 'expedientes_sat', v_id::text,
    jsonb_build_object('centro_id', p_centro_id, 'urgencia', coalesce(p_urgencia, 'NORMAL'),
                       'quien_paga', coalesce(p_quien_paga, 'PENDIENTE_VALORAR'), 'causa', p_causa,
                       'reclamacion_trabajo_id', p_reclamacion_trabajo_id,
                       'equipos', jsonb_array_length(coalesce(p_equipos, '[]'::jsonb)), 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end $$;
comment on function public.fn_expediente_crear(uuid, bigint, text, text, text, text, bigint, jsonb, uuid, text) is
  'Crea un expediente SAT en un centro (oficina y administración; técnico sin quién paga ni urgencia). Equipos: lista de {equipo_id} o {descripcion, cantidad}.';
revoke all on function public.fn_expediente_crear(uuid, bigint, text, text, text, text, bigint, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_expediente_crear(uuid, bigint, text, text, text, text, bigint, jsonb, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Crear un expediente desde un aviso abierto
-- ---------------------------------------------------------------------------
-- Toma el centro del aviso y, si no se da otro, su descripción como síntoma. Si el aviso ya abrió un trabajo, lo enlaza.
-- El aviso no cambia (sigue abierto hasta que la oficina lo cierre).
create function public.fn_expediente_desde_aviso(
  p_clave uuid, p_aviso_id bigint, p_sintoma text default null, p_urgencia text default 'NORMAL',
  p_reclamacion_trabajo_id bigint default null, p_equipos jsonb default '[]',
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_aviso  public.avisos;
  v_id     bigint;
  v_exp    public.expedientes_sat;
  v_huella text := md5(jsonb_build_array('expediente_desde_aviso', p_aviso_id, p_sintoma, p_urgencia,
                                         p_reclamacion_trabajo_id, p_equipos)::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_desde_aviso', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, true);
  select * into v_aviso from public.avisos a where a.id = p_aviso_id for update;
  -- Técnico: solo un aviso que ve (como la política tecnico_lee de avisos: con trabajo suyo o sin asignar). Si no
  -- existe o no lo ve, la misma negativa: no revela avisos ajenos. Se comprueba antes que su estado.
  if v_quien.rol = 'tecnico' and (not found or not exists (
       select 1 from public.trabajos t
        where t.id = v_aviso.trabajo_id and (t.tecnico_id = v_quien.autor or t.tecnico_id is null))) then
    raise exception 'No puedes crear un expediente desde este aviso';
  end if;
  if not found then
    raise exception 'El aviso % no existe', coalesce(p_aviso_id::text, '?');
  end if;
  if v_aviso.estado <> 'ABIERTO' then
    raise exception 'El aviso % está cerrado', v_aviso.id;
  end if;
  if exists (select 1 from public.expedientes_sat e where e.aviso_id = v_aviso.id and e.estado <> 'ANULADO') then
    raise exception 'El aviso % ya tiene expediente', v_aviso.id;
  end if;
  v_id := public.fn_expediente_insertar(v_aviso.centro_id, v_aviso.id,
                                        coalesce(nullif(btrim(coalesce(p_sintoma, '')), ''), v_aviso.descripcion),
                                        p_urgencia, 'PENDIENTE_VALORAR', null, p_reclamacion_trabajo_id, p_equipos,
                                        v_quien.autor, v_quien.rol);
  if v_aviso.trabajo_id is not null then
    select * into v_exp from public.expedientes_sat e where e.id = v_id for update;
    perform public.fn_expediente_enlazar_interno(v_exp, v_aviso.trabajo_id);
  end if;
  perform public.fn_evento_registrar(p_clave, 'expediente_desde_aviso', 'expedientes_sat', v_id::text,
    jsonb_build_object('aviso_id', v_aviso.id, 'centro_id', v_aviso.centro_id, 'urgencia', coalesce(p_urgencia, 'NORMAL'),
                       'reclamacion_trabajo_id', p_reclamacion_trabajo_id, 'trabajo_enlazado', v_aviso.trabajo_id,
                       'equipos', jsonb_array_length(coalesce(p_equipos, '[]'::jsonb)), 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end $$;
comment on function public.fn_expediente_desde_aviso(uuid, bigint, text, text, bigint, jsonb, uuid, text) is
  'Crea el expediente SAT de un aviso abierto (oficina, administración y técnico si ve el aviso). Enlaza el trabajo que el aviso ya abrió.';
revoke all on function public.fn_expediente_desde_aviso(uuid, bigint, text, text, bigint, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_expediente_desde_aviso(uuid, bigint, text, text, bigint, jsonb, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Clasificar: quién paga, causa y urgencia (se envían los tres; causa null = sin causa)
-- ---------------------------------------------------------------------------
create function public.fn_expediente_clasificar(
  p_clave uuid, p_expediente_id bigint, p_quien_paga text, p_causa text, p_urgencia text,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_exp    public.expedientes_sat;
  v_huella text := md5(jsonb_build_array('expediente_clasificar', p_expediente_id, p_quien_paga, p_causa, p_urgencia)::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_clasificar', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, false);
  v_exp := public.fn_expediente_vivo(p_expediente_id);
  if p_quien_paga is null or p_urgencia is null then
    raise exception 'Faltan «quién paga» o la urgencia';
  end if;
  update public.expedientes_sat set quien_paga = p_quien_paga, causa = p_causa, urgencia = p_urgencia
   where id = v_exp.id;
  perform public.fn_evento_registrar(p_clave, 'expediente_clasificar', 'expedientes_sat', v_exp.id::text,
    jsonb_build_object('antes', jsonb_build_object('quien_paga', v_exp.quien_paga, 'causa', v_exp.causa, 'urgencia', v_exp.urgencia),
                       'despues', jsonb_build_object('quien_paga', p_quien_paga, 'causa', p_causa, 'urgencia', p_urgencia),
                       'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_exp.id;
end $$;
revoke all on function public.fn_expediente_clasificar(uuid, bigint, text, text, text, uuid, text) from public, anon;
grant execute on function public.fn_expediente_clasificar(uuid, bigint, text, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8b. Anotar solo la causa (técnico en un expediente que abrió él, ABIERTO o EN_CURSO; oficina y administración en
--     cualquiera que admita cambios). p_causa null = quitar la causa.
-- ---------------------------------------------------------------------------
create function public.fn_expediente_causa(
  p_clave uuid, p_expediente_id bigint, p_causa text, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_exp    public.expedientes_sat;
  v_huella text := md5(jsonb_build_array('expediente_causa', p_expediente_id, p_causa)::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_causa', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, true);
  -- Técnico: autorización antes que el estado, con negativa única (fn_expediente_del_tecnico).
  if v_quien.rol = 'tecnico' then
    v_exp := public.fn_expediente_del_tecnico(p_expediente_id, v_quien.autor);
  else
    v_exp := public.fn_expediente_vivo(p_expediente_id);
  end if;
  update public.expedientes_sat set causa = p_causa where id = v_exp.id;
  perform public.fn_evento_registrar(p_clave, 'expediente_causa', 'expedientes_sat', v_exp.id::text,
    jsonb_build_object('antes', v_exp.causa, 'despues', p_causa, 'peticion', v_huella), p_origen, v_quien.autor);
  return v_exp.id;
end $$;
comment on function public.fn_expediente_causa(uuid, bigint, text, uuid, text) is
  'Anota o cambia solo la causa del expediente (técnico en uno que abrió él, abierto o en curso; oficina y administración).';
revoke all on function public.fn_expediente_causa(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_expediente_causa(uuid, bigint, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Cambiar de estado
-- ---------------------------------------------------------------------------
create function public.fn_expediente_estado(
  p_clave uuid, p_expediente_id bigint, p_estado text, p_motivo text default null,
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_exp    public.expedientes_sat;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_huella text := md5(jsonb_build_array('expediente_estado', p_expediente_id, p_estado,
                                         nullif(btrim(coalesce(p_motivo, '')), ''))::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_estado', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, false);
  select * into v_exp from public.expedientes_sat e where e.id = p_expediente_id for update;
  if not found then
    raise exception 'El expediente % no existe', coalesce(p_expediente_id::text, '?');
  end if;
  if p_estado is null or p_estado not in ('EN_CURSO', 'RESUELTO', 'CERRADO', 'ANULADO') then
    raise exception 'Estado de expediente no válido: %', coalesce(p_estado, '?');
  end if;
  if v_exp.estado = p_estado then
    raise exception 'El expediente % ya está en ese estado', v_exp.codigo;
  end if;
  if v_exp.estado = 'ANULADO' then
    raise exception 'El expediente % está anulado: no cambia de estado', v_exp.codigo;
  end if;

  if p_estado = 'EN_CURSO' then
    if v_exp.estado = 'CERRADO' then
      if v_quien.rol <> 'administracion' then
        raise exception 'Solo administración reabre un expediente cerrado';
      end if;
      if v_motivo is null then
        raise exception 'Para reabrir un expediente cerrado hay que escribir el motivo';
      end if;
    end if;
    update public.expedientes_sat
       set estado = 'EN_CURSO', resuelto_en = null, cerrado_en = null, cerrado_por = null
     where id = v_exp.id;
  elsif p_estado = 'RESUELTO' then
    if v_exp.estado not in ('ABIERTO', 'EN_CURSO') then
      raise exception 'Solo se resuelve un expediente abierto o en curso';
    end if;
    update public.expedientes_sat set estado = 'RESUELTO', resuelto_en = now() where id = v_exp.id;
  elsif p_estado = 'CERRADO' then
    if v_exp.estado <> 'RESUELTO' then
      raise exception 'Antes de cerrar, el expediente tiene que estar resuelto';
    end if;
    if v_exp.quien_paga = 'PENDIENTE_VALORAR' then
      raise exception 'Antes de cerrar hay que decidir quién paga';
    end if;
    if exists (select 1 from public.trabajos t where t.expediente_id = v_exp.id and t.estado = 'ABIERTO') then
      raise exception 'El expediente tiene trabajos abiertos: ciérralos antes';
    end if;
    update public.expedientes_sat set estado = 'CERRADO', cerrado_en = now(), cerrado_por = v_quien.autor where id = v_exp.id;
  else -- ANULADO
    if v_exp.estado = 'CERRADO' then
      raise exception 'Un expediente cerrado no se anula: primero se reabre';
    end if;
    if v_motivo is null then
      raise exception 'Para anular hay que escribir el motivo';
    end if;
    if exists (select 1 from public.trabajos t where t.expediente_id = v_exp.id) then
      raise exception 'El expediente tiene trabajos enlazados: desenlázalos antes de anularlo';
    end if;
    update public.expedientes_sat
       set estado = 'ANULADO', resuelto_en = null, anulado_en = now(), anulado_por = v_quien.autor, anulado_motivo = v_motivo
     where id = v_exp.id;
  end if;

  perform public.fn_evento_registrar(p_clave, 'expediente_estado', 'expedientes_sat', v_exp.id::text,
    jsonb_build_object('antes', v_exp.estado, 'despues', p_estado, 'motivo', v_motivo, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_exp.id;
end $$;
revoke all on function public.fn_expediente_estado(uuid, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_expediente_estado(uuid, bigint, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Enlazar y desenlazar trabajos
-- ---------------------------------------------------------------------------
create function public.fn_expediente_enlazar_trabajo(
  p_clave uuid, p_expediente_id bigint, p_trabajo_id bigint, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_exp    public.expedientes_sat;
  v_huella text := md5(jsonb_build_array('expediente_enlazar_trabajo', p_expediente_id, p_trabajo_id)::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_enlazar_trabajo', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, false);
  v_exp := public.fn_expediente_vivo(p_expediente_id);
  perform public.fn_expediente_enlazar_interno(v_exp, p_trabajo_id);
  perform public.fn_evento_registrar(p_clave, 'expediente_enlazar_trabajo', 'trabajos', p_trabajo_id::text,
    jsonb_build_object('expediente_id', v_exp.id, 'trabajo_id', p_trabajo_id, 'peticion', v_huella), p_origen, v_quien.autor);
  return p_trabajo_id;
end $$;
revoke all on function public.fn_expediente_enlazar_trabajo(uuid, bigint, bigint, uuid, text) from public, anon;
grant execute on function public.fn_expediente_enlazar_trabajo(uuid, bigint, bigint, uuid, text) to authenticated;

create function public.fn_expediente_desenlazar_trabajo(
  p_clave uuid, p_trabajo_id bigint, p_motivo text, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_t      public.trabajos;
  v_exp    public.expedientes_sat;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_huella text := md5(jsonb_build_array('expediente_desenlazar_trabajo', p_trabajo_id,
                                         nullif(btrim(coalesce(p_motivo, '')), ''))::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_desenlazar_trabajo', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, false);
  if v_motivo is null then
    raise exception 'Para desenlazar un trabajo hay que escribir el motivo';
  end if;
  select * into v_t from public.trabajos t where t.id = p_trabajo_id;
  if not found then
    raise exception 'El trabajo % no existe', coalesce(p_trabajo_id::text, '?');
  end if;
  if v_t.expediente_id is null then
    raise exception 'El trabajo T-% no está en ningún expediente', lpad(v_t.id::text, 5, '0');
  end if;
  -- Orden de bloqueo igual que al enlazar: primero el expediente, después el trabajo.
  v_exp := public.fn_expediente_vivo(v_t.expediente_id);
  select * into v_t from public.trabajos t where t.id = p_trabajo_id for update;
  if v_t.expediente_id is distinct from v_exp.id then
    raise exception 'El trabajo T-% cambió de expediente mientras tanto: vuelve a intentarlo', lpad(v_t.id::text, 5, '0');
  end if;
  perform set_config('komto.expediente_enlace', 'si', true);
  update public.trabajos set expediente_id = null where id = v_t.id;
  perform set_config('komto.expediente_enlace', '', true);
  perform public.fn_evento_registrar(p_clave, 'expediente_desenlazar_trabajo', 'trabajos', v_t.id::text,
    jsonb_build_object('expediente_id', v_exp.id, 'trabajo_id', v_t.id, 'motivo', v_motivo, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_t.id;
end $$;
revoke all on function public.fn_expediente_desenlazar_trabajo(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_expediente_desenlazar_trabajo(uuid, bigint, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Equipos: añadir (también el técnico, en un expediente que abrió él) y quitar (anular con motivo; solo oficina)
-- ---------------------------------------------------------------------------
create function public.fn_expediente_equipo_anadir(
  p_clave uuid, p_expediente_id bigint, p_equipo_id bigint default null, p_descripcion text default null,
  p_cantidad integer default 1, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_exp    public.expedientes_sat;
  v_id     bigint;
  v_huella text := md5(jsonb_build_array('expediente_equipo_anadir', p_expediente_id, p_equipo_id, p_descripcion, p_cantidad)::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_equipo_anadir', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, true);
  -- Técnico: solo en un expediente que abrió él y mientras siga ABIERTO o EN_CURSO. Autorización antes que el estado,
  -- con negativa única (fn_expediente_del_tecnico): no revela si existe ni cómo está un expediente ajeno.
  if v_quien.rol = 'tecnico' then
    v_exp := public.fn_expediente_del_tecnico(p_expediente_id, v_quien.autor);
  else
    v_exp := public.fn_expediente_vivo(p_expediente_id);
  end if;
  v_id := public.fn_expediente_equipo_insertar(v_exp,
            jsonb_build_object('equipo_id', p_equipo_id, 'descripcion', p_descripcion, 'cantidad', p_cantidad), v_quien.autor);
  perform public.fn_evento_registrar(p_clave, 'expediente_equipo_anadir', 'expediente_equipos', v_id::text,
    jsonb_build_object('expediente_id', v_exp.id, 'equipo_id', p_equipo_id, 'cantidad', p_cantidad, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end $$;
revoke all on function public.fn_expediente_equipo_anadir(uuid, bigint, bigint, text, integer, uuid, text) from public, anon;
grant execute on function public.fn_expediente_equipo_anadir(uuid, bigint, bigint, text, integer, uuid, text) to authenticated;

create function public.fn_expediente_equipo_quitar(
  p_clave uuid, p_fila_id bigint, p_motivo text, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_quien  record;
  v_fila   public.expediente_equipos;
  v_exp    public.expedientes_sat;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_huella text := md5(jsonb_build_array('expediente_equipo_quitar', p_fila_id, nullif(btrim(coalesce(p_motivo, '')), ''))::text);
begin
  -- Reintentos simultáneos con la misma clave: se atienden de uno en uno (cerrojo de 20261215130000); el segundo
  -- espera a que el primero confirme y, ya con su evento a la vista, recibe el mismo expediente o el rechazo.
  perform pg_advisory_xact_lock(hashtextextended('sat-ko:' || p_clave::text, 0));
  v_prev := public.fn_dato_reintento(p_clave, 'expediente_equipo_quitar', v_huella);
  if v_prev is not null then
    return v_prev::bigint;
  end if;
  select * into v_quien from public.fn_expediente_quien(p_autor, false);
  if v_motivo is null then
    raise exception 'Para quitar un equipo del expediente hay que escribir el motivo';
  end if;
  select * into v_fila from public.expediente_equipos x where x.id = p_fila_id;
  if not found then
    raise exception 'La fila de equipo % no existe', coalesce(p_fila_id::text, '?');
  end if;
  v_exp := public.fn_expediente_vivo(v_fila.expediente_id);
  select * into v_fila from public.expediente_equipos x where x.id = p_fila_id for update;
  if v_fila.anulado then
    raise exception 'Ese equipo ya se quitó del expediente';
  end if;
  update public.expediente_equipos
     set anulado = true, anulado_en = now(), anulado_por = v_quien.autor, anulado_motivo = v_motivo
   where id = v_fila.id;
  perform public.fn_evento_registrar(p_clave, 'expediente_equipo_quitar', 'expediente_equipos', v_fila.id::text,
    jsonb_build_object('expediente_id', v_exp.id, 'equipo_id', v_fila.equipo_id, 'motivo', v_motivo, 'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_fila.id;
end $$;
revoke all on function public.fn_expediente_equipo_quitar(uuid, bigint, text, uuid, text) from public, anon;
grant execute on function public.fn_expediente_equipo_quitar(uuid, bigint, text, uuid, text) to authenticated;
