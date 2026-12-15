# Diseño · botón «Nuevo trabajo» y trabajos sin plan (A-3)

**Estado: BORRADOR. Nada aplicado en ningún Supabase.** Decisión del administrador del 15/12/2026 a las 10:00 (`05_DECISIONES_20261215-1003`). Aplicarlo en producción pide un «aprobado» nuevo y con números. Migración: `supabase/migrations/20261215190000_trabajo_sin_plan.sql` (vuelta atrás: `supabase/vueltas/vuelta_20261215190000_trabajo_sin_plan.sql`). Pruebas: `supabase/tests/080_trabajo_sin_plan.sql`. Solo datos 9001.

## 1. Qué se decidió

- Botón «Nuevo trabajo» en el PC, para Administración y Oficina: en el Panel, en Trabajos abiertos y en la ficha del plan (con el plan ya elegido).
- Tipos: Mantenimiento y Reparación (ya existen), Presupuesto, Remoto e Incidencia (nuevos como tipo de trabajo).
- Se puede abrir un trabajo **sin plan** (D-T6).

## 2. Qué hace el borrador

| # | Cambio | Detalle |
|---|---|---|
| 1 | `trabajos.tipo` | Admite también `PRESUPUESTO`, `REMOTO` e `INCIDENCIA`. |
| 2 | `trabajos.plan_id` | Admite vacío. Sin plan, el trabajo lleva **exactamente uno** de `cliente_id` o `centro_id` (columnas nuevas). Con plan, ninguno de los dos: salen del plan y no se guardan dos veces. |
| 3 | «Un abierto por plan y tipo» | El índice único queda solo para `MANTENIMIENTO` y `REPARACION` y solo con plan. Los tipos nuevos pueden tener varios abiertos. Sin plan no hay clave de plan, así que no hay límite. **Es una propuesta (pregunta 5).** |
| 4 | `fn_trabajo_abrir` | Plan opcional y tres parámetros nuevos con valor por defecto (`p_centro_id`, `p_cliente_id`, `p_donde_se_hace`). Se sustituye la firma de 9 argumentos por la de 12: las llamadas de siempre (avisos, `fn_pedidos_preparar`, cola del móvil) siguen valiendo. Sin plan hay que decir cliente o centro y dónde se hace. Abrir un tipo nuevo o sin plan es **solo de oficina y administración**, también si llega por la cola del móvil; lo de siempre (con plan, mantenimiento o reparación) queda como estaba. El tipo desconocido se dice en español. |
| 5 | Avisos claros | `fn_pedidos_contenido`, `fn_trabajo_registrar_resultado` y `fn_trabajo_cerrar` son las de main con un bloque añadido. Ver §3. |
| 6 | Disparador | `pedido_lineas` y `pedido_borradores` no se crean sobre un trabajo sin plan o de tipo nuevo. |
| 7 | RLS | El técnico ve un trabajo de tipo nuevo **solo si está asignado a él**. Los sin asignar de Mantenimiento y Reparación se ven como siempre. Política `tecnico_lee` y `fn_trabajo_es_mio` con el mismo criterio. Solo restringe filas nuevas: no relaja nada. |

No toca: `servicios` (los trabajos nuevos no dejan servicio), vencimientos, ruta ni transportes.

## 3. Revisión de todo lo que asume que el trabajo tiene plan

Comprobado en una base local desechable con trabajos sin plan y de tipo nuevo (sondeo antes de escribir la migración, y después con `080`). «Sin efecto» = no cambia nada para los trabajos de siempre.

