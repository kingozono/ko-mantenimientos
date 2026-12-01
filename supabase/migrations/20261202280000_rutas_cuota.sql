-- KO-MTO · Encargo #47 · Rutas con Google: cuota mensual.
-- Ordenar paradas (optimizeWaypointOrder) se factura en Google como «Compute Routes Pro», con 5.000
-- consultas gratis al mes (las 10.000 son de las consultas básicas, sin ordenar). La función del servidor
-- `ruta-optimizar` pide permiso aquí antes de cada consulta: si el mes ya llegó al tope, no llama a
-- Google y la pantalla ofrece el orden manual con enlace a Maps. Tope por defecto: 4.900 (decisión de administración del 01/12/2026).
-- Solo oficina y administración. Repositorio público: sin datos.

create table public.rutas_consultas (
  mes         date primary key check (mes = date_trunc('month', mes)::date),
  consultas   integer not null default 0 check (consultas >= 0),
  actualizado timestamptz not null default now()
);
comment on table public.rutas_consultas is 'Consultas a Google para ordenar rutas, por mes (#47). Solo se escribe con fn_ruta_cuota_consumir.';
alter table public.rutas_consultas enable row level security;
revoke all on public.rutas_consultas from anon, authenticated;
grant select on public.rutas_consultas to authenticated;
create policy oficina_lee on public.rutas_consultas for select to authenticated
  using ((select public.fn_es_oficina()));

create function public.fn_ruta_cuota_consumir(p_tope integer default 4900)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mes date := date_trunc('month', (now() at time zone 'Europe/Madrid'))::date;
  v_n   integer;
begin
  if not public.fn_es_oficina() then
    raise exception 'Solo oficina y administración piden rutas';
  end if;
  if p_tope is null or p_tope < 0 or p_tope > 5000 then
    raise exception 'Tope de consultas no válido (0 a 5.000)';
  end if;
  if p_tope = 0 then
    return false;
  end if;
  insert into public.rutas_consultas as r (mes, consultas) values (v_mes, 1)
  on conflict (mes) do update set consultas = r.consultas + 1, actualizado = now()
    where r.consultas < p_tope
  returning r.consultas into v_n;
  return v_n is not null;    -- sin fila devuelta: el mes ya estaba en el tope
end;
$$;
revoke all on function public.fn_ruta_cuota_consumir(integer) from public, anon;
grant execute on function public.fn_ruta_cuota_consumir(integer) to authenticated;
