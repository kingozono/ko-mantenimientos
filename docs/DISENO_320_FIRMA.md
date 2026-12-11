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
