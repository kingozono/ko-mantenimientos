-- KO-MTO · #54 · Exportación semanal: vencimientos con datos de contacto (sin datos en el repositorio).
-- «ID plan» (y el CP) van como ="…": así Excel no los convierte en fecha ni quita los ceros a la izquierda.
select '="' || v.plan_id || '"'       as "ID plan",
       cl.nombre                    as "Cliente",
       ce.nombre                    as "Centro",
       ce.direccion                 as "Dirección",
       case when ce.codigo_postal is null or ce.codigo_postal = '' then '' else '="' || ce.codigo_postal || '"' end as "CP",
       ce.poblacion                 as "Población",
       ce.telefono                  as "Teléfono",
       ce.contacto                  as "Contacto",
       ce.estado_direccion          as "Estado dirección",
       v.prioridad                  as "Prioridad",
       v.estado                     as "Estado",
       to_char(v.vencimiento, 'DD/MM/YYYY')             as "Vencimiento",
       v.dias                       as "Días",
       to_char(v.ultimo_servicio_vigente, 'DD/MM/YYYY') as "Último servicio",
       v.periodicidad_aplicada      as "Periodicidad (meses)",
       v.situacion                  as "Situación",
       case when v.reclama then 'S' else '' end         as "Reclama",
       p.donde_se_hace              as "Dónde se hace",
       p.notas                      as "Notas"
from public.v_vencimientos v
join public.planes p   on p.id = v.plan_id
join public.centros ce on ce.id = v.centro_id
join public.clientes cl on cl.id = ce.cliente_id
order by v.vencimiento nulls last, v.plan_id
