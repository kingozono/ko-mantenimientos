#!/usr/bin/env python3
"""Ensayo reproducible de concurrencia por clave de operación (#433, P2-1 del dictamen R-012).

Qué comprueba, con DOS sesiones PostgreSQL reales y un observador:
  E1  fn_trabajo_abrir (llama a fn_evento_existente), misma clave: la segunda sesión ESPERA a la primera y recibe
      el mismo trabajo; queda un solo trabajo y un solo evento.
  E2  fn_movil_enviar, misma clave y mismos datos: la segunda ESPERA y recibe la misma respuesta.
  E3  Claves distintas en planes distintos: la segunda NO espera (el cerrojo es por clave, no global).
  E4  Claves distintas en el mismo plan: la segunda se rechaza sin crear un segundo trabajo abierto.
  E5  fn_evento_existente suelta, misma clave: la segunda espera y, tras confirmar la primera, ve su evento.
  E6-E7 fn_transporte_prever y fn_transporte_enviar, misma clave: un solo transporte, un solo envío.
  E10 fn_plan_centro_anadir, misma clave y datos: la segunda ESPERA y recibe la misma cobertura; una fila, un evento
      (antes: «El plan … ya cubre ese centro», plan multicentro #590).
  E11 fn_plan_centro_anadir, misma clave y OTROS datos: la segunda espera y se rechaza («ya se usó con otros datos»).
  E12 fn_plan_centro_quitar, misma clave y datos: la segunda espera y recibe la misma cobertura; una sola baja y un
      evento (antes: «El plan … no cubre ese centro»).
  E13 fn_plan_centro_quitar, misma clave y OTROS datos: la segunda espera y se rechaza («ya se usó con otros datos»).
  E14 Vuelta atrás de 20261222110000 con un alta SIN confirmar: la vuelta espera al alta y, al confirmarse, se niega;
      la tabla, la fila y las funciones siguen. Necesita plan_centros vacía al empezar (base nueva); si no, se omite.

«Espera» se mide con pg_blocking_pids desde una tercera conexión, no con tiempos.

Dónde se puede ejecutar: SOLO en un Postgres local y desechable con todas las migraciones aplicadas (el mismo que
arranca `supabase db start`). Se niega a correr si el servidor no es local o si la base tiene algo que no sea 9001.
Usa solo datos ficticios 9001 y deja esas filas ficticias en esa base: no la reutilices para otra cosa.

Uso (variables estándar de libpq; por defecto, el Postgres local de Supabase):
    pip install psycopg2-binary
    PGHOST=127.0.0.1 PGPORT=54322 PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres \\
        python3 scripts/ensayo_concurrencia.py

Salida: una línea por comprobación y, al final, «total ok/total». Código de salida 0 solo si todo está bien.
"""
import json
import os
import sys
import threading
import time
import uuid

try:
    import psycopg2
except ImportError:  # pragma: no cover
    sys.exit("Falta psycopg2: pip install psycopg2-binary")

HOSTS_LOCALES = ("", "localhost", "127.0.0.1", "::1")


def conectar():
    return psycopg2.connect(connect_timeout=10)


# libpq también acepta estas variables, que pueden apuntar a otro servidor aunque PGHOST esté vacío o sea local.
VARIABLES_QUE_REDIRIGEN = ("PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE")


