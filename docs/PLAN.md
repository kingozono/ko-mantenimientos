# Plan de desarrollo · KO-MTO

Generado con `python3 scripts/plan_github.py md`. Fechas estimadas, no compromisos.
Supuestos: administración prueba cada entrega en 2 días; festivos de Navidad descontados.

## Fase 1 · Núcleo · hasta 11/12/2026

Base de datos, reglas, casos A y B, acceso, permisos y primera carga de datos reales.

| # | Encargo | Etiquetas |
|---|---|---|
| 1 | Proteger main con un ruleset | infra, me-toca |
| 2 | Activar la revisión de Codex | infra, me-toca |
| 3 | Organización de pruebas en Supabase y conector | infra, me-toca, seguridad |
| 4 | Confirmar destino de los datos reales y publicación del maestro | decisión |
| 5 | Esquema: 20 tablas con RLS | regla, seguridad |
| 6 | Vencimiento con fecha simulada | regla |
| 7 | Casos límite de fechas | caso |
| 8 | Estados con fecha programada | regla |
| 9 | Prioridad P1–P4 | regla |
| 10 | Trabajos, alcance y equipos (cuatro formas) | regla |
| 11 | Renovación: último equipo terminado | regla |
| 12 | Caso B · tres previstos, uno identificado | caso |
| 13 | Rectificación | regla |
| 14 | Albaranes del ERP: vinculación | regla |
| 15 | Caso A · dos equipos identificados | caso |
| 16 | Acceso con usuario y contraseña | seguridad, me-toca |
| 17 | Permisos por fila probados | seguridad, caso |
| 18 | Script de carga desde el Excel | datos |
| 19 | Puerta: primer dato real | puerta, decisión, me-toca |
| 20 | Primera carga real y cuadre con CONTROL | datos, me-toca |

## Fase 2 · Piloto · hasta 08/01/2027

Pantallas de oficina y técnico, web privada, modo avión y copia nocturna.

| # | Encargo | Etiquetas |
|---|---|---|
| 21 | Cloudflare: cuenta y acceso restringido | infra, me-toca, seguridad |
| 22 | Despliegue de la web y vistas previas | infra |
| 23 | Pantalla: inicio de sesión | pantalla |
| 24 | Pantalla oficina: vencimientos | pantalla |
| 25 | Pantalla oficina: ficha del plan | pantalla |
| 26 | Pantalla oficina: preparar salida | pantalla |
| 27 | Pantalla oficina: llamadas y aplazamientos | pantalla |
| 28 | Pantalla técnico: ruta del día | pantalla |
| 29 | Pantalla técnico: recogida e identificación | pantalla |
| 30 | Pantalla técnico: taller | pantalla |
| 31 | Pantalla técnico: entrega | pantalla |
| 32 | Cola sin conexión | regla |
| 33 | Sesión caducada con anotaciones pendientes | regla |
| 34 | Conflictos oficina / móvil | regla |
| 35 | Copia nocturna cifrada en S4 (adelantada) | seguridad, decisión, me-toca |
| 36 | Panel: las tres preguntas | pantalla |
| 37 | Pruebas del piloto en el Android del técnico | caso, me-toca |

## Fase 3 · Migración · hasta 22/01/2027

Migración completa, historial, direcciones, fotos, cuadre y restauración.

| # | Encargo | Etiquetas |
|---|---|---|
| 38 | Migración del historial de albaranes | datos |
| 39 | Correcciones de dirección con historial | datos |
| 40 | Zonas y códigos postales | datos, me-toca |
| 41 | Fotos (segunda entrega) | regla, pantalla |
| 42 | Cuadre completo por plan | datos, caso, me-toca |
| 43 | Prueba de restauración aislada | seguridad, me-toca |
| 44 | Puerta 2: cifras iguales que el Excel | puerta, decisión |

## Fase 4 · Oficina · hasta 05/02/2027

Rutas con Google, PDF, panel y fichero de pedidos para el ERP.

| # | Encargo | Etiquetas |
|---|---|---|
| 45 | Google: cuenta de pago con tope antes del 15/02/2027 | decisión, me-toca, infra |
| 46 | Comprobar el SKU que registra la ruta | infra, me-toca |
| 47 | Rutas con Google | regla, pantalla |
| 48 | Hoja de ruta en PDF | pantalla |
| 49 | Panel de oficina | pantalla |
| 50 | Fichero de pedidos para el ERP | regla |
| 51 | Pedidos afectados por una rectificación | regla |
| 52 | Importación de prueba en el ERP | caso, me-toca |
| 53 | Respuesta del soporte del ERP sobre País y Zona | decisión, me-toca |
| 54 | Exportación semanal a Excel en S4 | infra |
| 55 | Puerta 3: restauración y pedidos comprobados | puerta, decisión |

## Fase 5 · Paralelo · hasta 19/02/2027

Dos salidas reales en paralelo, medida y retirada del Excel.

| # | Encargo | Etiquetas |
|---|---|---|
| 56 | Salida en paralelo 1 | caso, me-toca |
| 57 | Salida en paralelo 2 | caso, me-toca |
| 58 | Casos críticos con datos reales | caso |
| 59 | Paso a producción | decisión, seguridad |
| 60 | Retirada del Excel | puerta, decisión |
