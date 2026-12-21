-- Encargo #8 · Estados con fecha programada. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, fecha_programada)
select v.id, c.id, 12, v.prog::date
from public.centros c,
     (values ('9001-01-31', '2026-12-10'),   -- programada en el futuro
             ('9001-01-32', '2026-11-20'),   -- programada, realizada después
             ('9001-01-33', '2026-11-20'),   -- programada, no realizada
             ('9001-01-34', '2026-11-20'),   -- programada, reprogramada
             ('9001-01-35', '2026-11-20'),   -- programada, parcial
             ('9001-01-36', '2026-11-20'),   -- programada, sin resultado
             ('9001-01-37', '2026-11-20'),   -- programada, solo un realizado de hace más de 45 días
             ('9001-01-38', '2026-11-20')    -- programada y situación BAJA
     ) as v(id, prog);
update public.planes set situacion = 'BAJA' where id = '9001-01-38';

-- Todos con un mantenimiento del 01/12/2025 (vencen el 01/12/2026)
insert into public.servicios (plan_id, tipo, resultado, fecha)
select id, 'MANTENIMIENTO', 'REALIZADO', date '2025-12-01' from public.planes where id like '9001-01-3%';

insert into public.servicios (plan_id, tipo, resultado, fecha) values
  ('9001-01-32', 'MANTENIMIENTO', 'REALIZADO',    date '2026-11-21'),
  ('9001-01-33', 'MANTENIMIENTO', 'NO REALIZADO', date '2026-11-20'),
  ('9001-01-34', 'MANTENIMIENTO', 'REPROGRAMADO', date '2026-11-19'),
  ('9001-01-35', 'MANTENIMIENTO', 'PARCIAL',      date '2026-11-20');

-- Fecha simulada: 02/12/2026
-- Ciclo anclado (21/12/2026, decisión 3): PROGRAMADO solo si el plan NO está vencido. 9001-01-31 vence el
-- 01/12/2026: el 02/12 y el 10/12 ya está vencido, así que sigue VENCIDO aunque tenga la visita puesta.
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-31'),
          'VENCIDO', '1. vencido con visita futura → sigue VENCIDO');
select is((select estado from public.fn_vencimientos(date '2026-12-10') where plan_id = '9001-01-31'),
          'VENCIDO', '2. vencido con visita justo hoy → sigue VENCIDO');
select is((select estado from public.fn_vencimientos(date '2026-11-25') where plan_id = '9001-01-31'),
          'PROGRAMADO', '1b. no vencido (vence el 01/12) con visita futura → PROGRAMADO');
select is((select estado from public.fn_vencimientos(date '2026-12-01') where plan_id = '9001-01-31'),
          'PROGRAMADO', '2b. el día del vencimiento aún no está vencido → PROGRAMADO');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-32'),
          'AL DÍA', '3. programada y realizada → estado por días (vence 21/11/2027)');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-33'),
          'NO REALIZADO — REPROGRAMAR', '4. NO REALIZADO → NO REALIZADO — REPROGRAMAR');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-34'),
          'NO REALIZADO — REPROGRAMAR', '5. REPROGRAMADO → NO REALIZADO — REPROGRAMAR');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-35'),
          'PARCIAL — COMPLETAR', '6. PARCIAL → PARCIAL — COMPLETAR');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-36'),
          'PENDIENTE DE RESULTADO', '7. programada en el pasado sin resultado → PENDIENTE DE RESULTADO');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-37'),
          'PENDIENTE DE RESULTADO', '8. un realizado de más de 45 días antes de la programada no cuenta');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-38'),
          '—', '9. situación BAJA manda sobre la fecha programada');

select * from finish();
rollback;
