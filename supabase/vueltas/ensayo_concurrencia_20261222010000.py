#!/usr/bin/env python3
"""Ensayo de DOS SESIONES de la vuelta atrás de 20261222010000 (P1 del revisor sobre c4ed557, #585).

La sesión A deja una operación SIN CONFIRMAR; la sesión B lanza la vuelta atrás tal cual se aplicaría
(`psql -v ON_ERROR_STOP=1 -f supabase/vueltas/vuelta_20261222010000_custodia_traslado.sql`). Escenarios (uno por base):
  baja      A da de baja sin reparar (reciclaje) un equipo de una REP en el taller. B ESPERA a A; A confirma; B se NIEGA
            («Vuelta atrás detenida: 1 trabajo(s)…») y sigue todo lo de la migración: disparador, fn_trabajo_trasladar y
            la protección de facturación (cerrada la REP, fn_pedidos_contenido rechaza su pedido).
  traslado  A abre un MTP enlazado que se lleva el equipo de la REP (traslado). Igual: B espera, A confirma, B se niega
            («… 2 trabajo(s)…»: la REP de origen y el MTP) y
            la REP de origen, cerrada, sigue sin pedido.
  control   A anota algo que NO es histórico (termina el equipo de la REP). B espera, A confirma y la vuelta CORRE
            (muestra que la espera es por el bloqueo, no por la negativa, y que sin histórico la vuelta pasa).
«Espera» se mide con pg_blocking_pids desde una tercera conexión, no con tiempos.

Cada escenario necesita una base NUEVA con todas las migraciones y sin histórico (sin bajas sin reparar ni traslados):
el escenario deja sus filas confirmadas (y «control» deja la migración revertida). Solo en un Postgres local y
desechable con datos ficticios 9001; se niega a correr si no.

Uso (variables estándar de libpq):
    pip install psycopg2-binary
    PGHOST=... PGPORT=... PGUSER=postgres PGDATABASE=postgres python3 -I supabase/vueltas/ensayo_concurrencia_20261222010000.py baja
Salida: una línea por comprobación y «total ok/total». Código de salida 0 solo si todo está bien.
"""
import os
import subprocess
import sys
import threading
import time
import uuid

try:
    import psycopg2
except ImportError:  # pragma: no cover
    sys.exit("Falta psycopg2: pip install psycopg2-binary")

HOSTS_LOCALES = ("", "localhost", "127.0.0.1", "::1")
VARIABLES_QUE_REDIRIGEN = ("PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE")
VUELTA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "vuelta_20261222010000_custodia_traslado.sql")
AUTOR = "00000000-0000-0000-0000-0000000e9851"
APP_B = "vuelta585_sesion_b"


def conectar():
    return psycopg2.connect(connect_timeout=10)


def exigir_base_local_y_ficticia():
    host = os.environ.get("PGHOST", "")
    if not (host in HOSTS_LOCALES or host.startswith("/")):
        sys.exit(f"RECHAZADO: PGHOST='{host}' no es local. Este ensayo solo corre en un Postgres desechable.")
    puestas = [v for v in VARIABLES_QUE_REDIRIGEN if os.environ.get(v)]
    if puestas:
        sys.exit("RECHAZADO: " + ", ".join(puestas) + " puede apuntar a otro servidor.")
    con = conectar()
    con.autocommit = True
    cur = con.cursor()
    cur.execute("select inet_server_addr()::text")
    real = cur.fetchone()[0]
    if real is not None and real.split("/")[0] not in ("127.0.0.1", "::1"):
        con.close()
        sys.exit(f"RECHAZADO: el servidor al que se ha conectado es {real}, no es local.")
    cur.execute("select (select count(*) from public.planes where id not like '9001-%') "
                "+ (select count(*) from public.clientes where codigo_erp is distinct from '9001')")
    ajenos = cur.fetchone()[0]
    con.close()
    if ajenos:
        sys.exit("RECHAZADO: la base tiene datos que no son 9001. No se ejecuta nada.")


ADMIN = None


