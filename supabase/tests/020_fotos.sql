-- Encargo #41 · Fotos: depósito privado, permisos por rol y titularidad, registro idempotente.
-- Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000f1'), ('00000000-0000-0000-0000-0000000000f2'), ('00000000-0000-0000-0000-0000000000f3');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000000f1', 'Técnico uno', 'tecnico'),
  ('00000000-0000-0000-0000-0000000000f2', 'Técnico dos', 'tecnico'),
  ('00000000-0000-0000-0000-0000000000f3', 'Oficina', 'oficina');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle)
select '9001-01-01', id, 12, 'IDENTIFICADOS' from public.centros;
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'CAP-600', 'F-001' from public.centros;
insert into public.trabajos (plan_id, tipo, tecnico_id) values ('9001-01-01', 'MANTENIMIENTO', '00000000-0000-0000-0000-0000000000f1');
insert into public.trabajo_equipos (trabajo_id, equipo_id) select t.id, e.id from public.trabajos t, public.equipos e;

create temp table r (n text primary key, v text);
grant all on r to authenticated;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.intentar(text) to authenticated;
create function pg_temp.ruta(p_clave text) returns text language sql as
  $$ select 'trabajo_equipos/' || (select id from public.trabajo_equipos limit 1) || '/' || p_clave || '.jpg' $$;
grant execute on function pg_temp.ruta(text) to authenticated;

select is((select public from storage.buckets where id = 'fotos'), false, '1. el depósito «fotos» es privado');

-- ===== Técnico uno: su trabajo =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
insert into r values ('t1_registra_antes', pg_temp.intentar(format($$select public.fn_foto_registrar('00000000-0000-0000-0000-00000000c001', %L)$$,
  pg_temp.ruta('00000000-0000-0000-0000-00000000c001'))));
insert into r values ('t1_sube', pg_temp.intentar(format($$insert into storage.objects (bucket_id, name) values ('fotos', %L)$$,
  pg_temp.ruta('00000000-0000-0000-0000-00000000c001'))));
insert into r values ('t1_registra', public.fn_foto_registrar('00000000-0000-0000-0000-00000000c001', pg_temp.ruta('00000000-0000-0000-0000-00000000c001'))::text);
insert into r values ('t1_repite', public.fn_foto_registrar('00000000-0000-0000-0000-00000000c001', pg_temp.ruta('00000000-0000-0000-0000-00000000c001'))::text);
insert into r values ('t1_sube_otra_vez', pg_temp.intentar(format($$insert into storage.objects (bucket_id, name) values ('fotos', %L)$$,
  pg_temp.ruta('00000000-0000-0000-0000-00000000c001'))));
insert into r values ('t1_ruta_mala', pg_temp.intentar($$insert into storage.objects (bucket_id, name) values ('fotos', 'planes/1/00000000-0000-0000-0000-00000000c009.jpg')$$));
insert into r values ('t1_clave_ajena', pg_temp.intentar(format($$select public.fn_foto_registrar('00000000-0000-0000-0000-00000000c002', %L)$$,
  pg_temp.ruta('00000000-0000-0000-0000-00000000c001'))));
insert into r values ('t1_borra', pg_temp.intentar($$delete from storage.objects where bucket_id = 'fotos'$$));
insert into r values ('t1_ve', (select count(*)::text from storage.objects where bucket_id = 'fotos'));
reset role;

-- ===== Técnico dos: trabajo ajeno =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}', true);
insert into r values ('t2_sube', pg_temp.intentar(format($$insert into storage.objects (bucket_id, name) values ('fotos', %L)$$,
  pg_temp.ruta('00000000-0000-0000-0000-00000000c003'))));
insert into r values ('t2_ve', (select count(*)::text from storage.objects where bucket_id = 'fotos'));
reset role;

-- ===== Oficina =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}', true);
insert into r values ('of_ve', (select count(*)::text from storage.objects where bucket_id = 'fotos'));
insert into r values ('of_inserta', pg_temp.intentar($$insert into public.fotos (ruta_storage, tabla, registro_id, estado_envio, clave_operacion)
  values ('trabajo_equipos/1/00000000-0000-0000-0000-00000000c0ff.jpg', 'trabajo_equipos', 1, 'ENVIADA', '00000000-0000-0000-0000-00000000c0ff')$$));
insert into r values ('of_registra_sin_fichero', pg_temp.intentar(format($$select public.fn_foto_registrar('00000000-0000-0000-0000-00000000c0fe', %L)$$,
  pg_temp.ruta('00000000-0000-0000-0000-00000000c0fe'))));
reset role;

select ok((select v from r where n = 't1_registra_antes') like 'La foto todavía no está subida%',
  '2. registrar antes de subir: error (el móvil lo reintenta)');
select is((select v from r where n = 't1_sube'), 'ok', '3. el técnico sube la foto de su trabajo');
select is((select v from r where n = 't1_repite'), (select v from r where n = 't1_registra'),
  '4. repetir el registro con la misma clave devuelve la misma foto');
select is((select count(*)::int from public.fotos), 1, '5. repetir no duplica');
select is((select estado_envio from public.fotos), 'ENVIADA', '6. la foto queda ENVIADA');
select ok((select v from r where n = 't1_sube_otra_vez') <> 'ok', '7. repetir la subida no crea otro fichero');
select ok((select v from r where n = 't1_ruta_mala') <> 'ok', '8. una ruta fuera de las tablas permitidas se rechaza');
select ok((select v from r where n = 't1_clave_ajena') like 'La ruta de la foto no corresponde%',
  '9. la ruta tiene que llevar la clave de la foto');
select is((select count(*)::int from storage.objects where bucket_id = 'fotos'), 1, '10. nadie borra fotos');
select is((select v from r where n = 't1_ve'), '1', '11. el técnico ve la foto de su trabajo');
select ok((select v from r where n = 't2_sube') <> 'ok', '12. otro técnico no sube fotos a un trabajo ajeno');
select is((select v from r where n = 't2_ve'), '0', '13. ni las ve');
select is((select v from r where n = 'of_ve'), '1', '14. oficina ve todas');
select ok((select v from r where n = 'of_inserta') <> 'ok', '15. oficina no puede escribir directamente en fotos');
select ok((select v from r where n = 'of_registra_sin_fichero') like 'La foto todavía no está subida%'
          and (select count(*)::int from public.fotos) = 1,
          '16. oficina tampoco registra como ENVIADA una ruta sin fichero');

select * from finish();
rollback;
