> Actualización SAT Ruta en [FIRMA_SAT_RUTA.md](FIRMA_SAT_RUTA.md). Este documento conserva los antecedentes de #320.

# #320 · Firma del cliente al recoger y al entregar (justificante)

Repositorio público: sin datos reales.

## Qué hace
- En **Registrar recogida** y **Entregar** (móvil y oficina), antes de confirmar se abre el **justificante**: los equipos de esa operación, el total y un recuadro para firmar con el dedo (borrar y repetir).
- **Sin firma**: motivo obligatorio (el cliente no está / no quiere / no puede / otro con texto). No se atribuye ninguna firma y la ruta no se bloquea.
- Si no se sabe cuántos equipos son (sin cantidad prevista), el técnico lo escribe. Sin datos del trabajo (sin cobertura y sin copia) no hay nada que enseñar: la recogida se anota como antes, sin justificante.
- La firma acredita **esa** recogida o entrega (no un presupuesto ni el cierre del plan). Una entrega parcial tiene su propio justificante.

## Datos (migración `20261211130000_justificantes.sql`)
- Tabla `justificantes`: uno por operación (`operacion_clave` única), tipo, trabajo, fecha de la operación, firmado o motivo, cantidad que vio el cliente y copia de las filas registradas (modelo, nº de serie, cantidad). RLS: técnico, sus trabajos; oficina y administración, todos. Sin insert/update/delete directos.
- Depósito privado `firmas` (PNG, 1 MB), ruta `<trabajo>/<clave>.png`; subir y ver según `fn_firma_permitida`. Sin enlaces públicos: la app descarga la firma con la sesión.
- `fn_justificante_registrar`: idempotente por clave; exige que la recogida o entrega ya conste (si no, «todavía no está registrada» y el móvil reintenta); en una entrega, las filas deben ser exactamente las de esa operación.
- `fn_trabajo_entregar`: su evento guarda además qué filas entregó (`ids`). Nada más cambia.
- No toca vencimientos ni pedidos.

## Cola sin cobertura
- Operación `justificante_registrar`, anotada justo después de su recogida o entrega y dependiente de ella: espera mientras está pendiente; si no se aplica, el justificante queda «No enviado», visible.
- Misma clave en cada reintento: no duplica operación, firma ni justificante. La firma sale del móvil al registrarse.

## Consulta
- Bloque **Justificantes** en Recogida y Entrega: fecha, firmado o motivo, equipos registrados, aviso si el número que vio el cliente no coincide, y «Ver firma».

## Si falla solo el guardado del justificante (#322, revisión del 12/12)
- Si la recogida o la entrega se anota y después falla el guardado local de su justificante (por ejemplo, el móvil sin espacio), la operación queda en la cola **una sola vez**. El móvil guarda constancia de que falta el justificante de esa operación (su clave) y lo que vio el cliente.
- En la pantalla de recogida o de entrega aparece **«Falta el justificante»** con «Firmar el justificante». El cliente vuelve a firmar, o el técnico elige «Sin firma» con motivo, y se anota **solo** el justificante, enlazado a la operación ya anotada. La operación no se repite, y el aviso sigue aunque se salga de la pantalla.
- Esto no es la pérdida de cobertura. Sin red, la operación y el justificante ya están en la cola y se envían solos, cada uno una vez.

## Lo que vio el cliente se guarda tal cual (revisión del 12/12 sobre 7efbf50)
- Al firmar, el móvil guarda con el justificante la lista que vio el cliente (texto y cantidad de cada línea). Se envía tal cual en `p_vistos` y el servidor la guarda en `justificantes.equipos_vistos` sin recalcularla.
- Así no cambia aunque la ficha del trabajo cambie antes de sincronizar, por ejemplo con una recogida sin cobertura en la que mientras tanto se identifica o se añade otro equipo.
- El campo `equipos` sigue siendo el registro del servidor en el momento de registrar. En «Justificantes» se ven las dos cosas: «Lo que vio el cliente» y «En el registro».

## Identidad de los equipos y selección fija (revisión del 12/12 sobre 5bfaf38)
- **Recogida:** si el móvil manda las filas que enseñó al cliente, el registro (`equipos`) es **exactamente esa selección**, aunque la ficha haya cambiado antes de sincronizar (filas anuladas o sustituidas). Solo las anotaciones anteriores, sin filas, toman las filas vigentes.
- **Lo que vio el cliente** (`equipos_vistos`) guarda también el `equipo_id` de cada equipo identificado. En «Justificantes» aparece un aviso si un equipo que vio el cliente no está en el registro (sustitución), aunque la cantidad coincida.
- **Entrega:** al abrir la firma, la selección queda fija: no se pueden marcar ni desmarcar equipos ni cambiar la fecha. El justificante lleva exactamente lo enseñado. Si algún equipo enseñado deja de estar terminado mientras se firma, no se puede confirmar. «Cancelar» devuelve las casillas.

## Vuelta del 13/12 (Adenda 01 y auditoría)
- **Solo con servidor compatible.** El móvil pregunta `fn_capacidad_justificantes` (solo lectura). Si el servidor aún no la tiene, no se ofrece la firma y la recogida o la entrega se anotan como siempre. La respuesta buena se recuerda en el dispositivo para poder firmar sin cobertura.
- **Texto aceptado.** El justificante guarda el texto exacto que se enseñó (`texto_aceptado`). Una repetición con otro texto se rechaza.
- **Coherencia con la recogida (#358).** La recogida firmada envía la selección de la instantánea que vio el cliente. El justificante guarda además lo que movió de verdad la recogida (`equipos_movidos`), para cruzarlo con lo firmado.
- La migración pasa a `20261213050000_justificantes.sql`, después de las de la auditoría.
