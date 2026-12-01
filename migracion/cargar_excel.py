#!/usr/bin/env python3
"""KO-MTO · Encargo #18 · Carga desde el Excel de control V1.4.0 a Supabase.

Lee CONTROL (planes) y REGISTRO (servicios) de una COPIA del Excel y llama a
`migracion.fn_cargar_excel(jsonb)`, que escribe todo en una sola transacción.

Seguridad del original
  - El original solo se abre en modo lectura binaria para copiarlo y calcular su huella.
  - Se trabaja sobre una copia en una carpeta temporal (solo lectura), que se borra al acabar.
  - Al final se comprueba que la huella del original no ha cambiado.
  - openpyxl abre la copia en modo solo lectura y nunca se guarda nada.

Uso
  python3 migracion/cargar_excel.py EXCEL --cabeceras     # muestra las cabeceras de CONTROL y REGISTRO
  python3 migracion/cargar_excel.py EXCEL --solo-leer     # lee y valida, sin base de datos
  python3 migracion/cargar_excel.py EXCEL                 # SIMULACIÓN: carga y deshace (no guarda)
  python3 migracion/cargar_excel.py EXCEL --aplicar       # carga y guarda
  python3 migracion/cargar_excel.py EXCEL --solo-leer --exportar CARPETA [--lote 200]
      # escribe la carga en lotes JSON en una carpeta NUEVA fuera del repositorio, para cargarla
      # con el conector de Supabase (cada lote: migracion.fn_cargar_excel(lote)), sin conexión directa.

  La conexión se toma de la variable de entorno KO_MTO_DB_URL (nunca en el código ni en el chat).
  --informe RUTA guarda el detalle de los avisos (fila e ID de plan) FUERA del repositorio,
  en un fichero NUEVO: si la ruta ya existe (o es el propio Excel), se para sin tocar nada.

Repetir la carga no duplica: clientes, centros y planes se actualizan; los servicios llevan
una clave y lo que ya no está en el Excel se anula (baja lógica), nunca se borra.

Repositorio público: este fichero no contiene datos. La salida por pantalla solo da totales.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import unicodedata
from collections import Counter, OrderedDict
from pathlib import Path

RAIZ_REPO = Path(__file__).resolve().parent.parent

# ---------------------------------------------------------------------------
# Estructura del Excel V1.4.0 v7b (traspaso §8)
# Cada campo: (letra de columna, palabras que tiene que tener la cabecera).
# Si una cabecera no coincide, la carga se para: así una columna movida no
# carga datos en el campo equivocado. Con --cabeceras se ven las del fichero.
# ---------------------------------------------------------------------------

CONTROL_HOJA = "CONTROL"
CONTROL_FILA_CABECERAS = 2
CONTROL_PRIMERA_FILA = 3
CONTROL_COLUMNAS = OrderedDict([
    ("plan_id",               ("A",  ["ID", "PLAN"])),
    ("cliente",               ("B",  ["CLIENTE"])),
    ("centro",                ("C",  ["CENTRO"])),
    ("fecha_programada",      ("I",  ["PROGRAMADA"])),
    ("reclama",               ("J",  ["RECLAMA"])),
    ("situacion_cliente",     ("K",  ["SITUACION"])),
    ("validado",              ("L",  ["VALIDADO"])),
    ("periodicidad",          ("M",  ["PERIODICIDAD"])),
    ("notas",                 ("N",  ["NOTAS"])),
    ("telefono",              ("O",  ["TELEFONO"])),
    ("contacto",              ("P",  ["CONTACTO"])),
    ("municipio",             ("Q",  ["MUNICIPIO"])),
    ("cp",                    ("R",  ["CP"])),
    ("equipos",               ("S",  ["EQUIPOS"])),
    ("uds",                   ("T",  ["UDS"])),
    ("ultimo_servicio",       ("V",  ["SERVICIO", "VIGENTE"])),
    ("periodicidad_aplicada", ("W",  ["PERIODICIDAD", "APLICADA"])),
    ("nivel_periodicidad",    ("X",  ["NIVEL"])),
    ("situacion_aplicada",    ("Y",  ["SITUACION", "APLICADA"])),
    ("zona_confirmada",       ("AM", ["ZONA", "CONFIRMADA"])),
    ("zona_propuesta",        ("AN", ["ZONA", "PROPUESTA"])),
    ("sector",                ("AO", ["SECTOR", "CODIGO"])),
    ("estado_zona",           ("AQ", ["ESTADO", "ZONA"])),
    ("codigo_erp",            ("AB", ["ERP"])),
    ("nombre_comercial",      ("AC", ["COMERCIAL"])),
    ("donde_se_hace",         ("BL", ["DONDE"])),
])
# La dirección que se usa está en el bloque BB–BJ; se busca por su cabecera.
CONTROL_DIRECCION_RANGO = ("BB", "BJ")
CONTROL_DIRECCION_PALABRAS = ["DIRECCION", "USA"]

REGISTRO_HOJA = "REGISTRO"
REGISTRO_FILA_CABECERAS = 2
REGISTRO_FILA_EJEMPLO = 3          # la fila 3 es un ejemplo: no se carga
REGISTRO_PRIMERA_FILA = 4
REGISTRO_COLUMNAS = OrderedDict([
    ("plan_id",      ("A", ["ID", "PLAN"])),
    ("fecha",        ("C", ["FECHA"])),
    ("resultado",    ("D", ["RESULTADO"])),
    ("tipo",         ("E", ["TIPO"])),
    ("albaran",      ("F", ["ALBARAN"])),
    ("periodicidad", ("J", ["PERIODICIDAD"])),
    ("incidencias",  ("K", ["INCIDENCIAS"])),
    ("id_trabajo",   ("O", ["TRABAJO"])),
])

PLAN_ID = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
NIVELES = {"CONFIRMADO", "DOCUMENTADO", "ESTIMADO", "SIN CONFIRMAR"}
RESULTADOS = {"REALIZADO", "PARCIAL", "NO REALIZADO", "REPROGRAMADO"}
TIPOS = {"MANTENIMIENTO", "REPARACION"}
DONDE = {"TALLER", "CENTRO"}
# Textos del Excel para «Dónde se hace» → valor de la base de datos.
DONDE_TEXTOS = {"TALLER": "TALLER", "EN TALLER": "TALLER", "EN EL TALLER": "TALLER",
                "CENTRO": "CENTRO", "EN CENTRO": "CENTRO", "EN EL CENTRO": "CENTRO"}
ID_CORTO = re.compile(r"^([0-9]{1,3})-([0-9]{2})-([0-9]{2})$")
SI = {"S", "SI", "X", "TRUE", "VERDADERO", "1"}

NOTA_ULTIMO_SERVICIO = "Último servicio vigente de CONTROL (Excel V1.4.0)"
NOTA_REGISTRO = "REGISTRO (Excel V1.4.0)"


class ErrorCarga(Exception):
    """Error que para la carga entera."""


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------

def letra_a_indice(letra: str) -> int:
    n = 0
    for c in letra:
        n = n * 26 + (ord(c) - 64)
    return n


def indice_a_letra(n: int) -> str:
    s = ""
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def normalizar(texto) -> str:
    """Mayúsculas, sin acentos ni signos, espacios simples."""
    if texto is None:
        return ""
    t = unicodedata.normalize("NFKD", str(texto))
    t = "".join(c for c in t if not unicodedata.combining(c)).upper()
    return " ".join(re.sub(r"[^A-Z0-9]+", " ", t).split())


def rellenar_cliente(cod: str) -> str:
    """Código de cliente a 4 cifras: el Excel pierde a veces los ceros de la izquierda."""
    return cod.zfill(4)


def completar_id(pid: str | None, erp: str | None) -> str | None:
    """ID de plan completo. Un ID con el cliente de 1-3 cifras solo se completa con ceros si
    el Cód. ERP de la misma fila lo confirma; si no, devuelve None (la fila se aparta)."""
    if not pid:
        return None
    if PLAN_ID.match(pid):
        return pid
    m = ID_CORTO.match(pid)
    if not m or erp is None:
        return None
    cod = rellenar_cliente(m.group(1))
    erp_n = rellenar_cliente(erp) if erp.isdigit() else erp
    return f"{cod}-{m.group(2)}-{m.group(3)}" if erp_n == cod else None


def mapear_donde(valor) -> tuple[str | None, bool]:
    """(valor para la base de datos, reconocido). Vacío → (None, True): queda el valor por defecto."""
    t = normalizar(valor)
    if not t:
        return None, True
    if t in DONDE_TEXTOS:
        return DONDE_TEXTOS[t], True
    return None, False


def cabecera_coincide(cabecera, palabras) -> bool:
    fichas = set(normalizar(cabecera).split())
    return all(p in fichas for p in palabras)


def huella(ruta: Path) -> str:
    h = hashlib.sha256()
    with open(ruta, "rb") as f:
        for bloque in iter(lambda: f.read(1 << 20), b""):
            h.update(bloque)
    return h.hexdigest()


def texto(v) -> str | None:
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = str(v).strip()
    return s or None


def a_fecha(v):
    """Devuelve (fecha | None, válido)."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return None, True
    if isinstance(v, dt.datetime):
        return v.date(), True
    if isinstance(v, dt.date):
        return v, True
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        from openpyxl.utils.datetime import from_excel
        try:
            r = from_excel(v)
            return (r.date() if isinstance(r, dt.datetime) else r), True
        except (ValueError, OverflowError):
            return None, False
    s = str(v).strip()
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y-%m-%d", "%d/%m/%y"):
        try:
            return dt.datetime.strptime(s, fmt).date(), True
        except ValueError:
            pass
    return None, False


