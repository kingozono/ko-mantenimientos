# Estado · SAT-KO

**Actualizado:** 15/12/2026 (tarde) · **Fase:** fase 2 · Piloto: primero el trabajo diario con planes; después, la app entera · Decisiones: `docs/DECISIONES.md` · Tablero: https://github.com/users/kingozono/projects/1

## Cómo se trabaja (desde el 15/12)

- **Claude de trabajo** (chat «SAT-KO GLOBAL»): único lugar de trabajo; decide con administración, encarga, construye, integra y aplica.
- **Proceso según riesgo:** pantallas y textos → pruebas en verde y vista previa; base de datos, permisos y producción → dictamen del revisor independiente, copia del día y «aprobado» de administración. Primero se decide, luego se encarga.
- **Revisor independiente:** Claude personal. **Gemini:** pruebas. **Codex:** apoyo no vinculante. `CLAUDE.md` y `AGENTS.md` se actualizan en #474.

## Hoy en `main` (15/12, hasta `b194f8c`)

- **PC:** «Nuevo trabajo» con el catálogo de 13 tipos (abre MTO y REP) y su arreglo «ya hay uno abierto» (#463, #467); «Seguimiento de hoy» y «Rutas de hoy» para Administración y Oficina (#448, #455); «Lo trae el técnico» en Recibidos (#466); menú e iconos (#445, #458); textos y pruebas (#442, #446, #449, #460, #461, #469).
- **Móvil:** «Siguiente parada» cableada (#427, #428, #451); paradas canceladas (#441, #450, #452–#454); «Ver mapa» y «Navegar» (#456, #459).
- **Base de datos y seguridad:** transporte de equipos, prototipo v2 (#447); pruebas de la cola del móvil y de funciones (#438–#440, #444, #457, #465).
- **Producción:** firma del cliente habilitada; migraciones hasta la 160000 aplicadas; 170000 y 180000 (transporte y «Lo trae el técnico») aplazadas. Restauración #43 hecha y correcta (15/12, 13:42–14:20; la copia aún no incluye fotos ni firmas: #470).

## PR abiertos

| PR | Qué | Estado |
|---|---|---|
| #474 | Pantallas sin dictamen y revisor Claude personal | CI en verde; toca `CLAUDE.md` y `.github/`: necesita «aprobado» |
| #476 | Nuevo trabajo: cantidad prevista del plan y canales REM | CI en verde; pantallas |
| #472 | Fichas de cliente y centro (PC-Q) | CI en verde; pantallas |
| #473 | BD-13: 13 tipos de trabajo (migración) | Borrador; CI en verde; necesita dictamen y «aprobado» |
| #470 | Fotos y firmas en la copia nocturna | Borrador; CI en verde |
| #471, #464 | Diseños anteriores de tipos y trabajos sin plan | Borradores; a cerrar si #473 los sustituye |
| #462 | El técnico reordena sus paradas | Borrador; `pruebas-app` falla |
| #416, #381, #378, #373, #372 | Anteriores al 14/12 | Sin actividad; #416 sustituido por #456 |

## Te toca a ti (administración)

1. Probar la firma del cliente en el móvil real (el de Administración, con la cuenta de técnico).
2. «Aprobado» para #474 y, cuando tenga dictamen, para #473.
3. Decidir cuándo se aplican la 170000 y la 180000.
4. Probar por tandas las pantallas integradas desde el 12/12 (ninguna está validada).

## Próximas fechas (estimadas)

| Hito | Fecha |
|---|---|
| Trabajo diario usable | 22/12/2026 |
| Oficina y migración | 15/01/2027 |
| Los 13 tipos de trabajo | 29/01/2027 |
| Calendario y agendas | 12/02/2027 |
| Paralelo con el Excel y validación | 12/03/2027 |

Estas fechas sustituyen a las de `docs/PLAN.md` (fases 1–5, hasta el 19/02/2027).

## Historial

- **30/11–01/12:** puesta en marcha, reglas en SQL, roles y RLS, web tras Cloudflare Access, primera carga en pruebas (272 planes iguales al Excel), puerta #19 aprobada. Casos A y B en verde con fecha simulada.
- **02/12–08/12:** fichero de pedidos para Líder, salidas, recogida, taller y entrega; copia nocturna cifrada (#35).
- **10/12–12/12:** varios repartos de IA (el último del 12/12: Claude de trabajo construye, Dot revisa); pegatinas, técnico predeterminado, Tipo de SAT, alta de equipos desde el plan.
- **13/12–14/12:** simulador retirado (#376); reestructuración SAT-KO V3 con D01–D23; ruta del técnico, seguridad de funciones y migraciones 040000–110000 en producción (120000–160000, el 15/12).
- El detalle de cada día está en el historial de Git de este archivo.
