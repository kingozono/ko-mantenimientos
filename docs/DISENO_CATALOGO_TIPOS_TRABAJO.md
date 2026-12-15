# Diseño: catálogo de 13 tipos de trabajo (A-3 v2, paso 2)

BORRADOR. No se aplica en ningún Supabase ni en producción. Sustituye al PR #464 (3 tipos nuevos). Parte del inventario
`docs/INVENTARIO_TIPO_Y_PLAN_EN_TRABAJOS.md` (paso 1) y de `05_DECISIONES_20261215-1100` (catálogo de 13 tipos aprobado por administración
a las 10:53; esa aprobación no autoriza ninguna migración ni despliegue).

**Límite de este trabajo:** el documento completo del paquete (`SAT-KO_Catalogo_13_tipos_de_trabajo_V1_2_paquete_administrador`, fichas y
contrato de datos) no se pudo leer desde esta sesión. Las reglas por tipo salen del mensaje del coordinador, de `05_DECISIONES_1100` y del
catálogo ya codificado en `app/src/lib/nuevoTrabajo.ts`. Lo que dependa del paquete está marcado como «a confirmar».

## 1. Qué hace la migración `20261215190000_catalogo_tipos_trabajo.sql`

1. Crea la tabla `tipos_trabajo` (RLS; lectura para oficina y técnico; escritura solo servicio) con los 13 tipos, su código estable de tres
   letras y sus reglas. Las reglas se cambian con una migración, no en la pantalla.
2. `trabajos.tipo` pasa de una lista cerrada de dos valores a una clave foránea al catálogo. **No se renombra ningún dato:** el valor
   guardado de MTO sigue siendo `MANTENIMIENTO` y el de REP, `REPARACION`; los otros 11 se guardan con su código.
3. `trabajos.plan_id` admite vacío. Se añaden `cliente_id` y `centro_id` (uno u otro, nunca los dos; con plan, ninguno: salen del plan).
4. Un único punto de reglas (`fn_trabajo_reglas_tipo`) usado por un disparador (cubre la inserción directa que RLS permite a oficina) y por
   `fn_trabajo_abrir`.
5. **Todo lo nuevo nace cerrado.** `alta_habilitada` es verdadero solo para MTO y REP (con plan, como hoy) y `alta_sin_plan_habilitada` es
   falso para todos. Abrir un tipo cerrado devuelve «El tipo X (COD) aún no se puede abrir: <lo que falta>». Así no se habilita ninguna
   escritura incompatible con lo que todavía no está resuelto.
6. `fn_trabajo_abrir` pasa de 9 a 12 argumentos (centro, cliente y dónde se hace); acepta el tipo por valor guardado o por código; el evento
   guarda tipo y código. Los técnicos siguen abriendo MTO con plan por la cola del móvil; el resto, solo oficina y administración.
7. El cambio de tipo de un trabajo existente se rechaza hasta decidir las transiciones.

No toca: servicios, vencimientos, pedidos y TXT, vistas, RLS de trabajos, ni las funciones de cierre y resultados (con las altas cerradas no
puede existir una fila que las rompa). Cada tipo tiene su lista de lo que falta (sección 4).

## 2. Reglas por tipo (lo que el servidor impone hoy)

| Código | Valor guardado | Plan | Cliente o centro | Dónde por defecto | Quién abre | Alta hoy |
|---|---|---|---|---|---|---|
| MTO | MANTENIMIENTO | obligatorio | los da el plan | — | técnico (cola), oficina, admin | sí, con plan |
| MTP | MTP | prohibido | obligatorio | — | oficina, admin | no |
| INC | INC | opcional | obligatorio | — | oficina, admin | no |
| DIA | DIA | opcional | obligatorio | — | oficina, admin | no |
| REP | REPARACION | opcional | obligatorio | — | técnico (cola) con plan; oficina | sí, con plan; sin plan no |
| REM | REM | no requerido | obligatorio | — | oficina, admin | no |
| PRE | PRE | opcional | obligatorio | — | oficina, admin | no |
| EST | EST | opcional | obligatorio | — | oficina, admin | no |
| INS | INS | opcional | obligatorio | — | oficina, admin | no |
| DES | DES | opcional | obligatorio | — | oficina, admin | no |
| FAB | FAB | prohibido | no requerido (sin inventar cliente) | TALLER | oficina, admin | no |
| ALQ | ALQ | no requerido | según la actuación | — | oficina, admin | no |
| INT | INT | prohibido | no requerido | TALLER | oficina, admin | no |

