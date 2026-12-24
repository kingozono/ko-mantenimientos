-- Vuelta atrás de 20261224120000_tipos_servicio.sql.
--
-- SE NIEGA si algún plan tiene un tipo que no es uno de los cinco de siempre: la lista fija de antes no lo admite y no se cambia
-- ningún plan a escondidas. Antes hay que ponerles a esos planes uno de los cinco (o ninguno) en Datos → Planes.
--
-- Quita la tabla, su pantalla deja de poder guardar y la app vuelve sola a los cinco de siempre. Los tipos creados o cambiados se
-- guardan enteros en respaldo_vuelta_120000_tipos_servicio (con RLS y sin permisos para nadie de la app), una copia por cada vuelta;
-- además siguen en los eventos «tipo_servicio_guardar». Si se vuelve a aplicar la migración, nacen otra vez los cinco con sus textos
-- de siempre: lo demás se vuelve a poner a mano, mirando esa copia.
-- No toca ningún plan, trabajo ni evento: «Dónde se hace» se queda como esté y vuelve a cambiarse suelto, sin mirar el tipo.
-- Se ejecuta entera en una sola transacción (psql -1 -v ON_ERROR_STOP=1), para que al negarse no quede nada a medias.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261224120000.sql.

lock table public.planes, public.tipos_servicio in share row exclusive mode;
do $$
declare v_n int; v_tipos text;
begin
  select count(*), string_agg(distinct '«' || t.nombre || '»', ', ') into v_n, v_tipos
  from public.planes p join public.tipos_servicio t on t.codigo = p.modalidad_sat
  where p.modalidad_sat not in ('RUTA_CENTRO', 'RUTA_TALLER', 'MENSAJERIA', 'TALLER', 'REMOTO');
  if v_n > 0 then
    raise exception 'Hay % planes con tipos de servicio nuevos (%): cámbiales antes el tipo', v_n, v_tipos;
  end if;
end $$;

create table if not exists public.respaldo_vuelta_120000_tipos_servicio (
  datos         jsonb not null,
  respaldado_en timestamptz not null default clock_timestamp()
);
alter table public.respaldo_vuelta_120000_tipos_servicio enable row level security;
revoke all on public.respaldo_vuelta_120000_tipos_servicio from public, anon, authenticated;
insert into public.respaldo_vuelta_120000_tipos_servicio (datos) select to_jsonb(t) from public.tipos_servicio t;

drop trigger planes_tipo_servicio on public.planes;
drop function public.fn_plan_tipo_servicio();
drop function public.fn_tipo_servicio_guardar(uuid, jsonb, uuid, text);
drop view public.v_tipos_servicio;
alter table public.planes drop constraint planes_modalidad_sat_fkey;
drop index public.planes_modalidad_sat_idx;
drop table public.tipos_servicio;
drop function public.fn_tipo_servicio_normalizar(text, text);

alter table public.planes add constraint planes_modalidad_sat_valida
  check (modalidad_sat in ('RUTA_CENTRO', 'RUTA_TALLER', 'MENSAJERIA', 'TALLER', 'REMOTO'));
comment on column public.planes.modalidad_sat is
  'Tipo de SAT habitual del plan (#325): RUTA_CENTRO, RUTA_TALLER, MENSAJERIA, TALLER o REMOTO. Nulo = sin definir.';
