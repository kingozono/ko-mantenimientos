# Plan multicentro y campaña de mantenimiento · PROPUESTA (22/12/2026)

> Estado: **propuesta con decisiones parciales de administración (22/12/2026)**: aprobado el **plan único** para
> clientes con varios centros (este caso y futuros), **D3**, **D4**, **D11**, **D12** (cantidad 1 en la línea única) y
> que solo cuentan los planes **ACTIVOS** (ver §7). El resto de dudas siguen abiertas. Lo decidido se anotará en
> `docs/DECISIONES.md` al integrar.
> Este PR solo trae la **fase 1** (base de datos, sin pantallas). Ejemplos con datos ficticios: cliente **9001** y sus
> «estaciones» ficticias.

## 1. El caso

Hay clientes con **muchos centros y un solo contrato anual**. El caso tipo es un operador con muchas estaciones, algunas
con más de un equipo, y **un plan único**. Administración pide «plan único para este y otros casos que se puedan dar a
futuro».

Cómo se trabaja ese cliente:

1. Se llevan en furgoneta los equipos de reserva **ya revisados** a un **punto base** (una de las estaciones).
2. Desde allí el técnico va **en transporte público** de estación en estación.
3. Se hacen **6–9 estaciones al día**, durante varios días.
4. En casi todas se hace **sustitución completa**: se deja un equipo de reserva y el retirado va al taller.
   En alguna, el mantenimiento se hace **allí mismo**, salvo que se complique (entonces, traslado al taller).
5. Los retirados se revisan y reparan en el taller y quedan en el almacén **reservados para ese cliente** para la
   campaña del año siguiente.
6. Al acabar se entrega un **informe de campaña**: por estación, el equipo, cómo se encontró, qué se hizo, la fecha y
   observaciones; al final, un resumen (cuántos estaban fuera de servicio y cuáles) y un apartado de seguimiento.

## 2. Lo que hay hoy (comprobado en el código)

| Pieza | Hoy | Problema para este caso |
|---|---|---|
| `planes.centro_id` | Obligatorio; el ID `cccc-cc-pp` lleva el número del centro (disparador `plan_centro_coherente`) | Un plan = un centro |
| `plan_equipos` | Enlaza plan y equipo **sin mirar el centro del equipo** | Ya admite equipos de otros centros, pero nadie lo controla |
| `fn_trabajo_abrir` | Acepta un equipo si es del centro del plan **o** está en `plan_equipos` | Ya sirve para un trabajo con equipos de varios centros |
| Índice `trabajos_uno_abierto_idx` | Un solo mantenimiento abierto por plan | Impide «un trabajo por centro» con un plan |
| Vencimiento (`fn_vencimientos`) | Por plan; renueva con la fecha del **último equipo terminado** del trabajo | Encaja con una campaña: renueva cuando acaba la última estación |
| `paradas` | Tienen `plan_id` y `trabajo_id`, **no centro**; la dirección sale de `planes → centros` | Todas las paradas irían a la dirección del principal |
| Intercambio (`fn_trabajo_equipo_intercambiar`) | Deja el equipo nuevo en **el centro del plan** | En una estación adicional dejaría el de reserva en el centro equivocado |
| Recogida (`fn_equipos_para_recogida`) | Ofrece los equipos del centro del plan | No ofrecería los de las otras estaciones |
| Almacén | `equipos.centro_id` vacío; sin reserva por cliente | No hay forma de apartar los reparados para un cliente |
| Pedido a Líder | Por trabajo; Su Ref. = ID del plan; NIF de dirección del centro del plan | Encaja con un pedido único |

## 3. Recomendación

### 3.1 Centros del plan: tabla aparte y `centro_id` como «principal»

- `planes.centro_id` **sigue igual** y pasa a llamarse en las pantallas «centro principal» (el del ID, el del pedido y
  el de la agenda). No se rompe nada.
- Tabla nueva **`plan_centros`**: los centros **adicionales** que cubre el plan, con alta, baja con motivo y autor.
  Solo centros del **mismo cliente**; el principal no se repite.
- Vista **`v_plan_centros`**: el principal y los adicionales vigentes, para que las pantallas lean una sola lista.

Por qué así y no quitando `centro_id`: el ID del plan, el pedido a Líder, la agenda, los avisos, el móvil y decenas de
funciones leen `planes.centro_id`. Hacerlo opcional obligaría a tocarlos todos a la vez. Con la tabla aparte, un plan
de un solo centro (todos los de hoy) no cambia en nada, y uno multicentro solo añade filas.

