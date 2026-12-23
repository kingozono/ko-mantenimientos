-- Encargo #9 · Prioridad P1–P4. Solo datos ficticios (cliente 9001). Fecha simulada: 02/12/2026.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';

-- v: id, situación, nivel, reclama, fecha del último mantenimiento, fecha programada
insert into public.planes (id, centro_id, periodicidad_meses, situacion, nivel_periodicidad, reclama, fecha_programada)
select v.id, c.id, 12, v.sit, v.nivel, v.reclama, v.prog::date
from public.centros c,
     (values
       ('9001-01-41', 'ACTIVO',      'CONFIRMADO',    false, null),          -- vencido, confirmado → P1
       ('9001-01-42', 'ACTIVO',      'SIN CONFIRMAR', false, null),          -- vencido, sin confirmar → P2
       ('9001-01-43', 'ACTIVO',      'CONFIRMADO',    false, null),          -- próximo → P2
       ('9001-01-44', 'A RECUPERAR', 'CONFIRMADO',    false, null),          -- vencido → P3
       ('9001-01-45', 'OTRA',        'CONFIRMADO',    false, null),          -- vencido, otra situación → P4
       ('9001-01-46', 'ACTIVO',      'CONFIRMADO',    false, null),          -- al día → sin prioridad
       ('9001-01-47', 'ACTIVO',      'CONFIRMADO',    true,  null),          -- al día pero reclama → P1
       ('9001-01-48', 'ACTIVO',      'CONFIRMADO',    false, '2026-11-20'),  -- programada sin resultado → P1
       ('9001-01-49', 'ACTIVO',      'CONFIRMADO',    false, '2026-12-20'),  -- programada futura → sin prioridad
       ('9001-01-50', 'BAJA',        'CONFIRMADO',    false, null),          -- «—» → sin prioridad
       ('9001-01-51', 'ACTIVO',      'CONFIRMADO',    false, null)           -- falta fecha → sin prioridad
     ) as v(id, sit, nivel, reclama, prog);

insert into public.servicios (plan_id, tipo, resultado, fecha)
select v.id, 'MANTENIMIENTO', 'REALIZADO', v.f::date
from (values
  ('9001-01-41', '2025-06-01'), ('9001-01-42', '2025-06-01'), ('9001-01-43', '2025-12-20'),
  ('9001-01-44', '2025-06-01'), ('9001-01-45', '2025-06-01'), ('9001-01-46', '2026-06-01'),
  ('9001-01-47', '2026-06-01'), ('9001-01-48', '2025-06-01'), ('9001-01-49', '2025-06-01'),
  ('9001-01-50', '2025-06-01')
) as v(id, f);

select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-41'), 'P1', '1. ACTIVO vencido con nivel confirmado → P1');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-42'), 'P2', '2. ACTIVO vencido SIN CONFIRMAR → P2');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-43'), 'P2', '3. ACTIVO próximo → P2');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-44'), 'P3', '4. A RECUPERAR → P3');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-45'), 'P4', '5. otra situación → P4');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-46'), null, '6. AL DÍA → sin prioridad');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-47'), 'P1', '7. reclama → P1 aunque esté al día');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-48'), 'P1', '8. PENDIENTE DE RESULTADO → P1');
-- Ciclo anclado (21/12/2026, decisión 3): 9001-01-49 vence el 01/06/2026; con visita el 20/12 sigue VENCIDO y P1.
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-49'), 'P1', '9. vencido con visita futura → sigue P1');
select is((select prioridad from public.fn_vencimientos(date '2026-05-20') where plan_id = '9001-01-49'), null, '9b. PROGRAMADO (no vencido) → sin prioridad');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-50'), null, '10. «—» → sin prioridad');
select is((select prioridad from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-51'), null, '11. FALTA FECHA → sin prioridad');

select * from finish();
rollback;
