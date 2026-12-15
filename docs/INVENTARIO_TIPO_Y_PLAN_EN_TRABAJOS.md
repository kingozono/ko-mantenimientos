# Inventario · todo lo que asume plan o tipo de trabajo (A-3 v2, paso 1)

**Estado: BORRADOR. Solo lectura: este documento no cambia nada.** Es el paso 1 de la secuencia del contrato del catálogo de 13 tipos (decisión del administrador del 15/12/2026 a las 10:53, `05_DECISIONES_20261215-1100`): primero el inventario y después el catálogo (`docs/DISENO_CATALOGO_TIPOS_TRABAJO.md`).

**Método.** Base local desechable con las 70 migraciones de `main` 987b72c (Postgres 16, solo datos 9001). Se listaron por consulta al catálogo del sistema las funciones, vistas, políticas y disparadores de `public` cuyo texto toca `trabajos` y menciona `plan_id`, `tipo`, `'MANTENIMIENTO'` o `'REPARACION'` (37 objetos), y se leyó cada uno. Después se buscó en `app/src` (`'MANTENIMIENTO'`, `'REPARACION'`, `planes(` embebido). **No he podido leer** el paquete completo del Project «05 SAT» (fichas, contrato de datos, QA): lo que dependa de él está marcado «según el paquete» y se cruza con la lista de 1100 y con el catálogo ya codificado en `app/src/lib/nuevoTrabajo.ts` (PC-J).

## 1. Lo que hay hoy en `trabajos`

