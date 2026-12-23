-- KO-MTO · Ciclo anclado (B2): el vencimiento según contrato se separa de la fecha de visita.
-- Decisiones de administración del 21/12/2026. Repositorio público: sin datos.
--
-- QUÉ CAMBIA, EN LLANO
--   Hasta hoy el vencimiento era «último mantenimiento hecho + periodicidad»: adelantar una visita para aprovechar una
--   ruta adelantaba también todas las siguientes. Desde ahora el vencimiento sigue el calendario del contrato:
--     · Una visita hecha dentro del MARGEN (por defecto 90 días antes o después del vencimiento) cuenta para ese
--       vencimiento y el siguiente queda en su mes: vencimiento 15/06/2027, visita 15/04/2027 → próximo 15/06/2028.
--     · Una visita FUERA del margen deja el plan «ciclo por decidir» (prioridad P1). Mientras no se decide, el
--       vencimiento conserva el ancla anterior. Administración decide con fn_plan_ciclo_decidir:
--         MANTENER  → la visita cuenta para el vencimiento pendiente y el siguiente queda en su mes;
--         REINICIAR → el ciclo vuelve a empezar desde el día de esa visita (como se hacía hasta hoy).
--     · planes.fecha_programada es solo la visita: un plan VENCIDO con visita futura SIGUE VENCIDO (con su
--       prioridad). «PROGRAMADO» queda solo para los planes que no están vencidos.
--
-- UN SOLO SITIO PARA EL CÁLCULO (regla del proyecto, AGENTS.md)
--   Todo el cálculo (vencimiento, días, estado, prioridad y, ahora, el recorrido del ciclo) sigue DENTRO de
--   fn_vencimientos(p_hoy). No hay funciones auxiliares de cálculo: el recorrido es una consulta recursiva en su propio
--   cuerpo. fn_vencimientos conserva sus 14 columnas, en el mismo orden, y AÑADE al final las del ciclo (fecha de
--   visita, base y número del ciclo, margen, ciclo por decidir). Lo demás se deriva de ella:
--     · v_vencimientos, v_panel_oficina y v_equipos_situacion: idénticas (se vuelven a crear con su misma definición,
--       opciones, comentarios y permisos, leídos de la base: hay que quitarlas un momento para cambiar las columnas);
--     · v_vencimientos_ciclo (nueva): las columnas del ciclo de fn_vencimientos a fecha de hoy;
--     · fn_plan_ciclo_decidir: lee fn_vencimientos antes y después de decidir.
--   fn_ciclo_ajustes solo LEE los ajustes (ajustes_empresa solo la lee la oficina y el técnico también necesita estos
--   números); no calcula nada.
--
-- DÓNDE ESTÁ EL ANCLA (lo más simple que cumple)
--   No se guarda una fecha de vencimiento por plan que haya que ir moviendo. Se guarda:
--     · ajustes_empresa.ciclo_desde: el día en que entra la regla (el de esta migración). Todo lo registrado con
--       fecha hasta ese día se calcula EXACTAMENTE como antes: el ancla inicial de cada plan es su último
--       mantenimiento hasta ese día (base), y su vencimiento, base + periodicidad (el mismo que daba fn_vencimientos).
--     · plan_ciclo_decisiones: las decisiones de administración (una por visita fuera de margen), con evento.
--   El vencimiento vigente se CALCULA recorriendo, en orden, los mantenimientos realizados posteriores a ciclo_desde.
--   Así anular o rectificar un servicio lo recalcula todo solo, sin disparadores ni datos que arreglar, y un reintento
--   no puede renovar dos veces. Vencimiento n-ésimo = base + n × periodicidad, con make_interval (fin de mes como
--   hasta ahora: 31/01 + 1 mes = 28/02) y SIN arrastrar el recorte de fin de mes (31/01 → 28/02 → 31/03).
--
-- CÓMO AVANZA (para cada mantenimiento REALIZADO, no anulado, posterior a ciclo_desde y hasta hoy; en orden)
--   1. Si administración decidió sobre esa visita: MANTENER o REINICIAR, como arriba.
--   2. Si cae dentro del margen del vencimiento PENDIENTE (el más antiguo sin cubrir): lo cubre y avanza uno.
--   3. Si cae dentro del margen del último ciclo ya cubierto (de su vencimiento o de la visita que lo cubrió): es el
--      mismo ciclo (otra visita, reapertura, rectificación) y no renueva otra vez.
--   4. Si no: «ciclo por decidir». No cambia nada hasta que administración decide.
--   5. CAMBIO DE PERIODICIDAD (hallazgo P1 de la revisión de 53a9ae7): si esa visita confirma una periodicidad
--      distinta, el cambio vale DESDE ESA VISITA, nunca hacia atrás. Primero se resuelve la visita con la periodicidad
--      que estaba en vigor (pasos 1–4) y después el ciclo vuelve a contar con la nueva desde el último vencimiento
--      cubierto (o la base). Los ciclos ya cubiertos no se reinterpretan ni se reabren como atrasados.
--      Ejemplo: base 15/06/2026 anual; visita 15/06/2027 (cubre); visita 15/06/2028 confirma 6 meses (cubre el
--      15/06/2028) → siguiente vencimiento 15/12/2028, sin nada por decidir.
--      Si la visita que confirma la periodicidad queda por decidir, el cambio espera a la decisión: mientras tanto el
--      vencimiento pendiente se conserva (no se oculta el atraso).
--      Lo mismo con un cambio hecho en la ficha del plan (Datos): vale desde el día en que se hizo (lo anota el
--      disparador planes_periodicidad_cambio en plan_periodicidad_cambios), nunca hacia atrás. Como siempre, la
--      periodicidad confirmada en una visita manda sobre la del plan.
--      Con recorrido, periodicidad_aplicada devuelve la que de verdad usa el cálculo.
--   Solo renueva MANTENIMIENTO REALIZADO no anulado (reparación, incidencia, recogida, entrega... no). Un albarán
--   histórico solo cuenta hasta ciclo_desde (es historia de antes de la app).
--   Un plan sin ningún mantenimiento (FALTA FECHA) empieza su ciclo con el primero, como hasta ahora.
--   La periodicidad con la que empieza el recorrido es la que estaba en vigor el día ciclo_desde: la confirmada en el
--   último mantenimiento hasta ese día; si no hay, la que tenía el plan ese día; si tampoco, 12.
--
-- VARIOS CICLOS ATRASADOS
--   Una sola visita no da por hechos los ciclos anteriores: solo se cubre automáticamente el vencimiento pendiente
--   más antiguo. Si el plan tiene dos vencimientos sin cubrir, la visita cae fuera del margen del más antiguo y el
--   plan queda «ciclo por decidir». MANTENER cubre solo ese ciclo (el plan sigue VENCIDO si el siguiente también
--   pasó); REINICIAR empieza el ciclo en la visita. Lo que no se cubre se ve: queda vencido.
--
-- MARGEN Y «PRÓXIMO» (R6: nada fijo en el código; se leen de ajustes_empresa)
--   · ciclo_margen_dias (90): margen del ciclo, antes o después, sin autorización.
--     Limitado en periodicidades cortas para que dos ciclos no se toquen: como mucho, la mitad del periodo más corto
--     posible de esa periodicidad menos un día. 1 mes → 13 días; 2 → 28; 3 → 43; 4 → 59; 6 → 89; 12 o más → 90.
--   · aviso_proximo_dias (45): «PRÓXIMO» es un aviso para planificar, no el margen del ciclo; se separa y sigue en 45
--     para que ningún estado cambie el día de la migración.
--   · resultado_antes_dias (45): un resultado registrado desde estos días antes de la fecha programada cuenta como
--     atendida (el otro 45 que estaba escrito en el código). Mismo valor que antes.
--   Cambiar el margen recalcula el recorrido (las decisiones ya tomadas se respetan).
--
-- COMPATIBILIDAD
--   Las 14 primeras columnas de fn_vencimientos(date) y las vistas que la usan no cambian. El día de la migración no
--   cambia ningún vencimiento (pruebas 097 y ensayo del PR); el único cambio de estado es el decidido (un vencido
--   con visita futura sigue VENCIDO en vez de PROGRAMADO).
--   Vuelta atrás: supabase/vueltas/vuelta_20261221230000_ciclo_anclado.sql (no borra eventos).

