-- Parada resuelta sola (22/12/2026, migración 20261222170000). Solo datos ficticios (cliente 9001).
-- Cuando alguien registra la entrega o la recogida, o cierra o anula el trabajo, la parada pendiente de ese trabajo en una
-- salida no cerrada queda HECHA (con quién y cuándo) o NO_HACE_FALTA (cancelada con motivo), con evento. No toca paradas de
-- salidas cerradas, ni aplazadas, ni ya canceladas o resueltas. Idempotente. Corrección de datos y «Quitar de mi ruta».
begin;
create extension if not exists pgtap with schema extensions;
select plan(61);

select set_config('komto.hoy_pruebas', '2026-12-22', true);
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000104a1'), ('00000000-0000-0000-0000-0000000104a2'),
  ('00000000-0000-0000-0000-0000000104a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000104a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000104a2', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000104a3', 'Otro técnico ficticio', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero)
  select id, lpad(n::text, 2, '0') from public.clientes, generate_series(1, 13) n where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses)
  select '9001-' || c.numero || '-01', c.id, 12 from public.centros c;

-- Un trabajo por plan (letra → plan): A entrega por la oficina, B cerrado sin entregar, C anulado sin recoger, D centro
-- cerrado, E parada aplazada, F recogida, G salida cerrada, H parada cancelada, I enlace tardío, J corrección, K quitar,
-- L entrega del propio técnico, M rectificación con estado intermedio.
create temp table t (letra text primary key, id bigint);
insert into t
  select l, public.fn_trabajo_abrir(gen_random_uuid(), '9001-' || lpad(n::text, 2, '0') || '-01', 'MANTENIMIENTO', 'CANTIDAD', 2, null,
                                    '{}', '00000000-0000-0000-0000-0000000104a1', 'OFICINA')
    from unnest(array['A','B','C','D','E','F','G','H','I','J','K','L','M']) with ordinality x(l, n);
update public.trabajos set tecnico_id = '00000000-0000-0000-0000-0000000104a2' where id in (select id from t);
update public.trabajos set donde_se_hace = 'CENTRO' where id = (select id from t where letra = 'D');
grant select on t to authenticated;
create function pg_temp.tid(l text) returns bigint language sql as $$ select id from t where letra = l $$;
-- Dos filas de un equipo cada una por trabajo (la del alcance, partida, y otra): terminadas (listas para entregar) salvo
-- en C, F y K (en el cliente).
update public.trabajo_equipos te set cantidad = 1,
       situacion = case when t.letra in ('C', 'F', 'K') then 'EN_CLIENTE' else 'TERMINADO' end,
       terminado_en = case when t.letra in ('C', 'F', 'K') then null else date '2026-12-20' end
  from t where te.trabajo_id = t.id;
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion, terminado_en)
  select t.id, 1, case when t.letra in ('C', 'F', 'K') then 'EN_CLIENTE' else 'TERMINADO' end,
         case when t.letra in ('C', 'F', 'K') then null else date '2026-12-20' end
    from t;

set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
insert into public.salidas (id, fecha, estado, tecnico_id) overriding system value values
  (910401, date '2026-12-22', 'CONFIRMADA', '00000000-0000-0000-0000-0000000104a2'),
  (910402, date '2026-12-22', 'CERRADA', '00000000-0000-0000-0000-0000000104a2'),
  (910403, date '2026-12-22', 'CONFIRMADA', '00000000-0000-0000-0000-0000000104a3');
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion) values
  (910401, '9001-01-01', pg_temp.tid('A'), 1, 'ENTREGA', 'PENDIENTE'),
  (910401, '9001-02-01', pg_temp.tid('B'), 2, 'ENTREGA', 'PENDIENTE'),
  (910401, '9001-03-01', pg_temp.tid('C'), 3, 'RECOGIDA', 'CONFIRMADA'),
  (910401, '9001-04-01', pg_temp.tid('D'), 4, 'MANTENIMIENTO_CENTRO', 'PENDIENTE'),
  (910401, '9001-05-01', pg_temp.tid('E'), 5, 'ENTREGA', 'APLAZADA'),
  (910401, '9001-06-01', pg_temp.tid('F'), 6, 'RECOGIDA', 'PENDIENTE'),
  (910402, '9001-07-01', pg_temp.tid('G'), 1, 'ENTREGA', 'PENDIENTE'),
  (910401, '9001-08-01', pg_temp.tid('H'), 8, 'ENTREGA', 'PENDIENTE'),
  (910401, '9001-09-01', null, 9, 'ENTREGA', 'PENDIENTE'),
  (910401, '9001-10-01', pg_temp.tid('J'), 10, 'ENTREGA', 'PENDIENTE'),
  (910401, '9001-11-01', pg_temp.tid('K'), 11, 'RECOGIDA', 'PENDIENTE'),
  (910401, '9001-12-01', pg_temp.tid('L'), 12, 'ENTREGA', 'PENDIENTE'),
  (910403, '9001-11-01', pg_temp.tid('K'), 1, 'RECOGIDA', 'PENDIENTE'),
  (910401, '9001-13-01', pg_temp.tid('M'), 13, 'ENTREGA', 'PENDIENTE');
