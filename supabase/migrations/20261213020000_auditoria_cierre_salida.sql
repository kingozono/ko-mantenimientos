-- KO-MTO · Auditoría 13/12, encargo #359 (P0-05 y P1-02). Repositorio público: sin datos.
--
-- P0-05. Cerrar una salida solo hace llegar al taller los equipos que esa salida RECOGIÓ, fila a fila.
--   Antes una parada sin trabajo se ataba a todos los trabajos abiertos de su plan; después, una recogida anotada tarde
--   podía entrar por el cierre de otra salida (dictamen R13 sobre e7a5bf6); y, acreditado un trabajo, se movían todas sus
--   filas recogidas aunque fueran de OTRA recogida del mismo trabajo (dictamen R13 sobre c65e9d2). Ahora cuenta la
--   procedencia de CADA FILA: el evento `trabajo_recoger` que la recogió lleva su fecha, quién la hizo y las filas exactas
--   que movió (`datos.equipos`). Una salida trae una fila recogida solo si:
--     · tiene una parada de recogida no aplazada de su trabajo (con el trabajo o por su plan);
--     · la recogida que movió ESA fila es de su fecha y, si la salida tiene técnico, de ese técnico
--       (fn_recogida_fila_de_salida);
--     · ninguna OTRA salida (no anulada, en curso o ya cerrada) cumple lo mismo para esa fila.
--   Lo que no se acredita (otra recogida, otro día, otra salida, recogida sin detalle de filas o ambiguo) no se mueve:
--   queda RECOGIDO, escrito en el evento del cierre («sin_resolver» por trabajo y «filas_sin_resolver» por fila) y a la
--   vista para que el taller confirme la llegada.
-- P1-02. v_recogidos_sin_salida: filas recogidas (de camino) que ninguna salida en curso va a traer con procedencia
--   acreditada. tras_cierre: la recogida de esa fila es de una salida ya cerrada (llegó o se anotó después del cierre).
--   La vista repite la condición de procedencia en línea (no llama a la función interna) y, como es security_invoker,
--   respeta las reglas de lectura de eventos de quien la consulta; ante la duda, muestra el recogido (lado seguro).

-- ¿La recogida que movió esta fila es de esta salida? Un evento `trabajo_recoger` de su trabajo que la incluye en
-- `datos.equipos`, con la fecha de la salida y, si la salida tiene técnico, hecho por ese técnico. Interna (el cierre).
create function public.fn_recogida_fila_de_salida(p_salida_id bigint, p_fila_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.salidas s
      join public.trabajo_equipos te on te.id = p_fila_id
      join public.eventos e on e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos' and e.registro_id = te.trabajo_id::text
     where s.id = p_salida_id
       and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', p_fila_id))
       and (e.datos ->> 'fecha')::date = s.fecha
       and (s.tecnico_id is null or e.autor = s.tecnico_id))
$$;
revoke all on function public.fn_recogida_fila_de_salida(bigint, bigint) from public, anon, authenticated;