-- ---------------------------------------------------------------------------- Ajustes (una fila)
alter table public.ajustes_empresa
  add column ciclo_margen_dias    smallint not null default 90 check (ciclo_margen_dias between 0 and 180),
  add column aviso_proximo_dias   smallint not null default 45 check (aviso_proximo_dias between 0 and 365),
  add column resultado_antes_dias smallint not null default 45 check (resultado_antes_dias between 0 and 365),
  add column ciclo_desde          date;
comment on column public.ajustes_empresa.ciclo_margen_dias is
  'Margen del ciclo (días antes o después del vencimiento) en que una visita cuenta para ese vencimiento sin moverlo.';
comment on column public.ajustes_empresa.aviso_proximo_dias is
  'Días antes del vencimiento en que el plan pasa a PRÓXIMO (aviso para planificar; no es el margen del ciclo).';
comment on column public.ajustes_empresa.resultado_antes_dias is
  'Un resultado registrado desde estos días antes de la fecha programada cuenta para esa fecha.';
comment on column public.ajustes_empresa.ciclo_desde is
  'Día en que entra el ciclo anclado: lo registrado con fecha hasta este día se calcula como antes. Vacío: como antes.';
-- Hoy en Madrid: lo que ya existe no cambia (ninguna fecha se mueve el día de la migración).
update public.ajustes_empresa set ciclo_desde = (now() at time zone 'Europe/Madrid')::date
 where id;  -- pg_safeupdate: todo UPDATE lleva WHERE (fila única de ajustes)

-- ---------------------------------------------------------------------------- Decisiones de administración
create table public.plan_ciclo_decisiones (
  id           bigint generated always as identity primary key,
  plan_id      text not null references public.planes (id),
  servicio_id  bigint not null references public.servicios (id),
  decision     text not null check (decision in ('MANTENER', 'REINICIAR')),
  motivo       text,
  autor        uuid references public.usuarios (id),
  creado_en    timestamptz not null default now()
);
create unique index plan_ciclo_decisiones_servicio_idx on public.plan_ciclo_decisiones (servicio_id);
create index plan_ciclo_decisiones_plan_idx on public.plan_ciclo_decisiones (plan_id);
create index plan_ciclo_decisiones_autor_idx on public.plan_ciclo_decisiones (autor);
comment on table public.plan_ciclo_decisiones is
  'Ciclo anclado: qué decidió administración con cada visita hecha fuera del margen (MANTENER o REINICIAR). Solo se escribe con fn_plan_ciclo_decidir.';
