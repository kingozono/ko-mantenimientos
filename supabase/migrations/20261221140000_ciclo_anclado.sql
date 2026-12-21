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
-- DÓNDE ESTÁ EL ANCLA (lo más simple que cumple)
--   No se guarda una fecha de vencimiento por plan que haya que ir moviendo. Se guarda:
--     · ajustes_empresa.ciclo_desde: el día en que entra la regla (el de esta migración). Todo lo registrado con
--       fecha hasta ese día se calcula EXACTAMENTE como antes: el ancla inicial de cada plan es su último
--       mantenimiento hasta ese día (base), y su vencimiento, base + periodicidad (el mismo que daba fn_vencimientos).
--     · plan_ciclo_decisiones: las decisiones de administración (una por visita fuera de margen), con evento.
--   El vencimiento vigente se CALCULA recorriendo, en orden, los mantenimientos realizados posteriores a ciclo_desde
--   (fn_ciclo_plan). Así anular o rectificar un servicio lo recalcula todo solo, sin disparadores ni datos que
--   arreglar, y un reintento no puede renovar dos veces. Vencimiento n-ésimo = base + n × periodicidad, con
--   make_interval (fin de mes como hasta ahora: 31/01 + 1 mes = 28/02) y SIN arrastrar el recorte de fin de mes de
--   un año a otro (31/01/2027 → 29/02/2028 → 31/01/2029... siempre desde la base).
--   Por qué no una columna planes.vencimiento_ancla: habría que moverla con cada servicio y deshacerla a mano al
--   anular, reabrir o rectificar; el recorrido da lo mismo sin ese riesgo, y no cambia ninguna fecha hoy.
--
-- CÓMO AVANZA (para cada mantenimiento REALIZADO, no anulado, posterior a ciclo_desde y hasta hoy; en orden)
--   1. Si administración decidió sobre esa visita: MANTENER o REINICIAR, como arriba.
--   2. Si cae dentro del margen del vencimiento PENDIENTE (el más antiguo sin cubrir): lo cubre y avanza uno.
--   3. Si cae dentro del margen del último ciclo ya cubierto (de su vencimiento o de la visita que lo cubrió): es el
--      mismo ciclo (otra visita, reapertura, rectificación) y no renueva otra vez.
--   4. Si no: «ciclo por decidir». No cambia nada hasta que administración decide.
--   Solo renueva MANTENIMIENTO REALIZADO no anulado (reparación, incidencia, recogida, entrega... no). Un albarán
--   histórico solo cuenta hasta ciclo_desde (es historia de antes de la app).
--   Un plan sin ningún mantenimiento (FALTA FECHA) empieza su ciclo con el primero, como hasta ahora.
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
--     posible de esa periodicidad menos un día (fn_ciclo_margen). 1 mes → 13 días; 2 → 28; 3 → 43; 4 → 59;
--     6 → 89; 12 o más → 90.
--   · aviso_proximo_dias (45): «PRÓXIMO» es un aviso para planificar, no el margen del ciclo; se separa y sigue en 45
--     para que ningún estado cambie el día de la migración.
--   · resultado_antes_dias (45): un resultado registrado desde estos días antes de la fecha programada cuenta como
--     atendida (el otro 45 que estaba escrito en el código). Mismo valor que antes.
--   Cambiar el margen recalcula el recorrido (las decisiones ya tomadas se respetan).
--
-- COMPATIBILIDAD
--   fn_vencimientos(date) mantiene firma y columnas (v_vencimientos y todo lo que la usa siguen igual). Lo nuevo
--   (fecha de visita, margen, ciclo por decidir) sale aparte en v_vencimientos_ciclo / fn_vencimientos_ciclo.
--   Vuelta atrás: supabase/vueltas/vuelta_20261221140000_ciclo_anclado.sql (no borra eventos).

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
update public.ajustes_empresa set ciclo_desde = (now() at time zone 'Europe/Madrid')::date;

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

-- Margen efectivo de una periodicidad: el configurado, limitado a la mitad del periodo más corto posible de esos
-- meses menos un día (para que el margen de un vencimiento no toque el del siguiente).
create function public.fn_ciclo_margen(p_meses integer)
returns integer
language sql stable security invoker set search_path = '' as $$
  select least(
    (select x.margen_dias from public.fn_ciclo_ajustes() x),
    (select min((g.d + make_interval(months => greatest(p_meses, 1)))::date - g.d::date)
       from generate_series(timestamp '2001-01-01', timestamp '2004-12-01', interval '1 month') g(d)
    ) / 2 - 1);
