# Antes de pedir dictamen

Lista de comprobación nacida de los dictámenes NO APROBABLE que hemos recibido de verdad, no de buenas intenciones. Cada punto está aquí porque **ya nos costó una vuelta**, y al lado se dice cuál.

Un PR que pasa esta lista no tiene garantizado el aprobable. Uno que no la pasa lo tiene casi garantizado en contra.

---

## 1 · Migraciones y funciones

### 1.1 · Las pruebas usan las funciones reales, nunca escritura directa

Montar el escenario con `UPDATE` o `INSERT` directo a las tablas **no demuestra nada** sobre lo que hacen las funciones. Si la prueba lleva un equipo a TERMINADO con un `UPDATE`, no está probando que la función lo lleve bien: está probando que el `UPDATE` funciona.

> **#495, P1-1, dos dictámenes seguidos.** La prueba 082 llevaba los equipos a TERMINADO con escritura directa, así que no acreditaba la conservación de la marca de custodia a través de identificación, división de cantidades, terminación parcial ni rectificación.

Para montar el estado de partida: abrir el trabajo, prever el transporte, recibir, identificar, terminar parcialmente… con las funciones que usa la aplicación. Si una prueba necesita escritura directa, es señal de que falta una función o de que la prueba está probando lo que no es.

### 1.2 · La vuelta atrás se ensaya con datos, no comparando esquemas

Que el esquema quede igual **no demuestra que la aplicación siga interpretando bien los datos**. Una copia de los datos tampoco.

El ensayo mínimo es la secuencia entera: **aplicar → operar → revertir → reaplicar → operar → revertir**.

> **#512, P1 único.** La vuelta creaba su tabla de respaldo con `create table if not exists … as select`. En la segunda reversión la tabla ya existe, el `as select` no se ejecuta y las cantidades nuevas se pierden en silencio. Solo aparece si ensayas dos vueltas.

**Regla concreta para los respaldos:** crear la tabla si no existe **e insertar siempre**, conservando lo anterior. Nunca un `as select` que solo corre la primera vez.

### 1.3 · Si la vuelta borra una columna, decir qué protección depende de ella

Reponer las funciones anteriores puede **restaurar un defecto ya corregido**.

> **#495, P1-2.** La vuelta guarda la marca de custodia en un respaldo y elimina la columna operativa, pero repone funciones que no la tienen en cuenta. Resultado posible: equipos que vuelven a perder su custodia.

Si existen datos cuya protección depende de la columna, la vuelta debe **negarse a correr**, o traer un procedimiento de compatibilidad que mantenga la protección.

### 1.4 · Una bandera que se pone a `true` tiene que decir qué pasa con el `false`

> **#513, P1-1.** En la rama temporal se marcaba el préstamo con `en_alquiler = true`, y en la rama permanente no se ponía a `false` en ninguna parte. Un equipo que estuvo prestado y luego se queda seguiría figurando como préstamo para siempre.

Por cada camino que escribe una bandera, decir expresamente qué escribe el camino contrario. «No tocarla» es una decisión válida, pero hay que haberla tomado.

### 1.5 · Fechas emparejadas: una sola fecha efectiva

Cuando una operación da de baja un registro y de alta otro, las dos fechas tienen que salir del mismo sitio.

> **#513, P1-2.** El retirado salía con `greatest(alta_en, fecha)` y el sustituto entraba con `fecha`. Si el alta original era posterior, uno sale un día y el otro entra otro, y el plan queda con un hueco o un solape.

Calcular una fecha efectiva, usarla en los dos lados, y rechazar la entrada incoherente en vez de arreglarla por detrás con `greatest` o `coalesce`.

### 1.6 · Un parámetro nuevo obligatorio necesita plan para lo que ya está en vuelo

Las operaciones que ya están en la cola del móvil se escribieron con la firma vieja. Si el parámetro nuevo es obligatorio, **fallarán al procesarse**.

> **#513, P1-3.** La cobertura se hizo obligatoria y sin valor por defecto, por una decisión deliberada; lo que faltaba era cómo se recuperan las operaciones encoladas antes del cambio, conservando su identidad.

