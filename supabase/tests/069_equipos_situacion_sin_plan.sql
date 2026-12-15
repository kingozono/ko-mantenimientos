-- #403 · Primer corte de compatibilidad: v_equipos_situacion no pierde equipos por falta de plan.
-- La creación de trabajos sin plan sigue desactivada (catálogo de tipos: REP sin plan, alta_sin_plan_habilitada = false); para ensayar
-- el caso futuro se habilita SOLO dentro de esta transacción (se deshace con el rollback). Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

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
-- FIC-69-3: pertenece al plan activo (y vencido) 9001-69-01, pero NO está en el trabajo del plan.
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-69-3' from public.centros where numero = '69';
insert into public.plan_equipos (plan_id, equipo_id) select '9001-69-01', id from public.equipos where numero_serie like 'FIC-69-%';
insert into public.servicios (plan_id, tipo, resultado, fecha) values ('9001-69-01', 'MANTENIMIENTO', 'REALIZADO', current_date - 400);
-- Trabajo de hoy (con plan): sus dos equipos en el taller y una fila por cantidad.
create temp table tp as select public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000069b1', '9001-69-01', 'MANTENIMIENTO', 'IDENTIFICADOS', 2, null,
  array(select id from public.equipos where numero_serie in ('FIC-69-1', 'FIC-69-2') order by id), '00000000-0000-0000-0000-0000000069a1', 'OFICINA') as id;
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000069a2';
update public.trabajo_equipos set situacion = 'EN_TALLER';

-- Foto de la vista con los datos de hoy (todo con plan): debe ser la que da la versión anterior (ensayo aparte) y
-- conservar centro, cliente, progreso y vencimiento.
select is((select count(*)::int from public.v_equipos_situacion where trabajo_id is not null), 2, '1. con plan: las dos unidades del trabajo, como antes');
select ok((select bool_and(centro = 'Centro ficticio 69' and cliente = 'Cliente ficticio' and cliente_codigo = '9001')
            from public.v_equipos_situacion where trabajo_id is not null), '2. con plan: centro y cliente del plan');
select ok((select bool_and(alcance_vigente = 2 and trabajo_pendientes = 2 and estado_plan is not null and prioridad is not null)
            from public.v_equipos_situacion where trabajo_id is not null), '3. con plan: progreso del trabajo y vencimiento del plan, intactos');
select is((select count(*)::int from public.v_equipos_situacion where equipo_id is null), 0, '4. no aparece ninguna fila nueva');

-- La creación sin plan sigue desactivada.
select throws_ok($$ insert into public.trabajos (plan_id, tipo, centro_id) values (null, 'REPARACION', (select id from public.centros where numero = '70')) $$,
  'P0001', 'El tipo Reparación (REP) aún no se puede abrir sin plan: Sin plan pendiente: cierre sin servicio, pedidos con T-xxxxx y equipos sin plan',
  '5. crear un trabajo sin plan sigue rechazado (catálogo: REP sin plan no está habilitado)');

-- Ensayo del caso futuro, solo dentro de esta transacción: un trabajo sin plan (reparación) con un equipo
-- identificado del centro 70 y una fila por cantidad.
create temp table venc_antes as select plan_id, vencimiento, estado, prioridad from public.v_vencimientos where plan_id = '9001-69-01';
update public.tipos_trabajo set alta_sin_plan_habilitada = true where codigo = 'REP';
insert into public.trabajos (plan_id, tipo, donde_se_hace, tecnico_id, centro_id)
select null, 'REPARACION', 'TALLER', '00000000-0000-0000-0000-0000000069a3', id from public.centros where numero = '70';
create temp table ts as select max(id) as id from public.trabajos where plan_id is null;
grant select on ts to authenticated;
grant select on tp to authenticated;
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion)
select ts.id, e.id, 1, 'EN_TALLER' from ts, public.equipos e where e.numero_serie in ('FIC-70-1', 'FIC-69-3');
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion) select id, 3, 'EN_TALLER' from ts;

select is((select count(*)::int from public.v_equipos_situacion where trabajo_id = (select id from ts)), 3,
  '6. sin plan: los dos equipos identificados y la fila por cantidad NO desaparecen');
select is((select v.centro from public.v_equipos_situacion v join public.equipos e on e.id = v.equipo_id
            where v.trabajo_id = (select id from ts) and e.numero_serie = 'FIC-70-1'),
  'Centro ficticio 70', '7. sin plan: el equipo identificado conserva su centro (custodia)');
select is((select v.cliente_codigo from public.v_equipos_situacion v join public.equipos e on e.id = v.equipo_id
            where v.trabajo_id = (select id from ts) and e.numero_serie = 'FIC-70-1'),
  '9001', '8. sin plan: y su cliente');
