-- La baja del centro da de baja sus planes, y «Reclama» se quita al atender el plan (28/12/2026). Datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);
insert into auth.users (id) values ('00000000-0000-0000-0000-000000114a01');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-000000114a01', 'Administración ficticia', 'administracion');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, n from public.clientes, unnest(array['01', '02']) n where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses, donde_se_hace)
select '9001-' || numero || '-0' || k, id, 12, 'CENTRO' from public.centros, generate_series(1, 3) k;
create function pg_temp.yo() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000114a01'::uuid $$;
create function pg_temp.activos() returns text language sql as $$ select coalesce(string_agg(id, ' ' order by id), '') from public.planes where activo $$;
create function pg_temp.centro(n text, si boolean) returns text language sql as $$
  select public.fn_dato_editar(gen_random_uuid(), 'centros', (select id::text from public.centros where numero = n),
    jsonb_build_object('activo', si), jsonb_build_object('activo', not si), pg_temp.yo()) $$;

-- 1. Baja del centro
select public.fn_dato_editar(gen_random_uuid(), 'planes', '9001-01-03', '{"activo": false}', '{"activo": true}', pg_temp.yo());
select public.fn_trabajo_abrir(gen_random_uuid(), '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 1);
select pg_temp.centro('01', false);
select is(pg_temp.activos(), '9001-02-01 9001-02-02 9001-02-03', '1. la baja del centro da de baja sus planes y no toca los de otro centro');
select is((select string_agg(id || baja_por_centro::text, ' ' order by id) from public.planes where id like '9001-01-%'),
  '9001-01-01true 9001-01-02true 9001-01-03false', '2. se distingue el que dio de baja una persona');
select ok((select bool_and(baja_en is not null) from public.planes where id like '9001-01-%'), '3. con su fecha de baja');
select is((select count(*)::int from public.eventos where tipo = 'dato_editar' and datos ->> 'por' = 'CENTRO' and datos -> 'campos' -> 'activo' -> 'despues' = 'false' and autor = pg_temp.yo() and tabla = 'planes'), 2, '4. un evento por plan, con su autor');
select is((select estado from public.trabajos where plan_id = '9001-01-01'), 'ABIERTO', '5. el trabajo abierto no se toca');
select is((select count(*)::int from public.v_vencimientos), 3, '6. en Vencimientos solo quedan los del otro centro');
select pg_temp.centro('01', true);
select is(pg_temp.activos(), '9001-01-01 9001-01-02 9001-02-01 9001-02-02 9001-02-03', '7. al volver el centro vuelven los suyos, y no el que dio de baja una persona');
select ok(not exists (select 1 from public.planes where baja_por_centro), '8. sin marca');
select is((select count(*)::int from public.planes where activo and baja_en is not null), 0, '9. ni fecha de baja');
select is((select count(*)::int from public.eventos where tipo = 'dato_editar' and datos ->> 'por' = 'CENTRO' and datos -> 'campos' -> 'activo' -> 'despues' = 'true'), 2, '10. y su evento');
select pg_temp.centro('01', false);
select lives_ok($$ select public.fn_dato_editar(gen_random_uuid(), 'planes', '9001-01-02', '{"activo": true}', '{"activo": false}', pg_temp.yo()) $$, '11. un plan se puede dar de alta a mano');
select ok((select not baja_por_centro from public.planes where id = '9001-01-02'), '12. y pierde la marca');
select public.fn_dato_editar(gen_random_uuid(), 'planes', '9001-01-02', '{"activo": false}', '{"activo": true}', pg_temp.yo());
select pg_temp.centro('01', true);
select is((select string_agg(id, ' ' order by id) from public.planes where activo and id like '9001-01-%'), '9001-01-01', '13. la baja posterior de una persona manda');
update public.clientes set activo = false where codigo_erp = '9001';
select is((select count(*)::int from public.planes where activo), 4, '14. la baja del cliente no cambia los planes: dejan de contar, como siempre');
update public.clientes set activo = true where codigo_erp = '9001';

-- 2. «Reclama». La marca y el trabajo comparten la hora de la transacción: se fechan a mano.
create function pg_temp.marcar(p text, hace interval) returns void language plpgsql as $$ begin
  perform public.fn_dato_editar(gen_random_uuid(), 'planes', p, '{"reclama": true}', '{"reclama": false}', pg_temp.yo());
  update public.eventos set registrado_en = now() - hace where tabla = 'planes' and registro_id = p and tipo = 'dato_editar' and datos -> 'campos' ? 'reclama'; end $$;
create function pg_temp.cerrar(p text, t text, r text, dia date) returns bigint language plpgsql as $$ declare v bigint; begin
  insert into public.trabajos (plan_id, tipo, donde_se_hace) values (p, t, 'CENTRO') returning id into v;
  if r is not null then insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion)
    values (p, v, t, r, dia, case when r = 'REALIZADO' and t = 'MANTENIMIENTO' then dia end); end if;
  update public.trabajos set estado = 'CERRADO', cerrado_en = now(), cerrado_por = pg_temp.yo() where id = v; return v; end $$;