create function pg_temp.par(l text, s bigint default 910401) returns public.paradas language sql as $$
  select p.* from public.paradas p where p.salida_id = s and p.plan_id = '9001-' || lpad((ascii(l) - 64)::text, 2, '0') || '-01' $$;
update public.paradas set cancelada_en = now(), cancelada_motivo = 'Motivo ficticio de la oficina' where id = (pg_temp.par('H')).id;

-- 1. Entrega desde la oficina: a medias sigue pendiente; completa, queda HECHA con quién y cuándo ------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000104a1","role":"authenticated"}', true);
set local role authenticated;
select public.fn_trabajo_entregar(gen_random_uuid(), pg_temp.tid('A'), date '2026-12-22',
  array[(select min(id) from public.trabajo_equipos where trabajo_id = pg_temp.tid('A'))], null, 'OFICINA');
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
reset role;
select is((pg_temp.par('A')).resuelta_como, null, '1a. Entrega a medias: la parada sigue pendiente');
set local role authenticated;
select public.fn_trabajo_entregar(gen_random_uuid(), pg_temp.tid('A'), date '2026-12-22', null, null, 'OFICINA');
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
reset role;
select is((pg_temp.par('A')).resuelta_como, 'HECHA', '1b. Entrega completa desde la oficina: la parada queda HECHA');
select is((pg_temp.par('A')).resuelta_por, '00000000-0000-0000-0000-0000000104a1'::uuid, '1c. Con quién: la oficina');
select ok((pg_temp.par('A')).resuelta_en is not null, '1d. Con cuándo');
select is((pg_temp.par('A')).cancelada_en, null, '1e. Una parada hecha no se cancela');
select is((pg_temp.par('A')).confirmacion, 'PENDIENTE', '1f. No cambia la confirmación de la llamada');
select is((select count(*)::int from public.eventos where tipo = 'parada_resuelta' and registro_id = (pg_temp.par('A')).id::text), 1,
  '1g. Deja un evento parada_resuelta');
select is((select datos ->> 'como' from public.eventos where tipo = 'parada_resuelta' and registro_id = (pg_temp.par('A')).id::text), 'HECHA',
  '1h. El evento dice HECHA');
select is((select origen from public.eventos where tipo = 'parada_resuelta' and registro_id = (pg_temp.par('A')).id::text), 'SISTEMA',
  '1i. Origen SISTEMA');
select is((select autor from public.eventos where tipo = 'parada_resuelta' and registro_id = (pg_temp.par('A')).id::text),
  '00000000-0000-0000-0000-0000000104a1'::uuid, '1j. Autor del evento: la oficina');
-- Cerrar después el trabajo ya entregado no cambia nada ni duplica el evento.
-- El cierre con las funciones de la aplicación (resultado y cerrar), como en el caso real.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000104a1","role":"authenticated"}', true);
set local role authenticated;
select public.fn_trabajo_registrar_resultado(gen_random_uuid(), pg_temp.tid('A'), date '2026-12-22', true, null, null, null, 'OFICINA');
select public.fn_trabajo_cerrar(gen_random_uuid(), pg_temp.tid('A'), null, null, 'OFICINA');
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
reset role;
select is((select estado from public.trabajos where id = pg_temp.tid('A')), 'CERRADO', '1k0. El trabajo queda cerrado con fn_trabajo_cerrar');
select is((pg_temp.par('A')).resuelta_como, 'HECHA', '1k. Cerrar después no la cambia');
select is((select count(*)::int from public.eventos where tipo = 'parada_resuelta' and registro_id = (pg_temp.par('A')).id::text), 1,
  '1l. Ni duplica el evento');

