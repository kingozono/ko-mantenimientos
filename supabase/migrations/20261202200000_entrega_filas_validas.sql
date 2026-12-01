-- KO-MTO · Encargo #31 (revisión de #120) · Entrega: todas las filas pedidas tienen que poder entregarse.
-- Antes, si se pedían varias filas y alguna ya no estaba TERMINADO (por ejemplo, oficina la rectificó
-- después de que el técnico viera la lista sin cobertura), se entregaban las demás y se devolvía éxito.
-- Ahora, con el trabajo bloqueado, si alguna fila pedida no es una fila vigente y TERMINADO de ese
-- trabajo, no se entrega ninguna y se rechaza de forma explícita. Sin lista de filas (null) se mantiene:
-- se entregan todas las terminadas.
-- Repositorio público: sin datos.

create or replace function public.fn_trabajo_entregar(
  p_clave uuid, p_trabajo_id bigint, p_fecha date,
  p_filas bigint[] default null,          -- null = todas las filas terminadas del trabajo
  p_autor uuid default null, p_origen text default 'OFICINA'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   text;
  v_n      integer;
  v_filas  bigint[];
  v_malas  bigint[];
begin
  v_prev := public.fn_evento_existente(p_clave);
  if v_prev is not null then
    return v_prev::integer;
  end if;
  perform public.fn_trabajo_abierto(p_trabajo_id);   -- bloquea el trabajo

  if p_filas is not null then
    select array_agg(distinct f order by f) into v_filas from unnest(p_filas) f where f is not null;
    if v_filas is null then
      raise exception 'No hay equipos terminados que entregar';
    end if;
    perform 1 from public.trabajo_equipos te where te.id = any (v_filas) for update;
    select array_agg(f order by f) into v_malas
    from unnest(v_filas) f
    where not exists (select 1 from public.trabajo_equipos te
                      where te.id = f and te.trabajo_id = p_trabajo_id
                        and not te.anulado and te.situacion = 'TERMINADO');
    if v_malas is not null then
      raise exception 'Algún equipo ya no se puede entregar (ha cambiado desde que se anotó): %',
        array_to_string(v_malas, ', ');
      -- Código por defecto (P0001 → HTTP 400): la cola del móvil lo trata como RECHAZO visible.
      -- No se usa 40001, que la API traduce a 409 y la cola tomaría por «ya registrado».
    end if;
  end if;

  if exists (select 1 from public.trabajo_equipos te
             where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
               and (v_filas is null or te.id = any (v_filas)) and te.terminado_en > p_fecha) then
    raise exception 'No se puede entregar antes de terminar';
  end if;

  update public.trabajo_equipos te
     set situacion = 'ENTREGADO', entregado_en = p_fecha, actualizado_por = p_autor, actualizado_en = now()
   where te.trabajo_id = p_trabajo_id and not te.anulado and te.situacion = 'TERMINADO'
     and (v_filas is null or te.id = any (v_filas));
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'No hay equipos terminados que entregar';
  end if;

  perform public.fn_evento_registrar(
    p_clave, 'trabajo_entregar', 'trabajos', v_n::text,
    jsonb_build_object('trabajo_id', p_trabajo_id, 'fecha', p_fecha, 'filas', v_n), p_origen, p_autor);
  return v_n;
end $$;

revoke all on function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text) from public, anon;
grant execute on function public.fn_trabajo_entregar(uuid, bigint, date, bigint[], uuid, text) to authenticated;
