-- KO-MTO · #118 (revisión de #130) · Qué ficheros de pedidos se pueden importar en el ERP.
-- La regla vive en la base de datos (no en la pantalla): un fichero es importable si
--   · está GENERADO (ni retirado ni ya importado),
--   · no tiene avisos de cambios (v_pedidos_afectados), y
--   · ningún fichero posterior GENERADO o IMPORTADO_LIDER lleva alguno de sus trabajos
--     (posterior = generado más tarde o, a la misma hora, con número mayor).
-- Si no lo es, motivo dice por qué y, si está sustituido, por qué fichero.
-- security_invoker: cada perfil ve los ficheros que ya puede ver. Solo lectura.
-- Repositorio público: sin datos.

create view public.v_pedidos_ficheros_importables
with (security_invoker = true) as
select
  f.id              as fichero_id,
  f.nombre_fichero,
  f.estado,
  f.generado_en,
  f.trabajo_ids,
  s.id              as sustituido_por_id,
  s.nombre_fichero  as sustituido_por,
  (f.estado = 'GENERADO' and s.id is null and not a.hay_avisos) as importable,
  case
    when f.estado = 'ANULADO'         then 'RETIRADO'
    when f.estado = 'IMPORTADO_LIDER' then 'YA_IMPORTADO'
    when s.id is not null             then 'SUSTITUIDO'
    when a.hay_avisos                 then 'CON_AVISOS'
  end               as motivo
from public.pedidos_ficheros f
left join lateral (
  -- El primer fichero posterior vigente que lleva alguno de sus trabajos
  select f2.id, f2.nombre_fichero
  from public.pedidos_ficheros f2
  where f2.id <> f.id
    and f2.estado in ('GENERADO', 'IMPORTADO_LIDER')
    and f2.trabajo_ids && f.trabajo_ids
    and (f2.generado_en > f.generado_en or (f2.generado_en = f.generado_en and f2.id > f.id))
  order by f2.generado_en, f2.id
  limit 1
) s on true
cross join lateral (
  select exists (select 1 from public.v_pedidos_afectados v where v.fichero_id = f.id) as hay_avisos
) a;

comment on view public.v_pedidos_ficheros_importables is
  'Ficheros de pedidos y si se pueden importar en el ERP (#118): GENERADO, sin avisos y sin un fichero posterior vigente con alguno de sus trabajos. motivo explica por qué no.';
revoke all on public.v_pedidos_ficheros_importables from public, anon;
grant select on public.v_pedidos_ficheros_importables to authenticated;
