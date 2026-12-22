-- Ensayo MANUAL de la migración 20261222170000 (corrección de datos incluida) y de su vuelta atrás.
-- No lo ejecuta la CI. Solo en una base local desechable con TODAS las migraciones ANTERIORES aplicadas y SIN la 170000:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261222170000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
--
-- 1) Prepara paradas pendientes en el estado del problema (trabajo entregado y cerrado por la oficina; trabajo cerrado sin
--    entregar; trabajo abierto; salida cerrada; parada aplazada). 2) Aplica la migración: la corrección resuelve solo las
--    dos primeras, con quién y cuándo de lo registrado. 3) Aplica la vuelta: no queda nada de la migración, la que ya no
--    hacía falta sigue cancelada con su motivo y los eventos siguen. 4) Reaplica, opera y vuelve a revertir.
begin;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'paradas' and column_name = 'resuelta_como') then
    raise exception 'ENSAYO: esta base ya tiene la migración 20261222170000; usa una base sin ella';
  end if;
end $$;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e1701'), ('00000000-0000-0000-0000-0000000e1702');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000e1701', 'Oficina ficticia (ensayo)', 'oficina', true),
  ('00000000-0000-0000-0000-0000000e1702', 'Técnico ficticio (ensayo)', 'tecnico', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, lpad(n::text, 2, '0') from public.clientes, generate_series(1, 5) n where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-' || numero || '-01', id, 12 from public.centros;
insert into public.trabajos (plan_id, tipo) select id, 'MANTENIMIENTO' from public.planes where id like '9001-0_-01';
create function pg_temp.tid(n int) returns bigint language sql as $$ select id from public.trabajos where plan_id = '9001-0' || n || '-01' $$;
-- 1: entregado y cerrado por la oficina a las 10:15 (con su evento). 2: cerrado sin entregar. 3: abierto. 4 y 5: cerrados.
insert into public.trabajo_equipos (trabajo_id, cantidad, situacion, terminado_en, entregado_en)
  values (pg_temp.tid(1), 2, 'ENTREGADO', date '2026-12-21', date '2026-12-22'),
         (pg_temp.tid(2), 2, 'TERMINADO', date '2026-12-21', null),
         (pg_temp.tid(3), 2, 'TERMINADO', date '2026-12-21', null),
         (pg_temp.tid(4), 2, 'ENTREGADO', date '2026-12-21', date '2026-12-22'),
         (pg_temp.tid(5), 2, 'ENTREGADO', date '2026-12-21', date '2026-12-22');
insert into public.eventos (clave_operacion, tipo, tabla, registro_id, datos, origen, autor, ocurrido_en)
  values (gen_random_uuid(), 'trabajo_entregar', 'trabajos', '1', jsonb_build_object('trabajo_id', pg_temp.tid(1)), 'OFICINA',
          '00000000-0000-0000-0000-0000000e1701', timestamptz '2026-12-22 10:15:00+01');
update public.trabajos set estado = 'CERRADO', cerrado_en = timestamptz '2026-12-22 10:17:00+01', cerrado_por = '00000000-0000-0000-0000-0000000e1701'
 where id in (pg_temp.tid(1), pg_temp.tid(2), pg_temp.tid(4), pg_temp.tid(5));
insert into public.salidas (id, fecha, estado, tecnico_id) overriding system value values
  (917001, date '2026-12-22', 'CONFIRMADA', '00000000-0000-0000-0000-0000000e1702'),
  (917002, date '2026-12-22', 'CERRADA', '00000000-0000-0000-0000-0000000e1702');
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion) values
  (917001, '9001-01-01', pg_temp.tid(1), 1, 'ENTREGA', 'PENDIENTE'),
  (917001, '9001-02-01', pg_temp.tid(2), 2, 'ENTREGA', 'PENDIENTE'),
  (917001, '9001-03-01', pg_temp.tid(3), 3, 'ENTREGA', 'PENDIENTE'),
  (917002, '9001-04-01', pg_temp.tid(4), 1, 'ENTREGA', 'PENDIENTE'),
  (917001, '9001-05-01', pg_temp.tid(5), 5, 'ENTREGA', 'APLAZADA');
create function pg_temp.par(n int) returns public.paradas language sql as $$ select * from public.paradas where plan_id = '9001-0' || n || '-01' $$;

\i supabase/migrations/20261222170000_parada_resuelta_oficina.sql

do $$ begin
  if (select resuelta_como from pg_temp.par(1)) is distinct from 'HECHA'
     or (select resuelta_en from pg_temp.par(1)) is distinct from timestamptz '2026-12-22 10:15:00+01'
     or (select resuelta_por from pg_temp.par(1)) is distinct from '00000000-0000-0000-0000-0000000e1701'::uuid then
    raise exception 'ENSAYO FALLA: la parada entregada por la oficina no queda HECHA con su quién y cuándo';
  end if;
  if (select resuelta_como from pg_temp.par(2)) is distinct from 'NO_HACE_FALTA' or (select cancelada_en from pg_temp.par(2)) is null then
    raise exception 'ENSAYO FALLA: la parada del trabajo cerrado sin entregar no queda «ya no hace falta»';
  end if;
  if (select resuelta_como from pg_temp.par(3)) is not null or (select resuelta_como from pg_temp.par(4)) is not null
     or (select resuelta_como from pg_temp.par(5)) is not null or (select cancelada_en from pg_temp.par(4)) is not null
     or (select cancelada_en from pg_temp.par(5)) is not null then
    raise exception 'ENSAYO FALLA: la corrección tocó una parada que no debía (abierto, salida cerrada o aplazada)';
  end if;
  if (select count(*) from public.eventos where tipo = 'parada_resuelta' and origen = 'MIGRACION') <> 2 then
    raise exception 'ENSAYO FALLA: la corrección no deja exactamente 2 eventos';
  end if;
  raise notice 'ENSAYO OK (1/4): la corrección resuelve las 2 paradas del caso, con quién y cuándo, y no toca las otras 3';
