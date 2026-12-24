-- SAT-KO · Avisar y confirmar visitas, fase 1 (encargo de administración del 23/12/2026). Repositorio público: sin datos.
--
-- QUÉ HACE, EN LLANO
--   La oficina avisa al cliente de una visita por teléfono, WhatsApp o correo y lo anota. La base NO envía nada y la app
--   tampoco: la persona abre WhatsApp o su correo, envía, y solo entonces lo anota.
--
--   avisos_visita      cada aviso dado: de qué visita, por qué medio, a qué teléfono o correo, qué fecha y hora se anunciaron,
--                      quién y cuándo. Una visita puede tener varios. No guarda el texto del mensaje.
--   v_avisos_visita    por visita: si está avisada de la fecha y hora que tiene AHORA, si hay que avisar de un cambio, y el
--                      historial (también el de la visita aplazada de la que viene). Solo la ven oficina y administración.
--   fn_visita_avisar   anota un aviso: administración y oficina. El técnico no.
--
-- LAS REGLAS
--   · AVISO y RESPUESTA son dos datos. La respuesta sigue siendo paradas.confirmacion, como hasta hoy. Avisar NO confirma;
--     la única excepción es una llamada en la que el cliente contesta y confirma (p_confirma, solo con TELEFONO), y se dice
--     expresamente. Solo vale si la visita sigue en la fecha y hora de las que se ha hablado.
--   · Si la visita cambia de fecha u hora, se aplaza o se cancela después de avisar, la vista da CAMBIO: hay que avisar otra vez.
--     No hay disparadores ni marcas que mantener: se comparan la fecha y la hora anunciadas con las de ahora.
--   · Un aviso no cambia la visita, el trabajo, los equipos, los pedidos ni los vencimientos.
--   · Queda evento `visita_avisar` SIN el teléfono ni el correo (dice medio, fecha y visita).
--   · Reintento con la misma clave: no repite nada. Misma clave con otros datos: se rechaza.
-- Integrar NO aplica nada: aplicarla requiere el «aprobado» expreso de administración.
-- Vuelta atrás: supabase/vueltas/vuelta_20261223200000_avisar_visitas.sql (ensayo: ensayo_vuelta_20261223200000.sql).

-- 1. Tabla --------------------------------------------------------------------------------------------------------------

create table public.avisos_visita (
  id               bigint generated always as identity primary key,
  parada_id        bigint not null references public.paradas (id),
  medio            text not null check (medio in ('TELEFONO', 'WHATSAPP', 'CORREO')),
  -- VISITA: se anuncia la visita. CAMBIO: se anuncia que cambia de fecha u hora. APLAZAMIENTO: que se aplaza, aún sin
  -- fecha. CANCELACION: que no se hará.
  tipo             text not null check (tipo in ('VISITA', 'CAMBIO', 'APLAZAMIENTO', 'CANCELACION')),
  destinatario     text not null check (length(btrim(destinatario)) between 3 and 254),
  fecha_anunciada  date not null,
  hora_anunciada   time,
  avisado_por      uuid not null references public.usuarios (id),
  avisado_en       timestamptz not null default now()
);
create index avisos_visita_parada_id_idx on public.avisos_visita (parada_id);
create index avisos_visita_avisado_por_idx on public.avisos_visita (avisado_por);
comment on table public.avisos_visita is
  'Avisos dados al cliente de una visita (parada). Los anota la oficina después de avisar: la app no envía nada. Se escribe solo con fn_visita_avisar.';
comment on column public.avisos_visita.fecha_anunciada is
  'Fecha de la visita que se dijo al cliente. En APLAZAMIENTO y CANCELACION, la de la visita que ya no se hace ese día.';
comment on column public.avisos_visita.hora_anunciada is 'Hora que se dijo al cliente; nula si la visita no tenía hora.';

alter table public.avisos_visita enable row level security;
create policy oficina_lee on public.avisos_visita for select to authenticated using ((select public.fn_es_oficina()));
revoke all on public.avisos_visita from public, anon, authenticated;
grant select on public.avisos_visita to authenticated;

