-- BD-17 · El estudio técnico (EST) NO lleva pedido a Líder (16/12/2026). Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000087a1');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000087a1', 'Oficina ficticia', 'oficina', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero, nombre) select id, '88', 'Centro ficticio 88' from public.clientes;
create temp table r (n text primary key, v text);
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'error:' || sqlerrm; end $$;
create function pg_temp.k(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000087' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.abre(k int, tipo text) returns bigint language sql as $$
  select public.fn_trabajo_abrir(pg_temp.k(k), null, tipo, 'SIN_CANTIDAD', null, null, '{}', '00000000-0000-0000-0000-0000000087a1', 'OFICINA', (select id from public.centros where numero = '88'), null) $$;
create function pg_temp.termina(k int, trabajo bigint, extra text) returns text language sql as $$
  select pg_temp.intenta(format('select public.fn_trabajo_terminar(%L, %s, p_autor => %L, %s)', pg_temp.k(k), trabajo, '00000000-0000-0000-0000-0000000087a1', extra)) $$;

insert into r values ('est', pg_temp.abre(1, 'EST')::text), ('pre', pg_temp.abre(2, 'PRE')::text), ('ins', pg_temp.abre(3, 'INS')::text);
select is(pg_temp.termina(4, (select v::bigint from r where n = 'est'), $$p_nota => 'Estudio hecho', p_fecha_envio => date '2026-12-16', p_resultado => 'ACEPTADO'$$), 'ok', '1. un EST se termina y se acepta');
select is(pg_temp.termina(5, (select v::bigint from r where n = 'pre'), $$p_nota => 'Enviado', p_fecha_envio => date '2026-12-16', p_resultado => 'ACEPTADO'$$), 'ok', '2. un PRE aceptado también');
select is(pg_temp.termina(6, (select v::bigint from r where n = 'ins'), $$p_nota => 'Hecho', p_fecha => date '2026-12-16', p_cantidad => 1$$), 'ok', '3. y una INS');

select is(pg_temp.intenta(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-16') $$, (select v from r where n = 'est'))),
  'error:El trabajo ' || (select v from r where n = 'est') || ' no lleva pedido: solo mantenimiento, reparación, instalación, desinstalación, presupuesto aceptado y asistencia remota con cargo',
  '4. un EST terminado y aceptado NO entra en el fichero de pedidos: error «no lleva pedido»');
select ok(pg_temp.intenta(format($$ select public.fn_pedidos_contenido(array[%s], date '2026-12-16') $$, (select v from r where n = 'est'))) not like '%studio%', '5. y el mensaje ya no nombra el estudio');
select extensions.alike(public.fn_pedidos_contenido(array[(select v::bigint from r where n = 'pre')], date '2026-12-16'), '%Presupuesto equipos de ozono%', '6. el presupuesto aceptado sigue llevando pedido');
select extensions.alike(public.fn_pedidos_contenido(array[(select v::bigint from r where n = 'ins')], date '2026-12-16'), '%Instalación equipos de ozono%', '7. la instalación también');
select ok(pg_get_functiondef('public.fn_pedidos_contenido(bigint[],date,text,integer)'::regprocedure) not like '%Estudio técnico equipos de ozono%', '8. la rama del texto del estudio ya no existe');
select is(pg_temp.intenta(format($$ select public.fn_pedidos_contenido(array[%s, %s], date '2026-12-16') $$, (select v from r where n = 'pre'), (select v from r where n = 'est'))),
  'error:El trabajo ' || (select v from r where n = 'est') || ' no lleva pedido: solo mantenimiento, reparación, instalación, desinstalación, presupuesto aceptado y asistencia remota con cargo',
  '9. un EST mezclado en un lote con tipos que sí facturan hace fallar el lote');
select * from finish();
rollback;