end $$;

set constraints all immediate; set constraints all deferred;   -- los disparadores de la migración son diferidos
\i supabase/vueltas/vuelta_20261222170000_parada_resuelta_oficina.sql

do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'paradas' and column_name like 'resuelta\_%')
     or exists (select 1 from pg_proc where proname in ('fn_paradas_resolver', 'fn_parada_quitar_de_ruta', 'fn_parada_resuelta_fija',
                'fn_trabajos_resolver_paradas', 'fn_trabajo_equipos_resolver_paradas', 'fn_paradas_resolver_al_enlazar'))
     or exists (select 1 from pg_trigger where tgname in ('paradas_resolver_al_enlazar', 'trabajo_equipos_resolver_paradas',
                'trabajos_resolver_paradas', 'paradas_resuelta_fija')) then
    raise exception 'ENSAYO FALLA: queda algo de la migración';
  end if;
  if (select cancelada_motivo from pg_temp.par(2)) not like 'Ya no hace falta: el trabajo T-% se cerró' then
    raise exception 'ENSAYO FALLA: la parada que ya no hacía falta no sigue cancelada con su motivo';
  end if;
  if (select count(*) from public.eventos where tipo = 'parada_resuelta') <> 2 then
    raise exception 'ENSAYO FALLA: la vuelta tocó los eventos';
  end if;
  raise notice 'ENSAYO OK (2/4): la vuelta quita todo; la cancelada sigue cancelada con su motivo y los eventos siguen';
end $$;
-- Tras la vuelta, cerrar un trabajo ya no resuelve nada (no queda ningún disparador).
update public.trabajos set estado = 'CERRADO', cerrado_en = now() where id = pg_temp.tid(3);
do $$ begin
  if (select cancelada_en from pg_temp.par(3)) is not null then raise exception 'ENSAYO FALLA: sigue algún disparador'; end if;
end $$;

-- Segunda vuelta completa (docs/ANTES_DEL_DICTAMEN.md 1.2): reaplicar → operar → revertir.
\i supabase/migrations/20261222170000_parada_resuelta_oficina.sql
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
  values (917001, '9001-04-01', pg_temp.tid(4), 6, 'ENTREGA', 'PENDIENTE');
update public.trabajos set estado = 'ANULADO', cerrado_en = null, cerrado_por = null where id = pg_temp.tid(4);
set constraints all immediate; set constraints all deferred;   -- los disparadores de la migración son diferidos
do $$ begin
  if (select resuelta_como from pg_temp.par(3)) is distinct from 'NO_HACE_FALTA' then
    raise exception 'ENSAYO FALLA: al reaplicar, la corrección no resuelve la parada que quedó pendiente entre medias';
  end if;
  if (select resuelta_como from public.paradas where salida_id = 917001 and orden = 6) is distinct from 'HECHA' then
    raise exception 'ENSAYO FALLA: tras reaplicar, el disparador no resuelve al anular un trabajo ya entregado';
  end if;
  -- La parada 1 perdió su marca HECHA con la vuelta (su evento sigue): al reaplicar, la corrección la vuelve a marcar, sin
  -- duplicar el evento (clave fija por parada).
  if (select resuelta_como from pg_temp.par(1)) is distinct from 'HECHA'
     or (select count(*) from public.eventos where tipo = 'parada_resuelta' and registro_id = (select id::text from pg_temp.par(1))) <> 1 then
    raise exception 'ENSAYO FALLA: al reaplicar, la parada hecha no vuelve a quedar HECHA con un solo evento';
  end if;
  raise notice 'ENSAYO OK (3/4): reaplicada, la corrección resuelve lo pendiente y el disparador vuelve a funcionar';
end $$;
set constraints all immediate; set constraints all deferred;   -- los disparadores de la migración son diferidos
\i supabase/vueltas/vuelta_20261222170000_parada_resuelta_oficina.sql
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'paradas' and column_name like 'resuelta\_%') then
    raise exception 'ENSAYO FALLA: la segunda vuelta deja columnas';
  end if;
  if (select cancelada_motivo from pg_temp.par(3)) not like 'Ya no hace falta: el trabajo T-% se cerró'
     or (select count(*) from public.eventos where tipo = 'parada_resuelta') <> 4 then
    raise exception 'ENSAYO FALLA: la segunda vuelta perdió cancelaciones o eventos';
  end if;
  raise notice 'ENSAYO OK (4/4): segunda vuelta limpia, sin perder cancelaciones ni eventos';
end $$;
rollback;
