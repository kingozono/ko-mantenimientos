-- Baja de equipos (21/12/2026), correcciones del dictamen sobre b2a5156. Solo datos ficticios (cliente 9001).
--   P1-1 · Una desinstalación (DES) cuyos equipos llegan al taller y se dan de baja se termina: «los dados de baja cuentan
--          como resueltos» (decisión de administración). Sin entregas ficticias ni reactivaciones.
--   P1-2 · El «activo» de un equipo ya no cambia por la edición genérica de Datos (R7 aprobado por administración). Las
--          bajas automáticas legítimas (DES al terminarse, UNIR duplicados) siguen funcionando.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000095a1'), ('00000000-0000-0000-0000-0000000095a2');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000095a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000095a2', 'Administración ficticia', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '95' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-95-01', id, 12 from public.centros where numero = '95';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 9501', 'DES-95-' || n from public.centros c, generate_series(1, 8) n where c.numero = '95';
insert into public.plan_equipos (plan_id, equipo_id, alta_en)
  select '9001-95-01', id, date '2026-01-01' from public.equipos where numero_serie like 'DES-95-%';

create temp table k (n text primary key, v bigint);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.eq(n int) returns bigint language sql security definer as
  $$ select id from public.equipos where numero_serie = 'DES-95-' || n $$;
create function pg_temp.e(n int) returns public.equipos language sql security definer as
  $$ select * from public.equipos where numero_serie = 'DES-95-' || n $$;
create function pg_temp.k(p text) returns bigint language sql security definer as $$ select v from k where n = p $$;
create function pg_temp.fila(t text, n int) returns public.trabajo_equipos language sql security definer as
  $$ select * from public.trabajo_equipos where trabajo_id = pg_temp.k(t) and equipo_id = pg_temp.eq(n) and not anulado $$;
create function pg_temp.vigentes(n int) returns bigint language sql security definer as
  $$ select count(*) from public.plan_equipos where equipo_id = pg_temp.eq(n) and baja_en is null $$;
create function pg_temp.terminar(p_clave text, t text, p_equipos bigint[]) returns text language sql as $$
  select pg_temp.intentar(format('select public.fn_trabajo_terminar(%L, %s, p_fecha => %L, p_equipos => %L)',
                                 p_clave, pg_temp.k(t), date '2026-12-21', p_equipos)) $$;

-- =====================================================================================================================
-- P1-1 · DES con equipo identificado → recogida → entrada en el taller → baja por reciclaje → terminar
-- =====================================================================================================================
select pg_temp.como('00000000-0000-0000-0000-0000000095a1');
set local role authenticated;
insert into k select 'des1', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000095b01', '9001-95-01', 'DES', 'SIN_CANTIDAD',
  null, null, array[pg_temp.eq(1)]);
select is((pg_temp.fila('des1', 1)).situacion, 'EN_CLIENTE', '1. la DES nace con el equipo identificado en el cliente');
select lives_ok(format('select public.fn_trabajo_recoger(%L, %s, %L)', '00000000-0000-0000-0000-000000095b02', pg_temp.k('des1'), date '2026-12-20'),
  '2. se recoge');
select is((pg_temp.fila('des1', 1)).situacion, 'RECOGIDO', '3. queda recogido');
select lives_ok(format('select public.fn_trabajo_recibir(%L, %s, null, %L, null)', '00000000-0000-0000-0000-000000095b03',
  (pg_temp.fila('des1', 1)).id, 'MENSAJERIA_CLIENTE'), '4. entra en el taller');
select is((pg_temp.fila('des1', 1)).situacion, 'EN_TALLER', '5. está en el taller (bajo nuestra custodia)');
select is(pg_temp.terminar('00000000-0000-0000-0000-000000095b04', 'des1', array[pg_temp.eq(1)]), 'Quedan 1 equipos por entregar',
  '6. sin darlo de baja, la DES sigue exigiendo entregarlo (como hasta ahora)');
select lives_ok(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000095b05', pg_temp.eq(1), 'RECICLAJE'),
  '7. se da de baja por reciclaje desde el taller');
select is(pg_temp.terminar('00000000-0000-0000-0000-000000095b06', 'des1', '{}'), 'ok',
  '8. la DES se termina sin error y sin lista: el equipo dado de baja cuenta como resuelto');
reset role;
select is((select estado from public.trabajos where id = pg_temp.k('des1')), 'CERRADO', '9. el expediente queda cerrado');
select is(((pg_temp.fila('des1', 1)).situacion, (pg_temp.fila('des1', 1)).entregado_en), ('EN_TALLER'::text, null::date),
  '10. custodia intacta: la fila sigue «en el taller», sin entrega ficticia');