Para el servidor «opcional» y «no requerido» son lo mismo (se admite con y sin plan); la diferencia es de pantalla. «Según la actuación»
(ALQ) no exige nada hoy porque la regla no está definida.

## 3. Pruebas

`supabase/tests/080_catalogo_tipos_trabajo.sql` (66 casos): datos del catálogo, restricciones y permisos; matriz de 13 tipos × 4 variantes
(con plan, sin plan con cliente, con centro, sin ninguno), abriendo los tipos solo dentro de la prueba (termina en ROLLBACK); `fn_trabajo_abrir`
(clave repetida, código y valor guardado, rol, dónde por defecto, inexistentes); cambio de tipo; permisos. Adaptadas por el nuevo contrato:
001, 007, 069 y 071. La vuelta atrás `supabase/vueltas/vuelta_20261215190000_catalogo_tipos_trabajo.sql` deja el esquema idéntico al de main
y se niega si ya hay trabajos que dependen del catálogo.

## 4. Antes de abrir cada tipo (de la sección 6 del inventario)

- **Cierre sin servicio:** `fn_trabajo_cerrar` exige un resultado REALIZADO de `v_trabajos_progreso`; un trabajo sin plan o de tipo nuevo no se
  puede cerrar hoy (la prueba F6 lo documenta).
- **Pedidos y TXT:** `fn_pedidos_contenido` une con planes (un trabajo sin plan desaparece sin avisar) y rotula todo lo que no es REPARACION
  como «Mantenimiento equipos de ozono». Falta el rótulo por tipo y el T-xxxxx en pedidos sin plan (pendiente de probar en Líder).
- **Equipos sin plan:** `fn_trabajo_identificar`, `fn_equipo_colocar_en_centro` y `fn_equipos_para_recogida` fallan o descartan con plan vacío.
- **Panel:** `v_panel_oficina` cuenta solo MANTENIMIENTO y REPARACION; los tipos nuevos quedan fuera de ambos contadores.
- **App:** tipos fijos `'MANTENIMIENTO'|'REPARACION'` en 8 módulos y textos con `?:`; consultas con `planes(centros(clientes(...)))` incrustado.
- **Técnicos:** `tecnico_lee` mostraría los no asignados de cualquier tipo; `asignar_tecnico` asigna técnico por defecto (EST no debería).
- **Identidad única INC→DIA→PRE→REP (#403, #392):** falta el historial de transiciones y la conversión aviso→trabajo conservando el número.
- **Servicios y vencimientos:** qué cuenta cada tipo para el vencimiento del plan.

## 5. Decisiones que faltan para administración

1. **Cliente o centro «obligatorio»:** ¿basta el cliente o hay que identificar el centro? (D09 habla de centro identificado). Hoy se admite
   uno de los dos, no ambos.
2. **REM:** canales, estado «pendiente», permisos y tarifas.
3. **EST:** confirmar que no lleva técnico asignado (hoy se asignaría el de por defecto).
4. **PRE:** alcance de la excepción, estados y versiones.
5. **Permisos y transiciones:** quién da el alta de cada tipo, cambio de tipo, cierre y reapertura; matriz INC→DIA→PRE→REP.
6. **MTP:** tarifas.
7. **ALQ:** reglas y qué es «según la actuación».
8. **Cobros:** diagnóstico y visita, vigencia de presupuestos, portes y garantía.
9. **FAB e INT:** mínimos que se piden; si «taller» por defecto es lo correcto.
10. **Líder:** series y referencias; T-xxxxx en pedidos sin plan.
11. **Varios abiertos:** hoy un abierto por plan y tipo. ¿Igual para los tipos nuevos?
12. **Vencimientos y panel:** qué cuenta cada tipo; si un INC abierto marca el plan como «reclama» como hoy hace un aviso INCIDENCIA.
13. **Técnico:** si ve los trabajos sin asignar de los tipos nuevos.
14. **Sin plan → plan:** si un trabajo sin plan puede vincularse después a un plan.
15. **Menú:** diseño del selector con 13 tipos (la app de main ya lo muestra; habilita solo lo que el servidor admite).
16. **Prueba de restauración real (#43):** antes de cualquier cambio de esquema en producción.

Nota: hay indicación de congelar main salvo arreglos y de priorizar la prueba de restauración #43; esta rama es borrador y no toca main.
