-- Ciclo anclado (B2, decisiones de administración del 21/12/2026). Solo datos ficticios (cliente 9001).
-- El vencimiento sigue el contrato: una visita dentro del margen no mueve el ciclo; fuera, «ciclo por decidir».
begin;
create extension if not exists pgtap with schema extensions;
select plan(71);

insert into auth.users(id) values ('00000000-0000-0000-0000-000000094a01'), ('00000000-0000-0000-0000-000000094a02');
insert into public.usuarios(id,nombre,rol) values
  ('00000000-0000-0000-0000-000000094a01','Administración ficticia','administracion'),
  ('00000000-0000-0000-0000-000000094a02','Oficina ficticia','oficina');
insert into public.clientes(codigo_erp,nombre) values ('9001','Cliente ficticio 9001');
insert into public.centros(cliente_id,numero,nombre) select id,'01','Centro ficticio 01' from public.clientes;
insert into public.planes(id,centro_id,periodicidad_meses,nivel_detalle,cantidad_prevista,nivel_periodicidad)
select '9001-01-'||lpad(i::text,2,'0'), c.id, 12, 'CANTIDAD', 1, 'CONFIRMADO'
from public.centros c cross join generate_series(1,20) i;

create function pg_temp.mto(p text, f date) returns bigint language sql as $$
  insert into public.servicios(plan_id,tipo,resultado,fecha) values (p,'MANTENIMIENTO','REALIZADO',f) returning id $$;
create temp table tv as select * from public.fn_vencimientos(date '2000-01-01') limit 0;
create function pg_temp.v(p text, h date) returns tv language sql as $$
  select * from public.fn_vencimientos(h) where plan_id = p $$;

-- ===================================================================== Ajustes y margen
select is((select ciclo_margen_dias::int from public.ajustes_empresa), 90, '1. margen configurado por defecto: 90 días');
select is((select aviso_proximo_dias::int from public.ajustes_empresa), 45, '2. aviso de PRÓXIMO por defecto: 45 días (separado del margen)');
-- El margen efectivo sale de fn_vencimientos (columna margen_dias), según la periodicidad aplicada del plan.
update public.planes set periodicidad_meses = 6 where id = '9001-01-19';
update public.planes set periodicidad_meses = 1 where id = '9001-01-20';
select is((pg_temp.v('9001-01-18', '2027-01-01')).margen_dias, 90, '3. anual: margen 90');
select is((pg_temp.v('9001-01-19', '2027-01-01')).margen_dias, 89, '4. semestral: margen limitado a la mitad del periodo más corto menos un día (89)');
select is((pg_temp.v('9001-01-20', '2027-01-01')).margen_dias, 13, '5. mensual: margen 13 (los ciclos no se solapan)');

-- Entra la regla el 01/01/2027 para los casos con fechas fijas.
-- Los cambios de periodicidad de la preparación se anotan con la fecha de hoy; se fechan antes de ciclo_desde para que
-- la prueba no dependa del día en que se ejecute.
update public.plan_periodicidad_cambios set fecha = date '2000-01-01';
update public.ajustes_empresa set ciclo_desde = date '2027-01-01';
-- Base de los casos: mantenimiento del 15/06/2026 (antes de ciclo_desde) → vence el 15/06/2027.
select pg_temp.mto('9001-01-'||lpad(i::text,2,'0'), date '2026-06-15') from generate_series(1,6) i;

-- ===================================================================== Adelantar 80 días
select pg_temp.mto('9001-01-01', date '2027-03-27');   -- 80 días antes del 15/06/2027
select is((pg_temp.v('9001-01-01', '2027-04-01')).vencimiento, date '2028-06-15',
  '6. adelantar 80 días: el ancla avanza un año desde el vencimiento (15/06/2028), no desde la visita');
select is((pg_temp.v('9001-01-01', '2027-04-01')).ultimo_servicio_vigente, date '2027-03-27', '7. el último servicio es la visita real');
select is((pg_temp.v('9001-01-01', '2027-04-01')).ciclo_por_decidir, false, '8. dentro del margen: nada por decidir');
select is((pg_temp.v('9001-01-01', '2027-04-01')).estado, 'AL DÍA', '9. y el plan queda al día');

-- ===================================================================== Retrasar 80 días
select pg_temp.mto('9001-01-02', date '2027-09-03');   -- 80 días después
select is((pg_temp.v('9001-01-02', '2027-09-10')).vencimiento, date '2028-06-15',
  '10. retrasar 80 días: el siguiente vencimiento sigue en su mes (15/06/2028)');