select is(((pg_temp.e(1)).activo, (pg_temp.e(1)).baja_motivo), (false, 'RECICLAJE'::text), '11. sigue de baja, con su motivo (sin reactivar)');
select is(pg_temp.vigentes(1), 0::bigint, '12. y fuera de su plan');
select is((select equipos from public.trabajo_terminados where trabajo_id = pg_temp.k('des1')), array[pg_temp.eq(1)],
  '13. el cierre registra el equipo retirado (identidad del expediente)');
select is((select datos -> 'retirados_dados_de_baja' -> 0 ->> 'motivo_nombre' from public.eventos
           where clave_operacion = '00000000-0000-0000-0000-000000095b06'), 'Reciclaje / achatarrado',
  '14. el evento de cierre lo dice como «retirado y dado de baja», con el motivo');
select is((select array_agg(tipo order by id) from public.eventos where clave_operacion::text like '00000000-0000-0000-0000-000000095b0%'),
  array['trabajo_abrir', 'trabajo_recoger', 'trabajo_recibir', 'equipo_baja', 'trabajo_terminar'],
  '15. el historial completo queda en eventos (el intento rechazado no deja nada)');

-- DES con dos equipos: uno dado de baja en el taller y otro aún en el cliente.
select pg_temp.como('00000000-0000-0000-0000-0000000095a1');
set local role authenticated;
insert into k select 'des2', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000095b11', '9001-95-01', 'DES', 'SIN_CANTIDAD',
  null, null, array[pg_temp.eq(2), pg_temp.eq(3)]);
reset role;
update public.trabajo_equipos set situacion = 'EN_TALLER' where id = (pg_temp.fila('des2', 2)).id;
select pg_temp.como('00000000-0000-0000-0000-0000000095a1');
set local role authenticated;
select lives_ok(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000095b12', pg_temp.eq(2), 'RECICLAJE'),
  '16. el que está en el taller se da de baja');
select is(pg_temp.terminar('00000000-0000-0000-0000-000000095b13', 'des2', '{}'), 'Faltan los equipos retirados',
  '17. sin lista no se termina si queda otro equipo identificado sin dar de baja');
select is(pg_temp.terminar('00000000-0000-0000-0000-000000095b14', 'des2', array[pg_temp.eq(2), pg_temp.eq(3)]), 'ok',
  '18. indicando los dos, se termina: el de baja no se toca y el otro se da de baja como siempre');
reset role;
select is(((pg_temp.e(3)).activo, (pg_temp.e(3)).baja_motivo, pg_temp.vigentes(3)), (false, null::text, 0::bigint),
  '19. DES legítima: el que seguía en el cliente queda de baja (sin motivo) y fuera del plan, como antes');
select is(((pg_temp.e(2)).baja_motivo), 'RECICLAJE', '20. el ya dado de baja conserva su motivo');
select is((select equipos from public.trabajo_terminados where trabajo_id = pg_temp.k('des2')), array[pg_temp.eq(2), pg_temp.eq(3)],
  '21. los dos quedan en el cierre');

-- Otro tipo de trabajo: dar de baja no resuelve nada (y además no se deja, ver 094).
select is((select count(*)::int from public.eventos where tipo = 'trabajo_terminar'
           and datos ? 'retirados_dados_de_baja' and registro_id = pg_temp.k('des2')::text), 1, '22. el cierre de des2 lleva la lista de dados de baja');

-- =====================================================================================================================
-- P1-2 · La edición genérica ya no cambia «activo» de un equipo
-- =====================================================================================================================
select pg_temp.como('00000000-0000-0000-0000-0000000095a2');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_dato_editar(%L, %L, %L, %L, %L)', '00000000-0000-0000-0000-000000095c01',
  'equipos', pg_temp.eq(4), '{"activo": false}', '{"activo": true}')),
  'Para dar de baja o de alta un equipo usa «Dar de baja» en su ficha', '23. baja directa por la edición genérica: rechazada');
select is(pg_temp.intentar(format('select public.fn_dato_editar(%L, %L, %L, %L, %L)', '00000000-0000-0000-0000-000000095c02',
  'equipos', pg_temp.eq(3), '{"activo": true}', '{"activo": false}')),
  'Para dar de baja o de alta un equipo usa «Dar de baja» en su ficha', '24. reactivación sin motivo: rechazada');
select is(pg_temp.intentar(format('select public.fn_dato_editar(%L, %L, %L, %L, %L)', '00000000-0000-0000-0000-000000095c03',
  'equipos', pg_temp.eq(4), '{"activo": false, "minutos_estimados": 30}', '{"activo": true, "minutos_estimados": null}')),
  'Para dar de baja o de alta un equipo usa «Dar de baja» en su ficha', '25. tampoco mezclado con otros campos');
