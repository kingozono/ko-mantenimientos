# Estado · KO-MTO

**Actualizado:** 30/11/2026 · **Fase actual:** fase 1 · Núcleo (reglas en SQL) · Plan completo: `docs/PLAN.md` · Tablero: https://github.com/users/kingozono/projects/1

## Hecho

- Puesta en marcha: repositorio público, `main` protegida, Actions (`guardia-datos`, `pruebas-bd`), revisión de Codex, tablero, Supabase de pruebas con conector.
- Esquema de 20 tablas con RLS; vencimientos, estados con fecha programada y prioridad (#1–#9).
- Trabajos, alcance y equipos (#10); permisos de las funciones auxiliares; script de carga del Excel (#18).
- Renovación con el último equipo terminado y estado PARCIAL — COMPLETAR (#11).
- Caso B completo con fecha simulada (#12).
- Rectificación sin borrar (#13).
- Albaranes del ERP: importar, proponer, vincular y entrega de equipos (#14).

## En curso

- #15 Caso A completo (02/12 → 10/12) y variante sin cantidad: cierra el bloque de reglas.
- Después: #16 y #17 (acceso y permisos por fila), con tu aprobado.

## Te toca a ti (administración)

1. Aprobar #16 y #17 (acceso con usuario y contraseña y RLS por rol) cuando lleguen.
2. Puerta #19 antes de la primera carga de datos reales (#20).

## Próximas fechas (estimadas)

| Hito | Fecha |
|---|---|
| Fin fase 1 · Núcleo (incluye primera carga de datos reales) | 11/12/2026 |
| Fin fase 2 · Piloto | 08/01/2027 |
| Fin fase 3 · Migración | 22/01/2027 |
| Fin fase 4 · Oficina (Google de pago antes del 15/02) | 05/02/2027 |
| Fin fase 5 · Paralelo y retirada del Excel | 19/02/2027 |

## Casos de aceptación

A, B, límites y piloto: **pendientes** (A y B se cierran con #12–#15).