def exigir_base_local_y_ficticia():
    host = os.environ.get("PGHOST", "")
    if not (host in HOSTS_LOCALES or host.startswith("/")):
        sys.exit(f"RECHAZADO: PGHOST='{host}' no es local. Este ensayo solo corre en un Postgres desechable.")
    puestas = [v for v in VARIABLES_QUE_REDIRIGEN if os.environ.get(v)]
    if puestas:
        sys.exit("RECHAZADO: " + ", ".join(puestas) + " puede apuntar a otro servidor. Quítala y usa solo PGHOST, "
                 "PGPORT, PGUSER, PGPASSWORD y PGDATABASE contra un Postgres local.")
    con = conectar()
    con.autocommit = True
    cur = con.cursor()
    # Segunda comprobación, ya conectados: el servidor real tiene que ser un socket o una dirección de bucle local.
    cur.execute("select inet_server_addr()::text")
    real = cur.fetchone()[0]
    if real is not None and real.split("/")[0] not in ("127.0.0.1", "::1"):
        con.close()
        sys.exit(f"RECHAZADO: el servidor al que se ha conectado es {real}, no es local. No se ejecuta nada.")
    cur.execute("select count(*) from public.planes where id not like '9001-%'")
    ajenos = cur.fetchone()[0]
    cur.execute("select count(*) from public.clientes where codigo_erp is distinct from '9001'")
    ajenos += cur.fetchone()[0]
    con.close()
    if ajenos:
        sys.exit("RECHAZADO: la base tiene datos que no son 9001. No se ejecuta nada.")


ADMIN = None  # se abre después de las guardas


def sql(consulta, params=None):
    cur = ADMIN.cursor()
    cur.execute(consulta, params)
    return cur.fetchall() if cur.description else None


def preparar_usuario():
    uid = "00000000-0000-0000-0000-0000000e0e01"
    sql("insert into auth.users (id) values (%s) on conflict (id) do nothing", (uid,))
    sql("insert into public.usuarios (id, nombre, rol, activo) values (%s, 'Oficina ficticia (ensayo)', 'oficina', true) "
        "on conflict (id) do nothing", (uid,))
    return uid


def nuevo_plan():
    """Un plan ficticio nuevo (9001-NN-01) en un centro ficticio nuevo, para que cada escenario parta de cero."""
    sql("insert into public.clientes (codigo_erp, nombre) select '9001', 'Cliente ficticio' "
        "where not exists (select 1 from public.clientes where codigo_erp = '9001')")
    n = sql("select coalesce(max(numero::int), 10) + 1 from public.centros c join public.clientes k on k.id = c.cliente_id "
            "where k.codigo_erp = '9001' and c.numero ~ '^[0-9]+$'")[0][0]
    sql("insert into public.centros (cliente_id, numero, nombre) select id, %s, 'Centro ficticio ensayo' "
        "from public.clientes where codigo_erp = '9001'", (str(n),))
    plan = f"9001-{int(n):02d}-01"
    sql("insert into public.planes (id, centro_id, periodicidad_meses, nivel_detalle, situacion) "
        "select %s, id, 12, 'IDENTIFICADOS', 'ACTIVO' from public.centros where numero = %s "
        "and cliente_id = (select id from public.clientes where codigo_erp = '9001')", (plan, str(n)))
    return plan


def sesion(uid, como_cliente=True):
    """Sesión con rol authenticated y el usuario ficticio; sin ellos (como_cliente=False) es la del propietario,
    que es como llaman a las auxiliares las demás funciones (authenticated no puede ejecutar fn_evento_existente)."""
    con = conectar()
    cur = con.cursor()
    if como_cliente:
        cur.execute("set role authenticated")
        cur.execute("select set_config('request.jwt.claims', %s, false)", (json.dumps({"sub": uid, "role": "authenticated"}),))
    con.commit()
    cur.execute("select pg_backend_pid()")
    pid = cur.fetchone()[0]
    con.commit()
    return con, cur, pid


def abrir(plan, clave, tipo="REPARACION"):
    return ("select public.fn_trabajo_abrir(%s::uuid, %s, %s, 'IDENTIFICADOS', null, null, '{}'::bigint[], null, 'OFICINA')",
            (clave, plan, tipo))


def enviar(plan, clave):
    args = json.dumps({"plan_id": plan, "tipo": "REPARACION", "nivel_detalle": "IDENTIFICADOS", "equipos": []})
    return ("select public.fn_movil_enviar(%s::uuid, 'trabajo_abrir', %s::jsonb, now(), null)", (clave, args))