-- 2. Trabajo cerrado sin entregar: ya no hace falta (cancelada con motivo) -----------------------------------------------
update public.trabajos set estado = 'CERRADO', cerrado_en = now(), cerrado_por = '00000000-0000-0000-0000-0000000104a1' where id = pg_temp.tid('B');
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
select is((pg_temp.par('B')).resuelta_como, 'NO_HACE_FALTA', '2a. Cerrado sin entregar: NO_HACE_FALTA');
select ok((pg_temp.par('B')).cancelada_en is not null, '2b. Queda cancelada');
select is((pg_temp.par('B')).cancelada_motivo,
  'Ya no hace falta: el trabajo T-' || lpad(pg_temp.tid('B')::text, 5, '0') || ' se cerró', '2c. Con un motivo claro');
select is((pg_temp.par('B')).cancelada_por, '00000000-0000-0000-0000-0000000104a1'::uuid, '2d. Por quien cerró el trabajo');

-- 3. Trabajo anulado sin recoger -----------------------------------------------------------------------------------------
update public.trabajos set estado = 'ANULADO' where id = pg_temp.tid('C');
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
select is((pg_temp.par('C')).resuelta_como, 'NO_HACE_FALTA', '3a. Anulado sin recoger: NO_HACE_FALTA');
select is((pg_temp.par('C')).cancelada_motivo,
  'Ya no hace falta: el trabajo T-' || lpad(pg_temp.tid('C')::text, 5, '0') || ' se anuló', '3b. Motivo «se anuló»');
select is((pg_temp.par('C')).confirmacion, 'CONFIRMADA', '3c. Una visita confirmada por teléfono también se resuelve');

-- 4. Mantenimiento en el centro: al cerrar el trabajo queda HECHA ---------------------------------------------------------
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.tid('D');
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
select is((pg_temp.par('D')).resuelta_como, 'HECHA', '4. Mantenimiento en el centro con el trabajo cerrado: HECHA');

-- 5. Aplazada, 6. salida cerrada y 7. ya cancelada: no se tocan -----------------------------------------------------------
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id in (pg_temp.tid('E'), pg_temp.tid('G'), pg_temp.tid('H'));
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
select is((pg_temp.par('E')).resuelta_como, null, '5a. Una parada aplazada no se resuelve');
select is((pg_temp.par('E')).cancelada_en, null, '5b. Ni se cancela');
select is((pg_temp.par('G', 910402)).resuelta_como, null, '6a. Una parada de una salida cerrada no se toca');
select is((pg_temp.par('G', 910402)).cancelada_en, null, '6b. Ni se cancela');
select is((pg_temp.par('H')).cancelada_motivo, 'Motivo ficticio de la oficina', '7a. Una cancelada por la oficina conserva su motivo');
select is((pg_temp.par('H')).resuelta_como, null, '7b. Y no se marca como resuelta');

-- 8. Recogida: con lo previsto (2) recogido a medias sigue pendiente; con todo, HECHA -------------------------------------
update public.trabajo_equipos set situacion = 'RECOGIDO'
 where id = (select min(id) from public.trabajo_equipos where trabajo_id = pg_temp.tid('F'));
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
select is((pg_temp.par('F')).resuelta_como, null, '8a. Recogida de 1 de 2: sigue pendiente');
update public.trabajo_equipos set situacion = 'RECOGIDO' where trabajo_id = pg_temp.tid('F') and situacion = 'EN_CLIENTE';
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
select is((pg_temp.par('F')).resuelta_como, 'HECHA', '8b. Recogida de 2 de 2: HECHA');

-- 9. Idempotente: volver a pasar la función no hace nada --------------------------------------------------------------------
select is(public.fn_paradas_resolver(pg_temp.tid('A')) + public.fn_paradas_resolver(pg_temp.tid('B'))
          + public.fn_paradas_resolver(pg_temp.tid('F')), 0, '9a. Repetir no resuelve nada más');
select is((select count(*)::int from public.eventos where tipo = 'parada_resuelta'), 5, '9b. Un evento por parada resuelta (A, B, C, D, F + ninguno más)');

-- 10. Una parada resuelta no se pospone ni se cancela ----------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000104a2","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format($$ select public.fn_parada_posponer(gen_random_uuid(), %s, 'CENTRO_CERRADO', null) $$, (pg_temp.par('A')).id),
  'P0001', 'La parada ya está resuelta: no se puede posponer, cancelar ni cambiar (para otra visita, añade una parada nueva)', '10a. El técnico no pospone una parada hecha');
