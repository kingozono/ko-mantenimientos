#!/usr/bin/env python3
"""Plan de desarrollo de KO-MTO: milestones, etiquetas e issues.

Uso:
  python3 scripts/plan_github.py md            # regenera docs/PLAN.md
  python3 scripts/plan_github.py crear         # muestra lo que crearía (simulación)
  python3 scripts/plan_github.py crear --si    # crea en GitHub con `gh` (repo kingozono/ko-mantenimientos)

Repositorio público: ningún texto de este fichero contiene datos reales.
Los issues se crean en orden; si uno ya existe con el mismo título, se salta.
"""
import json
import subprocess
import sys
from pathlib import Path

REPO = "kingozono/ko-mantenimientos"
PIE = "\n\n---\n_Repositorio público: en este encargo y en sus comentarios no va ningún dato real._"

ETIQUETAS = {
    "decisión": ("d73a4a", "Necesita la respuesta de administración"),
    "me-toca": ("fbca04", "Administración tiene que hacer algo"),
    "regla": ("0e8a16", "Regla de negocio en SQL"),
    "pantalla": ("1d76db", "Pantalla de PC o Android"),
    "caso": ("5319e7", "Caso de aceptación o prueba"),
    "infra": ("c5def5", "Infraestructura, cuentas y despliegue"),
    "seguridad": ("b60205", "Acceso, permisos, copias"),
    "datos": ("006b75", "Carga y cuadre de datos (sin datos en GitHub)"),
    "puerta": ("000000", "Puerta de control entre fases"),
}

FASES = [
    ("Fase 1 · Núcleo", "2026-12-11",
     "Base de datos, reglas, casos A y B, acceso, permisos y primera carga de datos reales."),
    ("Fase 2 · Piloto", "2027-01-08",
     "Pantallas de oficina y técnico, web privada, modo avión y copia nocturna."),
    ("Fase 3 · Migración", "2027-01-22",
     "Migración completa, historial, direcciones, fotos, cuadre y restauración."),
    ("Fase 4 · Oficina", "2027-02-05",
     "Rutas con Google, PDF, panel y fichero de pedidos para el ERP."),
    ("Fase 5 · Paralelo", "2027-02-19",
     "Dos salidas reales en paralelo, medida y retirada del Excel."),
]

# (fase, título, etiquetas, objetivo, criterios de aceptación)
I = []
def e(fase, titulo, etiquetas, objetivo, criterios):
    I.append({"fase": fase, "titulo": titulo, "etiquetas": etiquetas,
              "objetivo": objetivo, "criterios": criterios})

# ---------------- Fase 1 · Núcleo ----------------
F = 0
e(F, "Proteger main con un ruleset", ["infra", "me-toca"],
  "Que nada entre en main sin PR y sin pruebas en verde.",
  ["Ruleset activo sobre la rama por defecto",
   "PR obligatoria; comprobaciones obligatorias `guardia-datos` y `pruebas-bd`",
   "Borrado y force-push bloqueados",
   "Actions: aprobación obligatoria para PR de colaboradores externos",
   "Prueba: un PR con la guardia en rojo no se puede integrar"])
e(F, "Activar la revisión de Codex", ["infra", "me-toca"],
  "Revisión independiente de cada PR (solo P0 y P1).",
  ["Codex conectado solo a este repositorio",
   "Code review activado",
   "Prueba: el primer PR recibe comentario de Codex"])
e(F, "Organización de pruebas en Supabase y conector", ["infra", "me-toca", "seguridad"],
  "Proyecto de trabajo en una organización aparte, la única a la que llega el conector.",
  ["Organización «King-Ozono Pruebas» (plan Free) con el proyecto `ko-mantenimientos-pruebas`",
   "Contraseña de la base de datos guardada solo en el gestor de contraseñas",
   "Conector de Supabase autorizado solo a esa organización",
   "Prueba: al listar proyectos, Claude solo ve `ko-mantenimientos-pruebas`"])
e(F, "Confirmar destino de los datos reales y publicación del maestro", ["decisión"],
  "Cerrar las dos propuestas pendientes de docs/DECISIONES.md.",
  ["Respuesta: ¿datos reales en `ko-mantenimientos-pruebas` y producción vacía hasta el arranque?",
   "Respuesta: ¿el maestro y el traspaso se quedan fuera del repositorio público?",
   "DECISIONES.md actualizado"])
