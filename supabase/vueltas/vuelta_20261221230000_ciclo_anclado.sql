-- Vuelta atrás de 20261221230000_ciclo_anclado.sql (ciclo anclado, B2).
--
-- Deja el esquema y las funciones como antes de la migración: fn_vencimientos vuelve a «último mantenimiento +
-- periodicidad» con sus 14 columnas (el texto de 20261213030000, literal) y se quitan la tabla de decisiones, la vista
-- del ciclo, la función de decisión, la lectura de ajustes, los ajustes nuevos de ajustes_empresa y el registro de
-- cambios de periodicidad del plan (tabla y disparador; esos cambios ya están aplicados en planes y no se pierden).
-- Como fn_vencimientos cambia de columnas, se quita y se vuelve a crear, y con ella las vistas que la usan
-- (v_vencimientos, v_panel_oficina, v_equipos_situacion): se guardan leídas de la base y se vuelven a crear idénticas,
-- igual que en la migración.
-- NO se pierde nada que no esté también en eventos: cada decisión de administración dejó su evento
-- «plan_ciclo_decidir» con plan, visita, decisión, motivo y vencimientos antes y después. Los eventos no se tocan.
-- Efecto en los datos: los planes con visitas posteriores a ciclo_desde vuelven a vencer desde su última visita
-- (la regla de antes) y un vencido con visita futura vuelve a salir PROGRAMADO.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261221230000.sql.

drop view public.v_vencimientos_ciclo;
drop function public.fn_plan_ciclo_decidir(uuid, text, bigint, text, text, uuid, text);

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

-- Las vistas guardadas nombran las columnas de la función (v(plan_id, …)): se quitan del alias las 8 del ciclo,
-- que la fn_vencimientos de antes no tiene. Queda el texto que había antes de la migración.
update ciclo_vistas_rehacer
   set definicion = replace(definicion,
         ', fecha_visita, ciclo_base, ciclo_numero, margen_dias, ciclo_por_decidir, servicio_por_decidir, fecha_por_decidir, visitas_por_decidir)', ')');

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

-- fn_vencimientos de antes (20261213030000, literal).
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

drop function public.fn_ciclo_ajustes();
drop trigger planes_periodicidad_cambio on public.planes;
drop function public.fn_plan_periodicidad_registrar();
drop table public.plan_periodicidad_cambios;
drop table public.plan_ciclo_decisiones;
alter table public.ajustes_empresa
  drop column ciclo_margen_dias,
  drop column aviso_proximo_dias,
  drop column resultado_antes_dias,
  drop column ciclo_desde;