reset role;
select throws_ok(format($$ update public.paradas set cancelada_en = now(), cancelada_motivo = 'x' where id = %s $$, (pg_temp.par('A')).id),
  'P0001', 'La parada ya está resuelta: no se puede posponer, cancelar ni cambiar (para otra visita, añade una parada nueva)', '10b. Una parada hecha no se cancela');
select throws_ok(format($$ update public.paradas set cancelada_en = null, cancelada_motivo = null, cancelada_por = null where id = %s $$, (pg_temp.par('B')).id),
  'P0001', null, '10c. Una parada que ya no hace falta no se reactiva');
select lives_ok(format($$ update public.paradas set orden = 40 where id = %s $$, (pg_temp.par('A')).id), '10d. Cambiar el orden sí se puede');

-- 11. Enlace tardío: una visita sin trabajo se enlaza a un trabajo ya cerrado sin entregar ---------------------------------
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.tid('I');
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
select is((pg_temp.par('I')).resuelta_como, null, '11a. Sin trabajo enlazado, cerrar no la toca');
update public.paradas set trabajo_id = pg_temp.tid('I') where id = (pg_temp.par('I')).id;
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
select is((pg_temp.par('I')).resuelta_como, 'NO_HACE_FALTA', '11b. Al enlazarla al trabajo cerrado queda resuelta');

select set_config('request.jwt.claims', '', true);
-- 12. Corrección de datos: estado ya existente (disparador apagado), quién y cuándo salen de lo registrado -----------------
alter table public.trabajo_equipos disable trigger trabajo_equipos_resolver_paradas;
alter table public.trabajos disable trigger trabajos_resolver_paradas;
update public.trabajo_equipos set situacion = 'ENTREGADO', entregado_en = date '2026-12-22' where trabajo_id = pg_temp.tid('J');
insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor, ocurrido_en)
  values (gen_random_uuid(), 'trabajo_entregar', 'trabajos', '2', jsonb_build_object('trabajo_id', pg_temp.tid('J')), 'OFICINA',
          '00000000-0000-0000-0000-0000000104a1', timestamptz '2026-12-22 10:15:00+01');
update public.trabajos set estado = 'CERRADO', cerrado_en = timestamptz '2026-12-22 10:16:00+01' where id = pg_temp.tid('J');
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.tid('K');
alter table public.trabajo_equipos enable trigger trabajo_equipos_resolver_paradas;
alter table public.trabajos enable trigger trabajos_resolver_paradas;
select is((pg_temp.par('J')).resuelta_como, null, '12a. Escenario: la parada J sigue pendiente con el trabajo entregado y cerrado');
select is(public.fn_paradas_resolver(pg_temp.tid('J'), null, null, true), 1, '12b. La corrección la resuelve');
select is((pg_temp.par('J')).resuelta_como, 'HECHA', '12c. HECHA');
select is((pg_temp.par('J')).resuelta_en, timestamptz '2026-12-22 10:15:00+01', '12d. Cuándo: la hora de la entrega registrada');
select is((pg_temp.par('J')).resuelta_por, '00000000-0000-0000-0000-0000000104a1'::uuid, '12e. Quién: quien registró la entrega');
select is((select origen from public.eventos where tipo = 'parada_resuelta' and registro_id = (pg_temp.par('J')).id::text), 'MIGRACION',
  '12f. El evento de la corrección va con origen MIGRACION');
select is(public.fn_paradas_resolver(pg_temp.tid('J'), null, null, true), 0, '12g. Repetir la corrección no hace nada');

-- 13. «Quitar de mi ruta»: el técnico, en su salida, con el trabajo ya cerrado ----------------------------------------------
insert into t values ('k_otro', (pg_temp.par('K', 910403)).id), ('l_id', (pg_temp.par('L')).id), ('k_id', (pg_temp.par('K')).id);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000104a2","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format($$ select public.fn_parada_quitar_de_ruta(gen_random_uuid(), %s) $$, pg_temp.tid('k_otro')),
  'P0001', 'La parada no es de una salida tuya', '13a. No quita una parada de la salida de otro técnico');
select throws_ok(format($$ select public.fn_parada_quitar_de_ruta(gen_random_uuid(), %s) $$, pg_temp.tid('l_id')),
  'P0001', 'El trabajo de esta parada sigue abierto: avisa a la oficina', '13b. Con el trabajo abierto no se quita');