e(F, "Esquema: 20 tablas con RLS", ["regla", "seguridad"],
  "Migración 0001 con las 20 tablas del modelo v3 (19 + usuarios).",
  ["Migración aplica sin errores en local",
   "RLS activado en las 20 tablas; sin políticas = nadie lee",
   "IDs de plan como texto; baja lógica, sin borrados",
   "`eventos` con clave única de operación",
   "Prueba pgTAP: existen las 20 tablas y todas tienen RLS",
   "Justificación de `usuarios` y `trabajo_equipos` en DECISIONES.md"])
e(F, "Vencimiento con fecha simulada", ["regla"],
  "`fn_vencimientos(p_hoy)` y vista `v_vencimientos`: último servicio vigente, periodicidad aplicada, vencimiento y días.",
  ["Último servicio vigente = albaranes históricos y REALIZADO + MANTENIMIENTO entre 01/01/2000 y la fecha",
   "Periodicidad confirmada en el último servicio gana a la del plan",
   "Estados por días: VENCIDO, PRÓXIMO, AL DÍA; FALTA FECHA; «—» por situación",
   "La vista solo se lee; nadie escribe estos campos"])
e(F, "Casos límite de fechas", ["caso"],
  "Batería de la sección 8 del maestro.",
  ["31/01/2026 + 1 mes = 28/02/2026", "29/02/2028 + 12 meses = 28/02/2029",
   "Días 0 → PRÓXIMO; −1 → VENCIDO; 45 → PRÓXIMO; 46 → AL DÍA",
   "Servicio con fecha futura no cuenta", "Todas en verde en Actions"])
e(F, "Estados con fecha programada", ["regla"],
  "PROGRAMADO, PENDIENTE DE RESULTADO, NO REALIZADO — REPROGRAMAR y PARCIAL — COMPLETAR.",
  ["Programada hoy o después → PROGRAMADO",
   "Programada en el pasado: se mira desde 45 días antes, según la regla",
   "Una prueba por estado con fecha simulada"])
e(F, "Prioridad P1–P4", ["regla"],
  "Prioridad calculada en la vista según la sección 2 del maestro.",
  ["Reclama → P1; pendiente de resultado, no realizado o parcial → P1",
   "ACTIVO vencido y nivel ≠ SIN CONFIRMAR → P1; si no P2",
   "A RECUPERAR → P3; resto P4; sin prioridad en AL DÍA, PROGRAMADO, FALTA FECHA y «—»",
   "Una prueba por rama de la regla"])
e(F, "Trabajos, alcance y equipos (cuatro formas)", ["regla"],
  "Abrir trabajo guardando su alcance; equipos identificados, cantidad, mixto o sin cantidad.",
  ["Funciones: abrir, recoger, identificar, terminar, marcar parcial, ajustar alcance (motivo obligatorio)",
   "Cada operación deja fila en `eventos` con autor",
   "Trabajo completo cuando lo terminado cubre el alcance vigente"])
e(F, "Renovación: último equipo terminado", ["regla"],
  "Solo REALIZADO + MANTENIMIENTO renueva, con la fecha del último equipo terminado.",
  ["Parcial deja PARCIAL — COMPLETAR y conserva el vencimiento",
   "REALIZADO + REPARACIÓN no renueva",
   "Pruebas con fecha simulada"])
e(F, "Caso B · tres previstos, uno identificado", ["caso"],
  "Plan ficticio 9001-01-04, del 02/12 al 05/12/2026.",
  ["02/12: 3 recogidos (1 identificado, 2 sin identificar); vence 15/12/2026",
   "03/12: parcial, quedan 2; vence 15/12/2026",
   "04/12: completo; vence 04/12/2027",
   "05/12: alcance 3 → 2 con motivo; sigue completo; vence 04/12/2027",
   "Resultado de la prueba adjunto como evidencia"])
e(F, "Rectificación", ["regla"],
  "Anular sin borrar y recalcular equipo, trabajo, servicio y vencimiento en una operación.",
  ["Motivo obligatorio; se ve original, autor, fecha y motivo",
   "Recupera el parcial anterior sin crear otro",
   "Técnico: solo sus registros y solo con el trabajo abierto; oficina siempre",
   "Anular un REALIZADO devuelve el vencimiento anterior"])