### 3.2 Trabajo: **un trabajo de campaña** por plan (no uno por centro)

Se elige **un solo trabajo de mantenimiento** con los equipos de todas las estaciones.

| | Un trabajo de campaña | Un trabajo por centro |
|---|---|---|
| Vencimiento | Renueva una vez, con la fecha del último equipo terminado (la última estación). Es la regla de siempre | El primer trabajo cerrado renovaría el plan entero aunque falten 20 estaciones |
| «Un mantenimiento abierto por plan» | Se cumple | Hay que quitar ese índice o inventar subplanes |
| PARCIAL — COMPLETAR | Si se cierra sin acabar, el plan queda PARCIAL, como hoy | Habría que sumar estados de muchos trabajos |
| Pedido a Líder | Un trabajo → **un pedido** (Su Ref. = ID del plan) | Muchos pedidos que luego hay que juntar |
| Informe de campaña | Sale de un solo trabajo | Hay que juntar muchos |
| Lo que hay que añadir | Saber **en qué centro** está cada equipo del trabajo y cada parada | Casi nada en la base, pero rompe las reglas de arriba |

Para saber la estación de cada equipo del trabajo se guarda el centro **en la fila** (`trabajo_equipos.centro_id`,
fase 2), porque tras una sustitución el retirado se queda sin centro (pasa al almacén) y el informe tiene que seguir
diciendo de qué estación salió.

### 3.3 Salidas y paradas

- **Una parada por estación**. Cada día es una **salida** con sus 6–9 paradas, todas del **mismo trabajo de campaña**
  (hoy ya se permite: una parada no exige trabajo único).
- `paradas.centro_id` (fase 2, opcional): dónde es la parada. Vacío = centro principal (como hoy). Si se rellena, tiene
  que ser un centro cubierto por el plan. Las pantallas de Salidas, Ruta del día y Seguimiento leen «el centro de la
  parada o, si no hay, el del plan».
- `salidas.desplazamiento` (fase 2): `VEHICULO` (como hoy) o `TRANSPORTE_PUBLICO`. Con transporte público **no se
  calcula ruta con Google**: el orden lo pone la oficina a mano y el móvil no ofrece «Navegar» en coche (sí «Ver mapa»).
- `salidas.punto_base_centro_id` (fase 2, opcional): la estación donde se deja la furgoneta con los equipos de reserva.
  Sale en la cabecera de la salida y del informe; no es una parada.
- Al confirmar visitas: se llama al cliente una vez por día de campaña, no por estación (duda D5).

### 3.4 Custodia, sustitución completa y reserva para el cliente

- La **sustitución completa** es el **intercambio** que ya existe (`fn_trabajo_equipo_intercambiar`, cobertura
  `SE_QUEDA`): el de reserva queda en la estación y en el plan, y el retirado pasa al almacén. En fase 2 la función debe
  dejar el de reserva **en la estación del equipo retirado** (si el plan la cubre), no en el principal.
