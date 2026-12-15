# Estado · KO-MTO

**Actualizado:** 15/12/2026 (14:55) · **Fase actual:** cierre de la fase 1 y fase 2 en marcha · Plan: `docs/PLAN.md` · Tablero: https://github.com/users/kingozono/projects/1

## Situación del 15/12

- **Regla vigente desde las 13:28 (decisión de administración tras la Revisión global independiente):** `main` congelado salvo arreglos de fallos. Un PR solo se integra con el «vale» escrito de administración para ese PR, un dictamen **ejecutado** sobre el SHA exacto y el CI en verde. Prioridad: la restauración #43.
- **Reparto vigente** (ver `CLAUDE.md` › Flujo):
  - coordinador: chat «SAT-KO y coordinación»;
  - revisores independientes: Claude personal y el «revisor sin red»;
  - chats de trabajo: «Rediseño App PC» (pantallas del PC), «Técnico móvil» (app del técnico) y «Auditoría» (base de datos y seguridad).
- **`main` = `5be4cbe` a las 13:45** (después se integró #469, arreglo de la prueba de Avisos: `main` = `987b72c`). Del 14/12 por la noche al 15/12 se integraron, entre otros:
  - **PC:** #405, #409, #414, #417, #420, #422, #423, #429, #430, #431, #435 (menú estilo Chrome y «Movimientos»), #442, #445, #446 y #449 (batería de pantallas), #448 («Seguimiento de hoy»), #455 (Oficina en el seguimiento), #458 (iconos del menú), #460, #461, #463 («Nuevo trabajo», catálogo de 13 tipos; abre MTO y REP) y #466 («Lo trae el técnico» en Recibidos);
  - **móvil:** #424, #427, #428, #441, #450, #451, #452, #453, #454, #456 («Ver mapa» y «Navegar») y #459;
  - **base de datos, seguridad y pruebas:** #412, #426, #433 (cerrojo por clave), #434, #437, #438, #440, #444, #447 (transporte, prototipo v2), #457 y #465;
  - **documentos:** #406 (D01–D23), #407 (nombre SAT-KO), #411 y #418.
- **Producción** (según el historial de migraciones de producción consultado por el coordinador el 15/12): **68 migraciones aplicadas**, entre ellas 040000–070000, 100000 (#421), 110000 (#412) y 120000–160000, estas con el «aprobado» del administrador de las 09:30 (la 130000 figura como versión `20261215083121`). Solo faltan `170000` y `180000` (transporte y «Lo trae el técnico»), **aplazadas** hasta que haya pantallas que las usen (propuesto por la Revisión global; pendiente de decisión). El proyecto `ko-mantenimientos-pruebas` está **pausado** desde las 13:47 para la restauración #43; la web va contra producción y no se ve afectada.
- **Restauración #43 CORRECTA (14:21):** la copia de las 13:41, restaurada en un proyecto nuevo, da cifras idénticas a producción. Storage no estaba incluido (PC-T, #470). A las 14:23 el proyecto de producción pasa a llamarse **SAT-Kingozono** en Supabase (antes `ko-mantenimientos`; mismo identificador).
- **Ojo con el historial de migraciones de producción:** allí cada migración consta con **versión = hora a la que se aplicó** y **nombre = el del fichero** (p. ej. la 130000 figura como `20261215083121`). Por eso:
  - **nunca** `supabase db push` contra producción (vería las versiones distintas y querría volver a aplicarlas);
  - para saber si una migración está aplicada se **compara por nombre**, no por versión.
- **PR abiertos a las 13:45:**
  - #467 (PC-M, arreglo de #463 «ya hay uno abierto»), en revisión;
  - #468 (estos documentos) y #470 (PC-T: Storage en la copia nocturna), en revisión;
  - #464 (tipos nuevos y trabajos sin plan; hay que rehacerlo según el catálogo de 13 tipos);
  - #462 (F3-REORDENAR);
  - #436 (sustituido por #442; se puede cerrar);
  - #416 (sustituido por #456);
  - #381, #378, #373 y #372.
- **En espera (main congelado):**
  - PC-O (Preparar salida y «Visitas pendientes»: maqueta hecha, sin PR);
  - PC-Q (fichas de cliente y centro);
  - PC-R (salida y vuelta por defecto);
  - PC-N (MTO con equipos);
  - «Mi agenda» (maqueta hecha, sin PR).
- **Decisiones del 15/12:** todas en `docs/DECISIONES.md` (filas del 15/12).
- **Para probar (me toca), no validado por administración:** todo lo integrado el 15/12. Nada de esta lista se ha probado en Chrome ni contra la base real desde la IA.

## Situación del 12/12

- **Reparto de IA (decisión de administración del 12/12, hasta nuevo aviso):** Claude de trabajo implementa, integra (squash) y aplica las migraciones; Dot (ChatGPT personal) es el revisor independiente; Gemini prueba; Claude personal, en pausa. Queda resuelta la discrepancia entre `CLAUDE.md`, `docs/DECISIONES.md` y este documento que señalaron los dictámenes de #354 y #356.
- **Producción (11/12 noche, con «aprobado» de administración y copia del día):** aplicadas `pegatina_taller`, `terminar_solo_fuera_del_cliente`, `tecnico_predeterminado`, `recogida_detalle` y `planes_modalidad_sat`. En aquel momento se comprobó en solo lectura y el asesor de seguridad no dio ningún tipo de aviso nuevo. **No se ha vuelto a comprobar el 12/12**; desde entonces no se ha aplicado ninguna migración más.
- **Integrados (squash, APROBABLE sobre el último commit, pruebas en verde):**
  - #331 → #325 (selector «Tipo de SAT»);
  - #332 → #326 (filtro «Tipo de SAT» en Vencimientos);
  - #333 → #323 (alta de equipos desde la ficha del plan; revisor designado «Revisión Alta 333»);
  - #334 (`ESTADO.md` del 11/12);
  - **#336 → #327** (estudio de agenda SAT, solo documento), integrado el 12/12 a la 01:02 UTC como `8f539c18420a9b14b3a76e6f16267e6fde62113c`, con el «aprobado» de administración. Google Calendar queda descartado para el piloto por la política vigente. Siguiente paso de #327: las 7 decisiones de administración del apartado 12 del estudio.
- **PR abiertos y bloqueados** (decide administración; Claude de trabajo no abre otra vuelta sin su indicación):

  | PR | SHA vigente | Comprobaciones | Último dictamen | Motivo | Siguiente responsable |
  |---|---|---|---|---|---|
  | #310 → #297 (cambios de ruta) | `d60776a1f9fe0111d19731924fb687f7d4c8d879` | las tres en verde | **NO APROBABLE** («Revisión Ruta 310», 12/12 01:18 UTC) | Administración eligió la postura A (límite conocido documentado). El revisor señala que el comportamiento va más allá del límite descrito: si la cita atendida ya está enlazada, la otra cita del mismo plan puede quedar enlazada y bloqueada | **Administración:** ajustar la descripción del límite o el comportamiento, y si se autoriza otra vuelta. Bloquea #301 y #304 |
  | #322 → #320 (firma del cliente) | `b0d54385ef9adf2ab55d4f137d0d138b3d4855b8` | las tres en verde | **NO APROBABLE** («Revisión Firma 322», 12/12 01:19 UTC); además, aviso de bloqueo por superar las tres rondas | En la recogida, la lista que firma el cliente sale de datos que pueden cambiar mientras firma: hay que fijar una instantánea al empezar la firma, como ya se hace en la entrega | **Administración:** si se autoriza otra vuelta. Ni Claude de trabajo ni Dot pueden dictaminar este PR. Bloquea #319 y #318 |

  Ninguna de las dos migraciones (`20261211090000_cambios_ruta` y `20261211130000_justificantes`) está aplicada ni autorizada.
- **Integrados el resto del 12/12 (comprobado en `main`, `ba3a313`), todos sin migración:** #343 y #350 (#339), #342 (#340), #341 (#337), #346 (#345, parte 1), #348 (#344), #352 (#349), #354 (#353) y #356 (#355). El detalle va en el PR #357 (reparto de IA, pendiente de dictamen), para no repetirlo aquí.
- **Pendiente con migración y «aprobado»** (sin preparar ni aplicar): la parte 2 de #345 (mover cualquier visita del año) y la foto oficial de #339 (propuesta en `docs/DISENO_339_FOTO_ETIQUETA.md`).
- **Solo análisis:** #347 (menú «Trabajos»: análisis y 4 preguntas en el encargo) y #351 (técnicos desde Datos y versión para otras empresas, mejora posterior).
- **A la espera de administración:** #280 (comprobar en el ERP si el precio neto se vuelve a descontar), #41 (validación en Android de la segunda entrega de fotos) y las 7 decisiones de #327.
- **Reportado por administración, no comprobado por la IA:** la prueba en Android del flujo «Usar foto / Repetir» de #343, superada (12/12). Solo consta su aviso en el chat; no hay registro en el encargo.
- **Pruebas locales de Claude de trabajo (12/12, opción A).** **No son la validación de administración.**
  - **Entorno:** app compilada de `main` contra Postgres en memoria (PGlite) con todas las migraciones y datos ficticios 9001. No es la vista previa ni producción: la vista previa está detrás de Cloudflare Access y usa la base de producción.
  - **#325 Tipo de SAT:** OK (selector, opciones, guardado con evento, ficha del plan, técnico sin acceso).
  - **#326 Vencimientos:** OK (filtro por modalidad, «Sin definir», «Todos», casillas juntas, sin desbordamiento a 1280, 360 y 320 px).
  - **#323 Alta de equipos desde el plan:** OK (centro ya puesto, aviso de serie repetida, alta única sin vínculo al plan, «Cancelar»).
  - **#324 Recogidos:** OK (hora de España, equipos, «repartido», búsqueda, técnico solo lo suyo).
  - **Sin comprobar:** la vista previa real, un móvil físico y las modalidades sin datos en el escenario. Detalle en el comentario de QA de cada encargo.
- **Para probar (me toca), no validado por administración:** #282, #300/#303, #306, #323, #324, #325, #326 y, de lo integrado el 12/12, #337, #339 (galería en la ficha del equipo), #340, #344, #345 (parte 1), #349 (Taller en PC), #353 y #355. Administración avisó en el chat de que la ficha del plan (#340) y la Agenda Planes (#337) se ven bien, pero eso no se ha anotado como validación en los encargos.

## Situación del 11/12

- **Reparto:** desde la tarde del 11/12, Claude de trabajo retoma lo de Claude personal (implementa, integra y aplica), con la autorización general de administración para avanzar sin consulta. Las migraciones en producción siguen necesitando su «aprobado <nombre>» y la copia del día.
- **Integrados (squash, APROBABLE sobre el último commit, pruebas en verde):** #292 → #282 (pegatina KO-nnnnn), #307 → #300/#303 (barra y cabecera del técnico), #309 → #306 (técnico predeterminado de la salida), #328 → #324 (el evento de recogida guarda qué se recogió), #329 → #324 (pantalla «Recogidos»), #330 → #325 (columna «Tipo de SAT» del plan).
- **PR abiertos:**
  - #310 → #297 (cambios de ruta, postura B): corregido el último P1 (no se guarda una visita ajena). **Pasado el máximo de tres vueltas: hace falta que administración escriba en el PR «autorizo otra vuelta en #310» o elija la postura A.**
  - #331 → #325 (selector «Tipo de SAT»): APROBABLE; **no se integra hasta aplicar `20261211160000_planes_modalidad_sat`**.
  - #332 → #326 (filtro «Tipo de SAT» en Vencimientos y casillas juntas): apilado sobre #331; corregido el P1, espera dictamen.
  - #333 → #323 (alta de equipos desde la ficha del plan): espera dictamen.
  - #322 → #320 (firma del cliente): espera dictamen.
- **Migraciones en `main` sin aplicar en producción** (cada una con su «aprobado» y la copia del día): `20261210120000_pegatina_taller`, `20261210130000_terminar_solo_fuera_del_cliente`, `20261211110000_tecnico_predeterminado`, `20261211150000_recogida_detalle`, `20261211160000_planes_modalidad_sat`. La de #310 (`20261213070000_cambios_ruta`, antes `20261211090000`), cuando se integre y sin ninguna salida en curso.
- **Para probar (me toca), no validado:** #282, #300/#303, #306, #324 y, cuando se integren, #325, #326 y #323.

## Situación del 10/12

- **Reparto de IA (decisión de administración del 10/12):** Claude personal implementa, integra (squash) y aplica las migraciones; Dot (ChatGPT personal) es el revisor independiente; Gemini prueba en la app y en el simulador; Claude de trabajo, en pausa. El cambio de la sección «Flujo» de `CLAUDE.md` y la fila de `DECISIONES.md` van en el PR #277, que necesita «aprobado» para integrarse.
- **PR abiertos:**
  - #268 → #245 (mantenimiento en el centro): pruebas en verde, espera el dictamen sobre su último commit. Su migración `20261207180000_mantenimiento_centro.sql` se aplica cuando esté en `main`, con «aprobado mantenimiento_centro» y la copia del día confirmada.
  - #275 → #251 («Materiales y cargos» del técnico y estado real del borrador): pruebas en verde, espera el dictamen. Su migración `20261208110000_borradores_estado.sql` (solo una función de lectura) necesita su propio «aprobado».
  - #277: reparto de IA en `CLAUDE.md` y `DECISIONES.md` (necesita «aprobado»).
- **Aspecto nuevo (#288, integrado con #289; Claude de trabajo por excepción autorizada):** acciones en azul y botón principal con degradado, rojo solo para logo, vencido, P1/P2 y avisos; menú lateral en PC; cifras en tarjetas; en el móvil del técnico, un botón principal grande por pantalla y «Registrar recogida» fijo abajo. Pendiente de probar por administración (`me-toca`). Logo con su proporción real: #290. Destacar la «parada actual» en la ruta, cuando se decida #283.
- **Pedido TXT y serie:** el TXT ya lleva la serie 2 en el campo 24. Si un pedido entra en la serie 1, el fallo está en el importador del ERP, no en la app.
- **Encargos nuevos pedidos por administración (10/12):** número correlativo al dar de alta un centro; «Cerrar salida» pasa a «Fin de salida · regreso al taller» con confirmación si quedan paradas sin registrar; comprobar en «Preparar pedidos» que el precio propuesto es neto (decisión del 01/12); fecha de «Preparar salida» (mañana por defecto) con aviso claro o permitir hoy. Para decidir: etiqueta propia «KO-0001…» para equipos sin número de serie legible; la parada sigue ofreciendo «Registrar recogida» después de registrarla.

## Situación del 08/12

- **Integrados (squash, dictamen APROBABLE, tres pruebas en verde):**
  - Del 07/12 por la tarde: #263 → #235 (posponer parada con motivo), #264 → #238 paso 2 (recibir en taller con origen y recepción parcial; #238 cerrado), #265 → #247 (fecha de entrega anterior y entregas por oficina), #267 → #266 (franja «Ver como» en el móvil), #270 (`ESTADO.md`).
  - #272: corrige #269 («Entregados» pedía la relación con equipos sin indicar cuál; el servidor la rechazaba por ambigua).
  - #273 → #271: «Simular móvil» para administración, con la app real del técnico, Postgres en el navegador, migraciones reales y datos ficticios. Cambio de CSP aprobado (`DECISIONES.md`, 08/12). Matriz en `docs/SIMULADOR_TECNICO.md`.
- **#268 → #245 (mantenimiento en el centro):** corregido el P1 del revisor («No realizado» solo en mantenimiento en el centro, en la función y en la pantalla). Actualizado con `main` tras #273; espera dictamen sobre el commit nuevo.
- **Migraciones en producción** (cada una con «aprobado» expreso y copia del día; verificadas en solo lectura; el asesor de seguridad no da ningún tipo de aviso nuevo):
  - `20261207150000_parada_posponer.sql` (07/12).
  - `20261207160000_recibir_taller.sql` (08/12). Orígenes: cliente en persona, mensajería del cliente, recogida de nuestra agencia, otro. «Lo trae el técnico» no está incluido.
  - `20261207170000_entrega_fecha.sql` (08/12).
  - **Pendiente:** `20261207180000_mantenimiento_centro.sql`. Se aplica cuando #268 esté en `main` y administración escriba «aprobado mantenimiento_centro» con la copia del día confirmada.
- **Reparto de IA del 08/12 (provisional, sustituido el 10/12):** Claude personal programaba; Claude de trabajo integraba y aplicaba; ChatGPT personal dictaminaba; Gemini probaba.
- **Pruebas funcionales pendientes de administración (no validadas):**
  - Del 07–08/12: #235 posponer (ruta del móvil y «Confirmar visitas»), #238 recibir en taller (completo y parcial, técnico y oficina), #247 fecha de entrega (ayer; más de 30 días como oficina y como administración) y entregas por oficina desde Equipos, #261 «Entregados», #266 franja «Ver como» en el móvil, #271 simulador (retirado el 13/12, #376), y #245 cuando se integre.
  - Anteriores: #236, #237, #243, #246, #248, #252, #253, #255, #153 mediciones, #228 «Presupuesto» en la ruta, piloto Android #37/#30/#41.

## Situación del 07/12 (tarde)

- **Integrados (squash, dictamen APROBABLE, tres pruebas en verde), sin migraciones:**
  - #254 → #253: la app se actualiza sola (aviso de versión nueva; recarga automática solo si no se está usando).
  - #256 → #255: sin botones de registro en salidas cerradas.
  - #257 → #252: administración puede «Ver como» oficina o técnico, en solo lectura.
  - #259 → #246: el botón del resultado dice si da el servicio por realizado y renueva.
  - #260 → #248: «Identificar equipos» desde Taller.
  - #262: decisiones del 07/12 en `DECISIONES.md` (posponer, recibir en taller, mantenimiento en el centro, fecha de entrega, historial de entregados, averías).
- **PR abiertos con correcciones tras los dictámenes:** #263 → #235 (posponer parada), #264 → #238 paso 2 (recibir en taller), #265 → #247 (fecha de entrega y entregas por oficina), #267 → #266 (franja «Ver como» en el móvil) y #268 → #245 (mantenimiento en el centro). Falta el dictamen sobre el último commit de cada uno.
- **PR integrado (Claude):** #269 → #261, historial de equipos entregados en pantalla aparte (solo lectura, sin migración).
- **Migraciones, ninguna aplicada en producción. Estado de autorización por separado:**
  - #263 (`20261207150000_parada_posponer.sql`): con «aprobado» de administración.
  - #264 (`20261207160000_recibir_taller.sql`): la versión revisada está **pendiente** de autorización. El origen «Lo trae el técnico» tampoco está aprobado.
  - #265 (`20261207170000_entrega_fecha.sql`) y #268 (`20261207180000_mantenimiento_centro.sql`): pendientes de autorización.
- **Pruebas funcionales pendientes de administración (no validadas):** se suman #246, #248, #252 (también en el móvil, con #266), #253, #255 y #261 a las de la mañana.

## Situación del 07/12 (mañana)

- **Integrados (squash, dictamen APROBABLE de ChatGPT personal, tres pruebas en verde):** #241 → #236 (Ruta del día: el botón de recogida/entrega usa el trabajo abierto del plan si la parada no tiene trabajo; con varios, elige el técnico; sin ninguno o con el enlazado cerrado, aviso) y #242 → #237 (Taller: botón «Entregar» con equipos terminados). Sin migraciones. **Pendiente la prueba real de administración** de ambos (no validados).
- **Integrados después (squash, dictamen APROBABLE, tres pruebas en verde):** #240 → #243 (decisión «color en el nombre del modelo» en `DECISIONES.md`) y #244 → #238 paso 1 («Recibir en taller» sin migración, reutiliza `trabajo_equipo_situacion`; pgTAP 044). #238 sigue abierto por el paso 2 (decisiones de administración).
- **Pruebas funcionales pendientes de administración (no validadas):** #236 (botón de recogida/entrega en Ruta del día con parada sin trabajo enlazado), #237 («Entregar» desde Taller), #238 paso 1 (recibir un recogido antes del cierre, lo que trae el cliente y lo que llega por mensajería; bloque tras identificar), #243 (equipo asociado al modelo con color; identidad modelo + serie), y las anteriores: #153 mediciones, #228 Presupuesto en la ruta, piloto Android #37/#30/#41, textos «Preparar salida» y «Salida decidida».
- **Modelos de equipos:** catálogo de 9 modelos murales en BLANCO y NEGRO dado de alta en producción (decisión 07/12). Pendiente la comprobación funcional de administración (equipo asociado al modelo con color, identidad modelo + serie).
- **Prueba real en producción:** primer trabajo de taller con equipos identificados desde el móvil (modelo + serie) después de llegar al taller, y servicio en Taller en curso. Cierre de salidas con llegada automática al taller (#222) probado por administración.
- **Diagnóstico:** el resultado «Realizado» de las entregas del 07/12 no fue automático: el técnico pulsó «Registrar resultado» después de entregar (eventos separados `trabajo_entregar` y `trabajo_registrar_resultado`). No es un defecto; el texto del botón se aclara en #246.
- **Encargos preparados (sin construir):** #245 (mantenimiento en el centro desde la ruta), #246 (texto de «Registrar resultado»), #247 (fecha de entrega anterior), #248 (identificar desde Taller). #235 y #238 (paso 2) con especificación y preguntas a administración. #239 en espera.

## Situación del 06/12

- Desde el 02/12 la cuenta de trabajo integra y aplica. Desde el 06/12 el revisor independiente es ChatGPT personal (dictamen sobre el último commit); Codex queda de apoyo no vinculante (decisión de administración, 06/12).
- Integrados el 06/12: #214 (historial de Salidas), #216 (orden de Equipos), #218 (Marcar terminado desde Equipos), #221 (tablero del taller en Equipos), #223 (cerrar salida y llegada al taller) y #224 (consulta de verificación de restauración). Integrados desde el 03/12: #198 (Recogida con copia sin conexión), #199 (notas y horario del centro; migración aplicada en producción), #200, #201 (hoja de ruta en PDF con recortes visibles), #203, #205 (decisión: orden del pedido y la llamada), #207 (contraseña olvidada), #208 (marcas «visita confirmada / pedido hecho»), #210 (avisos a salida).
- Contraseña olvidada (#206): validada por administración el 06/12; redirecciones de Supabase Auth comprobadas.
- Decisión 06/12: normalmente se llama y después se hace el pedido, pero se puede hacer antes sin bloqueo; cada parada muestra visita y pedido.
- **Migración aplicada:** `20261206140000_cierre_salida.sql` (#222) se aplicó en producción el 06/12 a las 16:26 con aprobado expreso y copia del día; verificada en solo lectura y sin avisos nuevos del asesor. El botón «Cerrar salida» ya funciona; **falta la prueba funcional de administración** con una salida con recogidas.
- **Migración aplicada (2):** `20261206170000_parada_presupuesto.sql` (#228) se aplicó el 06/12 a las 18:07 con aprobado expreso; la acción «Presupuesto» ya aparece en Salidas; falta la prueba completa de administración.
- **Pruebas en el móvil:** guion corto en `docs/pruebas/PILOTO_ANDROID.md` (#37, #30, #41).
- **#43:** el procedimiento y la consulta de verificación están integrados; la restauración aislada **no se ha hecho** y no está validada.
- **#153:** implementación terminada (#181, #185, #186); queda la prueba funcional de permisos de planos, configuración y mediciones por administración.
- Pendiente de que administración lo pruebe: tablero (#221), marcas de pedido y visita (#208), avisos a salida (#210), #30.
- Aplazado: #45 (cuenta de pago de Google), pruebas de #188 y #197 hasta tener un intercambio real.
- Pendiente de decisión con aprobado: acción propia «Presupuesto» en la parada (cambio de esquema); regla de GitHub para exigir el check `dictamen` y la resolución de conversaciones.

## Situación del 03/12

- ChatGPT de trabajo implementa e integra. Claude personal revisa sus PR y desarrolla las pantallas. Codex revisa los PR de Claude.
- Producción es el entorno de trabajo autorizado. La IA no usa el proyecto de pruebas. La asignación de entornos de Pages está pendiente de comprobación.
- Integrados en main: #124 (líneas de pedido), #127 (corrección de dirección), #135 (carga estable de albaranes), #139 (rutas), #140 (paneles), #141 (acceso con Google), #142 (flujo de trabajo), #143 (ajustes de oficina), #144 (origen del precio), #145 (hoja de ruta en PDF), #146 (zonas en árbol) y #148 (disparo manual de pruebas).
- Disparo manual de `pruebas` en `main`: las tres comprobaciones en verde (ejecución #283 de Actions; resultado en #147).
- Copia nocturna cifrada #35 instalada el 03/12, con dos copias correctas y tarea diaria a las 03:00. Restauración aislada #43 pendiente.
- Siguen abiertos #152 (equipos por centro sin duplicados) y #153 (ubicación y planos de equipos por centro). #151 (cierre de trabajos) y #154 (decisión sobre permisos de pedidos) están cerrados.

- Integrados por squash: #163 (edición del plan y servicios históricos), #164 (permisos de pedidos) y #160 (orden de vencimientos). Guardia, pruebas de BD y pruebas de app en verde en Actions #309, #310 y #304, respectivamente. Pantallas por probar por administración.
- Producción: aplicadas las migraciones de #163 y #164 con copia del día confirmada en #35. El asesor y las comprobaciones de permisos están registrados en #161 y #162. En el historial de Supabase los nombres conservan la fecha de Git y las versiones corresponden a la ejecución.
- #166 integrado y migración de mejoras de revisión aplicada en producción. La verificación consta en #165. Integrados los ajustes de la pantalla Borradores de pedidos (#167). La edición directa con `fn_pedido_lineas_guardar` modifica las líneas del pedido, pero no actualiza la revisión ni el contenido de un borrador existente. Para editar un borrador se usa `fn_pedido_borrador_guardar`.

- Exportación semanal: #150 integrado. El ID de plan y el CP conservan su formato al abrir los ficheros en Excel. Pendiente comprobar la exportación en S4.

## Histórico hasta el 01/12

- Puesta en marcha: repositorio público, `main` protegida, Actions (`guardia-datos`, `pruebas-bd`, `pruebas-app`), revisión de Codex, Supabase de pruebas con conector.
- Reglas en SQL, aplicadas en ko-mantenimientos-pruebas:
  - esquema (21 tablas, RLS), vencimientos, estados y prioridad (#1–#9);
  - trabajos (#10), renovación (#11), rectificación (#13), albaranes del ERP y entrega (#14);
  - conflictos oficina / móvil (#34), fichero de pedidos (#50) y pedidos afectados (#51);
  - una sola visita nueva por parada aplazada (#94);
  - correcciones de dirección con historial (#39);
  - edición de datos maestros solo por administración, con historial y «gana la app» frente a la recarga del Excel (#108);
  - entrega: se rechaza entera si algún equipo cambió desde que se anotó (#121);
  - avisos (llamadas recibidas): incidencia → reclama y P1; pedido de mantenimiento → P1; reparación → abre trabajo; presupuesto → solo se apunta (#113).
- Acceso: 3 roles (administración, oficina y técnico), permisos por fila y por tabla (#16, #17). Hay una cuenta de cada rol en pruebas.
- Web publicada en Cloudflare Pages, detrás de Cloudflare Access: solo las cuentas autorizadas, con código por correo (#21, #22).
- Casos de aceptación A (#15) y B (#12) con fecha simulada: en verde.
- Carga del Excel (#18):
  - exportación por lotes para el conector (#95);
  - IDs sin ceros a la izquierda y «Dónde se hace» con los textos del Excel (#97).
- Puerta #19 aprobada el 01/12/2026.
- Primera carga (#20) hecha en pruebas: vencimiento, estado y prioridad iguales que CONTROL en los 272 planes.
- Fichero de pedidos para el ERP (#50, #51): formato de 23 campos acordado con el soporte del ERP (NIF del centro, e-mail vacío, País ES y Zona de 2 niveles, S/Pedido y S/Referencia = plan). Probado con importaciones reales en el ERP.
- Pantallas integradas, **pendientes de que administración las pruebe** («me toca»): inicio de sesión (#23), vencimientos (#24), ficha del plan (#25), preparar salida (#26), llamadas y aplazamientos (#27), ruta del día (#28), recogida (#29), taller (#30), entrega (#31), cola sin conexión (#32), datos maestros (#109) y filtro por provincia o zona (#110). Diseño nuevo aplicado (3 entregas, la última con #125).

Las pantallas de avisos (#114) y preparación de pedidos (#118) están integradas.

## En curso

| Encargo | Qué | Dónde está |
|---|---|---|
| #38 | Historial de albaranes (para proponer precios) | Falta la exportación del ERP con la columna «Envío» |
| #245 | Mantenimiento en el centro desde la ruta | PR #268, esperando dictamen; después, migración con «aprobado» |
| #251 | «Materiales y cargos» del técnico y estado del borrador | PR #275, esperando dictamen; después, migración con «aprobado» |
| #239 | Averías y facturación | En espera (criterios decididos el 07/12) |

## Reparto de trabajo (desde el 12/12/2026, hasta nuevo aviso)

- **Claude de trabajo**: implementa todos los encargos (cambio + pruebas + PR), corrige los P0/P1, integra por squash cuando se cumplen las condiciones de `CLAUDE.md` y aplica las migraciones en producción (cada una con el PR en `main`, APROBABLE sobre el último commit, «aprobado» expreso y copia del día; después, asesor de seguridad anotado en el encargo).
- **Dot (ChatGPT personal)**: revisor independiente; publica `Dictamen sobre <SHA completo>: APROBABLE` o `NO APROBABLE` en el PR.
- **Gemini**: pruebas en la vista previa y en el simulador con la «Guía de prueba para Gemini» de cada PR; no dictamina ni dice «validado».
- **Codex**: revisor de apoyo no vinculante.
- **Claude personal**: en pausa.
- **Administración**: decide, aprueba lo que exige «aprobado» y prueba las pantallas por tandas.

## Te toca a ti (administración)

1. Probar en incógnito las cuentas de oficina y de técnico (#21, #22, #23).
2. Probar por tandas las pantallas marcadas «me toca». Ahora, sobre todo, el aspecto nuevo (#288) en PC y en el móvil del técnico, y que el botón azul se lea bien al sol.
3. Soporte del ERP: preguntar por la serie de los pedidos importados (entran en la serie 1; deben ir en la 2). Dar el visto bueno para cerrar #53.
4. Borrar en el ERP el pedido de prueba y los TXT de prueba.
5. En GitHub, poner `pruebas-app` como comprobación obligatoria de `main`.
6. Completar la prueba de restauración aislada (#43).

## Próximas fechas (estimadas)

| Hito | Fecha |
|---|---|
| Fin fase 1 · Núcleo (incluye primera carga de datos reales) | 11/12/2026 |
| Fin fase 2 · Piloto | 08/01/2027 |
| Fin fase 3 · Migración | 22/01/2027 |
| Fin fase 4 · Oficina (Google de pago antes del 15/02) | 05/02/2027 |
| Fin fase 5 · Paralelo y retirada del Excel | 19/02/2027 |

## Casos de aceptación

A y B: **en verde con fecha simulada** (falta la captura de la pantalla de oficina). Límites y piloto: pendientes.
