-- KO-MTO · #54 · Exportación semanal: salidas de hoy a 21 días con sus paradas (sin datos en el repositorio).
-- «ID plan» va como ="…": así Excel no los convierte en fecha ni le cambia el formato.
select to_char(sa.fecha, 'DD/MM/YYYY') as "Fecha",
       sa.id                        as "Salida",
       sa.estado                    as "Estado salida",
       u.nombre                     as "Técnico",
       pa.orden                     as "Orden",
       '="' || pa.plan_id || '"'      as "ID plan",
       cl.nombre                    as "Cliente",
       ce.direccion                 as "Dirección",
       ce.poblacion                 as "Población",
       ce.telefono                  as "Teléfono",
       pa.accion                    as "Acción",
       pa.confirmacion              as "Confirmación",
       to_char(pa.cita_hora, 'HH24:MI') as "Hora",
       pa.notas                     as "Notas"
from public.salidas sa
join public.paradas pa on pa.salida_id = sa.id
join public.planes p   on p.id = pa.plan_id
join public.centros ce on ce.id = p.centro_id
join public.clientes cl on cl.id = ce.cliente_id
left join public.usuarios u on u.id = sa.tecnico_id
where sa.fecha between current_date and current_date + 21 and sa.estado <> 'ANULADA'
order by sa.fecha, sa.id, pa.orden
