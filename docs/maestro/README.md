# Maestro

El documento maestro completo (v3.1, aprobado el 30/11/2026) se custodia fuera de este repositorio porque incluye nombres de personas, referencias a clientes reales y rutas del servidor interno. Aquí solo va el resumen de reglas, sin datos.

## Reglas de negocio (resumen)

| Tema | Regla |
|---|---|
| Plan | ID `cliente-centro-plan` como texto (p. ej. `9001-01-01`). Agrupa los equipos de un centro con la misma periodicidad |
| Vencimiento | Último servicio vigente + periodicidad aplicada en meses (equivale a FECHA.MES: 31/01 + 1 mes = 28/02). Último servicio vigente = fecha más reciente entre albaranes históricos y servicios REALIZADO + MANTENIMIENTO, entre 01/01/2000 y hoy |
| Qué renueva | Solo REALIZADO + MANTENIMIENTO, con la fecha en que se termina el último equipo del trabajo. PARCIAL deja el plan en PARCIAL — COMPLETAR. REPARACIÓN no renueva |
| Periodicidad | La confirmada en el último servicio realizado gana a la del plan; nunca se promedia. Nivel: CONFIRMADO, DOCUMENTADO, ESTIMADO o SIN CONFIRMAR (12 meses) |
| Días y estado | Días = vencimiento − hoy. VENCIDO si < 0; PRÓXIMO si 0–45 (el día del vencimiento es PRÓXIMO); AL DÍA si > 45 |
| Con fecha programada | Hoy o después: PROGRAMADO. En el pasado: REALIZADO + MANTENIMIENTO desde 45 días antes → estado por días; NO REALIZADO o REPROGRAMADO → NO REALIZADO — REPROGRAMAR; PARCIAL → PARCIAL — COMPLETAR; nada → PENDIENTE DE RESULTADO |
| Otros estados | Sin último servicio: FALTA FECHA. Situación BAJA, CANAL o TRASPASADO: «—» |
| Prioridad | Reclama: P1. PENDIENTE DE RESULTADO, NO REALIZADO — REPROGRAMAR o PARCIAL — COMPLETAR: P1. Sin prioridad si AL DÍA, PROGRAMADO, FALTA FECHA o «—». ACTIVO: P1 si VENCIDO y nivel ≠ SIN CONFIRMAR, si no P2. A RECUPERAR: P3. Resto: P4 |
| Equipos | Identificados, solo cantidad, mixto o sin cantidad; ninguna forma obligatoria. Alcance guardado al abrir el trabajo; cada ajuste con autor, fecha y motivo |
| Rectificación | Anula sin borrar y recalcula equipo, trabajo, servicio y vencimiento en una operación; recupera el parcial anterior sin duplicarlo |
| Albaranes del ERP | Se vinculan al servicio ya registrado (propuesta automática hasta 30 días después de la entrega; después, a mano). Nunca crean otro servicio ni mueven el vencimiento |
| ERP | No se escribe en el ERP: se genera un fichero de pedidos para importar |
| Google | Solo direcciones, solo al pedir una ruta |
