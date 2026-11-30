-- Encargo #7 · Casos límite de fechas (maestro §8). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses)
select v.id, c.id, v.meses
from public.centros c,
     (values ('9001-01-21', 1), ('9001-01-22', 12), ('9001-01-23', 12), ('9001-01-24', 12)) as v(id, meses);

-- Fin de mes: 31/01/2026 + 1 mes
insert into public.servicios (plan_id, tipo, resultado, fecha)
values ('9001-01-21', 'MANTENIMIENTO', 'REALIZADO', date '2026-01-31');
-- Bisiesto: 29/02/2028 + 12 meses
insert into public.servicios (plan_id, tipo, resultado, fecha)
values ('9001-01-22', 'MANTENIMIENTO', 'REALIZADO', date '2028-02-29');
-- Límites de días: vence el 15/12/2026
insert into public.servicios (plan_id, tipo, resultado, fecha)
values ('9001-01-23', 'MANTENIMIENTO', 'REALIZADO', date '2025-12-15');
-- Fecha futura: un servicio del 10/01/2027 no cuenta a 02/12/2026
insert into public.servicios (plan_id, tipo, resultado, fecha) values
  ('9001-01-24', 'MANTENIMIENTO', 'REALIZADO', date '2025-11-20'),
  ('9001-01-24', 'MANTENIMIENTO', 'REALIZADO', date '2027-01-10');

select is((select vencimiento from public.fn_vencimientos(date '2026-02-01') where plan_id = '9001-01-21'),
          date '2026-02-28', '1. fin de mes: 31/01/2026 + 1 mes = 28/02/2026');
select is((select vencimiento from public.fn_vencimientos(date '2028-03-01') where plan_id = '9001-01-22'),
          date '2029-02-28', '2. bisiesto: 29/02/2028 + 12 meses = 28/02/2029');

select is((select dias from public.fn_vencimientos(date '2026-12-15') where plan_id = '9001-01-23'), 0, '3. el día del vencimiento: días = 0');
select is((select estado from public.fn_vencimientos(date '2026-12-15') where plan_id = '9001-01-23'), 'PRÓXIMO', '4. días 0 → PRÓXIMO');
select is((select estado from public.fn_vencimientos(date '2026-12-16') where plan_id = '9001-01-23'), 'VENCIDO', '5. días −1 → VENCIDO');
select is((select dias from public.fn_vencimientos(date '2026-10-31') where plan_id = '9001-01-23'), 45, '6. a 31/10/2026 quedan 45 días');
select is((select estado from public.fn_vencimientos(date '2026-10-31') where plan_id = '9001-01-23'), 'PRÓXIMO', '7. días 45 → PRÓXIMO');
select is((select dias from public.fn_vencimientos(date '2026-10-30') where plan_id = '9001-01-23'), 46, '8. a 30/10/2026 quedan 46 días');
select is((select estado from public.fn_vencimientos(date '2026-10-30') where plan_id = '9001-01-23'), 'AL DÍA', '9. días 46 → AL DÍA');

select is((select ultimo_servicio_vigente from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-24'),
          date '2025-11-20', '10. un servicio con fecha posterior a hoy no cuenta');
select is((select ultimo_servicio_vigente from public.fn_vencimientos(date '2027-01-10') where plan_id = '9001-01-24'),
          date '2027-01-10', '11. llegado su día, ese servicio sí cuenta');

select * from finish();
rollback;
