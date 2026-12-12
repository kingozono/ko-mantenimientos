# Estudio #327 · Planificador SAT y agenda integrada (rutas + fabricación)

**Estado:** borrador de estudio para administración (12/12/2026). **No autoriza desarrollo, migraciones ni escrituras en producción.** Cada decisión marcada **[D]** la toma administración.

**Autor:** Claude de trabajo, desde `main` del 12/12. Revisado el 12/12 con las fuentes oficiales de Google (§7). Las cifras de producción salen de recuentos de solo lectura y se dan redondeadas, sin datos de clientes.

**Convenciones:**
- ✅ existe · 🟡 parcial · ❌ no existe.
- «Confirmado» = está en la base o en el código. «Propuesto» = lo propone este estudio. «Supuesto» = hay que medirlo o decidirlo.

---

## 1. Resumen en cinco líneas

1. Hoy KO-MTO sabe **qué** hay que hacer (vencimientos, P1–P4, trabajos, Taller) y **en qué orden** visitar (Salidas + Google Routes). No sabe **cuándo puede** Yamil: no hay jornada, ausencias, bloques de fabricación ni duraciones fiables.
2. Propuesta: una **agenda propia dentro de KO-MTO**, como única fuente de verdad, sobre la infraestructura actual (Supabase + Cloudflare). No necesita licencias nuevas; el esfuerzo de desarrollo se estima después de aprobar el estudio.
3. La agenda se basa en **bloques**: jornada, fabricación, taller, ausencia, salida y margen. Una regla de base de datos impide reservar dos veces a la misma persona. La planificación automática solo **propone**: administración aprueba.
4. **Google Calendar no se integra.** La política vigente de `CLAUDE.md` («Google: solo direcciones, solo al pedir una ruta») no lo permite, así que las opciones B y C quedan **descartadas para el piloto** (§7).
5. Antes de cualquier planificador hacen falta **datos que hoy no existen**: horario y ausencias de Yamil, duración por tipo de actuación y calidad de direcciones y zonas. Las fases 1 y 2 se ocupan de eso.

---

## 2. Inventario trazable (verificado en `main` el 12/12)

