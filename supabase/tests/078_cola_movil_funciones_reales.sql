-- Cola del móvil contra las funciones reales (C-MÓVIL, 15/12): fn_movil_enviar, fn_parada_cancelar y fn_parada_cambiar_hora sobre las
-- migraciones de main. Convierte la simulación «KO-MTO_C-MOVIL_pruebas_cola_funciones_reales_2026-12-15» (39 casos, A-D) en pgTAP.
-- Solo datos ficticios 9001; todo en una transacción que termina en ROLLBACK. No hay migración: solo se prueba lo que ya existe.
-- Documenta el comportamiento ACTUAL de lo que se decidió dejar (D3: el servidor acepta la recogida de un trabajo cuya visita se canceló;
-- obligatorio: si cambia, la prueba falla a propósito). Lo que es un fallo de diseño a corregir va como TODO (R-035 P2 sobre #457):
-- C3b y C6c, «cancelar» y «cambiar hora» no comparan la huella con la misma clave; hoy fallan como TODO y, el día que se corrijan,
-- pgTAP avisará de que el TODO ya pasa y habrá que quitarle la marca.
-- Bloques: A reintento con la misma huella · B reordenar desde la cola · C cancelar y cambiar hora (solo oficina) · D efecto de lo anotado ·
-- E privilegios efectivos (con el rol real, no como superusuario).
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);
create function pg_temp.como(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p), true) $$;
-- Ejecuta una sentencia y devuelve 'OK' o el mensaje del error (sin abortar la transacción).
create function pg_temp.intenta(q text) returns text language plpgsql as $$
begin execute q; return 'OK'; exception when others then return 'ERROR: ' || sqlerrm; end $$;
create function pg_temp.valor(q text) returns text language plpgsql as $$
declare r text; begin execute q into r; return r; exception when others then return 'ERROR: ' || sqlerrm; end $$;
-- Cada afirmación es un caso pgTAP: `real` debe encajar con `esperado` (LIKE: % comodín).
create function pg_temp.afirma(p_caso text, p_esperado text, p_real text) returns text language sql as $$
  select alike(coalesce(p_real, 'NULL'), p_esperado, p_caso) $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000c0a01'), ('00000000-0000-0000-0000-0000000c0a02'), ('00000000-0000-0000-0000-0000000c0a03'), ('00000000-0000-0000-0000-0000000c0a04');
insert into public.usuarios (id, nombre, rol) values
  ('00000000-0000-0000-0000-0000000c0a01', 'Administración ficticia', 'administracion'),
  ('00000000-0000-0000-0000-0000000c0a02', 'Oficina ficticia', 'oficina'),
  ('00000000-0000-0000-0000-0000000c0a03', 'Técnico ficticio', 'tecnico'),
  ('00000000-0000-0000-0000-0000000c0a04', 'Otro técnico ficticio', 'tecnico');
insert into public.clientes (codigo_erp, nombre) values ('9001', 'Cliente ficticio');
insert into public.centros (cliente_id, numero) select id, '01' from public.clientes;
insert into public.planes (id, centro_id, periodicidad_meses) select '9001-01-0' || n, id, 12 from public.centros cross join generate_series(1, 8) n;
create temp table k (n text primary key, v bigint);
insert into k select 't' || g.i, public.fn_trabajo_abrir(('00000000-0000-0000-0000-0000000c01' || lpad(g.i::text, 2, '0'))::uuid, '9001-01-0' || g.i,
  'MANTENIMIENTO', 'CANTIDAD', 1, null, '{}', '00000000-0000-0000-0000-0000000c0a02') from generate_series(1, 8) g(i);