alter table public.plan_ciclo_decisiones enable row level security;
-- Oficina y técnico la leen: así los dos ven el mismo vencimiento y la misma prioridad (como con los servicios).
create policy oficina_lee on public.plan_ciclo_decisiones for select to authenticated using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.plan_ciclo_decisiones for select to authenticated using ((select public.fn_es_tecnico()));
revoke all on public.plan_ciclo_decisiones from public, anon, authenticated;
grant select on public.plan_ciclo_decisiones to authenticated;

-- ---------------------------------------------------------------------------- Cambios de periodicidad en la ficha
-- Un cambio de periodicidad hecho en la ficha del plan (Datos) no tiene visita que lo feche. Para aplicarlo desde su
-- fecha, y no hacia atrás sobre ciclos ya cubiertos, se anota aquí (anterior, nueva y día) con un disparador, venga de
-- donde venga el cambio. Solo lo escribe el disparador. Lo leen oficina y técnico (lo usa fn_vencimientos).
create table public.plan_periodicidad_cambios (
  id           bigint generated always as identity primary key,
  plan_id      text not null references public.planes (id),
  anterior     smallint,
  nueva        smallint,
  fecha        date not null,
  autor        uuid,
  creado_en    timestamptz not null default now()
);
create index plan_periodicidad_cambios_plan_idx on public.plan_periodicidad_cambios (plan_id, fecha);
comment on table public.plan_periodicidad_cambios is
  'Ciclo anclado: cambios de periodicidad hechos en la ficha del plan, con su fecha; el vencimiento los aplica desde ese día. Solo los escribe el disparador planes_periodicidad_cambio.';
alter table public.plan_periodicidad_cambios enable row level security;
create policy oficina_lee on public.plan_periodicidad_cambios for select to authenticated using ((select public.fn_es_oficina()));
create policy tecnico_lee on public.plan_periodicidad_cambios for select to authenticated using ((select public.fn_es_tecnico()));
revoke all on public.plan_periodicidad_cambios from public, anon, authenticated;
grant select on public.plan_periodicidad_cambios to authenticated;

create function public.fn_plan_periodicidad_registrar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.plan_periodicidad_cambios (plan_id, anterior, nueva, fecha, autor)
  values (new.id, old.periodicidad_meses, new.periodicidad_meses, (now() at time zone 'Europe/Madrid')::date, auth.uid());
  return null;
end $$;
revoke all on function public.fn_plan_periodicidad_registrar() from public, anon, authenticated;
create trigger planes_periodicidad_cambio
  after update of periodicidad_meses on public.planes
  for each row when (old.periodicidad_meses is distinct from new.periodicidad_meses)
  execute function public.fn_plan_periodicidad_registrar();

-- ---------------------------------------------------------------------------- Lectura de los ajustes
-- Los ajustes de la empresa solo los lee la oficina; estos cuatro números los necesita el cálculo de cualquiera.
create function public.fn_ciclo_ajustes(
  out margen_dias integer, out aviso_proximo_dias integer, out resultado_antes_dias integer, out ciclo_desde date)
language sql stable security definer set search_path = '' as $$
  select coalesce(max(a.ciclo_margen_dias), 90), coalesce(max(a.aviso_proximo_dias), 45),
         coalesce(max(a.resultado_antes_dias), 45), max(a.ciclo_desde)
  from public.ajustes_empresa a;
$$;
revoke all on function public.fn_ciclo_ajustes() from public, anon;
grant execute on function public.fn_ciclo_ajustes() to authenticated;


-- ---------------------------------------------------------------------------- Vistas que dependen de fn_vencimientos
-- Para añadir columnas a fn_vencimientos hay que quitarla y volver a crearla, y con ella las vistas que la usan
-- (v_vencimientos y las que se apoyan en ella). Se guardan aquí, LEÍDAS DE LA BASE (definición, opciones, comentario,
-- dueño y permisos), y se vuelven a crear idénticas justo después. Así no se copia a mano ninguna definición que otra
-- migración pueda haber cambiado. Si algo que no sea una vista depende de ellas, la migración se para sin tocar nada.
create temp table ciclo_vistas_rehacer as
with recursive dep(oid, nivel) as (
  select rw.ev_class, 1
  from pg_catalog.pg_depend d
  join pg_catalog.pg_rewrite rw on rw.oid = d.objid
  where d.classid = 'pg_catalog.pg_rewrite'::regclass
    and d.refclassid = 'pg_catalog.pg_proc'::regclass
    and d.refobjid = 'public.fn_vencimientos(date)'::regprocedure
  union
  select rw.ev_class, dep.nivel + 1
  from dep
  join pg_catalog.pg_depend d on d.refclassid = 'pg_catalog.pg_class'::regclass and d.refobjid = dep.oid
  join pg_catalog.pg_rewrite rw on rw.oid = d.objid and d.classid = 'pg_catalog.pg_rewrite'::regclass
  where rw.ev_class <> dep.oid
)
select c.oid as oid_antes, c.oid::regclass::text as nombre, max(dep.nivel) as nivel, c.relkind,
       pg_catalog.pg_get_viewdef(c.oid) as definicion, c.reloptions, c.relacl, c.relowner,
       pg_catalog.obj_description(c.oid, 'pg_class') as comentario,
       (select jsonb_object_agg(a.attname, ds.description)
          from pg_catalog.pg_description ds
          join pg_catalog.pg_attribute a on a.attrelid = ds.objoid and a.attnum = ds.objsubid
         where ds.classoid = 'pg_catalog.pg_class'::regclass and ds.objoid = c.oid and ds.objsubid > 0) as comentarios_columnas