def evento(clave):
    return ("select public.fn_evento_existente(%s::uuid)", (clave,))


def nuevo_trabajo_terminado():
    """Un trabajo ficticio en taller con una unidad terminada, listo para devolverla por transporte (solo 9001)."""
    plan = nuevo_plan()
    t = sql("insert into public.trabajos (plan_id, tipo, donde_se_hace) values (%s, 'REPARACION', 'TALLER') returning id", (plan,))[0][0]
    sql("insert into public.trabajo_equipos (trabajo_id, cantidad, situacion, terminado_en) values (%s, 1, 'TERMINADO', current_date)", (t,))
    return t


def ejecutar_como(uid, llamada):
    """Ejecuta una llamada con la sesión del usuario ficticio y la confirma (preparación de un escenario)."""
    con, cur, _ = sesion(uid)
    try:
        cur.execute(*llamada)
        res = cur.fetchone()[0]
        con.commit()
        return res
    finally:
        con.close()


def centro_de(plan):
    return sql("select centro_id from public.planes where id = %s", (plan,))[0][0]


def prever(trabajo, clave):
    return ("select public.fn_transporte_prever(%s::uuid, %s, 'SALIDA', 'AGENCIA_NUESTRA', 'Agencia ficticia', null, 1, current_date, null)",
            (clave, trabajo))


def enviar_transporte(transporte, clave):
    return ("select public.fn_transporte_enviar(%s::uuid, %s, current_date, null, null)", (clave, transporte))


def anadir_centro(plan, centro, clave, nota=None):
    return ("select public.fn_plan_centro_anadir(%s::uuid, %s, %s, %s)", (clave, plan, centro, nota))


def quitar_centro(plan, centro, clave, motivo="Motivo ficticio de ensayo"):
    return ("select public.fn_plan_centro_quitar(%s::uuid, %s, %s, %s)", (clave, plan, centro, motivo))


VUELTA_PLAN_CENTROS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "supabase", "vueltas",
                                   "vuelta_20261222110000_plan_centros.sql")


def vuelta_con_alta_en_curso(uid, plan, centro, clave):
    """E14: A añade un centro y NO confirma; B (propietario) lanza la vuelta atrás. Devuelve (id de A, resultado de B,
    si B esperó a A). B nunca confirma: si la vuelta pasara, se deshace igualmente (la base no pierde la migración)."""
    with open(VUELTA_PLAN_CENTROS, encoding="utf-8") as f:
        vuelta = f.read()
    con_a, cur_a, pid_a = sesion(uid)
    con_b, cur_b, pid_b = sesion(uid, como_cliente=False)
    obs = conectar()
    obs.autocommit = True
    cur_o = obs.cursor()
    salida = {}

    def lanzar_b():
        try:
            cur_b.execute(vuelta)
            salida["b"] = ("ok", None)
        except Exception as e:  # noqa: BLE001
            salida["b"] = ("error", str(e).strip().splitlines()[0])
        finally:
            con_b.rollback()

    try:
        cur_a.execute(*anadir_centro(plan, centro, clave))
        res_a = cur_a.fetchone()[0]
        hilo = threading.Thread(target=lanzar_b)
        hilo.start()
        espero = False
        limite = time.time() + 10
        while time.time() < limite and hilo.is_alive():
            cur_o.execute("select %s = any(pg_blocking_pids(%s))", (pid_a, pid_b))
            if cur_o.fetchone()[0]:
                espero = True
                break
            time.sleep(0.05)
        con_a.commit()
        hilo.join(15)
        if hilo.is_alive():
            sys.exit("RECHAZADO: la sesión B no terminó en 15 s")
        return res_a, salida["b"], espero
    finally:
        for c in (con_a, con_b, obs):
            c.close()


