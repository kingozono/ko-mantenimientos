# Reglas para Codex (revisor vinculante automático desde el 20/12/2026) · KO-MTO

Desde el 20/12/2026 el dictamen vinculante lo publica el **revisor autorizado designado en el propio PR**, uno solo por PR, de entre los tres que autoriza administración: **Claude personal**, **ChatGPT personal** y **ChatGPT de trabajo** (del 06/12 al 15/12 decidía ChatGPT personal; del 15/12 al 20/12, Claude personal). Dictamina sobre el último commit de los PR que lo necesitan; los que solo tocan pantallas, componentes, estilos y documentos (frontera exacta en `CLAUDE.md`, paso 4) no lo necesitan.

**Codex Code Review y «ChatGPT de trabajo» NO son el mismo revisor en este flujo, aunque por debajo sean el mismo producto. Lo que los distingue es el canal:**

- **«ChatGPT de trabajo»** es un revisor autorizado **en conversación**: su dictamen lo pega administración en el PR y, cuando está designado en él, es **vinculante**.
- **Codex Code Review** es la **revisión automática del bot en GitHub** (`chatgpt-codex-connector[bot]`). **Desde el 20/12/2026 su dictamen es vinculante:** el estado `dictamen` lee su bloque `codex-review-state:v1` —completada sobre el último commit, sin hallazgos APROBABLE, con hallazgos NO APROBABLE—. No dictamina ramas `codex/` ni PR a los que haya contribuido. Si discrepa con un revisor en conversación sobre el mismo commit, el estado es «Dictámenes contradictorios» y **lo resuelve administración**. **Mientras dure la validación** —tres PR seguidos coincidiendo, hoy 0 de 3— administración designa **también** un revisor en conversación en los PR que tocan `supabase/`, `.github/`, `scripts/` o gobierno.

Los dos son vinculantes, pero **siguen siendo revisores distintos y pueden discrepar**, así que al designar hay que decir cuál: **ChatGPT de trabajo en conversación**, cuyo dictamen pega administración, o **la revisión automática de GitHub**, que se publica sola.

Las reglas completas están en `CLAUDE.md` y `docs/DECISIONES.md`.

## Review guidelines

- Informa solo de fallos **P0** (rompe datos, seguridad o una regla de negocio) y **P1** (error funcional probable). No comentes estilo.
- **P0 siempre**: cualquier dato real en el diff, en un comentario o en un fichero (nombres de clientes o centros, direcciones, teléfonos, emails, NIF, códigos de cliente distintos de `9001`, albaranes reales), salvo la dirección pública del taller en `app/src/lib/direccionTaller.ts` (excepción aprobada el 15/12/2026, ver `docs/DECISIONES.md`); credenciales o claves; una tabla sin RLS; una política RLS que deje leer o escribir a usuarios no autenticados.
- **P0**: una migración que borre datos o columnas sin baja lógica; un cálculo de vencimiento, estado o prioridad hecho fuera de `fn_vencimientos`.
- Reglas de negocio de referencia: vencimiento = último servicio vigente + periodicidad en meses (con ajuste a fin de mes); VENCIDO si días < 0, PRÓXIMO si 0–45, AL DÍA si > 45; solo REALIZADO + MANTENIMIENTO renueva, con la fecha del último equipo terminado; un albarán vinculado nunca crea otro servicio ni mueve el vencimiento.
- **Dictamen:** la revisión automática de Codex **sí cuenta como dictamen** desde el 20/12/2026, a través de su bloque estructurado, no de una línea de texto. El de un revisor en conversación lo publica el **revisor autorizado designado en el PR** (`Dictamen sobre <SHA completo>: APROBABLE` o `NO APROBABLE`). Codex deja sus hallazgos P0/P1 con archivo y línea.
- Responde en castellano.
