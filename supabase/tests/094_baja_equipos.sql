-- Baja de equipos con motivo (petición de administración del 21/12/2026): permisos por rol, motivo y nota, salida de los
-- planes, bloqueo por trabajo pendiente, caso de la desinstalación, reintento idéntico y vuelta al alta solo por
-- administración. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000094a1'), ('00000000-0000-0000-0000-0000000094a2'),
  ('00000000-0000-0000-0000-0000000094a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000094a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000094a2', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000094a3', 'Técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '94' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses)
  select p, c.id, 12 from public.centros c, (values ('9001-94-01'), ('9001-94-02'), ('9001-94-03')) x(p) where c.numero = '94';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 9401', 'BAJA-94-' || n from public.centros c, generate_series(1, 8) n where c.numero = '94';
create function pg_temp.eq(n int) returns bigint language sql security definer as
  $$ select id from public.equipos where numero_serie = 'BAJA-94-' || n $$;
-- E1 en dos planes; el resto, en el plan 03.
insert into public.plan_equipos (plan_id, equipo_id, alta_en) values
  ('9001-94-01', pg_temp.eq(1), date '2026-01-01'), ('9001-94-02', pg_temp.eq(1), date '2026-01-01');
insert into public.plan_equipos (plan_id, equipo_id, alta_en) select '9001-94-03', pg_temp.eq(n), date '2026-01-01' from generate_series(2, 8) n;

-- Trabajos abiertos: un mantenimiento con E2 en el cliente y E7 ya entregado; una desinstalación con E3 en el taller
-- y E4 aún en el cliente.
insert into public.trabajos (plan_id, centro_id, tipo) select '9001-94-03', id, 'MANTENIMIENTO' from public.centros where numero = '94';
insert into public.trabajos (plan_id, centro_id, tipo) select '9001-94-03', id, 'DES' from public.centros where numero = '94';
create function pg_temp.tr(t text) returns bigint language sql security definer as
  $$ select id from public.trabajos where plan_id = '9001-94-03' and tipo = t $$;
insert into public.trabajo_equipos (trabajo_id, equipo_id, situacion) values (pg_temp.tr('MANTENIMIENTO'), pg_temp.eq(2), 'EN_CLIENTE');
insert into public.trabajo_equipos (trabajo_id, equipo_id, situacion, terminado_en, entregado_en)
  values (pg_temp.tr('MANTENIMIENTO'), pg_temp.eq(7), 'ENTREGADO', date '2026-12-01', date '2026-12-02');
insert into public.trabajo_equipos (trabajo_id, equipo_id, situacion) values (pg_temp.tr('DES'), pg_temp.eq(3), 'EN_TALLER');
insert into public.trabajo_equipos (trabajo_id, equipo_id, situacion) values (pg_temp.tr('DES'), pg_temp.eq(4), 'EN_CLIENTE');
-- E6: ya de baja SIN motivo (como la deja una desinstalación terminada o la baja simple de Datos), aún en su plan.
update public.equipos set activo = false where id = pg_temp.eq(6);

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.e(n int) returns public.equipos language sql security definer as
  $$ select * from public.equipos where numero_serie = 'BAJA-94-' || n $$;
create function pg_temp.vigentes(n int) returns bigint language sql security definer as
  $$ select count(*) from public.plan_equipos where equipo_id = pg_temp.eq(n) and baja_en is null $$;
create function pg_temp.ev(p_clave text) returns jsonb language sql security definer as
  $$ select datos from public.eventos where clave_operacion = p_clave::uuid $$;

-- Esquema ---------------------------------------------------------------------------------------------------------------
select has_table('public', 'motivos_baja_equipo', '1. existe el catálogo de motivos de baja');
select is((select array_agg(codigo || ':' || exige_nota order by orden) from public.motivos_baja_equipo),
  array['RECICLAJE:false', 'VENDIDO_DEVUELTO:false', 'PERDIDO_ROBADO:false', 'OTRO:true'],
  '2. los cuatro motivos acordados, y solo «Otro» exige nota');
select has_column('public', 'equipos', 'baja_motivo', '3. equipos.baja_motivo');
select has_column('public', 'equipos', 'baja_por', '4. equipos.baja_por');
select throws_ok($$ update public.equipos set baja_motivo = 'RECICLAJE' where numero_serie = 'BAJA-94-8' $$,
  '23514', null, '5. un equipo activo no puede tener motivo de baja');

