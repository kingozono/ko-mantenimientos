# Decisiones · KO-MTO

Registro de decisiones aprobadas por administración. Una decisión nueva que contradice otra anterior la **sustituye** y lo dice expresamente. Este repositorio es **público**: aquí no se escribe ningún dato real (clientes, centros, direcciones, teléfonos, emails, NIF, códigos de cliente reales, albaranes).

Fuente completa: Maestro v3.1 (aprobado el 30/11/2026), que se custodia fuera del repositorio (ver `docs/maestro/README.md`).

## Decisiones vigentes

| Fecha | Tema | Decisión | Sustituye a |
|---|---|---|---|
| 29/11/2026 | Herramienta | App web propia; el Excel V1.4.0 v7b no se amplía más | — |
| 29/11/2026 | Alojamiento | Supabase gratuito + web en Cloudflare; la ubicación no es criterio | — |
| 29/11/2026 | Móvil | El técnico usa Android | — |
| 29/11/2026 | Equipos | Cuatro formas de detalle (identificados, cantidad, mixto, sin cantidad); ninguna obligatoria | — |
| 29/11/2026 | Renovación | El día en que se termina el último equipo del trabajo | — |
| 29/11/2026 | Rectificación | El técnico rectifica sus registros hasta que la oficina cierra el trabajo; después, solo la oficina. Nunca se borra | — |
| 29/11/2026 | Google | Cuenta de pago con tope de gasto y alertas antes del 15/02/2027 | — |
| 30/11/2026 | Albaranes tardíos | 30 días para que la app proponga la vinculación; después, la oficina vincula a mano, sin renovar otra vez ni mover el vencimiento | — |
| 30/11/2026 | Modelo · número de tablas (A) | **20 tablas**: las 19 de la lista del maestro (clientes, centros, correcciones_centro, planes, equipos, plan_equipos, trabajos, trabajo_alcance, trabajo_equipos, servicios, albaranes, salidas, paradas, rectificaciones, eventos, conflictos, fotos, pedidos_ficheros, zonas) + `usuarios`. El «17» del maestro es una errata | Maestro v3.1 §6 («diecisiete tablas») |
| 30/11/2026 | Modelo · usuarios y trabajo_equipos | Su estructura se justifica al entregar el SQL, con el caso B como prueba | — |
| 30/11/2026 | Repositorio (B) | `kingozono/ko-mantenimientos` es **público**. Sin GitHub Pro. La rama `main` se protege con un ruleset (disponible gratis en repos públicos): PR obligatoria, pruebas en verde, sin borrado ni force-push | Maestro v3.1 §12.1 («privado») |
| 30/11/2026 | Datos en GitHub | **Nunca entra un dato real** en GitHub: ni código, ni pruebas, ni encargos (issues), ni comentarios, ni PR, ni docs, ni logs de Actions. Las pruebas automáticas (pgTAP) usan solo los planes ficticios 9001 | Refuerza §4 del traspaso |
| 30/11/2026 | Pruebas con datos reales | Se prueba con **datos reales** (clientes, centros, equipos, vencimientos y rutas). Solo viven en Supabase | «En desarrollo y pruebas, solo datos ficticios» (traspaso §4) |
| 30/11/2026 | Carga de datos reales | Un script lee el Excel v7b de `02_SISTEMA_VIGENTE` (sin modificarlo) y escribe directo en Supabase, sin pasar por el repositorio. El código del script está en `migracion/`; los datos, nunca | Carga en fase 3 (maestro §10) |
| 30/11/2026 | IA y datos reales | Claude puede trabajar con los datos reales a través del conector de Supabase. Lo que salga de ellos (listados, diferencias, informes) no se copia a GitHub; si hay que guardarlo, va a S4 | «Las IA solo acceden a pruebas» y «datos reales nunca en chats» (traspaso §4) |
| 30/11/2026 | Puerta antes del primer dato real | 1) acceso con usuario y contraseña, altas cerradas; 2) permisos por fila (RLS) funcionando y probados; 3) la web de pruebas sin acceso público. Sin las tres, no se carga nada | Puerta «auditoría y copia» antes de la fase 3 (se adelanta) |
| 30/11/2026 | Google | Solo recibe direcciones, y solo cuando administración pide una ruta | — |
| 30/11/2026 | Proyecto de los datos reales | Los datos reales se cargan en `ko-mantenimientos-pruebas` (organización «King-Ozono Pruebas», la única a la que llega el conector). `ko-mantenimientos` (producción) queda vacío y sin acceso de IA hasta el arranque real | Encargo #4 |
| 30/11/2026 | Maestro y traspaso | No se publican en el repositorio (contienen nombres de personas, una referencia a un cliente real y rutas del servidor). Aquí solo va el resumen de reglas de `docs/maestro/README.md` | Encargo #4 |
| 30/11/2026 | Organización de Supabase (C) | `ko-mantenimientos-pruebas` en una organización aparte, «King-Ozono Pruebas», para que el permiso del conector no alcance a producción | — |
| 30/11/2026 | Roles de acceso | Tres roles: **administración** (todo, incluidas las cuentas), **oficina** (todo el trabajo diario, sin gestionar cuentas) y **técnico** (lee la base común y solo ve y cambia sus trabajos, asignados a él o sin asignar, mientras están abiertos). Anónimo: nada. Nadie borra desde la app. El autor de cada registro lo pone la base de datos con el usuario de la sesión | Roles `administracion` y `tecnico` (#16) |
| 30/11/2026 | Albaranes · días de retraso | Se cuentan **desde la entrega** hasta la fecha del albarán (ej.: entrega 10/12, albarán 20/01 → 41 días) | — |
| 30/11/2026 | Integración y aplicación | Claude integra los PR que cumplen: pruebas en verde, revisión de Codex del último commit sin P0/P1, conversaciones resueltas y fuera de la lista de aprobación obligatoria (ver `CLAUDE.md` › Flujo). Tras integrar, Claude aplica las migraciones en `ko-mantenimientos-pruebas`. Administración aprueba decisiones, puertas, producción, datos reales y cambios que relajen la seguridad | «Nada entra sin la aprobación de administración en cada PR» (maestro §12.3–12.6) |
| 01/12/2026 | Carga: «Dónde se hace» MIXTO | Los planes con MIXTO en el Excel se cargan como TALLER, con el valor del Excel en las notas del plan; al abrir cada trabajo se elige dónde se hace | Encargo #20 |
| 01/12/2026 | Edición de datos maestros | Solo **administración** edita desde la app clientes, centros, planes (periodicidad, uds, dónde, notas, baja lógica), equipos y zonas. Cada cambio deja evento con valor anterior y nuevo. Oficina y técnico, solo lectura. Encargos #108 (base de datos) y #109 (pantallas) | No estaba en el plan |
| 01/12/2026 | Excel y app durante la convivencia | **Gana la app**: un campo editado en la app queda protegido y una recarga del Excel no lo pisa (se generaliza la protección de direcciones) | — |
| 01/12/2026 | Filtro de zona | En vencimientos se puede elegir provincia (nivel 1) o zona (nivel 2). Encargo #110 | Solo nivel 2 |
| 01/12/2026 | Avisos (llamadas recibidas) | Las llamadas que recibe la oficina se registran como **avisos** en una pantalla aparte de «Llamadas» (que es confirmar visitas). Tipos: incidencia tras servicio o reparación, pedido de mantenimiento, reparación y presupuesto. Incidencia → el plan reclama y P1; pedido de mantenimiento → P1; reparación → abre trabajo de reparación; presupuesto → solo se apunta (se hace en el ERP). Encargos #113 y #114 | No estaba en el plan |
| 01/12/2026 | Registro de decisiones | **Toda** decisión y todo criterio que se acuerde (de negocio, de datos o técnico) se apunta en este fichero el mismo día, con su encargo. Lo que no está aquí no está decidido | — |
| 01/12/2026 | Pedidos al ERP · cuándo y precio | El pedido se genera **antes de la visita**: un pedido por trabajo, con una o varias líneas (una por artículo del ERP: referencia, descripción, cantidad y precio unitario). El precio lo pone administración. Encargo #117 | — |
| 01/12/2026 | Propuesta de precio | Para cada artículo y cliente: el precio del **último pedido de KO-MTO**; si no hay, el del **último albarán del ERP** (precio neto con su descuento; sin abonos, ceros ni líneas bonificadas al 100 %). Artículos y cantidades: los del último pedido del plan. Encargos #117 y #38 | — |
| 01/12/2026 | Importador de pedidos del ERP | Siempre **dirección de envío** (campo 13 = 1), nunca la ficha del cliente (con 0 el importador cambia la ficha). Dirección de envío identificada por el NIF `C<cliente>X<nn>` (cliente y nº de centro); campo de e-mail siempre vacío. 23 campos: 22 = País ISO de 2 letras (`ES`), 23 = Zona de **2 niveles**; vacíos, el ERP conserva lo que tenga la dirección. Encargos #53 y #117 | — |
| 01/12/2026 | S/Pedido y S/Referencia | S/Pedido = número de pedido del cliente si lo da; si no, «SAT <año>». S/Referencia = ID del plan (`cccc-cc-pp`). Encargo #117 | — |
| 01/12/2026 | Máscara de la dirección de envío | No se usa hoy: queda libre para lo que resulte más útil (pendiente de proponer) | — |
| 01/12/2026 | Avisos · plan obligatorio | Incidencia, pedido de mantenimiento y reparación necesitan el **plan** (si no, no tendrían efecto en vencimientos); el presupuesto basta con el centro. Encargo #113 | — |
| 01/12/2026 | Historial de albaranes | Se cargan las líneas de albarán del ERP de los clientes que están en KO-MTO, solo en Supabase de pruebas. Las líneas sin código de artículo quedan fuera, salvo las cuotas de mantenimiento con precio (siguiente fila). Encargo #38 | — |
| 01/12/2026 | Cuotas globales de mantenimiento | Las cuotas sin código de artículo usan el artículo **40000** «SERVICIO MANTENIMIENTO ANUAL GENERADORES DE OZONO» (ya existe en el ERP). Encargo #38 | — |
| 01/12/2026 | Fichero de pedidos importable | Solo se importa un fichero **GENERADO**, sin avisos de cambios y sin otro fichero posterior vigente con alguno de sus trabajos (si lo hay, está sustituido). La regla vive en la base de datos. Encargos #118 y #130 | — |
| 01/12/2026 | Ubicación de un equipo | Una sola ubicación por equipo: manda el trabajo en el que está fuera del cliente (recogido, en taller, o parcial/terminado en un trabajo de taller). El técnico ve dónde está un equipo de un trabajo ajeno, pero no los datos de ese trabajo. Encargos #36 y #49 | — |
| 01/12/2026 | Cambios hechos sin sesión | Una edición de administración hecha fuera de la app (conector o tarea, con su autor) deja la corrección del centro igual que si se hiciera desde la app. Encargo #126 | — |
| 01/12/2026 | Google · cuota de rutas | El cálculo de rutas vive en una función del servidor de Supabase (clave en su panel de secretos). Ordenar paradas se factura como «Compute Routes Pro»: **5.000 consultas gratis al mes** (las 10.000 son de consultas básicas). KO-MTO se para en **4.900 al mes** (decidido por administración) y pasa al orden manual con enlace a Maps. Encargos #45 y #47 | — |
| 01/12/2026 | Zonas en Datos | Se muestran **en árbol** (provincia → zona → subzona con sus CP), no en lista plana. Encargo #136 | — |
| 01/12/2026 | Casos críticos con datos reales | Aprobado probar los casos de las secciones 4, 7 y 8 del maestro con los datos migrados en pruebas; evidencias en S4, en GitHub solo el resultado. Encargo #58 | — |
