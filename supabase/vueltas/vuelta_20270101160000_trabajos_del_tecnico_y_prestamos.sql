-- Vuelta atrás de 20270101160000_trabajos_del_tecnico_y_prestamos.sql.
--
-- No deshace nada de lo hecho: los trabajos que abrió el técnico siguen abiertos, los equipos dejados siguen donde están y los préstamos siguen
-- marcados (equipos.en_alquiler). Lo que se deja de ver es qué trabajos faltaba confirmar y qué préstamo corresponde a cada original: antes de
-- quitar las tablas se COPIAN a un respaldo sin permisos para la app. No toca los eventos.
-- Un móvil con «entregar otro equipo» o «recoger el prestado» sin enviar los verá RECHAZADOS: ANTES de correrla, que los móviles hayan enviado
-- lo pendiente. Se ejecuta entera en una sola transacción (psql -1 -v ON_ERROR_STOP=1).
lock table public.trabajos_por_confirmar, public.equipos_prestamos in share row exclusive mode;
create table if not exists public.respaldo_vuelta_0101160000 (copiado_en timestamptz not null default clock_timestamp(), que text not null, fila jsonb not null);
alter table public.respaldo_vuelta_0101160000 enable row level security;
revoke all on public.respaldo_vuelta_0101160000 from public, anon, authenticated;
insert into public.respaldo_vuelta_0101160000 (que, fila)
  select 'trabajos_por_confirmar', to_jsonb(x) from public.trabajos_por_confirmar x
  union all select 'equipos_prestamos', to_jsonb(x) from public.equipos_prestamos x;

do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_t   text := pg_get_functiondef('public.fn_movil_trabajo(text,jsonb)'::regprocedure);
  v_nueva text := regexp_replace(v_def, E'    when ''(trabajo_entregar_otro|prestamo_recoger)'' then [^\n]*\n', '', 'g');
begin
  if position('fn_trabajo_entregar_otro' in v_nueva) > 0 or position('fn_prestamo_recoger' in v_nueva) > 0 or v_nueva = v_def then
    raise exception 'fn_movil_ejecutar cambió: no se encuentran las dos operaciones';
  end if;
  if position(', ''trabajo_entregar_otro'', ''prestamo_recoger''' in v_t) = 0 then
    raise exception 'fn_movil_trabajo cambió: no se encuentran las dos operaciones';
  end if;
  execute v_nueva;
  execute replace(v_t, ', ''trabajo_entregar_otro'', ''prestamo_recoger''', '');
end $$;

drop trigger pedidos_ficheros_confirmados on public.pedidos_ficheros;
drop function public.fn_pedidos_ficheros_confirmados();
drop trigger trabajos_por_confirmar on public.trabajos;
drop function public.fn_trabajo_marcar_por_confirmar();
drop function public.fn_trabajo_confirmar(uuid, bigint, uuid, text);
drop function public.fn_prestamo_recoger(uuid, bigint, bigint, date, uuid, text);
drop function public.fn_trabajo_entregar_otro(uuid, bigint, bigint, bigint, text, text, date, text, uuid, text, bigint);
drop function public.fn_fecha_visita_valida(date, text);
drop table public.equipos_prestamos;
drop table public.trabajos_por_confirmar;
