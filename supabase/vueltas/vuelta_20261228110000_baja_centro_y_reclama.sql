-- Vuelta atrás de 20261228110000_baja_centro_y_reclama.sql.
--
-- Los planes que se dieron de baja con su centro vuelven a estar marcados como activos, que es como estaban antes: siguen sin contar mientras
-- el centro siga de baja (baja heredada, #173, que no se ha tocado). Los que dio de baja una persona siguen de baja.
-- Las marcas «Reclama» ya quitadas NO vuelven solas: se ven en el historial del plan (`por` = TRABAJO) y se ponen a mano si hace falta.
-- Las notas sin precio pactado se dan de baja (no se borran) y ya no se admiten nuevas.
-- Ningún evento se borra. Ensayo: supabase/vueltas/ensayo_vuelta_20261228110000.sql.
drop trigger trabajos_cerrado_reclama on public.trabajos;
drop function public.fn_trabajo_cerrado_reclama();
drop function public.fn_plan_reclama_atender(bigint, uuid);
drop trigger centros_baja_planes on public.centros;
drop function public.fn_centro_baja_planes();
update public.planes set activo = true where baja_por_centro;
drop trigger planes_alta_quita_marca on public.planes;
drop function public.fn_plan_alta_quita_marca();
alter table public.planes drop constraint planes_baja_por_centro, drop column baja_por_centro;

update public.plan_precios set baja_en = now() where precio_centimos is null and baja_en is null;
alter table public.plan_precios drop constraint plan_precios_algo,
  add constraint plan_precios_precio_vigente check (precio_centimos is not null or baja_en is not null);   -- las de baja se conservan
do $$
declare
  v_def text := pg_get_functiondef('public.fn_plan_precios_guardar(uuid,jsonb,uuid,text)'::regprocedure);
  c record;
begin
  for c in select * from (values
    ('when v_precio is null and a.precio_centimos is not null then null else a.nota end;', 'else a.nota end;'),
    ('and v_nota is not distinct from a.nota then continue;', 'and (v_precio is null or v_nota is not distinct from a.nota) then continue;'),
    ('if v_precio is not null or v_nota is not null then', 'if v_precio is not null then')) z(antes, despues)
  loop
    if length(v_def) - length(replace(v_def, c.antes, '')) <> length(c.antes) then
      raise exception 'fn_plan_precios_guardar cambió: no se encuentra una sola vez «%»', c.antes;
    end if;
    v_def := replace(v_def, c.antes, c.despues);
  end loop;
  execute v_def;
end $$;
