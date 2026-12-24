-- Vuelta atrás de 20261224150000_check_equipo.sql (check del técnico al terminar un equipo, 24/12/2026).
--
-- No deshace nada de lo hecho: los equipos terminados siguen terminados y las piezas anotadas desde un check siguen en trabajo_piezas con su
-- cargo y su revisión. Lo que se deja de ver son los checks: qué se contestó en cada línea y quién dijo «ninguna». Antes de quitar las tablas
-- se COPIAN enteras a un respaldo sin permisos para la app; se crea una vez y CADA vuelta añade lo suyo. No toca los eventos.
-- Al reaplicar, los checks de los modelos y los hechos NO vuelven solos: están en el respaldo.
-- Checks que lleguen tarde: un móvil que tuviera un «Terminado» con check sin enviar NO lo pierde en silencio. La cola lo rechaza diciendo qué
-- hacer (terminar otra vez el equipo y anotar las piezas aparte). Aun así, ANTES de correrla, que los móviles hayan enviado lo pendiente.
-- Se ejecuta entera en una sola transacción (psql -1 -v ON_ERROR_STOP=1). Ensayo: supabase/vueltas/ensayo_vuelta_20261224150000.sql.
lock table public.trabajo_checks, public.modelo_checks in share row exclusive mode;
create table if not exists public.respaldo_vuelta_24150000 (copiado_en timestamptz not null default clock_timestamp(), que text not null, fila jsonb not null);
alter table public.respaldo_vuelta_24150000 enable row level security;
revoke all on public.respaldo_vuelta_24150000 from public, anon, authenticated;
insert into public.respaldo_vuelta_24150000 (que, fila)
  select 'modelo_checks', to_jsonb(x) from public.modelo_checks x
  union all select 'modelo_check_lineas', to_jsonb(x) from public.modelo_check_lineas x
  union all select 'trabajo_checks', to_jsonb(x) from public.trabajo_checks x
  union all select 'trabajo_check_respuestas', to_jsonb(x) from public.trabajo_check_respuestas x;

-- La cola: la llamada de antes y, delante, el aviso para los checks que lleguen tarde (lo quita la migración si se vuelve a aplicar).
do $$
declare
  v_def text := pg_get_functiondef('public.fn_movil_ejecutar(uuid,text,jsonb,uuid,text)'::regprocedure);
  v_con text := $a$return to_jsonb(public.fn_trabajo_equipo_terminar(p_clave,(a->>'trabajo_equipo_id')::bigint,(a->>'fecha')::date,(a->>'cantidad')::integer,p_autor,p_origen,a->'check'));$a$;
  v_vuelta text := $a$if a->'check'->>'check_id' is not null then raise exception 'El check del equipo no está disponible ahora: vuelve a terminarlo y anota las piezas aparte'; end if; $a$;
begin
  if (length(v_def) - length(replace(v_def, v_con, ''))) / length(v_con) <> 1 then
    raise exception 'fn_movil_ejecutar cambió: no se encuentra la llamada con el check';
  end if;
  execute replace(v_def, v_con, v_vuelta || replace(v_con, $a$,a->'check'$a$, ''));
end $$;

-- fn_trabajo_equipo_terminar: se quitan el parámetro y la llamada de la definición vigente, y tiene que quedar la de antes.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_trabajo_equipo_terminar(uuid,bigint,date,integer,uuid,text,jsonb)'::regprocedure);
begin
  drop function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text, jsonb);
  execute replace(replace(v_def, $a$, p_check jsonb DEFAULT NULL::jsonb$a$, ''),
                  E'  perform public.fn_trabajo_check_registrar(p_clave, v_id, p_check, p_autor, p_origen);\n', '');
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.fn_trabajo_equipo_terminar(uuid,bigint,date,integer,uuid,text)'::regprocedure)
     is distinct from '4040c7a98495baeb4250e825b00e0e9c' then
    raise exception 'fn_trabajo_equipo_terminar ha cambiado después de la 20261224150000: no se puede volver atrás así';
  end if;
end $$;
revoke all on function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text) from public, anon;
grant execute on function public.fn_trabajo_equipo_terminar(uuid, bigint, date, integer, uuid, text) to authenticated;

do $$
declare
  v_def text := pg_get_functiondef('public.fn_trabajo_pieza_marcar(uuid,bigint,bigint,integer,uuid,text,text,text)'::regprocedure); v_i int; v_f int;
begin
  v_i := position($a$  if not found and coalesce(current_setting('komto.check_linea', true), '')$a$ in v_def);
  v_f := position($a$  if not found then raise exception 'Esa pieza no está en el escandallo$a$ in v_def);
  if v_i = 0 or v_f <= v_i then raise exception 'fn_trabajo_pieza_marcar cambió: no se encuentra lo añadido'; end if;
  execute left(v_def, v_i - 1) || substr(v_def, v_f);
end $$;

drop trigger rectificaciones_check on public.rectificaciones;
drop function public.fn_rectificacion_check();
drop view public.v_trabajo_checks;
drop function public.fn_articulo_descripcion(bigint);
drop function public.fn_trabajo_check_registrar(uuid, bigint, jsonb, uuid, text);
drop function public.fn_trabajo_checks_opciones(bigint[]);
drop function public.fn_trabajo_check_motivo(public.trabajo_equipos);
drop function public.fn_trabajo_lleva_check(text);
drop function public.fn_modelo_check_copiar(uuid, bigint, bigint, boolean, uuid, text);
drop function public.fn_modelo_check_guardar(uuid, bigint, jsonb, uuid, text);
drop function public.fn_modelo_check_poner(bigint, jsonb, uuid);
drop function public.fn_modelo_check_json(bigint);
drop table public.trabajo_check_respuestas, public.trabajo_checks, public.modelo_check_lineas, public.modelo_checks;
