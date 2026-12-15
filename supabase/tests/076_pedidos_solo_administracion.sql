-- #SEG · seguimiento de #432 (parte sin decisión): fn_pedidos_marcar_importado, fn_pedidos_retirar y fn_pedidos_confirmar_revision
-- son SOLO de administración con sesión (la regla de producción, 20261203145400_permisos_pedidos). 034 ya comprueba que oficina
-- no puede; aquí va la matriz completa de perfiles para las tres funciones.
-- Sirve también de referencia para comparar un entorno con producción: si esta prueba falla en un entorno, ese entorno va por detrás
-- (por ejemplo, con una versión antigua en la que oficina todavía pasa). No toca el esquema ni los permisos.
-- Cada llamada usa un fichero que no existe (-1): la comprobación del perfil va antes que la del fichero, así que un perfil
-- admitido llega a «no existe» y uno no admitido se queda en el mensaje de perfil. No se modifica ningún dato.
-- Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000076a0'), ('00000000-0000-0000-0000-0000000076a1'),
  ('00000000-0000-0000-0000-0000000076a2'), ('00000000-0000-0000-0000-0000000076a3');
insert into public.usuarios (id, nombre, rol, activo) values
  ('00000000-0000-0000-0000-0000000076a0', 'Administración ficticia', 'administracion', true),
  ('00000000-0000-0000-0000-0000000076a1', 'Oficina ficticia', 'oficina', true),
  ('00000000-0000-0000-0000-0000000076a2', 'Técnico ficticio', 'tecnico', true),
  ('00000000-0000-0000-0000-0000000076a3', 'Oficina de baja', 'oficina', false);

create temp table res (perfil text, fn text, msg text);
grant all on res to authenticated;
-- Ejecuta la sentencia y devuelve 'ok' o el mensaje de error, sin romper la transacción.
create function pg_temp.mensaje(sentencia text) returns text language plpgsql as $$
begin execute sentencia; return 'ok'; exception when others then return sqlerrm; end $$;
grant execute on function pg_temp.mensaje(text) to authenticated;

do $$
declare
  u text; f text; k int := 0;
begin
  -- a0 administración, a1 oficina, a2 técnico, a3 oficina de baja, ff usuario que no existe.
  foreach u in array array['a0', 'a1', 'a2', 'a3', 'ff'] loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', '00000000-0000-0000-0000-0000000076' || u, 'role', 'authenticated')::text, true);
    foreach f in array array['fn_pedidos_marcar_importado', 'fn_pedidos_retirar', 'fn_pedidos_confirmar_revision'] loop
      k := k + 1;
      execute 'set local role authenticated';
      insert into res select u, f, pg_temp.mensaje(format('select public.%s(%L::uuid, -1, %s)', f,
        '00000000-0000-0000-0000-0000000076' || lpad(k::text, 2, '0'),
        case f when 'fn_pedidos_marcar_importado' then 'now()' else $q$'Motivo ficticio'$q$ end));
      execute 'reset role';
    end loop;
  end loop;
end $$;

select is((select count(*)::int from res where perfil = 'a0' and msg = 'El fichero de pedidos -1 no existe'), 3,
  '1. administración supera la comprobación de perfil en las tres funciones (llega a «el fichero no existe»)');
select is((select count(*)::int from res where perfil = 'a1' and msg = 'Solo administración puede realizar esta operación del pedido'), 3,
  '2. oficina se rechaza en las tres con «Solo administración…»');
select is((select count(*)::int from res where perfil = 'a2' and msg = 'Solo administración puede realizar esta operación del pedido'), 3,
  '3. el técnico se rechaza en las tres con «Solo administración…»');
select is((select count(*)::int from res where perfil in ('a3', 'ff') and msg = 'Usuario sin perfil activo'), 6,
  '4. un usuario sin perfil activo (de baja o inexistente) se rechaza en las tres');
select is((select count(*)::int from res), 15, '5. se han ejecutado las 15 combinaciones de perfil y función');
select ok(bool_and(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')),
  '6. authenticated puede ejecutarlas y anon no (sin cambios)')
  from unnest(array['public.fn_pedidos_marcar_importado(uuid,bigint,timestamp with time zone,uuid,text)',
                    'public.fn_pedidos_retirar(uuid,bigint,text,uuid,text)',
                    'public.fn_pedidos_confirmar_revision(uuid,bigint,text,uuid,text)']::regprocedure[]) f;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('fn_pedidos_marcar_importado', 'fn_pedidos_retirar', 'fn_pedidos_confirmar_revision')
            and p.prosecdef and 'search_path=""' = any(coalesce(p.proconfig, '{}'))), 3,
  '7. las tres siguen siendo SECURITY DEFINER con search_path vacío');

select * from finish();
rollback;
