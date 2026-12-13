-- KO-MTO · Auditoría 13/12, encargo #359 (P0-05 y P1-02). Repositorio público: sin datos.
--
-- P0-05. Cerrar una salida solo hace llegar al taller los equipos de SUS recogidas. Antes, una parada sin
-- trabajo asignado se ataba a TODOS los trabajos abiertos de su plan, y cerrar esa salida movía también los
-- equipos de otro trabajo que estaba vinculado a otra salida aún en curso (p. ej. mantenimiento y reparación
-- del mismo plan en dos salidas). Ahora:
--   - parada con trabajo: llega ese trabajo (igual que antes);
--   - parada sin trabajo: llega el trabajo abierto de taller de su plan solo si es el ÚNICO posible: ni es ya de
--     una parada de esta salida, ni lo reclama otra salida en curso (PREPARADA, CONFIRMADA o EN_CURSO) con una
--     recogida no aplazada. Con varios posibles (p. ej. mantenimiento y reparación del mismo plan) no se sabe cuál
--     se recogió: no se mueve ninguno. Lo que no se mueve queda como estaba (RECOGIDO), escrito en «sin_resolver» del
--     evento y a la vista en el taller para confirmar la llegada.
-- P1-02. Lo recogido que no tiene ninguna salida en curso que lo vaya a traer (por ejemplo, una recogida que
-- llegó después de cerrar la salida) se ve en la vista v_recogidos_sin_salida, para que el taller confirme
-- la llegada física con «Recibir en taller» (operación existente). Nada se mueve solo.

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
  v_trabajos bigint[];
  v_dudosos  bigint[];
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

  with directos as (
    -- Paradas de esta salida con su trabajo: ese trabajo, sin duda.
    select distinct t.id
      from public.paradas p
      join public.trabajos t on t.id = p.trabajo_id and t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
     where p.salida_id = p_salida_id and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA'
  ), reclamados as (
    -- Trabajos que reclama otra salida en curso con una recogida no aplazada (por el trabajo o por el plan).
    select distinct t.id
      from public.paradas p
      join public.salidas s on s.id = p.salida_id
      join public.trabajos t
        on t.id = p.trabajo_id or (p.trabajo_id is null and t.plan_id = p.plan_id)
     where p.salida_id <> p_salida_id and s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO')
       and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA'
  ), por_plan as (
    -- Paradas de esta salida sin trabajo: los trabajos abiertos de taller de su plan que no son ya de esta salida.
    select distinct p.plan_id, t.id
      from public.paradas p
      join public.trabajos t on t.plan_id = p.plan_id and t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
     where p.salida_id = p_salida_id and p.trabajo_id is null and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA'
       and t.id not in (select id from directos)
  ), libres as (
    select pp.plan_id, pp.id from por_plan pp where pp.id not in (select id from reclamados)
  ), unicos as (
    -- Solo si en ese plan queda UN trabajo posible; con varios, no se sabe cuál se recogió: no se mueve ninguno.
    select min(l.id) as id from libres l group by l.plan_id having count(*) = 1
  )
  select coalesce((select array_agg(x.id order by x.id) from (select id from directos union select id from unicos) x), '{}'),
         coalesce((select array_agg(pp.id order by pp.id) from por_plan pp where pp.id not in (select id from unicos)), '{}')
    into v_trabajos, v_dudosos;

  with llegados as (
    update public.trabajo_equipos te
       set situacion = 'EN_TALLER', actualizado_por = v_quien.autor, actualizado_en = now()
     where te.trabajo_id = any (v_trabajos) and not te.anulado and te.situacion = 'RECOGIDO'
     returning coalesce(te.cantidad, 1) as cantidad
  )
  select coalesce(sum(cantidad), 0)::integer into v_n from llegados;

  update public.salidas set estado = 'CERRADA' where id = p_salida_id;

  perform public.fn_evento_registrar(p_clave, 'salida_cerrar', 'salidas', p_salida_id::text,
    jsonb_build_object('salida_id', p_salida_id, 'equipos', v_n, 'trabajos', to_jsonb(v_trabajos),
                       'sin_resolver', to_jsonb(v_dudosos), 'peticion', v_huella),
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
       ) as tras_cierre
  from public.trabajo_equipos te
  join public.trabajos t on t.id = te.trabajo_id
 where not te.anulado and te.situacion = 'RECOGIDO'
   and t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
   and not exists (
     select 1 from public.paradas p join public.salidas s on s.id = p.salida_id
      where s.estado in ('PREPARADA', 'CONFIRMADA', 'EN_CURSO') and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA'
        and (p.trabajo_id = t.id or (p.trabajo_id is null and p.plan_id = t.plan_id)));

comment on view public.v_recogidos_sin_salida is
  'Auditoría P1-02 (#359): recogidos de camino sin salida en curso que los traiga; el taller confirma la llegada.';
revoke all on public.v_recogidos_sin_salida from public, anon;
grant select on public.v_recogidos_sin_salida to authenticated;
