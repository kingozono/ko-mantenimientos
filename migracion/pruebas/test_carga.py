#!/usr/bin/env python3
"""KO-MTO · Encargo #18 · Prueba de punta a punta de la carga desde el Excel (solo datos ficticios).

Necesita una base de datos VACÍA con las migraciones aplicadas (la crea probar_local.sh)
en KO_MTO_DB_URL. Si encuentra cualquier dato, se para sin tocar nada.

Comprueba:
  - el original no se modifica ni se escribe nada a su lado (fichero en solo lectura);
  - --solo-leer y la simulación no guardan nada;
  - la carga crea clientes, centros, planes y servicios, y fn_vencimientos da lo esperado;
  - repetir la carga no duplica nada;
  - si el Excel cambia, se actualiza lo cambiado y se anula (no se borra) lo que ya no está;
  - cabeceras movidas → la carga se para sin escribir nada;
  - el informe con detalle no puede guardarse dentro del repositorio.
Repositorio público: sin datos reales.
"""
import datetime as dt
import hashlib
import os
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

import openpyxl
import psycopg

AQUI = Path(__file__).resolve().parent
MIGRACION = AQUI.parent
CARGAR = MIGRACION / "cargar_excel.py"
GENERAR = MIGRACION / "generar_excel_ficticio.py"
URL = os.environ["KO_MTO_DB_URL"]
D = dt.date

fallos = 0
total = 0


def comprobar(cond, texto):
    global fallos, total
    total += 1
    print(("ok    " if cond else "FALLO ") + texto)
    if not cond:
        fallos += 1


