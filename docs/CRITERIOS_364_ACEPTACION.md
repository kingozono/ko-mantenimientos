# #364 · Criterios de #56, #57 y #60 sin doble registro en Excel

**Estado:** propuesta, **pendiente de que administración la apruebe**. Los encargos #56, #57 y #60 no se cambian hasta entonces. #60 tiene las etiquetas `puerta` y `decisión`.
**Origen:** decisión de administración del 13/12/2026 y Adenda 01 de la auditoría (Astra 6.3).
**Repositorio público:** aquí solo van criterios y resultados agregados; los detalles de cada salida se guardan en S4.

## Decisión de partida (13/12/2026)

**KO-MTO es la fuente de verdad.** Excel queda solo como histórico y para contrastar la importación a una fecha de corte. **No se vuelve a registrar nada en Excel** (ni en paralelo, ni para comprobar).

Por eso los criterios actuales ya no sirven:
- «mismos resultados que el Excel»;
- «datos tecleados dos veces»;
- «retirada del Excel».

## Propuesta de texto para cada encargo

### #38 y #44 · Cuadre con el Excel (referencia)
- Se cuadran **solo el periodo y los registros importados**, hasta la fecha de corte de la carga.
- Las diferencias posteriores al corte (altas, servicios, ajustes y bajas hechas ya en KO-MTO) **no son errores**: se clasifican y no se sobrescribe la actividad reciente.

### #56 · Primera salida real validada en KO-MTO (antes «Salida en paralelo 1»)
**Objetivo.** Validar una salida real completa registrada **una sola vez**, en la app.

**Criterio de aceptación**
- [ ] Parada y parte de la salida coinciden con lo hecho.
- [ ] Equipos o cantidades de cada trabajo correctos.
- [ ] Recogida, entrada en taller, entrega y resultado registrados y coherentes entre sí.
- [ ] Vencimiento resultante correcto (lo calcula `fn_vencimientos`).
- [ ] Pedido del ERP correcto, cuando proceda.
- [ ] Registro mínimo de la salida hecho (ver abajo).

### #57 · Segunda salida real validada (antes «Salida en paralelo 2»)
**Objetivo.** Repetir con una segunda salida real, mejor si incluye un parcial, un aplazamiento o varias recogidas.

**Criterio de aceptación**
- [ ] Mismos puntos que #56.
- [ ] Las excepciones que no aparezcan en la salida real se prueban con datos ficticios 9001 (simulador). Se anota cuáles.
- [ ] Registro mínimo de la salida hecho.

### #60 · Aceptación operativa de KO-MTO (antes «Retirada del Excel»)
**Objetivo.** Dar por aceptado el uso operativo de KO-MTO como única herramienta de registro.

**Criterio de aceptación**
- [ ] #56 y #57 aceptadas.
- [ ] Casos críticos superados (incluidos los P0 de la auditoría del 13/12, corregidos y con sus migraciones aplicadas con «aprobado»).
- [ ] Diferencias explicadas (las de #38/#44 hasta el corte y las de #56/#57).
- [ ] Restauración comprobada (copia del día restaurada en un entorno de prueba).
- [ ] Pedidos aprobados, o un procedimiento provisional por escrito.
- [ ] «Aprobado» expreso de administración en este encargo.

## Registro mínimo de cada salida (privado, en S4)

Por salida se anotan:
- fecha;
- responsable de la revisión;
- tiempos (preparación, salida y gestión posterior);
- movimientos (recogidas, entradas en taller y entregas);
- incidencias;
- discrepancias encontradas y cómo se resolvieron;
- conformidad.

**En el repositorio solo se publican resultados agregados**, por ejemplo: «salida 1: 0 discrepancias abiertas; 2 resueltas; 35 min de gestión». Nunca clientes, centros, direcciones ni números de albarán.

## Qué falta para cerrar #364

1. Administración aprueba (o corrige) este texto.
2. Con su «aprobado», se actualizan los encargos #56, #57 y #60 y la línea de `docs/PLAN.md` («Dos salidas reales en paralelo, medida y retirada del Excel»).
