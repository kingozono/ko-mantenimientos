-- Ciclo anclado (21/12/2026): la migración NO cambia ninguna fecha. Se compara, sobre un conjunto ficticio variado
-- (cliente 9001), el cálculo nuevo con el de antes (copia literal de fn_vencimientos de 20261213030000 en pg_temp).
-- Mismo vencimiento, días, último servicio y periodicidad en todos los planes; mismo estado y prioridad salvo el
-- cambio decidido (un vencido con visita futura ya no sale PROGRAMADO: sigue VENCIDO o PARCIAL).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio 9001');
insert into public.centros(cliente_id,numero,nombre) select id,'0'||n,'Centro ficticio 0'||n from public.clientes, generate_series(1,4) n;
create function pg_temp.pid(i int) returns text language sql immutable as $$
  select '9001-0'||(1 + (i - 1) / 60)||'-'||lpad((1 + (i - 1) % 60)::text, 2, '0') $$;
-- 240 planes: periodicidad, situación, nivel, reclama y fecha programada combinados.
insert into public.planes(id,centro_id,periodicidad_meses,situacion,nivel_periodicidad,reclama,fecha_programada)
select pg_temp.pid(i), c.id,
  (array[12,6,1,3,24,null]::smallint[])[1 + i % 6],
  (array['ACTIVO','ACTIVO','ACTIVO','A RECUPERAR','BAJA','OTRA'])[1 + (i / 6) % 6],
  case when i % 7 = 0 then 'SIN CONFIRMAR' else 'CONFIRMADO' end,
  i % 11 = 0,
  case i % 5 when 0 then null when 1 then null when 2 then date '2026-12-21' + (i % 90) when 3 then date '2026-12-21' - (i % 60) else date '2026-12-21' + 5 end
from generate_series(1,240) i join public.centros c on c.numero = '0'||(1 + (i - 1) / 60);
-- Último mantenimiento repartido entre hace 3 años y hoy (algunos sin ninguno: FALTA FECHA), con fin de mes.
insert into public.servicios(plan_id,tipo,resultado,fecha,fecha_renovacion)
select pg_temp.pid(i), 'MANTENIMIENTO', 'REALIZADO',
       case when i % 13 = 0 then date '2026-01-31' else date '2026-12-21' - (i * 4 % 1100) end,
       case when i % 4 = 0 then date '2026-12-21' - (i * 4 % 1100) + 2 end
from generate_series(1,240) i where i % 17 <> 0;
-- Servicios más antiguos, anulados, reparaciones, parciales, no realizados y uno con fecha futura.
insert into public.servicios(plan_id,tipo,resultado,fecha,anulado,periodicidad_confirmada)
select pg_temp.pid(i), t.tipo, t.res, date '2026-12-21' - (i * 7 % 900) - t.d, t.anulado, t.per
from generate_series(1,240) i,
  (values ('MANTENIMIENTO','REALIZADO',400,false,null::smallint), ('MANTENIMIENTO','REALIZADO',-10,true,null),
          ('REPARACION','REALIZADO',-20,false,null), ('MANTENIMIENTO','PARCIAL',-30,false,null),
          ('MANTENIMIENTO','NO REALIZADO',-40,false,null), ('MANTENIMIENTO','REALIZADO',200,false,6::smallint)) t(tipo,res,d,anulado,per)
where (i + t.d) % 3 = 0;
insert into public.servicios(plan_id,tipo,resultado,fecha) values ('9001-01-01','MANTENIMIENTO','REALIZADO',date '2027-03-01');
-- Albaranes históricos (algunos más recientes que el último servicio).
insert into public.albaranes(serie,numero,fecha,plan_id,origen)
select '2','F-'||i, date '2026-12-21' - (i * 3 % 700), pg_temp.pid(i), 'HISTORICO'
from generate_series(1,240) i where i % 9 = 0;

-- El día de la migración: entra la regla hoy (ficticio: 21/12/2026).
update public.ajustes_empresa set ciclo_desde = date '2026-12-21';