| Qué | Hoy |
|---|---|
| Columnas | `id`, `plan_id` **NOT NULL**, `tipo` NOT NULL, `estado`, `donde_se_hace` NOT NULL (TALLER/CENTRO), `tecnico_id`, `abierto_en`, `cerrado_en`, `cerrado_por`, `notas`, `anulado_en`, `su_pedido`, `tecnico_origen`. **Sin cliente ni centro propios:** salen del plan. |
| Tipo | `trabajos_tipo_check`: solo `MANTENIMIENTO` y `REPARACION`. |
| Un abierto por plan y tipo | índice único `trabajos_uno_abierto_idx (plan_id, tipo) WHERE estado='ABIERTO'`. Con `plan_id` vacío no se aplicaría (en un índice único los vacíos no cuentan como iguales). |
| Disparadores | `asignar_tecnico` (si no hay técnico, asigna el habitual del plan o el predeterminado: **admite plan vacío**) y `trabajos_sellar_anulacion`. |
| RLS | oficina lee, crea y cambia; el técnico lee los suyos **y todos los que no tienen técnico**. |
| Código `T-nnnnn` | se deriva de `trabajos.id` en la app (`trabajoCodigo.ts`); no hay columna. La numeración común con avisos (#392, D07) **no existe aún en la base**. |
| Identidad INC→DIA→PRE→REP | hoy `avisos` tiene su propio `id` y un `trabajo_id` opcional; no hay historial de cambios de tipo de un trabajo. |

Tablas que cuelgan de `trabajos`: `correcciones_centro`, `trabajo_alcance`, `trabajo_equipos`, `servicios`, `paradas`, `conflictos`, `avisos`, `pedido_lineas`, `pedido_borradores`, `equipos_revision`, `justificantes`, `transportes`.

Columnas `plan_id` **NOT NULL** fuera de `trabajos`: `paradas`, `servicios`, `plan_equipos`. Con `plan_id` vacío: `albaranes`, `avisos` (y las vistas que lo derivan). Otros textos de tipo con lista cerrada: `servicios_tipo_check` (MANTENIMIENTO, REPARACION), `servicios_check` (la renovación solo con REALIZADO y MANTENIMIENTO), `avisos_tipo_check` (INCIDENCIA, PEDIDO_MANTENIMIENTO, REPARACION, PRESUPUESTO), `avisos_check1` (la REPARACION de un aviso exige plan) y `paradas_accion_check`.

## 2. Funciones

Leyenda de la última columna: **Seguro** = con un trabajo sin plan o de tipo nuevo no pasa nada malo; **Error en bruto** = falla con un mensaje de PostgreSQL; **Silencio** = sigue sin avisar o produce algo vacío o equivocado; **Antes de habilitar** = habría que cambiarla antes de dejar abrir esos trabajos.

| Función | Qué asume | Con un trabajo sin plan o de tipo nuevo | Clase |
|---|---|---|---|
| `fn_trabajo_abrir` | `plan_id` obligatorio (`El plan % no existe`); tipo solo por la restricción de la tabla; dónde se hace sale del plan; los equipos son del centro del plan | No puede abrir uno | **Cambia en este paso** |
| `fn_pedidos_contenido` (TXT de pedidos) | une `trabajos` con `planes` (inner); descripción: `REPARACION` → «Reparación…», **cualquier otra cosa → «Mantenimiento…»** | Sin plan: el trabajo desaparece del fichero **sin error**. Tipo nuevo con plan: saldría etiquetado «Mantenimiento equipos de ozono» | **Silencio** · antes de habilitar |
| `fn_pedido_borrador_abrir` / `fn_pedido_lineas_propuesta` | el pedido se prepara por plan; el borrador devuelve `plan_id` del trabajo | Sin plan: devuelve plan vacío; la referencia de pedido sin plan (`T-xxxxx`, D17) está **pendiente de probar en Líder** | **Silencio** · antes de habilitar |
| `fn_pedidos_preparar` | abre un `MANTENIMIENTO` por plan | Sin efecto (sigue exigiendo plan) | Seguro |
| `fn_trabajo_registrar_resultado` | crea el `servicios` con el plan y el tipo del trabajo | `servicios.plan_id` NOT NULL y `servicios_tipo_check`: error en bruto | **Error en bruto** · antes de habilitar |
| `fn_trabajo_cerrar` | exige el resultado REALIZADO que sale de `v_trabajos_progreso` (servicios) | Un trabajo que no deja servicio **no se puede cerrar** («Falta registrar el resultado REALIZADO») | **Antes de habilitar** (decisión de cierre) |
| `fn_trabajo_no_realizado` | solo `MANTENIMIENTO` en el centro | Rechaza lo demás con mensaje propio | Seguro |
| `fn_trabajo_equipo_intercambiar` / `fn_trabajo_equipo_sustituir` | exigen `MANTENIMIENTO` / `REPARACION` | Rechazan lo demás con mensaje propio | Seguro |
| `fn_trabajo_identificar`, `fn_equipo_colocar_en_centro` | el centro sale de `planes` y se inserta en `plan_equipos` (plan NOT NULL) | Sin plan: el centro sale vacío y falla al insertar | **Error en bruto** · antes de habilitar los que llevan equipos |
| `fn_equipos_para_recogida` | une `trabajos` con `planes` (inner) | Un trabajo sin plan no ofrece equipos para recoger | **Silencio** · antes de habilitar |
| `fn_equipos_ubicacion` | el plan sale del trabajo | Con plan vacío el equipo no desaparece (ya soportado en #403) | Seguro |
| `fn_evento_enlazar_parada` | enlaza la parada por `p.plan_id = plan del trabajo` | Con plan vacío no enlaza ninguna | Seguro |
| `fn_conflicto_resolver` | «otro trabajo abierto del mismo plan y tipo» | Con plan vacío la comparación no coincide: no bloquea | Seguro (revisar al habilitar) |
| `fn_salida_cerrar` | cruza paradas y trabajos por plan | Con plan vacío no cruza | Seguro |
| `fn_trabajo_asignar_tecnico` (disparador) | `fn_tecnico_previsto(plan)` | Con plan vacío usa el predeterminado o el único técnico activo: **asigna técnico a todo trabajo nuevo** (EST «va sin técnico»: pendiente) | **Antes de habilitar EST** |
| `fn_albaran_sin_servicio`, `fn_albaran_vincular`, `fn_rectificar`, `fn_justificante_registrar`, `fn_equipo_revision_resolver`, `fn_pedidos_generar`, `fn_movil_*`, `fn_parada_*` | trabajan con `servicios`, albaranes, paradas o eventos; «tipo» es otra cosa (tipo de evento o de servicio) | Sin efecto mientras `servicios` solo admita MANTENIMIENTO y REPARACION | Seguro |
| `fn_movil_ejecutar` (`trabajo_abrir`) | pasa tal cual `plan_id` y `tipo` del móvil a `fn_trabajo_abrir` | Hoy cualquier técnico podría pedir por la cola un tipo nuevo si la base lo admitiera | **Cambia en este paso** (solo oficina y administración abren lo que no es MTO o REP con plan) |
| `fn_aviso_registrar` | avisos con sus tipos propios; la REPARACION exige plan | Sin efecto; **no hay conversión aviso → trabajo con identidad única** (#392) | Seguro (decisión pendiente) |

## 3. Vistas

| Vista | Qué asume | Con un trabajo sin plan o de tipo nuevo |
|---|---|---|
| `v_trabajos_progreso`, `v_trabajos_ventana_albaran` | `t.plan_id`, `t.tipo` | Lo incluyen con plan vacío; sin servicio quedan «sin resultado» |
| `v_panel_oficina` | cuenta `MANTENIMIENTO` y `REPARACION` abiertos por separado | **Un tipo nuevo no se cuenta en ninguno de los dos** (queda fuera de los contadores) |
| `v_conflictos_abiertos`, `v_pedidos_afectados`, `v_recogidos_sin_salida`, `v_albaranes_propuestas` | `t.plan_id` por conflictos, paradas o servicios | No devuelven filas de estos trabajos (no tienen esas cosas) |
| `v_equipos_situacion` | `plan_id` por la fila del equipo | Con plan vacío el equipo sigue (#403); la fila «por cantidad» sale sin centro aunque el trabajo lo tuviera |
| `v_vencimientos` / `fn_vencimientos` | `servicios.tipo = 'MANTENIMIENTO'` y avisos abiertos | **Sin efecto**: no hay servicio. Un *aviso* INCIDENCIA hace que el plan «reclame»; un *trabajo* INC no (decisión pendiente) |

## 4. RLS

| Tabla o política | Hoy | Efecto |
|---|---|---|
| `trabajos.tecnico_lee` | el técnico lee los suyos y **todos los sin técnico** | Los tipos nuevos sin asignar serían visibles para cualquier técnico (hoy el disparador asigna técnico casi siempre; con varios técnicos activos y sin predeterminado, no) |
| `fn_trabajo_es_mio` | mismo criterio | igual |
| `centros_planos.centros_planos_lee` | une `planes` | un trabajo sin plan no da acceso a los planos del centro |
| `transportes`, `trabajo_equipos` | heredan de `trabajos` | siguen la misma visibilidad |

## 5. App (`app/src`, solo lectura; este PR no la toca)

- **Catálogo ya codificado** en `lib/nuevoTrabajo.ts` (PC-J, #463): 13 tipos con regla de plan y de cliente/centro, `tipoBD` solo para MTO y REP, y `argsAbrir` con `p_plan_id` obligatorio y `p_tipo` = `MANTENIMIENTO`/`REPARACION`. Compatible con la firma nueva de `fn_trabajo_abrir` (los argumentos nuevos tienen valor por defecto).
- **Tipos escritos a mano** `'MANTENIMIENTO' | 'REPARACION'` (hay que ensancharlos antes de habilitar un tipo): `TrabajosDelPlan.tsx`, `lib/ruta.ts`, `lib/paneles.ts`, `lib/recogidos.ts`, `lib/recibidos.ts`, `lib/entregados.ts`, `lib/enMarcha.ts`, `lib/recogida.ts` (convierte todo lo que no es REPARACION en MANTENIMIENTO), y los textos «Reparación / Mantenimiento» por `?:` en `Recibidos.tsx`, `Recogidos.tsx`, `Entregados.tsx` (un tipo nuevo se vería como «Mantenimiento»).
- **Plan por consulta embebida** `planes(centros(clientes(...)))`: `lib/paneles.ts`, `recogidos.ts`, `recibidos.ts`, `entregados.ts`, `enMarcha.ts`, `salidas.ts`, `rutaSalida.ts`, `fichaTrabajo.ts`, `seguimientoRuta.ts`, `llamadas.ts`, `BorradoresPedidos.tsx`: con plan vacío, centro y cliente salen nulos. Varias ya tienen `plan_id: string | null`.
- **Lógica por tipo:** `Entrega.tsx` y `lib/entrega.ts` (reparación no cambia el vencimiento), `Recogida.tsx` (texto y cambio de equipo), `MantenimientoCentro.tsx`, `lib/fichaTrabajo.ts`.

## 6. Resumen de lo que queda por resolver antes de dejar abrir cada tipo

1. **Cierre** de un trabajo que no deja `servicios` (hoy imposible). Afecta a los 11 tipos nuevos.
2. **Pedidos y TXT** de trabajos sin plan o de tipo nuevo (referencia `T-xxxxx` pendiente de Líder; etiqueta de la descripción).
3. **Equipos** en trabajos sin plan: `plan_equipos` exige plan.
4. **Contadores del panel** y textos de la app por tipo.
5. **Visibilidad** del técnico en los tipos nuevos sin asignar y **asignación** automática (EST sin técnico).
6. **Identidad única** INC→DIA→PRE→REP (#392) e historial de transiciones.
7. **Servicios y vencimientos**: ningún tipo nuevo cuenta; se mantiene así hasta decidir lo contrario.