-- 2. Situación del aviso de cada visita -----------------------------------------------------------------------------------
-- estado   SIN_AVISAR · AVISADA (de la fecha y hora de ahora, o de que se aplaza o cancela) · CAMBIO (hay que avisar) ·
--          EN_LA_NUEVA (aplazada con visita nueva: lo que haya que avisar lo lleva la nueva).
-- cambio   con CAMBIO: FECHA (otra fecha u hora), APLAZADA (sin fecha nueva) o CANCELADA.
-- avisos   historial de la visita y de las que se aplazaron hasta llegar a ella: primero los suyos, del último al primero.
create view public.v_avisos_visita
with (security_invoker = true) as
select p.id as parada_id,
       case when u.tipo is null and p.confirmacion = 'APLAZADA' and x.con_nueva then 'EN_LA_NUEVA'
            when u.tipo is null then 'SIN_AVISAR'
            when x.cancelada then case u.tipo when 'CANCELACION' then 'AVISADA' when 'APLAZAMIENTO' then 'SIN_AVISAR' else 'CAMBIO' end
            when p.confirmacion = 'APLAZADA' then
              case when x.con_nueva then 'EN_LA_NUEVA' when u.tipo = 'APLAZAMIENTO' then 'AVISADA' else 'CAMBIO' end
            when u.tipo in ('APLAZAMIENTO', 'CANCELACION') then 'SIN_AVISAR'
            when u.fecha_anunciada = s.fecha and u.hora_anunciada is not distinct from p.cita_hora then 'AVISADA'
            else 'CAMBIO' end as estado,
       case when u.tipo is null then null
            when x.cancelada then case when u.tipo in ('VISITA', 'CAMBIO') then 'CANCELADA' end
            when p.confirmacion = 'APLAZADA' then case when not x.con_nueva and u.tipo <> 'APLAZAMIENTO' then 'APLAZADA' end
            when u.tipo in ('VISITA', 'CAMBIO')
                 and (u.fecha_anunciada <> s.fecha or u.hora_anunciada is distinct from p.cita_hora) then 'FECHA'
       end as cambio,
       coalesce(h.avisos, '[]'::jsonb) as avisos
from public.paradas p
join public.salidas s on s.id = p.salida_id
cross join lateral (
  select p.cancelada_en is not null or s.estado = 'ANULADA' as cancelada,
         exists (select 1 from public.paradas n where n.parada_origen_id = p.id) as con_nueva
) x
left join lateral (
  -- La visita y las aplazadas de las que viene (el tope solo evita dar vueltas si hubiera un enlace circular).
  with recursive cadena (id, origen, paso) as (
    select p.id, p.parada_origen_id, 0
    union all
    select o.id, o.parada_origen_id, c.paso + 1 from cadena c join public.paradas o on o.id = c.origen where c.paso < 50
  )
  select jsonb_agg(jsonb_build_object('id', a.id, 'parada_id', a.parada_id, 'medio', a.medio, 'tipo', a.tipo,
                                      'destinatario', a.destinatario, 'fecha', a.fecha_anunciada,
                                      'hora', to_char(a.hora_anunciada, 'HH24:MI'), 'autor', us.nombre,
                                      'avisado_en', a.avisado_en) order by c.paso, a.id desc) as avisos,
         (array_agg(a.id order by c.paso, a.id desc))[1] as ultimo_id
    from cadena c
    join public.avisos_visita a on a.parada_id = c.id
    left join public.usuarios us on us.id = a.avisado_por
) h on true
left join public.avisos_visita u on u.id = h.ultimo_id
where (select public.fn_es_oficina());
comment on view public.v_avisos_visita is
  'Por visita: si está avisada de su fecha y hora de ahora o hay que avisar de un cambio, y el historial. Solo oficina y administración.';
revoke all on public.v_avisos_visita from public, anon, authenticated;
grant select on public.v_avisos_visita to authenticated;