-- ===================================================================== A 100 días: ciclo por decidir
select pg_temp.mto('9001-01-03', date '2027-09-23');   -- 100 días después
select is((pg_temp.v('9001-01-03', '2027-10-01')).ciclo_por_decidir, true, '11. a 100 días: ciclo por decidir');
select is((pg_temp.v('9001-01-03', '2027-10-01')).vencimiento, date '2027-06-15', '12. mientras no se decide, el ancla anterior se conserva');
select is((pg_temp.v('9001-01-03', '2027-10-01')).prioridad, 'P1', '13. y el plan sale en P1');
select is((pg_temp.v('9001-01-03', '2027-10-01')).fecha_por_decidir, date '2027-09-23', '14. se dice qué visita está por decidir');
select pg_temp.mto('9001-01-04', date '2027-03-07');   -- 100 días antes
select is((pg_temp.v('9001-01-04', '2027-03-10')).ciclo_por_decidir, true, '15. también 100 días antes');

-- ===================================================================== Vencido programado
update public.planes set fecha_programada = date '2027-07-20' where id = '9001-01-05';
select is((pg_temp.v('9001-01-05', '2027-07-01')).estado, 'VENCIDO', '16. vencido con visita futura: sigue VENCIDO');
select is((pg_temp.v('9001-01-05', '2027-07-01')).prioridad, 'P1', '17. con su prioridad');
select is((pg_temp.v('9001-01-05', '2027-07-01')).fecha_visita, date '2027-07-20', '18. y la fecha de visita aparte');
select is((pg_temp.v('9001-01-05', '2027-06-01')).estado, 'PROGRAMADO', '19. antes de vencer, con visita: PROGRAMADO');

-- ===================================================================== Servicio anulado
select pg_temp.mto('9001-01-06', date '2027-04-01');
select is((pg_temp.v('9001-01-06', '2027-04-10')).vencimiento, date '2028-06-15', '20. visita en margen: avanza');
update public.servicios set anulado = true where plan_id = '9001-01-06' and fecha = date '2027-04-01';
select is((pg_temp.v('9001-01-06', '2027-04-10')).vencimiento, date '2027-06-15', '21. se anula el servicio: se recalcula al ancla anterior');

-- ===================================================================== No renuevan dos veces ni otros tipos
select pg_temp.mto('9001-01-01', date '2027-05-01');   -- otra visita del mismo ciclo (reapertura, repaso…)
select is((pg_temp.v('9001-01-01', '2027-05-10')).vencimiento, date '2028-06-15', '22. otra visita del mismo ciclo no renueva dos veces');
select is((pg_temp.v('9001-01-01', '2027-05-10')).ciclo_por_decidir, false, '23. y no deja nada por decidir');
insert into public.servicios(plan_id,tipo,resultado,fecha) values ('9001-01-02','REPARACION','REALIZADO',date '2028-06-01');
select is((pg_temp.v('9001-01-02', '2028-06-10')).vencimiento, date '2028-06-15', '24. una reparación no renueva');

-- ===================================================================== Dos ciclos atrasados
insert into public.servicios(plan_id,tipo,resultado,fecha) values ('9001-01-07','MANTENIMIENTO','REALIZADO',date '2025-03-01');
select pg_temp.mto('9001-01-07', date '2027-03-10');   -- en margen del 01/03/2027, pero el 01/03/2026 sigue sin cubrir
select is((pg_temp.v('9001-01-07', '2027-03-20')).ciclo_por_decidir, true, '25. dos ciclos atrasados: una visita no da por hecho el anterior (por decidir)');
select is((pg_temp.v('9001-01-07', '2027-03-20')).vencimiento, date '2026-03-01', '26. el vencimiento sigue en el ciclo más antiguo sin cubrir');

-- ===================================================================== Semestral
update public.planes set periodicidad_meses = 6 where id in ('9001-01-08', '9001-01-09');
update public.plan_periodicidad_cambios set fecha = date '2000-01-01';
select pg_temp.mto(x, date '2026-10-10') from unnest(array['9001-01-08','9001-01-09']) x;   -- vence el 10/04/2027
select pg_temp.mto('9001-01-08', date '2027-01-11');   -- 89 días antes
select pg_temp.mto('9001-01-09', date '2027-01-10');   -- 90 días antes
select is((pg_temp.v('9001-01-08', '2027-01-20')).vencimiento, date '2027-10-10', '27. semestral a 89 días: dentro del margen, vence el 10/10/2027');
select is((pg_temp.v('9001-01-09', '2027-01-20')).ciclo_por_decidir, true, '28. semestral a 90 días: fuera del margen limitado');
select is((pg_temp.v('9001-01-09', '2027-01-20')).margen_dias, 89, '29. el margen del plan se expone (89)');

