-- Encargo #6 · Vencimiento con fecha simulada. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- Datos ficticios
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes where codigo_erp = '9001';

insert into public.planes (id, centro_id, periodicidad_meses)
select v.id, c.id, v.meses
from public.centros c,
     (values ('9001-01-01', 12), ('9001-01-02', 12), ('9001-01-03', 12),
             ('9001-01-06', 12), ('9001-01-07', null), ('9001-01-08', 12),
             ('9001-01-09', 12), ('9001-01-10', 12)) as v(id, meses);
update public.planes set situacion = 'BAJA' where id = '9001-01-06';

-- 9001-01-01: realizado el 15/12/2025 (último equipo terminado ese día) → vence 15/12/2026
insert into public.servicios (plan_id, tipo, resultado, fecha, fecha_renovacion)
values ('9001-01-01', 'MANTENIMIENTO', 'REALIZADO', date '2025-12-14', date '2025-12-15');

-- 9001-01-02: servicio de 2025 + albarán histórico más reciente; una reparación posterior y un anulado no cuentan
insert into public.servicios (plan_id, tipo, resultado, fecha) values
  ('9001-01-02', 'MANTENIMIENTO', 'REALIZADO', date '2025-03-01');
insert into public.albaranes (serie, numero, fecha, plan_id, origen)
  values ('2', 'F-0001', date '2025-06-10', '9001-01-02', 'HISTORICO');
insert into public.servicios (plan_id, tipo, resultado, fecha) values
  ('9001-01-02', 'REPARACION', 'REALIZADO', date '2025-09-01');
insert into public.servicios (plan_id, tipo, resultado, fecha, anulado) values
  ('9001-01-02', 'MANTENIMIENTO', 'REALIZADO', date '2025-10-01', true);

-- 9001-01-03: periodicidad confirmada de 6 meses gana a la del plan (12)
insert into public.servicios (plan_id, tipo, resultado, fecha, periodicidad_confirmada)
values ('9001-01-03', 'MANTENIMIENTO', 'REALIZADO', date '2026-05-20', 6);

-- 9001-01-07: sin periodicidad en el plan → 12 por defecto
insert into public.servicios (plan_id, tipo, resultado, fecha)
values ('9001-01-07', 'MANTENIMIENTO', 'REALIZADO', date '2026-01-10');

-- 9001-01-08: un servicio anterior a 2000 no cuenta
insert into public.servicios (plan_id, tipo, resultado, fecha)
values ('9001-01-08', 'MANTENIMIENTO', 'REALIZADO', date '1999-12-31');

-- 9001-01-09: albarán histórico vinculado a un servicio, con fecha posterior → manda el servicio
insert into public.servicios (plan_id, tipo, resultado, fecha, fecha_renovacion)
values ('9001-01-09', 'MANTENIMIENTO', 'REALIZADO', date '2026-01-14', date '2026-01-15');
insert into public.albaranes (serie, numero, fecha, plan_id, origen, servicio_id, vinculado_en)
select '2', 'F-0002', date '2026-01-20', '9001-01-09', 'HISTORICO', id, now()
from public.servicios where plan_id = '9001-01-09';

-- 9001-01-10: servicio anulado con su albarán vinculado → el albarán no renueva
insert into public.servicios (plan_id, tipo, resultado, fecha, anulado)
values ('9001-01-10', 'MANTENIMIENTO', 'REALIZADO', date '2026-02-01', true);
insert into public.albaranes (serie, numero, fecha, plan_id, origen, servicio_id, vinculado_en)
select '2', 'F-0003', date '2026-02-05', '9001-01-10', 'HISTORICO', id, now()
from public.servicios where plan_id = '9001-01-10';

-- Caso A, fecha simulada 02/12/2026
select is((select vencimiento from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-01'),
          date '2026-12-15', '1. renueva con el día del último equipo terminado: vence 15/12/2026');
select is((select dias from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-01'),
          13, '2. días = vencimiento − fecha simulada');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-01'),
          'PRÓXIMO', '3. 13 días → PRÓXIMO');
select is((select estado from public.fn_vencimientos(date '2026-10-30') where plan_id = '9001-01-01'),
          'AL DÍA', '4. 46 días → AL DÍA');
select is((select estado from public.fn_vencimientos(date '2026-12-15') where plan_id = '9001-01-01'),
          'PRÓXIMO', '5. el propio día del vencimiento → PRÓXIMO');
select is((select estado from public.fn_vencimientos(date '2026-12-16') where plan_id = '9001-01-01'),
          'VENCIDO', '6. un día después → VENCIDO');

-- Último servicio vigente
select is((select ultimo_servicio_vigente from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-02'),
          date '2025-06-10', '7. el albarán histórico más reciente cuenta como último servicio');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-02'),
          date '2026-06-10', '8. la reparación y el servicio anulado no renuevan');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-02'),
          'VENCIDO', '9. vencido desde el 10/06/2026');

-- Periodicidad
select is((select periodicidad_aplicada from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-03'),
          6::smallint, '10. la periodicidad confirmada en el servicio gana a la del plan');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-03'),
          date '2026-11-20', '11. 20/05/2026 + 6 meses = 20/11/2026');
select is((select periodicidad_origen from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-07'),
          'POR DEFECTO (12)', '12. sin periodicidad en plan ni servicio → 12 meses');
select is((select vencimiento from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-07'),
          date '2027-01-10', '13. 10/01/2026 + 12 meses = 10/01/2027');

-- Otros estados
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-06'),
          '—', '14. situación BAJA → «—»');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-08'),
          'FALTA FECHA', '15. un servicio anterior a 2000 no cuenta → FALTA FECHA');

-- Fecha simulada: lo de después de p_hoy no cuenta
select is((select ultimo_servicio_vigente from public.fn_vencimientos(date '2025-12-01') where plan_id = '9001-01-01'),
          null::date, '16. a una fecha anterior al servicio, ese servicio aún no cuenta');

-- Albaranes vinculados
select is((select ultimo_servicio_vigente from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-09'),
          date '2026-01-15', '20. un albarán vinculado no mueve la fecha: manda el último equipo terminado');
select is((select estado from public.fn_vencimientos(date '2026-12-02') where plan_id = '9001-01-10'),
          'FALTA FECHA', '21. anulado el servicio, su albarán vinculado no renueva');

-- La vista y los permisos
select has_view('public', 'v_vencimientos', '17. existe la vista v_vencimientos');
select ok(not has_function_privilege('anon', 'public.fn_vencimientos(date)', 'execute'),
          '18. anon no puede ejecutar fn_vencimientos');
select ok(not has_table_privilege('anon', 'public.v_vencimientos', 'select'),
          '19. anon no puede leer v_vencimientos');

select * from finish();
rollback;