e(F, "Albaranes del ERP: vinculación", ["regla"],
  "Vincular albaranes al servicio ya registrado.",
  ["Propuesta automática entre recogida y 30 días después de la entrega",
   "Después, vinculación manual con evento y días de retraso",
   "Nunca crea otro servicio ni mueve el vencimiento",
   "Sin servicio que lo explique: servicio nuevo marcado para revisión",
   "Reimportar el mismo fichero: cero cambios"])
e(F, "Caso A · dos equipos identificados", ["caso"],
  "Plan ficticio 9001-01-01, del 02/12 al 10/12/2026, y variante sin cantidad.",
  ["Las cinco filas del caso A con el vencimiento esperado",
   "05/12: rectificación sin duplicar el parcial",
   "10/12: un único mantenimiento completo con su albarán; vence 09/12/2027",
   "Variante sin cantidad: completo el 09/12 y parcial el 03/12",
   "Resultado de la prueba adjunto como evidencia"])
e(F, "Acceso con usuario y contraseña", ["seguridad", "me-toca"],
  "Inicio de sesión con email y contraseña; altas cerradas; roles oficina y técnico.",
  ["Altas públicas desactivadas en Supabase",
   "Tabla `usuarios` enlazada a la cuenta, con rol y activo",
   "Administración da de alta las dos cuentas en el panel (contraseñas fuera del chat)"])
e(F, "Permisos por fila probados", ["seguridad", "caso"],
  "Pruebas pgTAP de RLS para anónimo, técnico y oficina.",
  ["Anónimo no lee ni escribe ninguna tabla",
   "Técnico no ve trabajos ajenos ni rectifica trabajos cerrados",
   "Oficina lee y escribe todo lo previsto",
   "Asesor de seguridad de Supabase sin errores"])
e(F, "Script de carga desde el Excel", ["datos"],
  "Script que lee una copia del Excel de control y escribe en Supabase.",
  ["Lee solo una copia; el original no se abre en escritura",
   "Probado con un Excel ficticio generado por script (planes 9001)",
   "Carga idempotente: repetirla no duplica",
   "Ningún dato ni fichero de datos en el repositorio"])
e(F, "Puerta: primer dato real", ["puerta", "decisión", "me-toca"],
  "Comprobar las condiciones antes de cargar datos reales.",
  ["Acceso con usuario y contraseña funcionando",
   "RLS probada (encargo anterior en verde)",
   "Web de pruebas sin acceso público (o aún sin web)",
   "«Aprobado» expreso de administración en este encargo"])
e(F, "Primera carga real y cuadre con CONTROL", ["datos", "me-toca"],
  "Cargar los datos reales y comparar plan a plan con el Excel a una fecha de corte.",
  ["Carga hecha fuera del repositorio, directo en Supabase",
   "Totales y diferencias explicadas; el informe va a S4, no a GitHub",
   "Aquí solo se anotan cifras agregadas, sin nombres ni IDs reales",
   "Administración revisa las diferencias"])

# ---------------- Fase 2 · Piloto ----------------
F = 1
e(F, "Cloudflare: cuenta y acceso restringido", ["infra", "me-toca", "seguridad"],
  "Web de pruebas solo para usuarios invitados.",
  ["Cuenta de Cloudflare creada por administración",
   "Cloudflare Access delante de la web y de las vistas previas",
   "Prueba: desde una ventana privada sin invitación no se entra"])
e(F, "Despliegue de la web y vistas previas", ["infra"],
  "Cada PR genera una vista previa detrás de Access.",
  ["Despliegue automático desde main", "Vista previa por PR", "Claves solo en el panel de secretos"])
e(F, "Pantalla: inicio de sesión", ["pantalla"],
  "Entrar con email y contraseña en PC y Android.",
  ["Funciona en PC y en Android", "Error claro con contraseña mala", "Cerrar sesión"])
e(F, "Pantalla oficina: vencimientos", ["pantalla"],
  "Lista de planes con estado, vencimiento y prioridad, con filtros.",
  ["Filtros por estado, prioridad y zona", "Orden por prioridad y días", "Datos solo de la vista"])
e(F, "Pantalla oficina: ficha del plan", ["pantalla"],
  "Vencimiento del plan y situación física de los equipos a la vez.",
  ["Ejemplo: «AL DÍA · vence …» y «2 equipos en taller, pendientes de entrega»",
   "Historial de servicios y eventos"])
e(F, "Pantalla oficina: preparar salida", ["pantalla"],
  "Crear una salida con paradas, técnico y orden manual.",
  ["Añadir y ordenar paradas", "Técnico por defecto", "Confirmar una salida no marca trabajos como realizados"])
