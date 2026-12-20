# Reglas para Codex (revisor de apoyo) · KO-MTO

Desde el 20/12/2026 el dictamen vinculante lo publica el **revisor autorizado designado en el propio PR**, uno solo por PR, de entre los tres que autoriza administración: **Claude personal**, **ChatGPT personal** y **ChatGPT de trabajo** (del 06/12 al 15/12 decidía ChatGPT personal; del 15/12 al 20/12, Claude personal). Dictamina sobre el último commit de los PR que lo necesitan; los que solo tocan pantallas, componentes, estilos y documentos (frontera exacta en `CLAUDE.md`, paso 4) no lo necesitan.

**Codex Code Review y «ChatGPT de trabajo» NO son el mismo revisor en este flujo, aunque por debajo sean el mismo producto. Lo que los distingue es el canal:**

- **«ChatGPT de trabajo»** es un revisor autorizado **en conversación**: su dictamen lo pega administración en el PR y, cuando está designado en él, es **vinculante**.
- **Codex Code Review** es la **revisión automática del bot en GitHub** (`chatgpt-codex-connector[bot]`, el que responde a «@codex review»). Es **apoyo no vinculante**: sus P0/P1 se atienden igualmente (corregir, responder y resolver el hilo), pero **no sustituye ni bloquea** el dictamen del revisor designado, y **una revisión favorable suya no levanta un NO APROBABLE pendiente**. Dejará de ser solo apoyo el día que administración valide técnicamente su dictamen, y ese día se escribirá en `docs/DECISIONES.md`.

Así que designar «a Codex» en un PR no basta: hay que decir si dictamina **ChatGPT de trabajo en conversación** (vinculante) o si solo se pide **la revisión automática de GitHub** (apoyo).

Las reglas completas están en `CLAUDE.md` y `docs/DECISIONES.md`.

## Review guidelines

- Informa solo de fallos **P0** (rompe datos, seguridad o una regla de negocio) y **P1** (error funcional probable). No comentes estilo.
- **P0 siempre**: cualquier dato real en el diff, en un comentario o en un fichero (nombres de clientes o centros, direcciones, teléfonos, emails, NIF, códigos de cliente distintos de `9001`, albaranes reales), salvo la dirección pública del taller en `app/src/lib/direccionTaller.ts` (excepción aprobada el 15/12/2026, ver `docs/DECISIONES.md`); credenciales o claves; una tabla sin RLS; una política RLS que deje leer o escribir a usuarios no autenticados.
- **P0**: una migración que borre datos o columnas sin baja lógica; un cálculo de vencimiento, estado o prioridad hecho fuera de `fn_vencimientos`.
- Reglas de negocio de referencia: vencimiento = último servicio vigente + periodicidad en meses (con ajuste a fin de mes); VENCIDO si días < 0, PRÓXIMO si 0–45, AL DÍA si > 45; solo REALIZADO + MANTENIMIENTO renueva, con la fecha del último equipo terminado; un albarán vinculado nunca crea otro servicio ni mueve el vencimiento.
- **Dictamen:** la revisión automática de Codex en GitHub **no** publica dictamen; el vinculante lo publica el **revisor autorizado designado en el PR** (`Dictamen sobre <SHA completo>: APROBABLE` o `NO APROBABLE`). Codex deja sus hallazgos P0/P1 con archivo y línea.
- Responde en castellano.
