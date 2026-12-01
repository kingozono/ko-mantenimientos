#!/usr/bin/env python3
"""KO-MTO · Genera un Excel FICTICIO con la estructura del Excel de control V1.4.0 v7b.

Solo planes del cliente ficticio 9001. Sirve para probar `cargar_excel.py` sin datos reales.
Incluye a propósito filas con problemas (ID mal escrito, plan repetido, plan de REGISTRO que no
está en CONTROL, tipo desconocido…) para comprobar que la carga las aparta con un aviso.

Uso:
  python3 migracion/generar_excel_ficticio.py SALIDA.xlsx [--variante 2]

  --variante 2  simula que el Excel ha cambiado: nuevo último servicio en 9001-01-01,
                desaparece una fila de REGISTRO y cambia la periodicidad de 9001-04-01.

El fichero que se genera NUNCA se sube al repositorio (.gitignore y guardia de datos).
Repositorio público: aquí no hay datos reales.
"""
from __future__ import annotations

import argparse
import datetime as dt
import sys
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cargar_excel import (  # noqa: E402
    CONTROL_COLUMNAS, CONTROL_FILA_CABECERAS, CONTROL_HOJA, CONTROL_PRIMERA_FILA,
    REGISTRO_COLUMNAS, REGISTRO_FILA_CABECERAS, REGISTRO_FILA_EJEMPLO, REGISTRO_HOJA,
    REGISTRO_PRIMERA_FILA, letra_a_indice,
)

HOJAS = ["GUÍA", "PANEL", "SEGUIMIENTO", "SECTORES", "MAPA", "BUSCAR", "CONTROL", "REGISTRO",
         "SALIDAS", "HOJA_RUTA", "PARADAS", "TRABAJOS", "EQUIPOS_TRABAJO", "ENVIO_GOOGLE",
         "RESULTADOS_GOOGLE", "CONFIG_RUTAS", "ZONAS", "PROVINCIAS", "HISTORIAL", "LINEAS",
         "CENTROS_INDICIOS", "SAT_SIN_HISTORIAL", "AUDITORIA", "Arbol_zonas", "Zonas_RUTA",
         "Localizador", "Direcciones", "Planes_RUTA", "Alta_zona", "Vinculos", "Consultas_ruta",
         "Catalogo_calculo_V2", "PRUEBAS_V1_2_1", "DATOS_CENTRO"]

# Cabeceras como las del Excel (traspaso §8)
CAB_CONTROL = {
    "A": "ID plan", "B": "Cliente", "C": "Centro / dirección de servicio", "D": "Zona nivel 2",
    "E": "PRIORIDAD", "F": "ESTADO", "G": "Próximo vencimiento", "H": "Días",
    "I": "Fecha programada", "J": "Reclama (S)", "K": "Situación cliente", "L": "Validado",
    "M": "Periodicidad", "N": "Notas", "O": "Teléfono", "P": "Contacto", "Q": "Municipio",
    "R": "CP", "S": "Equipos (último albarán)", "T": "Uds.", "U": "Importe previsto",
    "V": "Último servicio vigente", "W": "Periodicidad aplicada", "X": "Nivel de periodicidad",
    "Y": "Situación aplicada", "AB": "Cód. ERP", "AC": "Nombre comercial",
    "AM": "Zona confirmada (código nivel 3)", "AN": "Zona propuesta (centro de servicio o CP)",
    "AO": "Sector nivel 2 (código)", "AQ": "Estado de la zona",
    "AH": "Último servicio histórico",
    "BB": "Dirección de la ficha (Líder)", "BC": "CP ficha", "BD": "Población ficha",
    "BE": "Aviso sobre la ficha", "BF": "Dirección de la ficha confirmada (S)",
    "BG": "Situación de la dirección", "BH": "Dirección que se usa", "BI": "CP que se usa",
    "BJ": "Población que se usa", "BL": "Dónde se hace",
    "BM": "Dirección real del centro (corrección)", "BN": "CP real", "BO": "Población real",
    "BP": "Quién la da y cuándo",
}
CAB_REGISTRO = {
    "A": "ID plan", "B": "Cliente / centro", "C": "Fecha", "D": "Resultado", "E": "Tipo",
    "F": "Nº albarán", "G": "Importe", "H": "Modelos y uds.", "I": "Nº de serie",
    "J": "Periodicidad confirmada", "K": "Incidencias", "O": "ID trabajo", "P": "Unidades",
}

