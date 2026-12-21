-- Ensayo MANUAL de la vuelta atrás de la 20261221120000 (baja de equipos) con bajas reales hechas por las funciones.
-- No lo ejecuta la CI. Solo en una base local desechable con la 120000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261221120000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e9401'), ('00000000-0000-0000-0000-0000000e9402');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000e9401', 'Oficina ficticia (ensayo)', 'oficina', true),
  ('00000000-0000-0000-0000-0000000e9402', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '95', 'Centro ficticio 95' from public.clientes where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-95-01', id, 12 from public.centros where numero = '95';
insert into public.equipos (centro_id, modelo, numero_serie)
  select c.id, 'Modelo ficticio 9501', 'ENS-95-' || n from public.centros c, generate_series(1, 3) n where c.numero = '95';
insert into public.plan_equipos (plan_id, equipo_id, alta_en) select '9001-95-01', id, date '2026-01-01' from public.equipos where numero_serie like 'ENS-95-%';
create function pg_temp.eq(s text) returns bigint language sql as $$ select id from public.equipos where numero_serie = s $$;
-- Operaciones reales: dos bajas (una con «Otro» y nota) y una baja deshecha.
select public.fn_equipo_baja('00000000-0000-0000-0000-0000000e9501', pg_temp.eq('ENS-95-1'), 'RECICLAJE', null, '00000000-0000-0000-0000-0000000e9401', 'OFICINA');
select public.fn_equipo_baja('00000000-0000-0000-0000-0000000e9502', pg_temp.eq('ENS-95-2'), 'OTRO', 'Nota ficticia', '00000000-0000-0000-0000-0000000e9401', 'OFICINA');
select public.fn_equipo_baja('00000000-0000-0000-0000-0000000e9503', pg_temp.eq('ENS-95-3'), 'PERDIDO_ROBADO', null, '00000000-0000-0000-0000-0000000e9401', 'OFICINA');
select public.fn_equipo_alta_de_nuevo('00000000-0000-0000-0000-0000000e9504', pg_temp.eq('ENS-95-3'), 'Error (ensayo)', '00000000-0000-0000-0000-0000000e9402', 'OFICINA');
create temp table antes as select
  (select count(*) from public.equipos where numero_serie like 'ENS-95-%' and not activo and baja_en is not null) as de_baja,
  (select count(*) from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id where e.numero_serie like 'ENS-95-%' and pe.baja_en is null) as vinculos,
  (select count(*) from public.eventos where clave_operacion::text like '00000000-0000-0000-0000-0000000e95%') as eventos;
\i supabase/vueltas/vuelta_20261221120000_baja_equipos.sql
do $$
declare a record;
begin
  select * into a from antes;
  if a.de_baja <> 2 or a.vinculos <> 0 or a.eventos <> 4 then raise exception 'ENSAYO FALLA: el escenario no es el esperado (%)', row_to_json(a); end if;
  if (select count(*) from public.equipos where numero_serie like 'ENS-95-%' and not activo and baja_en is not null) <> a.de_baja then
    raise exception 'ENSAYO FALLA: la vuelta cambió qué equipos están de baja'; end if;
  if (select count(*) from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id where e.numero_serie like 'ENS-95-%' and pe.baja_en is null) <> a.vinculos then
    raise exception 'ENSAYO FALLA: la vuelta volvió a meter equipos en un plan'; end if;
  if (select count(*) from public.eventos where clave_operacion::text like '00000000-0000-0000-0000-0000000e95%') <> a.eventos then
    raise exception 'ENSAYO FALLA: la vuelta tocó eventos'; end if;
  if (select datos ->> 'nota' from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000e9502') is distinct from 'Nota ficticia'
     or (select datos ->> 'motivo' from public.eventos where clave_operacion = '00000000-0000-0000-0000-0000000e9501') is distinct from 'RECICLAJE' then
    raise exception 'ENSAYO FALLA: el motivo y la nota no siguen en los eventos'; end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'equipos' and column_name like 'baja\_%' and column_name <> 'baja_en')
     or to_regclass('public.motivos_baja_equipo') is not null
     or exists (select 1 from pg_proc where proname like 'fn\_equipo\_baja%' or proname = 'fn_equipo_alta_de_nuevo') then
    raise exception 'ENSAYO FALLA: queda algo de la migración'; end if;
  raise notice 'ENSAYO OK (1/2): tras la vuelta los equipos siguen de baja y fuera de sus planes, y motivo y nota siguen en eventos';
end $$;
-- La baja simple de siempre sigue funcionando: activo = false pone baja_en (fn_dato_baja) y activo = true la quita.
update public.equipos set activo = false where numero_serie = 'ENS-95-3';
do $$ begin
  if (select baja_en from public.equipos where numero_serie = 'ENS-95-3') is null then raise exception 'ENSAYO FALLA: la baja simple no pone la fecha'; end if;
end $$;
update public.equipos set activo = true where numero_serie = 'ENS-95-3';
do $$ begin
  if (select baja_en from public.equipos where numero_serie = 'ENS-95-3') is not null then raise exception 'ENSAYO FALLA: el alta simple no quita la fecha'; end if;
  raise notice 'ENSAYO OK (2/2): la baja y el alta simples (fn_dato_baja) siguen funcionando';
end $$;
rollback;
