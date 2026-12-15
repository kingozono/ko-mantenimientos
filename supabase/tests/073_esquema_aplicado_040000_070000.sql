-- Esquema de lo aplicado en producción el 15/12/2026 (040000, 050000, 060000 y 070000): firmas, permisos y objetos.
-- Complementa las pruebas de comportamiento que ya existen: 060 (040000), 055/061/065/067/068 (050000),
-- 062 (060000) y 052/058/064 (070000). Solo catálogo: no inserta datos.
-- Seguimiento de #426 (P2 del dictamen R-010): sin escritura de ningún tipo en pegatinas_taller y justificantes (UPDATE, DELETE,
-- TRUNCATE, REFERENCES, TRIGGER y columnas), modo de cada función por nombre y condición de las políticas del depósito «firmas».
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- 040000 · auditoria_identidad
select has_function('public', 'fn_trabajo_identificar',
  array['uuid', 'bigint', 'text', 'text', 'uuid', 'text', 'bigint', 'bigint', 'bigint', 'text', 'integer'],
  '040000-1. fn_trabajo_identificar tiene la firma nueva de 11 argumentos');
select hasnt_function('public', 'fn_trabajo_identificar',
  array['uuid', 'bigint', 'text', 'text', 'uuid', 'text', 'bigint', 'bigint'],
  '040000-2. la firma antigua de 8 argumentos ya no existe');
select ok((select relrowsecurity from pg_class where oid = 'public.pegatinas_taller'::regclass), '040000-3. pegatinas_taller con RLS');
select ok(has_table_privilege('authenticated', 'public.pegatinas_taller', 'select')
          and not has_table_privilege('authenticated', 'public.pegatinas_taller', 'insert')
          and not has_table_privilege('anon', 'public.pegatinas_taller', 'select'),
  '040000-4. pegatinas_taller: authenticated solo lee; anon nada');
select ok(exists (select 1 from pg_trigger where tgname = 'equipos_pegatina_registrar' and tgrelid = 'public.equipos'::regclass),
  '040000-5. el disparador que registra las pegatinas está en equipos');
