# Reglas para Codex (revisor) · KO-MTO

Codex revisa los PR de Claude. En los PR escritos por ChatGPT (cuenta de trabajo), Claude personal revisa el último commit. Los P0/P1 de Codex se atienden igualmente. Las reglas completas están en `CLAUDE.md` y `docs/DECISIONES.md`.

## Review guidelines

- Informa solo de fallos **P0** (rompe datos, seguridad o una regla de negocio) y **P1** (error funcional probable). No comentes estilo.
- **P0 siempre**: cualquier dato real en el diff, en un comentario o en un fichero (nombres de clientes o centros, direcciones, teléfonos, emails, NIF, códigos de cliente distintos de `9001`, albaranes reales); credenciales o claves; una tabla sin RLS; una política RLS que deje leer o escribir a usuarios no autenticados.
- **P0**: una migración que borre datos o columnas sin baja lógica; un cálculo de vencimiento, estado o prioridad hecho fuera de `fn_vencimientos`.
- Reglas de negocio de referencia: vencimiento = último servicio vigente + periodicidad en meses (con ajuste a fin de mes); VENCIDO si días < 0, PRÓXIMO si 0–45, AL DÍA si > 45; solo REALIZADO + MANTENIMIENTO renueva, con la fecha del último equipo terminado; un albarán vinculado nunca crea otro servicio ni mueve el vencimiento.
- Responde en castellano.