select is((select situacion from public.v_equipos_situacion where trabajo_id = (select id from ts) and equipo_id is null),
  'EN_TALLER', '9. sin plan: la fila por cantidad conserva su situación (centro vacío hasta que el trabajo tenga centro)');
select ok((select plan_id is null and vencimiento is null and estado_plan is null and prioridad is null
             from public.v_equipos_situacion v join public.equipos e on e.id = v.equipo_id
            where v.trabajo_id = (select id from ts) and e.numero_serie = 'FIC-70-1'),
  '10. sin plan: sin vencimiento ni prioridad (no crea efectos de mantenimiento)');
select is((select count(*)::int from public.v_equipos_situacion where trabajo_id = (select id from tp)), 2,
  '11. el trabajo con plan sigue igual');
select is((select count(*)::int from public.v_vencimientos where plan_id is null), 0, '12. vencimientos: ninguno sin plan');

-- Filtro previo (P2): con los datos de hoy también cambia algo. FIC-71-1 no tiene plan_equipos activo y está en el
-- trabajo CON plan (tp), que el técnico a3 no ve: la versión anterior lo perdía (inner join a planes con plan vacío);
-- ahora aparece solo con su ubicación y su centro, sin trabajo ni plan.
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Generador ficticio', 'FIC-71-1' from public.centros where numero = '70';
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion)
select tp.id, e.id, 1, 'EN_TALLER' from tp, public.equipos e where e.numero_serie = 'FIC-71-1';