e(F, "Pantalla oficina: llamadas y aplazamientos", ["pantalla"],
  "Confirmar visitas el día anterior; reprogramar enlazada la que se aplaza.",
  ["Marcar confirmada, sin respuesta o aplazada",
   "La aplazada queda enlazada y visible; las demás conservan su cita"])
e(F, "Pantalla técnico: ruta del día", ["pantalla"],
  "Paradas del día en el móvil, con dirección y enlace a mapas.",
  ["Orden de la salida", "Enlace a Google Maps sin consumir la API", "Usable con una mano"])
e(F, "Pantalla técnico: recogida e identificación", ["pantalla"],
  "Registrar recogida y, si se quiere, identificar equipos (modelo y serie).",
  ["Funciona con las cuatro formas de detalle", "Identificar es opcional"])
e(F, "Pantalla técnico: taller", ["pantalla"],
  "Retomar trabajos en taller aunque la salida esté cerrada; terminar o dejar parcial.",
  ["Lista de trabajos en taller", "Terminar uno y dejar otro pendiente", "Rectificar con motivo"])
e(F, "Pantalla técnico: entrega", ["pantalla"],
  "Registrar la entrega de los equipos al cliente.",
  ["Equipos pasan a entregados", "Ajuste de alcance con motivo si hace falta"])
e(F, "Cola sin conexión", ["regla"],
  "Anotaciones en modo avión con la app cerrada; envío posterior sin duplicar.",
  ["Se ve «pendiente de enviar» y luego «registrada»", "Una sola operación por clave única"])
e(F, "Sesión caducada con anotaciones pendientes", ["regla"],
  "Las anotaciones se conservan hasta volver a identificarse.",
  ["Nada se pierde al caducar", "Se envían tras iniciar sesión"])
e(F, "Conflictos oficina / móvil", ["regla"],
  "Actuación del móvil que llega después de una rectificación de la oficina.",
  ["Se conservan ambas", "Aviso visible para la oficina", "Decide la oficina"])
e(F, "Copia nocturna cifrada en S4 (adelantada)", ["seguridad", "decisión", "me-toca"],
  "Con datos reales desde la fase 1, la copia no puede esperar a la fase 3.",
  ["Decisión: adelantar la copia antes de que el técnico registre trabajo real",
   "Volcado cifrado y fotos en la carpeta restringida de S4; 30 días + último de cada mes",
   "Clave de cifrado solo en el gestor de contraseñas"])
e(F, "Panel: las tres preguntas", ["pantalla"],
  "Dónde está cada equipo, qué queda y cuándo vence, sin llamar al taller.",
  ["Las tres respuestas en una pantalla"])
e(F, "Pruebas del piloto en el Android del técnico", ["caso", "me-toca"],
  "Las seis pruebas de la sección 7 del maestro.",
  ["Aplazamiento enlazado", "Retomar desde taller", "Modo avión con app cerrada",
   "Sesión caducada", "Conflicto con la oficina", "Consulta desde la oficina",
   "Evidencias adjuntas (capturas sin datos reales)"])

# ---------------- Fase 3 · Migración ----------------
F = 2
e(F, "Migración del historial de albaranes", ["datos"],
  "Albaranes históricos y líneas desde 2023 como fuente del último servicio vigente.",
  ["Script probado con datos ficticios", "Carga real fuera del repositorio", "Cuadre de totales"])
e(F, "Correcciones de dirección con historial", ["datos"],
  "Migrar las correcciones de dirección, CP, población y email con su procedencia.",
  ["Prioridad: corregida a mano > envío del ERP > ficha confirmada", "Historial conservado"])
e(F, "Zonas y códigos postales", ["datos", "me-toca"],
  "Árbol de zonas; corregir «31.01» a 31; revisar direcciones pendientes.",
  ["Zona = sector de la dirección de servicio", "Lista de direcciones a revisar para administración"])
e(F, "Fotos (segunda entrega)", ["regla", "pantalla"],
  "Foto de la etiqueta con envío independiente.",
  ["Repetir una subida no duplica el servicio", "Estado de cada foto visible"])
e(F, "Cuadre completo por plan", ["datos", "caso", "me-toca"],
  "Comparar por plan a una fecha de corte común con el Excel.",
  ["Centro, equipos, último servicio, periodicidad, vencimiento, estado y prioridad",
   "Totales y diferencias explicadas; informe en S4", "Aquí solo cifras agregadas"])