D = dt.date
CLI = "Cliente ficticio 9001"


def plan(pid, centro, **k):
    """Fila de CONTROL con valores por defecto ficticios."""
    num = pid.split("-")[1]
    fila = {
        "A": pid, "B": CLI, "C": centro, "AB": "9001", "AC": "Ficticio Comercial",
        "Q": "Municipio ficticio", "R": f"000{num}", "O": f"000 000 0{num}", "P": "Persona ficticia",
        "BB": f"Calle Ficha {num}", "BC": f"000{num}", "BD": "Municipio ficticio",
        "BG": "ENVIO LIDER", "BH": f"Calle Ficticia {num}", "BI": f"000{num}", "BJ": "Municipio ficticio",
        "BL": "TALLER", "AN": "99.01.01", "AO": "99.01", "AQ": "PROPUESTA - CENTRO LOCALIZADO",
        "W": 12, "M": 12, "X": "CONFIRMADO", "Y": "ACTIVO", "K": "ACTIVO",
        "E": "P4", "F": "AL DÍA", "G": None, "H": None,   # calculadas: la carga no las usa
    }
    fila.update(k)
    return fila


def filas_control(variante):
    filas = [
        # Caso base: 2 equipos, vence 15/12/2026 (V en fecha de Excel)
        plan("9001-01-01", "Centro ficticio 01", V=D(2026, 1, 10) if variante == 2 else D(2025, 12, 15),
             S="2 x generador ficticio", T=2, L="S"),
        # Mismo centro, otro plan; periodicidad como texto y fin de mes; nombre de centro distinto → aviso
        plan("9001-01-02", "Centro ficticio 01 (bis)", V="31/03/2026", W="6 meses", X="Estimado"),
        # Sin último servicio → FALTA FECHA; equipos sin cantidad
        plan("9001-02-01", "Centro ficticio 02", V=None, S="Equipos de ozono", T=None, BL="CENTRO",
             BG="SIN DIRECCION - FUERA DE RUTA BAJA", BH=None, BI=None, BJ=None),
        # Baja
        plan("9001-02-02", "Centro ficticio 02", V=D(2024, 5, 1), Y="BAJA", K="BAJA",
             BG="SIN DIRECCION - FUERA DE RUTA BAJA", BH=None, BI=None, BJ=None),
        # Programada en el pasado con PARCIAL en REGISTRO; reclama
        plan("9001-03-01", "Centro ficticio 03", V=D(2025, 11, 1), I=D(2026, 11, 20), J="S",
             BG="CORREGIDA A MANO - REVISAR EN LIDER", BM="Calle Corregida 03", BN="00099", BH="Calle Corregida 03", BI="00099"),
        # Programada en el futuro; fecha como número de serie de Excel (46000 = 09/12/2025)
        plan("9001-03-02", "Centro ficticio 03", V=46000, I=D(2026, 12, 20),
             BG="CORREGIDA A MANO - REVISAR EN LIDER", BM="Calle Corregida 03", BN="00099", BH="Calle Corregida 03", BI="00099"),
        # Con periodicidad confirmada en REGISTRO
        plan("9001-04-01", "Centro ficticio 04", V=D(2026, 6, 1), W=6 if variante == 2 else 12,
             X="DOCUMENTADO", AB=None),
        # Nivel desconocido y Uds. no numérica → avisos
        plan("9001-04-02", "Centro ficticio 04", V=D(2026, 2, 28), X="RARO", T="varios"),
        # Problemas: ID mal escrito y plan repetido
        plan("9001-5-1", "Centro ficticio 05", V=D(2026, 1, 1)),
        plan("9001-01-01", "Centro ficticio 01", V=D(2020, 1, 1)),
    ]
    return filas