from dep join pg_catalog.pg_class c on c.oid = dep.oid
group by c.oid;

do $$
declare v_n integer;
begin
  if exists (select 1 from ciclo_vistas_rehacer where relkind <> 'v') then
    raise exception 'ciclo anclado: hay algo que no es una vista normal apoyado en fn_vencimientos; se para sin tocar nada';
  end if;
  -- Nada más que esas vistas puede depender de fn_vencimientos ni de ellas (funciones con cuerpo SQL, disparadores…).
  select count(*) into v_n
  from pg_catalog.pg_depend d
  where d.deptype = 'n'
    and ((d.refclassid = 'pg_catalog.pg_proc'::regclass and d.refobjid = 'public.fn_vencimientos(date)'::regprocedure)
         or (d.refclassid = 'pg_catalog.pg_class'::regclass and d.refobjid in (select oid_antes from ciclo_vistas_rehacer)))
    and not (d.classid = 'pg_catalog.pg_rewrite'::regclass
             and (select rw.ev_class from pg_catalog.pg_rewrite rw where rw.oid = d.objid) in (select oid_antes from ciclo_vistas_rehacer));
  if v_n > 0 then
    raise exception 'ciclo anclado: % objetos que no son estas vistas dependen de fn_vencimientos o de ellas; se para sin tocar nada', v_n;
  end if;
end $$;

drop function public.fn_vencimientos(date) cascade;   -- solo arrastra las vistas guardadas arriba (comprobado)