create function pg_temp.reclama(p text) returns boolean language sql as $$ select reclama from public.planes where id = p $$;
create function pg_temp.hoy() returns date language sql as $$ select (now() at time zone 'Europe/Madrid')::date $$;
select pg_temp.marcar('9001-02-01', interval '5 days'), pg_temp.marcar('9001-02-02', interval '5 days'), pg_temp.marcar('9001-02-03', interval '5 days');
select pg_temp.cerrar('9001-02-01', 'MANTENIMIENTO', null, null);
select ok(pg_temp.reclama('9001-02-01'), '15. un cierre sin resultado no la quita');
select pg_temp.cerrar('9001-02-01', 'MANTENIMIENTO', 'PARCIAL', pg_temp.hoy());
select ok(pg_temp.reclama('9001-02-01'), '16. uno parcial tampoco');
select pg_temp.cerrar('9001-02-01', 'MANTENIMIENTO', 'REALIZADO', pg_temp.hoy() - 6);
select ok(pg_temp.reclama('9001-02-01'), '17. ni un trabajo hecho antes de la reclamación, aunque se registre después');
select pg_temp.cerrar('9001-02-01', 'MANTENIMIENTO', 'REALIZADO', pg_temp.hoy());
select ok(not pg_temp.reclama('9001-02-01'), '18. un mantenimiento realizado después la quita');
select is((select count(*)::int from public.eventos where tipo = 'dato_editar' and datos ->> 'por' = 'TRABAJO' and datos -> 'campos' -> 'reclama' -> 'despues' = 'false' and registro_id = '9001-02-01' and autor = pg_temp.yo() and datos ? 'trabajo_id'), 1, '19. queda anotado con su trabajo y quién lo cerró');
select ok(pg_temp.reclama('9001-02-02'), '20. la de otro plan no se toca');
select pg_temp.cerrar('9001-02-02', 'REPARACION', 'REALIZADO', pg_temp.hoy());
select ok(not pg_temp.reclama('9001-02-02'), '21. una reparación realizada también la quita');
do $$ declare v bigint; begin
  insert into public.trabajos (plan_id, tipo, donde_se_hace) values ('9001-02-03', 'MANTENIMIENTO', 'CENTRO') returning id into v;
  insert into public.servicios (plan_id, trabajo_id, tipo, resultado, fecha, fecha_renovacion) values ('9001-02-03', v, 'MANTENIMIENTO', 'REALIZADO', pg_temp.hoy(), pg_temp.hoy());
  update public.trabajos set estado = 'ANULADO' where id = v; end $$;
select ok(pg_temp.reclama('9001-02-03'), '22. anular un trabajo no la quita');
update public.eventos set tipo = 'otro' where registro_id = '9001-02-03' and tipo = 'dato_editar';
select pg_temp.cerrar('9001-02-03', 'MANTENIMIENTO', 'REALIZADO', pg_temp.hoy() - 30);
select ok(not pg_temp.reclama('9001-02-03'), '23. sin saber cuándo se marcó (carga inicial), cualquier trabajo realizado la quita');

-- 3. Nota sin precio
insert into public.modelos_equipos (nombre) values ('Modelo ficticio 114');
create function pg_temp.pactar(x jsonb) returns int language sql as $$ select public.fn_plan_precios_guardar(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('plan_id', '9001-01-01', 'modelo_id', (select id from public.modelos_equipos where nombre = 'Modelo ficticio 114')) || x), pg_temp.yo()) $$;
create function pg_temp.hay() returns text language sql as $$ select coalesce((select coalesce(precio_centimos::text, '-') || '/' || coalesce(nota, '-') from public.plan_precios where baja_en is null), 'nada') $$;
select is(pg_temp.pactar('{"precio_centimos": null, "antes": null, "nota": "Nota ficticia"}'), 1, '26. se guarda una nota sin precio');
select is(pg_temp.hay(), '-/Nota ficticia', '27. sin inventar un precio');
select is(pg_temp.pactar('{"precio_centimos": null, "antes": null}'), 0, '28. repetir el precio vacío sin mandar nota no la borra');
select is((pg_temp.pactar('{"precio_centimos": 7000, "antes": null}'), pg_temp.hay())::text, '(1,"7000/Nota ficticia")', '29. al pactar después, la nota se conserva');
select is((pg_temp.pactar('{"precio_centimos": null, "antes": 7000, "nota": "Nota ficticia"}'), pg_temp.hay())::text, '(1,"-/Nota ficticia")', '30. se puede quitar el precio y dejar la nota');
select is((pg_temp.pactar('{"precio_centimos": null, "antes": null, "nota": ""}'), pg_temp.hay())::text, '(1,nada)', '31. vaciar la nota la quita');
select pg_temp.pactar('{"precio_centimos": 7000, "nota": "Otra"}');
select is((pg_temp.pactar('{"precio_centimos": null, "antes": 7000}'), pg_temp.hay())::text, '(1,nada)', '32. quitar el precio sin mandar nota quita todo, como antes');
select is((select count(*)::int from public.plan_precios), 4, '33. nada se borra');

-- 4. Permisos
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('fn_centro_baja_planes', 'fn_plan_alta_quita_marca', 'fn_plan_reclama_atender', 'fn_trabajo_cerrado_reclama')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0, '24. nadie llama a las funciones internas');
select ok(not ('baja_por_centro' = any (public.fn_dato_columnas('planes', false))), '25. la marca no se edita a mano');
select * from finish();
rollback;