def sql(consulta, params=None):
    cur = ADMIN.cursor()
    cur.execute(consulta, params)
    return cur.fetchall() if cur.description else None


def clave():
    return str(uuid.uuid4())


def hay_migracion():
    return sql("select exists (select 1 from pg_trigger where tgname = 'trabajo_equipos_guarda_custodia') "
               "and exists (select 1 from pg_proc where proname = 'fn_trabajo_trasladar') "
               "and position('se cierra sin reparar nada' in pg_get_functiondef("
               "'public.fn_pedidos_contenido(bigint[],date,text,integer)'::regprocedure)) > 0")[0][0]


def hay_historico():
    return sql("select exists (select 1 from public.trabajo_equipos where baja_sin_reparar_en is not null "
               "or baja_sin_reparar_motivo is not null or situacion = 'TRASLADADO' or trasladado_a is not null "
               "or traslado_de is not null)")[0][0]


def preparar():
    """Cliente 9001, un centro y dos equipos ficticios nuevos; una REP con el primero recibido en el taller (confirmado)."""
    sql("insert into auth.users (id) values (%s) on conflict (id) do nothing", (AUTOR,))
    sql("insert into public.usuarios (id, nombre, rol, activo) values (%s, 'Oficina ficticia (ensayo)', 'oficina', true) "
        "on conflict (id) do nothing", (AUTOR,))
    sql("insert into public.clientes (codigo_erp, nombre) select '9001', 'Cliente ficticio' "
        "where not exists (select 1 from public.clientes where codigo_erp = '9001')")
    n = sql("select coalesce(max(numero::int), 80) + 1 from public.centros c join public.clientes k on k.id = c.cliente_id "
            "where k.codigo_erp = '9001' and c.numero ~ '^[0-9]+$'")[0][0]
    centro = sql("insert into public.centros (cliente_id, numero, nombre) select id, %s, 'Centro ficticio ensayo' "
                 "from public.clientes where codigo_erp = '9001' returning id", (str(n),))[0][0]
    eq = sql("insert into public.equipos (centro_id, modelo, numero_serie) "
             "select %s, 'Modelo ficticio', 'ENS-585-' || %s || '-' || g from generate_series(1, 2) g returning id",
             (centro, n))
    eq = [r[0] for r in eq]
    rep = sql("select public.fn_trabajo_abrir(%s::uuid, null, 'REP', 'IDENTIFICADOS', null, null, array[%s]::bigint[], "
              "%s::uuid, 'OFICINA', %s)", (clave(), eq[0], AUTOR, centro))[0][0]
    fila = sql("select id from public.trabajo_equipos where trabajo_id = %s and equipo_id = %s and not anulado", (rep, eq[0]))[0][0]
    sql("select public.fn_trabajo_recibir(%s::uuid, %s, null, 'CLIENTE_EN_PERSONA', null, %s::uuid)", (clave(), fila, AUTOR))
    return centro, eq, rep, fila


def operacion_a(escenario, centro, eq, rep, fila):
    if escenario == "baja":
        return ("select public.fn_equipo_baja(%s::uuid, %s, 'RECICLAJE', 'El cliente acepta (ensayo)', %s::uuid)",
                (clave(), eq[0], AUTOR))
    if escenario == "traslado":
        return ("select public.fn_trabajo_abrir(%s::uuid, null, 'MTP', 'IDENTIFICADOS', null, null, array[%s]::bigint[], "
                "%s::uuid, 'OFICINA', %s, %s)", (clave(), eq[0], AUTOR, centro, rep))
    return ("select public.fn_trabajo_equipo_terminar(%s::uuid, %s, current_date, null, %s::uuid)", (clave(), fila, AUTOR))


