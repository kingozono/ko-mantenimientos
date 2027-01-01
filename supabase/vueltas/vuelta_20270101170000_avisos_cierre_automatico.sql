-- Vuelta atrás de 20270101170000_avisos_cierre_automatico.sql. Se ejecuta entera en una sola transacción (psql -1 -v ON_ERROR_STOP=1).
--
-- No reabre ni cierra avisos. Los enlaces puestos por la app se quitan (antes solo enlazaba el aviso que abría el trabajo). Las respuestas de los
-- técnicos se COPIAN a un respaldo sin permisos para la app. Un móvil con una respuesta sin enviar la verá RECHAZADA: ANTES, que envíen.
-- Se para sin tocar nada si hay avisos de reparación sin plan: la regla antigua no los admite y los decide administración.
lock table public.avisos in share row exclusive mode;
do $$ begin
  if exists (select 1 from public.avisos where tipo = 'REPARACION' and plan_id is null) then
    raise exception 'Hay avisos de reparación sin plan: la regla antigua no los admite. Decide antes qué hacer con ellos';
  end if;
end $$;
create table if not exists public.respaldo_vuelta_0101170000 (copiado_en timestamptz not null default clock_timestamp(), fila jsonb not null);
alter table public.respaldo_vuelta_0101170000 enable row level security;
revoke all on public.respaldo_vuelta_0101170000 from public, anon, authenticated;
insert into public.respaldo_vuelta_0101170000 (fila) select to_jsonb(a) from public.avisos a where a.enganchado or a.respuesta is not null or a.por_decidir_desde is not null;

drop trigger avisos_enganchar_alta on public.avisos;
drop trigger avisos_enganchar_cambio on public.avisos;
drop trigger trabajos_recoge_avisos on public.trabajos;
drop trigger trabajo_equipos_avisos on public.trabajo_equipos;
drop trigger trabajos_estado_avisos on public.trabajos;
update public.avisos set trabajo_id = null where enganchado;

create function pg_temp.cambiar(p_fn regprocedure, p_de text, p_a text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_de, ''))) <> length(p_de) then raise exception '% cambió: no se encuentra una sola vez «%»', p_fn, p_de; end if;
  execute replace(v, p_de, p_a);
end $$;
select pg_temp.cambiar('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)',
  '    when ''aviso_responder'' then return to_jsonb(public.fn_aviso_responder(p_clave,(a->>''aviso_id'')::bigint,(a->>''trabajo_id'')::bigint,a->>''respuesta'',a->>''nota'',p_autor,p_origen));' || E'\n', '');
select pg_temp.cambiar('public.fn_movil_trabajo(text,jsonb)', ', ''aviso_responder'' then return null;', ' then return null;');
select pg_temp.cambiar('public.fn_aviso_editar(uuid,bigint,jsonb,uuid,text)', 'or (v.trabajo_id is not null and not v.enganchado) then', 'or v.trabajo_id is not null then');
select pg_temp.cambiar('public.fn_aviso_editar(uuid,bigint,jsonb,uuid,text)',
E'      if n.tipo = ''PEDIDO_MANTENIMIENTO'' then\n        raise exception ''Un pedido de mantenimiento necesita el plan'';',
E'      if n.tipo in (''INCIDENCIA'', ''PEDIDO_MANTENIMIENTO'') then\n        raise exception ''Una incidencia o un pedido de mantenimiento necesitan el plan'';');
select pg_temp.cambiar('public.fn_aviso_registrar(uuid,text,text,bigint,text,text,text,uuid,text,uuid,text)',
E'    -- Un pedido de mantenimiento es de un plan. Una incidencia o una reparación pueden ser de un centro sin plan (01/01/2027).\n    if p_tipo = ''PEDIDO_MANTENIMIENTO'' then\n      raise exception ''Un pedido de mantenimiento necesita el plan'';',
E'    if p_tipo = ''REPARACION'' then\n      raise exception ''Una reparación necesita el plan'';\n    end if;\n    -- Una incidencia o un pedido de mantenimiento cuentan en vencimientos: sin plan no tendrían efecto.\n    if p_tipo in (''INCIDENCIA'', ''PEDIDO_MANTENIMIENTO'') then\n      raise exception ''Una incidencia o un pedido de mantenimiento necesitan el plan'';');
drop function pg_temp.cambiar(regprocedure, text, text);

drop view public.v_avisos_trabajo;
drop function public.fn_avisos_por_trabajo();
drop function public.fn_aviso_responder(uuid, bigint, bigint, text, text, uuid, text);
drop function public.fn_trabajo_estado_avisos();
drop function public.fn_trabajo_equipos_avisos();
drop function public.fn_trabajo_recoge_avisos();
drop function public.fn_aviso_buscar_trabajo();
drop function public.fn_avisos_atender_origen(bigint, uuid);
drop function public.fn_avisos_atender(bigint, uuid);
drop function public.fn_aviso_enganchar(bigint, bigint, uuid);
drop function public.fn_aviso_lo_atiende(public.avisos, public.trabajos);
drop function public.fn_trabajo_todo_devuelto(bigint);
drop function public.fn_fila_devuelta(bigint);
drop function public.fn_fila_vigente(bigint);
drop function public.fn_trabajo_cadena(bigint);

drop view public.v_avisos;
create view public.v_avisos with (security_invoker = true) as
 select a.id, a.tipo, a.estado, a.recibido_en, a.plan_id, a.centro_id, cl.codigo_erp as cliente_codigo, cl.nombre as cliente,
    ce.numero as centro_numero, ce.nombre as centro, ce.poblacion, a.quien_llama, a.telefono, a.descripcion, a.trabajo_id,
    a.presupuesto_enviado_en, a.resolucion, a.cerrado_en,
    (current_date - ((a.recibido_en at time zone 'Europe/Madrid'))::date) as dias_abierto
   from public.avisos a join public.centros ce on ce.id = a.centro_id join public.clientes cl on cl.id = ce.cliente_id;
revoke all on public.v_avisos from public, anon;
grant select on public.v_avisos to authenticated, service_role;
alter table public.avisos drop constraint avisos_respuesta_completa;
alter table public.avisos drop column enganchado, drop column respuesta, drop column respuesta_nota, drop column respuesta_por, drop column respuesta_en,
  drop column por_decidir_desde;
alter table public.avisos add constraint avisos_check1 check (tipo <> 'REPARACION' or plan_id is not null);