create function pg_temp.fn_venc_antes(p_hoy date)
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
  with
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
  ultimo as (
    select r.plan_id, max(r.fecha) as fecha
    from renovaciones r
    where r.fecha between date '2000-01-01' and p_hoy   -- una fecha futura no cuenta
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
    left join confirmada c on c.plan_id = p.id
    left join avisos_abiertos av on av.plan_id = p.id
  ),
  -- Resultado registrado desde 45 días antes de la fecha programada (solo si ya pasó).
  tras_programada as (
    select
      p.id as plan_id,
      bool_or(s.resultado = 'REALIZADO' and s.tipo = 'MANTENIMIENTO') as hay_realizado,
      bool_or(s.resultado in ('NO REALIZADO', 'REPROGRAMADO'))        as hay_no_realizado,
      bool_or(s.resultado = 'PARCIAL')                                 as hay_parcial
    from public.planes p
    join public.servicios s
      on s.plan_id = p.id
     and not s.anulado
     and coalesce(s.fecha_renovacion, s.fecha) between p.fecha_programada - 45 and p_hoy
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
      -- Equivale a FECHA.MES: suma meses y ajusta a fin de mes (31/01 + 1 mes = 28/02).
      (b.ultimo_servicio_vigente + make_interval(months => b.periodicidad_aplicada))::date as vencimiento,
      t.hay_realizado,
      t.hay_no_realizado,
      t.hay_parcial,
      (pa.plan_id is not null) as parcial_abierto
    from base b
    left join tras_programada t on t.plan_id = b.plan_id
    left join parcial_abierto pa on pa.plan_id = b.plan_id
  )
  , estados as (
  select
    k.plan_id,
    k.centro_id,
    k.situacion,
    k.reclama,
    k.aviso_p1,
    k.nivel_periodicidad,
    k.activo,
    k.activo_efectivo,
    k.ultimo_servicio_vigente,
    k.periodicidad_aplicada,
    k.periodicidad_origen,
    k.vencimiento,
    (k.vencimiento - p_hoy)::integer as dias,
    case
      when k.situacion in ('BAJA', 'CANAL', 'TRASPASADO') then '—'
      -- Con fecha programada (maestro §2):
      when k.fecha_programada >= p_hoy then 'PROGRAMADO'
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
      when k.vencimiento - p_hoy <= 45 then 'PRÓXIMO'   -- el día del vencimiento es PRÓXIMO
      else 'AL DÍA'
    end as estado
  from calculo k
  )
  select
    r.plan_id, r.centro_id, r.situacion, r.reclama, r.nivel_periodicidad, r.activo,
    r.ultimo_servicio_vigente, r.periodicidad_aplicada, r.periodicidad_origen, r.vencimiento,
    r.dias, r.estado,
    -- Prioridad (maestro §2), en este orden. Un aviso abierto de incidencia o de pedido: P1 (#113).
    case
      when r.reclama or r.aviso_p1 then 'P1'
      when r.estado in ('PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR', 'PARCIAL — COMPLETAR') then 'P1'
      when r.estado in ('AL DÍA', 'PROGRAMADO', 'FALTA FECHA', '—') then null
      when r.situacion = 'ACTIVO' then
        case when r.estado = 'VENCIDO' and r.nivel_periodicidad <> 'SIN CONFIRMAR' then 'P1' else 'P2' end
      when r.situacion = 'A RECUPERAR' then 'P3'
      else 'P4'
    end as prioridad,
    r.activo_efectivo
  from estados r;
$$;

create temp table cmp as
select h.hoy, a.plan_id, a.vencimiento va, n.vencimiento vn, a.dias da, n.dias dn, a.estado ea, n.estado en,
       a.prioridad pa, n.prioridad pn, a.ultimo_servicio_vigente ua, n.ultimo_servicio_vigente un,
       a.periodicidad_aplicada qa, n.periodicidad_aplicada qn
from (values (date '2024-06-01'), (date '2025-12-21'), (date '2026-11-30'), (date '2026-12-20'), (date '2026-12-21')) h(hoy)
cross join lateral pg_temp.fn_venc_antes(h.hoy) a
join lateral public.fn_vencimientos(h.hoy) n on n.plan_id = a.plan_id;

select is((select count(*)::int from cmp), 1200, '1. se comparan los 240 planes en 5 fechas hasta el día de la migración');
select is((select count(*)::int from cmp where va is distinct from vn or da is distinct from dn), 0,
  '2. ningún vencimiento ni días cambian');
select is((select count(*)::int from cmp where ua is distinct from un or qa is distinct from qn), 0,
  '3. ni el último servicio ni la periodicidad');
select is((select count(*)::int from cmp where (ea is distinct from en or pa is distinct from pn)
             and not (ea = 'PROGRAMADO' and va < hoy)), 0,
  '4. estado y prioridad idénticos salvo el cambio decidido (vencido con visita futura)');
select ok((select count(*) from cmp where ea = 'PROGRAMADO' and va < hoy) > 0, '5. el conjunto tiene vencidos con visita futura');
select is((select count(*)::int from cmp where ea = 'PROGRAMADO' and va < hoy and en not in ('VENCIDO', 'PARCIAL — COMPLETAR')), 0,
  '6. y esos salen VENCIDO (o PARCIAL si tienen un parcial abierto), no PROGRAMADO');
select ok((select count(distinct ea) from cmp) >= 7, '7. el conjunto recorre los estados (al día, próximo, vencido, programado, falta fecha, pendientes, —)');

-- Días después, sin mantenimientos nuevos: el vencimiento sigue siendo el de antes (no se reinicia nada).
create temp table cmp2 as
select a.plan_id, a.vencimiento va, n.vencimiento vn, a.estado ea, n.estado en, a.prioridad pa, n.prioridad pn
from pg_temp.fn_venc_antes(date '2027-02-15') a join public.fn_vencimientos(date '2027-02-15') n using (plan_id)
where a.plan_id <> '9001-01-01';   -- el único con un mantenimiento posterior (fecha futura)
select is((select count(*)::int from cmp2 where va is distinct from vn), 0, '8. semanas después, sin servicios nuevos, mismas fechas');
select is((select count(*)::int from cmp2 where (ea is distinct from en or pa is distinct from pn)
             and not (ea = 'PROGRAMADO' and va < date '2027-02-15')), 0, '9. y mismos estados (salvo el cambio decidido)');

select * from finish();
rollback;