insert into public.salidas (fecha, tecnico_id, estado) values ((now() at time zone 'Europe/Madrid')::date, '00000000-0000-0000-0000-0000000c0a03', 'EN_CURSO');
insert into k select 's', max(id) from public.salidas;
insert into public.paradas (salida_id, plan_id, trabajo_id, orden, accion, confirmacion)
select (select v from k where n = 's'), '9001-01-0' || g.i, (select v from k where n = 't' || g.i), g.i, 'RECOGIDA', 'CONFIRMADA' from generate_series(1, 8) g(i);
insert into k select 'p' || orden, id from public.paradas where salida_id = (select v from k where n = 's');
create function pg_temp.p(x int) returns bigint language sql as $$ select v from k where n = 'p' || x $$;
create function pg_temp.t(x int) returns bigint language sql as $$ select v from k where n = 't' || x $$;
create function pg_temp.s() returns bigint language sql as $$ select v from k where n = 's' $$;
create function pg_temp.lista(variadic xs int[]) returns jsonb language sql as $$ select to_jsonb(array_agg(pg_temp.p(x) order by o)) from unnest(xs) with ordinality u(x, o) $$;
create function pg_temp.orden() returns text language sql as $$
  select string_agg(regexp_replace(k.n, '^p', ''), ',' order by p.orden) from public.paradas p join k on k.v = p.id and k.n ~ '^p[0-9]+$' where p.salida_id = pg_temp.s() $$;
