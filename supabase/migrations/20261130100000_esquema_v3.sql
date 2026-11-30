-- KO-MTO · Encargo #5 · Esquema del modelo v3: 20 tablas (19 del maestro + usuarios).
-- RLS activado en todas desde su creación. Sin políticas todavía: nadie lee ni escribe
-- desde la API hasta el encargo «Acceso con usuario y contraseña» / «Permisos por fila».
-- Nada se borra: baja lógica (activo / baja_en / anulado) y fila en `eventos`.
-- Repositorio público: este fichero no contiene datos.

-- ---------------------------------------------------------------------------
-- 0. Seguridad de partida
-- ---------------------------------------------------------------------------

-- Supabase crea `public.rls_auto_enable()` al activar «RLS en tablas nuevas».
-- Es SECURITY DEFINER y queda invocable por la API: se retira ese permiso.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

-- Las tablas nuevas de `public` no se conceden a `anon` por defecto.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;

-- ---------------------------------------------------------------------------
-- 1. Usuarios y zonas
-- ---------------------------------------------------------------------------

create table public.usuarios (
  id          uuid primary key references auth.users (id),
  nombre      text not null,
  rol         text not null check (rol in ('administracion', 'tecnico')),
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);
comment on table public.usuarios is
  'Perfil de cada cuenta de acceso: nombre y rol (administracion | tecnico). Los permisos por fila se deciden por rol.';

create table public.zonas (
  codigo            text primary key check (codigo ~ '^[0-9]{2}(\.[0-9]{2}){0,2}$'),
  nombre            text not null,
  codigo_padre      text references public.zonas (codigo),
  nivel             smallint not null check (nivel between 1 and 3),
  codigos_postales  text[] not null default '{}',
  activo            boolean not null default true
);
create index zonas_codigo_padre_idx on public.zonas (codigo_padre);
comment on table public.zonas is 'Árbol de zonas (sector NN.NN.NN) y sus códigos postales.';

-- ---------------------------------------------------------------------------
-- 2. Clientes, centros y correcciones
-- ---------------------------------------------------------------------------

create table public.clientes (
  id                bigint generated always as identity primary key,
  codigo_erp        text not null unique check (codigo_erp ~ '^[0-9]{4}$'),
  nombre            text not null,
  nombre_comercial  text,
  nif               text,
  notas             text,
  activo            boolean not null default true,
  baja_en           timestamptz,
  creado_en         timestamptz not null default now()
);

create table public.centros (
  id                bigint generated always as identity primary key,
  cliente_id        bigint not null references public.clientes (id),
  numero            text not null check (numero ~ '^[0-9]{2}$'),
  nombre            text,
  direccion         text,
  codigo_postal     text,
  poblacion         text,
  provincia         text,
  zona_codigo       text references public.zonas (codigo),
  estado_direccion  text not null default 'POR CONFIRMAR'
                    check (estado_direccion in ('CONFIRMADA', 'POR CONFIRMAR', 'REVISAR', 'SIN DIRECCION')),
  contacto          text,
  telefono          text,
  email             text,
  activo            boolean not null default true,
  baja_en           timestamptz,
  creado_en         timestamptz not null default now(),
  unique (cliente_id, numero)
);
create index centros_zona_codigo_idx on public.centros (zona_codigo);

create table public.correcciones_centro (
  id                     bigint generated always as identity primary key,
  centro_id              bigint not null references public.centros (id),
  campo                  text not null
                         check (campo in ('direccion', 'codigo_postal', 'poblacion', 'provincia', 'contacto', 'telefono', 'email')),
  valor                  text not null,
  procedencia            text not null check (procedencia in ('MANUAL', 'ENVIO_LIDER', 'FICHA')),
  estado                 text not null default 'VIGENTE' check (estado in ('VIGENTE', 'SUSTITUIDA', 'ANULADA')),
  lider_cambio_despues   boolean not null default false,
  trabajo_id             bigint,  -- FK añadida tras crear `trabajos`
  autor                  uuid references public.usuarios (id),
  creado_en              timestamptz not null default now()
);
create index correcciones_centro_centro_id_idx on public.correcciones_centro (centro_id);
create index correcciones_centro_autor_idx on public.correcciones_centro (autor);
create unique index correcciones_centro_una_vigente_idx
  on public.correcciones_centro (centro_id, campo) where estado = 'VIGENTE';

