> Copia en el repositorio del encargo de implantación del diseño móvil V1.2 (23/12/2026). La maqueta validada está al lado: `index.html` (autónoma, todo ficticio). Bloque 1A (base visual): `app/src/estilos/movil-v12.css` y `app/src/componentes/movil/`.

# KO-SAT · Encargo · Implantar el diseño móvil V1.2 (23/12/2026)

**Decisión de administración (23/12, 11:09):** «validamos el diseño y funciones de las pantallas del móvil que me has enviado del html. Haz el encargo completo para comenzar a implantar».

**Referencia validada:** maqueta `SAT-KO · Móvil · Propuesta V1.2` (index.html del 23/12, 11:08). Es la propuesta mixta V1.1 (21/12) adaptada a la estructura real de KO-MTO, más estas decisiones:
- Ruta del día **sin** «Hoja de ruta para imprimir».
- **Presupuesto no se abre desde el móvil.** El técnico hace el **diagnóstico** y la oficina, con ese detalle, prepara el presupuesto valorado.
- **«Foto del equipo»** sustituye a la foto de la etiqueta en el móvil.

**Alcance:** solo el móvil del técnico (barra Ruta · Trabajos · Equipos · Más). Las pantallas del PC no cambian. Ningún cambio de permisos sin decisión expresa.

**Reglas:** repositorio público, solo datos ficticios 9001. Un PR por bloque. Pruebas a 320 y 412 px. Lo que toque `supabase/`, `.github/` o `scripts/` necesita dictamen. Nada se aplica en producción sin un «aplica» expreso. Integra el Director, con el «sí» de administración.

## Fases y responsables

| Fase | Bloque | Qué incluye | Depende de | Quién | Dictamen |
|---|---|---|---|---|---|
| 0 | Quitar hoja de ruta y Presupuesto | Botón fuera de la Ruta; Nuevo trabajo con REP, INC y DIA | — | MÓVIL (en curso) | No |
| 1A | **Base visual del móvil** | Colores (fondo gris claro, tarjetas blancas, azul #2563EB para acciones, rojo #D3123E para marca y alertas, verde y ámbar con texto), Open Sans con alternativa local, botones principales de 52–56 px. Cabecera KING-OZONO® con estado de sincronización («Al día», «n pendientes», «Sin red») y Actualizar. Barra inferior con iconos. Maqueta copiada en `docs/propuestas/movil_v1_2/` | — | MÓVIL | No |
| 1B | Mis trabajos | Nuevo trabajo arriba. Cifras por tipo que filtran. Grupos «Míos» y «Sin técnico asignado», con lo urgente arriba (marca y barra lateral). Tarjetas plegables con avance «n de m hechos», equipos y una acción principal según el estado. «Desplegar/Plegar todo» | 1A | MÓVIL | No |
| 1C | Equipos | Buscador por cliente, centro, modelo, serie, pegatina o T. Cuatro cifras pulsables (Por recibir, Por terminar, Por entregar, Sin identificar), que no se suman. Lista agrupada por trabajo con el cliente delante, centro y plan o «Sin plan de mantenimiento». «Registrar equipo» y «Buscar e historial». El filtro se conserva al volver de la ficha | 1A | MÓVIL | No |
| 1D | Más, Mi jornada y Enviado | Más con tarjeta de perfil y los grupos Mi día / Trabajo / Consultar / Cerrar sesión. Mi jornada con la insignia de estado grande y Entrar / Pausa / Reanudar / Salir. Enviado con las cifras Pendientes y Confirmadas | 1A | MÓVIL | No |
| 1E | Ficha, Mediciones y piezas, Registrar equipo, Terminar trabajo | Nuevo aspecto. «Foto del equipo» en lugar de la foto de la etiqueta. Terminar trabajo (sin equipos) con resultado, qué se ha hecho, horas y firma voluntaria | 1A | MÓVIL | No, salvo que la foto necesite BD |
| 2A | Ruta del día | Selector de fecha centrado, progreso, paradas numeradas con urgencia y una acción principal, y Navegar / Ver mapa / Llamar / Posponer. «Ordenar paradas» y «Actualizar» | #597 integrado y 1A | MÓVIL | No |
| 2B | Recogida y recepción · Taller | Una acción principal por equipo y el resto en «Más acciones». Confirmar la entrada con selección | #585 integrado y 1A | MÓVIL | No |
| 2C | Entrega y firma | Selección explícita, firma voluntaria o motivo, y entrega por mensajería | #595 integrado y 1A | MÓVIL | No |
| 2D | Expediente en el móvil | Abrir expediente y anotar la causa desde la tarjeta de Mis trabajos | #588 integrado | MÓVIL | Según el caso |
| 3 | **Diagnóstico por equipo** | Pantalla Diagnóstico (avería, causa, qué haría falta, horas estimadas, fotos) desde el Taller en REP y DIA. Estado «Diagnosticado · presupuesto en oficina». La oficina lo ve en la ficha del trabajo para preparar el presupuesto | — | BD + MÓVIL | **Sí** |

## Decisiones que siguen abiertas (no se implantan sin respuesta)
1. **Nuevo trabajo desde el móvil — DECIDIDO (23/12, 11:14):** el técnico podrá abrir **Diagnóstico, Trabajo interno, Reparación e Instalación**. Son solo esos cuatro tipos y no hay «Otros tipos». **Incidencia sale de Nuevo trabajo** porque pasa a ser el Expediente SAT (#588), que el técnico podrá abrir con su propio acceso (2D). Para que la creación funcione de verdad hacen falta permisos en la base, con dictamen: es un encargo aparte (fase 3B).
2. **Clientes y centros** sigue como «Próximamente».
3. **Calendario**: fuera del móvil (no existe en la app).

## Criterios de aceptación de cada PR
- Comparar con la maqueta V1.2 a 412 px y adjuntar capturas de antes y después en la descripción, no en el repositorio.
- Sin desbordamiento a 320 px. Controles de 44 px o más. Estados con texto, no solo con color.
- Conservar la cola sin conexión, los avisos de lectura fallida y las anotaciones pendientes. No se pierden fotos, firmas ni fichajes al navegar.
- `npx tsc -b`, `npx vitest run` y `scripts/guardia_datos.sh` en verde. Codex sin P1 pendientes.