-- Revisión preventiva (R13): FIC-69-3 pertenece al plan activo y vencido 9001-69-01 y entra por una reparación SIN plan.
create temp table r(n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.fila69_3() returns public.v_equipos_situacion language sql as $$
  select v.* from public.v_equipos_situacion v join public.equipos e on e.id = v.equipo_id where e.numero_serie = 'FIC-69-3' $$;
create function pg_temp.como(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;

-- Oficina (ve todos los trabajos)
select pg_temp.como('00000000-0000-0000-0000-0000000069a1');
set local role authenticated;
insert into r select 'of', row(f.trabajo_id, f.plan_id, f.vencimiento, f.prioridad, f.estado_plan, f.centro, f.trabajo_visible)::text from pg_temp.fila69_3() f;
insert into r select 'of_cant', count(*)::text from public.v_equipos_situacion where trabajo_id = (select id from ts) and equipo_id is null;
reset role;
-- Técnico asignado a la reparación (a3)
select pg_temp.como('00000000-0000-0000-0000-0000000069a3');
set local role authenticated;
insert into r select 'asig', row(f.trabajo_id, f.plan_id, f.vencimiento, f.prioridad, f.estado_plan, f.centro, f.trabajo_visible)::text from pg_temp.fila69_3() f;
insert into r select 'asig_cant', count(*)::text from public.v_equipos_situacion where trabajo_id = (select id from ts) and equipo_id is null;
insert into r select 'asig_71', string_agg(row(f.trabajo_id, f.plan_id, f.situacion, f.trabajo_visible, f.centro)::text, ' | ')
  from public.v_equipos_situacion f join public.equipos e on e.id = f.equipo_id where e.numero_serie = 'FIC-71-1';
reset role;
-- Otro técnico (a2, el del mantenimiento): no ve la reparación
select pg_temp.como('00000000-0000-0000-0000-0000000069a2');
set local role authenticated;
insert into r select 'otro', row(f.trabajo_id, f.situacion, f.trabajo_visible, f.plan_id)::text from pg_temp.fila69_3() f;
insert into r select 'otro_ts', count(*)::text from public.v_equipos_situacion where trabajo_id = (select id from ts);
insert into r select 'otro_cant', count(*)::text from public.v_equipos_situacion where equipo_id is null and cantidad = 3;
insert into r select 'otro_tp', count(*)::text from public.v_equipos_situacion where trabajo_id = (select id from tp);
insert into r select 'otro_70', row(f.trabajo_id, f.plan_id, f.situacion, f.trabajo_visible, f.centro)::text
  from public.v_equipos_situacion f join public.equipos e on e.id = f.equipo_id where e.numero_serie = 'FIC-70-1';
reset role;

select is((select v from r where n = 'of'), format('(%s,,,,,"Centro ficticio 69",t)', (select id from ts)),
  '13. Oficina: el equipo del plan activo, en la reparación sin plan, NO hereda plan, vencimiento, prioridad ni estado; conserva su centro');
select is((select v from r where n = 'asig'), format('(%s,,,,,"Centro ficticio 69",t)', (select id from ts)),
  '14. técnico asignado: lo mismo');
select is((select v from r where n = 'of_cant'), '1', '15. Oficina: ve la fila por cantidad de la reparación sin plan');
select is((select v from r where n = 'asig_cant'), '1', '16. técnico asignado: ve la fila por cantidad');
select is((select v from r where n = 'otro_ts'), '0', '17. otro técnico: no ve ninguna fila de la reparación');
select is((select v from r where n = 'otro_cant'), '0', '18. otro técnico: no ve la fila por cantidad ajena');
select is((select v from r where n = 'otro'), '(,EN_TALLER,f,9001-69-01)',
  '19. otro técnico: del equipo solo ve dónde está (en el taller), sin el trabajo; con su plan de siempre, como hasta ahora');
select is((select v from r where n = 'otro_tp'), '3', '20. otro técnico: sigue viendo su trabajo con plan (sus tres equipos)');
select is((select count(*)::int from public.v_equipos_situacion v join public.equipos e on e.id = v.equipo_id
            where e.numero_serie = 'FIC-69-3' and v.trabajo_id = (select id from ts) and v.plan_id is not null), 0,
  '21. (superusuario) ninguna fila de la reparación lleva el plan del equipo');
select ok((select (v.vencimiento, v.estado, v.prioridad) is not distinct from (a.vencimiento, a.estado, a.prioridad)
            from public.v_vencimientos v, venc_antes a where v.plan_id = a.plan_id),
  '22. el plan activo conserva vencimiento, estado y prioridad (iguales que antes de la reparación)');
select ok((select count(*) = 1 from public.v_vencimientos where plan_id = '9001-69-01'), '23. el plan activo sigue en vencimientos (una vez)');
select is((select count(*)::int from public.trabajos where plan_id = '9001-69-01'), 1, '24. la reparación no crea ni toca trabajos del plan');
select is((select count(*)::int from public.servicios where plan_id = '9001-69-01'), 1, '25. ni servicios del plan');
select ok(not has_table_privilege('anon', 'public.v_equipos_situacion', 'select'), '26. anon sin acceso, como antes');
select ok((select coalesce(array_to_string(reloptions, ','), '') like '%security_invoker=true%' from pg_class where oid = 'public.v_equipos_situacion'::regclass),
  '27. la vista sigue con security_invoker');

select is((select v from r where n = 'otro_70'), '(,,EN_TALLER,f,"Centro ficticio 70")',
  '28. equipo sin plan_equipos activo en un trabajo que el perfil no ve (reparación sin plan): antes se perdía; ahora solo ubicación y centro, sin trabajo ni plan');
select is((select v from r where n = 'asig_71'), '(,,EN_TALLER,f,"Centro ficticio 70")',
  '29. lo mismo con los datos de hoy (trabajo CON plan que el perfil no ve): antes se perdía; ahora una fila, sin trabajo ni plan');

-- Un equipo en dos reparaciones sin plan a la vez (FIC-69-3, del plan activo): una sola fila, sin herencia.
insert into public.trabajos (plan_id, tipo, donde_se_hace, tecnico_id, centro_id)
select null, 'REPARACION', 'TALLER', '00000000-0000-0000-0000-0000000069a3', id from public.centros where numero = '70';
insert into public.trabajo_equipos (trabajo_id, equipo_id, cantidad, situacion)
select (select max(id) from public.trabajos where plan_id is null), e.id, 1, 'EN_TALLER' from public.equipos e where e.numero_serie = 'FIC-69-3';
select pg_temp.como('00000000-0000-0000-0000-0000000069a1');
set local role authenticated;
insert into r select 'dos_of', count(*) || ',' || max(trabajos_abiertos) || ',' || bool_and(plan_id is null and vencimiento is null and prioridad is null and estado_plan is null)
  from public.v_equipos_situacion v join public.equipos e on e.id = v.equipo_id where e.numero_serie = 'FIC-69-3';
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000069a3');
set local role authenticated;
insert into r select 'dos_asig', count(*) || ',' || max(trabajos_abiertos) || ',' || bool_and(plan_id is null and vencimiento is null and prioridad is null and estado_plan is null)
  from public.v_equipos_situacion v join public.equipos e on e.id = v.equipo_id where e.numero_serie = 'FIC-69-3';
reset role;
select is((select v from r where n = 'dos_of'), '1,2,true', '30. dos reparaciones (Oficina): una sola fila, dos trabajos abiertos, sin plan ni vencimiento heredados');
select is((select v from r where n = 'dos_asig'), '1,2,true', '31. dos reparaciones (técnico asignado): lo mismo');

select * from finish();
rollback;