def duelo(llamada_a, llamada_b, uid, esperar, b_como_cliente=True):
    """A ejecuta y NO confirma; B lanza lo suyo. Devuelve (resultado de A, resultado de B, si B esperó a A)."""
    con_a, cur_a, pid_a = sesion(uid)
    con_b, cur_b, pid_b = sesion(uid, b_como_cliente)
    obs = conectar()
    obs.autocommit = True
    cur_o = obs.cursor()
    salida = {}

    def lanzar_b():
        try:
            cur_b.execute(*llamada_b)
            salida["b"] = ("ok", cur_b.fetchone()[0])
            con_b.commit()
        except Exception as e:  # noqa: BLE001 - el ensayo recoge el mensaje tal cual
            con_b.rollback()
            salida["b"] = ("error", str(e).strip().splitlines()[0])

    try:
        cur_a.execute(*llamada_a)
        res_a = cur_a.fetchone()[0]           # A ya tiene lo suyo hecho y sin confirmar
        hilo = threading.Thread(target=lanzar_b)
        hilo.start()
        espero = False
        limite = time.time() + (10 if esperar else 3)
        while time.time() < limite and hilo.is_alive():
            cur_o.execute("select %s = any(pg_blocking_pids(%s))", (pid_a, pid_b))
            if cur_o.fetchone()[0]:
                espero = True
                break
            time.sleep(0.05)
        con_a.commit()                         # A confirma: si B esperaba, ahora sigue
        hilo.join(15)
        if hilo.is_alive():
            sys.exit("RECHAZADO: la sesión B no terminó en 15 s")
        return res_a, salida["b"], espero
    finally:
        for c in (con_a, con_b, obs):
            c.close()


resultados = []


def comprobar(nombre, ok, detalle=""):
    resultados.append(bool(ok))
    print(("ok     " if ok else "FALLA  ") + nombre + (f"  [{detalle}]" if detalle else ""))