select is(pg_temp.intentar(format('select public.fn_dato_crear(%L, %L, %L)', '00000000-0000-0000-0000-000000095c04',
  'equipos', format('{"centro_id": %s, "modelo": "Modelo ficticio 9501", "numero_serie": "DES-95-NUEVO", "activo": false}',
                    (select centro_id from public.equipos where id = pg_temp.eq(4))))),
  'Campos no permitidos en el alta de equipos: activo', '26. un equipo no se da de alta ya de baja');
select is(pg_temp.intentar(format('select public.fn_dato_editar(%L, %L, %L, %L, %L)', '00000000-0000-0000-0000-000000095c05',
  'equipos', pg_temp.eq(4), '{"minutos_estimados": 45, "donde_se_mantiene": "CENTRO"}', '{"minutos_estimados": null, "donde_se_mantiene": "TALLER"}')), 'ok',
  '27. los demás datos del equipo se siguen editando');
select is(pg_temp.intentar(format('select public.fn_dato_crear(%L, %L, %L)', '00000000-0000-0000-0000-000000095c06',
  'equipos', format('{"centro_id": %s, "modelo": "Modelo ficticio 9501", "numero_serie": "DES-95-NUEVO"}',
                    (select centro_id from public.equipos where id = pg_temp.eq(4))))), 'ok',
  '28. y se siguen dando de alta (activos)');
select is(pg_temp.intentar(format('select public.fn_dato_editar(%L, %L, %L, %L, %L)', '00000000-0000-0000-0000-000000095c07',
  'planes', '9001-95-01', '{"activo": false}', '{"activo": true}')), 'ok', '29. otras tablas: el plan se sigue dando de baja por Datos');
select is(pg_temp.intentar(format('select public.fn_dato_editar(%L, %L, %L, %L, %L)', '00000000-0000-0000-0000-000000095c08',
  'planes', '9001-95-01', '{"activo": true}', '{"activo": false}')), 'ok', '30. y de alta');
select is(pg_temp.intentar(format('select public.fn_dato_editar(%L, %L, %L, %L, %L)', '00000000-0000-0000-0000-000000095c09',
  'centros', (select centro_id from public.equipos where id = pg_temp.eq(4)), '{"activo": false}', '{"activo": true}')), 'ok',
  '31. otras tablas: el centro también');
reset role;
select ok((pg_temp.e(4)).activo, '32. el equipo 4 sigue activo tras los intentos rechazados');
select is(((pg_temp.e(4)).minutos_estimados, (pg_temp.e(4)).donde_se_mantiene), (45, 'CENTRO'::text), '33. y con sus datos cambiados');
select ok(not ('activo' = any (public.fn_dato_columnas('equipos', false))) and not ('activo' = any (public.fn_dato_columnas('equipos', true))),
  '34. «activo» ya no es columna editable de equipos');
select ok('activo' = any (public.fn_dato_columnas('clientes', false)) and 'activo' = any (public.fn_dato_columnas('modelos_equipos', false)),
  '35. sigue siéndolo en clientes y en modelos');

-- Baja automática legítima: UNIR dos equipos duplicados deja el origen de baja (sustituido por el destino).
alter table public.equipos disable trigger equipos_validar_identidad;
update public.equipos set numero_serie = 'DES-95-5' where id = pg_temp.eq(6);
alter table public.equipos enable trigger equipos_validar_identidad;
insert into k select 'dup', id from public.equipos where numero_serie = 'DES-95-5' order by id desc limit 1;
insert into k select 'ori', id from public.equipos where numero_serie = 'DES-95-5' order by id limit 1;
insert into public.equipos_revision (tipo, equipo_id, otro_equipo_id) values ('DUPLICADO', pg_temp.k('dup'), pg_temp.k('ori'));
select pg_temp.como('00000000-0000-0000-0000-0000000095a2');
set local role authenticated;
select is(public.fn_equipo_revision_resolver('00000000-0000-0000-0000-000000095d01',
  (select id from public.equipos_revision where tipo = 'DUPLICADO' and equipo_id = pg_temp.k('dup')), 'UNIR', 'Duplicado ficticio', pg_temp.k('ori')),
  pg_temp.k('ori'), '36. UNIR duplicados sigue funcionando');
reset role;
select is((select (activo, sustituido_por) from public.equipos where id = pg_temp.k('dup')), (false, pg_temp.k('ori')),
  '37. el origen queda de baja, sustituido por el destino');
select is(pg_temp.intentar(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000095d02',
  pg_temp.k('dup'), 'Prueba ficticia', '00000000-0000-0000-0000-0000000095a2')),
  'Este equipo fue sustituido por otro: no se vuelve a dar de alta', '38. y no se reactiva por «Volver a dar de alta»');

select * from finish();
rollback;
