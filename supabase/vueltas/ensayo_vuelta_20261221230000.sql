-- Ensayo MANUAL de la vuelta atrás de la 20261221230000 (ciclo anclado), con una decisión real de administración.
-- No lo ejecuta la CI. Solo en una base local desechable con la 230000 aplicada:
--   psql -v ON_ERROR_STOP=1 -f supabase/vueltas/ensayo_vuelta_20261221230000.sql   (desde la raíz del repositorio)
-- Todo va en una transacción que termina en ROLLBACK: no deja nada. Solo datos ficticios (cliente 9001).
-- Comprobación aparte (fuera de la transacción) del esquema por md5: ver el PR.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e9401');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-0000000e9401', 'Administración ficticia (ensayo)', 'administracion', true);
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio 9001');
insert into public.centros (cliente_id, numero, nombre) select id, '94', 'Centro ficticio 94' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_periodicidad) select '9001-94-0' || n, id, 12, 'CONFIRMADO' from public.centros, generate_series(1, 2) n;
create temp table h as select (now() at time zone 'Europe/Madrid')::date as hoy;
update public.ajustes_empresa set ciclo_desde = (select hoy - 200 from h);
-- 01: visita 100 días tarde (por decidir → MANTENER). 02: visita 30 días antes (dentro del margen).
insert into public.servicios (plan_id, tipo, resultado, fecha) values
  ('9001-94-01', 'MANTENIMIENTO', 'REALIZADO', ((select hoy - 130 from h) - interval '12 months')::date),
  ('9001-94-01', 'MANTENIMIENTO', 'REALIZADO', (select hoy - 30 from h)),
  ('9001-94-02', 'MANTENIMIENTO', 'REALIZADO', ((select hoy + 10 from h) - interval '12 months')::date),
  ('9001-94-02', 'MANTENIMIENTO', 'REALIZADO', (select hoy - 20 from h));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e9401","role":"authenticated"}', true);
select public.fn_plan_ciclo_decidir('00000000-0000-0000-0000-0000000e9501', '9001-94-01',
  (select id from public.servicios where plan_id = '9001-94-01' and fecha = (select hoy - 30 from h)), 'MANTENER', 'Ensayo ficticio');
create temp table antes as select
  (select count(*) from public.eventos) as eventos,
  (select vencimiento from public.v_vencimientos where plan_id = '9001-94-01') as v01,
  (select vencimiento from public.v_vencimientos where plan_id = '9001-94-02') as v02;
do $$ begin
  if (select v01 from antes) <> ((select hoy - 130 from h) + interval '12 months')::date then raise exception 'ENSAYO FALLA: antes de la vuelta, MANTENER no dejó el vencimiento en su mes'; end if;
  if (select v02 from antes) <> ((((select hoy + 10 from h) - interval '12 months')::date) + interval '24 months')::date then
    raise exception 'ENSAYO FALLA: antes de la vuelta, la visita en margen no dejó el siguiente vencimiento en su mes'; end if;
end $$;
\i supabase/vueltas/vuelta_20261221230000_ciclo_anclado.sql
do $$
declare a record;
begin
  select * into a from antes;
  if (select count(*) from public.eventos) <> a.eventos then raise exception 'ENSAYO FALLA: la vuelta tocó eventos'; end if;
  if not exists (select 1 from public.eventos where tipo = 'plan_ciclo_decidir' and datos ->> 'decision' = 'MANTENER' and datos ->> 'plan_id' = '9001-94-01') then
    raise exception 'ENSAYO FALLA: no queda el evento de la decisión'; end if;
  if to_regclass('public.plan_ciclo_decisiones') is not null or to_regclass('public.plan_periodicidad_cambios') is not null or to_regclass('public.v_vencimientos_ciclo') is not null
     or exists (select 1 from pg_proc where proname in ('fn_ciclo_ajustes', 'fn_plan_ciclo_decidir', 'fn_plan_periodicidad_registrar'))
     or exists (select 1 from information_schema.columns where table_name = 'ajustes_empresa' and column_name in ('ciclo_margen_dias', 'aviso_proximo_dias', 'resultado_antes_dias', 'ciclo_desde')) then
    raise exception 'ENSAYO FALLA: queda algo del ciclo anclado'; end if;
  -- Regla de antes: último mantenimiento + periodicidad.
  if (select vencimiento from public.v_vencimientos where plan_id = '9001-94-01') <> ((select hoy - 30 from h) + interval '12 months')::date
     or (select vencimiento from public.v_vencimientos where plan_id = '9001-94-02') <> ((select hoy - 20 from h) + interval '12 months')::date then
    raise exception 'ENSAYO FALLA: fn_vencimientos no volvió a la regla de antes'; end if;
  raise notice 'ENSAYO OK: tras la vuelta los eventos siguen (también el de la decisión), no queda nada del ciclo anclado y el vencimiento vuelve a «último + periodicidad»';
end $$;
rollback;
