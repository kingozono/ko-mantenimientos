-- Ensayo MANUAL de la vuelta atrás de la 20261228110000. No lo ejecuta la CI. Solo en una base local desechable con ella aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261228110000.sql
-- Aplicada → operar → vuelta → operar como antes → reaplicar. Todo termina en ROLLBACK. Solo datos ficticios (cliente 9001).
begin;
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, n from public.clientes, unnest(array['97', '98']) n where codigo_erp = '9001';
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-' || numero || '-0' || k, id, 12 from public.centros, generate_series(1, 2) k;
create function pg_temp.espera(que text, hay text, debe text) returns void language plpgsql as $$ begin
  if hay is distinct from debe then raise exception E'ENSAYO FALLA (%):\n  hay  %\n  debe %', que, hay, debe; end if; end $$;
create function pg_temp.activos() returns text language sql as $$ select coalesce(string_agg(id, ' ' order by id), '') from public.planes where activo $$;
create temp table def0 as select pg_get_functiondef('public.fn_plan_precios_guardar(uuid,jsonb,uuid,text)'::regprocedure) d;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e2801');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000e2801', 'Administración ficticia (ensayo)', 'administracion');
insert into public.modelos_equipos (nombre) values ('Modelo ficticio 97');
create function pg_temp.nota(t text) returns int language sql as $$ select public.fn_plan_precios_guardar(gen_random_uuid(), jsonb_build_array(jsonb_build_object('plan_id', '9001-98-01',
  'modelo_id', (select id from public.modelos_equipos where nombre = 'Modelo ficticio 97'), 'precio_centimos', null, 'nota', t)), '00000000-0000-0000-0000-0000000e2801') $$;
create function pg_temp.notas() returns text language sql as $$ select count(*) filter (where baja_en is null) || '/' || count(*) from public.plan_precios $$;
select pg_temp.nota('Nota ficticia');
select pg_temp.espera('aplicada: nota sin precio', pg_temp.notas(), '1/1');
update public.planes set activo = false where id = '9001-97-02';
update public.centros set activo = false where numero = '97';
select pg_temp.espera('aplicada: baja con el centro', pg_temp.activos(), '9001-98-01 9001-98-02');
\ir vuelta_20261228110000_baja_centro_y_reclama.sql
select pg_temp.espera('vuelta: el del centro vuelve a activo y el de la persona no', pg_temp.activos(), '9001-97-01 9001-98-01 9001-98-02');
select pg_temp.nota('Otra');
select pg_temp.espera('vuelta: la nota sola queda de baja y no entran más', pg_temp.notas(), '0/1');
select pg_temp.espera('vuelta: sigue sin contar', (select count(*)::text from public.v_vencimientos where plan_id = '9001-97-01'), '0');
update public.centros set activo = false where numero = '98';
select pg_temp.espera('vuelta: la baja del centro no toca el plan', pg_temp.activos(), '9001-97-01 9001-98-01 9001-98-02');
\ir ../migrations/20261228110000_baja_centro_y_reclama.sql
select pg_temp.espera('reaplicada: se pone al día', pg_temp.activos(), '');
update public.centros set activo = true;
select pg_temp.espera('reaplicada: vuelven los de sus centros', pg_temp.activos(), '9001-97-01 9001-98-01 9001-98-02');
select pg_temp.nota('Otra');
select pg_temp.espera('reaplicada: vuelve a admitir notas', pg_temp.notas(), '1/2');
select pg_temp.espera('reaplicada: la función, igual que la primera vez', (select (d = pg_get_functiondef('public.fn_plan_precios_guardar(uuid,jsonb,uuid,text)'::regprocedure))::text from def0), 'true');
select 'ENSAYO CORRECTO' as resultado;
rollback;
