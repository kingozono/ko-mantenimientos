# Modelo de datos v3 · KO-MTO

Migración: `supabase/migrations/20261130100000_esquema_v3.sql`. 20 tablas (las 19 del maestro + `usuarios`, decisión A del 30/11/2026). Todas con RLS desde su creación; sin políticas hasta los encargos de acceso y permisos, así que desde la API nadie lee ni escribe todavía.

## Convenciones

- Claves `bigint generated always as identity`; el plan usa su ID de texto `cccc-cc-pp` como clave.
- Fechas de negocio en `date`; momentos en `timestamptz`.
- Valores cerrados con `check` (estados, resultados, niveles).
- Nada se borra: `activo` / `baja_en` / `anulado` y una fila en `eventos`.
- Todas las claves foráneas tienen índice.

## Por qué `usuarios` es así

`usuarios` es el perfil de cada cuenta de acceso de Supabase (`auth.users`): nombre, **rol** (`administracion` | `oficina` | `tecnico`, desde #16) y `activo`.

- Los permisos por fila se escribirán por **rol**, no por nombre: hoy hay un técnico, mañana puede haber más sin tocar las reglas.
- Cada registro que crea o cambia alguien (`trabajo_equipos.actualizado_por`, `servicios.creado_por`, `trabajo_alcance.autor`, `rectificaciones.autor`, `eventos.autor`) apunta a `usuarios`. Así se puede aplicar la regla de rectificación: el técnico rectifica **sus** registros mientras el trabajo está abierto; la oficina, siempre.
- Dar de baja a alguien es `activo = false`: su historial se conserva.

## Tipos de servicio

`tipos_servicio` (24/12/2026) guarda los tipos que se eligen en un plan (`planes.modalidad_sat`, su código). Cada empresa pone los suyos en Datos → Tipos de servicio.

- La lógica va por sus parámetros, nunca por el nombre ni por el código: `donde_se_hace` (`CENTRO` | `TALLER` | `REMOTO`) y `movimiento` (`NO_SE_MUEVE` | `TECNICO` | `CLIENTE` | `AGENCIA`).
- Al poner el tipo, `planes.donde_se_hace` sale de él si es `CENTRO` o `TALLER` (disparador `planes_tipo_servicio`); sin tipo o a distancia se pone a mano. Los trabajos ya abiertos no cambian. En la carga del Excel gana la app: si trae otro «Dónde se hace», manda el del tipo.
- Los parámetros de un tipo que usa algún plan no se cambian: se crea otro y se desactiva ese.

## Calendario laboral

`dias_no_laborables` (29/12/2026) guarda los días que no se trabaja, de una fecha a otra: de toda la empresa (`persona` vacía, con nombre) o de una persona.

- De una persona no se guarda el motivo (una baja es un dato de salud). La tabla no lo admite.
- Lo cambia solo administración; oficina lo ve entero; cada persona ve los festivos y sus días.
- Los fines de semana no se guardan. La app avisa al preparar una salida; no bloquea ni mueve fechas.

## Por qué `trabajo_equipos` es así

Una fila es **o bien un equipo identificado** (`equipo_id` con cantidad 1) **o bien un bloque sin identificar** (`equipo_id` vacío con cantidad n). Cada fila lleva su situación física (en cliente, recogido, en taller, terminado, parcial, entregado) y la fecha en que se terminó.

Con eso caben las cuatro formas de detalle sin obligar a ninguna:

| Forma | Filas |
|---|---|
| Identificados | Una fila por equipo |
| Solo cantidad | Un bloque de n |
| Mixto | Filas de equipos + un bloque con el resto |
| Sin cantidad | Sin filas de equipos: el trabajo entero se marca completo o parcial |

El **alcance** (qué incluía el trabajo) va aparte, en `trabajo_alcance`: una fila `INICIAL` al abrir y una `AJUSTE` por cada cambio, con autor y motivo obligatorio. El trabajo está completo cuando lo terminado cubre el alcance vigente, y la fecha de renovación es la del último equipo terminado.

### Prueba con el caso B (plan ficticio 9001-01-04, «3 generadores de ozono», anual, vence 15/12/2026)

| Fecha | Qué pasa | Filas de `trabajo_equipos` | Alcance vigente | Vencimiento |
|---|---|---|---|---|
| 02/12 | Se recogen 3 e identifica E3 | E3 (1, recogido) + bloque (2, recogido) | 3 | 15/12/2026 |
| 03/12 | Se termina E3 | E3 (terminado 03/12) + bloque (2, en taller) → 1 de 3: **parcial, quedan 2** | 3 | **15/12/2026**: el plan conserva su vencimiento |
| 04/12 | Se terminan los 2 restantes | E3 (03/12) + bloque (2, terminado 04/12) → completo | 3 | 04/12/2027 (último terminado: 04/12) |
| 05/12 | El cliente solo tenía 2 | Bloque ajustado a 1; ajuste 3 → 2 con autor y motivo | 2 | 04/12/2027: sigue completo |

La regla «un solo servicio vigente por trabajo y resultado» (índice único en `servicios`) impide que una rectificación cree un segundo parcial: se recupera el que había.

Las pruebas de este encargo comprueban la estructura (tablas, RLS, restricciones). Las del caso B completo con fecha simulada llegan con el encargo «Caso B».

## Familias y grupos/modelos de artículos (24/12/2026)

- `familias_articulos` es un árbol (`familia_padre_id`, sin ciclos) y `grupos_articulos` es el Grupo/Modelo de Líder, sin árbol y con familia opcional. Los grupos no son los modelos de equipos (`modelos_equipos`) ni se enlazan con ellos.
- Un artículo tiene como mucho una familia (`articulos.familia_id`) y como mucho un grupo (`articulos.grupo_id`), independientes entre sí.
- `articulos.familia_codigo` y `familia_nombre` son una copia de lectura que pone un disparador a partir de `familia_id`: no se escriben.
- De un artículo de Líder, en la app solo se cambian la familia y el grupo (`fn_articulo_guardar`). La importación rellena los que falten y no cambia los que ya hay, salvo con `p_cambiar_apartados`, que es lo que usa la recuperación de un respaldo.
- Se crean, cambian y desactivan solo con `fn_familia_articulos_guardar` y `fn_grupo_articulos_guardar`. La importación nunca crea ninguna: si falta, se niega y dice cuál.

## Coberturas (24/12/2026)

- `coberturas` son las que se contratan en el plan (`planes.cobertura`). La clave no cambia: la BÁSICA es `SELECT`. Sus parámetros: viajes de ida y de vuelta incluidos (vacío = sin límite), `alcance` (`TODAS` o `FAMILIAS`) y `cubre_mal_uso`.
- `coberturas_familias`: familias de artículos que cubre, en todos los modelos o solo en los de una familia (`modelos_equipos.familia_id`, de la misma tabla `familias_articulos`). `coberturas_exclusiones`: familia + causa que no cubre.
- La regla está en un solo sitio, `fn_coberturas_calculo`. `modelo_piezas_excepciones` es lo puesto a mano y manda sobre la regla. `modelo_piezas.cubre_total` y `cubre_select` son una copia de lectura.
- Un modelo sin revisar no calcula cobertura. Si cambia lo que se cubre en él (la regla, una familia, una pieza o una excepción), deja de estar revisado.
- `trabajo_piezas.causa`: `DESGASTE`, `CAIDA`, `TRANSPORTE` o `MAL_USO`. Lo roto en el transporte queda siempre por revisar, con quién lo llevaba. Ninguna cobertura incluye el mal uso (`cubre_mal_uso`), pero solo cuenta si se marca: sin causa o en la duda es `DESGASTE` y se cubre.
- `v_viajes_trabajo` cuenta los viajes hechos frente a `trabajos.viajes_incluidos`, congelados al abrir. Una recogida es una ida; una entrega, una vuelta; un mantenimiento en el centro, las dos. Una visita fallida no cuenta. Nada se cobra solo. En los trabajos anteriores a esto, `viajes_desde` marca desde cuándo se revisan: lo hecho antes se ve, pero no sale como cargo.

## Tarifa SAT y precios pactados (24/12/2026)

- `tarifa_precios`: precio neto por modelo de equipo o grupo de modelos (`tarifa_grupos`, `modelos_equipos.tarifa_grupo_id`), tipo de servicio y cobertura (vacía = sin cobertura), desde una fecha. Vale el de fecha más reciente que haya llegado; vacío es «sin precio». Los precios sin modelo van por `tarifa_conceptos`.
- `tarifa_grupos` no es `grupos_articulos`: el primero agrupa modelos de equipo que comparten precio; el segundo, artículos.
- `plan_precios`: precio pactado por plan y modelo, con fecha y autor. Manda sobre la tarifa.
- `fn_plan_precios` dice qué toca a cada modelo de un plan. En un trabajo ya abierto valen su cobertura congelada y la tarifa del día en que se abrió.
- `fn_pedido_propuesta` propone el pedido: pactado → tarifa → último precio cobrado. Solo cambia la línea del servicio cuando no hay duda de cuál es. Los pedidos guardan su propio precio: una tarifa nueva no los toca. Nunca propone un modelo que el plan no tiene, y si hay precio sin aplicar o los equipos han cambiado, la línea lleva `aviso`.
- `modelos_nombres` guarda los nombres anteriores de cada modelo (los apunta un disparador): así una línea «Servicio · Modelo» de un pedido antiguo se reconoce aunque el modelo se renombre.
- El técnico no lee precios: ni estas tablas y funciones, ni `articulos`, ni el precio de los borradores de pedido.

## Check del técnico (24/12/2026)

- `modelo_checks` son las versiones del check de cada modelo (vigente, la que no tiene baja) y `modelo_check_lineas`, sus líneas. Una versión no se cambia: guardar otra lista crea la siguiente. `clase` sale del artículo: `TAREA` si es un servicio, `PIEZA` si no. `obligatorio` es que hay que contestar.
- Solo administración lo cambia (`fn_modelo_check_guardar`, `fn_modelo_check_copiar`), y solo con artículos de `modelo_piezas`.
- `trabajo_checks` es un registro por equipo terminado: el check hecho (`check_id`, su versión) o `sin_check`, por qué no lo hay. `trabajo_check_respuestas`, lo contestado. Los escribe solo `fn_trabajo_equipo_terminar`, en la misma transacción que el equipo terminado.
- Las piezas cambiadas van a `trabajo_piezas` con `fn_trabajo_pieza_marcar`: el cargo sale de la regla de coberturas y de ningún otro sitio. Si la oficina ya revisó un cargo, no se cambia y la respuesta lleva `aviso`.
- Vale la versión que vio el técnico, aunque al llegar ya no sea la vigente (`version_anterior`). Rectificar el equipo da de baja su check y lo conserva.
- Tipos de trabajo con check: `fn_trabajo_lleva_check` (MANTENIMIENTO y MTP). En los demás no se anota nada.
- `v_trabajo_checks` es lo que ve la oficina, con los terminados sin check. Sin precios.
