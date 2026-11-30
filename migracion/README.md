# Migración

Aquí solo va el **código** del script de carga. Los datos nunca entran en el repositorio.

- Origen: el Excel de control V1.4.0 v7b. Se lee una **copia**; el original no se abre en escritura.
- Destino: la base de datos de Supabase, escritura directa, sin ficheros intermedios en el repositorio.
- El script se prueba con un Excel **ficticio** generado por `generar_excel_ficticio.py` (planes `9001-…`).
- Antes de cargar el primer dato real se tiene que cumplir la puerta de `docs/DECISIONES.md`: acceso con usuario y contraseña, RLS probada y web de pruebas sin acceso público.
- El resultado del cuadre (diferencias por plan) no se sube a GitHub.

## Ficheros

| Fichero | Qué hace |
|---|---|
| `cargar_excel.py` | Lee CONTROL y REGISTRO de una copia del Excel y llama a `migracion.fn_cargar_excel` |
| `generar_excel_ficticio.py` | Crea un Excel ficticio con la misma estructura (cliente 9001), con filas buenas y filas con problemas |
| `pruebas/probar_local.sh` | Postgres temporal + migraciones + pgTAP + prueba de punta a punta de la carga |
| `pruebas/test_carga.py` | La prueba de punta a punta (solo sobre una base vacía) |
| `pruebas/stub_supabase.sql` | Lo mínimo de Supabase (roles, `auth.users`) para aplicar las migraciones en un Postgres sin Supabase |
| `../supabase/migrations/20261130170000_migracion_carga.sql` | La función de carga, en el esquema `migracion` (sin acceso desde la API) |

Dependencias: `pip install -r migracion/requirements.txt`.

## Qué carga

| Del Excel | A la base de datos |
|---|---|
| CONTROL · un plan por fila (cabeceras fila 2, datos desde la 3) | `clientes` (cccc del ID), `centros` (cc del ID), `planes` |
| CONTROL V · Último servicio vigente | un servicio REALIZADO + MANTENIMIENTO con esa fecha (origen MIGRACION), para que el vencimiento parta de la misma fecha que el Excel |
| REGISTRO · un servicio por fila (la fila 3 es el ejemplo y se salta) | `servicios` (origen MIGRACION; albarán, trabajo e incidencias en notas) |

Periodicidad del plan: W (aplicada) y, si está vacía, M. Situación: Y (aplicada) y, si está vacía, K. Si T (Uds.) es un número, el plan va con detalle CANTIDAD; si no, SIN_CANTIDAD con la descripción de S.

No carga todavía (otros encargos): historial de albaranes (#38), correcciones de dirección con historial (#39), zonas (#40), trabajos y equipos de TRABAJOS / EQUIPOS_TRABAJO.

## Cómo es seguro repetirla

- Clientes, centros y planes: alta o actualización; si nada cambió, no se toca.
- Servicios: cada uno lleva una clave (contenido de la fila de REGISTRO, o plan + fecha del último servicio) guardada en `eventos`. Repetir no duplica.
- Si una fila desaparece o cambia en el Excel, su servicio anterior se **anula** (baja lógica + evento) y, si cambió, se crea el nuevo. Solo en los planes que trae la carga y solo servicios creados por la migración: los de la app no se tocan.
- Todo va en una sola transacción: si algo falla, no se guarda nada.
- Si una cabecera de las columnas que se cargan no es la esperada, se para antes de escribir.

## Uso (lo hace quien tiene la conexión; nunca con datos reales en GitHub)

```bash
# 1. Comprobar que las cabeceras del Excel coinciden (las cabeceras no son datos)
python3 migracion/cargar_excel.py RUTA/DEL/EXCEL.xlsm --cabeceras

# 2. Leer y validar, sin base de datos
python3 migracion/cargar_excel.py RUTA/DEL/EXCEL.xlsm --solo-leer --informe RUTA/FUERA/DEL/REPO/informe.txt

# 3. Simulación (carga y deshace) y carga real
export KO_MTO_DB_URL='…'   # cadena de conexión; nunca en el código ni en el chat
python3 migracion/cargar_excel.py RUTA/DEL/EXCEL.xlsm
python3 migracion/cargar_excel.py RUTA/DEL/EXCEL.xlsm --aplicar
```

### Sin conexión directa: exportar por lotes y cargar con el conector

```bash
python3 migracion/cargar_excel.py RUTA/DEL/EXCEL.xlsm --solo-leer --exportar CARPETA/NUEVA/FUERA/DEL/REPO --lote 200
```

Escribe `lote_001.json`, `lote_002.json`… en una carpeta **nueva** y **fuera del repositorio**: el script se niega a escribir dentro del repositorio o en una carpeta que ya existe. Cada lote lleva clientes completos con sus centros, planes y servicios, así que se sostiene solo. Cada lote se carga con `select migracion.fn_cargar_excel(<lote>::jsonb)` desde el conector de Supabase. Repetir un lote no duplica nada. Al acabar, la carpeta se borra.

Por pantalla solo salen totales. El detalle de los avisos (fila e ID de plan) va solo al `--informe`, que el script no deja guardar dentro del repositorio.

## Prueba local

```bash
bash migracion/pruebas/probar_local.sh
```

Necesita Postgres (binarios), pgTAP y `pg_prove`. No usa Supabase ni Docker ni datos reales.
