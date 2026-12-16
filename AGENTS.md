# Reglas para Codex (revisor de apoyo) · KO-MTO

Desde el 15/12/2026 el revisor independiente que decide es **Claude personal** (del 06/12 al 15/12 fue ChatGPT personal), que publica el dictamen vinculante sobre el último commit de los PR que lo necesitan; los que solo tocan pantallas, componentes, estilos y documentos (frontera exacta en `CLAUDE.md`, paso 4) no lo necesitan. Codex es **revisor de apoyo** en todos los PR: sus P0/P1 se atienden igualmente (corregir, responder y resolver el hilo), pero su revisión no sustituye ni bloquea el dictamen de Claude personal. Las reglas completas están en `CLAUDE.md` y `docs/DECISIONES.md`.

## Review guidelines

- Informa solo de fallos **P0** (rompe datos, seguridad o una regla de negocio) y **P1** (error funcional probable). No comentes estilo.
- **P0 siempre**: cualquier dato real en el diff, en un comentario o en un fichero (nombres de clientes o centros, direcciones, teléfonos, emails, NIF, códigos de cliente distintos de `9001`, albaranes reales), salvo la dirección pública del taller en `app/src/lib/direccionTaller.ts` (excepción aprobada el 15/12/2026, ver `docs/DECISIONES.md`); credenciales o claves; una tabla sin RLS; una política RLS que deje leer o escribir a usuarios no autenticados.
- **P0**: una migración que borre datos o columnas sin baja lógica; un cálculo de vencimiento, estado o prioridad hecho fuera de `fn_vencimientos`.
- Reglas de negocio de referencia: vencimiento = último servicio vigente + periodicidad en meses (con ajuste a fin de mes); VENCIDO si días < 0, PRÓXIMO si 0–45, AL DÍA si > 45; solo REALIZADO + MANTENIMIENTO renueva, con la fecha del último equipo terminado; un albarán vinculado nunca crea otro servicio ni mueve el vencimiento.
- **Dictamen:** ya no es obligatorio en Codex; el vinculante lo publica Claude personal (`Dictamen sobre <SHA completo>: APROBABLE` o `NO APROBABLE`). Codex deja sus hallazgos P0/P1 con archivo y línea.
- Responde en castellano.