-- 3. Anotar un aviso ------------------------------------------------------------------------------------------------------
-- p_fecha y p_hora: lo que se dijo al cliente (lo que ponía el mensaje), no lo que tenga la visita al guardar: si alguien la
-- cambió mientras tanto, el aviso queda con lo que se anunció y la vista dice que hay que avisar del cambio.
create function public.fn_visita_avisar(
  p_clave uuid, p_parada_id bigint, p_medio text, p_tipo text, p_destinatario text, p_fecha date, p_hora time default null,
  p_confirma boolean default false, p_autor uuid default null, p_origen text default 'OFICINA'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien   record;
  v_prev    text;
  v_dest    text := btrim(coalesce(p_destinatario, ''));
  v_conf    boolean := coalesce(p_confirma, false);
  v_huella  text;
  v_parada  public.paradas;
  v_salida  public.salidas;
  v_cancelada boolean;
  v_id      bigint;
begin
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  -- Reintentos simultáneos con la misma clave: de uno en uno (como 20261215130000_cerrojo_por_clave.sql).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sat-ko:' || p_clave::text, 0));

  select * into v_quien from public.fn_autor_rol(p_autor);
  if v_quien.rol is null or v_quien.rol not in ('administracion', 'oficina') then
    raise exception 'Solo oficina y administración anotan los avisos de las visitas';
  end if;

  v_huella := md5(jsonb_build_array('visita_avisar', p_parada_id, p_medio, p_tipo, v_dest, p_fecha, p_hora, v_conf)::text);
  v_prev := public.fn_dato_reintento(p_clave, 'visita_avisar', v_huella);
  if v_prev is not null then return v_prev::bigint; end if;

  if p_medio is null or p_medio not in ('TELEFONO', 'WHATSAPP', 'CORREO') then raise exception 'Medio del aviso desconocido'; end if;
  if p_tipo is null or p_tipo not in ('VISITA', 'CAMBIO', 'APLAZAMIENTO', 'CANCELACION') then raise exception 'Tipo de aviso desconocido'; end if;
  if length(v_dest) not between 3 and 254 then raise exception 'Falta el teléfono o el correo al que se ha avisado'; end if;
  if p_fecha is null then raise exception 'Falta la fecha anunciada'; end if;
  if v_conf and (p_medio <> 'TELEFONO' or p_tipo not in ('VISITA', 'CAMBIO')) then
    raise exception 'Avisar no confirma la visita: solo se confirma a la vez en una llamada contestada';
  end if;

  select * into v_parada from public.paradas where id = p_parada_id for update;
  if not found then raise exception 'La visita no existe'; end if;
  select * into v_salida from public.salidas where id = v_parada.salida_id for share;
  v_cancelada := v_parada.cancelada_en is not null or v_salida.estado = 'ANULADA';

  if p_tipo = 'CANCELACION' and not v_cancelada then raise exception 'La visita no está cancelada: vuelve a cargar la pantalla'; end if;
  if p_tipo = 'APLAZAMIENTO' and v_parada.confirmacion <> 'APLAZADA' then
    raise exception 'La visita no está aplazada: vuelve a cargar la pantalla';
  end if;
  if p_tipo in ('VISITA', 'CAMBIO') and (v_salida.estado = 'CERRADA' or v_parada.resuelta_como = 'HECHA') then
    raise exception 'La visita ya está hecha o su salida está cerrada: no hay nada que avisar';
  end if;

  if v_conf then
    if v_cancelada or v_parada.confirmacion = 'APLAZADA' then
      raise exception 'La visita se ha aplazado o cancelado: vuelve a cargar la pantalla';
    end if;
    if v_salida.fecha <> p_fecha or v_parada.cita_hora is distinct from p_hora then
      raise exception 'La visita ha cambiado de fecha u hora mientras llamabas: vuelve a cargar la pantalla';
    end if;
    update public.paradas set confirmacion = 'CONFIRMADA' where id = v_parada.id and confirmacion <> 'CONFIRMADA';
  end if;

  insert into public.avisos_visita (parada_id, medio, tipo, destinatario, fecha_anunciada, hora_anunciada, avisado_por)
  values (v_parada.id, p_medio, p_tipo, v_dest, p_fecha, p_hora, v_quien.autor)
  returning id into v_id;

  perform public.fn_evento_registrar(
    p_clave, 'visita_avisar', 'avisos_visita', v_id::text,
    jsonb_build_object('parada_id', v_parada.id, 'salida_id', v_parada.salida_id, 'plan_id', v_parada.plan_id,
                       'trabajo_id', v_parada.trabajo_id, 'medio', p_medio, 'tipo', p_tipo, 'fecha', p_fecha,
                       'hora', to_char(p_hora, 'HH24:MI'), 'confirma', v_conf, 'confirmacion_anterior', v_parada.confirmacion,
                       'peticion', v_huella),
    case when p_origen = 'MOVIL' then 'MOVIL' else 'OFICINA' end, v_quien.autor);
  return v_id;
end $$;
comment on function public.fn_visita_avisar(uuid, bigint, text, text, text, date, time, boolean, uuid, text) is
  'Anota que se ha avisado al cliente de una visita (administración y oficina). No envía nada ni confirma, salvo una llamada contestada con p_confirma.';
revoke all on function public.fn_visita_avisar(uuid, bigint, text, text, text, date, time, boolean, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_visita_avisar(uuid, bigint, text, text, text, date, time, boolean, uuid, text) to authenticated;
