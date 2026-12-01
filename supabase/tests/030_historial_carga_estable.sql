-- #38 · Carga del historial: regla del 40000 y huella estable. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');

create function pg_temp.l(p_ref text, p_desc text, p_pvp text) returns jsonb language sql as $$
  select jsonb_build_object('cliente', '9001', 'fecha', '2025-03-01', 'albaran', 'A/1', 'referencia', p_ref,
    'descripcion', p_desc, 'cantidad', '1.0', 'pvp', p_pvp, 'dto', '0.0', 'neto', p_pvp,
    'direccion', 'Calle Ficticia 1', 'cp', '00001') $$;

create temp table r (n text primary key, v jsonb);
insert into r select 'c1', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('', 'MANTENIMIENTO ANUAL FICTICIO', '100.0'),
  pg_temp.l('', 'Texto de dirección ficticia', '0.0'),
  pg_temp.l('', 'VENTA FICTICIA SIN CODIGO', '50.0'),
  pg_temp.l('ART-1', 'Mantenimiento modelo A', '60.0')));
-- La misma exportación con columnas de más (población y provincia) y sin la dirección
insert into r select 'c2', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('', 'MANTENIMIENTO ANUAL FICTICIO', '100.0') - 'direccion' || '{"poblacion": "Municipio ficticio", "provincia": "Bizkaia"}',
  pg_temp.l('ART-1', 'Mantenimiento modelo A', '60.0') || '{"poblacion": "Municipio ficticio"}'));

select is((select string_agg(referencia || ':' || descripcion, ',' order by referencia) from public.albaran_lineas_erp),
  '40000:MANTENIMIENTO ANUAL FICTICIO,ART-1:Mantenimiento modelo A',
  '1. la cuota de mantenimiento sin código entra como 40000; las demás sin código, no');
select is((select v -> 'sin_codigo_no_cargadas' from r where n = 'c1'), '2'::jsonb, '2. el resumen cuenta las sin código no cargadas');
select is((select v -> 'nuevas' from r where n = 'c1'), '2'::jsonb, '3. dos líneas nuevas');
select is((select v -> 'ya_cargadas' from r where n = 'c1'), '0'::jsonb, '4. ya cargadas no incluye las sin código');
select is((select v -> 'nuevas' from r where n = 'c2'), '0'::jsonb, '5. con otras columnas en la exportación no duplica');
select is((select count(*)::int from public.albaran_lineas_erp), 2, '6. siguen siendo dos líneas');

-- Revisión de #135: dos cargas antiguas de la misma línea con formatos distintos (huellas antiguas
-- distintas, las dos con aparición 1) y una línea repetida legítima (apariciones 1 y 2 del mismo formato).
delete from public.albaran_lineas_erp;
insert into public.albaran_lineas_erp (huella, cliente_id, fecha, albaran, referencia, descripcion,
                                       cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos)
select h, (select id from public.clientes where codigo_erp = '9001'), '2025-03-01', 'A/2', 'ART-2', 'Línea ficticia',
       100, 7000, 0, 7000
from (values ('formatoA-1'), ('formatoB-1'), ('formatoA-2')) v(h);
insert into r select 'rec', migracion.fn_albaran_huellas_recalcular();
select is((select v from r where n = 'rec'), '{"copias_marcadas": 1, "huellas_recalculadas": 2}'::jsonb,
  '7. la migración no falla: una copia marcada y dos huellas recalculadas');
select is((select count(*)::int from public.albaran_lineas_erp where duplicada_de is null), 2,
  '8. se conservan las dos apariciones legítimas');
select is((select string_agg(substring(huella from '[^-]+$'), ',' order by huella) from public.albaran_lineas_erp where duplicada_de is null),
  '1,2', '9. con apariciones 1 y 2');
select is((select count(*)::int from public.albaran_lineas_erp a
           where a.duplicada_de = (select min(id) from public.albaran_lineas_erp)), 1,
  '10. la copia (cargada después) apunta a la primera cargada; nada se borra');
select is((select count(*)::int from public.eventos where tipo = 'albaran_lineas_duplicadas'), 1, '11. y queda un evento');

select * from finish();
rollback;