-- Permisos por rol --------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000094a3');
set local role authenticated;
select is((select count(*)::int from public.motivos_baja_equipo), 4, '6. el técnico lee el catálogo de motivos');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000094b01', pg_temp.eq(8), 'RECICLAJE')),
  'Solo oficina y administración dan de baja un equipo', '7. el técnico no da de baja');
select is(pg_temp.intentar(format('select public.fn_equipo_baja_comprobar(%s)', pg_temp.eq(8))),
  'Solo oficina y administración dan de baja un equipo', '8. el técnico no consulta la baja');
select is(pg_temp.intentar(format('update public.equipos set activo = false where id = %s', pg_temp.eq(8))), 'permission denied for table equipos',
  '9. el técnico no puede escribir directamente en equipos…');
reset role;
select ok((pg_temp.e(8)).activo, '10. …y el equipo sigue activo');

-- Motivo y nota ---------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000094a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, null)', '00000000-0000-0000-0000-000000094b02', pg_temp.eq(8))),
  'Elige el motivo de la baja', '11. sin motivo no hay baja');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000094b03', pg_temp.eq(8), 'INVENTADO')),
  'Elige el motivo de la baja', '12. un motivo que no está en el catálogo se rechaza');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000094b04', pg_temp.eq(8), 'OTRO', '   ')),
  'Con el motivo «Otro» hay que escribir una nota', '13. «Otro» sin nota se rechaza');

-- Comprobación previa y salida de los planes --------------------------------------------------------------------------
select is(public.fn_equipo_baja_comprobar(pg_temp.eq(1)) -> 'planes',
  '[{"plan_id": "9001-94-01", "alta_en": "2026-01-01"}, {"plan_id": "9001-94-02", "alta_en": "2026-01-01"}]'::jsonb,
  '14. la comprobación dice de qué planes sale');
select is(jsonb_array_length(public.fn_equipo_baja_comprobar(pg_temp.eq(1)) -> 'bloqueos'), 0, '15. E1 no tiene trabajo pendiente');
insert into k select 'b1', public.fn_equipo_baja('00000000-0000-0000-0000-000000094b10', pg_temp.eq(1), 'RECICLAJE', null);
reset role;
select is(((pg_temp.e(1)).activo, (pg_temp.e(1)).baja_motivo, (pg_temp.e(1)).baja_por::text),
  (false, 'RECICLAJE'::text, '00000000-0000-0000-0000-0000000094a1'::text), '16. la oficina da de baja con motivo y queda quién');
select isnt((pg_temp.e(1)).baja_en, null, '17. fn_dato_baja sigue poniendo la fecha de baja');
select is(pg_temp.vigentes(1), 0::bigint, '18. sale de sus dos planes');
select is((select count(*)::int from public.plan_equipos where equipo_id = pg_temp.eq(1)), 2, '19. los vínculos no se borran: se les pone fecha de baja');
select is(pg_temp.ev('00000000-0000-0000-0000-000000094b10') -> 'planes', '["9001-94-01", "9001-94-02"]'::jsonb,
  '20. el evento guarda los planes de los que sale');
select is(pg_temp.ev('00000000-0000-0000-0000-000000094b10') ->> 'motivo', 'RECICLAJE', '21. y el motivo');

-- Reintento --------------------------------------------------------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000094a1');
set local role authenticated;
select is(public.fn_equipo_baja('00000000-0000-0000-0000-000000094b10', pg_temp.eq(1), 'RECICLAJE', null)::text, (select v from k where n = 'b1'),
  '22. el reintento idéntico devuelve lo mismo sin repetir');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000094b10', pg_temp.eq(1), 'PERDIDO_ROBADO')),
  'La clave 00000000-0000-0000-0000-000000094b10 ya se usó con otros datos', '23. la misma clave con otros datos se rechaza');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000094b11', pg_temp.eq(1), 'RECICLAJE')),
  'El equipo ya está de baja', '24. con otra clave, un equipo ya dado de baja con motivo no se vuelve a dar de baja');

-- Trabajo pendiente y desinstalación -----------------------------------------------------------------------------------
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000094b20', pg_temp.eq(2), 'RECICLAJE')),
  format('El equipo tiene trabajo pendiente en T-%s (Mantenimiento): ciérralo o entrégalo antes de darlo de baja', lpad(pg_temp.tr('MANTENIMIENTO')::text, 5, '0')),
  '25. un mantenimiento abierto con el equipo sin entregar bloquea la baja');
