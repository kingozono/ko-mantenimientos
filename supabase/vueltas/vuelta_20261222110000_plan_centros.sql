-- ---------------------------------------------------------------------------
-- Vuelta atrás de 20261222110000_plan_centros.sql (plan multicentro, fase 1, propuesta del 22/12/2026).
--
-- REHÚSA si algún plan cubre todavía algún centro adicional (fila vigente en plan_centros): antes se quitan con
-- «Quitar centro» (fn_plan_centro_quitar), que deja el motivo y el autor en `eventos`. Así la vuelta no hace desaparecer
-- en silencio una cobertura en uso.
-- Las coberturas ya dadas de baja SÍ se pierden de la tabla, pero siguen enteras en `eventos` (tipos `plan_centro_anadir`
-- y `plan_centro_quitar`, con plan, centro, fechas, nota, motivo y autor), y los eventos no se tocan.
-- La migración no redefinió ninguna función existente: no hay nada que restaurar. planes, plan_equipos, trabajos y
-- paradas no cambian.
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261222110000.sql.

do $$
declare v_n integer;
begin
  select count(*) into v_n from public.plan_centros where baja_en is null;
  if v_n > 0 then
    raise exception 'Hay % centro(s) adicional(es) vigente(s) en planes: quítalos antes con fn_plan_centro_quitar', v_n;
  end if;
end $$;

drop function public.fn_plan_centro_quitar(uuid, text, bigint, text, uuid, text);
drop function public.fn_plan_centro_anadir(uuid, text, bigint, text, uuid, text);
drop view public.v_plan_centros;
drop trigger plan_centros_coherente on public.plan_centros;
drop function public.fn_plan_centros_coherente();
drop table public.plan_centros;
