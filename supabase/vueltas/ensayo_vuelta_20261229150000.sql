-- Ensayo MANUAL de la vuelta atrás de la 20261229150000. No lo ejecuta la CI. Solo en una base local desechable con ella aplicada.
-- Aplicada → operar → la vuelta se niega → vaciar → vuelta → reaplicar. Todo termina en ROLLBACK. Solo datos ficticios.
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e2901');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-0000000e2901', 'Administración ficticia (ensayo)', 'administracion');
select public.fn_calendario_anadir(gen_random_uuid(), '[{"desde":"2031-01-06","nombre":"Festivo ficticio"}]', '00000000-0000-0000-0000-0000000e2901');
do $$ begin
  begin
    if exists (select 1 from public.dias_no_laborables) then raise exception 'niega'; end if;
    raise exception 'ENSAYO FALLA: no hay días';
  exception when others then if sqlerrm <> 'niega' then raise; end if; end;
end $$;
delete from public.dias_no_laborables;
\ir vuelta_20261229150000_calendario_laboral.sql
do $$ begin if to_regclass('public.dias_no_laborables') is not null or exists (select 1 from pg_proc where proname like 'fn_calendario_%') then
  raise exception 'ENSAYO FALLA: queda algo'; end if; end $$;
\ir ../migrations/20261229150000_calendario_laboral.sql
select public.fn_calendario_anadir(gen_random_uuid(), '[{"desde":"2031-01-06","nombre":"Festivo ficticio"}]', '00000000-0000-0000-0000-0000000e2901');
select 'ENSAYO OK';
rollback;
