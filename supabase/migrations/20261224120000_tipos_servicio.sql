-- SAT-KO · Tipos de servicio: una tabla propia en Datos, con sus parámetros, para que cada empresa ponga los suyos.
--
-- Encargo de administración (24/12/2026). A las 10:30: «Tenemos que ver si incluido Dentro de Datos, Tipos de Servicio, para que sea
-- personalizada con parametros para cualquier empresa, nosotros introduciriamos SAT Ruta Taller, SAT Ruta Centro...». A las 10:38,
-- tras ver la propuesta: «Encarga tipos de servicio en Datos».
--
-- Qué añade:
--   1. `tipos_servicio`: código (la clave; no cambia nunca), nombre, explicación, dónde se hace (CENTRO, TALLER o REMOTO), cómo se
--      mueve el equipo (NO_SE_MUEVE, TECNICO, CLIENTE o AGENCIA), orden y si está activo. En el centro o a distancia el equipo no se
--      mueve; en el taller, siempre. Dos tipos activos no se llaman igual.
--   2. Los cinco tipos que ya había (#325), con sus mismos códigos y textos.
--   3. `planes.modalidad_sat` deja de tener una lista fija y apunta a esta tabla. La columna se llama igual y sus datos no se tocan.
--   4. Al poner o cambiar el tipo de un plan, su «Dónde se hace» sale del tipo si es CENTRO o TALLER. A distancia o sin tipo, no se
--      cambia. Vale para cualquier vía de escritura (también la app anterior): lo hace un disparador. En la carga del Excel gana la app.
--   5. `fn_tipo_servicio_guardar`: crear, editar, desactivar y volver a activar. SOLO administración.
--
-- Lo que NO hace:
--   · No cambia ningún plan existente ni ningún trabajo. Un plan solo cambia cuando alguien le pone o le cambia el tipo.
--   · «Dónde se hace» y «cómo se mueve» de un tipo que ya usa algún plan NO se pueden cambiar: se dice cuántos lo usan y se propone
--     crear otro. Así editar un tipo nunca cambia planes a escondidas.
--   · Un tipo no se borra: se desactiva. Los planes que lo tienen lo conservan y deja de poder ponerse en otros.
--
-- Permisos: no cambia ninguno de los que hay. La tabla y la vista nuevas las lee cualquier usuario activo con sesión; anon, nada.
-- Integrar NO aplica nada: aplicarla en producción requiere el «aprobado» expreso de administración y la copia del día.
-- Vuelta atrás: supabase/vueltas/vuelta_20261224120000_tipos_servicio.sql (ensayo: ensayo_vuelta_20261224120000.sql).

-- ---------------------------------------------------------------------------
-- 1. La tabla
-- ---------------------------------------------------------------------------
-- Mismo criterio que migracion.fn_normaliza_direccion (sin tildes, en mayúsculas, solo letras y cifras): «SAT Taller», «sat táller» y
-- «SAT-TALLER» son el mismo nombre. No sirve fn_equipo_normalizar: quita la letra entera cuando lleva tilde («Mensajería» → «MENSAJERA»).
-- Con p_separador = '_' da el código de un tipo nuevo.
create function public.fn_tipo_servicio_normalizar(p_nombre text, p_separador text default '')
returns text language sql immutable security invoker set search_path = '' as $$
  select nullif(btrim(regexp_replace(upper(translate(normalize(coalesce(p_nombre, ''), NFC),
           'áéíóúüñàèìòùçÁÉÍÓÚÜÑÀÈÌÒÙÇ', 'aeiouunaeioucAEIOUUNAEIOUC') collate "C"), '[^A-Z0-9]+', p_separador, 'g'), '_'), '')
$$;
revoke all on function public.fn_tipo_servicio_normalizar(text, text) from public, anon, authenticated;

create table public.tipos_servicio (
  codigo          text primary key check (codigo ~ '^[A-Z0-9_]{1,60}$'),
  nombre          text not null check (nombre = btrim(nombre) and length(nombre) between 1 and 60),
  nombre_norm     text generated always as (public.fn_tipo_servicio_normalizar(nombre)) stored not null,
  explicacion     text check (explicacion = btrim(explicacion) and length(explicacion) between 1 and 300),
  donde_se_hace   text not null check (donde_se_hace in ('CENTRO', 'TALLER', 'REMOTO')),
  movimiento      text not null check (movimiento in ('NO_SE_MUEVE', 'TECNICO', 'CLIENTE', 'AGENCIA')),
  orden           smallint not null check (orden between 1 and 9999),
  activo          boolean not null default true,
  creado_en       timestamptz not null default now(),
  creado_por      uuid references public.usuarios (id),
  actualizado_en  timestamptz not null default now(),
  constraint tipos_servicio_movimiento_coherente check ((donde_se_hace = 'TALLER') = (movimiento <> 'NO_SE_MUEVE'))
);
comment on table public.tipos_servicio is
  'Tipos de servicio de la empresa (Datos → Tipos de servicio). Nada se borra: un tipo que ya no se usa se desactiva. Solo se escribe con fn_tipo_servicio_guardar.';
comment on column public.tipos_servicio.codigo is 'Clave estable: es lo que guardan los planes (planes.modalidad_sat). No se cambia nunca, aunque cambie el nombre.';
comment on column public.tipos_servicio.donde_se_hace is 'CENTRO o TALLER: lo que se pone en «Dónde se hace» del plan al elegir el tipo. REMOTO: a distancia, no cambia el del plan.';
comment on column public.tipos_servicio.movimiento is 'Cómo va y vuelve el equipo: NO_SE_MUEVE, TECNICO (lo recoge y lo devuelve), CLIENTE (lo trae y lo retira) o AGENCIA.';
create unique index tipos_servicio_nombre_idx on public.tipos_servicio (nombre_norm) where activo;
create index tipos_servicio_creado_por_idx on public.tipos_servicio (creado_por);

alter table public.tipos_servicio enable row level security;
revoke all on public.tipos_servicio from public, anon, authenticated;
grant select on public.tipos_servicio to authenticated;
create policy tipos_servicio_lectura on public.tipos_servicio for select to authenticated
  using ((select public.fn_mi_rol()) is not null);

-- ---------------------------------------------------------------------------
-- 2. Los cinco que ya había (mismos códigos y textos que la app)
-- ---------------------------------------------------------------------------
insert into public.tipos_servicio (codigo, nombre, explicacion, donde_se_hace, movimiento, orden) values
  ('RUTA_CENTRO', 'SAT Ruta Centro', 'El técnico se desplaza y lo hace en las instalaciones del cliente.',    'CENTRO', 'NO_SE_MUEVE', 10),
  ('RUTA_TALLER', 'SAT Ruta Taller', 'King-Ozono recoge los equipos, los trabaja en taller y los devuelve.',  'TALLER', 'TECNICO',     20),
  ('MENSAJERIA',  'SAT Mensajería',  'Recogida y devolución por agencia; el trabajo se hace en taller.',      'TALLER', 'AGENCIA',     30),
  ('TALLER',      'SAT Taller',      'El cliente trae y retira el equipo del taller de King-Ozono.',          'TALLER', 'CLIENTE',     40),
  ('REMOTO',      'SAT Remoto',      'Asistencia técnica a distancia.',                                       'REMOTO', 'NO_SE_MUEVE', 50);

-- ---------------------------------------------------------------------------
-- 3. planes.modalidad_sat: de lista fija a clave ajena. No cambia ningún dato (si alguno no cuadrara, la migración se para).
-- ---------------------------------------------------------------------------
alter table public.planes drop constraint planes_modalidad_sat_valida;
alter table public.planes add constraint planes_modalidad_sat_fkey foreign key (modalidad_sat) references public.tipos_servicio (codigo);
create index planes_modalidad_sat_idx on public.planes (modalidad_sat) where modalidad_sat is not null;
comment on column public.planes.modalidad_sat is
  'Tipo de servicio habitual del plan (código de tipos_servicio). Al ponerlo, «Dónde se hace» sale del tipo si es CENTRO o TALLER. Nulo = sin definir.';

-- Lo que lee la pantalla de Datos: cada tipo con cuántos planes lo tienen (también los de baja, que pueden volver).
create view public.v_tipos_servicio with (security_invoker = true) as
  select t.codigo, t.nombre, t.explicacion, t.donde_se_hace, t.movimiento, t.orden, t.activo,
         (select count(*) from public.planes p where p.modalidad_sat = t.codigo)::integer as planes
  from public.tipos_servicio t;
comment on view public.v_tipos_servicio is 'Tipos de servicio con cuántos planes tiene cada uno, incluidos los planes de baja.';
revoke all on public.v_tipos_servicio from public, anon, authenticated;
grant select on public.v_tipos_servicio to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Al poner o cambiar el tipo de un plan, «Dónde se hace» sale del tipo
-- ---------------------------------------------------------------------------
create function public.fn_plan_tipo_servicio()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t        public.tipos_servicio;
  v_cambia boolean := true;      -- en un alta, el tipo siempre se está poniendo
  v_pedido text := new.donde_se_hace;
begin
  if new.modalidad_sat is null then return new; end if;
  if tg_op = 'UPDATE' then
    v_cambia := new.modalidad_sat is distinct from old.modalidad_sat;
    if not v_cambia and new.donde_se_hace is not distinct from old.donde_se_hace then return new; end if;
  end if;
  -- «for share»: si administración está cambiando ese tipo ahora mismo, se espera y se lee ya cambiado.
  select * into t from public.tipos_servicio where codigo = new.modalidad_sat for share;
  if not found then return new; end if;      -- lo rechaza la clave ajena
  if v_cambia and not t.activo then
    raise exception 'El tipo de servicio «%» está desactivado: elige otro', t.nombre;
  end if;
  if t.donde_se_hace = 'REMOTO' or t.donde_se_hace = new.donde_se_hace then return new; end if;
  -- Carga del Excel (ko.carga, 20261202190000): «gana la app» (01/12/2026). Si el Excel trae otro «Dónde se hace», manda el del tipo y se
  -- cuenta como respetado; un solo plan no para la carga entera. Si no cambia nada más, la fila no se toca.
  if not v_cambia and current_setting('ko.carga', true) = 'on' then
    new.donde_se_hace := t.donde_se_hace;
    perform set_config('ko.respetados', (coalesce(nullif(current_setting('ko.respetados', true), ''), '0')::integer + 1)::text, true);
    if to_jsonb(new) = to_jsonb(old) then return null; end if;
    return new;
  end if;
  if not v_cambia then
    raise exception 'El plan % es «%», que se hace en %: para cambiar «Dónde se hace», cambia el tipo de servicio', new.id, t.nombre,
      case t.donde_se_hace when 'CENTRO' then 'el centro del cliente' else 'el taller' end;
  end if;
  new.donde_se_hace := t.donde_se_hace;
  -- En un cambio, queda en el historial del plan como un cambio más: de lo que tenía (o de lo que se pidió) a lo que manda el tipo.
  -- En un alta no hace falta: su evento ya guarda la fila como queda.
  if tg_op = 'UPDATE' then
    perform public.fn_evento_registrar(gen_random_uuid(), 'dato_editar', 'planes', new.id,
      jsonb_build_object('campos', jsonb_build_object('donde_se_hace', jsonb_build_object('antes', v_pedido, 'despues', new.donde_se_hace)),
                         'por_tipo_servicio', t.codigo),
      'OFICINA', coalesce(nullif(current_setting('komto.autor_aplicado', true), '')::uuid, auth.uid()));
  end if;
  return new;
end $$;
revoke all on function public.fn_plan_tipo_servicio() from public, anon, authenticated;
create trigger planes_tipo_servicio before insert or update of modalidad_sat, donde_se_hace on public.planes
  for each row execute function public.fn_plan_tipo_servicio();

-- ---------------------------------------------------------------------------
-- 5. Crear, editar, desactivar y volver a activar un tipo (solo administración)
--    p_tipo: {codigo, nombre, explicacion, donde_se_hace, movimiento, orden, activo}. Sin código, lo crea y el código sale del nombre.
--    Con código, cambia SOLO las claves que vienen. Devuelve el código.
-- ---------------------------------------------------------------------------
create function public.fn_tipo_servicio_guardar(p_clave uuid, p_tipo jsonb, p_autor uuid default null, p_origen text default 'OFICINA')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_prev text; v_quien record; a public.tipos_servicio; n public.tipos_servicio; v_planes int; v_base text; i int := 1;
  v_huella text := md5(jsonb_build_array('tipo_servicio_guardar', p_tipo)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'tipo_servicio_guardar', v_huella);
  if v_prev is not null then return v_prev; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración crea o cambia tipos de servicio';
  end if;
  if jsonb_typeof(p_tipo) is distinct from 'object' then raise exception 'Faltan los datos del tipo de servicio'; end if;
  if exists (select 1 from jsonb_object_keys(p_tipo) k
             where k not in ('codigo', 'nombre', 'explicacion', 'donde_se_hace', 'movimiento', 'orden', 'activo')) then
    raise exception 'El tipo de servicio trae campos desconocidos';
  end if;
  if p_tipo ? 'activo' and jsonb_typeof(p_tipo -> 'activo') is distinct from 'boolean' then
    raise exception '«Activo» tiene que ser sí o no';
  end if;
  if p_tipo ? 'orden' and coalesce(p_tipo ->> 'orden', '') !~ '^[1-9][0-9]{0,3}$' then
    raise exception 'El orden tiene que ser un número entre 1 y 9999';
  end if;

  -- De uno en uno: así dos altas a la vez no crean dos iguales. No frena la lectura ni el guardado de planes.
  lock table public.tipos_servicio in share row exclusive mode;
  if p_tipo ->> 'codigo' is not null then
    -- Espera a los planes que estén poniendo este tipo ahora mismo, para contarlos.
    select * into a from public.tipos_servicio where codigo = p_tipo ->> 'codigo' for update;
    if not found then raise exception 'El tipo de servicio no existe'; end if;
    n := a;
  else
    n.activo := true;
    select least(coalesce(max(t.orden), 0) + 10, 9999) into n.orden from public.tipos_servicio t;
  end if;
  if p_tipo ? 'nombre' then n.nombre := btrim(regexp_replace(p_tipo ->> 'nombre', '\s+', ' ', 'g')); end if;
  if p_tipo ? 'explicacion' then n.explicacion := nullif(btrim(p_tipo ->> 'explicacion', E' \t\r\n'), ''); end if;
  if p_tipo ? 'donde_se_hace' then n.donde_se_hace := p_tipo ->> 'donde_se_hace'; end if;
  if p_tipo ? 'movimiento' then n.movimiento := p_tipo ->> 'movimiento'; end if;
  if p_tipo ? 'orden' then n.orden := (p_tipo ->> 'orden')::smallint; end if;
  if p_tipo ? 'activo' then n.activo := (p_tipo ->> 'activo')::boolean; end if;

  if public.fn_tipo_servicio_normalizar(n.nombre) is null then raise exception 'El tipo de servicio necesita un nombre'; end if;
  if length(n.nombre) > 60 then raise exception 'El nombre es demasiado largo (60 letras como mucho)'; end if;
  if length(n.explicacion) > 300 then raise exception 'La explicación es demasiado larga (300 letras como mucho)'; end if;
  if n.donde_se_hace is null or n.donde_se_hace not in ('CENTRO', 'TALLER', 'REMOTO') then
    raise exception 'Di dónde se hace: en el centro del cliente, en el taller o a distancia';
  end if;
  if n.movimiento is null or n.movimiento not in ('NO_SE_MUEVE', 'TECNICO', 'CLIENTE', 'AGENCIA') then
    raise exception 'Di cómo se mueve el equipo: no se mueve, lo lleva el técnico, lo lleva el cliente o va por agencia';
  end if;
  if n.donde_se_hace = 'TALLER' and n.movimiento = 'NO_SE_MUEVE' then
    raise exception 'Si se hace en el taller, el equipo tiene que ir y volver: di quién lo lleva';
  end if;
  if n.donde_se_hace <> 'TALLER' and n.movimiento <> 'NO_SE_MUEVE' then
    raise exception 'Si se hace en el centro del cliente o a distancia, el equipo no se mueve';
  end if;
  if n.activo and exists (select 1 from public.tipos_servicio t where t.activo and t.codigo is distinct from a.codigo
                          and t.nombre_norm = public.fn_tipo_servicio_normalizar(n.nombre)) then
    raise exception 'Ya hay un tipo de servicio que se llama «%»', n.nombre;
  end if;
  if a.codigo is not null and (n.donde_se_hace, n.movimiento) is distinct from (a.donde_se_hace, a.movimiento) then
    select count(*) into v_planes from public.planes p where p.modalidad_sat = a.codigo;
    if v_planes > 0 then
      raise exception '«%» lo % %: no se puede cambiar dónde se hace ni cómo se mueve el equipo. Crea otro tipo y desactiva este',
        a.nombre, case when v_planes = 1 then 'usa' else 'usan' end, v_planes || case when v_planes = 1 then ' plan' else ' planes' end;
    end if;
  end if;

  if a.codigo is null then
    v_base := btrim(left(public.fn_tipo_servicio_normalizar(n.nombre, '_'), 50), '_');
    n.codigo := v_base;
    while exists (select 1 from public.tipos_servicio t where t.codigo = n.codigo) loop
      i := i + 1;
      n.codigo := v_base || '_' || i;
    end loop;
    insert into public.tipos_servicio (codigo, nombre, explicacion, donde_se_hace, movimiento, orden, activo, creado_por)
    values (n.codigo, n.nombre, n.explicacion, n.donde_se_hace, n.movimiento, n.orden, n.activo, v_quien.autor) returning * into n;
  else
    update public.tipos_servicio set nombre = n.nombre, explicacion = n.explicacion, donde_se_hace = n.donde_se_hace,
      movimiento = n.movimiento, orden = n.orden, activo = n.activo, actualizado_en = now()
    where codigo = a.codigo returning * into n;
  end if;
  perform public.fn_evento_registrar(p_clave, 'tipo_servicio_guardar', 'tipos_servicio', n.codigo,
    jsonb_build_object('antes', case when a.codigo is not null then to_jsonb(a) end, 'despues', to_jsonb(n), 'peticion', v_huella),
    p_origen, v_quien.autor);
  return n.codigo;
end $$;
comment on function public.fn_tipo_servicio_guardar(uuid, jsonb, uuid, text) is
  'Crea un tipo de servicio o cambia los datos que se indiquen (también desactivarlo). Solo administración.';
revoke all on function public.fn_tipo_servicio_guardar(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.fn_tipo_servicio_guardar(uuid, jsonb, uuid, text) to authenticated;
