# Decisiones · KO-MTO

Registro de decisiones aprobadas por administración. Una decisión nueva que contradice otra anterior la **sustituye** y lo dice expresamente. Este repositorio es **público**: aquí no se escribe ningún dato real (clientes, centros, direcciones, teléfonos, emails, NIF, códigos de cliente reales, albaranes).

Fuente completa: Maestro v3.1 (aprobado el 30/11/2026), que se custodia fuera del repositorio (ver `docs/maestro/README.md`).

## Decisiones vigentes

| Fecha | Tema | Decisión | Sustituye a |
|---|---|---|---|
| 29/11/2026 | Herramienta | App web propia; el Excel V1.4.0 v7b no se amplía más | — |
| 29/11/2026 | Alojamiento | Supabase gratuito + web en Cloudflare; la ubicación no es criterio | — |
| 29/11/2026 | Móvil | El técnico usa Android | — |
| 29/11/2026 | Equipos | Cuatro formas de detalle (identificados, cantidad, mixto, sin cantidad); ninguna obligatoria | — |
| 29/11/2026 | Renovación | El día en que se termina el último equipo del trabajo | — |
| 29/11/2026 | Rectificación | El técnico rectifica sus registros hasta que la oficina cierra el trabajo; después, solo la oficina. Nunca se borra | — |
| 29/11/2026 | Google | Cuenta de pago con tope de gasto y alertas antes del 15/02/2027 | — |
| 30/11/2026 | Albaranes tardíos | 30 días para que la app proponga la vinculación; después, la oficina vincula a mano, sin renovar otra vez ni mover el vencimiento | — |
| 30/11/2026 | Modelo · número de tablas (A) | **20 tablas**: las 19 de la lista del maestro (clientes, centros, correcciones_centro, planes, equipos, plan_equipos, trabajos, trabajo_alcance, trabajo_equipos, servicios, albaranes, salidas, paradas, rectificaciones, eventos, conflictos, fotos, pedidos_ficheros, zonas) + `usuarios`. El «17» del maestro es una errata | Maestro v3.1 §6 («diecisiete tablas») |
| 30/11/2026 | Modelo · usuarios y trabajo_equipos | Su estructura se justifica al entregar el SQL, con el caso B como prueba | — |
| 30/11/2026 | Repositorio (B) | `kingozono/ko-mantenimientos` es **público**. Sin GitHub Pro. La rama `main` se protege con un ruleset (disponible gratis en repos públicos): PR obligatoria, pruebas en verde, sin borrado ni force-push | Maestro v3.1 §12.1 («privado») |
| 30/11/2026 | Datos en GitHub | **Nunca entra un dato real** en GitHub: ni código, ni pruebas, ni encargos (issues), ni comentarios, ni PR, ni docs, ni logs de Actions. Las pruebas automáticas (pgTAP) usan solo los planes ficticios 9001 | Refuerza §4 del traspaso |
| 30/11/2026 | Pruebas con datos reales | Se prueba con **datos reales** (clientes, centros, equipos, vencimientos y rutas). Solo viven en Supabase | «En desarrollo y pruebas, solo datos ficticios» (traspaso §4) |
| 30/11/2026 | Carga de datos reales | Un script lee el Excel v7b de `02_SISTEMA_VIGENTE` (sin modificarlo) y escribe directo en Supabase, sin pasar por el repositorio. El código del script está en `migracion/`; los datos, nunca | Carga en fase 3 (maestro §10) |
| 30/11/2026 | IA y datos reales | Claude puede trabajar con los datos reales a través del conector de Supabase. Lo que salga de ellos (listados, diferencias, informes) no se copia a GitHub; si hay que guardarlo, va a S4 | «Las IA solo acceden a pruebas» y «datos reales nunca en chats» (traspaso §4) |
| 30/11/2026 | Puerta antes del primer dato real | 1) acceso con usuario y contraseña, altas cerradas; 2) permisos por fila (RLS) funcionando y probados; 3) la web de pruebas sin acceso público. Sin las tres, no se carga nada | Puerta «auditoría y copia» antes de la fase 3 (se adelanta) |
| 30/11/2026 | Google | Solo recibe direcciones, y solo cuando administración pide una ruta | — |
| 30/11/2026 | Organización de Supabase (C) | `ko-mantenimientos-pruebas` en una organización aparte, «King-Ozono Pruebas», para que el permiso del conector no alcance a producción | — |

## Pendiente de confirmar

| Tema | Propuesta | Estado |
|---|---|---|
| Proyecto donde se cargan los datos reales | En `ko-mantenimientos-pruebas` (organización aparte, la única a la que llega el conector). `ko-mantenimientos` (producción) queda vacío y sin IA hasta el arranque real | Propuesta 30/11, sin confirmar |
| Copia del maestro en el repositorio | No se publica el maestro ni el traspaso (contienen nombres de personas, un código de cliente real y rutas del servidor). Las reglas de negocio se resumen en `docs/maestro/README.md` | Propuesta 30/11, sin confirmar |
