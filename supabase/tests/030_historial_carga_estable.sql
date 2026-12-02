-- #38 · Carga del historial: regla del 40000 y huella estable. Solo datos ficticios (cliente 9001).
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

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

-- Misma exportación en dos lotes ejecutados en transacciones distintas.
-- Reconstruir las huellas del cargador anterior y sus dos marcas de transacción
-- con fechas simuladas permite probar la migración dentro del rollback de pgTAP.
delete from public.albaran_lineas_erp;
insert into public.albaran_lineas_erp (huella, cliente_id, fecha, albaran, referencia, descripcion,
                                      cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos, cargado_en)
select md5(pg_temp.l('ART-2', 'Línea ficticia', '70.0')::text) || '-' || lote.aparicion,
       c.id, '2025-03-01', 'A/1', 'ART-2', 'Línea ficticia', 100, 7000, 0, 7000, lote.cargado_en
from public.clientes c
cross join (values (1, timestamptz '2025-03-02 09:00+00'),
                   (2, timestamptz '2025-03-02 09:05+00')) lote(aparicion, cargado_en)
where c.codigo_erp = '9001';

insert into r select 'dos_lotes', migracion.fn_albaran_huellas_recalcular();
select is((select v from r where n = 'dos_lotes'), '{"huellas_recalculadas": 2, "dudosas": 0}'::jsonb,
  '7. las dos líneas de una exportación se recalculan sin ambigüedad');
select is((select string_agg(substring(huella from '[0-9]+$'), ',' order by cargado_en)
           from public.albaran_lineas_erp where not huella_ambigua),
  '1,2', '8. ambas líneas siguen activas y conservan sus apariciones globales');
insert into r select 'reintento_1', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('ART-2', 'Línea ficticia', '70.0') || '{"aparicion": 1}'));
insert into r select 'reintento_2', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('ART-2', 'Línea ficticia', '70.0') || '{"aparicion": 2}'));
select is((select sum((v ->> 'nuevas')::int)::int from r where n in ('reintento_1', 'reintento_2')), 0,
  '9. reintentar ambos lotes no inserta ninguna línea');
select is((select count(*)::int from public.albaran_lineas_erp), 2, '10. quedan exactamente las dos líneas');

-- Formatos distintos con apariciones 1 coincidentes y sin identificador de exportación.
insert into public.centros (cliente_id, numero, nombre, direccion, codigo_postal)
select id, '01', 'Centro ficticio', 'Calle Ficticia 1', '00001' from public.clientes where codigo_erp = '9001';
insert into public.albaran_lineas_erp (huella, cliente_id, centro_id, fecha, albaran, referencia, descripcion,
                                      cantidad_centesimas, pvp_centimos, dto_centesimas, neto_centimos)
select 'otroformato-1', c.id, ce.id, '2025-03-01', 'A/1', 'ART-2', 'Línea ficticia', 100, 7000, 0, 7000
from public.clientes c join public.centros ce on ce.cliente_id = c.id
where c.codigo_erp = '9001';
-- Simular que las dos primeras filas conservan sus huellas anteriores a la migración.
update public.albaran_lineas_erp
set huella = 'formatooriginal-' || substring(huella from '[0-9]+$')
where centro_id is null;
insert into r select 'ambigua', migracion.fn_albaran_huellas_recalcular();
select is((select v -> 'dudosas' from r where n = 'ambigua'), '3'::jsonb,
  '11. la coincidencia entre formatos queda señalada en todo el grupo');
select is((select string_agg(substring(huella from '[0-9]+$'), ',' order by id)
           from public.albaran_lineas_erp where huella_ambigua),
  '1,2,3', '12. se conservan las tres líneas y la colisión se coloca después de las apariciones originales');
select is((select count(*)::int from public.eventos where tipo = 'albaran_lineas_huella_ambigua'), 1,
  '13. la ambigüedad queda registrada en un evento');
select is(migracion.fn_albaran_huellas_recalcular(), '{"huellas_recalculadas": 0, "dudosas": 0}'::jsonb,
  '14. repetir el recálculo mantiene las huellas y sus marcas');
insert into r select 'ambigua_con_dir', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('ART-2', 'Línea ficticia', '70.0') || '{"aparicion": 1}'));
select is((select v -> 'centro_completado' from r where n = 'ambigua_con_dir'), '0'::jsonb,
  '15. una recarga no reasigna el centro a una aparición ambigua');
select is((select count(*)::int from public.albaran_lineas_erp where centro_id is not null), 1,
  '16. se conserva el centro histórico sin atribuirlo a otra fila');

-- Una recarga inequívoca sí completa el centro.
insert into r select 'sin_dir', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('ART-4', 'Línea ficticia 4', '30.0') - 'direccion'));
insert into r select 'con_dir', migracion.fn_cargar_albaran_lineas(jsonb_build_array(
  pg_temp.l('ART-4', 'Línea ficticia 4', '30.0')));
select is((select (v ->> 'nuevas') || '/' || (v ->> 'centro_completado') from r where n = 'con_dir'), '0/1',
  '17. la recarga inequívoca completa el centro sin duplicar la línea');
select is((select count(*)::int from public.albaran_lineas_erp where referencia = 'ART-4' and centro_id is not null),
  1, '18. la línea inequívoca queda vinculada a su centro');

select * from finish();
rollback;