-- ===================================================================== Fin de mes: sin arrastre
update public.planes set periodicidad_meses = 1 where id = '9001-01-10';
update public.plan_periodicidad_cambios set fecha = date '2000-01-01';
insert into public.servicios(plan_id,tipo,resultado,fecha) values ('9001-01-10','MANTENIMIENTO','REALIZADO',date '2026-12-31');
select is((pg_temp.v('9001-01-10', '2027-01-01')).vencimiento, date '2027-01-31', '30. mensual desde el 31/12: vence el 31/01');
select pg_temp.mto('9001-01-10', date '2027-01-31');
select pg_temp.mto('9001-01-10', date '2027-02-28');
select is((pg_temp.v('9001-01-10', '2027-03-01')).vencimiento, date '2027-03-31', '31. tras febrero vuelve al 31 (sin arrastrar el 28)');

-- ===================================================================== Plan sin mantenimientos: empieza su ciclo
select pg_temp.mto('9001-01-11', date '2027-02-01');
select is((pg_temp.v('9001-01-11', '2027-02-10')).vencimiento, date '2028-02-01', '32. el primer mantenimiento empieza el ciclo (como antes)');

-- ===================================================================== Cambio de periodicidad (P1 de la revisión de 53a9ae7)
-- Un cambio de periodicidad confirmado en una visita vale desde esa visita: no reinterpreta los ciclos ya cubiertos.
create function pg_temp.mto_p(p text, f date, m smallint) returns bigint language sql as $$
  insert into public.servicios(plan_id,tipo,resultado,fecha,periodicidad_confirmada) values (p,'MANTENIMIENTO','REALIZADO',f,m) returning id $$;
select pg_temp.mto(x, date '2026-06-15') from unnest(array['9001-01-15','9001-01-16']) x;   -- base anual, antes de ciclo_desde
-- 15: el ejemplo de la revisión. Anual; visita 15/06/2027 (cubre); visita 15/06/2028 confirma semestral.
select pg_temp.mto('9001-01-15', date '2027-06-15');
select is((pg_temp.v('9001-01-15', '2028-01-10')).vencimiento, date '2028-06-15', '47. anual: tras cubrir 2027, vence el 15/06/2028');
create temp table s15 as select pg_temp.mto_p('9001-01-15', date '2028-06-15', 6::smallint) as id;
select is((pg_temp.v('9001-01-15', '2028-06-20')).vencimiento, date '2028-12-15',
  '48. se confirma semestral el 15/06/2028: cubre ese vencimiento y el siguiente es el 15/12/2028 (no vuelve a 2026)');
select is((pg_temp.v('9001-01-15', '2028-06-20')).visitas_por_decidir, 0, '49. ninguna visita ya cubierta queda por decidir');
select is((pg_temp.v('9001-01-15', '2028-06-20')).estado, 'AL DÍA', '50. y no reaparecen atrasos (sigue AL DÍA)');
select is((pg_temp.v('9001-01-15', '2028-06-20')).periodicidad_aplicada::int, 6, '51. la periodicidad aplicada es la nueva');
select is((pg_temp.v('9001-01-15', '2028-06-20')).margen_dias, 89, '52. y el margen, el de la nueva (89)');
update public.servicios set anulado = true where id = (select id from s15);
select is((pg_temp.v('9001-01-15', '2028-06-20')).vencimiento, date '2028-06-15', '53. se anula esa visita: vuelve el vencimiento anual');
-- 16: semestral en 2027 y vuelta a anual en 2028; los ciclos cubiertos con cada periodicidad se respetan.
select pg_temp.mto_p('9001-01-16', date '2027-06-15', 6::smallint);
select is((pg_temp.v('9001-01-16', '2027-06-20')).vencimiento, date '2027-12-15', '54. pasa a semestral: el siguiente, 6 meses después del cubierto');
select pg_temp.mto('9001-01-16', date '2027-12-10');
select pg_temp.mto_p('9001-01-16', date '2028-06-15', 12::smallint);
select is((pg_temp.v('9001-01-16', '2028-07-01')).vencimiento, date '2029-06-15', '55. vuelve a anual el 15/06/2028: vence el 15/06/2029');
select is((pg_temp.v('9001-01-16', '2028-07-01')).ciclo_por_decidir, false, '56. sin nada por decidir');

