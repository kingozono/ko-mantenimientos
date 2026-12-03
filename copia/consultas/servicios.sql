-- KO-MTO · #54 · Exportación semanal: servicios de los últimos 24 meses (sin datos en el repositorio).
-- «ID plan» va como ="…": así Excel no los convierte en fecha ni le cambia el formato.
select '="' || s.plan_id || '"'       as "ID plan",
       to_char(s.fecha, 'DD/MM/YYYY') as "Fecha",
       s.tipo                      as "Tipo",
       s.resultado                 as "Resultado",
       case when s.anulado then 'ANULADO' else '' end as "Anulado",
       s.origen                    as "Origen",
       s.notas                     as "Notas"
from public.servicios s
where s.fecha >= (current_date - interval '24 months')
order by s.fecha desc, s.plan_id