def main():
    global ADMIN
    exigir_base_local_y_ficticia()
    ADMIN = conectar()
    ADMIN.autocommit = True
    uid = preparar_usuario()

    # E1 · fn_trabajo_abrir, misma clave
    plan, k = nuevo_plan(), str(uuid.uuid4())
    a, b, espero = duelo(abrir(plan, k), abrir(plan, k), uid, esperar=True)
    n_trab = sql("select count(*) from public.trabajos where plan_id = %s", (plan,))[0][0]
    n_ev = sql("select count(*) from public.eventos where clave_operacion = %s", (k,))[0][0]
    comprobar("E1 fn_trabajo_abrir, misma clave: B espera de verdad a A", espero)
    comprobar("E1 fn_trabajo_abrir, misma clave: B recibe el mismo trabajo", b == ("ok", a), f"A={a} B={b}")
    comprobar("E1 un solo trabajo y un solo evento", n_trab == 1 and n_ev == 1, f"trabajos={n_trab} eventos={n_ev}")

    # E2 · fn_movil_enviar, misma clave y mismos datos
    plan, k = nuevo_plan(), str(uuid.uuid4())
    a, b, espero = duelo(enviar(plan, k), enviar(plan, k), uid, esperar=True)
    n_trab = sql("select count(*) from public.trabajos where plan_id = %s", (plan,))[0][0]
    n_ev = sql("select count(*) from public.eventos where clave_operacion = %s", (k,))[0][0]
    comprobar("E2 fn_movil_enviar, misma clave: B espera de verdad a A", espero)
    comprobar("E2 fn_movil_enviar, misma clave: B recibe la misma respuesta", b[0] == "ok" and b[1] == a, f"A={a} B={b}")
    comprobar("E2 un solo trabajo y un solo evento", n_trab == 1 and n_ev == 1, f"trabajos={n_trab} eventos={n_ev}")

    # E3 · claves distintas, planes distintos: no se esperan
    plan_a, plan_b = nuevo_plan(), nuevo_plan()
    ka, kb = str(uuid.uuid4()), str(uuid.uuid4())
    a, b, espero = duelo(abrir(plan_a, ka), abrir(plan_b, kb), uid, esperar=False)
    comprobar("E3 claves distintas: B NO espera a A", not espero and b[0] == "ok", f"B={b}")

    # E4 · claves distintas, mismo plan, regla de 190000: un solo MTO abierto por plan; varias REP, sí
    plan = nuevo_plan()
    ka, kb = str(uuid.uuid4()), str(uuid.uuid4())
    a, b, espero = duelo(abrir(plan, ka, "MTO"), abrir(plan, kb, "MTO"), uid, esperar=False)
    n_trab = sql("select count(*) from public.trabajos where plan_id = %s and estado = 'ABIERTO' and tipo = 'MANTENIMIENTO'", (plan,))[0][0]
    comprobar("E4 mismo plan, dos MTO con claves distintas: B se rechaza y queda un solo MTO abierto", b[0] == "error" and n_trab == 1,
              f"B={b} abiertos={n_trab}")
    comprobar("E4 el rechazo es el índice del MTO abierto (trabajos_uno_abierto_idx), no otro error",
              b[0] == "error" and "trabajos_uno_abierto_idx" in str(b[1]), f"B={b}")
    plan = nuevo_plan()
    ka, kb = str(uuid.uuid4()), str(uuid.uuid4())
    a, b, espero = duelo(abrir(plan, ka, "REP"), abrir(plan, kb, "REP"), uid, esperar=False)
    n_trab = sql("select count(*) from public.trabajos where plan_id = %s and estado = 'ABIERTO' and tipo = 'REPARACION'", (plan,))[0][0]
    comprobar("E4b mismo plan, dos REP con claves distintas: las dos valen (dos averías = dos T)", b[0] == "ok" and n_trab == 2,
              f"B={b} abiertas={n_trab}")
    plan = nuevo_plan()
    ka, kb = str(uuid.uuid4()), str(uuid.uuid4())
    a, b, espero = duelo(abrir(plan, ka, "MTO"), abrir(plan, kb, "REP"), uid, esperar=False)
    n_trab = sql("select count(*) from public.trabajos where plan_id = %s and estado = 'ABIERTO'", (plan,))[0][0]
    comprobar("E4c mismo plan, un MTO y una REP a la vez: las dos valen", b[0] == "ok" and n_trab == 2, f"B={b} abiertos={n_trab}")
    plan = nuevo_plan()
    ka, kb = str(uuid.uuid4()), str(uuid.uuid4())
    a, b, espero = duelo(abrir(plan, ka, "MTO"), abrir(plan, kb, "MTO"), uid, esperar=False)
    kc = kb
    sql("update public.trabajos set estado = 'CERRADO', cerrado_en = now() where plan_id = %s and tipo = 'MANTENIMIENTO'", (plan,))
    r = ejecutar_como(uid, abrir(plan, kc, "MTO"))
    comprobar("E4d la clave rechazada se puede reintentar al cerrarse el MTO: el rechazo no dejó evento", isinstance(r, int) or str(r).isdigit(), f"r={r}")

    # E5 · fn_evento_existente suelta, misma clave: B espera y luego ve el evento de A
    plan, k = nuevo_plan(), str(uuid.uuid4())
    # A abre con la clave k (cerrojo y evento sin confirmar); B pregunta por k con fn_evento_existente.
    a, b, espero = duelo(abrir(plan, k), evento(k), uid, esperar=True, b_como_cliente=False)
    comprobar("E5 fn_evento_existente, misma clave: B espera de verdad a A", espero)
    comprobar("E5 fn_evento_existente ve el evento ya confirmado por A", b == ("ok", str(a)), f"A={a} B={b}")

    # E6 · fn_transporte_prever, misma clave: un solo transporte
    t, k = nuevo_trabajo_terminado(), str(uuid.uuid4())
    a, b, espero = duelo(prever(t, k), prever(t, k), uid, esperar=True)
    n_tr = sql("select count(*) from public.transportes where trabajo_id = %s", (t,))[0][0]
    n_ev = sql("select count(*) from public.eventos where clave_operacion = %s", (k,))[0][0]
    comprobar("E6 fn_transporte_prever, misma clave: B espera de verdad a A", espero)
    comprobar("E6 fn_transporte_prever, misma clave: B recibe el mismo transporte", b == ("ok", a), f"A={a} B={b}")
    comprobar("E6 un solo transporte y un solo evento", n_tr == 1 and n_ev == 1, f"transportes={n_tr} eventos={n_ev}")

    # E7 · fn_transporte_enviar, misma clave: una sola entrega y un solo evento
    t, kp, k = nuevo_trabajo_terminado(), str(uuid.uuid4()), str(uuid.uuid4())
    tr = ejecutar_como(uid, prever(t, kp))
    a, b, espero = duelo(enviar_transporte(tr, k), enviar_transporte(tr, k), uid, esperar=True)
    n_ev = sql("select count(*) from public.eventos where clave_operacion = %s", (k,))[0][0]
    n_ent = sql("select count(*) from public.eventos where clave_operacion = md5(%s::text || ':entrega')::uuid", (k,))[0][0]
    estado = sql("select estado from public.transportes where id = %s", (tr,))[0][0]
    comprobar("E7 fn_transporte_enviar, misma clave: B espera de verdad a A", espero)
    comprobar("E7 fn_transporte_enviar, misma clave: B recibe el mismo resultado", b == ("ok", a), f"A={a} B={b}")
    comprobar("E7 un solo evento de envío, una sola entrega y el transporte en camino",
              n_ev == 1 and n_ent == 1 and estado == "EN_CAMINO", f"eventos={n_ev} entregas={n_ent} estado={estado}")

    # ---- Plan multicentro (#590). Va primero E14, que necesita plan_centros vacía.
    if sql("select to_regclass('public.plan_centros') is null")[0][0]:
        print("OMITIDO E10-E14: falta la migración 20261222110000_plan_centros.sql")
    else:
        # E14 · vuelta atrás con un alta sin confirmar: espera y, al confirmarse el alta, se niega
        if sql("select count(*) from public.plan_centros")[0][0] != 0:
            print("OMITIDO E14: plan_centros ya tiene filas (usa una base nueva para este escenario)")
        else:
            plan, centro, k = nuevo_plan(), centro_de(nuevo_plan()), str(uuid.uuid4())
            a, b, espero = vuelta_con_alta_en_curso(uid, plan, centro, k)
            n_pc = sql("select count(*) from public.plan_centros where plan_id = %s", (plan,))[0][0]
            n_fn = sql("select count(*) from pg_proc where proname in ('fn_plan_centro_anadir', 'fn_plan_centro_quitar')")[0][0]
            comprobar("E14 vuelta con un alta sin confirmar: la vuelta espera de verdad al alta", espero)
            comprobar("E14 la vuelta se niega al ver el alta ya confirmada (no se cuela entre contar y eliminar)",
                      b[0] == "error" and "No se vuelve atrás: plan_centros tiene 1 fila(s)" in str(b[1]), f"B={b}")
            comprobar("E14 la tabla, la fila del alta y las funciones siguen", n_pc == 1 and n_fn == 2, f"filas={n_pc} funciones={n_fn}")

        # E10 · fn_plan_centro_anadir, misma clave y mismos datos
        plan, centro, k = nuevo_plan(), centro_de(nuevo_plan()), str(uuid.uuid4())
        a, b, espero = duelo(anadir_centro(plan, centro, k), anadir_centro(plan, centro, k), uid, esperar=True)
        n_pc = sql("select count(*) from public.plan_centros where plan_id = %s", (plan,))[0][0]
        n_ev = sql("select count(*) from public.eventos where clave_operacion = %s", (k,))[0][0]
        comprobar("E10 fn_plan_centro_anadir, misma clave: B espera de verdad a A", espero)
        comprobar("E10 fn_plan_centro_anadir, misma clave: B recibe la misma cobertura", b == ("ok", a), f"A={a} B={b}")
        comprobar("E10 una sola cobertura y un solo evento", n_pc == 1 and n_ev == 1, f"coberturas={n_pc} eventos={n_ev}")

        # E11 · fn_plan_centro_anadir, misma clave y otros datos
        plan, centro, k = nuevo_plan(), centro_de(nuevo_plan()), str(uuid.uuid4())
        a, b, espero = duelo(anadir_centro(plan, centro, k), anadir_centro(plan, centro, k, "Otra nota ficticia"), uid, esperar=True)
        n_pc = sql("select count(*) from public.plan_centros where plan_id = %s", (plan,))[0][0]
        n_ev = sql("select count(*) from public.eventos where clave_operacion = %s", (k,))[0][0]
        comprobar("E11 fn_plan_centro_anadir, misma clave y otros datos: B espera de verdad a A", espero)
        comprobar("E11 B se rechaza por otros datos (no por «ya cubre ese centro»)",
                  b[0] == "error" and "ya se usó con otros datos" in str(b[1]), f"B={b}")
        comprobar("E11 una sola cobertura y un solo evento", n_pc == 1 and n_ev == 1, f"coberturas={n_pc} eventos={n_ev}")

        # E12 · fn_plan_centro_quitar, misma clave y mismos datos
        plan, centro, ka, k = nuevo_plan(), centro_de(nuevo_plan()), str(uuid.uuid4()), str(uuid.uuid4())
        pc = ejecutar_como(uid, anadir_centro(plan, centro, ka))
        a, b, espero = duelo(quitar_centro(plan, centro, k), quitar_centro(plan, centro, k), uid, esperar=True)
        n_baja = sql("select count(*) from public.plan_centros where plan_id = %s and baja_en is not null", (plan,))[0][0]
        n_ev = sql("select count(*) from public.eventos where clave_operacion = %s", (k,))[0][0]
        comprobar("E12 fn_plan_centro_quitar, misma clave: B espera de verdad a A", espero)
        comprobar("E12 fn_plan_centro_quitar, misma clave: B recibe la misma cobertura", b == ("ok", a) and a == pc, f"alta={pc} A={a} B={b}")
        comprobar("E12 una sola baja y un solo evento", n_baja == 1 and n_ev == 1, f"bajas={n_baja} eventos={n_ev}")

        # E13 · fn_plan_centro_quitar, misma clave y otros datos
        plan, centro, ka, k = nuevo_plan(), centro_de(nuevo_plan()), str(uuid.uuid4()), str(uuid.uuid4())
        ejecutar_como(uid, anadir_centro(plan, centro, ka))
        a, b, espero = duelo(quitar_centro(plan, centro, k), quitar_centro(plan, centro, k, "Otro motivo ficticio"), uid, esperar=True)
        n_baja = sql("select count(*) from public.plan_centros where plan_id = %s and baja_en is not null", (plan,))[0][0]
        n_ev = sql("select count(*) from public.eventos where clave_operacion = %s", (k,))[0][0]
        comprobar("E13 fn_plan_centro_quitar, misma clave y otros datos: B espera de verdad a A", espero)
        comprobar("E13 B se rechaza por otros datos (no por «no cubre ese centro»)",
                  b[0] == "error" and "ya se usó con otros datos" in str(b[1]), f"B={b}")
        comprobar("E13 una sola baja y un solo evento", n_baja == 1 and n_ev == 1, f"bajas={n_baja} eventos={n_ev}")

    print(f"\ntotal {sum(resultados)}/{len(resultados)}")
    sys.exit(0 if all(resultados) else 1)


if __name__ == "__main__":
    main()