select ok(not (select bool_or(has_table_privilege(r, 'public.pegatinas_taller', p))
                 from unnest(array['authenticated', 'anon']) r, unnest(array['UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p)
          and not has_any_column_privilege('authenticated', 'public.pegatinas_taller', 'INSERT, UPDATE')
          and not has_any_column_privilege('anon', 'public.pegatinas_taller', 'SELECT, INSERT, UPDATE, REFERENCES')
          and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'pegatinas_taller' and cmd <> 'SELECT'),
  '040000-6. pegatinas_taller: sin UPDATE, DELETE, TRUNCATE, REFERENCES ni TRIGGER, ni privilegios de columna, ni políticas de escritura');

-- 050000 · justificantes
select ok((select relrowsecurity from pg_class where oid = 'public.justificantes'::regclass)
          and has_table_privilege('authenticated', 'public.justificantes', 'select')
          and not has_table_privilege('authenticated', 'public.justificantes', 'insert')
          and not has_table_privilege('anon', 'public.justificantes', 'select'),
  '050000-1. justificantes con RLS: authenticated solo lee; anon nada');
select is((select row(public, file_size_limit, array_to_string(allowed_mime_types, ','))::text from storage.buckets where id = 'firmas'),
  '(f,1048576,image/png)', '050000-2. depósito firmas privado, 1 MB y solo PNG');
select is((select string_agg(policyname || ':' || cmd || ':' || array_to_string(roles, ','), ' ' order by policyname)
             from pg_policies where schemaname = 'storage' and policyname like 'firmas%'),
  'firmas_sube:INSERT:authenticated firmas_ve:SELECT:authenticated', '050000-3. solo dos políticas: subir y ver, para authenticated');
select ok(has_function_privilege('authenticated', 'public.fn_justificante_registrar(uuid,uuid,bigint[],integer,text,text,uuid,text,jsonb,text)', 'execute')
          and not has_function_privilege('anon', 'public.fn_justificante_registrar(uuid,uuid,bigint[],integer,text,text,uuid,text,jsonb,text)', 'execute'),
  '050000-4. registrar justificante: authenticated sí, anon no');
select ok(not (select bool_or(has_table_privilege(r, 'public.justificantes', p))
                 from unnest(array['authenticated', 'anon']) r, unnest(array['UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p)
          and not has_any_column_privilege('authenticated', 'public.justificantes', 'INSERT, UPDATE')
          and not has_any_column_privilege('anon', 'public.justificantes', 'SELECT, INSERT, UPDATE, REFERENCES')
          and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'justificantes' and cmd <> 'SELECT'),
  '050000-5. justificantes: sin UPDATE, DELETE, TRUNCATE, REFERENCES ni TRIGGER, ni privilegios de columna, ni políticas de escritura');
-- La condición de cada política del depósito, no solo su nombre, orden y rol (el texto se normaliza: espacios y «::text»).
select ok(coalesce((select p.permissive = 'PERMISSIVE' and p.qual is null
                           and position('bucket_id = ''firmas''' in replace(regexp_replace(p.with_check, '\s+', ' ', 'g'), '::text', '')) > 0
                           and position('fn_firma_permitida(objects.name)' in regexp_replace(p.with_check, '\s+', ' ', 'g')) > 0
                      from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname = 'firmas_sube'), false),
  '050000-6. firmas_sube: sin USING; el WITH CHECK exige el depósito «firmas» y fn_firma_permitida(nombre)');
select ok(coalesce((select p.permissive = 'PERMISSIVE' and p.with_check is null
                           and position('bucket_id = ''firmas''' in replace(regexp_replace(p.qual, '\s+', ' ', 'g'), '::text', '')) > 0
                           and position('fn_firma_permitida(objects.name)' in regexp_replace(p.qual, '\s+', ' ', 'g')) > 0
                      from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname = 'firmas_ve'), false),
  '050000-7. firmas_ve: sin WITH CHECK; el USING exige el depósito «firmas» y fn_firma_permitida(nombre)');

-- 060000 · auditoria_reintentos
select ok(not has_function_privilege('anon', 'public.fn_movil_enviar(uuid,text,jsonb,timestamp with time zone,uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.fn_movil_enviar(uuid,text,jsonb,timestamp with time zone,uuid)', 'execute'),
  '060000-1. fn_movil_enviar: authenticated sí, anon no');

-- 070000 · cambios_ruta
select is((select count(*)::int from information_schema.columns
            where table_schema = 'public' and table_name = 'paradas' and column_name in ('cancelada_en', 'cancelada_por', 'cancelada_motivo')), 3,
  '070000-1. paradas tiene las tres columnas de cancelación');
select ok(exists (select 1 from pg_constraint where conname = 'paradas_cancelada_con_motivo'), '070000-2. una cancelación necesita motivo');
select ok(exists (select 1 from pg_trigger where tgname = 'eventos_enlazar_parada')
          and exists (select 1 from pg_trigger where tgname = 'paradas_cancelada_fija'),
  '070000-3. disparadores de enlace de parada y de cancelación fija');
select ok(coalesce((select reloptions::text like '%security_invoker=true%' from pg_class where oid = 'public.v_recogidos_sin_salida'::regclass), false)
          and has_table_privilege('authenticated', 'public.v_recogidos_sin_salida', 'select')
          and not has_table_privilege('anon', 'public.v_recogidos_sin_salida', 'select'),
  '070000-4. v_recogidos_sin_salida con security_invoker; authenticated lee, anon no');
select ok(bool_and(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')),
  '070000-5. cancelar parada, cambiar hora, reordenar y movibles: authenticated sí, anon no')
  from unnest(array['public.fn_parada_cancelar(uuid,bigint,text,uuid,text)', 'public.fn_parada_cambiar_hora(uuid,bigint,time without time zone,text,uuid,text)',
                    'public.fn_salida_reordenar(uuid,bigint,bigint[],bigint[],uuid,text)', 'public.fn_salida_movibles(bigint)']::regprocedure[]) f;

-- Funciones internas (disparadores y ayudantes): nadie las llama por la API.
select ok(bool_and(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')),
  'internas-1. pegatinas, enlace de parada, parada iniciada y para cambiar: ni authenticated ni anon')
  from unnest(array['public.fn_equipo_pegatina_registrar()', 'public.fn_equipo_pegatina_unica()', 'public.fn_evento_enlazar_parada()',
                    'public.fn_parada_iniciada(bigint)', 'public.fn_parada_para_cambiar(bigint,text)', 'public.fn_parada_cancelada_fija()']::regprocedure[]) f;

-- Las 13 funciones por NOMBRE: cada una existe y todas sus sobrecargas siguen siendo SECURITY DEFINER con search_path vacío
-- (mirar solo las que hoy son SECURITY DEFINER dejaba fuera, sin avisar, a una que pasara a SECURITY INVOKER).
select is((select count(*)::int
             from unnest(array['fn_trabajo_identificar', 'fn_equipo_pegatina_registrar', 'fn_equipo_pegatina_unica', 'fn_firma_permitida',
                               'fn_justificante_registrar', 'fn_movil_enviar', 'fn_evento_enlazar_parada', 'fn_parada_cambiar_hora',
                               'fn_parada_cancelar', 'fn_parada_iniciada', 'fn_parada_para_cambiar', 'fn_salida_movibles',
                               'fn_salida_reordenar']) n
            where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = n)
               or exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = n
                           and (not p.prosecdef or not ('search_path=""' = any(coalesce(p.proconfig, '{}')))))), 0,
  'general-1. las 13 funciones existen y todas son SECURITY DEFINER con search_path vacío (comprobado por nombre)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
            and has_function_privilege('anon', p.oid, 'execute')), 0, 'general-2. ninguna SECURITY DEFINER de public ejecutable por anon');

select * from finish();
rollback;