-- ---------------------------------------------------------------------------
-- 3. Planes y equipos
-- ---------------------------------------------------------------------------

create table public.planes (
  id                    text primary key check (id ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  centro_id             bigint not null references public.centros (id),
  periodicidad_meses    smallint check (periodicidad_meses between 1 and 120),
  nivel_periodicidad    text not null default 'SIN CONFIRMAR'
                        check (nivel_periodicidad in ('CONFIRMADO', 'DOCUMENTADO', 'ESTIMADO', 'SIN CONFIRMAR')),
  -- Situación del cliente: ACTIVO, A RECUPERAR, BAJA, CANAL, TRASPASADO u otras que traiga el Excel.
  situacion             text not null default 'ACTIVO',
  reclama               boolean not null default false,
  validado              boolean not null default false,
  fecha_programada      date,
  nivel_detalle         text not null default 'SIN_CANTIDAD'
                        check (nivel_detalle in ('IDENTIFICADOS', 'CANTIDAD', 'MIXTO', 'SIN_CANTIDAD')),
  cantidad_prevista     integer check (cantidad_prevista >= 0),
  descripcion_equipos   text,
  donde_se_hace         text not null default 'TALLER' check (donde_se_hace in ('TALLER', 'CENTRO')),
  notas                 text,
  activo                boolean not null default true,
  baja_en               timestamptz,
  creado_en             timestamptz not null default now(),
  -- El ID cccc-cc-pp tiene que empezar por el código del cliente y el número del centro:
  -- se comprueba en la carga (no hay subconsultas en CHECK).
  constraint planes_cantidad_coherente check (
    nivel_detalle not in ('CANTIDAD', 'MIXTO') or cantidad_prevista is not null
  )
);
create index planes_centro_id_idx on public.planes (centro_id);

create table public.equipos (
  id                  bigint generated always as identity primary key,
  centro_id           bigint not null references public.centros (id),
  modelo              text,
  numero_serie        text,
  donde_se_mantiene   text not null default 'TALLER' check (donde_se_mantiene in ('TALLER', 'CENTRO')),
  minutos_estimados   integer check (minutos_estimados > 0),
  alta_desde          text not null default 'OFICINA' check (alta_desde in ('OFICINA', 'MOVIL', 'MIGRACION')),
  creado_por          uuid references public.usuarios (id),
  activo              boolean not null default true,
  baja_en             timestamptz,
  creado_en           timestamptz not null default now()
);
create index equipos_centro_id_idx on public.equipos (centro_id);
create index equipos_creado_por_idx on public.equipos (creado_por);

create table public.plan_equipos (
  id         bigint generated always as identity primary key,
  plan_id    text not null references public.planes (id),
  equipo_id  bigint not null references public.equipos (id),
  alta_en    date not null default current_date,
  baja_en    date,
  check (baja_en is null or baja_en >= alta_en)
);
create index plan_equipos_plan_id_idx on public.plan_equipos (plan_id);
create index plan_equipos_equipo_id_idx on public.plan_equipos (equipo_id);
create unique index plan_equipos_vigente_idx
  on public.plan_equipos (plan_id, equipo_id) where baja_en is null;

-- ---------------------------------------------------------------------------
-- 4. Trabajos, alcance y situación de equipos
-- ---------------------------------------------------------------------------

create table public.trabajos (
  id              bigint generated always as identity primary key,
  plan_id         text not null references public.planes (id),
  tipo            text not null check (tipo in ('MANTENIMIENTO', 'REPARACION')),
  estado          text not null default 'ABIERTO' check (estado in ('ABIERTO', 'CERRADO', 'ANULADO')),
  donde_se_hace   text not null default 'TALLER' check (donde_se_hace in ('TALLER', 'CENTRO')),
  tecnico_id      uuid references public.usuarios (id),
  abierto_en      timestamptz not null default now(),
  cerrado_en      timestamptz,
  cerrado_por     uuid references public.usuarios (id),
  notas           text,
  check ((estado = 'CERRADO') = (cerrado_en is not null))
);
create index trabajos_plan_id_idx on public.trabajos (plan_id);
create index trabajos_tecnico_id_idx on public.trabajos (tecnico_id);
create index trabajos_cerrado_por_idx on public.trabajos (cerrado_por);
-- Un solo trabajo abierto por plan y tipo.
create unique index trabajos_uno_abierto_idx
  on public.trabajos (plan_id, tipo) where estado = 'ABIERTO';

alter table public.correcciones_centro
  add constraint correcciones_centro_trabajo_id_fkey foreign key (trabajo_id) references public.trabajos (id);
create index correcciones_centro_trabajo_id_idx on public.correcciones_centro (trabajo_id);

create table public.trabajo_alcance (
  id              bigint generated always as identity primary key,
  trabajo_id      bigint not null references public.trabajos (id),
  tipo_registro   text not null check (tipo_registro in ('INICIAL', 'AJUSTE')),
  nivel_detalle   text not null check (nivel_detalle in ('IDENTIFICADOS', 'CANTIDAD', 'MIXTO', 'SIN_CANTIDAD')),
  cantidad        integer check (cantidad >= 0),       -- null = sin cantidad
  descripcion     text,
  motivo          text,
  autor           uuid references public.usuarios (id),
  creado_en       timestamptz not null default now(),
  check (tipo_registro = 'INICIAL' or length(trim(coalesce(motivo, ''))) > 0)
);
create index trabajo_alcance_trabajo_id_idx on public.trabajo_alcance (trabajo_id);
create index trabajo_alcance_autor_idx on public.trabajo_alcance (autor);
create unique index trabajo_alcance_un_inicial_idx
  on public.trabajo_alcance (trabajo_id) where tipo_registro = 'INICIAL';

-- Una fila por equipo identificado (equipo_id, cantidad = 1) o una fila de
-- «bloque sin identificar» (equipo_id null, cantidad = n). Identificar un equipo
-- del bloque resta 1 al bloque y crea su fila propia.
create table public.trabajo_equipos (
  id              bigint generated always as identity primary key,
  trabajo_id      bigint not null references public.trabajos (id),
  equipo_id       bigint references public.equipos (id),
  cantidad        integer not null default 1 check (cantidad > 0),
  situacion       text not null default 'EN_CLIENTE'
                  check (situacion in ('EN_CLIENTE', 'RECOGIDO', 'EN_TALLER', 'TERMINADO', 'PARCIAL', 'ENTREGADO')),
  terminado_en    date,
  entregado_en    date,
  anulado         boolean not null default false,
  actualizado_por uuid references public.usuarios (id),
  actualizado_en  timestamptz not null default now(),
  check (equipo_id is null or cantidad = 1),
  check (situacion not in ('TERMINADO', 'ENTREGADO') or terminado_en is not null),
  check (situacion <> 'ENTREGADO' or entregado_en is not null)
);
create index trabajo_equipos_trabajo_id_idx on public.trabajo_equipos (trabajo_id);
create index trabajo_equipos_equipo_id_idx on public.trabajo_equipos (equipo_id);
create index trabajo_equipos_actualizado_por_idx on public.trabajo_equipos (actualizado_por);
create unique index trabajo_equipos_equipo_unico_idx
  on public.trabajo_equipos (trabajo_id, equipo_id) where equipo_id is not null and not anulado;

-- ---------------------------------------------------------------------------
-- 5. Servicios y albaranes
-- ---------------------------------------------------------------------------

create table public.servicios (
  id                        bigint generated always as identity primary key,
  plan_id                   text not null references public.planes (id),
  trabajo_id                bigint references public.trabajos (id),
  tipo                      text not null check (tipo in ('MANTENIMIENTO', 'REPARACION')),
  resultado                 text not null check (resultado in ('REALIZADO', 'PARCIAL', 'NO REALIZADO', 'REPROGRAMADO')),
  fecha                     date not null,
  -- Día en que se termina el último equipo del trabajo. Solo REALIZADO + MANTENIMIENTO renueva.
  fecha_renovacion          date,
  periodicidad_confirmada   smallint check (periodicidad_confirmada between 1 and 120),
  origen                    text not null default 'APP'
                            check (origen in ('APP', 'MIGRACION', 'EXTERNO_REVISAR', 'REGISTRO_DIFERIDO')),
  revisar                   boolean not null default false,
  anulado                   boolean not null default false,
  notas                     text,
  creado_por                uuid references public.usuarios (id),
  creado_en                 timestamptz not null default now(),
  check (fecha_renovacion is null or (resultado = 'REALIZADO' and tipo = 'MANTENIMIENTO'))
);
create index servicios_plan_id_idx on public.servicios (plan_id);
create index servicios_trabajo_id_idx on public.servicios (trabajo_id);
create index servicios_creado_por_idx on public.servicios (creado_por);
-- Un solo servicio vigente por trabajo y resultado: rectificar recupera el parcial, no lo duplica.
create unique index servicios_uno_por_resultado_idx
  on public.servicios (trabajo_id, resultado) where trabajo_id is not null and not anulado;

create table public.albaranes (
  id              bigint generated always as identity primary key,
  serie           text not null default '2',
  numero          text not null,
  fecha           date not null,
  cliente_id      bigint references public.clientes (id),
  plan_id         text references public.planes (id),   -- «Su Ref.» del ERP
  unidades        integer,
  importe         numeric(12, 2),
  conceptos       text,
  origen          text not null check (origen in ('HISTORICO', 'IMPORTADO')),
  servicio_id     bigint references public.servicios (id),
  vinculado_en    timestamptz,
  vinculado_por   uuid references public.usuarios (id),
  vinculo_manual  boolean not null default false,
  dias_retraso    integer,
  creado_en       timestamptz not null default now(),
  unique (serie, numero),   -- reimportar el mismo fichero no duplica
  check ((servicio_id is null) = (vinculado_en is null))
);
create index albaranes_cliente_id_idx on public.albaranes (cliente_id);
create index albaranes_plan_id_idx on public.albaranes (plan_id);
create index albaranes_servicio_id_idx on public.albaranes (servicio_id);
create index albaranes_vinculado_por_idx on public.albaranes (vinculado_por);

-- ---------------------------------------------------------------------------
-- 6. Salidas y paradas
-- ---------------------------------------------------------------------------

create table public.salidas (
  id          bigint generated always as identity primary key,
  fecha       date not null,
  tecnico_id  uuid references public.usuarios (id),
  estado      text not null default 'PREPARADA'
              check (estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO', 'CERRADA', 'ANULADA')),
  notas       text,
  creado_por  uuid references public.usuarios (id),
  creado_en   timestamptz not null default now()
);
create index salidas_tecnico_id_idx on public.salidas (tecnico_id);
create index salidas_creado_por_idx on public.salidas (creado_por);
create index salidas_fecha_idx on public.salidas (fecha);

create table public.paradas (
  id                bigint generated always as identity primary key,
  salida_id         bigint not null references public.salidas (id),
  plan_id           text not null references public.planes (id),
  trabajo_id        bigint references public.trabajos (id),
  orden             smallint not null check (orden > 0),
  accion            text not null check (accion in ('RECOGIDA', 'ENTREGA', 'MANTENIMIENTO_CENTRO', 'REPARACION')),
  confirmacion      text not null default 'PENDIENTE'
                    check (confirmacion in ('PENDIENTE', 'CONFIRMADA', 'SIN_RESPUESTA', 'APLAZADA')),
  cita_hora         time,
  resultado         text,
  parada_origen_id  bigint references public.paradas (id),   -- enlace de la visita aplazada
  notas             text,
  creado_en         timestamptz not null default now(),
  unique (salida_id, orden)
);
create index paradas_plan_id_idx on public.paradas (plan_id);
create index paradas_trabajo_id_idx on public.paradas (trabajo_id);
create index paradas_parada_origen_id_idx on public.paradas (parada_origen_id);

-- ---------------------------------------------------------------------------
-- 7. Rectificaciones, eventos y conflictos
-- ---------------------------------------------------------------------------

create table public.rectificaciones (
  id            bigint generated always as identity primary key,
  tabla         text not null check (tabla in ('servicios', 'trabajo_equipos', 'trabajo_alcance', 'paradas', 'albaranes')),
  registro_id   bigint not null,
  sustituto_id  bigint,
  motivo        text not null check (length(trim(motivo)) > 0),
  autor         uuid references public.usuarios (id),
  creado_en     timestamptz not null default now()
);
create index rectificaciones_registro_idx on public.rectificaciones (tabla, registro_id);
create index rectificaciones_autor_idx on public.rectificaciones (autor);

create table public.eventos (
  id               bigint generated always as identity primary key,
  clave_operacion  uuid not null unique,   -- reintentar la misma operación no la duplica
  tipo             text not null,
  tabla            text,
  registro_id      text,
  datos            jsonb not null default '{}',
  origen           text not null check (origen in ('OFICINA', 'MOVIL', 'SISTEMA', 'MIGRACION')),
  autor            uuid references public.usuarios (id),
  ocurrido_en      timestamptz not null default now(),   -- hora del dispositivo
  registrado_en    timestamptz not null default now()    -- hora del servidor
);
create index eventos_autor_idx on public.eventos (autor);
create index eventos_registro_idx on public.eventos (tabla, registro_id);

create table public.conflictos (
  id                 bigint generated always as identity primary key,
  trabajo_id         bigint not null references public.trabajos (id),
  evento_movil_id    bigint not null references public.eventos (id),
  rectificacion_id   bigint references public.rectificaciones (id),
  estado             text not null default 'ABIERTO' check (estado in ('ABIERTO', 'RESUELTO')),
  resolucion         text,
  resuelto_por       uuid references public.usuarios (id),
  resuelto_en        timestamptz,
  creado_en          timestamptz not null default now(),
  check ((estado = 'RESUELTO') = (resuelto_en is not null))
);
create index conflictos_trabajo_id_idx on public.conflictos (trabajo_id);
create index conflictos_evento_movil_id_idx on public.conflictos (evento_movil_id);
create index conflictos_rectificacion_id_idx on public.conflictos (rectificacion_id);
create index conflictos_resuelto_por_idx on public.conflictos (resuelto_por);

-- ---------------------------------------------------------------------------
-- 8. Fotos y ficheros de pedidos
-- ---------------------------------------------------------------------------

create table public.fotos (
  id                bigint generated always as identity primary key,
  ruta_storage      text not null unique,
  tabla             text not null check (tabla in ('equipos', 'trabajo_equipos', 'servicios', 'paradas')),
  registro_id       bigint not null,
  estado_envio      text not null default 'PENDIENTE' check (estado_envio in ('PENDIENTE', 'ENVIADA')),
  clave_operacion   uuid not null unique,
  creado_por        uuid references public.usuarios (id),
  creado_en         timestamptz not null default now()
);
create index fotos_registro_idx on public.fotos (tabla, registro_id);
create index fotos_creado_por_idx on public.fotos (creado_por);

create table public.pedidos_ficheros (
  id              bigint generated always as identity primary key,
  nombre_fichero  text not null unique,
  trabajo_ids     bigint[] not null default '{}',
  estado          text not null default 'GENERADO' check (estado in ('GENERADO', 'IMPORTADO_LIDER', 'ANULADO')),
  generado_por    uuid references public.usuarios (id),
  generado_en     timestamptz not null default now(),
  importado_en    timestamptz,
  check ((estado = 'IMPORTADO_LIDER') = (importado_en is not null))
);
create index pedidos_ficheros_generado_por_idx on public.pedidos_ficheros (generado_por);

-- ---------------------------------------------------------------------------
-- 9. RLS en todas las tablas y sin permisos para anónimos
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'usuarios', 'zonas', 'clientes', 'centros', 'correcciones_centro', 'planes', 'equipos',
    'plan_equipos', 'trabajos', 'trabajo_alcance', 'trabajo_equipos', 'servicios', 'albaranes',
    'salidas', 'paradas', 'rectificaciones', 'eventos', 'conflictos', 'fotos', 'pedidos_ficheros'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end $$;
