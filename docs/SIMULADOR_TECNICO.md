# Simulador del técnico en el PC (#271)

Solo para **administración**: «Simular móvil» (junto a «Ver como») abre `/simular-tecnico`.

## Cómo funciona

- El móvil es un **marco de 320 o 360 px** con la app real del técnico (mismas rutas, pantallas, menú inferior y condiciones de visibilidad). Los mandos quedan fuera del marco: ancho, con o sin cobertura, «Reiniciar simulación» y «Volver a mi vista».
- Dentro del marco corre **Postgres en el navegador** (PGlite) con **todas las migraciones del repositorio** de la versión publicada. Valen los permisos de fila (RLS), los permisos de tabla y las funciones reales. El técnico simulado es un usuario ficticio.
- **Escenario ficticio** (cliente 9001), con la fecha de hoy: una salida confirmada con recogida (9001-01-01), entrega (9001-02-01, ya terminada en el taller), mantenimiento en el centro (9001-03-01) y otra recogida para posponer (9001-04-01). Además, un trabajo en el taller (9001-05-01).
- **Aislamiento**:
  - El marco es una página aparte (`marco-simulador.html`) que no carga el cliente real de Supabase.
  - Solo arranca dentro de un marco de la propia web.
  - Corta toda petición que no sea a la propia web.
  - `localStorage`, `sessionStorage` y la cola van en memoria.
  - No se guarda en la caché de los móviles.
  - Al reiniciar o cerrar, todo desaparece.
- **Política de seguridad**: `'wasm-unsafe-eval'` y `frame-ancestors 'self'`, aprobados por administración el 08/12/2026 (`DECISIONES.md`).

## Matriz de recorridos

«Recorrido en Chrome» quiere decir que lo hizo Claude con un navegador automático a 360 px sobre la compilación servida con la misma política de seguridad. **No** es una validación: validado solo lo que pruebe administración.

| Recorrido | Recorrido en Chrome (08/12/2026) | Administración |
|---|---|---|
| Ruta del día: 4 paradas, menú inferior del técnico | Sí | Pendiente |
| Registrar recogida | Sí: queda «Registrada» y el trabajo aparece en Taller | Pendiente |
| Taller: terminar un bloque | Sí: «3 terminados» | Pendiente |
| Entregar y «Dar el servicio por realizado» | Sí: «3 entregados» y resultado registrado | Pendiente |
| Posponer sin cobertura → reconexión | Sí: «Pendiente de enviar» sin red; al volver la red, «Registrada» y la parada pasa a «Aplazada» | Pendiente |
| Ninguna petición fuera de la propia web | Sí: 0 en todos los recorridos | Pendiente |
| Reiniciar y repetir; volver con un clic | Pruebas automáticas del panel | Pendiente |
| Mantenimiento en el centro, «No realizado» | Llega con #268 (aún sin integrar) | Pendiente |
| Recibir en taller con origen y recepción parcial | Incluido (#264 integrado); no recorrido | Pendiente |
| Identificar equipos, intercambio, sustitución, fotos, pedidos del técnico | No recorrido | Pendiente |
| Rechazo del servidor (anotación «No aplicada») | No recorrido | Pendiente |
| Comparar con un Android real a 320 y 360 px | No es posible desde aquí | Pendiente |

## Observación durante el recorrido

Después de registrar la recogida, la parada 1 de la ruta sigue ofreciendo «Registrar recogida». Es el comportamiento actual de la app (también en producción), no del simulador. Si administración lo considera un fallo, se abre un encargo.
