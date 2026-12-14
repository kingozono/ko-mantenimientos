-- #403 · Primer corte de compatibilidad: v_equipos_situacion no pierde equipos por falta de plan.
-- La creación de trabajos sin plan sigue desactivada (trabajos.plan_id NOT NULL); para ensayar el caso futuro se
-- quita la restricción SOLO dentro de esta transacción (se deshace con el rollback). Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000069a1'), ('00000000-0000-0000-0000-0000000069a2'),
  ('00000000-0000-0000-0000-0000000069a3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000069a1', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-0000000069a2', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-0000000069a3', 'Otro técnico ficticio', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, n, 'Centro ficticio ' || n from public.clientes, (values ('69'), ('70')) v(n);
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion)
select '9001-69-01', id, 12, 'SIN_CANTIDAD', 'ACTIVO' from public.centros where numero = '69';
insert into public.equipos (centro_id, modelo, numero_serie)
select c.id, 'Generador ficticio', 'FIC-69-' || n from public.centros c, generate_series(1, 2) n where c.numero = '69';
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-70-1' from public.centros where numero = '70';
insert into public.plan_equipos (plan_id, equipo_id) select '9001-69-01', id from public.equipos where numero_serie like 'FIC-69-%';
insert into public.servicios (plan_id, tipo, resultado, fecha) values ('9001-69-01', 'MANTENIMIENTO', 'REALIZADO', current_date - 400);
-- Trabajo de hoy (con plan): sus dos equipos en el taller y una fila por cantidad.
create temp table tp as select public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000069b1', '9001-69-01', 'MANTENIMIENTO', 'IDENTIFICADOS', 2, null,
  array(select id from public.equipos where numero_serie like 'FIC-69-%' order by id), '00000000-0000-0000-0000-0000000069a1', 'OFICINA') as id;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000069a2';
update public.trabajo_equipos set situacion = 'EN_TALLER';

-- Foto de la vista con los datos de hoy (todo con plan): debe ser la que da la versión anterior (ensayo aparte) y
-- conservar centro, cliente, progreso y vencimiento.
select is((select count(*)::int from public.v_equipos_situacion), 2, '1. con plan: las dos unidades, como antes');
select ok((select bool_and(centro = 'Centro ficticio 69' and cliente = 'Cliente ficticio' and cliente_codigo = '9001')
            from public.v_equipos_situacion), '2. con plan: centro y cliente del plan');
select ok((select bool_and(alcance_vigente = 2 and trabajo_pendientes = 2 and estado_plan is not null and prioridad is not null)
            from public.v_equipos_situacion), '3. con plan: progreso del trabajo y vencimiento del plan, intactos');
select is((select count(*)::int from public.v_equipos_situacion where equipo_id is null), 0, '4. no aparece ninguna fila nueva');

-- La creación sin plan sigue desactivada.
select throws_ok($$ insert into public.trabajos (plan_id, tipo) values (null, 'REPARACION') $$, '23502', null,
  '5. crear un trabajo sin plan sigue rechazado (plan_id NOT NULL)');

-- Ensayo del caso futuro, solo dentro de esta transacción: un trabajo sin plan (reparación) con un equipo
-- identificado del centro 70 y una fila por cantidad.
alter table public.trabajos alter column plan_id drop not null;
insert into public.trabajos (plan_id, tipo, donde_se_hace, tecnico_id) values (null, 'REPARACION', 'TALLER', '00000000-0000-0000-0000-0000000069a3');
create temp table ts as select max(id) as id from public.trabajos where plan_id is null;
grant select on ts to authenticated;
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion)
select ts.id, e.id, 1, 'EN_TALLER' from ts, public.equipos e where e.numero_serie = 'FIC-70-1';
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion) select id, 3, 'EN_TALLER' from ts;

select is((select count(*)::int from public.v_equipos_situacion where trabajo_id = (select id from ts)), 2,
  '6. sin plan: el equipo identificado y la fila por cantidad NO desaparecen');
select is((select centro from public.v_equipos_situacion where trabajo_id = (select id from ts) and equipo_id is not null),
  'Centro ficticio 70', '7. sin plan: el equipo identificado conserva su centro (custodia)');
select is((select cliente_codigo from public.v_equipos_situacion where trabajo_id = (select id from ts) and equipo_id is not null),
  '9001', '8. sin plan: y su cliente');
select is((select situacion from public.v_equipos_situacion where trabajo_id = (select id from ts) and equipo_id is null),
  'EN_TALLER', '9. sin plan: la fila por cantidad conserva su situación (centro vacío hasta que el trabajo tenga centro)');
select ok((select plan_id is null and vencimiento is null and estado_plan is null and prioridad is null
             from public.v_equipos_situacion where trabajo_id = (select id from ts) and equipo_id is not null),
  '10. sin plan: sin vencimiento ni prioridad (no crea efectos de mantenimiento)');
select is((select count(*)::int from public.v_equipos_situacion where trabajo_id = (select id from tp)), 2,
  '11. el trabajo con plan sigue igual');
select is((select count(*)::int from public.v_vencimientos where plan_id is null), 0, '12. vencimientos: ninguno sin plan');

-- Accesos sin cambios: el técnico ve lo suyo; el otro técnico ve su trabajo sin plan; anon nada.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000069a2","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.v_equipos_situacion where trabajo_id = (select id from ts)), 0,
  '13. el técnico no ve el trabajo sin plan de otro técnico');
reset role;
select ok(not has_table_privilege('anon', 'public.v_equipos_situacion', 'select'), '14. anon sin acceso, como antes');

select * from finish();
rollback;
