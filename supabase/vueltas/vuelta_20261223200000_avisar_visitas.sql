-- Vuelta atrás de 20261223200000_avisar_visitas.sql (avisar y confirmar visitas, 23/12/2026).
--
-- Quita la función, la vista y la tabla. Antes COPIA los avisos a respaldo_vuelta_200000_avisos_visita (con RLS y sin permisos
-- para nadie de la app: lleva teléfonos y correos). La tabla de respaldo se crea vacía una vez y CADA vuelta añade lo suyo.
-- NO toca las paradas ni los eventos: una visita confirmada en una llamada sigue confirmada. Ninguna protección depende de lo
-- que se quita. La app sigue funcionando sola: se puede llamar, abrir WhatsApp y el correo y confirmar, sin anotar el aviso.
-- Si después se vuelve a aplicar la migración, los avisos del respaldo NO vuelven solos: las visitas salen «sin avisar».
-- Ensayo: supabase/vueltas/ensayo_vuelta_20261223200000.sql.

create table if not exists public.respaldo_vuelta_200000_avisos_visita as
  select a.*, now() as copiado_en from public.avisos_visita a where false;
alter table public.respaldo_vuelta_200000_avisos_visita enable row level security;
revoke all on public.respaldo_vuelta_200000_avisos_visita from public, anon, authenticated;
insert into public.respaldo_vuelta_200000_avisos_visita select a.*, clock_timestamp() from public.avisos_visita a;

drop function public.fn_visita_avisar(uuid, bigint, text, text, text, date, time, boolean, uuid, text);
drop view public.v_avisos_visita;
drop table public.avisos_visita;