def ejecutar(*args):
    r = subprocess.run([sys.executable, str(CARGAR), *map(str, args)], capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr


def consulta(sql, *params):
    with psycopg.connect(URL) as con:
        return con.execute(sql, params).fetchall()


def uno(sql, *params):
    return consulta(sql, *params)[0][0]


def huella(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def resultado_carga(salida):
    """Extrae las cifras de la salida del script: {tabla: {clave: n}}."""
    cifras = {}
    for linea in salida.splitlines():
        partes = linea.split(None, 1)
        if len(partes) == 2 and partes[0] in ("clientes", "centros", "planes", "servicios"):
            cifras[partes[0]] = {k: int(v) for k, v in (x.rsplit(" ", 1) for x in partes[1].split(", "))}
    return cifras


def vencimientos(fecha):
    filas = consulta("select plan_id, ultimo_servicio_vigente, periodicidad_aplicada, vencimiento, "
                     "estado, prioridad from public.fn_vencimientos(%s)", fecha)
    return {f[0]: f[1:] for f in filas}


def main():
    # Seguridad: solo sobre una base vacía (nunca sobre una con datos, reales o no).
    if uno("select (select count(*) from public.clientes) + (select count(*) from public.planes)"
           " + (select count(*) from public.servicios)") != 0:
        print("ERROR: la base de datos no está vacía; esta prueba solo se ejecuta en una base temporal")
        return 2

    tmp = Path(tempfile.mkdtemp(prefix="ko-mto-prueba-"))
    carpeta = tmp / "origen"
    carpeta.mkdir()
    excel = carpeta / "control_ficticio.xlsx"
    subprocess.run([sys.executable, str(GENERAR), str(excel)], check=True, capture_output=True)
    os.chmod(excel, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)   # solo lectura
    h0, antes = huella(excel), sorted(os.listdir(carpeta))

    # 1. Solo leer
    rc, out = ejecutar(excel, "--solo-leer")
    comprobar(rc == 0 and "8 planes, 4 centros, 1 clientes, 12 servicios" in out,
              "--solo-leer: 8 planes, 4 centros, 1 cliente y 12 servicios")
    comprobar(out.count("Avisos:") == 1 and "9001-" not in out,
              "por pantalla solo hay totales de avisos, sin IDs de plan")

    # 2. Simulación: no guarda
    rc, out = ejecutar(excel)
    comprobar(rc == 0 and "SIMULACIÓN" in out, "sin --aplicar es una simulación")
    comprobar(uno("select count(*) from public.planes") == 0, "la simulación no guarda nada")

    # 3. Carga
    rc, out = ejecutar(excel, "--aplicar")
    c = resultado_carga(out)
    comprobar(rc == 0 and c.get("planes") == {"nuevos": 8, "actualizados": 0},
              "primera carga: 8 planes nuevos")
    comprobar(c.get("servicios") == {"nuevos": 12, "sin_cambios": 0, "reactivados": 0, "anulados": 0},
              "primera carga: 12 servicios nuevos")
    comprobar(uno("select count(*) from public.centros") == 4 and uno("select count(*) from public.clientes") == 1,
              "1 cliente y 4 centros")
    comprobar(uno("select count(*) from public.servicios where origen <> 'MIGRACION'") == 0,
              "todos los servicios cargados llevan origen MIGRACION")
    comprobar(uno("select count(*) from public.eventos where tipo = 'MIGRACION_SERVICIO'") == 12,
              "cada servicio cargado deja su evento con clave")

    v = vencimientos(D(2026, 12, 2))
    comprobar(v["9001-01-01"][2:4] == (D(2026, 12, 15), "PRÓXIMO"), "9001-01-01 vence 15/12/2026: PRÓXIMO")
    comprobar(v["9001-01-02"][1:4] == (6, D(2026, 9, 30), "VENCIDO"),
              "9001-01-02: «6 meses» y fin de mes → 30/09/2026, VENCIDO (la reparación no renueva)")
    comprobar(v["9001-02-01"][3] == "FALTA FECHA", "9001-02-01 sin último servicio: FALTA FECHA")
    comprobar(v["9001-02-02"][3] == "—", "9001-02-02 de baja: «—»")
    comprobar(v["9001-03-01"][3:5] == ("PARCIAL — COMPLETAR", "P1"),
              "9001-03-01 programada en el pasado con PARCIAL en REGISTRO: PARCIAL — COMPLETAR, P1")
    comprobar(v["9001-03-02"][0] == D(1899, 12, 30) + dt.timedelta(days=46000) and v["9001-03-02"][3] == "PROGRAMADO",
              "9001-03-02: fecha como número de Excel bien leída; programada en el futuro: PROGRAMADO")
    comprobar(v["9001-04-01"][1:4] == (6, D(2026, 12, 1), "VENCIDO"),
              "9001-04-01: la periodicidad confirmada en REGISTRO (6) manda: vence 01/12/2026")
    comprobar(uno("select count(*) from public.servicios where plan_id = '9001-04-02'") == 3,
              "9001-04-02: dos filas idénticas de REGISTRO + último servicio = 3 servicios")
    comprobar(uno("select count(*) from public.planes where id = '9001-09-09'") == 0,
              "el plan de REGISTRO que no está en CONTROL no se crea")
    fila = consulta("select nivel_detalle, cantidad_prevista, validado from public.planes where id = '9001-01-01'")[0]
    comprobar(fila == ("CANTIDAD", 2, True), "9001-01-01: 2 equipos (CANTIDAD) y validado")
    comprobar(uno("select direccion from public.centros where numero = '01'") == "Calle Ficticia 01",
              "la dirección del centro sale de «Dirección que se usa»")

    # 4. Repetir no duplica
    n_ev = uno("select count(*) from public.eventos")
    rc, out = ejecutar(excel, "--aplicar")
    c = resultado_carga(out)
    comprobar(rc == 0 and all(v == 0 for t in ("clientes", "centros", "planes") for v in c[t].values()),
              "repetir: ningún cliente, centro ni plan nuevo o actualizado")
    comprobar(c["servicios"] == {"nuevos": 0, "sin_cambios": 12, "reactivados": 0, "anulados": 0},
              "repetir: los 12 servicios sin cambios")
    comprobar(uno("select count(*) from public.servicios") == 12 and uno("select count(*) from public.eventos") == n_ev,
              "repetir no añade servicios ni eventos")

    # 5. El Excel cambia
    excel2 = tmp / "control_ficticio_v2.xlsx"
    subprocess.run([sys.executable, str(GENERAR), str(excel2), "--variante", "2"], check=True, capture_output=True)
    rc, out = ejecutar(excel2, "--aplicar")
    c = resultado_carga(out)
    comprobar(rc == 0 and c["planes"] == {"nuevos": 0, "actualizados": 1}, "cambio: 1 plan actualizado")
    comprobar(c["servicios"] == {"nuevos": 1, "sin_cambios": 10, "reactivados": 0, "anulados": 2},
              "cambio: 1 servicio nuevo y 2 anulados")
    comprobar(uno("select count(*) from public.servicios") == 13 and uno("select count(*) from public.servicios where anulado") == 2,
              "lo que sale del Excel se anula (baja lógica), no se borra")
    v = vencimientos(D(2026, 12, 2))
    comprobar(v["9001-01-01"][2] == D(2027, 1, 10), "9001-01-01 con el nuevo último servicio: vence 10/01/2027")
    rc, out = ejecutar(excel2, "--aplicar")
    comprobar(resultado_carga(out)["servicios"] == {"nuevos": 0, "sin_cambios": 11, "reactivados": 0, "anulados": 0},
              "repetir la carga cambiada tampoco duplica")

    # 6. Cabeceras movidas → se para sin escribir
    excel3 = tmp / "control_movido.xlsx"
    wb = openpyxl.load_workbook(excel2)
    wb["CONTROL"]["V2"] = "Otra cosa"
    wb.save(excel3)
    antes_planes = consulta("select id, periodicidad_meses from public.planes order by id")
    rc, out = ejecutar(excel3, "--aplicar")
    comprobar(rc == 1 and "CONTROL!V" in out,
              "cabecera inesperada en CONTROL!V: la carga se para")
    comprobar(consulta("select id, periodicidad_meses from public.planes order by id") == antes_planes,
              "y no escribe nada")

    # 7. El informe no puede ir dentro del repositorio
    rc, out = ejecutar(excel, "--solo-leer", "--informe", MIGRACION / "salida" / "informe.txt")
    comprobar(rc == 2 and not (MIGRACION / "salida" / "informe.txt").exists(),
              "el informe con detalle no se guarda dentro del repositorio")

    # 7b. El informe nunca sobrescribe: ni el propio Excel ni un fichero que ya exista
    #     (con el Excel escribible, para que el permiso de solo lectura no oculte el fallo)
    os.chmod(excel, stat.S_IRUSR | stat.S_IWUSR)
    enlace = tmp / "enlace_al_excel.txt"
    enlace.symlink_to(excel)
    rc1, out1 = ejecutar(excel, "--solo-leer", "--informe", excel)
    rc2, out2 = ejecutar(excel, "--solo-leer", "--informe", enlace)
    otro = tmp / "ya_existe.txt"
    otro.write_text("contenido previo")
    rc3, _ = ejecutar(excel, "--solo-leer", "--informe", otro)
    comprobar(rc1 == 2 and "propio Excel" in out1 and rc2 == 2 and huella(excel) == h0,
              "--informe sobre el propio Excel (directo o por enlace) se rechaza y el Excel no cambia")
    comprobar(rc3 == 2 and otro.read_text() == "contenido previo",
              "--informe sobre un fichero que ya existe se rechaza sin sobrescribirlo")
    nuevo = tmp / "informe_nuevo.txt"
    rc4, _ = ejecutar(excel, "--solo-leer", "--informe", nuevo)
    comprobar(rc4 == 0 and "categoría" in nuevo.read_text(encoding="utf-8"),
              "--informe en una ruta nueva se crea con el detalle")
    os.chmod(excel, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)

    # 8. El original sigue intacto
    comprobar(huella(excel) == h0, "el original no ha cambiado (misma huella)")
    comprobar(sorted(os.listdir(carpeta)) == antes, "no se ha escrito nada junto al original")

    os.chmod(excel, stat.S_IRUSR | stat.S_IWUSR)
    for p in tmp.rglob("*"):
        if p.is_file() or p.is_symlink():
            p.unlink()
    for p in sorted(tmp.rglob("*"), reverse=True):
        p.rmdir()
    tmp.rmdir()

    print(f"\n{total - fallos}/{total} comprobaciones correctas")
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