create function pg_temp.hoy() returns text language sql as $$ select ((now() at time zone 'Europe/Madrid')::date)::text $$;
create function pg_temp.u(c int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000c0a0' || c)::uuid $$;
create function pg_temp.clave(x int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000c' || lpad(x::text, 4, '0'))::uuid $$;
create function pg_temp.enviar(c int, op text, args jsonb) returns text language sql as $$
  select pg_temp.valor(format('select public.fn_movil_enviar(%L::uuid, %L, %L::jsonb, now())::text', pg_temp.clave(c), op, args)) $$;

-- Ejecuta una sentencia con el ROL REAL de la base (anon / authenticated), no como superusuario: así se prueba el privilegio efectivo.
create function pg_temp.con_rol(p_rol text, q text) returns text language plpgsql as $$
declare r text;
begin
  begin
    execute 'set local role ' || quote_ident(p_rol);
    execute q into r;
    reset role;
    return coalesce(r, 'OK');
  exception when others then
    reset role;
    return 'ERROR: ' || sqlerrm;
  end;
end $$;
create function pg_temp.anon() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"anon"}', true) $$;
create function pg_temp.n_prv(p_rol text, p_nombres text[]) returns bigint language sql as $$
  select count(*) filter (where has_function_privilege(p_rol, p.oid, 'execute')) from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname = any(p_nombres) $$;

-- ===== A. Reintento con la misma huella (fn_movil_enviar) =====
select pg_temp.como(pg_temp.u(3));
create temp table a1 as select pg_temp.enviar(1001, 'trabajo_recoger', jsonb_build_object('trabajo_id', pg_temp.t(1), 'fecha', pg_temp.hoy(), 'parada_id', pg_temp.p(1))) as r1;
insert into a1 select pg_temp.enviar(1001, 'trabajo_recoger', jsonb_build_object('trabajo_id', pg_temp.t(1), 'fecha', pg_temp.hoy(), 'parada_id', pg_temp.p(1)));
select pg_temp.afirma('A1 recoger: 1.ª vez APLICADA', '%"estado": "APLICADA"%', (select r1 from a1 limit 1));
select pg_temp.afirma('A1 recoger: reintento idéntico devuelve exactamente lo mismo', 'true', ((select count(distinct r1) from a1) = 1)::text);
select pg_temp.afirma('A1 recoger: un solo evento', '1', (select count(*)::text from public.eventos where clave_operacion = pg_temp.clave(1001)));
select pg_temp.afirma('A1 recoger: el reintento no duplica la recogida (filas)', '1', (select count(*)::text from public.eventos where tipo = 'trabajo_recoger' and registro_id = pg_temp.t(1)::text));
select pg_temp.afirma('A2 misma clave, otro trabajo → rechazada', 'ERROR: La clave % ya se usó con otros datos',
  pg_temp.enviar(1001, 'trabajo_recoger', jsonb_build_object('trabajo_id', pg_temp.t(2), 'fecha', pg_temp.hoy(), 'parada_id', pg_temp.p(2))));
select pg_temp.afirma('A3 misma clave, otra operación → rechazada', 'ERROR: La clave % ya se usó en otra operación',
  pg_temp.enviar(1001, 'parada_posponer', jsonb_build_object('parada_id', pg_temp.p(5), 'motivo', 'CENTRO_CERRADO')));
select pg_temp.como(pg_temp.u(4));
select pg_temp.afirma('A4 misma clave, otro técnico → rechazada', 'ERROR: La clave % ya se usó en otra operación',
  pg_temp.enviar(1001, 'trabajo_recoger', jsonb_build_object('trabajo_id', pg_temp.t(1), 'fecha', pg_temp.hoy(), 'parada_id', pg_temp.p(1))));
select pg_temp.como(pg_temp.u(3));
create temp table a5 as select pg_temp.enviar(1005, 'parada_posponer', jsonb_build_object('parada_id', pg_temp.p(8), 'motivo', 'CENTRO_CERRADO', 'notas', 'Ficticio')) as r;
insert into a5 select pg_temp.enviar(1005, 'parada_posponer', jsonb_build_object('parada_id', pg_temp.p(8), 'motivo', 'CENTRO_CERRADO', 'notas', 'Ficticio'));
select pg_temp.afirma('A5 posponer: reintento idéntico, mismo resultado', 'true', ((select count(distinct r) from a5) = 1 and (select min(r) from a5) like '%APLICADA%')::text);
select pg_temp.afirma('A5 posponer: un solo evento y parada APLAZADA', '1|APLAZADA',
  (select count(*) from public.eventos where clave_operacion = pg_temp.clave(1005))::text || '|' || (select confirmacion from public.paradas where id = pg_temp.p(8)));
select pg_temp.afirma('A5b posponer: misma clave, otro motivo → rechazada', 'ERROR: La clave % ya se usó con otros datos',
  pg_temp.enviar(1005, 'parada_posponer', jsonb_build_object('parada_id', pg_temp.p(8), 'motivo', 'OTRO', 'notas', 'Distinto')));

-- ===== B. Reordenar desde la cola (técnico, su salida) =====
-- Movibles: p2..p7 (p1 ya empezada, p8 aplazada).
select pg_temp.afirma('B0 movibles: p2..p7 (p1 ya empezada y p8 aplazada no se mueven)', '2,3,4,5,6,7',
  (select string_agg(regexp_replace(k.n, '^p', ''), ',' order by k.n) from unnest(public.fn_salida_movibles(pg_temp.s())) m join k on k.v = m and k.n ~ '^p[0-9]+$'));
create temp table b1 as select pg_temp.enviar(2001, 'salida_reordenar', jsonb_build_object('salida_id', pg_temp.s(), 'antes', pg_temp.lista(2,3,4,5,6,7), 'nuevo', pg_temp.lista(7,6,5,4,3,2))) as r;
insert into b1 select pg_temp.enviar(2001, 'salida_reordenar', jsonb_build_object('salida_id', pg_temp.s(), 'antes', pg_temp.lista(2,3,4,5,6,7), 'nuevo', pg_temp.lista(7,6,5,4,3,2)));
select pg_temp.afirma('B1 reordenar por la cola: APLICADA y el orden cambia (la recogida p1 y la aplazada p8 no se mueven)', '1,7,6,5,4,3,2,8', pg_temp.orden());
select pg_temp.afirma('B1 reintento idéntico: mismo resultado y un solo evento', 'true',
  ((select count(distinct r) from b1) = 1 and (select count(*) from public.eventos where clave_operacion = pg_temp.clave(2001)) = 1)::text);
select pg_temp.afirma('B2 reenvío con la misma clave y OTRO nuevo orden → rechazado, sin cambiar nada', 'ERROR: La clave % ya se usó con otros datos',
  pg_temp.enviar(2001, 'salida_reordenar', jsonb_build_object('salida_id', pg_temp.s(), 'antes', pg_temp.lista(2,3,4,5,6,7), 'nuevo', pg_temp.lista(2,3,4,5,6,7))));
select pg_temp.afirma('B2 el orden sigue igual', '1,7,6,5,4,3,2,8', pg_temp.orden());
select pg_temp.afirma('B3 antes desfasado (otra anotación se aplicó primero) → «La ruta ha cambiado»', 'ERROR: La ruta ha cambiado%',
  pg_temp.enviar(2002, 'salida_reordenar', jsonb_build_object('salida_id', pg_temp.s(), 'antes', pg_temp.lista(2,3,4,5,6,7), 'nuevo', pg_temp.lista(3,2,4,5,6,7))));
select pg_temp.afirma('B4 nuevo con una parada que no es movible (p1 ya empezada) → rechazado', 'ERROR: El nuevo orden tiene que llevar las mismas paradas pendientes%',
  pg_temp.enviar(2003, 'salida_reordenar', jsonb_build_object('salida_id', pg_temp.s(), 'antes', pg_temp.lista(7,6,5,4,3,2), 'nuevo', pg_temp.lista(1,6,5,4,3,2))));
select pg_temp.como(pg_temp.u(4));
select pg_temp.afirma('B5 otro técnico no reordena la salida', 'ERROR: La salida no es tuya',
  pg_temp.enviar(2004, 'salida_reordenar', jsonb_build_object('salida_id', pg_temp.s(), 'antes', pg_temp.lista(7,6,5,4,3,2), 'nuevo', pg_temp.lista(2,3,4,5,6,7))));
select pg_temp.como(pg_temp.u(3));
-- Orden de llegada: dos reordenaciones hechas en el móvil sobre la MISMA vista (sin red entre ellas). La 2.ª llega con «antes» desfasado.
select pg_temp.afirma('B6 dos reordenaciones sin red sobre la misma vista: la 2.ª, desfasada, se rechaza (no se pierde la 1.ª en silencio)', 'ERROR: La ruta ha cambiado%',
  pg_temp.enviar(2005, 'salida_reordenar', jsonb_build_object('salida_id', pg_temp.s(), 'antes', pg_temp.lista(2,3,4,5,6,7), 'nuevo', pg_temp.lista(4,3,2,5,6,7))));

-- ===== C. Cancelar y cambiar hora: son de oficina, no de la cola =====
select pg_temp.afirma('C1 el técnico no cancela una visita (llamada directa)', 'ERROR: Solo oficina y administración cambian o cancelan una visita',
  pg_temp.valor(format('select public.fn_parada_cancelar(%L::uuid, %s, ''Prueba'')::text', pg_temp.clave(3001), pg_temp.p(4))));
select pg_temp.afirma('C1b el técnico no cambia la hora (llamada directa)', 'ERROR: Solo oficina y administración cambian o cancelan una visita',
  pg_temp.valor(format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''11:00'')::text', pg_temp.clave(3002), pg_temp.p(4))));
select pg_temp.afirma('C2 «parada_cancelar» por la cola del móvil: la puerta única no la admite', 'ERROR: Operación del móvil desconocida: parada_cancelar',
  pg_temp.enviar(3003, 'parada_cancelar', jsonb_build_object('parada_id', pg_temp.p(4), 'motivo', 'Prueba')));
select pg_temp.afirma('C2b «parada_cambiar_hora» por la cola del móvil: no la admite', 'ERROR: Operación del móvil desconocida: parada_cambiar_hora',
  pg_temp.enviar(3004, 'parada_cambiar_hora', jsonb_build_object('parada_id', pg_temp.p(4), 'cita_hora', '11:00')));
select pg_temp.como(pg_temp.u(2));
select pg_temp.afirma('C3 oficina cancela con motivo', pg_temp.p(4)::text, pg_temp.valor(format('select public.fn_parada_cancelar(%L::uuid, %s, ''El cliente cierra hoy'')::text', pg_temp.clave(3010), pg_temp.p(4))));
select pg_temp.afirma('C3 reintento con la misma clave: mismo id y un solo evento', pg_temp.p(4)::text || '|1',
  pg_temp.valor(format('select public.fn_parada_cancelar(%L::uuid, %s, ''El cliente cierra hoy'')::text', pg_temp.clave(3010), pg_temp.p(4))) || '|' ||
  (select count(*)::text from public.eventos where clave_operacion = pg_temp.clave(3010)));
-- TODO (R-035 P2, F4): fn_parada_cancelar no guarda huella: con la misma clave devuelve el resultado anterior aunque cambien la parada o el
-- motivo, y quien reutiliza la clave no se entera. Lo correcto es rechazarlo como hace fn_movil_enviar. Hoy NO lo hace: falla como TODO.
select todo(1, 'F4: fn_parada_cancelar debería comparar la huella con la misma clave');
select pg_temp.afirma('C3b TODO: MISMA clave, OTRA parada y otro motivo → debe rechazarse («otros datos»)', 'ERROR: La clave % ya se usó con otros datos',
  pg_temp.valor(format('select public.fn_parada_cancelar(%L::uuid, %s, ''Otro motivo'')::text', pg_temp.clave(3010), pg_temp.p(5))));
select pg_temp.afirma('C3b (obligatorio) la parada p5 NO queda cancelada por ese reintento', 'true', (select (cancelada_en is null)::text from public.paradas where id = pg_temp.p(5)));
select pg_temp.afirma('C4 cancelar sin motivo', 'ERROR: Para cancelar una visita hay que escribir el motivo',
  pg_temp.valor(format('select public.fn_parada_cancelar(%L::uuid, %s, ''  '')::text', pg_temp.clave(3011), pg_temp.p(5))));
select pg_temp.afirma('C5 cancelar una ya empezada (p1)', 'ERROR: La visita ya se ha empezado a registrar: no se cambia ni se cancela',
  pg_temp.valor(format('select public.fn_parada_cancelar(%L::uuid, %s, ''Prueba'')::text', pg_temp.clave(3012), pg_temp.p(1))));
select pg_temp.afirma('C6 cambiar hora de p5', pg_temp.p(5)::text, pg_temp.valor(format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''11:30'', ''Cliente pide más tarde'')::text', pg_temp.clave(3013), pg_temp.p(5))));
select pg_temp.afirma('C6 reintento: mismo id, un evento', pg_temp.p(5)::text || '|1',
  pg_temp.valor(format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''11:30'', ''Cliente pide más tarde'')::text', pg_temp.clave(3013), pg_temp.p(5))) || '|' ||
  (select count(*)::text from public.eventos where clave_operacion = pg_temp.clave(3013)));
-- TODO (R-035 P2): lo mismo en el cambio de hora: la misma clave con OTRA parada y OTRA hora devuelve el id anterior sin avisar.
select todo(1, 'F4: fn_parada_cambiar_hora debería comparar la huella con la misma clave');
select pg_temp.afirma('C6c TODO: MISMA clave, OTRA parada y otra hora → debe rechazarse («otros datos»)', 'ERROR: La clave % ya se usó con otros datos',
  pg_temp.valor(format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''09:15'', ''Otra'')::text', pg_temp.clave(3013), pg_temp.p(6))));
select pg_temp.afirma('C6c (obligatorio) la parada p6 NO cambia de hora por ese reintento', 'true', (select (cita_hora is null)::text from public.paradas where id = pg_temp.p(6)));
-- Colisión entre OPERACIONES (R-035 P2): la clave de una cancelación usada para cambiar la hora sí se rechaza (esto ya funciona y es obligatorio).
select pg_temp.afirma('C6d (obligatorio) la clave de una cancelación (3010) usada en «cambiar hora» → «otra operación»', 'ERROR: La clave % ya se usó en otra operación',
  pg_temp.valor(format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''12:00'')::text', pg_temp.clave(3010), pg_temp.p(5))));
select pg_temp.afirma('C6d (obligatorio) …y la hora de p5 sigue siendo la de antes', '11:30:00', (select cita_hora::text from public.paradas where id = pg_temp.p(5)));
select pg_temp.afirma('C6b misma hora con otra clave → «La hora es la misma»', 'ERROR: La hora es la misma',
  pg_temp.valor(format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''11:30'')::text', pg_temp.clave(3014), pg_temp.p(5))));
select pg_temp.afirma('C7 cambiar la hora de una cancelada (p4)', 'ERROR: La visita ya está cancelada',
  pg_temp.valor(format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''12:00'')::text', pg_temp.clave(3015), pg_temp.p(4))));
select pg_temp.afirma('C7b cambiar la hora de una aplazada (p8)', 'ERROR: La visita está aplazada: usa la reprogramación',
  pg_temp.valor(format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''12:00'')::text', pg_temp.clave(3016), pg_temp.p(8))));

-- ===== D. Lo que le llega al técnico después de un cambio de oficina =====
select pg_temp.como(pg_temp.u(3));
select pg_temp.afirma('D1 el técnico pospone una visita ya cancelada por oficina (anotación antigua del móvil)', 'ERROR: La visita está cancelada: no se puede reactivar, posponer ni cambiar',
  pg_temp.enviar(4001, 'parada_posponer', jsonb_build_object('parada_id', pg_temp.p(4), 'motivo', 'CENTRO_CERRADO')));
select pg_temp.afirma('D2 reordenar con una vista anterior a la cancelación (incluye p4) → «La ruta ha cambiado»', 'ERROR: La ruta ha cambiado%',
  pg_temp.enviar(4002, 'salida_reordenar', jsonb_build_object('salida_id', pg_temp.s(), 'antes', pg_temp.lista(7,6,5,4,3,2), 'nuevo', pg_temp.lista(2,3,4,5,6,7))));
select pg_temp.afirma('D3 (obligatorio) la recogida de un trabajo cuya visita se canceló SÍ se acepta (el servidor no la bloquea)', '%"estado": "APLICADA"%',
  pg_temp.enviar(4003, 'trabajo_recoger', jsonb_build_object('trabajo_id', pg_temp.t(4), 'fecha', pg_temp.hoy(), 'parada_id', pg_temp.p(4))));
select pg_temp.afirma('D3 (obligatorio) …y esa recogida no reactiva la visita cancelada', 'true', (select (cancelada_en is not null)::text from public.paradas where id = pg_temp.p(4)));
select pg_temp.afirma('D4 la nueva hora de p5 es la que ve el técnico', '11:30:00', (select cita_hora::text from public.paradas where id = pg_temp.p(5)));

-- ===== E. Privilegios efectivos (con el rol real, no como superusuario) =====
-- Las cuatro funciones que usa la app están abiertas a «authenticated» a propósito (la autorización va dentro); anon no entra a ninguna;
-- las internas (la puerta única de la cola, el candado de cambiar y los ayudantes de eventos) no las ejecuta ni authenticated ni anon.
select pg_temp.afirma('E1 anon NO ejecuta ninguna de las cuatro funciones de la app (0 de 4)', '0',
  pg_temp.n_prv('anon', array['fn_movil_enviar','fn_parada_cancelar','fn_parada_cambiar_hora','fn_salida_reordenar'])::text);
select pg_temp.afirma('E2 authenticated sí las ejecuta (4 de 4: la autorización va dentro de cada función)', '4',
  pg_temp.n_prv('authenticated', array['fn_movil_enviar','fn_parada_cancelar','fn_parada_cambiar_hora','fn_salida_reordenar'])::text);
select pg_temp.afirma('E3 ni anon ni authenticated ejecutan las internas (0 de 6 para cada uno)', '0|0',
  pg_temp.n_prv('anon', array['fn_movil_ejecutar','fn_parada_para_cambiar','fn_evento_registrar','fn_evento_existente','fn_autor_rol','fn_dato_reintento'])::text || '|' ||
  pg_temp.n_prv('authenticated', array['fn_movil_ejecutar','fn_parada_para_cambiar','fn_evento_registrar','fn_evento_existente','fn_autor_rol','fn_dato_reintento'])::text);

select pg_temp.anon();
select pg_temp.afirma('E4 anon llama a fn_movil_enviar → permiso denegado', 'ERROR: permission denied for function fn_movil_enviar',
  pg_temp.con_rol('anon', format('select public.fn_movil_enviar(%L::uuid, ''trabajo_recoger'', ''{}''::jsonb, now())::text', pg_temp.clave(5001))));
select pg_temp.afirma('E5 anon llama a fn_parada_cancelar → permiso denegado', 'ERROR: permission denied for function fn_parada_cancelar',
  pg_temp.con_rol('anon', format('select public.fn_parada_cancelar(%L::uuid, %s, ''Prueba'')::text', pg_temp.clave(5002), pg_temp.p(7))));
select pg_temp.afirma('E5 anon llama a fn_parada_cambiar_hora → permiso denegado', 'ERROR: permission denied for function fn_parada_cambiar_hora',
  pg_temp.con_rol('anon', format('select public.fn_parada_cambiar_hora(%L::uuid, %s, time ''08:00'')::text', pg_temp.clave(5003), pg_temp.p(7))));
select pg_temp.afirma('E5b anon no lee paradas', 'ERROR: permission denied for table paradas',
  pg_temp.con_rol('anon', 'select count(*)::text from public.paradas'));

select pg_temp.como(pg_temp.u(3));
select pg_temp.afirma('E6 el técnico (rol authenticated) no llama a fn_movil_ejecutar (solo por la puerta única)', 'ERROR: permission denied for function fn_movil_ejecutar',
  pg_temp.con_rol('authenticated', format('select public.fn_movil_ejecutar(%L::uuid, ''trabajo_recoger'', ''{}''::jsonb, %L::uuid, ''tecnico'')::text', pg_temp.clave(5004), pg_temp.u(3))));
select pg_temp.afirma('E7 …ni a fn_parada_para_cambiar', 'ERROR: permission denied for function fn_parada_para_cambiar',
  pg_temp.con_rol('authenticated', format('select public.fn_parada_para_cambiar(%s, ''tecnico'')::text', pg_temp.p(7))));
select pg_temp.afirma('E8 «update» directo del técnico sobre paradas (hora y cancelación): 0 filas por RLS', '0',
  pg_temp.con_rol('authenticated', format('with u as (update public.paradas set cita_hora = time ''07:00'', cancelada_en = now() where id = %s returning 1) select count(*)::text from u', pg_temp.p(7))));
select pg_temp.afirma('E8b …y la parada p7 sigue sin hora y sin cancelar', 'true|true', (select (cita_hora is null)::text || '|' || (cancelada_en is null)::text from public.paradas where id = pg_temp.p(7)));
select pg_temp.afirma('E9 el técnico no escribe eventos directamente', 'ERROR: permission denied for table eventos',
  pg_temp.con_rol('authenticated', 'insert into public.eventos (tipo) values (''parada_cancelar'')'));
select pg_temp.afirma('E10 el técnico, con el rol real, sigue sin poder cancelar una visita', 'ERROR: Solo oficina y administración cambian o cancelan una visita',
  pg_temp.con_rol('authenticated', format('select public.fn_parada_cancelar(%L::uuid, %s, ''Prueba'')::text', pg_temp.clave(5005), pg_temp.p(7))));
-- Control positivo: con el rol real lo permitido SÍ funciona (si no, todas las negativas de arriba podrían pasar por una cuenta sin permisos).
select pg_temp.afirma('E11 control positivo: el técnico, con el rol real, envía una recogida por la puerta única', '%"estado": "APLICADA"%',
  pg_temp.con_rol('authenticated', format('select public.fn_movil_enviar(%L::uuid, ''trabajo_recoger'', %L::jsonb, now())::text', pg_temp.clave(5006),
    jsonb_build_object('trabajo_id', pg_temp.t(7), 'fecha', pg_temp.hoy(), 'parada_id', pg_temp.p(7)))));
select pg_temp.como(pg_temp.u(2));
select pg_temp.afirma('E12 control positivo: oficina, con el rol real, cancela una visita', pg_temp.p(6)::text,
  pg_temp.con_rol('authenticated', format('select public.fn_parada_cancelar(%L::uuid, %s, ''Prueba de privilegios'')::text', pg_temp.clave(5007), pg_temp.p(6))));

select * from finish();
rollback;