$$;
revoke all on function public.fn_ciclo_margen(integer) from public, anon;
grant execute on function public.fn_ciclo_margen(integer) to authenticated;

-- ---------------------------------------------------------------------------- Recorrido del ciclo de un plan
-- Parte de la base (último mantenimiento hasta ciclo_desde) y recorre los mantenimientos posteriores (ver cabecera).
-- Con los permisos de quien consulta (como fn_vencimientos).
create function public.fn_ciclo_plan(p_plan_id text, p_base date, p_periodicidad integer, p_desde date, p_hoy date)
returns table (ciclo_base date, ciclo_numero integer, vencimiento date,
               servicio_por_decidir bigint, fecha_por_decidir date, visitas_por_decidir integer)
language plpgsql stable security invoker set search_path = ''
rows 1   -- una fila por plan: con la estimación por defecto (1000) el planificador cree que son millones y compila (JIT)
as $$
declare
  v_m     integer := public.fn_ciclo_margen(p_periodicidad);
  v_base  date := p_base;
  v_k     integer := 1;
  v_due   date;
  v_sat   date := p_base;   -- vencimiento del último ciclo cubierto (o la base)
  v_vis   date := p_base;   -- visita que lo cubrió
  v_dec   text;
  r       record;
begin
  servicio_por_decidir := null; fecha_por_decidir := null; visitas_por_decidir := 0;
  for r in
    select s.id, coalesce(s.fecha_renovacion, s.fecha) as f
    from public.servicios s
    where s.plan_id = p_plan_id and s.resultado = 'REALIZADO' and s.tipo = 'MANTENIMIENTO' and not s.anulado
      and coalesce(s.fecha_renovacion, s.fecha) > p_desde
      and coalesce(s.fecha_renovacion, s.fecha) <= p_hoy
    order by 2, 1
  loop
    if v_base is null then             -- primer mantenimiento del plan: empieza el ciclo (como hasta ahora)
      v_base := r.f; v_k := 1; v_sat := r.f; v_vis := r.f;
      continue;
    end if;
    v_due := (v_base + make_interval(months => v_k * p_periodicidad))::date;
    select d.decision into v_dec from public.plan_ciclo_decisiones d where d.servicio_id = r.id;
    if v_dec = 'MANTENER' then
      v_sat := v_due; v_vis := r.f; v_k := v_k + 1;
    elsif v_dec = 'REINICIAR' then
      v_base := r.f; v_k := 1; v_sat := r.f; v_vis := r.f;
    elsif abs(r.f - v_due) <= v_m then
      v_sat := v_due; v_vis := r.f; v_k := v_k + 1;
    elsif abs(r.f - v_sat) <= v_m or abs(r.f - v_vis) <= v_m then
      null;                            -- mismo ciclo ya cubierto: no renueva dos veces
    else
      visitas_por_decidir := visitas_por_decidir + 1;
      if servicio_por_decidir is null then servicio_por_decidir := r.id; fecha_por_decidir := r.f; end if;
    end if;
  end loop;
  ciclo_base := v_base;
  ciclo_numero := v_k;
  vencimiento := case when v_base is null then null
                      else (v_base + make_interval(months => v_k * p_periodicidad))::date end;
  return next;
end $$;
revoke all on function public.fn_ciclo_plan(text, date, integer, date, date) from public, anon;
grant execute on function public.fn_ciclo_plan(text, date, integer, date, date) to authenticated;

