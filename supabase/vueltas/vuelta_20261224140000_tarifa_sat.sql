-- Vuelta atrás de 20261224140000_tarifa_sat.sql (tarifa SAT y precios pactados, 24/12/2026). ORDEN: después de la vuelta de
-- 20261224150000 (check) y antes que la de 20261224130000 (coberturas).
--
-- Copia la tarifa, los grupos con sus modelos, los conceptos y los precios pactados a una tabla de respaldo sin permisos para la app (se crea
-- una vez y CADA vuelta añade lo suyo) y quita las tablas y sus funciones. Los pedidos y los borradores no se tocan: guardan su propio precio.
-- La propuesta vuelve a ser la de siempre: el último precio cobrado.
-- PERMISOS: el cierre de precios al técnico (tabla `articulos` y borradores) SE QUEDA: quitarlo volvería a abrir lo que se cerró, y la app
-- anterior funciona igual con él. Por eso al reaplicar la migración hay que correr antes el bloque del final, que está comentado.
-- Se ejecuta en una sola transacción (psql -1 -v ON_ERROR_STOP=1). Ensayo: supabase/vueltas/ensayo_vuelta_20261224140000.sql.
create table if not exists public.respaldo_vuelta_24140000 (copiado_en timestamptz not null default clock_timestamp(), que text not null, fila jsonb not null);
alter table public.respaldo_vuelta_24140000 enable row level security;
revoke all on public.respaldo_vuelta_24140000 from public, anon, authenticated;
insert into public.respaldo_vuelta_24140000 (que, fila)
  select 'tarifa_grupos', to_jsonb(x) || jsonb_build_object('modelos', array(select m.id from public.modelos_equipos m where m.tarifa_grupo_id = x.id order by 1)) from public.tarifa_grupos x
  union all select 'tarifa_conceptos', to_jsonb(x) from public.tarifa_conceptos x
  union all select 'tarifa_precios', to_jsonb(x) from public.tarifa_precios x
  union all select 'plan_precios', to_jsonb(x) from public.plan_precios x;

-- fn_pedido_linea_modelo, con los nombres anteriores de los modelos (modelos_nombres), se queda: la usa el borrador, que sigue admitiendo el servicio partido por modelo (puede haber borradores así).
drop function public.fn_pedido_propuesta(text);
drop function public.fn_plan_precios(text, bigint);
drop function public.fn_tarifa_lista(date);
drop function public.fn_tarifa_en(date);
drop function public.fn_plan_precios_guardar(uuid, jsonb, uuid, text);
drop function public.fn_tarifa_guardar(uuid, date, jsonb, uuid, text);
drop function public.fn_tarifa_concepto_guardar(uuid, jsonb, uuid, text);
drop function public.fn_tarifa_grupo_guardar(uuid, jsonb, uuid, text);
drop function public.fn_hoy_madrid();
drop table public.plan_precios;
drop table public.tarifa_precios;
drop table public.tarifa_conceptos;
alter table public.modelos_equipos drop column tarifa_grupo_id;
drop table public.tarifa_grupos;

-- SOLO para volver a aplicar la migración después (repone los dos sitios como los espera, y ella los vuelve a cerrar):
--   drop policy oficina_lee on public.articulos;
--   create policy todos_leen on public.articulos for select to authenticated using (true);
--   do $$ begin
--     drop function public.fn_pedido_borrador_abrir(bigint);
--     execute replace(pg_get_functiondef('public.fn_pedido_borrador_leer(bigint)'::regprocedure), 'fn_pedido_borrador_leer(', 'fn_pedido_borrador_abrir(');
--     execute replace(pg_get_functiondef('public.fn_pedido_borrador_guardar(uuid,bigint,integer,jsonb)'::regprocedure), 'fn_pedido_borrador_leer(', 'fn_pedido_borrador_abrir(');
--     drop function public.fn_pedido_borrador_leer(bigint);
--     revoke all on function public.fn_pedido_borrador_abrir(bigint) from public, anon;
--     grant execute on function public.fn_pedido_borrador_abrir(bigint) to authenticated;
--   end $$;