select is((public.fn_equipo_baja_comprobar(pg_temp.eq(2)) -> 'bloqueos' -> 0 ->> 'trabajo_id')::bigint, pg_temp.tr('MANTENIMIENTO'),
  '26. la comprobación dice qué trabajo lo impide');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000094b21', pg_temp.eq(3), 'RECICLAJE')), 'ok',
  '27. DES: un equipo retirado que ya está en el taller SÍ se da de baja (caso real del 21/12)');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000094b22', pg_temp.eq(4), 'RECICLAJE')),
  format('El equipo sigue instalado según la desinstalación T-%s: termínala (lo da de baja) y después indica aquí el motivo', lpad(pg_temp.tr('DES')::text, 5, '0')),
  '28. DES: un equipo que la desinstalación aún tiene en el cliente no se da de baja aquí');
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L)', '00000000-0000-0000-0000-000000094b23', pg_temp.eq(7), 'VENDIDO_DEVUELTO')), 'ok',
  '29. un equipo ya entregado en un trabajo aún abierto no tiene trabajo pendiente');

-- Completar una baja anterior sin motivo ------------------------------------------------------------------------------
reset role;
create temp table baja6 as select (pg_temp.e(6)).baja_en as baja_en;
grant select on baja6 to authenticated;
select pg_temp.como('00000000-0000-0000-0000-0000000094a2');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_equipo_baja(%L, %s, %L, %L)', '00000000-0000-0000-0000-000000094b30', pg_temp.eq(6), 'OTRO', 'Nota ficticia')), 'ok',
  '30. a una baja anterior sin motivo se le pone el motivo (con «Otro» y nota)');
reset role;
select is(((pg_temp.e(6)).baja_motivo, (pg_temp.e(6)).baja_nota, (pg_temp.e(6)).baja_en),
  ('OTRO'::text, 'Nota ficticia'::text, (select baja_en from baja6)), '31. conserva su fecha de baja original');
select is(pg_temp.vigentes(6), 0::bigint, '32. y sale del plan en que seguía');
select ok((pg_temp.ev('00000000-0000-0000-0000-000000094b30') ->> 'completa_baja_anterior')::boolean, '33. el evento dice que completa una baja anterior');

-- Volver a dar de alta: solo administración, con motivo --------------------------------------------------------------
select pg_temp.como('00000000-0000-0000-0000-0000000094a1');
set local role authenticated;
select is(pg_temp.intentar(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', '00000000-0000-0000-0000-000000094b40', pg_temp.eq(1), 'Error')),
  'Solo administración vuelve a dar de alta un equipo', '34. la oficina no deshace una baja');
select pg_temp.como('00000000-0000-0000-0000-0000000094a2');
select is(pg_temp.intentar(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', '00000000-0000-0000-0000-000000094b41', pg_temp.eq(1), ' ')),
  'Explica por qué se vuelve a dar de alta', '35. sin motivo no se deshace');
select is(pg_temp.intentar(format('select public.fn_equipo_alta_de_nuevo(%L, %s, %L)', '00000000-0000-0000-0000-000000094b42', pg_temp.eq(1), 'Baja por error (ficticio)')), 'ok',
  '36. administración la deshace con motivo');
reset role;
select is(((pg_temp.e(1)).activo, (pg_temp.e(1)).baja_motivo, (pg_temp.e(1)).baja_en), (true, null::text, null::timestamptz),
  '37. vuelve a activo y se limpian los datos de la baja');
select is(pg_temp.vigentes(1), 0::bigint, '38. no vuelve solo a sus planes');
select is(pg_temp.ev('00000000-0000-0000-0000-000000094b42') -> 'baja_anterior' ->> 'motivo', 'RECICLAJE', '39. el evento guarda la baja deshecha');

-- Vistas y baja simple ---------------------------------------------------------------------------------------------------
-- E6 (de baja, sin trabajo ni plan) ya no sale en la vista de situación; E3 (de baja, pero en el taller por una
-- desinstalación abierta) y E7 (de baja, con su fila de un trabajo aún abierto) siguen saliendo, como hasta ahora.
select is((select array_agg(numero_serie order by numero_serie) from public.v_equipos_situacion
           where numero_serie in ('BAJA-94-3', 'BAJA-94-6', 'BAJA-94-7')), array['BAJA-94-3', 'BAJA-94-7'],
  '40. la vista de situación sigue funcionando: el equipo de baja sin trabajo sale, el que está en el taller se ve');

select * from finish();
rollback;