select is(public.fn_parada_quitar_de_ruta('00000000-0000-4000-8000-0000000104b1', pg_temp.tid('k_id')), pg_temp.tid('k_id'),
  '13c. Quita la parada de su ruta');
select is(public.fn_parada_quitar_de_ruta('00000000-0000-4000-8000-0000000104b1', pg_temp.tid('k_id')), pg_temp.tid('k_id'),
  '13d. Reintentar con la misma clave devuelve lo mismo');
reset role;
select is((pg_temp.par('K')).resuelta_como, 'NO_HACE_FALTA', '13e. Queda NO_HACE_FALTA');
select is((pg_temp.par('K')).cancelada_por, '00000000-0000-0000-0000-0000000104a2'::uuid, '13f. Por el técnico');
select is((select count(*)::int from public.eventos where tipo = 'parada_quitar_de_ruta'), 1, '13g. Un solo evento de la petición');

-- 14. El propio técnico entrega: HECHA con él como autor -----------------------------------------------------------------
set local role authenticated;
select public.fn_trabajo_entregar(gen_random_uuid(), pg_temp.tid('L'), date '2026-12-22', null, null, 'MOVIL');
set constraints all immediate; set constraints all deferred;   -- los disparadores son diferidos: se ejecutan aquí
reset role;
select is((pg_temp.par('L')).resuelta_como, 'HECHA', '14a. Entrega del técnico: HECHA');
select is((pg_temp.par('L')).resuelta_por, '00000000-0000-0000-0000-0000000104a2'::uuid, '14b. Con el técnico como autor');

-- 16. P1 de Codex (9455104): una rectificación pasa por un estado intermedio (anula la fila y después inserta su sustituta).
-- Con un equipo entregado y otro terminado, rectificar el terminado a EN_TALLER NO deja la parada como hecha.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000104a1","role":"authenticated"}', true);
set local role authenticated;
select public.fn_trabajo_entregar(gen_random_uuid(), pg_temp.tid('M'), date '2026-12-22',
  array[(select min(id) from public.trabajo_equipos where trabajo_id = pg_temp.tid('M'))], null, 'OFICINA');
reset role;
set constraints all immediate; set constraints all deferred;
select is((pg_temp.par('M')).resuelta_como, null, '16a. Entrega de 1 de 2: pendiente');
set local role authenticated;
select public.fn_rectificar(gen_random_uuid(), 'trabajo_equipos',
  (select max(id) from public.trabajo_equipos where trabajo_id = pg_temp.tid('M') and situacion = 'TERMINADO' and not anulado),
  'Motivo ficticio', 'EN_TALLER', null, 'OFICINA');
reset role;
set constraints all immediate; set constraints all deferred;
select is((select count(*)::int from public.trabajo_equipos where trabajo_id = pg_temp.tid('M') and not anulado and situacion = 'EN_TALLER'), 1,
  '16b. Escenario: la fila rectificada sigue en el taller (sustituta)');
select is((pg_temp.par('M')).resuelta_como, null, '16c. Tras la rectificación la parada sigue pendiente (no se resuelve en el estado intermedio)');

-- 17. P1 de Codex (9455104): una parada resuelta no cambia de acción, trabajo ni plan (no hereda una resolución ajena).
select throws_ok(format($$ update public.paradas set accion = 'RECOGIDA' where id = %s $$, (pg_temp.par('A')).id),
  'P0001', null, '17a. Cambiar la acción de una parada hecha se rechaza');
select throws_ok(format($$ update public.paradas set trabajo_id = %s where id = %s $$, pg_temp.tid('L'), (pg_temp.par('A')).id),
  'P0001', null, '17b. Cambiar su trabajo se rechaza');
select lives_ok(format($$ update public.paradas set accion = 'RECOGIDA' where id = %s $$, (pg_temp.par('M')).id),
  '17c. Una parada pendiente sí cambia de acción');

-- 15. Permisos ----------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.fn_paradas_resolver(bigint, bigint, uuid, boolean)', 'execute'),
  '15a. La función común es interna');
select ok(has_function_privilege('authenticated', 'public.fn_parada_quitar_de_ruta(uuid, bigint)', 'execute')
          and not has_function_privilege('anon', 'public.fn_parada_quitar_de_ruta(uuid, bigint)', 'execute'),
  '15b. «Quitar de mi ruta»: authenticated sí, anon no');

select * from finish();
rollback;