- **Mantenimiento en el centro**: el equipo se termina en la estación (como hoy con `donde_se_hace = CENTRO`).
- **Traslado al taller**: el equipo se recoge y sigue la custodia de siempre (#585: recogida, taller, entrega).
- **Reserva para el cliente** (fase 4): `equipos.reservado_cliente_id`. Un equipo del almacén (sin centro) puede quedar
  apartado para un cliente. Al preparar la campaña, la oficina ve «N equipos de reserva listos para este cliente» y el
  intercambio los propone primero. Los retirados, tras revisarlos en el taller, vuelven al almacén con esa reserva.
- **Revisión de los retirados en el taller**: un trabajo **interno (INT)** «Revisión de reserva · cliente 9001 · 2027»
  con los equipos retirados. No renueva el plan (el plan ya renovó con la visita) ni lleva pedido: va incluida en el
  mantenimiento anual (**D3, decidido 22/12/2026**).

### 3.5 Agenda y vencimientos

- **No cambia el cálculo.** El plan tiene un vencimiento; `fn_vencimientos` no se toca.
- La agenda muestra el centro principal y «+ N estaciones» (fase 2, pantallas). El aviso de próximo vencimiento sale
  una vez por plan, no por estación.

### 3.6 Pedido único

- El trabajo de campaña genera **un pedido** a Líder con el NIF de dirección del **centro principal** y Su Ref. = ID
  del plan, como hoy, al **cerrar la campaña**, con **una línea por campaña** (el servicio de mantenimiento anual), no
  una por estación ni por equipo, y con **cantidad 1** (**D4 y D12, decididas 22/12/2026**). El texto de la línea lo fija administración; no va en el
  repositorio.

## 4. Informe de campaña

### 4.1 Qué marca el técnico en el móvil (fase 3)

En cada parada, la pantalla lista los equipos **de esa estación** del trabajo de campaña. Por cada equipo, dos
preguntas de un toque y una nota opcional:

1. **Cómo lo encontré**: Funciona · Sin alimentación · Desconectado · Averiado · Otro (con texto obligatorio).
2. **Qué hice**: Sustitución completa · Mantenimiento en el centro · Traslado al taller.
   - «Sustitución completa» abre el intercambio de siempre (escanear o elegir el equipo de reserva).
   - «Traslado al taller» marca el equipo como recogido.
3. **Observaciones** (texto libre, opcional).

La fecha es la del día (la de la salida). Todo va por la cola del móvil (funciona sin conexión) y es idempotente por
clave, como el resto de operaciones.

Base de datos (fase 3): tabla `trabajo_equipo_hallazgos` (una fila vigente por equipo del trabajo): estado encontrado,
texto de «Otro», actuación, fecha, observaciones, autor; rectificable por el técnico hasta que la oficina cierra el
trabajo; nunca se borra (se anula con autor y motivo).

### 4.2 Cómo sale el documento (fase 3, PC)

Botón «Informe de campaña» en la ficha del trabajo. Página imprimible (y PDF desde el navegador), sin precios:

1. **Cabecera**: cliente, plan, campaña (año), fechas de la primera y la última visita, técnico, punto base.
2. **Tabla por estación** (en el orden de las visitas): estación · equipo (modelo y nº de serie) · cómo se encontró ·
   actuación · fecha · observaciones. Si se sustituyó, también el equipo que se deja.
3. **Resumen**: equipos revisados; **fuera de servicio** (todo lo que no sea «Funciona») con cuántos y cuáles; cuántas
   sustituciones, mantenimientos en el centro y traslados.
4. **Seguimiento**: estado de cada equipo retirado o trasladado (en taller · reparado · listo en almacén reservado ·
   dado de baja), leído de la custodia y del trabajo interno de revisión. Más una nota libre de la oficina.

## 5. Fases

| Fase | Qué | Dónde | Estado |
|---|---|---|---|
| **1** | `plan_centros`, `v_plan_centros`, `fn_plan_centro_anadir`, `fn_plan_centro_quitar`, permisos y pruebas | BD | **Este PR** |
| 1b | Ficha del plan: bloque «Centros que cubre» (añadir / quitar con motivo) | APP PC | Encargo aparte |
| 2 | `paradas.centro_id`, `trabajo_equipos.centro_id`, `salidas.desplazamiento` y `punto_base_centro_id`; intercambio, sustitución y recogida usan la estación; `plan_equipos` solo con equipos de centros cubiertos | BD | Tras aprobar el diseño |
| 2b | Salidas con transporte público, paradas por estación, agenda con «+ N estaciones» | APP PC y MÓVIL | |
| 3 | `trabajo_equipo_hallazgos`, cola del móvil y documento «Informe de campaña» | BD, MÓVIL, APP PC | |
| 4 | Reserva de equipos para el cliente y trabajo interno de revisión | BD y APP PC | Encaja con la custodia (#585) |

Cada fase es una migración con su vuelta atrás, sus pruebas y su «aprobado».

## 6. Fase 1 (este PR) en detalle

- **Tabla `plan_centros`**: `plan_id`, `centro_id`, `alta_en`, `baja_en`, `baja_motivo`, `baja_por`, `nota`,
  `creado_por`, `creado_en`. Un centro vigente una vez por plan (índice único parcial). Nunca se borra.
- **Disparador de coherencia**: mismo cliente que el plan; distinto del principal; una fila no cambia de plan, centro ni
  alta, y una baja no se deshace (se crea otra fila).
- **Vista `v_plan_centros`** con `security_invoker`: respeta los permisos de quien la lee.
- **`fn_plan_centro_anadir(clave, plan, centro, nota)`** y **`fn_plan_centro_quitar(clave, plan, centro, motivo)`**:
  solo oficina y administración; reintento con la misma clave devuelve lo mismo y con otros datos se rechaza, también
  si llegan dos a la vez (cerrojo de transacción por clave antes de leer el reintento, como el #588); evento en
  `eventos`. Añadir exige que el plan esté de alta **y en situación ACTIVO** (decisión del 22/12; un plan A RECUPERAR,
  CANAL o TRASPASADO no gana centros). Quitar exige motivo y rehúsa si el plan aún tiene equipos vigentes de ese centro,
  pero **sí se permite en un plan que ya no está ACTIVO**, para poder limpiar.
- **Permisos**: oficina, administración y técnico leen; nadie escribe directamente; sin sesión, nada.
- **No cambia** ninguna función existente ni ningún dato. Vuelta atrás en
  `supabase/vueltas/vuelta_20261222110000_plan_centros.sql`: rehúsa si `plan_centros` tiene **cualquier** fila, vigente o
  de baja (es historial y no se borra); solo deshace con la tabla vacía, y la bloquea antes de contarla para que no se
  cuele un alta entre la comprobación y la eliminación.

## 7. Dudas para administración

Decisiones de administración del **22/12/2026**: plan único para un cliente con varios centros, válido para este caso y
para los que vengan; **solo planes ACTIVOS** (añadir un centro a un plan ya lo exige con `fn_plan_exigir_activo`, y la
campaña y su pedido solo se preparan para planes activos); D3, D4, D11 y D12 decididas. El resto, **abiertas**.

| # | Duda | Propuesta | Estado |
|---|---|---|---|
| D1 | ¿Un plan multicentro tiene **un único vencimiento** para todas las estaciones? | Sí, uno (es un contrato anual) | Abierta |
| D2 | Si una estación no se puede hacer en la campaña (cerrada, sin acceso), ¿el trabajo se cierra **PARCIAL** y el plan queda «PARCIAL — COMPLETAR», o se quita esa estación del alcance con motivo? | Ajuste de alcance con motivo si no se va a hacer; PARCIAL si se hará más tarde | Abierta |
| D3 | La **revisión de los retirados en el taller**, ¿es un trabajo interno (INT) sin pedido, o se cobra aparte? | INT sin pedido (va incluido en el contrato) | **Decidida**: va incluida; trabajo interno INT, sin pedido y sin renovar el plan |
| D4 | ¿El pedido a Líder lleva **una línea** por campaña o una línea por estación o por equipo? | Una línea por campaña, con la cantidad de equipos | **Decidida**: un pedido al cerrar la campaña, con **una línea por campaña** (servicio de mantenimiento anual) |
| D5 | **Confirmación de visitas**: ¿se llama una vez por día de campaña (a un contacto general) o a cada estación? | Una vez por día, al contacto del centro principal | Abierta |
| D6 | **Punto base**: ¿es siempre una estación del propio cliente, o puede ser otra dirección? | Una estación cubierta por el plan | Abierta |
| D7 | En las estaciones con **dos equipos**, ¿se sustituyen siempre los dos a la vez? | Cada equipo se decide aparte | Abierta |
| D8 | **Reserva para el cliente**: ¿se aparta por cliente o por plan? ¿Puede usarse en otro cliente si hace falta? | Por cliente; usarla en otro pide confirmación de la oficina | Abierta |
| D9 | ¿El informe se envía al cliente con **fotos**? | Primera versión sin fotos; se añaden si las pide el cliente | Abierta |
| D10 | En el **móvil**, con «Traslado al taller», ¿se deja otro equipo de reserva en la estación? | Lo decide el técnico: si deja uno, es sustitución completa | Abierta |
| D11 | ¿Se usará también para **otros clientes** con varios centros y contrato único (cadenas, colegios…)? | Sí: el diseño no es específico de un cliente | **Decidida**: sí, plan único también para casos futuros |
| D12 | Con «una línea por campaña», ¿la **cantidad** de la línea es 1 (el servicio anual) o el número de equipos? | La que indique administración al fijar la línea | **Decidida**: **cantidad 1** |

## 8. Relación con otros trabajos abiertos

- **Custodia y traslado (#585)**: la fase 4 se apoya en su recepción, guarda y traslado; no la toca.
- **Expediente SAT (#588)**: una campaña no es un expediente; si en una estación aparece una avería que sigue viva
  después de la campaña, se abre su expediente como en cualquier otro caso.
- **Ciclo anclado (#579)**: el vencimiento del plan multicentro sigue la regla general que salga de ese PR.
