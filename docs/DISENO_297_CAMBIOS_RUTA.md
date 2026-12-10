# Cambios en una ruta en marcha (#297) · arquitectura

Encargo aprobado por administración el 10/12/2026. Es independiente de #283. Repositorio público: sin datos reales.

## Principios

- **Lo empezado no se mueve.** Una parada **empezada** es aquella cuyo trabajo tiene algún registro de campo desde el día de su salida. Las empezadas, aplazadas y canceladas mantienen su puesto. No se pueden cambiar de hora ni cancelar.
- **Sin sobrescrituras silenciosas.**
  - Para reordenar hay que enviar el orden que se vio. Si la oficina cambió la ruta entretanto, el servidor lo rechaza y el técnico lo ve.
  - Una visita **cancelada no se reactiva** ni se pospone, ni con una anotación antigua del móvil ni con una escritura directa de la oficina (disparador).
- **Trazabilidad.** Cada cambio deja un evento con actor, momento, antes/después y, cuando corresponde, motivo.
- **Sin efectos colaterales.** Cancelar o cambiar la hora no toca trabajos, pedidos, contrato, equipos, servicios ni vencimientos.
- **Estilo de #288.**
  - Las acciones nuevas son **secundarias y discretas** («Reordenar», menú «Cambiar cita / Cancelar visita»).
  - Solo hay un botón principal por pantalla («Guardar orden»).
  - Blanco táctil de al menos 44 px, etiquetas visibles y nombres accesibles. No hace falta arrastrar.

## Base de datos (migración `20261211090000_cambios_ruta.sql`)

| Pieza | Qué hace | Quién |
|---|---|---|
| `paradas.cancelada_en / cancelada_por / cancelada_motivo` | Visita cancelada, visible como tal; con motivo obligatorio (check) | — |
| Disparador `paradas_cancelada_fija` | Una cancelada no se reactiva ni cambia de confirmación, hora o salida | Todos |
| `fn_parada_iniciada(parada)` (interna) | ¿Hay registro de campo de su trabajo desde el día de la salida? | Interna |
| `fn_salida_movibles(salida)` | Paradas que se pueden mover, en su orden actual | Técnico (su salida), oficina, administración |
| `fn_salida_reordenar(clave, salida, antes[], nuevo[])` | Reordena las movibles dentro de los puestos que ocupaban. `antes` tiene que ser el orden actual | Técnico (su salida), oficina, administración |
| `fn_parada_cambiar_hora(clave, parada, hora, motivo)` | Misma parada, mismo trabajo y mismo pedido; solo cambia la hora | Oficina, administración |
| `fn_parada_cancelar(clave, parada, motivo)` | Marca la visita como cancelada, con motivo | Oficina, administración |
| Cola del móvil | Nueva operación `salida_reordenar` (`fn_movil_trabajo` y `fn_movil_ejecutar` se reescriben con su texto vigente + la operación) | Técnico, también sin cobertura |

- **Otro día:** se sigue usando la **reprogramación enlazada** de siempre (#27, #94; `lib/llamadas.ts`). Crea la parada nueva en otra salida con `parada_origen_id`; la original queda aplazada y el pedido se reutiliza (decisión del 06/12).
- **Salidas permitidas:** solo en curso (`CONFIRMADA` o `EN_CURSO`). Las cerradas y anuladas no se tocan.

## App

1. **`lib/cambiosRuta.ts`** (hecho, con pruebas):
   - `situacionParada`: cancelada y aplazada **no** cuentan como hechas;
   - `siguienteParada` («Siguiente», según el orden vigente);
   - `movibles` y `mover` (Subir/Bajar);
   - `cambiosEntreRutas` (qué cambió: hora, cancelada, nueva, quitada, orden);
   - `lineaActualizacion` («Actualizada a las HH:MM», o «Sin cobertura: copia guardada…» más los cambios propios pendientes).
2. **`lib/ruta.ts`** (pendiente): leer `cancelada_en` y `cancelada_motivo`, con la misma salvaguarda de columnas que en #235. Comparar la ruta nueva con la copia guardada para el aviso «qué cambió».
3. **Ruta del día del técnico** (pendiente):
   - etiqueta «Siguiente» y la línea de actualización;
   - aviso de cambios de la oficina (se cierra al leerlo);
   - «Reordenar» (secundario) muestra flechas Subir/Bajar con `aria-label` («Subir parada 3») solo en las movibles, y un único «Guardar orden» que anota `salida_reordenar` en la cola;
   - una cancelada se ve tachada y gris con su motivo, sin botones de registrar.
4. **Salida en el PC** (pendiente):
   - en cada parada no empezada, un menú secundario «Más» con «Cambiar cita» (hora de hoy → `fn_parada_cambiar_hora`; otro día → reprogramación enlazada) y «Cancelar visita» (motivo obligatorio);
   - las canceladas no cuentan como pendientes en «Fin de salida» (#279) ni como hechas.

## Aceptación y pruebas

| Caso de aceptación | Dónde se prueba | Estado |
|---|---|---|
| Reordenar tres pendientes sin mover la hecha; «Siguiente» | pgTAP 052 (1–7); `cambiosRuta.test.ts` | Base de datos y lógica: hecho. Pantalla: pendiente |
| Cambio de hora de hoy con la misma parada y el pedido intacto | pgTAP 052 (12–13) | Base de datos: hecho. Pantalla: pendiente |
| Cancelación que no cuenta como hecha y no borra el trabajo | pgTAP 052 (14–16); `cambiosRuta.test.ts` | Base de datos y lógica: hecho. Pantalla: pendiente |
| Cambio de día sin duplicar el pedido | Reprogramación existente (`llamadas.test.ts`) | Pendiente de recorrido integrado |
| Técnico sin cobertura y cambio simultáneo de la oficina; aviso al reconectar | pgTAP 052 (8: orden visto antiguo → rechazo; 18: cancelada no se pospone); `cambiosEntreRutas` | Base de datos y lógica: hecho. Pantalla: pendiente |
| Roles: otro técnico no reordena; el técnico no cambia horas ni cancela | pgTAP 052 (10–11) | Hecho |
| Cola del móvil | pgTAP 052 (20) | Hecho |
| Móvil 360–412 px, teclado, etiquetas visibles y accesibles | vitest y Playwright local | Pendiente, con la pantalla |