| Pieza | Estado | Dónde | Nota |
|---|---|---|---|
| Vencimientos, estado y prioridad P1–P4 | ✅ | `fn_vencimientos(p_hoy)` y `v_vencimientos` | Fuente de urgencia. Filtro «Tipo de SAT» (#326) |
| Tipo de SAT del plan (5 modalidades) | ✅ (todos los planes «Sin definir») | `planes.modalidad_sat` (#325) | Hay que rellenarlo para planificar por modalidad |
| Dónde se hace (TALLER / CENTRO) | ✅ | `planes.donde_se_hace`; `trabajos.donde_se_hace` | Pocos planes «en el centro» |
| Técnico habitual del plan y predeterminado | ✅ | `planes.tecnico_habitual_id`, `ajustes_empresa` (#306) | Base para varios técnicos en el futuro |
| Salidas (día, técnico, estado) | ✅ | `salidas` (PREPARADA → CONFIRMADA → EN_CURSO → CERRADA/ANULADA) | Sin hora de inicio ni de fin prevista |
| Paradas (orden, acción, confirmación, hora de cita, notas) | ✅ | `paradas` (`cita_hora time`, `confirmacion`, `parada_origen_id` si se aplaza) | La cita es una hora suelta, sin ventana ni duración |
| Cambios de ruta en marcha | 🟡 | #310 (sin integrar) | Reordenar y cancelar paradas no iniciadas |
| Orden de paradas con Google Routes | ✅ | `supabase/functions/ruta-optimizar`, `rutas_consultas` (tope de 4.900 al mes, #47) | Ordena y da desplazamientos; no planifica horarios |
| Zona del centro | 🟡 | `centros.zona_codigo` | Una parte de los centros, del orden del 15 %, sin zona |
| Dirección validada | 🟡 | `centros.estado_direccion` | Solo algo más de la mitad está «CONFIRMADA» |
| Horario del centro | 🟡 | `centros.horario` (texto libre, #205) | Casi vacío; texto no interpretable por máquina |
| Minutos estimados por equipo | 🟡 (casi vacío) | `equipos.minutos_estimados` | Prácticamente sin datos |
| Tiempos medidos en intervención | 🟡 (vacío) | `equipos_configuraciones.tiempos_minutos` | Pensado para mediciones del equipo, no para la duración de la visita |
| Hora real de cada operación | ✅ | `eventos.ocurrido_en` (recoger, entregar, terminar, cerrar salida…) | **Fuente para medir duraciones reales** sin GPS |
| Taller (recibido, en reparación, terminado) | ✅ | `trabajo_equipos.situacion`, pantalla Taller | No hay bloques de tiempo de taller |
| Fabricación de equipos | ❌ | — | No existe como encargo ni como bloque |
| Jornada, turnos, descansos y ausencias del técnico | ❌ | — | Hay que crearlo (fase 2) |
| Festivos | ❌ | — | Tabla de festivos (Bizkaia y nacionales) **[D]** |
| Agenda o calendario | ❌ | — | — |
| Integración con Google Calendar | ❌ | — | No permitida por la política actual (`CLAUDE.md`: Google solo para direcciones) |

**Volumen actual (orden de magnitud):** unos 270 planes activos, 1 técnico activo, pocas salidas reales todavía (piloto) y muy pocas citas con hora. Cualquier algoritmo cabe en el navegador o en una función SQL, sin infraestructura nueva.

---

## 3. Datos necesarios y su calidad

| Dato | Hoy | Necesario para | Cómo obtenerlo | Confianza inicial |
|---|---|---|---|---|
| Jornada de Yamil (días, horas, descanso) | ❌ inexistente | Capacidad diaria | **Lo indica administración con Yamil [D]**; no se supone | — |
| Ausencias, vacaciones, jornada parcial | ❌ | Capacidad | Alta manual en la agenda | — |
| Festivos | ❌ | Capacidad | Tabla anual cargada por administración | Alta |
| Bloques de fabricación | ❌ | No doble reserva | Encargo de fabricación con duración estimada y fecha comprometida | Baja al principio |
| Duración por actuación | ❌ (casi sin datos) | Encajar paradas | Tabla de partida por acción × modalidad × nº de equipos **[D]**, después ajustada con `eventos` | Baja, marcada como «estimada» |
| Desplazamiento | ✅ con Google (cuota) | Factibilidad | Routes API (ya existe); sin Google, estimación por zona **[D]** | Media |
| Citas fijas | 🟡 hora suelta | Reglas duras | Añadir ventana (desde–hasta) **[D]** | Alta cuando existe |
| Ventana horaria del centro | 🟡 texto | Reglas duras | Campo estructurado opcional, sin quitar el texto | Baja |
| Dirección y zona | 🟡 | Agrupar y calcular trayectos | Revisión de centros sin zona o con dirección por confirmar (trabajo de datos, no de código) | Media |
| Modalidad SAT | 🟡 (todo sin definir) | Tipo de visita | Rellenar los planes (administración) | — |
| Material disponible | ❌ | Factibilidad | **Fuera del piloto**: aviso manual en la parada | — |

---

## 4. Reglas duras y preferencias

**Reglas duras.** Una propuesta que incumpla una de estas reglas no es válida:
1. **Nunca dos bloques a la vez para la misma persona**: salida, fabricación, taller, ausencia o cita. Se garantiza en la base de datos con una restricción de exclusión sobre el rango de tiempo, no solo en la pantalla.
2. Nada fuera de la jornada ni en ausencias ni festivos, salvo que administración lo marque expresamente como excepción.
3. Desplazamiento + servicio + margen caben entre una cita y la siguiente. Llegada dentro de la ventana de la cita.
4. Lo confirmado (salida CONFIRMADA o EN_CURSO, cita confirmada, bloque de fabricación comprometido) **no se mueve** al replanificar. Solo se propone alrededor.
5. Descanso mínimo dentro de la jornada **[D]**.
6. No duplicar planes ni trabajos. Se respetan las reglas actuales: un trabajo de mantenimiento abierto por plan, idempotencia y RLS.
7. Si el servicio requiere un material marcado como «no disponible», no se agenda (fase posterior).

**Preferencias.** Ordenan entre propuestas válidas, con pesos que decide administración **[D]**:
- urgencia: P1 > P2 > P3 > P4 y días de retraso;
- agrupar por zona y minimizar kilómetros;
- aprovechar las horas sin llenar el 100 %, con un margen;
- pocos cambios respecto a la última versión aprobada;
- preferir el técnico habitual del plan.

---

## 5. Modelo de duración

- **Tabla de partida** (propuesta, **los valores los fija administración [D]**). Clave: `acción × modalidad SAT × nº de equipos`.
  - Ejemplo de forma, sin cifras: recogida de N equipos = base + N × unitario.
  - Las visitas en el centro llevan más tiempo por equipo que una recogida.
- Cada duración lleva su **origen**: «estimada (tabla)», «estimada (equipo)» si `minutos_estimados` está relleno, o «medida (media de las últimas k)». Nunca se muestra una estimación como medida.
- **Medición sin GPS**: duración de la parada ≈ tiempo entre el primer y el último evento de esa visita (`eventos.ocurrido_en`; el enlace del evento con su parada llega con #310, aún sin integrar), y salida ≈ desde el primer evento hasta «Fin de salida». Se descartan las medidas con huecos raros (sin cobertura).
- **Margen**: un porcentaje sobre el total del día **[D]** y una franja libre al final de la jornada para imprevistos, por haber un solo técnico.
- **Fabricación**: duración la da administración al crear el encargo; se puede ampliar. La confianza es baja hasta tener histórico.

---

## 6. Algoritmo propuesto (borrador: propone, no escribe)

1. **Elegibilidad.** Planes vencidos o próximos a vencer según `fn_vencimientos`, trabajos abiertos (entregas pendientes, reparaciones) y avisos urgentes. Fuera, todo lo que ya tiene salida confirmada.
2. **Capacidad.** Para cada día del horizonte (1–2 semanas): jornada − ausencias − festivos − **bloques comprometidos** (fabricación, taller, citas fijas) − margen = **huecos libres**.
3. **Asignación a día.** Heurística voraz por urgencia: P1 primero, luego atraso. Cada servicio va al primer día con hueco suficiente, contando un desplazamiento estimado por zona, y se prefieren días que ya tengan paradas en la misma zona.
4. **Orden dentro del día.** Google Routes ordena las paradas, si hay cuota. Después se comprueban ventanas y duraciones. Si no cabe, sale la parada menos urgente y vuelve a pendientes **con su motivo**.
5. **Resultado.** Una **propuesta** por día, con horas de trabajo, viaje y margen, más una **lista de «no cabe»** con su motivo (sin hueco, cita imposible, dirección sin confirmar…).
6. **Aprobación.** Administración acepta o edita. Solo entonces se crean o actualizan las salidas, con su flujo actual, y se registra la versión.
7. **Replanificar** ante una urgencia: se recalcula solo lo no confirmado. Lo confirmado solo cambia a mano y con aviso.

**Descartados por ahora:**
- **Solver de optimización completo** (programación entera o restricciones): sobredimensionado para un técnico y unos pocos cientos de planes; difícil de explicar.
- **Planificación autónoma en el móvil**: contradice que todo lo apruebe administración.
- **Optimizar solo por coste**: dejaría atrás obligaciones P1.

---

## 7. Agenda: interna frente a Google Calendar

**Base propuesta: agenda interna (A).**

> **La política actual no permite integrar Google Calendar.** `CLAUDE.md` (Límites) solo permite usar Google para direcciones y solo al pedir una ruta. Por eso **B y C quedan descartadas para el piloto**, y D lo está en cualquier caso. Solo podrían reconsiderarse con **las dos** condiciones siguientes:
> 1. una **aprobación expresa de administración para cambiar esa política**;
> 2. una **revisión previa** de qué datos se comparten con Google, cuánto tiempo los conserva Google y cómo se revoca el acceso y se borran los datos.
>
> Este estudio no cambia la política ni inicia ninguna integración. El análisis de B y C que sigue es solo informativo, por si algún día se plantea ese cambio.

| Criterio | A · Agenda interna (KO-MTO) | B · Leer ocupación de Google (FreeBusy) | C · Volcar lo aprobado a Google (una dirección) | D · Sincronización en las dos direcciones |
|---|---|---|---|---|
| Fuente de verdad | KO-MTO | KO-MTO + Google | KO-MTO | Ambas (conflictos) |
| Sin cobertura (móvil) | Copia local, como hoy | No aplica | No aplica | Complejo |
| Duplicados | Uno solo | — | La clave del bloque como id del evento | Difícil |
| Permiso de Google necesario | Ninguno | `calendar.freebusy` | El más acotado que sirva: `calendar.app.created` (calendario propio de la app) o `calendar.events.owned` | `calendar.events` o más |
| Privacidad | Igual que hoy (RLS) | Solo ocupado/libre | Sin datos de cliente en el evento **[D]** | Riesgo mayor |
| Recomendación | **Sí, fase 2** | **Descartada para el piloto** (no permitida por la política actual) | **Descartada para el piloto** (no permitida por la política actual) | **No** |

### Costes por separado

| Concepto | Comprobado | Sin verificar (sin cifra) |
|---|---|---|
| **Cuota de la API de Calendar** | Se cobra según el nivel del proyecto (detalle debajo de esta tabla) | Si el proyecto de Google Cloud de la empresa está en el nivel estándar |
| **Licencia** | La empresa ya tiene Google Workspace con Calendar | — |
| **Implantación** (B o C) | Hace falta OAuth con permisos acotados; una app pública con ciertos permisos debe pasar una verificación | Horas de desarrollo y si hace falta verificar la app: depende de que sea interna (solo la cuenta de la empresa) o pública |
| **Mantenimiento** (B o C) | Reintentos con espera creciente (*backoff*) ante 403/429 `usageLimits`; puede haber límites operativos, por ejemplo con escrituras rápidas en un mismo calendario | Horas al año: no se estima hasta decidir si se hace |
| **Agenda interna (A)** | Usa la base y las páginas actuales | Esfuerzo de desarrollo: se estima tras aprobar el estudio |

**Cuota de la API de Calendar** ([cuotas de Calendar](https://developers.google.com/workspace/calendar/api/guides/quotas), [precios de las API](https://developers.google.com/workspace/guides/quota-pricing); consultadas el 12/12/2026):
- **Nivel estándar:** es el nivel por defecto y su uso no genera cargos.
- **Límites:** 10.000 peticiones por minuto y proyecto, y 600 por minuto y usuario. Con un solo técnico y unas pocas citas al día, el uso previsto queda muy por debajo.
- **Nivel ampliado (de pago):** a partir del 1/4/2027, Calendar solo se cobra por encima de una franja diaria gratuita. Solo hace falta para pedir más cuota que la estándar.

**Permisos** ([permisos de Calendar](https://developers.google.com/workspace/calendar/api/auth)): la guía recomienda el permiso más acotado posible. Para la opción C bastaría un calendario propio de la app (`calendar.app.created`), sin acceso a los demás calendarios del usuario. La clasificación de sensibilidad de cada permiso no figura en esa página: se comprueba en la pantalla de consentimiento antes de decidir.

**Solo si administración aprobara antes el cambio de política, habría que revisar como mínimo:**
- comprobar las condiciones de Workspace en el EEE;
- decidir la cuenta (OAuth de la cuenta de empresa, no personal);
- guardar los tokens solo en el panel de secretos, nunca en el repositorio;
- contenido mínimo del evento: título genérico y enlace a KO-MTO, sin nombre, dirección ni teléfono del cliente.

## 8. Experiencia de uso para administración

- **Semana** (lunes–viernes; sábado opcional): columnas por día y franjas por horas. Colores por tipo: salida, fabricación, taller, ausencia, margen. Sombreado = propuesto; sólido = confirmado.
- **Bandeja de pendientes**: vencidos y próximos de Vencimientos (con sus filtros, también Tipo de SAT) y los «no cabe» de la última propuesta, con su motivo.
- **Propuesta por día**: paradas, horas de trabajo, viaje y margen, y alertas (cita imposible, jornada desbordada, dirección por confirmar). Botones «Aceptar día» y «Editar en Salidas».
- **Encargo de fabricación**: qué, cuántas unidades, duración estimada, fecha comprometida, bloque o bloques en la agenda y si se puede partir **[D]**.
- **Historial de versiones** de la planificación: quién aprobó qué y cuándo (tabla `eventos`).
- **Móvil del técnico**: solo ve su agenda aprobada (bloques del día y de la semana) y la ruta del día como hoy. No planifica.

---

## 9. Factores económicos

- Coste de licencias de la agenda interna (A): **ninguno nuevo**. Calendar (B y C) queda descartado por la política actual (§7); sus costes en §7 son solo informativos.
- Google Routes (ya en uso): con el tope actual de 4.900 consultas al mes, decidido el 01/12/2026 para quedarse en la franja gratuita de ordenar paradas (#47).
- Métricas propuestas una vez haya datos: km/día (estimados por Routes), % de horas productivas frente a viaje, servicios por día, P1 atendidos en plazo y días de atraso medio.
- La economía **ordena entre propuestas válidas**; nunca deja un P1 vencido para ahorrar kilómetros.

---

## 10. Semana ficticia de ejemplo y caso obligatorio

**Supuestos solo de ejemplo**, no son la jornada real de Yamil:
- jornada de 8:00 a 17:00 con 1 h de comida;
- margen del 10 %;
- duraciones de tabla ficticias;
- zonas ficticias Z1 (cerca del taller), Z2 (otra comarca) y Z3 (lejos, jornada larga).

| Día | Mañana | Tarde | No cabe / motivo |
|---|---|---|---|
| Lunes | **Fabricación comprometida** (bloque fijo, 8:00–13:00) | Taller: terminar 2 equipos recogidos | — |
| Martes | Salida Z2: **P1 vencido** (plan ficticio 9001-02-01) + 2 P2 de Z2 | Vuelta y entrega en Z1 | 1 P3 de Z1 → jueves |
| Miércoles | Salida Z3, jornada larga (ida 2,5 h): 3 planes P2/P3 agrupados | (sigue en Z3) | Aviso: termina fuera de jornada → requiere excepción **[D]** |
| Jueves | Salida Z1: 4 P3 + entrega | Reparación urgente surgida el martes | — |
| Viernes | **Ausencia (jornada parcial, tarde)** · Mañana: taller | — | 2 P4 → semana siguiente |

**Caso obligatorio** (fabricación el lunes por la mañana y P1 vencido en otra zona):
- El algoritmo **no** coloca el P1 el lunes por la mañana: el bloque de fabricación está comprometido y es una regla dura.
- Lunes por la tarde: el desplazamiento a Z2 más el servicio no cabe antes de las 17:00 con el margen. Propone **martes a primera hora** y explica: «P1 vencido: primer hueco viable martes 8:00; lunes ocupado por fabricación comprometida».
- Si administración necesita el P1 el lunes, solo puede hacerlo **moviendo a mano** la fabricación; la herramienta muestra qué compromiso se rompe.

**Otros casos:**

| Caso | Resultado |
|---|---|
| **Fabricación imprevista** | Bloque nuevo comprometido → la propuesta saca lo no confirmado que choca y lo devuelve a pendientes con su motivo |
| **Reparación urgente** | Entra como P1. Si solo cabe rompiendo algo confirmado, se avisa y decide administración |
| **Asturias, varios días** | Salida de varios días como bloques consecutivos, con vuelta incluida. Requiere decidir si se permite dormir fuera **[D]** |
| **Sin cobertura en el móvil** | La agenda aprobada se ve desde la copia local, como la ruta hoy |
| **Dirección incorrecta o sin zona** | No se agenda automáticamente: va a «no cabe · dirección por confirmar» |
| **Plan con SAT sin definir** | Se agenda con la duración genérica y la alerta «modalidad sin definir» |
| **Varios centros de un cliente o varios equipos** | Paradas agrupadas si están en la misma zona; la duración escala con el nº de equipos |
| **Fin de semana o festivo** | Sin capacidad salvo excepción |
| **Google no disponible o sin cuota** | Orden manual + estimación por zona, como hoy en Salidas |
| **Cambio o cancelación de cita** | La parada vuelve a pendientes; se recalcula solo lo no confirmado |

---

## 11. Fases (esfuerzo solo orientativo; se concreta tras aprobar este estudio)

| Fase | Contenido | Escribe en BD | Validación |
|---|---|---|---|
| 0 | Este estudio + decisiones **[D]** | No | Aprobación de administración |
| 1 | Datos: zonas y direcciones pendientes, Tipo de SAT de los planes, tabla de duraciones de partida | Solo datos maestros, con «aprobado» | Recuentos abstractos |
| 2 | **Agenda de disponibilidad**: jornada, ausencias, festivos, bloques de fabricación y taller; regla de no doble reserva; vistas semana y día | Sí (migración con «aprobado») | Caso obligatorio y pgTAP |
| 3 | Duraciones medidas a partir de `eventos` (solo lectura) | No | Comparar estimada frente a medida |
| 4 | **Propuesta sugerida sin escritura** (algoritmo §6) | No | Piloto en paralelo, 2–4 semanas, frente a la planificación manual |
| 5 | Aceptar propuesta → crear salidas (flujo actual) + versión | Sí, con «aprobado» | Sin duplicados; idempotencia |
| 6 | **Fuera del plan actual.** Copia a Google Calendar: solo si se aprueba antes un cambio de política y se revisan los datos compartidos, la conservación y la revocación | — | — |
| 7 | Varios técnicos (el modelo ya lleva `tecnico_id` en cada bloque) | — | — |

**Riesgos:**
- un solo técnico, sin redundancia: márgenes y franja libre;
- datos de direcciones incompletos;
- duraciones sin histórico: confianza baja al principio;
- que la herramienta se perciba como «ordenes automáticas»: mitigado porque todo lo aprueba administración.

---

## 12. Decisiones que faltan **[D]** (lo único que bloquea la fase 2; son 7, la 7 no aplica)

1. Jornada real de Yamil (días, horas y descanso) y quién da de alta sus ausencias.
2. Festivos que aplican (calendario laboral de Bizkaia y nacionales).
3. Valores de la tabla de duraciones de partida (acción × modalidad × nº de equipos) y margen del día.
4. Fabricación: ¿un encargo puede partirse en varios bloques? ¿Puede romper una salida ya confirmada?
5. Salidas largas (Asturias): ¿se permite pasar de la jornada o dormir fuera, y con qué regla?
6. Citas: ¿basta con una hora o hace falta una ventana desde–hasta?
7. ~~Google Calendar~~: **no es una decisión pendiente para el piloto.** La política actual no lo permite (§7); cambiarla sería una decisión aparte.
8. Pesos de las preferencias (urgencia frente a zona frente a kilómetros).

---

## 13. Matriz de aceptación (para cerrar #327 cuando se apruebe)

| # | Escenario | Resultado esperado | Fase |
|---|---|---|---|
| A1 | Fabricación comprometida + P1 vencido en otra zona | No hay doble reserva; el P1 va al primer hueco viable, con motivo | 2–4 |
| A2 | Intento de solapar dos bloques del técnico | La base de datos lo rechaza | 2 |
| A3 | Fabricación imprevista | Lo no confirmado que choca vuelve a pendientes, con motivo | 4 |
| A4 | Reparación urgente | Se propone; si rompe algo confirmado, solo avisa | 4 |
| A5 | Salida de varios días a Asturias | Bloques consecutivos con vuelta; alerta si pasa de la jornada | 2–4 |
| A6 | Jornada parcial y ausencia | Capacidad reducida o nula ese día | 2 |
| A7 | Festivo o fin de semana | Sin propuestas, salvo excepción | 2 |
| A8 | Dirección por confirmar o sin zona | No se agenda; va a «no cabe» | 4 |
| A9 | Plan con SAT sin definir | Duración genérica + alerta | 4 |
| A10 | Google sin cuota o caído | Orden manual + estimación por zona | 4 |
| A11 | Móvil sin cobertura | Agenda aprobada visible desde la copia local | 2 |
| A12 | Aceptar dos veces la misma propuesta | No duplica salidas (idempotencia) | 5 |
| A13 | Cambio o cancelación de cita | La parada vuelve a pendientes; lo confirmado no se toca | 4–5 |