create or replace function public.fn_salida_cerrar(p_clave uuid, p_salida_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien   record;
  v_evento  public.eventos;
  v_salida  public.salidas;
  v_trabajos bigint[];   -- filas que trae esta salida (procedencia acreditada)
  v_dudosos  bigint[];
  v_filas_dudosas bigint[];
  v_n       integer;
  v_huella  text := md5(jsonb_build_array('salida_cerrar', p_salida_id)::text);
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Perfil sin permiso para cerrar una salida';
  end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('salida_cerrar|' || p_clave::text, 0));
  select * into v_evento from public.eventos where clave_operacion = p_clave;
  if found then
    if v_evento.tipo is distinct from 'salida_cerrar'
       or v_evento.registro_id is distinct from p_salida_id::text
       or v_evento.autor is distinct from v_quien.autor
       or v_evento.datos ->> 'peticion' is distinct from v_huella then
      raise exception 'La clave % ya se usó con otros datos', p_clave;
    end if;
    return coalesce((v_evento.datos ->> 'equipos')::integer, 0);
  end if;

  select * into v_salida from public.salidas where id = p_salida_id for update;
  if not found then raise exception 'La salida no existe'; end if;
  if v_salida.estado not in ('CONFIRMADA', 'EN_CURSO') then
    raise exception 'Solo se puede cerrar una salida confirmada (estado actual: %)', v_salida.estado;
  end if;

  with candidatas as (
    -- Filas recogidas de trabajos abiertos de taller que esta salida podría traer por sus paradas.
    select distinct te.id, te.trabajo_id
      from public.paradas p
      join public.trabajos t
        on t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
       and (t.id = p.trabajo_id or (p.trabajo_id is null and t.plan_id = p.plan_id))
      join public.trabajo_equipos te on te.trabajo_id = t.id and not te.anulado and te.situacion = 'RECOGIDO'
     where p.salida_id = p_salida_id and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA'
  ), acreditadas as (
    -- La recogida de ESA fila es de esta salida y de ninguna otra que también cubra su trabajo.
    select c.id, c.trabajo_id from candidatas c
     where public.fn_recogida_fila_de_salida(p_salida_id, c.id)
       and not exists (
         select 1 from public.paradas p2
           join public.salidas s2 on s2.id = p2.salida_id
           join public.trabajos t2 on t2.id = c.trabajo_id
          where p2.salida_id <> p_salida_id and s2.estado <> 'ANULADA'
            and p2.accion = 'RECOGIDA' and p2.confirmacion <> 'APLAZADA'
            and (p2.trabajo_id = c.trabajo_id or (p2.trabajo_id is null and p2.plan_id = t2.plan_id))
            and public.fn_recogida_fila_de_salida(s2.id, c.id))
  )
  select coalesce((select array_agg(id order by id) from acreditadas), '{}'),
         coalesce((select array_agg(distinct trabajo_id order by trabajo_id) from candidatas where id not in (select id from acreditadas)), '{}'),
         coalesce((select array_agg(id order by id) from candidatas where id not in (select id from acreditadas)), '{}')
    into v_trabajos, v_dudosos, v_filas_dudosas;

  with llegados as (
    update public.trabajo_equipos te
       set situacion = 'EN_TALLER', actualizado_por = v_quien.autor, actualizado_en = now()
     where te.id = any (v_trabajos) and not te.anulado and te.situacion = 'RECOGIDO'
     returning coalesce(te.cantidad, 1) as cantidad
  )
  select coalesce(sum(cantidad), 0)::integer into v_n from llegados;

  update public.salidas set estado = 'CERRADA' where id = p_salida_id;

  perform public.fn_evento_registrar(p_clave, 'salida_cerrar', 'salidas', p_salida_id::text,
    jsonb_build_object('salida_id', p_salida_id, 'equipos', v_n,
                       'trabajos', (select coalesce(jsonb_agg(distinct te.trabajo_id), '[]'::jsonb) from public.trabajo_equipos te where te.id = any (v_trabajos)),
                       'filas', to_jsonb(v_trabajos),
                       'sin_resolver', to_jsonb(v_dudosos), 'filas_sin_resolver', to_jsonb(v_filas_dudosas), 'peticion', v_huella),
    'OFICINA', v_quien.autor);
  return v_n;
end;
$$;
revoke all on function public.fn_salida_cerrar(uuid, bigint) from public, anon, authenticated;
grant execute on function public.fn_salida_cerrar(uuid, bigint) to authenticated;

-- P1-02. Equipos recogidos (de camino) de trabajos de taller abiertos que ninguna salida en curso va a traer.
-- tras_cierre: alguna salida ya CERRADA tenía su recogida (llegó, o se anotó, después del cierre).
create view public.v_recogidos_sin_salida with (security_invoker = true) as
select te.id as trabajo_equipo_id, te.trabajo_id, t.plan_id, te.cantidad,
       exists (
         select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
          where s.estado = 'CERRADA' and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA'
            and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id))
            and exists (select 1 from public.eventos e where e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos'
                          and e.registro_id = t.id::text and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', te.id))
                          and (e.datos ->> 'fecha')::date = s.fecha
                          and (s.tecnico_id is null or e.autor = s.tecnico_id))
       ) as tras_cierre
  from public.trabajo_equipos te
  join public.trabajos t on t.id = te.trabajo_id
 where not te.anulado and te.situacion = 'RECOGIDO'
   and t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
   -- Fuera solo si una salida en curso la va a traer con procedencia acreditada (su fecha y su técnico).
   and not exists (
     select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
      where s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO') and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA'
        and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id))
        and exists (select 1 from public.eventos e where e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos'
                      and e.registro_id = t.id::text and e.datos -> 'equipos' @> jsonb_build_array(jsonb_build_object('fila', te.id))
                      and (e.datos ->> 'fecha')::date = s.fecha
                      and (s.tecnico_id is null or e.autor = s.tecnico_id)));

comment on view public.v_recogidos_sin_salida is
  'Auditoría P1-02 (#359): recogidos de camino sin salida en curso que los traiga; el taller confirma la llegada.';
revoke all on public.v_recogidos_sin_salida from public, anon;
grant select on public.v_recogidos_sin_salida to authenticated;
