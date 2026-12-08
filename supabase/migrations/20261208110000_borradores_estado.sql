-- Estado del borrador de pedido por trabajo (#251), en una sola lectura para la lista.
-- Solo lectura: no cambia tablas, RLS ni permisos existentes. Devuelve, para los trabajos abiertos
-- al alcance de quien llama (la misma regla que fn_pedido_borrador_abrir), la revisión guardada
-- (0 = sin borrador guardado) y si el trabajo está en un fichero de pedidos vigente.
-- No devuelve líneas, referencias ni precios.
create function public.fn_pedido_borradores_estado()
returns table (trabajo_id bigint, revision integer, bloqueado boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_quien record;
begin
  select * into v_quien from public.fn_autor_rol(null);
  if v_quien.rol is null then
    raise exception 'Trabajo fuera de tu ámbito de pedidos';
  end if;
  return query
    select t.id,
           coalesce(b.revision, 0),
           exists (select 1 from public.pedidos_ficheros f
                   where t.id = any(f.trabajo_ids) and f.estado <> 'ANULADO')
    from public.trabajos t
    left join public.pedido_borradores b on b.trabajo_id = t.id
    where t.estado = 'ABIERTO'
      and (v_quien.rol <> 'tecnico' or t.tecnico_id is null or t.tecnico_id = v_quien.autor)
    order by t.id;
end;
$$;
revoke all on function public.fn_pedido_borradores_estado() from public, anon;
grant execute on function public.fn_pedido_borradores_estado() to authenticated;
