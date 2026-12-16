# Estado · SAT-KO

**Actualizado:** 15/12/2026 (23:55) · **Fase:** fase 2 · Piloto: primero el trabajo diario con planes; después, la app entera · Decisiones: `docs/DECISIONES.md` · Tablero: https://github.com/users/kingozono/projects/1

## Cómo se trabaja (desde el 15/12)

- **Claude de trabajo** (chat «SAT-KO GLOBAL»): único lugar de trabajo; decide con administración, encarga, construye, integra y aplica.
- **Proceso según riesgo:** pantallas y textos → pruebas en verde y vista previa; base de datos, permisos y producción → dictamen del revisor independiente, copia del día y «aprobado» de administración. Primero se decide, luego se encarga.
- **Revisor independiente:** Claude personal. **Gemini:** pruebas. **Codex:** apoyo no vinculante. `CLAUDE.md` y `AGENTS.md`, al día con #474 y #481.

## Hoy en `main` (15/12, hasta `0658bcb`)

- **PC:** «Nuevo trabajo» con el catálogo de 13 tipos (abre MTO y REP), «ya hay uno abierto», cantidad prevista del plan, canales de REM y, en Mantenimiento, los equipos del plan marcados y «Otros equipos del centro» aparte (#463, #467, #476, #479); fichas de cliente y centro (#472); la ruta sale del taller y vuelve a él (#482); aviso de posible pedido duplicado en «Preparar pedidos» (#483); «Seguimiento de hoy» y «Rutas de hoy» para Administración y Oficina (#448, #455); «Lo trae el técnico» en Recibidos (#466).
- **Móvil:** «Siguiente parada» (#427, #428, #451); paradas canceladas (#441, #450, #452–#454); «Ver mapa» y «Navegar» (#456, #459); el técnico ordena sus paradas (#462).
- **Base de datos:** 13 tipos de trabajo, trabajos sin plan con centro y un solo MTO abierto por plan (#473, migración 190000); transporte de equipos (#447).
- **Método:** pantallas y textos sin dictamen; revisor independiente, Claude personal (#474, #481).
- **Decisiones:** las del día 15/12, con las reglas de plan y centro por tipo, la prueba del campo 24 en Líder y la excepción de la dirección del taller (#478). Las de la noche, en #492.
- **Integrado el 15/12 por la noche:** #478, #479, #481, #482, #483 y #484.

## Producción

- **71 migraciones**, la última `20261215190000_tipos_trabajo` (15/12, 22:05). Igual que `main`. Asesor de seguridad sin avisos nuevos.
- La base ya admite abrir los 13 tipos, pero terminarlos y facturarlos (BD-14, #487) aún no está en producción. Decisión de las 23:00: «Nuevo trabajo» abre solo **MTO, REP y MTP**, los que se pueden cerrar de verdad (PC-T, #486); los otros 10, cuando BD-14 esté aplicada.
- Firma del cliente habilitada. Restauración #43 hecha y correcta (15/12, 14:20); la copia aún no incluye fotos ni firmas (#470).

## Fichero de pedidos y Líder

- **Probado en Líder el 15/12** con pedidos de prueba: el importador lee el campo 24 como **fecha de entrega**, no como serie; ningún campo del 24 al 30 elige la serie y **todo entra en la serie 1**. La numeración de campos del documento del proveedor del ERP no coincide con el programa.
- Hasta que conteste el proveedor (CEESA), el campo 24 sigue con «2» y no se toca el fichero (decisión del 15/12, 22:13). Puede haber más campos desplazados entre el 17 y el 24; se corregirán de una vez, con migración, dictamen y «aprobado».

## PR abiertos

| PR | Qué | Estado |
|---|---|---|
| #487 | BD-14: terminar y facturar los tipos nuevos | Necesita dictamen; hay que ajustarlo a las decisiones de las 23:12 y 23:20 |
| #486 | PC-T: «Nuevo trabajo» con los tipos que se pueden cerrar | Borrador; ajustar a MTO, REP y MTP (23:00) |
| #488 | Pruebas 080 y ensayo E4 con la regla nueva | Necesita dictamen |
| #491 | Teléfonos como enlace en la ficha del cliente | Borrador; pantallas |
| #492 | Decisiones de la noche en `DECISIONES.md` | Necesita dictamen |
| #489 | `CLAUDE.md`: nota de la excepción de la dirección del taller | Necesita dictamen; «aprobado» 22:57 |
| #490 | Nombres de agente retirados → reparto vigente | Necesita dictamen |
| #485 | CI: fijar la versión de la CLI de Supabase | Necesita dictamen y «aprobado» |
| #470 | Fotos y firmas en la copia nocturna | Borrador; NO APROBABLE; lo corrige el chat de PC |
| #381, #378, #373, #372 | Anteriores al 14/12 | Sin actividad |

## Te toca a ti (administración)

1. Consultar a CEESA: versión del importador, orden real de los campos y cómo entrar en la serie 2.
2. «Aprobado» para #485 cuando tenga dictamen (toca `.github/`).
3. Decidir el envío de correo del aviso «listo para entregar» (encargo propio: proveedor, dirección de salida, qué pasa si falla).
4. Probar «Nuevo trabajo» con los equipos del plan marcados (#479), la ruta desde el taller (#482) y el aviso de pedido duplicado (#483), en la vista previa.
5. Probar la firma del cliente en el móvil real y, por tandas, las pantallas integradas desde el 12/12 (ninguna está validada).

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
- **13/12–14/12:** simulador retirado (#376); reestructuración SAT-KO V3 con D01–D23; ruta del técnico, seguridad de funciones y migraciones 040000–110000 en producción.
- **15/12:** un solo chat de trabajo; pantallas sin dictamen (#474); migraciones 120000–190000 en producción (13 tipos de trabajo); restauración #43 correcta; prueba del fichero de pedidos en Líder.
- El detalle de cada día está en el historial de Git de este archivo.
