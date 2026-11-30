-- KO-MTO · Lo mínimo de Supabase para aplicar las migraciones en un Postgres local vacío.
-- Solo para pruebas locales (`migracion/pruebas/probar_local.sh`); en Actions se usa
-- `supabase db start`, que ya trae todo esto. Repositorio público: sin datos.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create schema if not exists extensions;

grant usage on schema public to anon, authenticated, service_role;

-- Como en Supabase: las extensiones (pgTAP) se instalan en `extensions` y se ven sin prefijo.
alter database postgres set search_path = "$user", public, extensions;