| Lugar | Qué asume | Qué pasa con un trabajo sin plan o de tipo nuevo | Qué hace el borrador |
|---|---|---|---|
| **Pedidos TXT** `fn_pedidos_contenido` | une `trabajos` con `planes` | **Salía un fichero vacío y sin error.** | Error claro: «no lleva pedido». |
| `pedido_lineas`, `pedido_borradores`, `fn_pedido_borrador_abrir` | línea y borrador por trabajo | Se podían crear sobre un trabajo sin plan (el borrador devolvía `plan_id` vacío). | El disparador lo impide. |
| `fn_pedidos_preparar` | abre su propio MANTENIMIENTO por plan | Sin efecto: sigue exigiendo plan. | Nada. |
| **Resultado de servicio** `fn_trabajo_registrar_resultado` | crea un `servicios` con el plan y el tipo del trabajo | Error en bruto: `null value … servicios` (sin plan) o `violates check constraint servicios_tipo_check` (tipo nuevo). | Error claro. Los trabajos nuevos no dejan servicio (pregunta 4). |
| `fn_trabajo_no_realizado` | solo el flujo «Mantenimiento en el centro» | Ya rechaza los tipos que no son mantenimiento. | Nada. |
| **Cierre** `fn_trabajo_cerrar` / `v_trabajos_progreso` | exige un resultado REALIZADO | «Falta registrar el resultado REALIZADO», que no les corresponde. | «Pendiente de decisión»: **hoy estos trabajos no se pueden cerrar** hasta responder la pregunta 4. |
| **Vencimientos** `fn_vencimientos`, `v_vencimientos` | salen de `servicios` de tipo MANTENIMIENTO y de los avisos | Sin efecto: no hay servicio, y `080` (E1) comprueba que las filas no cambian. **Ojo:** un *aviso* INCIDENCIA hace que el plan «reclame»; un *trabajo* INCIDENCIA no (pregunta 2). | Nada. |
| **Panel** `v_panel_oficina` | cuenta `trabajos` abiertos y sin técnico | Los cuenta como abiertos (`080` E3). | Nada; pregunta 7. |
| `v_trabajos_progreso` | une planes | Lista el trabajo con `plan_id` vacío (`080` E2). | Nada. |
| **RLS** `tecnico_lee`, `fn_trabajo_es_mio` | el técnico ve los trabajos sin asignar | Vería también los Presupuesto, Remoto e Incidencia sin asignar (y sin plan). | Restringido (cambio 7). `centros_planos_lee` une `planes`: un trabajo sin plan no abre acceso a los planos del centro. |
| `v_equipos_situacion`, `fn_equipos_ubicacion` | plan por la fila de equipo | Ya soportado en #403: el equipo no desaparece, con `plan_id` vacío. **Mejora pendiente:** la fila «por cantidad» sale con centro vacío aunque ahora el trabajo tenga `centro_id`; la vista podría usarlo. | Nada (vista grande; pregunta 1). |
| `v_pedidos_afectados`, `v_conflictos_abiertos`, `v_recogidos_sin_salida`, `v_albaranes_propuestas`, `v_trabajos_ventana_albaran` | pasan por conflictos, paradas o servicios | Sin filas nuevas: ninguno de los trabajos nuevos tiene conflicto, parada ni servicio. | Nada. |
| **Ruta** `paradas.plan_id`, `fn_salida_cerrar`, `fn_evento_enlazar_parada` | una visita es de un plan (`NOT NULL`) | Un trabajo sin plan no entra en una ruta. `fn_evento_enlazar_parada` ya es seguro con plan vacío. | Nada; pregunta 8. |
| **Avisos** `avisos.plan_id` (admite vacío), `fn_aviso_registrar` | abre REPARACIÓN con plan | Sin efecto. Los avisos ya tienen tipos PRESUPUESTO e INCIDENCIA: no se mezclan con el tipo de trabajo. | Nada; pregunta 9. |
| **Transporte** (#447) | usa `trabajo_id`, no el plan | Sin efecto. | Nada. |
| **Cola del móvil** `fn_movil_ejecutar` → `trabajo_abrir` | pasa el tipo tal cual | Un técnico podría pedir un tipo nuevo por la cola. | Se rechaza (solo oficina y administración). |
| **App** (no incluida en este PR) | `planes(centros(...))` embebido y `plan_id: string` | Con plan vacío, el centro y el cliente salen nulos. | Lista para el PR de pantallas (§5). |

## 4. Preguntas abiertas para el administrador

Las tres de la decisión del 10:00 y las que han salido al revisar. Entre paréntesis, lo que hace hoy el borrador.

1. **¿Un Presupuesto, Remoto o Incidencia puede tener equipos?** (Sí si tiene plan o centro; no si solo tiene cliente. Se abren como «sin cantidad».)
2. **¿Cuentan para vencimientos o pedidos al ERP?** (No para ninguno de los dos.) Y una concreta: **¿una Incidencia abierta hace que el plan «reclame»**, como ya hace el *aviso* de Incidencia?
3. **¿Dónde se hacen por defecto?** (Sin plan hay que elegir Taller o Centro; con plan sale del plan.) Un Remoto no es ni taller ni centro: **¿hace falta un tercer valor «Remoto»?**
4. **¿Cómo se cierran y dejan rastro?** (No se pueden cerrar todavía, y no dejan servicio en el historial del plan.) Propuesta: cierre con una nota obligatoria, sin servicio, y rechazo si aún tienen equipos sin entregar.
5. **¿Uno abierto por plan y tipo o varios?** (Varios para los tipos nuevos; uno para Mantenimiento y Reparación, como siempre.)
6. **¿Qué ve el técnico?** (Solo los de tipo nuevo asignados a él.)
7. **¿Cuentan en «Trabajos abiertos» y «sin técnico» del Panel?** (Sí.)
8. **¿Pueden tener visita en una ruta?** (No: la visita es siempre de un plan.)
9. **¿Cómo se relaciona con los avisos?** Ya existen avisos de Presupuesto e Incidencia: ¿el botón crea el trabajo directamente o un aviso puede convertirse en trabajo?
10. **Un trabajo sin plan, ¿se puede vincular después a un plan?** (No hay función para ello.)

## 5. Lo que queda fuera de este PR

- **Pantallas del PC:** el botón en los tres sitios y el formulario. Las que usan `planes(centros(...))` embebido (`paneles.ts`, `recogidos.ts`, `recibidos.ts`, `entregados.ts`, `enMarcha.ts`, `salidas.ts`) y los tipos con `plan_id: string` (`ficha.ts`, `enMarcha.ts`) tendrán que leer `centro_id` y `cliente_id` del trabajo cuando no haya plan.
- **Cierre** de los tipos nuevos (pregunta 4) y la mejora de `v_equipos_situacion`.
- **Producción:** necesita el «aprobado» nuevo con números. La migración sustituye una función con permisos y cambia una política RLS (solo la restringe).

## 6. Orden con el resto

Independiente de #447 (transportes, 170000 y 180000): no toca sus objetos. Número `20261215190000`, el siguiente libre.
