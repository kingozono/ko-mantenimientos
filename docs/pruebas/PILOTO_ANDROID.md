# Guion corto de pruebas en el Android del técnico (#37, #30, #41)

Solo lo que **no está acreditado**. El circuito general y el acceso de los tres perfiles ya los confirmó administración el 06/12/2026 y no se repiten.
Hecho a mano, en el móvil real. Las capturas, sin datos reales (nombres, direcciones, teléfonos). Una prueba cada vez; anotar «bien» o «mal» y la hora.

Qué cubre ya la prueba automática (no sustituye a probar en el móvil):

| Escenario | Automática | En el móvil |
|---|---|---|
| Modo avión con app cerrada | cola sin red y reenvío (`ColaSinRed`, `cola/*`) | pendiente |
| Sesión caducada | `SesionCaducada`, `cola/envio` | pendiente |
| Conflicto con la oficina | pgTAP 014 (conflictos) | pendiente |
| Aplazamiento enlazado | pgTAP 018 (paradas y su origen) | pendiente |
| Retomar desde el taller (#30) | lista y terminar (`TerminarDesdeEquipos`) | pendiente |
| Rectificar con motivo (#30) | pgTAP 011 (rectificación) | pendiente |
| Foto sin cobertura (#41) | reintento sin duplicar (`cola/fotos`) | pendiente |

## Pruebas

1. **Modo avión con app cerrada.** Con cobertura, abrir la app y dejarla cargada. Activar modo avión. Anotar una recogida o un terminado. Cerrar la app del todo y volver a abrirla. *Esperado:* lo anotado sigue ahí como «pendiente de enviar». Quitar el modo avión: se envía una sola vez.
2. **Sesión caducada.** Con una anotación pendiente, cerrar sesión o dejar caducar la sesión; entrar de nuevo. *Esperado:* la anotación no se pierde y se envía al volver a entrar.
3. **Conflicto con la oficina.** Sin cobertura, anotar algo en un trabajo; desde el PC, cambiar el mismo trabajo. Recuperar cobertura. *Esperado:* no se pisa nada en silencio; el conflicto queda guardado y lo decide la oficina (pantalla Revisar).
4. **Aplazamiento enlazado.** Desde el PC, marcar una visita de una salida como aplazada. *Esperado:* la salida sigue; solo esa visita se reprograma, enlazada a la original.
5. **Retomar desde el taller (#30).** Con la salida ya cerrada, en Taller: ver los equipos pendientes, terminar uno y dejar otro sin terminar. *Esperado:* uno figura terminado; el otro, pendiente, en Equipos.
6. **Rectificar con motivo (#30).** Rectificar un registro propio indicando motivo. *Esperado:* queda anulado con autor y motivo (nunca se borra) y el plan se recalcula.
7. **Foto sin cobertura (#41).** Sin cobertura, hacer una foto de un trabajo; recuperar cobertura. *Esperado:* se envía una sola vez y su estado pasa de pendiente a enviada.
8. **Consulta desde la oficina.** En el PC, ver el resultado de las pruebas 1, 5 y 7 (Equipos, ficha del plan).

## Cuándo se cierra cada encargo
- **#37:** pruebas 1 a 4 y 8 en «bien», con capturas sin datos reales en el propio encargo.
- **#30:** pruebas 5 y 6.
- **#41:** prueba 7.