La salida **no** es poner un valor por defecto, porque eso deshace la decisión. Es una condición de compatibilidad explícita antes del despliegue.

### 1.7 · Seguridad, siempre

- Funciones SECURITY DEFINER con `search_path` fijo.
- Sin permisos de ejecución para `anon`.
- Tablas nuevas con RLS activada y sus políticas.
- Tablas de respaldo: también.

---

## 2 · Al preparar el encargo de dictamen (coordinación)

### 2.1 · El diferencial, contra el main del momento y con `merge-tree`

`git diff main...rama` (tres puntos) parte del antepasado común y **arrastra todo lo que ya está en main** si la rama se bifurcó antes.

> **#495, 16/12.** Le mandamos al revisor un diferencial de 12 ficheros y 2978 líneas que incluía entera una migración ya aplicada en producción. El real eran 5 ficheros y 1082 líneas. El revisor lo detectó, pidió el diferencial correcto, y de paso sacó una conclusión equivocada sobre si el candidato había cambiado. Culpa de quien preparó el paquete, no suya.

Lo correcto: `git merge-tree --write-tree main rama` y diferenciar contra el árbol que sale. Eso es exactamente lo que entraría.

### 2.2 · PR encadenados: cada uno contra su base real

Si el segundo PR está construido sobre el primero, presentarlo contra main hace que el revisor vea el primero dos veces.

> **#512 y #513.** El segundo se presentó contra el primero. Si se hubieran mandado los dos contra main, habrían sido 2049 líneas en vez de 937, con la mitad repetida.

### 2.3 · El estado del PR se comprueba, no se recuerda

> **16/12.** Se dieron por «limpios» cuatro PR a partir de una lista propia. Al mirarlos: uno tenía una prueba fallando y dos defectos sin resolver, y otros dos esperaban dictamen. Solo uno estaba listo.

Antes de decir que algo está listo: mirar los checks del PR y los comentarios sin resolver.

### 2.4 · La línea del dictamen va sola en su renglón

`Dictamen sobre <SHA de 40 caracteres>: APROBABLE`, sin nada delante ni detrás **en esa misma línea**. Dentro de un párrafo el control automático no la reconoce y el candado no se abre.

### 2.5 · Antes de fusionar, `git merge-tree` contra el main de ese momento

Dos PR que entran limpios por separado pueden chocar entre sí, y main cambia con cada integración.

> **16/12.** Se integró un PR antes que otro tocando los dos la misma línea de una prueba, y hubo que rehacer el segundo.

Comprobar también si los PR pendientes **comparten ficheros** entre ellos: si no comparten ninguno, el orden da igual.

---

## 3 · Nivel de revisión

No todo merece el mismo escrutinio, y tratarlo igual gasta en lo trivial la atención que hace falta para lo serio.

- **Leve** — documentación y textos que no cambian comportamiento. Se comprueba que el texto diga la verdad, que no haya datos reales y que no cambie una regla por la puerta de atrás. Minutos.
- **Completa** — migraciones, permisos, funciones y cualquier cosa que llegue a producción. Aquí no se afloja: el peor caso es un dato que no se recupera.

**Una nota que remite a una regla existente es leve. Una que la modifica, sube a completa.**

> El motivo de no aflojar en la segunda categoría, con un caso real: en BD-14, la guarda que impide cerrar un trabajo con equipos pendientes contaba también equipos que nunca habían salido del cliente. Con eso dentro, diez tipos de trabajo se habrían podido abrir y no se habrían podido cerrar jamás. No se veía leyendo: hubo que reproducirlo.

---

## 4 · Acreditar, no afirmar

Cuando el dictamen depende de una decisión previa, **adjuntarla**. Un revisor sin acceso al histórico no puede dar por buena una afirmación.

> **#490.** Se reprochó que el texto nombrase a un revisor distinto del que figuraba en una decisión visible en el propio diferencial. La decisión que manda era posterior y estaba en `CLAUDE.md`, pero no se le acreditó en el paquete. El revisor hizo bien en no darla por supuesta.
