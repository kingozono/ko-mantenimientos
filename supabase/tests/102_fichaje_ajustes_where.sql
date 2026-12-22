-- Corrección urgente 22/12: «Poner en marcha» el registro de jornada fallaba en Supabase con «UPDATE requires a WHERE
-- clause». Las peticiones por la API cargan pg_safeupdate, que rechaza UPDATE/DELETE sin WHERE incluso dentro de una
-- función security definer. Aquí se carga safeupdate si el Postgres lo tiene (la imagen de Supabase de la CI lo trae) y,
-- con él activo, se pone en marcha y se apaga el registro y se cambia el técnico predeterminado. Si no está, se
-- comprueba al menos que el cuerpo de las funciones lleva el WHERE. Solo personas ficticias.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id) values ('00000000-0000-0000-0000-000000102a01'), ('00000000-0000-0000-0000-000000102a02');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-000000102a01', 'Administración ficticia 102', 'administracion', true),
  ('00000000-0000-0000-0000-000000102a02', 'Técnico ficticio 102', 'tecnico', true);

create temp table k (n text primary key, v text);
grant all on k to authenticated;
create function pg_temp.como(p text) returns void language sql as
  $$ select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
create function pg_temp.intentar(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

-- ===== El cuerpo de las funciones lleva el WHERE (siempre se comprueba) =====
select ok((select prosrc ~* 'update\s+public\.fichaje_ajustes\s+set[^;]*\swhere\s+id\s*;' from pg_proc
            where oid = 'public.fn_fichaje_ajustes_guardar(uuid, boolean, boolean, uuid, text)'::regprocedure),
  '1. fn_fichaje_ajustes_guardar: el UPDATE lleva WHERE');
select ok((select prosrc ~* 'from\s+public\.fichaje_ajustes\s+where\s+id\s+for\s+update' from pg_proc
            where oid = 'public.fn_fichaje_ajustes_guardar(uuid, boolean, boolean, uuid, text)'::regprocedure),
  '2. fn_fichaje_ajustes_guardar: el select ... for update lleva WHERE');
select ok((select prosrc ~* 'update\s+public\.ajustes_empresa\s+set[^;]*\swhere\s+id\s*;' from pg_proc
            where oid = 'public.fn_ajuste_tecnico_predeterminado(uuid, uuid, uuid, text)'::regprocedure),
  '3. fn_ajuste_tecnico_predeterminado: el UPDATE lleva WHERE');
select ok((select prosrc ~* 'update\s+_l\s+set\s+h\s*=[^;]*\swhere\s+true\s*;' from pg_proc
            where oid = 'migracion.fn_cargar_albaran_lineas(jsonb)'::regprocedure),
  '4. fn_cargar_albaran_lineas: el UPDATE de la huella lleva WHERE');

-- ===== Cargar safeupdate, como hace la API de Supabase =====
-- Un usuario que no es superusuario solo puede cargar librerías de $libdir/plugins: se prueban las dos rutas.
do $$
declare v_ruta text; v_error text := '';
begin
  foreach v_ruta in array array['safeupdate', '$libdir/plugins/safeupdate'] loop
    begin
      execute format('load %L', v_ruta);
      insert into k values ('safeupdate', 'cargado');
      return;
    exception when others then
      v_error := v_error || v_ruta || ': ' || sqlerrm || '; ';
    end;
  end loop;
  insert into k values ('safeupdate', 'no disponible (' || v_error || ')');
end $$;
select diag('safeupdate: ' || (select v from k where n = 'safeupdate'));

-- Reproduce el fallo: con safeupdate cargado, el UPDATE sin WHERE (el que hacía la función antes) se rechaza.
select case when (select v from k where n = 'safeupdate') = 'cargado'
  then throws_ok($$update public.fichaje_ajustes set activo = activo$$, '21000', 'UPDATE requires a WHERE clause',
         '5. con safeupdate, un UPDATE sin WHERE se rechaza (el fallo de producción)')
  else skip('5. safeupdate no está en este Postgres', 1) end;

-- ===== Poner en marcha y apagar (Administración), con safeupdate si está =====
select pg_temp.como('00000000-0000-0000-0000-000000102a01');
set local role authenticated;
insert into k values ('marcha', pg_temp.intentar($$select public.fn_fichaje_ajustes_guardar('00000000-0000-0000-0000-000000102c01', true, false)$$));
reset role;
select is((select v from k where n = 'marcha'), 'ok', '6. «Poner en marcha» funciona');
select is((select activo::text || ' ' || guardar_ubicacion::text from public.fichaje_ajustes), 'true false',
  '7. el registro queda en marcha, sin guardar ubicación');

select pg_temp.como('00000000-0000-0000-0000-000000102a01');
set local role authenticated;
insert into k values ('apagar', pg_temp.intentar($$select public.fn_fichaje_ajustes_guardar('00000000-0000-0000-0000-000000102c02', false, false)$$));
reset role;
select is((select v from k where n = 'apagar'), 'ok', '8. apagarlo funciona');
select is((select activo from public.fichaje_ajustes), false, '9. el registro queda apagado');
select is((select count(*)::int from public.fichaje_ajustes), 1, '10. sigue habiendo una sola fila de ajustes');

-- ===== Mismo patrón: técnico predeterminado =====
select pg_temp.como('00000000-0000-0000-0000-000000102a01');
set local role authenticated;
insert into k values ('pred', pg_temp.intentar($$select public.fn_ajuste_tecnico_predeterminado('00000000-0000-0000-0000-000000102c03', '00000000-0000-0000-0000-000000102a02')$$));
reset role;
select is((select v from k where n = 'pred'), 'ok', '11. cambiar el técnico predeterminado funciona');
select is((select tecnico_predeterminado_id::text from public.ajustes_empresa), '00000000-0000-0000-0000-000000102a02',
  '12. y queda guardado');

select * from finish();
rollback;
