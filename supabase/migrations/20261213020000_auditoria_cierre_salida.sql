-- KO-MTO · Auditoría 13/12, encargo #359 (P0-05 y P1-02). Repositorio público: sin datos.
--
-- P0-05. Cerrar una salida solo hace llegar al taller los equipos que esa salida RECOGIÓ.
--   Antes una parada sin trabajo se ataba a todos los trabajos abiertos de su plan y, aun acotándolo, una recogida
--   anotada tarde (de una salida ya cerrada) podía entrar en el taller por el cierre de otra salida posterior del mismo
--   plan (dictamen R13 sobre e7a5bf6). Ahora cuenta la PROCEDENCIA de la recogida: su evento `trabajo_recoger` trae la
--   fecha en que se hizo y quién la hizo. Una salida trae un trabajo recogido solo si:
--     · tiene una parada de recogida no aplazada de ese trabajo (con el trabajo o por su plan);
--     · alguna recogida de ese trabajo es de su fecha y, si la salida tiene técnico, de ese técnico (fn_recogida_de_salida);
--     · ninguna OTRA salida (no anulada, en curso o ya cerrada) cumple lo mismo (si dos podrían ser, no se decide).
--   Lo que no se acredita (recogida de otro día, de otra salida, sin evento de recogida, o ambigua) no se mueve: queda
--   RECOGIDO, escrito en «sin_resolver» del evento y a la vista para que el taller confirme la llegada.
-- P1-02. v_recogidos_sin_salida: recogidos (de camino) que ninguna salida en curso va a traer con procedencia
--   acreditada. tras_cierre: su recogida es de una salida ya cerrada (llegó o se anotó después del cierre).
--   La vista repite la condición de procedencia en línea (no llama a la función interna) y, como es security_invoker,
--   respeta las reglas de lectura de eventos de quien la consulta; ante la duda, muestra el recogido (lado seguro).

-- ¿Esta recogida (del trabajo) es de esta salida? Fecha de la recogida = fecha de la salida y, si la salida tiene
-- técnico, la hizo ese técnico. Interna: la usan el cierre y la vista.
create function public.fn_recogida_de_salida(p_salida_id bigint, p_trabajo_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.salidas s
      join public.eventos e on e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos' and e.registro_id = p_trabajo_id::text
     where s.id = p_salida_id
       and (e.datos ->> 'fecha')::date = s.fecha
       and (s.tecnico_id is null or e.autor = s.tecnico_id))
$$;
revoke all on function public.fn_recogida_de_salida(bigint, bigint) from public, anon, authenticated;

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

  with candidatos as (
    -- Trabajos abiertos de taller con equipos recogidos que esta salida podría traer por sus paradas.
    select distinct t.id
      from public.paradas p
      join public.trabajos t
        on t.estado = 'ABIERTO' and t.donde_se_hace = 'TALLER'
       and (t.id = p.trabajo_id or (p.trabajo_id is null and t.plan_id = p.plan_id))
     where p.salida_id = p_salida_id and p.accion = 'RECOGIDA' and p.confirmacion <> 'APLAZADA'
       and exists (select 1 from public.trabajo_equipos te where te.trabajo_id = t.id and not te.anulado and te.situacion = 'RECOGIDO')
  ), acreditados as (
    -- Su recogida es de esta salida y de ninguna otra que también la cubra.
    select c.id from candidatos c
     where public.fn_recogida_de_salida(p_salida_id, c.id)
       and not exists (
         select 1 from public.paradas p2
           join public.salidas s2 on s2.id = p2.salida_id
           join public.trabajos t2 on t2.id = c.id
          where p2.salida_id <> p_salida_id and s2.estado <> 'ANULADA'
            and p2.accion = 'RECOGIDA' and p2.confirmacion <> 'APLAZADA'
            and (p2.trabajo_id = c.id or (p2.trabajo_id is null and p2.plan_id = t2.plan_id))
            and public.fn_recogida_de_salida(s2.id, c.id))
  )
  select coalesce((select array_agg(id order by id) from acreditados), '{}'),
         coalesce((select array_agg(id order by id) from candidatos where id not in (select id from acreditados)), '{}')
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
            and exists (select 1 from public.eventos e where e.tipo = 'trabajo_recoger' and e.tabla = 'trabajos'
                          and e.registro_id = t.id::text and (e.datos ->> 'fecha')::date = s.fecha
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
                      and e.registro_id = t.id::text and (e.datos ->> 'fecha')::date = s.fecha
                      and (s.tecnico_id is null or e.autor = s.tecnico_id)));

comment on view public.v_recogidos_sin_salida is
  'Auditoría P1-02 (#359): recogidos de camino sin salida en curso que los traiga; el taller confirma la llegada.';
revoke all on public.v_recogidos_sin_salida from public, anon;
grant select on public.v_recogidos_sin_salida to authenticated;
