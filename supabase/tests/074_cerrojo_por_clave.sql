-- Cerrojo por clave de operación (20261215130000). La concurrencia real (dos sesiones) se ensaya fuera de pgTAP, con scripts/ensayo_concurrencia.py; aquí se
-- comprueba que el cerrojo está y que las dos funciones siguen como antes en lo demás. Solo catálogo y una llamada.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select is((select provolatile::text from pg_proc where oid = 'public.fn_evento_existente(uuid)'::regprocedure), 'v',
  '1. fn_evento_existente es VOLATILE (tras esperar el cerrojo ve lo ya confirmado)');
select ok((select prosrc like '%pg_advisory_xact_lock(hashtextextended(''sat-ko:'' || p_clave::text, 0))%'
             from pg_proc where oid = 'public.fn_evento_existente(uuid)'::regprocedure),
  '2. fn_evento_existente toma el cerrojo de transacción por clave');
select ok((select prosrc like '%pg_advisory_xact_lock(hashtextextended(''sat-ko:'' || p_clave::text, 0))%'
             from pg_proc where oid = 'public.fn_movil_enviar(uuid,text,jsonb,timestamp with time zone,uuid)'::regprocedure),
  '3. fn_movil_enviar toma el mismo cerrojo');
select ok(has_function_privilege('authenticated', 'public.fn_movil_enviar(uuid,text,jsonb,timestamp with time zone,uuid)', 'execute')
          and not has_function_privilege('anon', 'public.fn_movil_enviar(uuid,text,jsonb,timestamp with time zone,uuid)', 'execute')
          and not has_function_privilege('anon', 'public.fn_evento_existente(uuid)', 'execute'),
  '4. permisos de ejecución sin cambios');
select is(public.fn_evento_existente('00000000-0000-0000-0000-0000000074c1'), null, '5. una clave nueva sigue devolviendo vacío');

-- El modo de cada función no cambia con el cerrojo (cabecera de la migración, P2-2 del dictamen R-012).
select ok((select prosecdef from pg_proc where oid = 'public.fn_movil_enviar(uuid,text,jsonb,timestamp with time zone,uuid)'::regprocedure),
  '6. fn_movil_enviar sigue siendo SECURITY DEFINER');
select ok(not (select prosecdef from pg_proc where oid = 'public.fn_evento_existente(uuid)'::regprocedure)
          and (select proconfig from pg_proc where oid = 'public.fn_evento_existente(uuid)'::regprocedure) = array['search_path=""'],
  '7. fn_evento_existente sigue siendo SECURITY INVOKER y con search_path vacío');

select * from finish();
rollback;