def filas_registro(variante):
    filas = [
        {"A": "9001-03-01", "B": "Ficticio", "C": D(2026, 11, 21), "D": "PARCIAL", "E": "MANTENIMIENTO",
         "F": "ALB-FICT-1", "K": "Falta un equipo", "O": "T-FICT-1"},
        {"A": "9001-04-01", "C": D(2026, 6, 1), "D": "REALIZADO", "E": "MANTENIMIENTO", "J": 6},
        # Dos filas idénticas: se cargan las dos, cada una con su clave
        {"A": "9001-04-02", "C": D(2026, 2, 28), "D": "REALIZADO", "E": "MANTENIMIENTO"},
        {"A": "9001-04-02", "C": D(2026, 2, 28), "D": "REALIZADO", "E": "MANTENIMIENTO"},
        {"A": "9001-01-02", "C": "15/04/2026", "D": "REALIZADO", "E": "Reparación"},
        # Problemas: plan que no está en CONTROL, tipo desconocido, sin fecha
        {"A": "9001-09-09", "C": D(2026, 3, 1), "D": "REALIZADO", "E": "MANTENIMIENTO"},
        {"A": "9001-01-01", "C": D(2026, 3, 1), "D": "REALIZADO", "E": "REVISION"},
        {"A": "9001-01-01", "C": None, "D": "REALIZADO", "E": "MANTENIMIENTO"},
    ]
    if variante == 2:
        filas.pop(4)   # desaparece la reparación de 9001-01-02
    return filas


def escribir(ws, fila, valores):
    for letra, v in valores.items():
        ws.cell(row=fila, column=letra_a_indice(letra), value=v)


def generar(salida: Path, variante: int = 1):
    # Las cabeceras del generador tienen que pasar la comprobación del script de carga.
    for cabs, columnas in ((CAB_CONTROL, CONTROL_COLUMNAS), (CAB_REGISTRO, REGISTRO_COLUMNAS)):
        for _, (letra, _) in columnas.items():
            assert letra in cabs, f"falta la cabecera {letra}"

    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for h in HOJAS:
        wb.create_sheet(h)
    wb["GUÍA"]["A1"] = "Excel FICTICIO para pruebas de KO-MTO (cliente 9001). Sin datos reales."

    ws = wb[CONTROL_HOJA]
    ws["A1"] = "CONTROL · FICTICIO"
    escribir(ws, CONTROL_FILA_CABECERAS, CAB_CONTROL)
    n = CONTROL_PRIMERA_FILA
    for f in filas_control(variante):
        escribir(ws, n, f)
        n += 1
    n += 2   # filas vacías con formato al final, como en el Excel real
    ws.cell(row=n, column=1, value="")

    ws = wb[REGISTRO_HOJA]
    ws["A1"] = "REGISTRO · FICTICIO"
    escribir(ws, REGISTRO_FILA_CABECERAS, CAB_REGISTRO)
    escribir(ws, REGISTRO_FILA_EJEMPLO, {"A": "9001-00-00", "B": "EJEMPLO", "C": D(2026, 1, 1),
                                         "D": "REALIZADO", "E": "MANTENIMIENTO"})
    n = REGISTRO_PRIMERA_FILA
    for f in filas_registro(variante):
        escribir(ws, n, f)
        n += 1

    salida.parent.mkdir(parents=True, exist_ok=True)
    # Árbol de zonas ficticio (#40): cabeceras en la fila 7, como el Excel
    wz = wb["Arbol_zonas"]
    escribir(wz, 7, {"A": "Código", "B": "Código padre", "C": "Nivel", "D": "Nombre"})
    for i, (cod, padre, niv, nom) in enumerate([("99", None, 1, "Provincia ficticia"),
                                                ("99.01", "99", 2, "Sector ficticio"),
                                                ("99.01.01", "99.01", 3, "Zona ficticia")], start=8):
        escribir(wz, i, {"A": cod, "B": padre, "C": niv, "D": nom})
    wr = wb["Zonas_RUTA"]
    escribir(wr, 7, {"A": "CP", "B": "Provincia", "D": "Código propuesto"})
    escribir(wr, 8, {"A": "99001", "B": "Ficticia", "D": "99.01.01"})
    escribir(wr, 9, {"A": 99002, "B": "Ficticia", "D": "99.01.01"})
    wb.save(salida)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Genera el Excel ficticio de KO-MTO (cliente 9001)")
    ap.add_argument("salida", type=Path, help="fichero .xlsx a crear (fuera del repositorio o en migracion/salida/)")
    ap.add_argument("--variante", type=int, choices=(1, 2), default=1)
    args = ap.parse_args(argv)
    generar(args.salida, args.variante)
    print(f"Excel ficticio generado: {args.salida}")


if __name__ == "__main__":
    main()
