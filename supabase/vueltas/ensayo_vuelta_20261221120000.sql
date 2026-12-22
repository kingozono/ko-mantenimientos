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
-- Una DES cuyo equipo llega al taller, se da de baja por reciclaje y se termina (sección 7 de la migración).
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'Modelo ficticio 9501', 'ENS-95-DES' from public.centros where numero = '95';
create temp table t (n text primary key, v bigint);
insert into t select 'des', public.fn_trabajo_abrir('00000000-0000-0000-0000-0000000e9511', '9001-95-01', 'DES', 'SIN_CANTIDAD', null, null,
  array[pg_temp.eq('ENS-95-DES')], '00000000-0000-0000-0000-0000000e9401', 'OFICINA');
update public.trabajo_equipos set situacion = 'EN_TALLER' where trabajo_id = (select v from t);
select public.fn_equipo_baja('00000000-0000-0000-0000-0000000e9512', pg_temp.eq('ENS-95-DES'), 'RECICLAJE', null, '00000000-0000-0000-0000-0000000e9401', 'OFICINA');
select public.fn_trabajo_terminar('00000000-0000-0000-0000-0000000e9513', (select v from t), p_fecha => date '2026-12-21',
  p_autor => '00000000-0000-0000-0000-0000000e9401', p_origen => 'OFICINA');
create temp table antes as select
  (select count(*) from public.equipos where numero_serie like 'ENS-95-%' and not activo and baja_en is not null) as de_baja,
  (select estado from public.trabajos where id = (select v from t)) as des_estado,
  (select count(*) from public.plan_equipos pe join public.equipos e on e.id = pe.equipo_id where e.numero_serie like 'ENS-95-%' and pe.baja_en is null) as vinculos,
  (select count(*) from public.eventos where clave_operacion::text like '00000000-0000-0000-0000-0000000e95%') as eventos;
\i supabase/vueltas/vuelta_20261221120000_baja_equipos.sql
do $$
declare a record;
begin
  select * into a from antes;
  if a.de_baja <> 3 or a.vinculos <> 0 or a.eventos <> 7 or a.des_estado <> 'CERRADO' then raise exception 'ENSAYO FALLA: el escenario no es el esperado (%)', row_to_json(a); end if;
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
  if (select estado from public.trabajos where id = (select v from t)) <> 'CERRADO'
     or (select situacion from public.trabajo_equipos where trabajo_id = (select v from t)) <> 'EN_TALLER' then
    raise exception 'ENSAYO FALLA: la vuelta tocó la DES cerrada o su custodia'; end if;
  -- Las tres funciones redefinidas vuelven EXACTAMENTE a su texto de main (md5 de pg_get_functiondef en producción tras #554, 21/12).
  if (select md5(pg_get_functiondef('public.fn_trabajo_terminar'::regproc))) <> '9d82f0c02d00480f74a931aa99e4009e'
     or (select md5(pg_get_functiondef('public.fn_dato_columnas'::regproc))) <> '8f7e57612fbea42a4549bcbb710e2da5'
     or (select md5(pg_get_functiondef('public.fn_dato_editar'::regproc))) <> '9d17ff77b854bc291a8df460c235047c' then
    raise exception 'ENSAYO FALLA: alguna función redefinida no vuelve a su definición anterior exacta'; end if;
  raise notice 'ENSAYO OK (1/2): tras la vuelta los equipos siguen de baja y fuera de sus planes, motivo y nota siguen en eventos, la DES sigue cerrada con su custodia, y fn_trabajo_terminar, fn_dato_columnas y fn_dato_editar son las de main';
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