def duelo(llamada_a):
    """A ejecuta y NO confirma; B lanza la vuelta con psql. Devuelve (código de psql, su salida de errores, si B esperó a A)."""
    con_a = conectar()
    cur_a = con_a.cursor()
    cur_a.execute("select pg_backend_pid()")
    pid_a = cur_a.fetchone()[0]
    obs = conectar()
    obs.autocommit = True
    cur_o = obs.cursor()
    salida = {}

    def lanzar_b():
        env = dict(os.environ, PGAPPNAME=APP_B)
        p = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", VUELTA], env=env,
                           capture_output=True, text=True, timeout=60)
        salida["b"] = (p.returncode, p.stderr)

    try:
        cur_a.execute(*llamada_a)
        cur_a.fetchall()                     # A ya tiene lo suyo hecho y sin confirmar
        hilo = threading.Thread(target=lanzar_b)
        hilo.start()
        espero = False
        limite = time.time() + 15
        while time.time() < limite and hilo.is_alive():
            cur_o.execute("select bool_or(%s = any(pg_blocking_pids(pid))) from pg_stat_activity where application_name = %s",
                          (pid_a, APP_B))
            if cur_o.fetchone()[0]:
                espero = True
                break
            time.sleep(0.05)
        con_a.commit()                       # A confirma: B sigue
        hilo.join(60)
        if hilo.is_alive():
            sys.exit("RECHAZADO: la sesión B no terminó en 60 s")
        return salida["b"][0], salida["b"][1], espero
    finally:
        con_a.close()
        obs.close()


resultados = []


def comprobar(nombre, ok, detalle=""):
    resultados.append(bool(ok))
    print(("ok     " if ok else "FALLA  ") + nombre + (f"  [{detalle}]" if detalle else ""))


def main():
    global ADMIN
    escenario = sys.argv[1] if len(sys.argv) > 1 else ""
    if escenario not in ("baja", "traslado", "control"):
        sys.exit("Uso: ensayo_concurrencia_20261222010000.py baja|traslado|control  (cada uno en una base nueva)")
    exigir_base_local_y_ficticia()
    ADMIN = conectar()
    ADMIN.autocommit = True
    if not hay_migracion():
        sys.exit("RECHAZADO: la base no tiene la migración 20261222010000 aplicada.")
    if hay_historico():
        sys.exit("RECHAZADO: la base ya tiene bajas sin reparar o traslados; usa una base nueva para este escenario.")

    centro, eq, rep, fila = preparar()
    codigo, errores, espero = duelo(operacion_a(escenario, centro, eq, rep, fila))
    primera = next((l for l in errores.splitlines() if "ERROR" in l), "")
    comprobar(f"{escenario}: la vuelta ESPERA de verdad a la operación sin confirmar", espero)

    if escenario == "control":
        comprobar("control: sin histórico, la vuelta corre", codigo == 0 and not hay_migracion(), f"psql={codigo} {primera}")
    else:
        comprobar(f"{escenario}: la vuelta se niega al ver lo ya confirmado (no se cuela entre contar y reponer)",
                  codigo != 0 and f"Vuelta atrás detenida: {1 if escenario == 'baja' else 2} trabajo(s) con equipos dados de baja sin reparar o trasladados" in errores,
                  f"psql={codigo} {primera}")
        comprobar(f"{escenario}: la operación de A quedó confirmada (hay histórico)", hay_historico())
        comprobar(f"{escenario}: siguen el disparador, fn_trabajo_trasladar y el fn_pedidos_contenido de la migración", hay_migracion())
        try:
            sql("select public.fn_trabajo_cerrar(%s::uuid, %s, null, %s::uuid)", (clave(), rep, AUTOR))
            cerrada = "cerrada"
        except psycopg2.Error as e:
            cerrada = "no se cierra: " + str(e).strip().splitlines()[0]
        try:
            sql("select public.fn_pedidos_contenido(array[%s]::bigint[], current_date)", (rep,))
            msg = "(sin error: habría pedido)"
        except psycopg2.Error as e:
            msg = str(e).strip().splitlines()[0]
        comprobar(f"{escenario}: protección de facturación en vigor: la REP cerrada sin reparar no lleva pedido",
                  cerrada == "cerrada" and "se cierra sin reparar nada" in msg, f"{cerrada}; {msg}")

    ok = sum(resultados)
    print(f"total {ok}/{len(resultados)}")
    sys.exit(0 if ok == len(resultados) else 1)


if __name__ == "__main__":
    main()