def a_meses(v):
    """Periodicidad en meses (1–120). Acepta 12, 12.0, '12', '12 meses'. Devuelve (n | None, válido)."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return None, True
    if isinstance(v, bool):
        return None, False
    if isinstance(v, (int, float)):
        n = int(v) if float(v).is_integer() else None
    else:
        m = re.match(r"^\s*(\d{1,3})(?:[.,]0+)?\b", str(v))
        n = int(m.group(1)) if m else None
    if n is None or not 1 <= n <= 120:
        return None, False
    return n, True


def a_entero(v):
    if v is None or (isinstance(v, str) and not v.strip()):
        return None, True
    if isinstance(v, bool):
        return None, False
    if isinstance(v, (int, float)) and float(v).is_integer() and v >= 0:
        return int(v), True
    s = str(v).strip()
    if s.isdigit():
        return int(s), True
    return None, False


def a_si(v) -> bool:
    if v is True:
        return True
    return normalizar(v) in SI


# ---------------------------------------------------------------------------
# Avisos: por pantalla solo totales; el detalle (con IDs) solo al informe
# ---------------------------------------------------------------------------

class Avisos:
    def __init__(self):
        self.detalle: list[tuple[str, str, int | None, str | None, str]] = []

    def __call__(self, categoria, hoja=None, fila=None, plan=None, extra=""):
        self.detalle.append((categoria, hoja or "", fila, plan, extra))

    def resumen(self) -> Counter:
        return Counter(c for c, *_ in self.detalle)


# ---------------------------------------------------------------------------
# Lectura
# ---------------------------------------------------------------------------

def abrir_copia(copia: Path):
    import openpyxl
    # read_only: no se carga para editar; data_only: valores calculados que guardó Excel.
    return openpyxl.load_workbook(copia, read_only=True, data_only=True, keep_vba=False)


def leer_filas(ws, fila_cab, primera):
    """Devuelve (cabeceras {indice: texto}, iterador de (nº fila, {indice: valor}))."""
    cab = {}
    for fila in ws.iter_rows(min_row=fila_cab, max_row=fila_cab):
        for celda in fila:
            if getattr(celda, "value", None) is not None:
                cab[celda.column] = celda.value

    def filas():
        for n, fila in enumerate(ws.iter_rows(min_row=primera, values_only=True), start=primera):
            yield n, {i + 1: v for i, v in enumerate(fila)}
    return cab, filas()


def comprobar_cabeceras(hoja, cab, columnas):
    errores = []
    indices = {}
    for campo, (letra, palabras) in columnas.items():
        i = letra_a_indice(letra)
        if not cabecera_coincide(cab.get(i), palabras):
            errores.append(f"  {hoja}!{letra} ({campo}): se esperaba una cabecera con "
                           f"{' + '.join(palabras)}; hay «{cab.get(i) or ''}»")
        indices[campo] = i
    if errores:
        raise ErrorCarga("Las cabeceras no coinciden con la estructura esperada "
                         "(revisa con --cabeceras y ajusta CONTROL_COLUMNAS/REGISTRO_COLUMNAS):\n"
                         + "\n".join(errores))
    return indices


def buscar_direccion(cab, avisos):
    ini, fin = (letra_a_indice(x) for x in CONTROL_DIRECCION_RANGO)
    candidatas = [i for i in range(ini, fin + 1) if cabecera_coincide(cab.get(i), CONTROL_DIRECCION_PALABRAS)]
    if len(candidatas) == 1:
        return candidatas[0]
    avisos("columna de dirección no encontrada (o más de una) en BB–BJ: los centros van sin dirección",
           CONTROL_HOJA, CONTROL_FILA_CABECERAS)
    return None


# Bloque de dirección (#39): columnas buscadas por su cabecera entre BB y BP.
DIRECCION_BLOQUE = ("BB", "BP")
DIRECCION_COLUMNAS = {
    "situacion":     ["SITUACION", "DIRECCION"],
    "ficha_dir":     ["DIRECCION", "FICHA", "LIDER"],
    "ficha_cp":      ["CP", "FICHA"],
    "ficha_pob":     ["POBLACION", "FICHA"],
    "usa_dir":       ["DIRECCION", "USA"],
    "usa_cp":        ["CP", "USA"],
    "usa_pob":       ["POBLACION", "USA"],
    "real_dir":      ["DIRECCION", "REAL"],
    "real_cp":       ["CP", "REAL"],
    "real_pob":      ["POBLACION", "REAL"],
}
# «Situación de la dirección» → (procedencia de la corrección, de qué columnas sale, estado_direccion)
SITUACIONES_DIRECCION = [
    ("CORREGIDA A MANO", "MANUAL", "real", "CONFIRMADA"),
    ("ENVIO LIDER", "ENVIO_LIDER", "usa", "CONFIRMADA"),
    ("FICHA CONFIRMADA", "FICHA", "ficha", "CONFIRMADA"),
    ("FICHA POR CONFIRMAR", None, None, "POR CONFIRMAR"),
    ("FICHA REVISAR", None, None, "REVISAR"),
    ("SIN DIRECCION", None, None, "SIN DIRECCION"),
]


def buscar_bloque_direccion(cab, avisos) -> dict:
    ini, fin = (letra_a_indice(x) for x in DIRECCION_BLOQUE)
    cols = {}
    for nombre, palabras in DIRECCION_COLUMNAS.items():
        cand = [i for i in range(ini, fin + 1) if cabecera_coincide(cab.get(i), palabras)]
        if len(cand) == 1:
            cols[nombre] = cand[0]
        else:
            avisos("CONTROL: columna del bloque de dirección no encontrada o repetida (sin correcciones de ese tipo)",
                   CONTROL_HOJA, CONTROL_FILA_CABECERAS, None, nombre)
    return cols


def leer_procedencia(f: dict, cols: dict):
    """(procedencia, corrección {direccion, codigo_postal, poblacion}, estado_direccion, reconocida)."""
    sit = normalizar(f.get(cols["situacion"])) if "situacion" in cols else ""
    if not sit:
        return None, None, None, True
    for prefijo, procedencia, origen, estado in SITUACIONES_DIRECCION:
        if sit.startswith(prefijo):
            if procedencia is None:
                return None, None, estado, True
            g = lambda k: texto(f.get(cols[k])) if k in cols else None  # noqa: E731
            corr = {"direccion": g(f"{origen}_dir"), "codigo_postal": g(f"{origen}_cp"), "poblacion": g(f"{origen}_pob")}
            return procedencia, corr, estado, True
    return None, None, None, False


# Zonas (#40)
ZONA_CODIGO = re.compile(r"^[0-9]{2}(\.[0-9]{2}){0,2}$")
ARBOL_HOJA = "Arbol_zonas"
ARBOL_CABECERAS = {"codigo": ["CODIGO"], "padre": ["CODIGO", "PADRE"], "nivel": ["NIVEL"], "nombre": ["NOMBRE"]}
CP_HOJA = "Zonas_RUTA"
CP_CABECERAS = {"cp": ["CP"], "codigo": ["CODIGO", "PROPUESTO"]}


def codigo_zona(valor):
    """(código normalizado o None, había algo). Corta en el primer espacio o «·» («31.01 · Navarra»)
    y pasa los números de Excel a texto: 48 → «48», 48.1 → «48.10», 48.01 → «48.01»."""
    if valor is None or (isinstance(valor, str) and not valor.strip()):
        return None, False
    if isinstance(valor, bool):
        return None, True
    if isinstance(valor, int):
        t = f"{valor:02d}"
    elif isinstance(valor, float):
        t = f"{int(valor):02d}" if valor.is_integer() else f"{valor:05.2f}"
    else:
        t = re.split(r"[\s·]", str(valor).strip(), maxsplit=1)[0]
    return (t, True) if ZONA_CODIGO.match(t) else (None, True)


def estado_zona(texto_estado: str) -> str | None:
    t = normalizar(texto_estado)
    if not t:
        return None
    if t.startswith("CONFIRMADA"):
        return "CONFIRMADA"
    if t.startswith("PROPUESTA"):
        return "PROPUESTA"
    return "REVISAR"


def _buscar_cabecera(ws, palabras_por_campo: dict, max_fila: int = 15):
    """Fila de cabeceras (la primera que tiene todas) y columna de cada campo (la primera
    coincidencia exacta de palabras; «Código» no se confunde con «Código padre»)."""
    for i, fila in enumerate(ws.iter_rows(min_row=1, max_row=max_fila, values_only=True), start=1):
        fichas = [set(normalizar(v).split()) for v in fila]
        cols = {}
        for campo, palabras in palabras_por_campo.items():
            exactas = [j for j, f in enumerate(fichas) if f == set(palabras)]
            amplias = [j for j, f in enumerate(fichas) if set(palabras) <= f]
            cand = exactas or amplias
            if cand:
                cols[campo] = cand[0]
        if len(cols) == len(palabras_por_campo):
            return i, cols
    return None, None


def leer_zonas(wb, avisos) -> list[dict]:
    if ARBOL_HOJA not in wb.sheetnames:
        avisos(f"ZONAS: no existe la hoja {ARBOL_HOJA} (no se cargan zonas)", ARBOL_HOJA)
        return []
    ws = wb[ARBOL_HOJA]
    fila_cab, cols = _buscar_cabecera(ws, ARBOL_CABECERAS)
    if fila_cab is None:
        avisos("ZONAS: cabeceras del árbol no encontradas (no se cargan zonas)", ARBOL_HOJA)
        return []
    zonas: OrderedDict[str, dict] = OrderedDict()
    for n, fila in enumerate(ws.iter_rows(min_row=fila_cab + 1, values_only=True), start=fila_cab + 1):
        bruto = fila[cols["codigo"]] if cols["codigo"] < len(fila) else None
        cod, habia = codigo_zona(bruto)
        if not habia:
            continue
        if cod is None:
            avisos("ZONAS: código de zona con formato distinto de NN(.NN(.NN)) (fila omitida)", ARBOL_HOJA, n, None, texto(bruto))
            continue
        if cod in zonas:
            avisos("ZONAS: código de zona repetido (se queda la primera fila)", ARBOL_HOJA, n, None, cod)
            continue
        padre, _ = codigo_zona(fila[cols["padre"]])
        nivel, _ = a_entero(fila[cols["nivel"]])
        zonas[cod] = {"codigo": cod, "codigo_padre": padre, "nivel": nivel,
                      "nombre": texto(fila[cols["nombre"]])}
    # Códigos postales de cada zona (solo si la hoja se puede leer)
    if CP_HOJA not in wb.sheetnames:
        avisos(f"ZONAS: no existe la hoja {CP_HOJA} (se conservan los CP ya cargados)", CP_HOJA)
    else:
        wcp = wb[CP_HOJA]
        fc, cc = _buscar_cabecera(wcp, CP_CABECERAS)
        if fc is None:
            # Sin fuente de CP legible: no se manda «codigos_postales» y la carga conserva los que haya.
            avisos("ZONAS: cabeceras de CP no encontradas (se conservan los CP ya cargados)", CP_HOJA)
        else:
            # Se validan todas las filas antes de mandar nada. Nunca se manda una lista vacía: una zona
            # sin CP en la hoja conserva los que tenga. Con alguna fila rechazada no se carga ningún CP.
            cps: dict[str, list[str]] = {}
            rechazadas = 0
            for n, fila in enumerate(wcp.iter_rows(min_row=fc + 1, values_only=True), start=fc + 1):
                cp = texto(fila[cc["cp"]]) if cc["cp"] < len(fila) else None
                bruto = fila[cc["codigo"]] if cc["codigo"] < len(fila) else None
                cod, habia = codigo_zona(bruto)
                if not habia:
                    continue            # vacía, o CP sin zona propuesta: no asigna nada
                cp5 = cp.zfill(5) if cp else None
                if cod is None or cod not in zonas or not cp5 or not re.fullmatch(r"[0-9]{5}", cp5):
                    rechazadas += 1
                    avisos("ZONAS: fila de CP con código de zona desconocido o CP no válido", CP_HOJA, n, None,
                           f"{texto(bruto)} / {cp}")
                    continue
                if cp5 not in cps.setdefault(cod, []):
                    cps[cod].append(cp5)
            if rechazadas:
                avisos("ZONAS: hay filas de CP rechazadas: no se carga ningún CP (se conservan los ya cargados)",
                       CP_HOJA)
            else:
                for cod, lista in cps.items():
                    zonas[cod]["codigos_postales"] = lista
    return list(zonas.values())


def fila_vacia(valores: dict) -> bool:
    return all(v is None or (isinstance(v, str) and not v.strip()) for v in valores.values())


def leer_control(wb, avisos):
    if CONTROL_HOJA not in wb.sheetnames:
        raise ErrorCarga(f"No existe la hoja {CONTROL_HOJA}")
    cab, filas = leer_filas(wb[CONTROL_HOJA], CONTROL_FILA_CABECERAS, CONTROL_PRIMERA_FILA)
    col = comprobar_cabeceras(CONTROL_HOJA, cab, CONTROL_COLUMNAS)
    col_dir = buscar_direccion(cab, avisos)
    cols_bloque = buscar_bloque_direccion(cab, avisos)

    clientes: OrderedDict[str, dict] = OrderedDict()
    centros: OrderedDict[tuple, dict] = OrderedDict()
    planes: OrderedDict[str, dict] = OrderedDict()
    ultimos: dict[str, dt.date] = {}
    H = CONTROL_HOJA

    for n, f in filas:
        if fila_vacia(f):
            continue
        g = lambda campo: f.get(col[campo])  # noqa: E731
        pid_excel = texto(g("plan_id"))
        pid = completar_id(pid_excel, texto(g("codigo_erp")))
        if pid is None:
            avisos("CONTROL: ID de plan vacío o con formato distinto de cccc-cc-pp (fila omitida)", H, n, pid_excel)
            continue
        if pid != pid_excel:
            avisos("CONTROL: ID sin los ceros de la izquierda, completado con el Cód. ERP", H, n, pid)
        if pid in planes:
            avisos("CONTROL: ID de plan repetido (se queda la primera fila)", H, n, pid)
            continue
        cod, num, _ = pid.split("-")

        erp = texto(g("codigo_erp"))
        if erp is not None:
            erp_n = erp.zfill(4) if erp.isdigit() else erp
            if erp_n != cod:
                avisos("CONTROL: Cód. ERP distinto del cliente del ID de plan (fila omitida)", H, n, pid)
                continue

        # Cliente
        nombre_cli = texto(g("cliente")) or texto(g("nombre_comercial"))
        if not nombre_cli:
            avisos("CONTROL: plan sin nombre de cliente (se usa «Cliente cccc»)", H, n, pid)
            nombre_cli = f"Cliente {cod}"
        cli = {"codigo_erp": cod, "nombre": nombre_cli, "nombre_comercial": texto(g("nombre_comercial"))}
        if cod not in clientes:
            clientes[cod] = cli
        elif clientes[cod] != cli:
            avisos("CONTROL: datos del cliente distintos entre sus planes (se queda el primero)", H, n, pid)

        # Centro
        cen = {
            "codigo_erp": cod, "numero": num,
            "nombre": texto(g("centro")),
            "direccion": texto(f.get(col_dir)) if col_dir else None,
            "codigo_postal": texto(g("cp")),
            "poblacion": texto(g("municipio")),
            "telefono": texto(g("telefono")),
            "contacto": texto(g("contacto")),
        }
        procedencia, correccion, estado_dir, reconocida = leer_procedencia(f, cols_bloque)
        if not reconocida:
            avisos("CONTROL: «Situación de la dirección» sin equivalencia (sin corrección)", H, n, pid,
                   normalizar(f.get(cols_bloque.get("situacion"))))
        cen["estado_direccion"] = estado_dir
        # Zona del centro: la más precisa disponible (confirmada > propuesta > sector). Si una de
        # mayor rango trae algo que no es un código válido, aviso y la zona queda «REVISAR».
        zona, invalida = None, False
        for campo in ("zona_confirmada", "zona_propuesta", "sector"):
            cod_z, habia = codigo_zona(g(campo))
            if cod_z:
                zona = cod_z
                break
            if habia:
                invalida = True
                avisos(f"CONTROL: código de zona no válido en «{campo}» (la zona queda REVISAR)", H, n, pid,
                       texto(g(campo)))
        if zona:
            cen["zona_codigo"] = zona
            cen["zona_estado"] = "REVISAR" if invalida else estado_zona(g("estado_zona"))
        cen["procedencia"] = procedencia
        cen["correccion"] = correccion
        if (cod, num) not in centros:
            centros[(cod, num)] = cen
        elif centros[(cod, num)] != cen:
            avisos("CONTROL: datos del centro distintos entre sus planes (se queda el primero)", H, n, pid)

        # Plan
        meses, ok = a_meses(g("periodicidad_aplicada"))
        if meses is None:
            meses2, ok2 = a_meses(g("periodicidad"))
            if meses2 is not None:
                meses = meses2
            elif not (ok and ok2):
                avisos("CONTROL: periodicidad no válida (el plan queda sin periodicidad)", H, n, pid)

        nivel = normalizar(g("nivel_periodicidad")) or None
        if nivel is not None and nivel not in NIVELES:
            avisos("CONTROL: nivel de periodicidad desconocido (queda SIN CONFIRMAR)", H, n, pid)
            nivel = None

        situacion = normalizar(g("situacion_aplicada")) or normalizar(g("situacion_cliente")) or "ACTIVO"

        programada, ok = a_fecha(g("fecha_programada"))
        if not ok:
            avisos("CONTROL: fecha programada no válida (queda vacía)", H, n, pid)

        uds, ok = a_entero(g("uds"))
        if not ok:
            avisos("CONTROL: Uds. no es un número (queda sin cantidad)", H, n, pid)

        donde, reconocido = mapear_donde(g("donde_se_hace"))
        notas = texto(g("notas"))
        if not reconocido:
            # Decisión 01/12/2026: MIXTO (u otro texto) → TALLER, con el valor del Excel en las notas.
            valor = normalizar(g("donde_se_hace"))
            # Categoría fija: el valor de la celda solo va al informe externo (extra), nunca al resumen.
            avisos("CONTROL: «Dónde se hace» sin equivalencia (queda TALLER, con el valor en notas)", H, n, pid, valor)
            nota = f"Dónde se hace en el Excel: {valor}"
            notas = f"{notas}\n{nota}" if notas else nota

        planes[pid] = {
            "id": pid,
            "periodicidad_meses": meses,
            "nivel_periodicidad": nivel,
            "situacion": situacion,
            "reclama": a_si(g("reclama")),
            "validado": a_si(g("validado")),
            "fecha_programada": programada.isoformat() if programada else None,
            "nivel_detalle": "CANTIDAD" if uds is not None else "SIN_CANTIDAD",
            "cantidad_prevista": uds,
            "descripcion_equipos": texto(g("equipos")),
            "donde_se_hace": donde,
            "notas": notas,
        }

        ultimo, ok = a_fecha(g("ultimo_servicio"))
        if not ok:
            avisos("CONTROL: último servicio vigente no es una fecha (el plan queda sin él)", H, n, pid)
        if ultimo:
            ultimos[pid] = ultimo

    return clientes, centros, planes, ultimos


def leer_registro(wb, planes, avisos):
    if REGISTRO_HOJA not in wb.sheetnames:
        raise ErrorCarga(f"No existe la hoja {REGISTRO_HOJA}")
    cab, filas = leer_filas(wb[REGISTRO_HOJA], REGISTRO_FILA_CABECERAS, REGISTRO_PRIMERA_FILA)
    col = comprobar_cabeceras(REGISTRO_HOJA, cab, REGISTRO_COLUMNAS)
    H = REGISTRO_HOJA
    servicios = []
    vistas = Counter()

    for n, f in filas:
        if fila_vacia(f):
            continue
        g = lambda campo: f.get(col[campo])  # noqa: E731
        pid_excel = texto(g("plan_id"))
        pid = pid_excel
        if pid and not PLAN_ID.match(pid):
            m = ID_CORTO.match(pid)
            # En REGISTRO no hay Cód. ERP: se completa solo si el plan completo existe en CONTROL.
            if m and f"{rellenar_cliente(m.group(1))}-{m.group(2)}-{m.group(3)}" in planes:
                pid = f"{rellenar_cliente(m.group(1))}-{m.group(2)}-{m.group(3)}"
                avisos("REGISTRO: ID sin los ceros de la izquierda, completado (plan de CONTROL)", H, n, pid)
        if not pid or not PLAN_ID.match(pid):
            avisos("REGISTRO: ID de plan vacío o con formato distinto (fila omitida)", H, n, pid_excel)
            continue
        if pid not in planes:
            avisos("REGISTRO: plan que no está en CONTROL (fila omitida)", H, n, pid)
            continue
        fecha, ok = a_fecha(g("fecha"))
        if not fecha:
            avisos("REGISTRO: fila sin fecha válida (omitida)", H, n, pid)
            continue
        resultado = normalizar(g("resultado")).replace("NO_REALIZADO", "NO REALIZADO")
        if resultado not in RESULTADOS:
            avisos("REGISTRO: resultado desconocido (fila omitida)", H, n, pid)
            continue
        tipo = normalizar(g("tipo"))
        if tipo not in TIPOS:
            avisos("REGISTRO: tipo distinto de MANTENIMIENTO o REPARACIÓN (fila omitida)", H, n, pid)
            continue
        meses, ok = a_meses(g("periodicidad"))
        if not ok:
            avisos("REGISTRO: periodicidad confirmada no válida (se ignora)", H, n, pid)
        albaran, incid, trabajo = texto(g("albaran")), texto(g("incidencias")), texto(g("id_trabajo"))

        partes = [NOTA_REGISTRO]
        if albaran:
            partes.append(f"Albarán: {albaran}")
        if trabajo:
            partes.append(f"Trabajo: {trabajo}")
        if incid:
            partes.append(f"Incidencias: {incid}")

        contenido = (pid, fecha.isoformat(), tipo, resultado, albaran, meses, incid, trabajo)
        vistas[contenido] += 1   # filas idénticas: cada una con su clave (#1, #2…)
        clave = "REGISTRO|" + json.dumps(contenido, ensure_ascii=False) + f"|#{vistas[contenido]}"

        servicios.append({
            "clave": clave, "plan_id": pid, "tipo": tipo, "resultado": resultado,
            "fecha": fecha.isoformat(), "periodicidad_confirmada": meses,
            "notas": " · ".join(partes), "fuente": "REGISTRO",
        })
    return servicios


def leer_excel(copia: Path, avisos) -> dict:
    wb = abrir_copia(copia)
    try:
        clientes, centros, planes, ultimos = leer_control(wb, avisos)
        servicios = leer_registro(wb, planes, avisos)
        zonas = leer_zonas(wb, avisos)
    finally:
        wb.close()
    if not planes:
        raise ErrorCarga("CONTROL no trae ningún plan válido: no se carga nada")

    # El último servicio vigente de CONTROL entra como servicio REALIZADO + MANTENIMIENTO:
    # así fn_vencimientos parte de la misma fecha que el Excel. La fecha va en la clave:
    # si cambia en el Excel, el anterior se anula y se crea el nuevo.
    for pid, fecha in ultimos.items():
        servicios.append({
            "clave": f"CONTROL.V|{pid}|{fecha.isoformat()}", "plan_id": pid,
            "tipo": "MANTENIMIENTO", "resultado": "REALIZADO", "fecha": fecha.isoformat(),
            "periodicidad_confirmada": None, "notas": NOTA_ULTIMO_SERVICIO, "fuente": "CONTROL",
        })

    # Una zona de centro que no está en el árbol no se carga (la carga de zonas la rechazaría).
    codigos = {z["codigo"] for z in zonas}
    for (cod, num), cen in centros.items():
        if "zona_codigo" in cen and (not zonas or cen["zona_codigo"] not in codigos):
            if zonas:
                avisos("CONTROL: zona del centro que no está en el árbol de zonas (no se toca su zona)",
                       CONTROL_HOJA, None, None, cen["zona_codigo"])
            # Sin información válida de zona: no se manda nada y la carga conserva la que tuviera.
            cen.pop("zona_codigo", None)
            cen.pop("zona_estado", None)

    return {
        "zonas": zonas,
        "clientes": list(clientes.values()),
        "centros": list(centros.values()),
        "planes": list(planes.values()),
        "servicios": servicios,
    }


def mostrar_cabeceras(copia: Path):
    wb = abrir_copia(copia)
    try:
        for hoja, fila, columnas in ((CONTROL_HOJA, CONTROL_FILA_CABECERAS, CONTROL_COLUMNAS),
                                     (REGISTRO_HOJA, REGISTRO_FILA_CABECERAS, REGISTRO_COLUMNAS)):
            if hoja not in wb.sheetnames:
                print(f"{hoja}: no existe")
                continue
            cab, _ = leer_filas(wb[hoja], fila, fila + 1)
            esperadas = {letra_a_indice(l): (c, p) for c, (l, p) in columnas.items()}
            print(f"== {hoja} (cabeceras en la fila {fila})")
            for i in sorted(set(cab) | set(esperadas)):
                marca = ""
                if i in esperadas:
                    campo, palabras = esperadas[i]
                    marca = f"  ← {campo}: " + ("OK" if cabecera_coincide(cab.get(i), palabras) else "NO COINCIDE")
                print(f"  {indice_a_letra(i):>3}  {cab.get(i) or '':<40}{marca}")
    finally:
        wb.close()


# ---------------------------------------------------------------------------
# Base de datos
# ---------------------------------------------------------------------------

def cargar_en_bd(datos: dict, aplicar: bool) -> dict:
    url = os.environ.get("KO_MTO_DB_URL")
    if not url:
        raise ErrorCarga("Falta la variable de entorno KO_MTO_DB_URL (cadena de conexión a la base de datos)")
    import psycopg
    with psycopg.connect(url, autocommit=False) as con:
        with con.cursor() as cur:
            cur.execute("select migracion.fn_cargar_zonas(%s::jsonb)",
                        (json.dumps({"zonas": datos.get("zonas", [])}, ensure_ascii=False),))
            r_zonas = cur.fetchone()[0]
            cur.execute("select migracion.fn_cargar_excel(%s::jsonb)", (json.dumps(datos, ensure_ascii=False),))
            resultado = cur.fetchone()[0]
            cur.execute("select migracion.fn_cargar_zonas(%s::jsonb)",
                        (json.dumps({"centros": datos["centros"]}, ensure_ascii=False),))
            r_centros = cur.fetchone()[0]
            resultado["zonas"] = r_zonas["zonas"]
            resultado["zona_de_centros"] = r_centros["centros"]
        if aplicar:
            con.commit()
        else:
            con.rollback()
    return resultado


# ---------------------------------------------------------------------------
# Exportar por lotes (para cargar con el conector, sin conexión directa)
# ---------------------------------------------------------------------------

def partir_en_lotes(datos: dict, tam_lote: int) -> list[dict]:
    """Parte la carga por clientes: cada lote lleva clientes completos (con sus centros, planes y
    servicios), así cada lote cumple las comprobaciones de fn_cargar_excel por sí solo y la baja
    lógica de servicios de un plan solo depende de su propio lote."""
    planes_de: dict[str, list] = {}
    for p in datos["planes"]:
        planes_de.setdefault(p["id"].split("-")[0], []).append(p)
    lotes: list[dict] = []
    actual: list[str] = []
    n = 0
    for codigo in sorted(planes_de):
        if actual and n + len(planes_de[codigo]) > tam_lote:
            lotes.append(actual)
            actual, n = [], 0
        actual.append(codigo)
        n += len(planes_de[codigo])
    if actual:
        lotes.append(actual)
    salida = []
    for codigos in lotes:
        cods = set(codigos)
        ids = {p["id"] for c in codigos for p in planes_de[c]}
        salida.append({
            "clientes": [c for c in datos["clientes"] if c["codigo_erp"] in cods],
            "centros": [c for c in datos["centros"] if c["codigo_erp"] in cods],
            "planes": [p for p in datos["planes"] if p["id"] in ids],
            "servicios": [s for s in datos["servicios"] if s["plan_id"] in ids],
        })
    return salida


def exportar_lotes(carpeta: Path, datos: dict, tam_lote: int) -> int:
    carpeta.mkdir(parents=True, exist_ok=False)   # carpeta nueva: nunca mezcla con otra exportación
    lotes = partir_en_lotes(datos, tam_lote)
    for i, lote in enumerate(lotes, 1):
        with open(carpeta / f"lote_{i:03d}.json", "x", encoding="utf-8") as f:
            json.dump(lote, f, ensure_ascii=False)
    # Árbol de zonas aparte: se carga antes que los lotes con migracion.fn_cargar_zonas({"zonas": …});
    # después, cada lote con fn_cargar_excel(lote) y fn_cargar_zonas({"centros": lote.centros}).
    with open(carpeta / "zonas.json", "x", encoding="utf-8") as f:
        json.dump({"zonas": datos.get("zonas", [])}, f, ensure_ascii=False)
    return len(lotes)


# ---------------------------------------------------------------------------
# Principal
# ---------------------------------------------------------------------------

def dentro_del_repo(ruta: Path) -> bool:
    try:
        ruta.resolve().relative_to(RAIZ_REPO)
        return True
    except ValueError:
        return False


def escribir_informe(ruta: Path, avisos: Avisos, resultado):
    # "x": solo crea un fichero nuevo; nunca sobrescribe (ni el Excel ni nada).
    with open(ruta, "x", encoding="utf-8") as f:
        f.write(f"KO-MTO · Informe de carga desde el Excel · {dt.datetime.now():%Y-%m-%d %H:%M}\n\n")
        if resultado is not None:
            f.write(json.dumps(resultado, ensure_ascii=False, indent=2) + "\n\n")
        f.write("categoría\thoja\tfila\tplan\tdetalle\n")
        for categoria, hoja, fila, plan, extra in avisos.detalle:
            f.write(f"{categoria}\t{hoja}\t{fila or ''}\t{plan or ''}\t{extra}\n")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Carga del Excel de control V1.4.0 en Supabase (KO-MTO)")
    ap.add_argument("excel", type=Path, help="ruta del Excel (.xlsm o .xlsx); solo se lee")
    modo = ap.add_mutually_exclusive_group()
    modo.add_argument("--cabeceras", action="store_true", help="muestra las cabeceras y sale")
    modo.add_argument("--solo-leer", action="store_true", help="lee y valida, sin base de datos")
    modo.add_argument("--aplicar", action="store_true", help="guarda la carga (sin esto, es una simulación)")
    ap.add_argument("--informe", type=Path, help="fichero con el detalle de avisos (fuera del repositorio)")
    ap.add_argument("--exportar", type=Path,
                    help="con --solo-leer: carpeta NUEVA, fuera del repositorio, donde escribir la carga en lotes JSON")
    ap.add_argument("--lote", type=int, default=200, help="planes por lote al exportar (por defecto 200)")
    args = ap.parse_args(argv)

    original: Path = args.excel
    if not original.is_file():
        print(f"ERROR: no existe el fichero {original}", file=sys.stderr)
        return 2
    if args.informe:
        if dentro_del_repo(args.informe):
            print("ERROR: el informe lleva datos reales y no puede guardarse dentro del repositorio", file=sys.stderr)
            return 2
        if args.informe.exists() or args.informe.is_symlink():
            mismo = args.informe.exists() and os.path.samefile(args.informe, original)
            print("ERROR: " + ("el informe apunta al propio Excel" if mismo else
                               f"ya existe {args.informe}; el informe solo se crea nuevo, nunca sobrescribe"),
                  file=sys.stderr)
            return 2

    if args.exportar:
        if not args.solo_leer:
            print("ERROR: --exportar solo va con --solo-leer", file=sys.stderr)
            return 2
        if dentro_del_repo(args.exportar):
            print("ERROR: la exportación lleva datos reales y no puede guardarse dentro del repositorio", file=sys.stderr)
            return 2
        if args.exportar.exists() or args.exportar.is_symlink():
            print(f"ERROR: ya existe {args.exportar}; la exportación solo se crea en una carpeta nueva", file=sys.stderr)
            return 2
        if args.lote < 1:
            print("ERROR: --lote tiene que ser 1 o más", file=sys.stderr)
            return 2

    huella_original = huella(original)
    tmp = Path(tempfile.mkdtemp(prefix="ko-mto-carga-"))
    try:
        copia = tmp / ("copia" + original.suffix.lower())
        shutil.copyfile(original, copia)
        os.chmod(copia, 0o400)
        if huella(copia) != huella_original:
            raise ErrorCarga("La copia no es idéntica al original")

        if args.cabeceras:
            mostrar_cabeceras(copia)
            return 0

        avisos = Avisos()
        datos = leer_excel(copia, avisos)

        print(f"Leído (copia): {len(datos['zonas'])} zonas, {len(datos['planes'])} planes, {len(datos['centros'])} centros, "
              f"{len(datos['clientes'])} clientes, {len(datos['servicios'])} servicios "
              f"({sum(s['fuente'] == 'REGISTRO' for s in datos['servicios'])} de REGISTRO, "
              f"{sum(s['fuente'] == 'CONTROL' for s in datos['servicios'])} últimos servicios de CONTROL)")
        resumen = avisos.resumen()
        if resumen:
            print("Avisos:")
            for categoria, n in sorted(resumen.items()):
                print(f"  {n:>5}  {categoria}")

        resultado = None
        if not args.solo_leer:
            resultado = cargar_en_bd(datos, args.aplicar)
            print(("CARGA GUARDADA" if args.aplicar else "SIMULACIÓN (no se ha guardado nada)") + ":")
            for tabla, cifras in resultado.items():
                print(f"  {tabla:<10} " + ", ".join(f"{k} {v}" for k, v in cifras.items()))

        if args.exportar:
            n = exportar_lotes(args.exportar, datos, args.lote)
            print(f"Exportado en {n} lotes en {args.exportar}")

        if args.informe:
            escribir_informe(args.informe, avisos, resultado)
            print(f"Detalle de avisos en {args.informe}")
    except ErrorCarga as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        if huella(original) != huella_original:
            print("ERROR: el original ha cambiado durante la carga (¿se guardó en Excel?). "
                  "Repite la carga.", file=sys.stderr)
            return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