-- ---------------------------------------------------------------------------- Cálculo completo
-- Lo de fn_vencimientos (mismas reglas que 20261213030000 salvo las marcadas «ciclo anclado») y, además, lo del ciclo.
create function public.fn_vencimientos_detalle(p_hoy date)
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
  fecha_visita               date,
  ciclo_base                 date,
  ciclo_numero               integer,
  margen_dias                integer,
  ciclo_por_decidir          boolean,
  servicio_por_decidir       bigint,
  fecha_por_decidir          date,
  visitas_por_decidir        integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with
  aj as (select * from public.fn_ciclo_ajustes()),
  -- Servicios que renuevan: solo REALIZADO + MANTENIMIENTO, no anulados (fecha: la de renovación o la suya).
  renovaciones as (
    select s.plan_id, coalesce(s.fecha_renovacion, s.fecha) as fecha
    from public.servicios s
    where s.resultado = 'REALIZADO'
      and s.tipo = 'MANTENIMIENTO'
      and not s.anulado
    union all
    -- Albaranes históricos anteriores a la app no vinculados a un servicio (Maestro §5).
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
  -- Ciclo anclado: base = último hasta ciclo_desde (todo p_hoy si no hay ciclo_desde, o si p_hoy es anterior).
  base_ciclo as (
    select r.plan_id, max(r.fecha) as fecha
    from renovaciones r, aj
    where r.fecha between date '2000-01-01' and least(p_hoy, coalesce(aj.ciclo_desde, p_hoy))
    group by r.plan_id
  ),
  -- Planes con mantenimientos posteriores a ciclo_desde: solo esos se recorren.
  con_recorrido as (
    select distinct s.plan_id
    from public.servicios s, aj
    where aj.ciclo_desde is not null
      and s.resultado = 'REALIZADO' and s.tipo = 'MANTENIMIENTO' and not s.anulado
      and coalesce(s.fecha_renovacion, s.fecha) > aj.ciclo_desde
      and coalesce(s.fecha_renovacion, s.fecha) <= p_hoy
  ),
  confirmada as (
    select distinct on (s.plan_id)
           s.plan_id, s.periodicidad_confirmada
    from public.servicios s
    where s.resultado = 'REALIZADO'
      and s.tipo = 'MANTENIMIENTO'
      and not s.anulado
      and s.periodicidad_confirmada is not null
      and coalesce(s.fecha_renovacion, s.fecha) <= p_hoy
    order by s.plan_id, coalesce(s.fecha_renovacion, s.fecha) desc, s.id desc
  ),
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
      (cr.plan_id is not null) as recorre,
      coalesce(c.periodicidad_confirmada, p.periodicidad_meses, 12::smallint) as periodicidad_aplicada,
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
    left join con_recorrido cr on cr.plan_id = p.id
    left join confirmada c on c.plan_id = p.id
    left join avisos_abiertos av on av.plan_id = p.id
  ),
  -- El recorrido solo se hace en los planes que lo necesitan (los que tienen mantenimientos después de ciclo_desde).
  recorridos as materialized (
    select b.plan_id, x.*
    from (select * from base b0 where b0.recorre) b
    cross join lateral public.fn_ciclo_plan(b.plan_id, b.base_fecha, b.periodicidad_aplicada, (select aj.ciclo_desde from aj), p_hoy) x
  ),
  -- Margen efectivo: una vez por periodicidad distinta (no por plan).
  margenes as materialized (
    select q.periodicidad, public.fn_ciclo_margen(q.periodicidad) as margen_dias
    from (select distinct b.periodicidad_aplicada as periodicidad from base b) q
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
  parcial_abierto as (
    select distinct s.plan_id
    from public.servicios s
    left join ultimo u on u.plan_id = s.plan_id
    where s.resultado = 'PARCIAL'
      and not s.anulado
      and s.fecha <= p_hoy
      and (u.fecha is null or s.fecha > u.fecha)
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
      -- Ciclo anclado: sin mantenimientos posteriores a ciclo_desde, base + periodicidad (lo de siempre);
      -- con ellos, lo que da el recorrido.
      case when b.recorre then cp.ciclo_base else b.base_fecha end                as ciclo_base,
      case when b.recorre then cp.ciclo_numero else 1 end                         as ciclo_numero,
      case when b.recorre then cp.vencimiento
           else (b.base_fecha + make_interval(months => b.periodicidad_aplicada))::date end as vencimiento,
      cp.servicio_por_decidir,
      cp.fecha_por_decidir,
      coalesce(cp.visitas_por_decidir, 0)                                         as visitas_por_decidir,
      mg.margen_dias,
      t.hay_realizado,
      t.hay_no_realizado,
      t.hay_parcial,
      (pa.plan_id is not null) as parcial_abierto
    from base b
    left join recorridos cp on cp.plan_id = b.plan_id
    left join margenes mg on mg.periodicidad = b.periodicidad_aplicada
    left join tras_programada t on t.plan_id = b.plan_id
    left join parcial_abierto pa on pa.plan_id = b.plan_id
  ),
  estados as (
    select
      k.*,
      (k.vencimiento - p_hoy)::integer as dias_calc,
      (k.servicio_por_decidir is not null) as por_decidir,
      case
        when k.situacion in ('BAJA', 'CANAL', 'TRASPASADO') then '—'
        -- Con fecha programada futura: PROGRAMADO solo si el plan NO está vencido (ciclo anclado, decisión 3).
        -- Un vencido con visita sigue el cálculo de siempre sin fecha programada (VENCIDO, o PARCIAL si lo hay).
        when k.fecha_programada >= p_hoy and not coalesce(k.vencimiento < p_hoy, false) then 'PROGRAMADO'
        when k.fecha_programada < p_hoy and not coalesce(k.hay_realizado, false) then
          case
            when coalesce(k.hay_no_realizado, false) then 'NO REALIZADO — REPROGRAMAR'
            when coalesce(k.hay_parcial, false)      then 'PARCIAL — COMPLETAR'
            else 'PENDIENTE DE RESULTADO'
          end
        when k.parcial_abierto then 'PARCIAL — COMPLETAR'
        when k.ultimo_servicio_vigente is null then 'FALTA FECHA'
        when k.vencimiento - p_hoy < 0 then 'VENCIDO'
        when k.vencimiento - p_hoy <= (select aj.aviso_proximo_dias from aj) then 'PRÓXIMO'   -- el día del vencimiento es PRÓXIMO
        else 'AL DÍA'
      end as estado
    from calculo k
  )
  select
    r.plan_id, r.centro_id, r.situacion, r.reclama, r.nivel_periodicidad, r.activo,
    r.ultimo_servicio_vigente, r.periodicidad_aplicada, r.periodicidad_origen, r.vencimiento,
    r.dias_calc, r.estado,
    case
      -- Ciclo por decidir (ciclo anclado): P1, como cualquier cosa que espera una decisión de la oficina.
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
revoke all on function public.fn_vencimientos_detalle(date) from public, anon;
grant execute on function public.fn_vencimientos_detalle(date) to authenticated;

-- ---------------------------------------------------------------------------- fn_vencimientos: misma firma y columnas
create or replace function public.fn_vencimientos(p_hoy date)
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
  activo_efectivo            boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.plan_id, d.centro_id, d.situacion, d.reclama, d.nivel_periodicidad, d.activo, d.ultimo_servicio_vigente,
         d.periodicidad_aplicada, d.periodicidad_origen, d.vencimiento, d.dias, d.estado, d.prioridad, d.activo_efectivo
  from public.fn_vencimientos_detalle(p_hoy) d;
$$;
revoke all on function public.fn_vencimientos(date) from public, anon;
grant execute on function public.fn_vencimientos(date) to authenticated;

-- ---------------------------------------------------------------------------- Lo nuevo, aparte
create function public.fn_vencimientos_ciclo(p_hoy date)
returns table (
  plan_id text, fecha_visita date, ciclo_base date, ciclo_numero integer, margen_dias integer,
  ciclo_por_decidir boolean, servicio_por_decidir bigint, fecha_por_decidir date, visitas_por_decidir integer
)
language sql stable security invoker set search_path = '' as $$
  select d.plan_id, d.fecha_visita, d.ciclo_base, d.ciclo_numero, d.margen_dias, d.ciclo_por_decidir,
         d.servicio_por_decidir, d.fecha_por_decidir, d.visitas_por_decidir
  from public.fn_vencimientos_detalle(p_hoy) d;
$$;
revoke all on function public.fn_vencimientos_ciclo(date) from public, anon;
grant execute on function public.fn_vencimientos_ciclo(date) to authenticated;

create view public.v_vencimientos_ciclo
with (security_invoker = true)
as
  select * from public.fn_vencimientos_ciclo((now() at time zone 'Europe/Madrid')::date);
comment on view public.v_vencimientos_ciclo is
  'Ciclo anclado, a fecha de hoy (Europe/Madrid): fecha de visita, margen y ciclo por decidir de cada plan. Se une a v_vencimientos por plan_id.';
revoke all on public.v_vencimientos_ciclo from public, anon;
grant select on public.v_vencimientos_ciclo to authenticated;

-- ---------------------------------------------------------------------------- Decisión de administración
-- Solo administración. Solo sobre la visita que HOY deja el plan «ciclo por decidir» (la más antigua sin decidir).
-- Deja evento con la decisión, el vencimiento antes y después. Un reintento con la misma clave no hace nada más.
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
  select * into v_antes from public.fn_vencimientos_detalle(v_hoy) d where d.plan_id = p_plan_id;
  if v_antes.servicio_por_decidir is distinct from p_servicio_id then
    raise exception 'Esa visita no está pendiente de decidir el ciclo en este plan (puede que ya se haya decidido o anulado)';
  end if;
  insert into public.plan_ciclo_decisiones (plan_id, servicio_id, decision, motivo, autor)
  values (p_plan_id, p_servicio_id, p_decision, nullif(trim(coalesce(p_motivo, '')), ''), v_quien.autor)
  returning id into v_id;
  select * into v_despues from public.fn_vencimientos_detalle(v_hoy) d where d.plan_id = p_plan_id;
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
