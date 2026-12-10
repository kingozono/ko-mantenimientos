-- Pegatina del taller para equipos sin número de serie legible (#282, decisión de administración 10/12/2026:
-- opción A, pegatinas preimpresas de 5 cifras; la app sabe que es pegatina porque el técnico marca la casilla).
-- Se guarda en numero_serie con el prefijo «KO-» (KO-00001): así no se confunde con un número de fábrica y la
-- identidad de siempre (modelo + número de serie normalizado) sigue funcionando sin tocar sus funciones.
-- Reglas:
--  · un número de serie que empieza por «KO» tiene que ser exactamente KO- y 5 cifras;
--  · una pegatina es ÚNICA entre todos los equipos, de cualquier modelo y también los de baja (no se reutiliza).
-- No cambia datos existentes ni permisos. Repositorio público: sin datos.

alter table public.equipos
  add constraint equipos_pegatina_formato
  check (numero_serie is null or upper(btrim(numero_serie)) !~ '^KO' or numero_serie ~ '^KO-[0-9]{5}$');

create unique index equipos_pegatina_unica on public.equipos (numero_serie)
  where numero_serie ~ '^KO-[0-9]{5}$';

-- Aviso claro antes del índice: qué equipo ya lleva esa pegatina.
create function public.fn_equipo_pegatina_unica()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_otro bigint;
begin
  if new.numero_serie ~ '^KO-[0-9]{5}$' and (tg_op = 'INSERT' or new.numero_serie is distinct from old.numero_serie) then
    select e.id into v_otro from public.equipos e where e.numero_serie = new.numero_serie and e.id <> new.id limit 1;
    if v_otro is not null then
      raise exception 'La pegatina % ya está en otro equipo (equipo %)', substr(new.numero_serie, 4), v_otro;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.fn_equipo_pegatina_unica() from public, anon, authenticated;

create trigger equipos_pegatina_unica before insert or update of numero_serie on public.equipos
  for each row execute function public.fn_equipo_pegatina_unica();
