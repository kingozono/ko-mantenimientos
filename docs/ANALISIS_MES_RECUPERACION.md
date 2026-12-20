# Mes de recuperación · análisis y pruebas (Adenda 01, #363)

**Estado:** análisis. **No hay desarrollo autorizado** y va aparte de las correcciones de integridad de #363 (PR #371).
**Origen:** auditoría Astra 6.3 y Adenda 01 (13/12/2026), «diseño aceptado, pendiente de implementación».
**Repositorio público:** sin datos.

## Qué es y qué no es

| Concepto | Qué representa | Quién lo cambia | ¿Lo toca el mes de recuperación? |
|---|---|---|---|
| Vencimiento oficial | Cuándo corresponde el servicio | `fn_vencimientos` (base de datos) | **No** |
| Mes de recuperación | Objetivo para atender un atraso concreto | Administración, con historial | **Es esto** |
| Fecha programada (cita) | Día propuesto o acordado | Responsable autorizado | No (no crea cita) |
| Servicio realizado | Lo que pasó y cuándo | Resultado o rectificación trazada | No |

Reglas del diseño aceptado:
- El mes (mes y año) se asigna a mano a **un vencimiento concreto**, plan a plan o por zona.
- **No crea una cita**, no cambia el vencimiento y **no se hereda** en el ciclo siguiente: cuando ese vencimiento se resuelve, la asignación deja de aplicar.
- «Vencidos» sigue siempre visible, también con cita futura (ya corregido en #371) y con mes asignado.
- «Sin mes asignado» se conserva como grupo propio.
- La casilla «Mostrar planes a recuperar» enseña las recuperaciones aparte de las visitas ordinarias. Ocultarlas **no borra** la asignación.
- Si hay cita, **prevalece la cita**: la carga no se duplica entre el mes de la cita y el de recuperación.
- Totales separados de visitas ordinarias, proyecciones y recuperaciones, más un total conjunto sin repetir la misma visita.
- Cada cambio de mes conserva autor, motivo y valor anterior.

## Propuesta técnica (para aprobar antes de desarrollar)

1. **Datos.** Una tabla `planes_recuperacion` con RLS, que nunca se borra (baja lógica). Columnas:
   - `plan_id`;
   - `vencimiento` (el vencimiento oficial al que se refiere);
   - `mes` (primer día del mes);
   - `motivo`;
   - `creado_por` y `creado_en`;
   - `anulado` con su autor y fecha.

   Habría una sola asignación vigente por plan y vencimiento. Cada cambio sería una fila nueva más un evento con el valor anterior.
2. **Vigencia.** Una asignación vale mientras el vencimiento oficial del plan sea el mismo que guardó. Si el vencimiento cambia (servicio realizado), deja de aplicar sola, sin borrarse, y así no se hereda. Se calcula en una vista, sin tocar `fn_vencimientos`.
3. **Operaciones.** `fn_plan_recuperacion_asignar(clave, plan, mes, motivo)` y `…_quitar`, solo para administración, idempotentes por clave y con evento. Por zona sería la misma operación sobre la lista de planes de la zona, en una sola transacción.
4. **Agenda.** `construirAgenda` recibiría las asignaciones vigentes y devolvería `recuperaciones` por mes (aparte de `meses`) y `sinMesAsignado`. Con cita (fecha programada futura), la recuperación no suma carga en su mes; el plan solo se marca.
5. **Permisos.** Lectura para oficina y administración (perfil activo). Escritura solo para administración.

**Migración necesaria → hace falta «aprobado» de administración** (tabla nueva y permisos nuevos).

## Pruebas de aceptación (las de la Adenda, más las obligatorias)

Preparadas como `it.todo` en `app/src/lib/agendaRecuperacion.test.ts`, para que fallen o pasen cuando se desarrolle:

1. Vencido sin mes: sigue visible y no se arrastra a otro mes.
2. Vencido de noviembre asignado a enero: sigue como vencido, aparece **una vez** en enero con «Mostrar planes a recuperar», y ocultarlo no borra el mes.
3. Con cita confirmada en febrero: prevalece la cita, no hay carga doble en enero y febrero, y el atraso sigue identificable.
4. Parcial y luego finalización: el parcial conserva la parte pendiente; al completar se resuelve ese ciclo y la asignación deja de aplicar (no se hereda).
5. Asignación por zona: todos los vencidos de la zona en una sola operación; con un reintento no se duplica.
6. Totales: ordinarias, proyecciones y recuperaciones por separado, y el conjunto sin repetir la misma visita.
7. Historial: cambiar el mes deja autor, motivo y valor anterior.
8. Permisos: técnico, perfil desactivado y anónimo no asignan; oficina solo lee.
9. BAJA, CANAL y TRASPASADO siguen fuera por defecto (control de #371).

## Decisiones que necesita administración

- ¿Asignación por zona además de plan a plan en la primera versión?
- ¿Oficina puede asignar, o solo administración?
- ¿Se pide motivo siempre o solo al cambiar un mes ya asignado?
