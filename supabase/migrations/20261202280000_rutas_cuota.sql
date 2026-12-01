-- KO-MTO · Encargo #47 · Rutas con Google: cuota mensual.
-- Ordenar paradas (optimizeWaypointOrder) se factura en Google como «Compute Routes Pro», con 5.000
-- consultas gratis al mes (las 10.000 son de las consultas básicas, sin ordenar). La función del servidor
-- `ruta-optimizar` pide permiso aquí antes de cada consulta: si el mes ya llegó al tope, no llama a
-- Google y la pantalla ofrece el orden manual con enlace a Maps. Tope por defecto: 4.900 (decisión de administración del 01/12/2026).
-- Oficina y administración leen el contador; solo el servidor lo sube. Repositorio público: sin datos.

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

-- Revisión Codex (P1): el contador solo lo sube la función del servidor `ruta-optimizar`, después de
-- comprobar el rol y justo antes de llamar a Google. Ninguna sesión (ni oficina) puede consumir cuota
-- directamente: la función solo la ejecuta service_role. El tope (4.900) está fijo aquí, no se pasa.
create function public.fn_ruta_cuota_consumir()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_tope constant integer := 4900;   -- decisión de administración del 01/12/2026 (gratis: 5.000)
  v_mes  date := date_trunc('month', (now() at time zone 'Europe/Madrid'))::date;
  v_n    integer;
begin
  insert into public.rutas_consultas as r (mes, consultas) values (v_mes, 1)
  on conflict (mes) do update set consultas = r.consultas + 1, actualizado = now()
    where r.consultas < c_tope
  returning r.consultas into v_n;
  return v_n is not null;    -- sin fila devuelta: el mes ya estaba en el tope
end;
$$;
comment on function public.fn_ruta_cuota_consumir() is
  'Suma una consulta a Google del mes si no se ha llegado a 4.900 (#47). Solo service_role (función ruta-optimizar).';
revoke all on function public.fn_ruta_cuota_consumir() from public, anon, authenticated;
grant execute on function public.fn_ruta_cuota_consumir() to service_role;