-- 17: la visita que confirma otra periodicidad queda por decidir: el vencimiento pendiente se conserva hasta decidir.
select pg_temp.mto('9001-01-17', date '2026-06-15');
create temp table s17 as select pg_temp.mto_p('9001-01-17', date '2027-09-23', 24::smallint) as id;   -- 100 días tarde
select is((pg_temp.v('9001-01-17', '2027-10-01')).ciclo_por_decidir, true, '60. visita fuera de margen que confirma 24 meses: por decidir');
select is((pg_temp.v('9001-01-17', '2027-10-01')).vencimiento, date '2027-06-15', '61. mientras no se decide, el vencimiento pendiente se conserva');
select is((pg_temp.v('9001-01-17', '2027-10-01')).estado, 'VENCIDO', '62. y el atraso se ve (VENCIDO)');
select is((pg_temp.v('9001-01-17', '2027-10-01')).periodicidad_aplicada::int, 12,
  '64. por decidir: la periodicidad que se devuelve es la que aplica (12), no la pendiente (24)');
select is((pg_temp.v('9001-01-17', '2027-10-01')).margen_dias, 90, '65. y su margen');
insert into public.plan_ciclo_decisiones(plan_id, servicio_id, decision) select '9001-01-17', id, 'MANTENER' from s17;
select is((pg_temp.v('9001-01-17', '2027-10-01')).vencimiento, date '2029-06-15', '63. decidido MANTENER: cubre 2027 y el cambio a 24 meses se aplica entonces');
-- 18: cambio de periodicidad en la ficha del plan (sin visita): vale desde su fecha, no hacia atrás.
select pg_temp.mto('9001-01-18', date '2026-06-15');
select pg_temp.mto('9001-01-18', date '2027-06-15');   -- cubre el 15/06/2027
update public.planes set periodicidad_meses = 6 where id = '9001-01-18';
update public.plan_periodicidad_cambios set fecha = date '2027-08-01' where plan_id = '9001-01-18';
select is((select anterior::int || '→' || nueva::int from public.plan_periodicidad_cambios where plan_id = '9001-01-18'), '12→6',
  '66. el cambio en la ficha queda anotado con la periodicidad anterior y la nueva');
select is((pg_temp.v('9001-01-18', '2027-07-01')).vencimiento, date '2028-06-15', '67. antes de la fecha del cambio, anual (15/06/2028)');
select is((pg_temp.v('9001-01-18', '2027-09-01')).vencimiento, date '2027-12-15',
  '68. desde el cambio, semestral contando desde el ciclo cubierto (15/12/2027), no desde 2026');
select is((pg_temp.v('9001-01-18', '2027-09-01')).visitas_por_decidir, 0, '69. la visita que ya cubrió su ciclo no queda por decidir');
select is((pg_temp.v('9001-01-18', '2027-09-01')).estado, 'AL DÍA', '70. y no reaparece ningún atraso');
select is((pg_temp.v('9001-01-18', '2027-09-01')).periodicidad_origen, 'PLAN', '71. periodicidad del plan');

-- ===================================================================== Un solo sitio para el cálculo (P0 de la revisión de 53a9ae7)
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('fn_vencimientos_detalle', 'fn_vencimientos_ciclo', 'fn_ciclo_plan', 'fn_ciclo_margen')),
  0, '57. no hay otra función que calcule el vencimiento o el ciclo');
select ok(exists (select 1 from pg_depend d join pg_rewrite rw on rw.oid = d.objid
                  where rw.ev_class = 'public.v_vencimientos_ciclo'::regclass
                    and d.refobjid = 'public.fn_vencimientos(date)'::regprocedure),
  '58. la vista del ciclo sale de fn_vencimientos');
select is((select array_agg(column_name::text order by ordinal_position) from information_schema.columns
           where table_schema = 'public' and table_name = 'v_vencimientos'),
  array['plan_id','centro_id','situacion','reclama','nivel_periodicidad','activo','ultimo_servicio_vigente','periodicidad_aplicada',
        'periodicidad_origen','vencimiento','dias','estado','prioridad','activo_efectivo'],
  '59. v_vencimientos conserva sus 14 columnas, en el mismo orden');