e(F, "Prueba de restauración aislada", ["seguridad", "me-toca"],
  "Restaurar una copia en un entorno local sin acceso de IA.",
  ["El técnico entra, retoma un trabajo y abre su foto", "No ve trabajos ajenos",
   "Base restaurada borrada al terminar; informe en S4"])
e(F, "Puerta 2: cifras iguales que el Excel", ["puerta", "decisión"],
  "Administración confirma que las cifras cuadran.",
  ["Todas las diferencias explicadas", "«Aprobado» expreso en este encargo"])

# ---------------- Fase 4 · Oficina ----------------
F = 3
e(F, "Google: cuenta de pago con tope antes del 15/02/2027", ["decisión", "me-toca", "infra"],
  "Activar facturación con tope de gasto y alertas (decisión del 29/11).",
  ["Tope de gasto y alertas configurados por administración", "Clave solo como secreto del servidor"])
e(F, "Comprobar el SKU que registra la ruta", ["infra", "me-toca"],
  "Ver en la consola de Google qué SKU factura la ruta optimizada.",
  ["SKU anotado en DECISIONES.md (se espera Compute Routes Pro)"])
e(F, "Rutas con Google", ["regla", "pantalla"],
  "Orden optimizado de paradas al pedirlo; solo se envían direcciones.",
  ["Nunca teléfonos, emails, NIF ni observaciones",
   "Una simulación nunca se presenta como resultado de Google",
   "Si hay límite: orden manual y enlace a Maps"])
e(F, "Hoja de ruta en PDF", ["pantalla"],
  "PDF de la salida para imprimir.",
  ["Paradas, citas y equipos", "Sirve como plan B si la app cae"])
e(F, "Panel de oficina", ["pantalla"],
  "Resumen de vencimientos, trabajos abiertos y equipos en taller.",
  ["Cifras clave y accesos directos"])
e(F, "Fichero de pedidos para el ERP", ["regla"],
  "Generar el fichero de importación de pedidos (no se escribe en el ERP).",
  ["Serie 2; «Su pedido» SAT [año]; Su Ref. = ID del plan; NIF de dirección C{cliente}X{nn}",
   "21 campos; cp1252; separador `;`; CRLF",
   "Probado con datos ficticios"])
e(F, "Pedidos afectados por una rectificación", ["regla"],
  "Avisar qué fichero de pedidos queda afectado y si está generado o importado.",
  ["Generado: basta regenerar", "Importado: revisar el pedido en el ERP"])
e(F, "Importación de prueba en el ERP", ["caso", "me-toca"],
  "Importar un fichero de prueba, incluida la prueba B pendiente.",
  ["Resultado anotado sin datos reales", "Si falla: procedimiento provisional documentado"])
e(F, "Respuesta del soporte del ERP sobre País y Zona", ["decisión", "me-toca"],
  "Cerrar la consulta pendiente sobre esos dos campos del importador.",
  ["Respuesta anotada en DECISIONES.md"])
e(F, "Exportación semanal a Excel en S4", ["infra"],
  "Copia de consulta para usar si la app cae.",
  ["Fichero semanal en la carpeta restringida", "Nunca en GitHub ni Drive"])
e(F, "Puerta 3: restauración y pedidos comprobados", ["puerta", "decisión"],
  "Condición para empezar la marcha en paralelo.",
  ["Restauración mensual comprobada", "Importación de pedidos aprobada o procedimiento provisional",
   "«Aprobado» expreso en este encargo"])

# ---------------- Fase 5 · Paralelo ----------------
F = 4
e(F, "Salida en paralelo 1", ["caso", "me-toca"],
  "Llevar una salida real a la vez en la app y en el Excel.",
  ["Mismos resultados y vencimientos", "Minutos de gestión anotados", "Datos tecleados dos veces anotados"])
e(F, "Salida en paralelo 2", ["caso", "me-toca"],
  "Segunda salida real en paralelo.",
  ["Mismos resultados y vencimientos", "Minutos y datos dobles anotados"])
e(F, "Casos críticos con datos reales", ["caso"],
  "Casos de las secciones 4, 7 y 8 superados con datos migrados.",
  ["Evidencias guardadas en S4; aquí solo el resultado"])
