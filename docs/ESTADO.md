# Estado · SAT-KO

**Actualizado:** 22/12/2026 (tarde); las secciones de debajo de «Hoy (22/12)» son la foto del 16/12 y se conservan como historia · **Fase:** fase 2 · Piloto: primero el trabajo diario con planes; después, la app entera · Decisiones: `docs/DECISIONES.md` · Tablero: https://github.com/users/kingozono/projects/1

## Hoy (22/12)

### Producción

- **85 migraciones**, iguales que `main` (`a5d15a7`).
- **21/12:** `20261221110000_recibir_trabajo_en_centro` (#554).
- **22/12, hacia las 12:20**, con el «aprobado» de administración y la copia del día:
  - `20261221090000_registro_jornada` (#547): el fichaje está creado, pero **APAGADO**;
  - `20261221095000_preparar_pedidos_sin_plan` (#553);
  - `20261221120000_baja_equipos` (#576);
  - `20261221125000_urgencia_trabajos` (#544).
- Comprobado por md5 que el texto de las cuatro es idéntico al de `main`. El asesor de seguridad no dio avisos nuevos de otro tipo.

### Integrado del 21 al 22/12 (solo pantallas)

- #582, #583, #584, #586, #587, #589, #591 (el menú «Agenda Planes» pasa a llamarse «Planes SAT») y #594 (bloque Planes de la ficha del centro: Tipo de SAT, vencimiento, equipos y otros datos).
- **#594 se integró sin la revisión de Codex**, que no tenía cupo. Lo decidió expresamente administración a las 13:29.
- También se integraron el 21/12 #548 (coberturas y piezas cambiadas), #574, #575, #577, #578, #580 y #581, y los PR con base de datos de la lista de Producción.

### PR abiertos

| PR | Qué | En qué punto está |
|---|---|---|
| #593 | Fichaje: UPDATE sin WHERE (es el error de `pg_safeupdate` en producción) | Revisa ChatGPT de trabajo |
| #585 | Custodia 2A | Dictamen pendiente de ChatGPT personal sobre `4d9592f`. El APROBABLE anterior, sobre `cc86fc3`, no vale |
| #595 | Entrega por mensajería | Revisa Claude personal. Se aplica **después del #585**, porque los dos redefinen `fn_movil_ejecutar` |
| #579 | Ciclo anclado | Dictamen pendiente de ChatGPT de trabajo sobre `2a40d6e` |
| #592 | Mapa de Planes SAT | Revisa Claude personal; se está cambiando |
| #588 | Expediente SAT, fase 1 | Borrador |
| #590 | Plan multicentro, fase 1 | Borrador |
| #549 | Taller PC, encargo 2 | Hay que revisar si sigue vigente |

**Orden de aplicación previsto:** 593 → 585 → 595 → 579. Los borradores (#588 y #590) irán después, cuando los apruebe administración.

**Cerrados el 22/12 (13:42), por decisión de administración:** #372 y #551.

### Decisiones del 22/12

Están en `docs/DECISIONES.md`:
- modelo «Expediente SAT»;
- plan único multicentro;
- quién anula un expediente;
- mapa de Planes SAT;
- avisos legales del registro de jornada;
- cierre de #372 y #551.

### Ramas

- El 22/12 se borraron 8 ramas antiguas.
- Se conserva `monitor-informativo`.
- También siguen en el repositorio:
  - las ramas de los PR abiertos;
  - `criterios-364` y `docs/estado-20-12`, de los PR cerrados #372 y #551;
  - `main`.

### Codex y pruebas

- **Codex:** el 22/12 se quedó sin cupo de uso. Varios PR que tocan `supabase/` van con revisor en conversación.
- **La validación sigue en 1 de 3** (tabla al final). En #547, #553, #554, #576 y #544, Codex y el revisor en conversación no dictaminaron sobre el mismo SHA, así que no suman filas.
- **Fallos conocidos de las pruebas locales**, ajenos al código: 020, 039 y 078.
- **Pruebas intermitentes de la app:** Taller, SesionCaducada y TerminarTrabajo.

### Te toca a ti (administración)

1. «Aprobado» para aplicar, una por una y en orden, cuando tengan su dictamen: #593 → #585 → #595 → #579.
2. Aprobar o corregir los borradores #588 (Expediente SAT) y #590 (plan multicentro).
3. Decidir si #549 sigue vigente.
4. Antes de poner en marcha el fichaje:
   - avisar por escrito a la plantilla;
   - pedir a la empresa de protección de datos que informe a la AEPD.

## Cómo se trabaja (desde el 20/12)

- **KO-SAT · DIRECTOR:** interlocutor principal de administración; coordina, encarga, integra y aplica con autorización. Único responsable autorizado de integración en cada momento.
- **Especialistas por encargo:** KO-SAT · BD, KO-SAT · APP PC y KO-SAT · MÓVIL; no integran ni aplican. **Apoyos a demanda:** KO-SAT · EJECUCIÓN TÉCNICA, KO-SAT · DISEÑO Y UX y KO-SAT · AUDITORÍA BD.
- **Proceso según riesgo:** pantallas y textos → pruebas en verde y vista previa; base de datos, permisos y producción → dictamen del revisor independiente, copia del día y «aprobado» de administración. Primero se decide, luego se encarga.
- **Revisor independiente:** Claude personal, ChatGPT personal o ChatGPT de trabajo, uno por PR y nombrado en él; no contribuye al PR que dictamina y nunca es quien integra. **Gemini:** pruebas. **Codex Code Review** (el bot automático de GitHub): **dictamen vinculante desde el 20/12**, leído de su bloque estructurado. Sigue siendo distinto del revisor «ChatGPT de trabajo», que dictamina en conversación, y pueden discrepar: si lo hacen sobre el mismo commit, no se integra y decide administración. **Red mientras dure la validación (hoy 1 de 3):** en `supabase/`, `.github/`, `scripts/` y gobierno se designa también un revisor en conversación. `CLAUDE.md` y `AGENTS.md`, al día con #474 y #481.

## Hoy en `main` (16/12, hasta `f8b878d`)

- **PC:** «Nuevo trabajo» con el catálogo de 13 tipos (abre MTO y REP), «ya hay uno abierto», cantidad prevista del plan, canales de REM y, en Mantenimiento, los equipos del plan marcados y «Otros equipos del centro» aparte (#463, #467, #476, #479); fichas de cliente y centro (#472); la ruta sale del taller y vuelve a él (#482); aviso de posible pedido duplicado en «Preparar pedidos» (#483); «Seguimiento de hoy» y «Rutas de hoy» para Administración y Oficina (#448, #455); «Lo trae el técnico» en Recibidos (#466).
- **Móvil:** «Siguiente parada» (#427, #428, #451); paradas canceladas (#441, #450, #452–#454); «Ver mapa» y «Navegar» (#456, #459); el técnico ordena sus paradas (#462).
- **Base de datos:** 13 tipos de trabajo, trabajos sin plan con centro y un solo MTO abierto por plan (#473, migración 190000); transporte de equipos (#447).
- **Método:** pantallas y textos sin dictamen; dictamen del revisor autorizado **designado en cada PR**, en conversación (#474, #481).
- **Decisiones:** las del día 15/12, con las reglas de plan y centro por tipo, la prueba del campo 24 en Líder y la excepción de la dirección del taller (#478). Las de la noche (22:45–23:32) esperan en #492.
- **Copia nocturna:** incluye ya los objetos de Storage, fotos y firmas (#470).
- **CI:** la CLI de Supabase va con versión fija en `pruebas-bd`; se acaban los fallos de arranque por el límite de descargas (#485).
- **Ficha del cliente:** teléfonos del centro como enlace para llamar y pruebas frágiles arregladas (#491).
- **Integrado el 15/12 por la noche:** #470, #478, #479, #481, #482, #483, #484, #485, #491 y #494.

## Producción

- **71 migraciones**, la última `20261215190000_tipos_trabajo` (15/12, 22:05). Igual que `main`. Asesor de seguridad sin avisos nuevos.
- La base ya admite abrir los 13 tipos, pero terminarlos y facturarlos (BD-14, #487) aún no está en producción. Decisión de las 23:00: «Nuevo trabajo» abre solo **MTO, REP y MTP**, los que se pueden cerrar de verdad (PC-T, #486); los otros 10, cuando BD-14 esté aplicada.
- Firma del cliente habilitada. Restauración #43 hecha y correcta (15/12, 14:20). La copia nocturna con fotos y firmas (#470) está en `main`; falta ver que la primera copia nocturna con ellas sale bien.

## Fichero de pedidos y Líder

- **Probado en Líder el 15/12** con pedidos de prueba: el importador lee el campo 24 como **fecha de entrega**, no como serie; ningún campo del 24 al 30 elige la serie y **todo entra en la serie 1**. La numeración de campos del documento del proveedor del ERP no coincide con el programa.
- Hasta que conteste el proveedor (CEESA), el campo 24 sigue con «2» y no se toca el fichero (decisión del 15/12, 22:13). Puede haber más campos desplazados entre el 17 y el 24; se corregirán de una vez, con migración, dictamen y «aprobado».

## PR abiertos

**Esperan dictamen del revisor independiente** (GitHub no deja integrarlos sin él):

| PR | Qué | Notas |
|---|---|---|
| #487 | BD-14: terminar y facturar los tipos nuevos (migración 200000) | Ajustado a las decisiones de las 23:12 y 23:20; lleva también la 210000 |
| #495 | BD-16: transporte, D-T2 = C (recibir en el taller sin cambiar el trabajo) | Misma migración 210000 que #487: aplicarla una sola vez |
| #493 | BD-15: al registrar un aviso se elige el tipo de trabajo | |
| #488 | Pruebas 080 y ensayo E4 con la regla nueva | Solo pruebas |
| #492 | Decisiones de la noche en `DECISIONES.md` | |
| #489 | `CLAUDE.md`: nota de la excepción de la dirección del taller | «Aprobado» 22:57 |
| #490 | Nombres de agente retirados → reparto vigente | |
| #496 | Propuesta: `CLAUDE.md`, `AGENTS.md` y `SECURITY.md` al día | Necesita además «aprobado» punto por punto |

**Pantallas en borrador** (esperan a su base de datos): #486 «Nuevo trabajo» (MTO, REP y MTP hasta BD-14), #497 aviso «listo para entregar», #498 terminar los tipos nuevos (con BD-14), #499 avisos eligiendo tipo (con BD-15).

**Anteriores al 14/12, sin actividad:** #381, #378, #373, #372.

## Huecos conocidos de la app con los tipos nuevos

- «Preparar pedidos» no admite trabajos sin plan: el flujo va por plan (hace falta una variante por trabajo, con migración y pantalla).
- La ruta del día solo admite paradas con plan y cinco acciones (recogida, entrega, mantenimiento en el centro, reparación y presupuesto): los tipos nuevos no salen en la ruta.
- Recibidos, Recogidos y Entregados rotulan «Mantenimiento» todo lo que no es reparación (un DIA o una INC con equipos saldrían mal).
- Detalle completo en los documentos del proyecto (fuera del repositorio).

## Te toca a ti (administración)

1. Consultar a CEESA: versión del importador, orden real de los campos y cómo entrar en la serie 2.
2. «Aprobado» para aplicar BD-14 (#487) y BD-16 (#495) cuando tengan dictamen, y punto por punto para #496.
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
- **20/12–22/12:**
  - Nuevo reparto: el Director integra y aplica.
  - Codex pasa a ser revisor vinculante, con la red de validación.
  - Desde el 16/12 han llegado a producción 14 migraciones más, hasta 85.
  - Detalle en «Hoy (22/12)».
- El detalle de cada día está en el historial de Git de este archivo.

## Validación de Codex como revisor vinculante

Una fila por PR. Solo cuenta si Codex y el revisor en conversación dictaminan **sobre el mismo SHA**. Una discrepancia pone la cuenta a cero. El fin de la validación lo declara administración.

| PR | SHA | Revisor en conversación | Codex | Revisor | ¿Coinciden? | Independencia | Seguidas |
|---|---|---|---|---|---|---|---|
| #530 | `21e1d40` | (en el PR) | sin hallazgos | NO APROBABLE | No | Sí | 0 |
| #539 | `b9516af` | — | NO APROBABLE (P1 real) | — | (sin revisor en ese SHA) | Sí | 0 |
| #546 | `e2eeee6` | ChatGPT personal | sin hallazgos (APROBABLE) | APROBABLE | Sí | Sí | 1 |
