#!/usr/bin/env python3
"""KO-MTO · Exportar la carga por lotes (solo datos ficticios, sin base de datos).

Comprueba que:
  - la exportación se niega dentro del repositorio, sobre una carpeta existente y sin --solo-leer;
  - los lotes juntos son exactamente la carga completa, sin repetir nada;
  - cada lote lleva clientes completos y cumple por sí solo lo que exige fn_cargar_excel
    (servicios de planes del lote, centros y planes de clientes del lote);
  - el original no cambia.
Repositorio público: sin datos reales.
"""
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

AQUI = Path(__file__).resolve().parent
MIGRACION = AQUI.parent
sys.path.insert(0, str(MIGRACION))
import cargar_excel  # noqa: E402

fallos = total = 0


def comprobar(cond, texto):
    global fallos, total
    total += 1
    print(("ok     " if cond else "FALLO  ") + texto)
    if not cond:
        fallos += 1


def ejecutar(*args):
    return subprocess.run([sys.executable, str(MIGRACION / "cargar_excel.py"), *map(str, args)],
                          capture_output=True, text=True)


with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    excel = tmp / "ficticio.xlsm"
    subprocess.run([sys.executable, str(MIGRACION / "generar_excel_ficticio.py"), str(excel)], check=True,
                   capture_output=True)
    h = hashlib.sha256(excel.read_bytes()).hexdigest()

    comprobar(ejecutar(excel, "--solo-leer", "--exportar", MIGRACION / "salida_prueba").returncode == 2,
              "1. no exporta dentro del repositorio")
    (tmp / "existe").mkdir()
    comprobar(ejecutar(excel, "--solo-leer", "--exportar", tmp / "existe").returncode == 2,
              "2. no exporta en una carpeta que ya existe")
    comprobar(ejecutar(excel, "--exportar", tmp / "x").returncode == 2, "3. --exportar exige --solo-leer")

    r = ejecutar(excel, "--solo-leer", "--exportar", tmp / "lotes", "--lote", "1")
    comprobar(r.returncode == 0, "4. exporta con --solo-leer en una carpeta nueva")
    lotes = [json.loads(p.read_text(encoding="utf-8")) for p in sorted((tmp / "lotes").glob("lote_*.json"))]
    comprobar(len(lotes) == len({p["id"].split("-")[0] for lote in lotes for p in lote["planes"]}) or len(lotes) == 1,
              f"5. un cliente nunca se parte entre lotes ({len(lotes)} lotes)")

    avisos = cargar_excel.Avisos()
    completo = cargar_excel.leer_excel(excel, avisos)

    def claves(nombre, clave):
        return sorted(clave(x) for lote in lotes for x in lote[nombre])

    comprobar(claves("planes", lambda p: p["id"]) == sorted(p["id"] for p in completo["planes"]),
              "6. todos los planes, una sola vez")
    comprobar(claves("servicios", lambda s: s["clave"]) == sorted(s["clave"] for s in completo["servicios"]),
              "7. todos los servicios, una sola vez")
    comprobar(claves("clientes", lambda c: c["codigo_erp"]) == sorted(c["codigo_erp"] for c in completo["clientes"]),
              "8. todos los clientes, una sola vez")
    comprobar(claves("centros", lambda c: (c["codigo_erp"], c["numero"]))
              == sorted((c["codigo_erp"], c["numero"]) for c in completo["centros"]),
              "9. todos los centros, una sola vez")

    # ID sin ceros a la izquierda y «Dónde se hace» con las palabras del Excel
    comprobar(cargar_excel.rellenar_cliente("1") == "0001" and cargar_excel.rellenar_cliente("12") == "0012",
              "12. el código de cliente se completa a 4 cifras")
    comprobar(cargar_excel.completar_id("9001-01-01", None) == "9001-01-01"
              and cargar_excel.completar_id("9001-01-01", "9001") == "9001-01-01",
              "13. un ID completo no cambia")
    comprobar(cargar_excel.completar_id("901-01-01", "9001") is None
              and cargar_excel.completar_id("901-01-01", None) is None
              and cargar_excel.completar_id("1-1-1", "1") is None,
              "14. un ID corto sin Cód. ERP que lo confirme se aparta")
    comprobar([cargar_excel.mapear_donde(v) for v in ("EN TALLER", "en el centro", "Centro", "", None, "MIXTO")]
              == [("TALLER", True), ("CENTRO", True), ("CENTRO", True), (None, True), (None, True), (None, False)],
              "15. «Dónde se hace»: EN TALLER / EN EL CENTRO reconocidos; MIXTO sin equivalencia")

    # Decisión 01/12: MIXTO → TALLER con nota; EN EL CENTRO → CENTRO (sobre una copia modificada del ficticio)
    import openpyxl
    mod = tmp / "ficticio_mod.xlsm"
    wb = openpyxl.load_workbook(excel, keep_vba=True)
    ws = wb[cargar_excel.CONTROL_HOJA]
    fila_bl = cargar_excel.letra_a_indice("BL")
    filas_plan = [r for r in range(cargar_excel.CONTROL_PRIMERA_FILA, ws.max_row + 1)
                  if cargar_excel.PLAN_ID.match(str(ws.cell(r, 1).value or ""))]
    ws.cell(filas_plan[0], fila_bl, "MIXTO")
    ws.cell(filas_plan[1], fila_bl, "EN EL CENTRO")
    id_mixto, id_centro = ws.cell(filas_plan[0], 1).value, ws.cell(filas_plan[1], 1).value
    wb.save(mod)
    av = cargar_excel.Avisos()
    leido = {p["id"]: p for p in cargar_excel.leer_excel(mod, av)["planes"]}
    comprobar(not any("MIXTO" in c for c in av.resumen())
              and any(extra == "MIXTO" for *_, extra in av.detalle),
              "18. el valor de la celda no sale en el resumen por pantalla; solo en el detalle del informe")
    comprobar(leido[id_mixto]["donde_se_hace"] is None
              and "Dónde se hace en el Excel: MIXTO" in (leido[id_mixto]["notas"] or ""),
              "16. MIXTO queda TALLER (valor por defecto) con el valor del Excel en las notas")
    comprobar(leido[id_centro]["donde_se_hace"] == "CENTRO", "17. EN EL CENTRO se carga como CENTRO")

    # Zonas (#40): árbol aparte en zonas.json, CP agrupados y zona de cada centro
    zj = json.loads((tmp / "lotes" / "zonas.json").read_text(encoding="utf-8"))["zonas"]
    comprobar([z["codigo"] for z in zj] == ["99", "99.01", "99.01.01"]
              and zj[2]["codigos_postales"] == ["99001", "99002"],
              "19. zonas.json: el árbol con sus CP (el CP numérico también, a 5 cifras)")
    comprobar(all(c["zona_codigo"] == "99.01.01" and c["zona_estado"] == "PROPUESTA"
                  for lote in lotes for c in lote["centros"]),
              "20. cada centro con su zona más precisa y su estado")
    comprobar(cargar_excel.estado_zona("CONFIRMADA") == "CONFIRMADA"
              and cargar_excel.estado_zona("SOLO PROVINCIA - CP fuera") == "REVISAR"
              and cargar_excel.estado_zona(None) is None, "21. estado de la zona")

    comprobar([cargar_excel.codigo_zona(v)[0] for v in (48.1, 48.01, 48, "31.01 · Navarra", "31.01 Navarra", "48.10.02")]
              == ["48.10", "48.01", "48", "31.01", "31.01", "48.10.02"],
              "22. códigos de zona: números de Excel y nombre detrás se normalizan")
    comprobar(cargar_excel.codigo_zona("Navarra") == (None, True) and cargar_excel.codigo_zona(None) == (None, False),
              "23. texto sin código: no válido (y se distingue de vacío)")

    comprobar("codigos_postales" not in zj[0] and "codigos_postales" not in zj[1],
              "25. una zona sin CP en la hoja no lleva lista (nunca se manda una lista vacía)")
    # Cabeceras válidas y una fila rechazada: no se manda ningún CP y hay aviso
    mod3 = tmp / "ficticio_cp_malo.xlsm"
    wb3 = openpyxl.load_workbook(excel, keep_vba=True)
    wb3["Zonas_RUTA"].cell(row=10, column=1, value="99003")
    wb3["Zonas_RUTA"].cell(row=10, column=4, value="99.09.09")
    wb3.save(mod3)
    av3 = cargar_excel.Avisos()
    zs3 = cargar_excel.leer_excel(mod3, av3)["zonas"]
    comprobar(all("codigos_postales" not in z for z in zs3)
              and any("no se carga ningún CP" in c for c in av3.resumen()),
              "26. una fila de CP rechazada bloquea la carga de CP (se conservan los ya cargados)")
    # Sin hoja de CP legible, las zonas no llevan «codigos_postales» (la carga conserva los que haya)
    mod2 = tmp / "ficticio_sin_cp.xlsm"
    wb2 = openpyxl.load_workbook(excel, keep_vba=True)
    del wb2["Zonas_RUTA"]
    wb2.save(mod2)
    av2 = cargar_excel.Avisos()
    zs = cargar_excel.leer_excel(mod2, av2)["zonas"]
    comprobar(zs and all("codigos_postales" not in z for z in zs)
              and any("se conservan los CP" in c for c in av2.resumen()),
              "24. sin hoja de CP: las zonas no llevan CP y hay aviso")

    ok = True
    for lote in lotes:
        ids = {p["id"] for p in lote["planes"]}
        cods = {c["codigo_erp"] for c in lote["clientes"]}
        ok &= all(s["plan_id"] in ids for s in lote["servicios"])
        ok &= all(c["codigo_erp"] in cods for c in lote["centros"])
        ok &= all(p.split("-")[0] in cods for p in ids)
    comprobar(ok, "10. cada lote se sostiene solo (clientes completos con sus centros, planes y servicios)")
    comprobar(hashlib.sha256(excel.read_bytes()).hexdigest() == h, "11. el original no cambia")

print(f"\n{total - fallos} de {total} bien")
sys.exit(1 if fallos else 0)