-- ===================================================================== Decisiones (fechas relativas a hoy en Madrid)
create temp table h as select (now() at time zone 'Europe/Madrid')::date as hoy;
update public.ajustes_empresa set ciclo_desde = (select hoy - 200 from h);
-- 12 y 13: vencían hace 130 días; visita hace 30 (100 días tarde). 14: dos ciclos atrasados; visita hace 5 días.
insert into public.servicios(plan_id,tipo,resultado,fecha)
select x, 'MANTENIMIENTO', 'REALIZADO', ((select hoy - 130 from h) - interval '12 months')::date from unnest(array['9001-01-12','9001-01-13']) x;
insert into public.servicios(plan_id,tipo,resultado,fecha)
values ('9001-01-14','MANTENIMIENTO','REALIZADO',((select hoy - 10 from h) - interval '24 months')::date);
create temp table k(n text primary key, v bigint);
grant all on k, h to authenticated;
insert into k select 's12', pg_temp.mto('9001-01-12', (select hoy - 30 from h));
insert into k select 's13', pg_temp.mto('9001-01-13', (select hoy - 30 from h));
insert into k select 's14', pg_temp.mto('9001-01-14', (select hoy - 5 from h));

select is((select ciclo_por_decidir from public.v_vencimientos_ciclo where plan_id = '9001-01-12'), true, '33. la vista del ciclo lo marca por decidir');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000094a02","role":"authenticated"}',true);
set local role authenticated;
select throws_like($$ select public.fn_plan_ciclo_decidir(gen_random_uuid(),'9001-01-12',(select v from k where n='s12'),'MANTENER') $$,
  '%Solo administración%', '34. oficina no decide el ciclo');
select throws_like($$ insert into public.plan_ciclo_decisiones(plan_id,servicio_id,decision) values ('9001-01-12',(select v from k where n='s12'),'MANTENER') $$,
  '%permission denied%', '35. nadie escribe la decisión directamente');
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000094a01","role":"authenticated"}',true);
set local role authenticated;

select throws_like($$ select public.fn_plan_ciclo_decidir(gen_random_uuid(),'9001-01-12',(select v from k where n='s13'),'MANTENER') $$,
  '%no está pendiente de decidir%', '36. solo sobre la visita pendiente de ese plan');
select lives_ok($$ select public.fn_plan_ciclo_decidir('00000000-0000-0000-0000-000000094c01','9001-01-12',(select v from k where n='s12'),'MANTENER','Ficticio') $$,
  '37. administración: mantener el ciclo');
select is((select vencimiento from public.v_vencimientos where plan_id = '9001-01-12'),
  ((select hoy - 130 from h) + interval '12 months')::date, '38. MANTENER: la visita cuenta para el periodo pendiente y el siguiente queda en su mes');
select is((select ciclo_por_decidir from public.v_vencimientos_ciclo where plan_id = '9001-01-12'), false, '39. y ya no está por decidir');
select is(public.fn_plan_ciclo_decidir('00000000-0000-0000-0000-000000094c01','9001-01-12',(select v from k where n='s12'),'MANTENER','Ficticio'),
  (select id from public.plan_ciclo_decisiones where servicio_id = (select v from k where n='s12')), '40. reintento con la misma clave: misma decisión, sin duplicar');
select is((select count(*)::int from public.eventos where tipo = 'plan_ciclo_decidir' and registro_id =
  (select id::text from public.plan_ciclo_decisiones where servicio_id = (select v from k where n='s12'))), 1, '41. deja un evento');

select lives_ok($$ select public.fn_plan_ciclo_decidir(gen_random_uuid(),'9001-01-13',(select v from k where n='s13'),'REINICIAR','Ficticio') $$,
  '42. administración: reiniciar desde la visita');
select is((select vencimiento from public.v_vencimientos where plan_id = '9001-01-13'),
  ((select hoy - 30 from h) + interval '12 months')::date, '43. REINICIAR: vence un año después de la visita');

select lives_ok($$ select public.fn_plan_ciclo_decidir(gen_random_uuid(),'9001-01-14',(select v from k where n='s14'),'MANTENER') $$,
  '44. dos ciclos atrasados: mantener cubre solo el más antiguo');
select is((select estado from public.v_vencimientos where plan_id = '9001-01-14'), 'VENCIDO',
  '45. y el plan sigue VENCIDO por el ciclo siguiente (no se dan por hechos)');
reset role;
update public.servicios set anulado = true where id = (select v from k where n='s13');
select is((select vencimiento from public.v_vencimientos where plan_id = '9001-01-13'),
  ((select hoy - 130 from h))::date, '46. se anula la visita decidida: vuelve al ancla anterior');

select * from finish();
rollback;
