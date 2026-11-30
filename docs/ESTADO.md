# Estado · KO-MTO

**Actualizado:** 30/11/2026 · **Fase actual:** fase 1 · Núcleo (reglas terminadas) y arranque de la fase 2 · Plan: `docs/PLAN.md` · Tablero: https://github.com/users/kingozono/projects/1

## Hecho

- Puesta en marcha: repositorio público, `main` protegida, Actions (`guardia-datos`, `pruebas-bd`), revisión de Codex, Supabase de pruebas con conector.
- Reglas en SQL, aplicadas en ko-mantenimientos-pruebas: esquema (20 tablas, RLS), vencimientos, estados, prioridad (#1–#9), trabajos (#10), renovación (#11), rectificación (#13), albaranes del ERP y entrega (#14), conflictos oficina / móvil con la puerta única `fn_movil_enviar` (#34), fichero de pedidos para el ERP (#50), script de carga del Excel (#18).
- Casos de aceptación A (#15) y B (#12) con fecha simulada: en verde.
- Web: esqueleto PWA (#22, parte local), inicio de sesión (#23) y pantalla de vencimientos (#24), integrados y **pendientes de que administración los pruebe**.

## Reparto de trabajo

- **Cuenta personal**: programación de la web (pantallas, cola sin conexión). Solo abre PR; no toca migraciones, seguridad, workflows ni la guardia.
- **Cuenta de trabajo**: base de datos, seguridad, revisión e integración, aplicación en Supabase.

## Te toca a ti (administración)

1. Aprobar #16 y #17 (cuentas con contraseña y permisos por fila). Sin esto la app no ve datos.
2. Confirmar cómo se cuentan los «días de retraso» de un albarán tardío (desde la entrega o desde el límite de 30 días).
3. #21 Cloudflare con acceso restringido, para poder probar #23 y #24 en la vista previa.
4. Puerta #19 antes de la primera carga real (#20).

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
