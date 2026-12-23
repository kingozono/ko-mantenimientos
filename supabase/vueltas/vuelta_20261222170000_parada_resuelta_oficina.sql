-- Vuelta atrás de 20261222170000_parada_resuelta_oficina.sql (parada resuelta sola, 22/12/2026).
--
-- Quita los disparadores, las funciones, la restricción, el índice y las tres columnas `resuelta_*` de `paradas`.
--
-- QUÉ SE CONSERVA. No se pierde nada que no esté ya en otro sitio:
--   · Las paradas que quedaron NO_HACE_FALTA siguen CANCELADAS con su motivo («Ya no hace falta: el trabajo T-nnnnn se
--     cerró/anuló»), su fecha y su autor (`cancelada_*`, columnas anteriores a esta migración). No se reactivan: una visita
--     cancelada no se reactiva (`paradas_cancelada_fija`).
--   · Quién y cuándo resolvió cada parada, y cómo (HECHA o NO_HACE_FALTA), sigue en `eventos` (tipo «parada_resuelta», uno
--     por parada) y la petición del móvil en «parada_quitar_de_ruta». Los eventos no se tocan.
-- Lo que se pierde es solo la marca HECHA en la propia parada: vuelve a verse como antes de la migración.

drop trigger paradas_resolver_al_enlazar on public.paradas;
drop trigger trabajo_equipos_resolver_paradas on public.trabajo_equipos;
drop trigger trabajos_resolver_paradas on public.trabajos;
drop trigger paradas_resuelta_fija on public.paradas;
drop function public.fn_parada_quitar_de_ruta(uuid, bigint);
drop function public.fn_paradas_resolver_al_enlazar();
drop function public.fn_trabajo_equipos_resolver_paradas();
drop function public.fn_trabajos_resolver_paradas();
drop function public.fn_paradas_resolver(bigint, bigint, uuid, boolean);
drop function public.fn_parada_resuelta_fija();
drop index public.paradas_resuelta_por_idx;
alter table public.paradas
  drop constraint paradas_resuelta_coherente,
  drop column resuelta_como,
  drop column resuelta_por,
  drop column resuelta_en;