-- ---------------------------------------------------------------------------- fn_vencimientos: el ÚNICO cálculo
-- Mismas reglas que 20261213030000 salvo las marcadas «ciclo anclado». Las 14 primeras columnas, igual que antes.
create function public.fn_vencimientos(p_hoy date)
returns table (
  plan_id                    text,
  centro_id                  bigint,
  situacion                  text,
  reclama                    boolean,
  nivel_periodicidad         text,
  activo                     boolean,
  ultimo_servicio_vigente    date,
  periodicidad_aplicada      smallint,
  periodicidad_origen        text,
  vencimiento                date,
  dias                       integer,
  estado                     text,
  prioridad                  text,
  activo_efectivo            boolean,
  -- Ciclo anclado (21/12/2026): solo se AÑADEN columnas al final.
  fecha_visita               date,      -- planes.fecha_programada: la visita, aparte del vencimiento
  ciclo_base                 date,      -- desde dónde cuenta el ciclo vigente
  ciclo_numero               integer,   -- vencimiento = ciclo_base + ciclo_numero × periodicidad
  margen_dias                integer,   -- margen efectivo del plan (días antes o después del vencimiento)
  ciclo_por_decidir          boolean,
  servicio_por_decidir       bigint,    -- la visita más antigua fuera del margen sin decidir
  fecha_por_decidir          date,
  visitas_por_decidir        integer
)
language sql
stable
security invoker
set search_path = ''
-- El planificador sobrestima el recorrido recursivo y activaba JIT: compilar costaba ~3 s frente a ~0,3 s del cálculo
-- con 4.000 planes ficticios. Sin JIT, el resultado es el mismo.
set jit = off
as $$
  with recursive   -- «recursive» solo por el recorrido del ciclo (más abajo)
  -- Ajustes del ciclo (solo lectura; ver fn_ciclo_ajustes).
  aj as (select * from public.fn_ciclo_ajustes()),
  -- Servicios que renuevan: solo REALIZADO + MANTENIMIENTO, no anulados.
  -- Fecha que renueva: el día en que se terminó el último equipo (fecha_renovacion);
  -- en servicios sin ese dato (históricos), su fecha.
  renovaciones as (
    select s.plan_id, coalesce(s.fecha_renovacion, s.fecha) as fecha
    from public.servicios s
    where s.resultado = 'REALIZADO'
      and s.tipo = 'MANTENIMIENTO'
      and not s.anulado
    union all
    -- Albaranes históricos anteriores a la app (alimentan el último servicio, como en el Excel).
    -- Un albarán vinculado a un servicio no renueva por su cuenta: manda el servicio
    -- (su fecha de renovación y su anulación). Maestro §5.
    select a.plan_id, a.fecha
    from public.albaranes a
    where a.origen = 'HISTORICO'
      and a.plan_id is not null
      and a.servicio_id is null
  ),
  -- Último servicio vigente (el dato de siempre: la última visita real hasta p_hoy).
  ultimo as (
    select r.plan_id, max(r.fecha) as fecha
    from renovaciones r
    where r.fecha between date '2000-01-01' and p_hoy   -- una fecha futura no cuenta
    group by r.plan_id
  ),
  -- Ciclo anclado: base = último hasta ciclo_desde (hasta p_hoy si no hay ciclo_desde o si p_hoy es anterior).
  base_ciclo as (
    select r.plan_id, max(r.fecha) as fecha
    from renovaciones r cross join aj
    where r.fecha between date '2000-01-01' and least(p_hoy, coalesce(aj.ciclo_desde, p_hoy))
    group by r.plan_id
  ),
  -- Periodicidad confirmada en el último MANTENIMIENTO REALIZADO (hasta p_hoy) que la trae.
  confirmada as (
    select distinct on (s.plan_id)
           s.plan_id, s.periodicidad_confirmada
    from public.servicios s
    where s.resultado = 'REALIZADO'
      and s.tipo = 'MANTENIMIENTO'   -- #360 (P1-01): una reparación no confirma periodicidad
      and not s.anulado
      and s.periodicidad_confirmada is not null
      and coalesce(s.fecha_renovacion, s.fecha) <= p_hoy
    order by s.plan_id, coalesce(s.fecha_renovacion, s.fecha) desc, s.id desc
  ),
  -- Ciclo anclado: la periodicidad en vigor el día ciclo_desde (con la que empieza el recorrido).
  confirmada_desde as (
    select distinct on (s.plan_id)
           s.plan_id, s.periodicidad_confirmada
    from public.servicios s cross join aj
    where s.resultado = 'REALIZADO'
      and s.tipo = 'MANTENIMIENTO'
      and not s.anulado
      and s.periodicidad_confirmada is not null
      and coalesce(s.fecha_renovacion, s.fecha) <= least(p_hoy, coalesce(aj.ciclo_desde, p_hoy))
    order by s.plan_id, coalesce(s.fecha_renovacion, s.fecha) desc, s.id desc
  ),
  -- Ciclo anclado: cambios de periodicidad hechos en la ficha del plan (sin visita), con su fecha (los anota el
  -- disparador planes_periodicidad_cambio). El primero posterior a ciclo_desde dice qué periodicidad tenía el plan ese día.
  cambios_plan as (
    select pc.plan_id, pc.id, pc.fecha, pc.anterior::integer as anterior, pc.nueva::integer as nueva
    from public.plan_periodicidad_cambios pc
    cross join aj
    where aj.ciclo_desde is not null
      and pc.fecha > aj.ciclo_desde
      and pc.fecha <= p_hoy
  ),
  plan_en_desde as (
    select distinct on (cp.plan_id) cp.plan_id, cp.anterior
    from public.plan_periodicidad_cambios cp
    cross join aj
    where aj.ciclo_desde is not null and cp.fecha > aj.ciclo_desde
    order by cp.plan_id, cp.fecha, cp.id
  ),
  -- Ciclo anclado: lo que se recorre, en orden. Mantenimientos posteriores a ciclo_desde (hasta p_hoy), con la decisión
  -- de administración si la hay y la periodicidad que confirman; y los cambios de periodicidad del plan, en su fecha
  -- (después de las visitas del mismo día).
  pasos as (
    select q.*, row_number() over (partition by q.plan_id order by q.fecha, q.orden, q.id) as n
    from (
      select s.plan_id, 'VISITA'::text as clase, 0 as orden, s.id, coalesce(s.fecha_renovacion, s.fecha) as fecha,
             s.periodicidad_confirmada::integer as pc, dc.decision, null::integer as nueva
      from public.servicios s
      cross join aj
      left join public.plan_ciclo_decisiones dc on dc.servicio_id = s.id
      where aj.ciclo_desde is not null
        and s.resultado = 'REALIZADO'
        and s.tipo = 'MANTENIMIENTO'
        and not s.anulado
        and coalesce(s.fecha_renovacion, s.fecha) > aj.ciclo_desde
        and coalesce(s.fecha_renovacion, s.fecha) <= p_hoy
      union all
      select c.plan_id, 'PLAN', 1, c.id, c.fecha, null, null, c.nueva
      from cambios_plan c
    ) q
  ),
  -- Avisos abiertos (#113): una INCIDENCIA hace que el plan reclame; una INCIDENCIA o un
  -- PEDIDO_MANTENIMIENTO lo ponen en P1 mientras sigan abiertos. La reclamación del Excel se respeta.
  -- Solo los indicadores, calculados sin los permisos de fila de avisos: así oficina y técnico
  -- ven la misma prioridad para el mismo plan, y el técnico sigue sin ver el detalle del aviso.
  avisos_abiertos as (
    select e.plan_id, e.incidencia, e.p1 from public.fn_avisos_efecto(p_hoy) e
  ),
  base as (
    select
      p.id                    as plan_id,
      p.centro_id,
      p.situacion,
      (p.reclama or coalesce(av.incidencia, false)) as reclama,
      coalesce(av.p1, false)  as aviso_p1,
      p.nivel_periodicidad,
      p.activo,
      (p.activo and ce.activo and cl.activo) as activo_efectivo,
      p.fecha_programada,
      u.fecha                 as ultimo_servicio_vigente,
      bc.fecha                as base_fecha,
      exists (select 1 from pasos v where v.plan_id = p.id and v.clase = 'VISITA') as recorre,
      coalesce(c.periodicidad_confirmada, p.periodicidad_meses, 12::smallint) as periodicidad_aplicada,
      -- Ciclo anclado: con qué empieza el recorrido (lo que estaba en vigor el día ciclo_desde).
      cd.periodicidad_confirmada::integer as conf_inicial,
      (case when pd.plan_id is not null then pd.anterior else p.periodicidad_meses end)::integer as plan_inicial,
      coalesce(cd.periodicidad_confirmada,
               case when pd.plan_id is not null then pd.anterior else p.periodicidad_meses end, 12::smallint)::integer as periodicidad_inicial,
      case
        when c.periodicidad_confirmada is not null then 'SERVICIO'
        when p.periodicidad_meses is not null then 'PLAN'
        else 'POR DEFECTO (12)'
      end                     as periodicidad_origen
    from public.planes p
    join public.centros ce on ce.id = p.centro_id
    join public.clientes cl on cl.id = ce.cliente_id
    left join ultimo u on u.plan_id = p.id
    left join base_ciclo bc on bc.plan_id = p.id
    left join confirmada c on c.plan_id = p.id
    left join confirmada_desde cd on cd.plan_id = p.id
    left join plan_en_desde pd on pd.plan_id = p.id
    left join avisos_abiertos av on av.plan_id = p.id
  ),
  -- Ciclo anclado: margen efectivo de cada periodicidad que aparece (el configurado, limitado a la mitad del periodo
  -- más corto posible de esos meses menos un día, para que el margen de un vencimiento no toque el del siguiente).
  margenes as (
    select q.p,
           least(aj.margen_dias,
                 (select min((g.d + make_interval(months => q.p))::date - g.d::date)
                    from generate_series(timestamp '2001-01-01', timestamp '2004-12-01', interval '1 month') g(d)) / 2 - 1
           ) as margen
    from (select b.periodicidad_aplicada::integer as p from base b
          union select b.periodicidad_inicial from base b
          union select v.pc from pasos v where v.pc is not null
          union select v.nueva from pasos v where v.nueva is not null) q
    cross join aj
  ),
  -- Ciclo anclado: recorrido, paso a paso (ver la cabecera de la migración 20261221230000).
  -- Estado: base y número del ciclo (vencimiento pendiente = base + k × p), periodicidad en vigor (p) y de dónde sale
  -- (pconf: la confirmada en la última visita aceptada; pplan: la del plan en ese momento; manda pconf, luego pplan,
  -- luego 12, como siempre), vencimiento del último ciclo cubierto y visita que lo cubrió, y la primera por decidir.
  recorrido (plan_id, n, base, k, p, pconf, pplan, cubierto, visita, sp_id, sp_fecha, sp_n) as (
    select b.plan_id, 0::bigint, b.base_fecha, 1, b.periodicidad_inicial, b.conf_inicial, b.plan_inicial,
           b.base_fecha, b.base_fecha, null::bigint, null::date, 0
    from base b
    where b.recorre
    union all
    select r.plan_id, v.n,
           case when x.cambia then y.cubierto else y.base end,
           case when x.cambia then 1 else y.k end,
           x.p_nueva,
           z.pconf, z.pplan,
           y.cubierto, y.visita,
           coalesce(r.sp_id, case when a.accion = 'DECIDIR' then v.id end),
           coalesce(r.sp_fecha, case when a.accion = 'DECIDIR' then v.fecha end),
           r.sp_n + case when a.accion = 'DECIDIR' then 1 else 0 end
    from recorrido r
    join pasos v on v.plan_id = r.plan_id and v.n = r.n + 1
    cross join lateral (
      select (r.base + make_interval(months => r.k * r.p))::date as pendiente,
             (select m.margen from margenes m where m.p = r.p) as margen
    ) d
    cross join lateral (
      select case
        when v.clase = 'PLAN' then 'PLAN'                 -- cambio en la ficha del plan: no cubre nada
        when r.base is null then 'INICIO'                 -- primer mantenimiento del plan: empieza el ciclo
        when v.decision = 'MANTENER' then 'CUBRE'
        when v.decision = 'REINICIAR' then 'REINICIA'
        when abs(v.fecha - d.pendiente) <= d.margen then 'CUBRE'
        when abs(v.fecha - r.cubierto) <= d.margen or abs(v.fecha - r.visita) <= d.margen then 'MISMO'   -- no renueva dos veces
        else 'DECIDIR'
      end as accion
    ) a
    cross join lateral (
      select
        case when a.accion in ('INICIO', 'REINICIA') then v.fecha else r.base end as base,
        case when a.accion in ('INICIO', 'REINICIA') then 1 when a.accion = 'CUBRE' then r.k + 1 else r.k end as k,
        case when a.accion in ('INICIO', 'REINICIA') then v.fecha when a.accion = 'CUBRE' then d.pendiente else r.cubierto end as cubierto,
        case when a.accion in ('INICIO', 'REINICIA', 'CUBRE') then v.fecha else r.visita end as visita
    ) y
    -- Periodicidad desde este paso. Confirmada en la visita: vale desde aquí, salvo si la visita queda por decidir
    -- (entonces espera a la decisión y el vencimiento pendiente se conserva). Cambiada en la ficha: desde su fecha.
    cross join lateral (
      select case when v.clase = 'VISITA' and v.pc is not null and a.accion <> 'DECIDIR' then v.pc else r.pconf end as pconf,
             case when v.clase = 'PLAN' then v.nueva else r.pplan end as pplan
    ) z
    -- Si cambia, el ciclo cuenta con la nueva desde el último vencimiento cubierto: lo cubierto no se reinterpreta.
    cross join lateral (
      select coalesce(z.pconf, z.pplan, 12) as p_nueva, coalesce(z.pconf, z.pplan, 12) <> r.p as cambia
    ) x
  ),
  ciclo as (
    select distinct on (r.plan_id) r.*
    from recorrido r
    order by r.plan_id, r.n desc
  ),
  -- Resultado registrado desde resultado_antes_dias (45) antes de la fecha programada (solo si ya pasó).
  tras_programada as (
    select
      p.id as plan_id,
      bool_or(s.resultado = 'REALIZADO' and s.tipo = 'MANTENIMIENTO') as hay_realizado,
      bool_or(s.resultado in ('NO REALIZADO', 'REPROGRAMADO'))        as hay_no_realizado,
      bool_or(s.resultado = 'PARCIAL')                                 as hay_parcial
    from public.planes p
    cross join aj
    join public.servicios s
      on s.plan_id = p.id
     and not s.anulado
     and coalesce(s.fecha_renovacion, s.fecha) between p.fecha_programada - aj.resultado_antes_dias and p_hoy
    where p.fecha_programada is not null
      and p.fecha_programada < p_hoy
    group by p.id
  ),
  -- Un PARCIAL vigente posterior a la última renovación deja el plan en PARCIAL — COMPLETAR
  -- (y conserva el vencimiento). Encargo #11.
  parcial_abierto as (
    select distinct s.plan_id
    from public.servicios s
    left join ultimo u on u.plan_id = s.plan_id
    where s.resultado = 'PARCIAL'
      and not s.anulado
      and s.fecha <= p_hoy
      and (u.fecha is null or s.fecha > u.fecha)
      -- Un parcial deja de estar abierto cuando su trabajo ya tiene un REALIZADO vigente
      -- (p. ej. una reparación completada, que no renueva).
      and not exists (
        select 1 from public.servicios r
        where s.trabajo_id is not null
          and r.trabajo_id = s.trabajo_id
          and r.resultado = 'REALIZADO'
          and not r.anulado
          and r.fecha <= p_hoy
      )
  ),
  calculo as (
    select
      b.*,
      -- Sin mantenimientos posteriores a ciclo_desde: base + periodicidad, como siempre (FECHA.MES: suma meses y
      -- ajusta a fin de mes, 31/01 + 1 mes = 28/02). Con ellos, lo que da el recorrido (ciclo anclado).
      case when b.recorre then cp.base else b.base_fecha end as ciclo_base,
      case when b.recorre then cp.k else 1 end              as ciclo_numero,
      case when b.recorre then (cp.base + make_interval(months => cp.k * cp.p))::date
           else (b.base_fecha + make_interval(months => b.periodicidad_aplicada))::date end as vencimiento,
      -- Con recorrido, la periodicidad que de verdad aplica (una confirmada en una visita por decidir aún no aplica).
      case when b.recorre then cp.p::smallint else b.periodicidad_aplicada end as periodicidad_efectiva,
      case when not b.recorre then b.periodicidad_origen
           when cp.pconf is not null then 'SERVICIO'
           when cp.pplan is not null then 'PLAN'
           else 'POR DEFECTO (12)' end                      as periodicidad_origen_efectiva,
      cp.sp_id                                               as servicio_por_decidir,
      cp.sp_fecha                                            as fecha_por_decidir,
      coalesce(cp.sp_n, 0)                                   as visitas_por_decidir,
      mg.margen                                              as margen_dias,   -- el de la periodicidad con que se calcula
      t.hay_realizado,
      t.hay_no_realizado,
      t.hay_parcial,
      (pa.plan_id is not null) as parcial_abierto
    from base b
    left join ciclo cp on cp.plan_id = b.plan_id
    left join margenes mg on mg.p = case when b.recorre then cp.p else b.periodicidad_aplicada end
    left join tras_programada t on t.plan_id = b.plan_id
    left join parcial_abierto pa on pa.plan_id = b.plan_id
  ),
  estados as (
    select
      k.*,
      (k.vencimiento - p_hoy)::integer as dias,
      (k.servicio_por_decidir is not null) as por_decidir,
      case
        when k.situacion in ('BAJA', 'CANAL', 'TRASPASADO') then '—'
        -- Con fecha programada (maestro §2). Ciclo anclado (decisión 3): PROGRAMADO solo si el plan NO está vencido;
        -- un vencido con visita sigue el cálculo de siempre sin fecha programada (VENCIDO, o PARCIAL si lo hay).
        when k.fecha_programada >= p_hoy and not coalesce(k.vencimiento < p_hoy, false) then 'PROGRAMADO'
        when k.fecha_programada < p_hoy and not coalesce(k.hay_realizado, false) then
          case
            when coalesce(k.hay_no_realizado, false) then 'NO REALIZADO — REPROGRAMAR'
            when coalesce(k.hay_parcial, false)      then 'PARCIAL — COMPLETAR'
            else 'PENDIENTE DE RESULTADO'
          end
        -- Trabajo empezado y no completado: PARCIAL — COMPLETAR, sin mover el vencimiento.
        when k.parcial_abierto then 'PARCIAL — COMPLETAR'
        -- Sin fecha programada, o programada y ya realizada: estado por días.
        when k.ultimo_servicio_vigente is null then 'FALTA FECHA'
        when k.vencimiento - p_hoy < 0 then 'VENCIDO'
        when k.vencimiento - p_hoy <= (select aj.aviso_proximo_dias from aj) then 'PRÓXIMO'   -- el día del vencimiento es PRÓXIMO
        else 'AL DÍA'
      end as estado
    from calculo k
  )
  select
    r.plan_id, r.centro_id, r.situacion, r.reclama, r.nivel_periodicidad, r.activo,
    r.ultimo_servicio_vigente, r.periodicidad_efectiva, r.periodicidad_origen_efectiva, r.vencimiento,
    r.dias, r.estado,
    -- Prioridad (maestro §2), en este orden. Un aviso abierto de incidencia o de pedido: P1 (#113).
    -- Ciclo por decidir (ciclo anclado): P1, como cualquier cosa que espera una decisión de la oficina.
    case
      when r.reclama or r.aviso_p1 or r.por_decidir then 'P1'
      when r.estado in ('PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR', 'PARCIAL — COMPLETAR') then 'P1'
      when r.estado in ('AL DÍA', 'PROGRAMADO', 'FALTA FECHA', '—') then null
      when r.situacion = 'ACTIVO' then
        case when r.estado = 'VENCIDO' and r.nivel_periodicidad <> 'SIN CONFIRMAR' then 'P1' else 'P2' end
      when r.situacion = 'A RECUPERAR' then 'P3'
      else 'P4'
    end as prioridad,
    r.activo_efectivo,
    r.fecha_programada, r.ciclo_base, r.ciclo_numero, r.margen_dias, r.por_decidir,
    r.servicio_por_decidir, r.fecha_por_decidir, r.visitas_por_decidir
  from estados r;
$$;
revoke all on function public.fn_vencimientos(date) from public, anon;
grant execute on function public.fn_vencimientos(date) to authenticated;

-- ---------------------------------------------------------------------------- Las vistas de antes, idénticas
do $$
declare
  r record;
  g record;
begin
  for r in select * from ciclo_vistas_rehacer order by nivel, nombre loop
    execute format('create view %s%s as %s', r.nombre,
      case when r.reloptions is null then '' else format(' with (%s)', array_to_string(r.reloptions, ', ')) end,
      r.definicion);
    execute format('alter view %s owner to %I', r.nombre, r.relowner::regrole::text);
    execute format('revoke all on %s from public, anon, authenticated, service_role', r.nombre);
    for g in select x.grantee, x.privilege_type, x.is_grantable from aclexplode(r.relacl) x where x.grantee <> r.relowner loop
      execute format('grant %s on %s to %s%s', g.privilege_type, r.nombre,
        case when g.grantee = 0 then 'public' else quote_ident(g.grantee::regrole::text) end,
        case when g.is_grantable then ' with grant option' else '' end);
    end loop;
    if r.comentario is not null then execute format('comment on view %s is %L', r.nombre, r.comentario); end if;
    for g in select c.key, c.value from jsonb_each_text(coalesce(r.comentarios_columnas, '{}'::jsonb)) c loop
      execute format('comment on column %s.%I is %L', r.nombre, g.key, g.value);
    end loop;
  end loop;
end $$;
drop table ciclo_vistas_rehacer;

-- ---------------------------------------------------------------------------- Lo nuevo, derivado de fn_vencimientos
create view public.v_vencimientos_ciclo
with (security_invoker = true)
as
  select v.plan_id, v.fecha_visita, v.ciclo_base, v.ciclo_numero, v.margen_dias, v.ciclo_por_decidir,
         v.servicio_por_decidir, v.fecha_por_decidir, v.visitas_por_decidir
  from public.fn_vencimientos((now() at time zone 'Europe/Madrid')::date) v;
comment on view public.v_vencimientos_ciclo is
  'Ciclo anclado, a fecha de hoy (Europe/Madrid): fecha de visita, margen y ciclo por decidir de cada plan. Columnas de fn_vencimientos; se une a v_vencimientos por plan_id.';
revoke all on public.v_vencimientos_ciclo from public, anon, authenticated;
grant select on public.v_vencimientos_ciclo to authenticated;

-- ---------------------------------------------------------------------------- Decisión de administración
-- Solo administración. Solo sobre la visita que HOY deja el plan «ciclo por decidir» (la más antigua sin decidir).
-- Deja evento con la decisión, el vencimiento antes y después (los dos de fn_vencimientos). Un reintento con la misma
-- clave no hace nada más.
create function public.fn_plan_ciclo_decidir(
  p_clave uuid, p_plan_id text, p_servicio_id bigint, p_decision text, p_motivo text default null,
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
  v_hoy    date := (now() at time zone 'Europe/Madrid')::date;
  v_antes  record;
  v_despues record;
  v_id     bigint;
  v_huella text := md5(jsonb_build_array('plan_ciclo_decidir', p_plan_id, p_servicio_id, p_decision)::text);
begin
  v_prev := public.fn_dato_reintento(p_clave, 'plan_ciclo_decidir', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;
  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is distinct from 'administracion' then
    raise exception 'Solo administración decide el ciclo de un plan';
  end if;
  if p_decision is null or p_decision not in ('MANTENER', 'REINICIAR') then
    raise exception 'La decisión tiene que ser MANTENER o REINICIAR';
  end if;
  perform 1 from public.planes p where p.id = p_plan_id for update;
  if not found then raise exception 'El plan % no existe', p_plan_id; end if;
  select * into v_antes from public.fn_vencimientos(v_hoy) d where d.plan_id = p_plan_id;
  if v_antes.servicio_por_decidir is distinct from p_servicio_id then
    raise exception 'Esa visita no está pendiente de decidir el ciclo en este plan (puede que ya se haya decidido o anulado)';
  end if;
  insert into public.plan_ciclo_decisiones (plan_id, servicio_id, decision, motivo, autor)
  values (p_plan_id, p_servicio_id, p_decision, nullif(trim(coalesce(p_motivo, '')), ''), v_quien.autor)
  returning id into v_id;
  select * into v_despues from public.fn_vencimientos(v_hoy) d where d.plan_id = p_plan_id;
  perform public.fn_evento_registrar(p_clave, 'plan_ciclo_decidir', 'plan_ciclo_decisiones', v_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'servicio_id', p_servicio_id, 'decision', p_decision, 'motivo', p_motivo,
                       'fecha_visita', v_antes.fecha_por_decidir,
                       'vencimiento_antes', v_antes.vencimiento, 'vencimiento_despues', v_despues.vencimiento,
                       'peticion', v_huella),
    p_origen, v_quien.autor);
  return v_id;
end $$;
revoke all on function public.fn_plan_ciclo_decidir(uuid, text, bigint, text, text, uuid, text) from public, anon;
grant execute on function public.fn_plan_ciclo_decidir(uuid, text, bigint, text, text, uuid, text) to authenticated;
