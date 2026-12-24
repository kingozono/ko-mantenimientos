-- Comprobaciones previas (SOLO LECTURA) antes de aplicar 20261222010000_custodia_traslado.sql en producción.
-- Las ejecuta el Director con el «aprobado» de administración. Devuelven recuentos e ids de trabajo; el resultado NO se
-- copia al repositorio (si hay que contarlo, en abstracto: «3 equipos en dos trabajos»).

-- 1. Equipos bajo custodia de DOS O MÁS trabajos abiertos a la vez (caso B3 del informe del encargo 1).
--    La migración no los toca ni los bloquea, pero Equipos los enseñará en el taller por el trabajo más reciente con
--    custodia, y no se podrá meter el equipo en un tercer trabajo. Conviene revisarlos con administración.
select te.equipo_id, array_agg(te.trabajo_id order by te.trabajo_id) as trabajos, count(*) as filas
from public.trabajo_equipos te join public.trabajos w on w.id = te.trabajo_id
where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is not null
  and (te.situacion in ('RECOGIDO', 'EN_TALLER')
       or (te.situacion in ('PARCIAL', 'TERMINADO') and (w.donde_se_hace = 'TALLER' or te.recibido_en is not null)))
group by te.equipo_id having count(*) > 1
order by te.equipo_id;

-- 2. Equipos cuya ubicación en Equipos CAMBIARÁ al quitar la regla de la «última entrega» (decisión 1): una fila bajo
--    custodia en un trabajo abierto con una entrega posterior del mismo equipo en otro trabajo. Hoy salen ENTREGADO; tras
--    la migración saldrán en el taller por su trabajo (y ese trabajo seguirá pidiendo entregarlo para cerrarse, como ya hoy).
select te.equipo_id, te.trabajo_id as trabajo_con_custodia, te.situacion,
       (select max(x.trabajo_id) from public.trabajo_equipos x
         where x.equipo_id = te.equipo_id and not x.anulado and x.situacion = 'ENTREGADO' and x.actualizado_en >= te.actualizado_en
           and x.trabajo_id <> te.trabajo_id) as trabajo_de_la_entrega
from public.trabajo_equipos te join public.trabajos w on w.id = te.trabajo_id
where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is not null
  and (te.situacion in ('RECOGIDO', 'EN_TALLER')
       or (te.situacion in ('PARCIAL', 'TERMINADO') and (w.donde_se_hace = 'TALLER' or te.recibido_en is not null)))
  and exists (select 1 from public.trabajo_equipos x
               where x.equipo_id = te.equipo_id and not x.anulado and x.situacion = 'ENTREGADO' and x.actualizado_en >= te.actualizado_en
                 and x.trabajo_id <> te.trabajo_id)
order by te.equipo_id;

-- 3. Equipos EN_CLIENTE en un trabajo abierto que están bajo custodia de OTRO trabajo abierto: tras la migración, ese
--    segundo trabajo no podrá recogerlo ni recibirlo (decisión 2); habrá que trasladarlo con fn_trabajo_trasladar.
select te.equipo_id, te.trabajo_id as trabajo_en_cliente, c.trabajo_id as trabajo_con_custodia
from public.trabajo_equipos te join public.trabajos w on w.id = te.trabajo_id
join lateral (
  select x.trabajo_id from public.trabajo_equipos x join public.trabajos wx on wx.id = x.trabajo_id
   where x.equipo_id = te.equipo_id and not x.anulado and wx.estado = 'ABIERTO' and x.trabajo_id <> te.trabajo_id
     and (x.situacion in ('RECOGIDO', 'EN_TALLER')
          or (x.situacion in ('PARCIAL', 'TERMINADO') and (wx.donde_se_hace = 'TALLER' or x.recibido_en is not null)))
   limit 1) c on true
where w.estado = 'ABIERTO' and not te.anulado and te.equipo_id is not null and te.situacion = 'EN_CLIENTE'
order by te.equipo_id;

-- 4. Trabajos abiertos enlazados con otro (trabajo_origen_id). La app de hoy no lo envía; si hay alguno, se abrió por otra vía.
select count(*) as abiertos_con_origen from public.trabajos where trabajo_origen_id is not null and estado = 'ABIERTO';

-- 5. Que no exista ya nada con los nombres nuevos (columnas, funciones, disparador).
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'trabajo_equipos'
          and column_name in ('trasladado_a', 'traslado_de', 'baja_sin_reparar_en', 'baja_sin_reparar_motivo')) as columnas,
       (select count(*) from pg_proc where proname in ('fn_trabajo_trasladar', 'fn_trabajo_traslado_fila', 'fn_te_custodia',
          'fn_trabajo_equipos_guarda_custodia')) as funciones,
       (select count(*) from pg_trigger where tgname = 'trabajo_equipos_guarda_custodia') as disparador;