e(F, "Paso a producción", ["decisión", "seguridad"],
  "Decidir y ejecutar el proyecto definitivo de producción.",
  ["Credenciales de producción solo en manos de administración", "Sin acceso de IA a producción"])
e(F, "Retirada del Excel", ["puerta", "decisión"],
  "Comprobar las cinco condiciones de la sección 11 del maestro.",
  ["Dos salidas en paralelo iguales", "Casos críticos superados", "Diferencias explicadas",
   "Restauración comprobada", "Pedidos aprobados o procedimiento provisional",
   "«Aprobado» expreso en este encargo"])


def cuerpo(i):
    crit = "\n".join(f"- [ ] {c}" for c in i["criterios"])
    return f"**Objetivo.** {i['objetivo']}\n\n**Criterio de aceptación**\n{crit}{PIE}"


def generar_md():
    lineas = ["# Plan de desarrollo · KO-MTO", "",
              "Generado con `python3 scripts/plan_github.py md`. Fechas estimadas, no compromisos.",
              "Supuestos: administración prueba cada entrega en 2 días; festivos de Navidad descontados.", ""]
    n = 0
    for f, (nombre, fecha, desc) in enumerate(FASES):
        d = fecha.split("-")
        lineas += [f"## {nombre} · hasta {d[2]}/{d[1]}/{d[0]}", "", desc, "",
                   "| # | Encargo | Etiquetas |", "|---|---|---|"]
        for i in I:
            if i["fase"] == f:
                n += 1
                lineas.append(f"| {n} | {i['titulo']} | {', '.join(i['etiquetas'])} |")
        lineas.append("")
    Path("docs/PLAN.md").write_text("\n".join(lineas), encoding="utf-8")
    print(f"docs/PLAN.md: {n} encargos en {len(FASES)} fases")


def gh(args, real):
    if not real:
        print("  gh", " ".join(args))
        return ""
    return subprocess.run(["gh", *args], check=True, capture_output=True, text=True).stdout


def api_json(ruta, metodo="GET", datos=None, real=True):
    """Llamada REST (sin GraphQL) con cuerpo JSON por stdin."""
    args = ["gh", "api", "-X", metodo, ruta]
    if datos is not None:
        args += ["--input", "-"]
    if not real:
        print("  ", metodo, ruta, (datos or {}).get("title", (datos or {}).get("name", "")))
        return []
    r = subprocess.run(args, input=json.dumps(datos) if datos is not None else None,
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"Error en {metodo} {ruta}: {r.stdout}{r.stderr}")
    return json.loads(r.stdout) if r.stdout.strip() else {}


def paginado(ruta, real):
    todo, p = [], 1
    while real:
        lote = api_json(f"{ruta}{'&' if '?' in ruta else '?'}per_page=100&page={p}", real=real)
        todo += lote
        if len(lote) < 100:
            break
        p += 1
    return todo


def crear(real):
    hay = {x["name"] for x in paginado(f"repos/{REPO}/labels", real)}
    for nombre, (color, desc) in ETIQUETAS.items():
        datos = {"name": nombre, "color": color, "description": desc}
        if nombre in hay:
            api_json(f"repos/{REPO}/labels/{nombre}", "PATCH", datos, real)
        else:
            api_json(f"repos/{REPO}/labels", "POST", datos, real)
    hitos = {m["title"]: m["number"] for m in paginado(f"repos/{REPO}/milestones?state=all", real)}
    for nombre, fecha, desc in FASES:
        if nombre not in hitos:
            m = api_json(f"repos/{REPO}/milestones", "POST",
                         {"title": nombre, "due_on": f"{fecha}T18:00:00Z", "description": desc}, real)
            hitos[nombre] = m.get("number") if real else 0
    titulos = {x["title"] for x in paginado(f"repos/{REPO}/issues?state=all", real)}
    for i in I:
        if i["titulo"] in titulos:
            continue
        api_json(f"repos/{REPO}/issues", "POST",
                 {"title": i["titulo"], "body": cuerpo(i),
                  "milestone": hitos[FASES[i["fase"]][0]], "labels": i["etiquetas"]}, real)
    print(f"{'Creados' if real else 'Se crearían'}: {len(ETIQUETAS)} etiquetas, "
          f"{len(FASES)} milestones, {len(I)} issues")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "md":
        generar_md()
    elif len(sys.argv) > 1 and sys.argv[1] == "crear":
        crear("--si" in sys.argv)
    else:
        print(__doc__)
