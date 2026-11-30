# Estado · KO-MTO

**Actualizado:** 01/12/2026 · **Fase actual:** cierre de la fase 1 (falta ejecutar la primera carga real) y fase 2 en marcha · Plan: `docs/PLAN.md` · Tablero: https://github.com/users/kingozono/projects/1

## Hecho

- Puesta en marcha: repositorio público, `main` protegida, Actions (`guardia-datos`, `pruebas-bd`, `pruebas-app`), revisión de Codex, Supabase de pruebas con conector.
- Reglas en SQL, aplicadas en ko-mantenimientos-pruebas:
  - esquema (20 tablas, RLS), vencimientos, estados y prioridad (#1–#9);
  - trabajos (#10), renovación (#11), rectificación (#13), albaranes del ERP y entrega (#14);
  - conflictos oficina / móvil (#34), fichero de pedidos (#50) y pedidos afectados (#51);
  - una sola visita nueva por parada aplazada (#94).
- Acceso: 3 roles (administración, oficina y técnico), permisos por fila y por tabla (#16, #17). Hay una cuenta de cada rol en pruebas.
- Web publicada en Cloudflare Pages, detrás de Cloudflare Access: solo las cuentas autorizadas, con código por correo (#21, #22).
- Casos de aceptación A (#15) y B (#12) con fecha simulada: en verde.
- Carga del Excel (#18):
  - exportación por lotes para el conector (#95);
  - IDs sin ceros a la izquierda y «Dónde se hace» con los textos del Excel (#97).
- Puerta #19 aprobada el 01/12/2026.
- Primera carga (#20) preparada: fichero en una sola transacción entregado a administración. Cuadre previo con los mismos datos: vencimiento, estado y prioridad iguales que CONTROL en los 272 planes.
- Pantallas integradas, **pendientes de que administración las pruebe** («me toca»): inicio de sesión (#23), vencimientos (#24), ficha del plan (#25), preparar salida (#26), llamadas y aplazamientos (#27), ruta del día (#28) y cola sin conexión (#32).

## Reparto de trabajo

- **Cuenta personal**: toda la programación de la web (pantallas, lógica del navegador y diseño visual). Solo abre PR, como máximo 2 a la vez. No toca base de datos, migraciones, seguridad, workflows, guardia ni datos reales.
- **Cuenta de trabajo**:
  - integración de PR;
  - base de datos y migraciones, aplicadas en Supabase;
  - seguridad, Cloudflare y Actions;
  - datos reales (carga y cuadre);
  - este documento y preparar las decisiones.

## Te toca a ti (administración)

1. Ejecutar el fichero de la primera carga en el editor SQL de **ko-mantenimientos-pruebas** y avisar. Después, borrar el fichero y la consulta.
2. Probar en incógnito las cuentas de oficina y de técnico (#21, #22, #23).
3. Probar por tandas las pantallas marcadas «me toca».
4. En GitHub, poner `pruebas-app` como comprobación obligatoria de `main`.
5. Copia nocturna (#35, decidida el 01/12: tarea en S4): instalarla en el servidor siguiendo `copia/README.md` (#100) y hacer una prueba de restauración.

## Próximas fechas (estimadas)

| Hito | Fecha |
|---|---|
| Fin fase 1 · Núcleo (incluye primera carga de datos reales) | 11/12/2026 |
| Fin fase 2 · Piloto | 08/01/2027 |
| Fin fase 3 · Migración | 22/01/2027 |
| Fin fase 4 · Oficina (Google de pago antes del 15/02) | 05/02/2027 |
| Fin fase 5 · Paralelo y retirada del Excel | 19/02/2027 |

## Casos de aceptación

A y B: **en verde con fecha simulada** (falta la captura de la pantalla de oficina). Límites y piloto: pendientes.
