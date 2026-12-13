-- Auditoría 13/12, #361 (P0-02 y P0-03): la identificación va a la fila física elegida y una pegatina del
-- taller no se reutiliza nunca. Solo datos ficticios 9001.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);
insert into auth.users (id) values ('00000000-0000-0000-0000-000000060a01'), ('00000000-0000-0000-0000-000000060a02'),
  ('00000000-0000-0000-0000-000000060a03');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-000000060a01', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-000000060a02', 'Administración ficticia', 'administracion');
insert into public.usuarios (id, nombre, rol, activo) values ('00000000-0000-0000-0000-000000060a03', 'Perfil ficticio de baja', 'tecnico', false);
-- Segundo dispositivo: otro técnico ficticio con su propia sesión.
insert into auth.users (id) values ('00000000-0000-0000-0000-000000060a04');
insert into public.usuarios (id, nombre, rol) values ('00000000-0000-0000-0000-000000060a04', 'Técnico ficticio 2', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, cantidad_prevista)
select '9001-01-0' || n, id, 12, 'CANTIDAD', 2 from public.centros cross join generate_series(1, 6) n;
create temp table k (n text primary key, v bigint);
insert into k values ('a', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000060001', '9001-01-01', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('b', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000060002', '9001-01-02', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('c', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000060003', '9001-01-03', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('d', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000060004', '9001-01-05', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
insert into k values ('e', public.fn_trabajo_abrir('00000000-0000-0000-0000-000000060005', '9001-01-06', 'MANTENIMIENTO', 'CANTIDAD', 2, null, '{}'));
create temp view filas as select t.plan_id, te.id, te.situacion, te.cantidad, e.numero_serie
  from public.trabajo_equipos te join public.trabajos t on t.id = te.trabajo_id left join public.equipos e on e.id = te.equipo_id
 where not te.anulado;
create function pg_temp.ident(p_clave uuid, p_t text, p_serie text, p_fila bigint) returns jsonb language sql as $$
  select public.fn_movil_enviar(p_clave, 'trabajo_identificar',
    jsonb_build_object('trabajo_id', (select v from k where n = p_t), 'modelo', 'Modelo ficticio', 'numero_serie', p_serie)
      || case when p_fila is null then '{}'::jsonb else jsonb_build_object('trabajo_equipo_id', p_fila) end,
    now(), '00000000-0000-0000-0000-000000060a01') $$;
-- Identificación desde un dispositivo concreto (su sesión) con lo que ese dispositivo VIO de la fila.
create function pg_temp.ident_vista(p_clave uuid, p_t text, p_serie text, p_fila bigint, p_sit text, p_cant int, p_autor uuid)
returns jsonb language sql as $$
  select public.fn_movil_enviar(p_clave, 'trabajo_identificar',
    jsonb_build_object('trabajo_id', (select v from k where n = p_t), 'modelo', 'Modelo ficticio', 'numero_serie', p_serie,
      'trabajo_equipo_id', p_fila, 'situacion', p_sit, 'cantidad', p_cant),
    now(), p_autor) $$;

-- ===== P0-02 · primero recibir 1 de 2 en el taller, después identificar la del taller =====
do $$ begin perform public.fn_trabajo_recibir('00000000-0000-0000-0000-000000060011',
  (select id from filas where plan_id = '9001-01-01'), 1, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-000000060a02'); end $$;
select is(pg_temp.ident('00000000-0000-0000-0000-000000060012', 'a', 'FIC-06001',
  (select id from filas where plan_id = '9001-01-01' and situacion = 'EN_TALLER')) ->> 'estado', 'APLICADA',
  '1. se identifica la unidad elegida (la del taller)');
select is((select numero_serie from filas where plan_id = '9001-01-01' and situacion = 'EN_TALLER'), 'FIC-06001',
  '2. la serie queda en la unidad del taller');
select is((select numero_serie from filas where plan_id = '9001-01-01' and situacion = 'EN_CLIENTE'), null,
  '3. la que sigue en el cliente queda sin identificar');

-- ===== P0-02 · primero identificar (en el cliente), después recibir la identificada =====
select is(pg_temp.ident('00000000-0000-0000-0000-000000060021', 'b', 'FIC-06002',
  (select id from filas where plan_id = '9001-01-02')) ->> 'estado', 'APLICADA', '4. se identifica una del bloque en el cliente');
do $$ begin perform public.fn_trabajo_recibir('00000000-0000-0000-0000-000000060022',
  (select id from filas where plan_id = '9001-01-02' and numero_serie = 'FIC-06002'), null, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-000000060a02'); end $$;
select is((select string_agg(situacion || ':' || coalesce(numero_serie, '-'), ' ' order by situacion) from filas where plan_id = '9001-01-02'),
  'EN_CLIENTE:- EN_TALLER:FIC-06002', '5. una identificada en el taller y otra en el cliente');

-- ===== P0-02 · fila que ya no está así, de otro trabajo, o sin fila (versión anterior) =====
select throws_like($$ select public.fn_trabajo_identificar('00000000-0000-0000-0000-000000060031', (select v from k where n='a'),
    'Modelo ficticio', 'FIC-06003', '00000000-0000-0000-0000-000000060a02', 'OFICINA', null, null,
    (select id from filas where plan_id = '9001-01-01' and situacion = 'EN_TALLER')) $$,
  '%ya no están así%', '6. una fila ya identificada no se vuelve a identificar');
select throws_like($$ select public.fn_trabajo_identificar('00000000-0000-0000-0000-000000060032', (select v from k where n='a'),
    'Modelo ficticio', 'FIC-06004', '00000000-0000-0000-0000-000000060a02', 'OFICINA', null, null,
    (select id from filas where plan_id = '9001-01-03')) $$,
  '%ya no están así%', '7. una fila de otro trabajo no vale');
select is(pg_temp.ident('00000000-0000-0000-0000-000000060033', 'c', 'FIC-06005', null) ->> 'estado', 'APLICADA',
  '8. sin fila elegida (anotación anterior): como hasta ahora');
select is((select (datos ->> 'trabajo_equipo_id')::bigint is not null from public.eventos
            where clave_operacion = '00000000-0000-0000-0000-000000060012'), true, '9. el evento guarda qué fila se identificó');

-- ===== Corrección defensiva (dictamen R13 sobre 9471f69): dos dispositivos intercalados sobre la misma fila =====
-- Los dos leen la misma fila (en el cliente, 2 unidades). A identifica primero; B llega con lo que vio antes.
create temp table vista as select id, situacion, cantidad from filas where plan_id = '9001-01-05';
select is(pg_temp.ident_vista('00000000-0000-0000-0000-000000060201', 'd', 'FIC-06020', (select id from vista), 'EN_CLIENTE', 2,
  '00000000-0000-0000-0000-000000060a01') ->> 'estado', 'APLICADA', '20. dispositivo A identifica con lo que vio');
select throws_like($$ select pg_temp.ident_vista('00000000-0000-0000-0000-000000060202', 'd', 'FIC-06021', (select id from vista),
  'EN_CLIENTE', 2, '00000000-0000-0000-0000-000000060a04') $$, '%ya no están así%',
  '21. dispositivo B, con lo que vio antes que A, no identifica a ciegas');
select is((select string_agg(coalesce(numero_serie, '-') || ':' || cantidad, ' ' order by numero_serie nulls first)
             from filas where plan_id = '9001-01-05')
          || ' · equipos FIC-06021: ' || (select count(*) from public.equipos where numero_serie = 'FIC-06021')
          || ' · eventos: ' || (select count(*) from public.eventos where tipo = 'trabajo_identificar'
                                  and (datos ->> 'trabajo_id')::bigint = (select v from k where n = 'd')),
  '-:1 FIC-06020:1 · equipos FIC-06021: 0 · eventos: 1', '22. una sola identidad, la otra unidad sigue pendiente, sin restos de B');
select is(pg_temp.ident_vista('00000000-0000-0000-0000-000000060203', 'd', 'FIC-06021', (select id from vista), 'EN_CLIENTE', 1,
  '00000000-0000-0000-0000-000000060a04') ->> 'estado', 'APLICADA', '23. B, tras volver a leer, identifica la unidad que queda');
select is((pg_temp.ident_vista('00000000-0000-0000-0000-000000060201', 'd', 'FIC-06020', (select id from vista), 'EN_CLIENTE', 2,
  '00000000-0000-0000-0000-000000060a01') ->> 'estado')
  || ' · identificadas: ' || (select count(*) from filas where plan_id = '9001-01-05' and numero_serie is not null),
  'APLICADA · identificadas: 2', '24. el reintento idéntico de A no duplica nada');
select is((select te.origen_fila from public.trabajo_equipos te join public.equipos e on e.id = te.equipo_id
            where e.numero_serie = 'FIC-06020'), (select id from vista),
  '25. la unidad identificada conserva de qué fila salió (procedencia)');

-- ===== Recepción en el taller (otra sesión) intercalada con una identificación hecha con lo visto antes =====
create temp table vista_e as select id, situacion, cantidad from filas where plan_id = '9001-01-06';
do $$ begin perform public.fn_trabajo_recibir('00000000-0000-0000-0000-000000060211',
  (select id from vista_e), 1, 'CLIENTE_EN_PERSONA', null, '00000000-0000-0000-0000-000000060a02'); end $$;
select throws_like($$ select pg_temp.ident_vista('00000000-0000-0000-0000-000000060212', 'e', 'FIC-06022', (select id from vista_e),
  'EN_CLIENTE', 2, '00000000-0000-0000-0000-000000060a01') $$, '%ya no están así%',
  '26. la fila se dividió al recibir: la identificación hecha antes no se aplica');
select throws_like($$ select pg_temp.ident('00000000-0000-0000-0000-000000060213', 'e', 'FIC-06022', null) $$,
  '%sitios distintos%', '27. sin fila, con unidades en el cliente y en el taller, no se adivina');
select throws_like($$ select pg_temp.ident_vista('00000000-0000-0000-0000-000000060214', 'e', 'FIC-06022', (select id from vista_e),
  'EN_TALLER', 1, '00000000-0000-0000-0000-000000060a01') $$, '%ya no están así%',
  '28. una situación vista distinta de la real tampoco vale');
select is((select string_agg(situacion || ':' || coalesce(numero_serie, '-') || ':' || cantidad, ' ' order by situacion)
             from filas where plan_id = '9001-01-06'),
  'EN_CLIENTE:-:1 EN_TALLER:-:1', '29. las dos unidades siguen pendientes de identificar, sin perder ninguna');
select is(pg_temp.ident_vista('00000000-0000-0000-0000-000000060215', 'e', 'FIC-06022',
  (select id from filas where plan_id = '9001-01-06' and situacion = 'EN_TALLER'), 'EN_TALLER', 1,
  '00000000-0000-0000-0000-000000060a01') ->> 'estado', 'APLICADA', '30. con la fila del taller tal como está, sí se identifica');

-- ===== P0-03 · pegatinas: nunca se reutilizan =====
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'CAP-600', 'KO-06001' from public.centros;
select is((select count(*)::int from public.pegatinas_taller where codigo = 'KO-06001' and retirada_en is null), 1,
  '10. al ponerla queda reservada a su equipo');
update public.equipos set numero_serie = 'FIC-06010' where numero_serie = 'KO-06001';
select ok((select retirada_en is not null from public.pegatinas_taller where codigo = 'KO-06001'),
  '11. al cambiar la serie queda la fecha en que dejó de llevarla');
select throws_ok($$ insert into public.equipos (centro_id, modelo, numero_serie) select id, 'CAP-300', 'KO-06001' from public.centros $$,
  'P0001', 'Esa pegatina ya está en otro equipo. Comprueba el número o usa otra pegatina.',
  '12. otro equipo no puede usar una pegatina ya usada, aunque nadie la lleve ahora');
insert into public.equipos (centro_id, modelo, numero_serie) select id, 'CAP-300', 'FIC-06011' from public.centros;
select throws_ok($$ update public.equipos set numero_serie = 'KO-06001' where numero_serie = 'FIC-06011' $$,
  'P0001', null, '13. ni cambiando la serie de otro equipo');
select lives_ok($$ update public.equipos set numero_serie = 'KO-06001' where numero_serie = 'FIC-06010' $$,
  '14. el mismo equipo sí la recupera (corrección)');
select is((select retirada_en from public.pegatinas_taller where codigo = 'KO-06001'), null, '15. y vuelve a constar como puesta');
update public.equipos set activo = false, baja_en = now() where numero_serie = 'KO-06001';
update public.equipos set numero_serie = null where numero_serie = 'KO-06001';
select throws_ok($$ insert into public.equipos (centro_id, modelo, numero_serie) select id, 'CAP-300', 'KO-06001' from public.centros $$,
  'P0001', null, '16. tras la baja y quitar la serie, tampoco se reutiliza');
select is((select count(*)::int from public.pegatinas_taller where codigo = 'KO-06001'), 1, '17. una sola fila por pegatina, con su historia');
-- Lectura del registro: perfil activo sí; un perfil desactivado con sesión válida, nada.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000060a01","role":"authenticated"}', true);
set local role authenticated;
select ok((select count(*) from public.pegatinas_taller) > 0, '18. un perfil activo lee el registro de pegatinas');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000060a03","role":"authenticated"}', true);
select is((select count(*)::int from public.pegatinas_taller), 0, '19. un perfil desactivado con sesión válida no lee nada');
reset role;
select * from finish();
rollback;
