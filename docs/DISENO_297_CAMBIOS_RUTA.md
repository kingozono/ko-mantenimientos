# Cambios en una ruta en marcha (#297) · arquitectura

> **11/12/2026 · decisión de administración: se parte en dos PR.** **A** (este): base de datos y pgTAP. **B**: pantallas, sobre `main` una vez integrado el A. Las secciones de app describen lo que llevará el B. La primera rama, la del PR #298, cerrado sin integrar, queda como referencia.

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

## Base de datos (migración `20261213070000_cambios_ruta.sql`, antes `20261211090000`: va después de las de la auditoría del 13/12)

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

1. **`lib/cambiosRuta.ts`** (con pruebas): `situacionParada`, `siguienteParada`, `movibles`, `mover`, `aplicarOrden` (las movibles ocupan los puestos que tenían), `cambiosEntreRutas`, `textoCambio` y `lineaActualizacion` («Actualizada a las HH:MM» o «Sin conexión: es la ruta guardada a las HH:MM, no la de la oficina ahora», más los cambios propios pendientes).
2. **`lib/ruta.ts`**: lee `cancelada_en` y `cancelada_motivo` con salvaguarda de columnas (como #235) y, por salida en curso, `fn_salida_movibles`. Si la función no existe o falla, no se ofrece «Reordenar» y la ruta sale como antes. Las movibles viajan con la copia del móvil.
3. **Ruta del día del técnico** (`RutaDia.tsx`):
   - insignia «Siguiente» en la primera pendiente según el orden vigente (o el pendiente de enviar); aplazada y cancelada no cuentan;
   - línea de actualización; aviso «La oficina ha cambiado tu ruta» (hora, cancelada, nueva, quitada, orden) al comparar con la copia anterior, que se cierra con «Entendido»; un orden enviado desde el propio móvil no se avisa como cambio de la oficina;
   - «Reordenar» (secundario) abre una lista con «↑ Subir» y «↓ Bajar» (44 px, `aria-label` «Subir parada N (cliente)») solo en las movibles; lo fijo muestra por qué («Empezada», «Aplazada», «Cancelada»). Un único «Guardar orden», deshabilitado sin cambios, que anota `salida_reordenar` con el orden visto. Lo aplazado, cancelado o empezado en este móvil (anotado hoy) se descuenta del orden visto, porque la cola lo envía antes;
   - un orden pendiente se ve aplicado y se dice; si el servidor lo rechaza, se muestra el motivo y la ruta queda en el orden de la oficina;
   - cancelada: gris, discontinua, cliente y dirección tachados, insignia «Cancelada» y «Cancelada por la oficina: motivo. No hay que ir.»; sin registrar, posponer ni «Cómo llegar» (sí «Llamar»).
4. **Salida en el PC** (`EditarSalida.tsx`, salida CONFIRMADA):
   - «Más…» discreto (44 px, `aria-label` «Más acciones de la parada N») solo en las paradas que devuelve `fn_salida_movibles`; desaparece con cambios sin guardar;
   - «Cambiar cita»: mismo día → nueva hora y motivo opcional (`fn_parada_cambiar_hora`); otro día → enlace a «Confirmar visitas» de esa fecha (reprogramación enlazada de siempre);
   - «Cancelar visita»: motivo obligatorio (`fn_parada_cancelar`); la parada queda con «Cancelada: motivo» y sus campos bloqueados;
   - **cambio de comportamiento a revisar:** con la salida en curso y la función disponible, la hora de una parada guardada ya no se edita directamente (iría sin rastro ni comprobación de «empezada»): se usa «Cambiar cita». En una salida preparada todo sigue igual;
   - «Fin de salida» (#279) no cuenta la cancelada como pendiente.

## Aceptación y pruebas

| Caso de aceptación | Dónde se prueba | Estado |
|---|---|---|
| Reordenar tres pendientes sin mover la hecha; «Siguiente» | pgTAP 052 (1–7 con una empezada; 21–27 con una realizada de verdad: recogida, último equipo terminado y resultado; 28–32 con una visita añadida desde el plan, sin trabajo enlazado, cuyo trabajo ya tiene registros; 33–40: la visita sin trabajo enlazado queda enlazada a su trabajo al primer registro de campo; sigue fija aunque se cierre su trabajo y se abra otro del plan, y una visita nueva no hereda la actividad anterior; 41–44: con dos visitas activas del mismo plan es ambiguo y no se enlaza ninguna); `cambiosRuta.test.ts`; `RutaDia.test.tsx`; Playwright local | Hecho |
| Cambio de hora de hoy con la misma parada y el pedido intacto | pgTAP 052 (12–13); `CambiosRutaOficina.test.tsx`; Playwright local | Hecho |
| Cancelación que no cuenta como hecha y no borra el trabajo | pgTAP 052 (14–16); `cambiosRuta.test.ts`; `CambiosRutaOficina.test.tsx`; `RutaDia.test.tsx`; Playwright local | Hecho |
| Cambio de día sin duplicar el pedido | Reprogramación existente (`llamadas.test.ts`); enlace desde «Cambiar cita» | Enlace hecho; recorrido completo en la vista previa, pendiente |
| Técnico sin cobertura y cambio simultáneo de la oficina; aviso al reconectar | pgTAP 052 (8, 18); `RutaDia.test.tsx`; Playwright local | Hecho |
| Roles: otro técnico no reordena; el técnico no cambia horas ni cancela | pgTAP 052 (10–11) | Hecho |
| Cola del móvil | pgTAP 052 (20) | Hecho |
| Móvil 360–412 px, teclado, etiquetas visibles y accesibles | vitest y Playwright local (360, 412 y 1000 px) | Hecho en local; falta Gemini y administración |

## Postura B (decisión de administración, 11/12/2026): la operación dice desde qué visita se hizo

- La ruta abre «Registrar recogida» y «Registrar entrega» con `?parada=<id>`, y esas pantallas envían `parada_id` (opcional) en `trabajo_recoger`, `trabajo_identificar` y `trabajo_entregar`.
- `fn_movil_ejecutar` lo deja en `komto.parada_id` para esa operación y `fn_evento_registrar` lo guarda en los datos del evento.
- `eventos_enlazar_parada` enlaza **exactamente esa visita** si es del mismo plan, sigue sin trabajo, no está aplazada ni cancelada y su salida está confirmada o en curso desde su día. Con dos citas del mismo plan, la registrada queda fija y la otra sigue libre.
- Sin `parada_id` (operaciones antiguas o entradas sin ruta), la regla anterior se mantiene: solo se enlaza si hay una única candidata.

## Límite conocido aceptado (postura A, decisión de administración del 12/12/2026)

Administración decide integrar con este límite documentado, sin más vueltas en #310:
- **Registros con la visita indicada:** recogida, identificación y entrega abiertas desde la ruta (`?parada=`) enlazan exactamente esa visita, solo de la ruta de quien registra.
- **Registros sin visita indicada** (mantenimiento en el centro, resultado, «no realizado», recibir en taller y operaciones antiguas de la cola) siguen la regla del plan: se enlaza solo si hay **una única** candidata de la ruta de quien registra.
- **Caso límite:** dos citas activas del **mismo plan en la misma ruta**, con un mantenimiento en el centro u otro registro sin visita indicada. Es ambiguo y **no se enlaza ninguna**. La cita realizada no queda protegida (sigue pudiendo moverse o cancelarse) y la otra sigue pendiente.
- **Si la visita ya está enlazada** (se registró desde la ruta): un registro posterior sin visita indicada del mismo trabajo no enlaza la otra cita del plan; la otra sigue libre e independiente (P1 del revisor independiente sobre `d60776a`, pgTAP 052 58–60).
- **Qué hace la oficina:** antes de mover o cancelar una de esas dos citas, comprueba en el trabajo cuál se hizo, y la ajusta a mano si hace falta. Es un caso poco frecuente.
- **Corrección prevista:** enviar también `parada_id` desde «Mantenimiento en el centro» y las demás pantallas de campo, en el siguiente cambio de la Ruta del día (parte B, junto con #301). No se aplica en este PR.
