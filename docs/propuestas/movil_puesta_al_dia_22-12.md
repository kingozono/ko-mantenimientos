# Móvil · Puesta al día del 22/12/2026

Encargo de administración (22/12, 19:43): «Encarga las pantallas mejoradas y actualizadas para móvil». Lo hace KO-SAT · MÓVIL.

Este documento recoge la **auditoría a 412 px** de las pantallas que usa el técnico en el móvil (barra Ruta · Trabajos · Equipos · Más) y de las que la oficina abre desde el móvil, **lo que se arregla en este PR** y **lo que queda para después de los PR pendientes** (#597, #595, #588, #585), para no hacer dos veces lo mismo.

Repositorio público: todo lo de aquí se ha comprobado con los datos ficticios 9001 de `app/src/pruebas/`. Ningún dato real.

## Cómo se ha auditado

- Cada pantalla se monta con Vitest (la app entera, con el cliente de mentira y datos ficticios), se vuelca el HTML y se abre en Chrome a **412 × 915 px** con los estilos de la app.
- En cada captura se mide de forma automática: controles con menos de **44 px** de alto, elementos que **se salen** por la derecha y textos **cortados** (con `overflow` oculto). Después se revisa a ojo.
- Las capturas de antes y después no se suben al repositorio (llevan la cabecera y la barra completas); se adjuntan al PR como descripción y se guardan fuera de él.

Pantallas revisadas: Ruta del día · Mis trabajos · Nuevo trabajo · Equipos · Más · Mi jornada (apagada, cuenta que no ficha, fuera de jornada, trabajando, en pausa) · Taller · Recogida · Entrega · Mantenimiento en el centro · Terminar trabajo (tipos sin equipos) · y, de la oficina en el móvil, Ficha del equipo (de baja) y Avisos.

## Resultado por pantalla

| Pantalla | Problemas reales encontrados | Qué se hace |
|---|---|---|
| **Mis trabajos** (Trabajos) | La urgencia (#544) **no se veía**: ni marca ni orden. | **Hecho**: «Urgente»/«Alta · hasta dd/mm» bajo el título, barra lateral roja o ámbar, y lo urgente primero **dentro** de cada grupo (los suyos primero, los sin técnico al final, como fijó el P1-1 del 20/12). Si no se puede comprobar la urgencia, se dice; sin la migración, todo como antes. |
| **Recogida · Entrega · Mantenimiento en el centro · Terminar trabajo** | La cabecera «T-nnnnn · Tipo» **no decía si el trabajo es urgente**. | **Hecho**: la marca sale bajo el título (solo Urgente y Alta; Normal no lleva marca). |
| **Equipos** (móvil, tarjetas) | Un equipo **de baja** rompía la tarjeta: la marca «De baja · motivo» se estiraba hasta tapar el nombre, y el texto de intercambio o sustitución **se salía** de la pantalla (hasta 486 px). Los enlaces al trabajo («Mantenimiento 12») medían **22 px** de alto. | **Hecho**: nombre, «De baja · motivo» y movimientos en un solo bloque a la derecha; los textos largos parten línea; el enlace al trabajo, 44 px de alto. |
| **Ficha del equipo** (oficina en el móvil) | Arriba solo decía «De baja»; el **motivo** quedaba abajo, en el bloque «Baja». | **Hecho**: arriba dice «De baja · motivo» (el bloque «Baja» sigue con fecha y autor). |
| **Mi jornada** | 1) El **estado** no se leía de un vistazo («Trabajando · 11 h 52 min hoy» en texto pequeño). 2) Con el registro **ya en marcha**, a quien no ficha le salía «**Próximamente**» y «tu cuenta todavía no está dada de alta» aunque administración hubiera marcado «no ficha». 3) Al pulsar, **todos** los botones decían «Fichando…». 4) «Otro fichaje» medía **25 px** de alto y sus botones eran pequeños. | **Hecho**: insignia grande «Fuera de jornada» / «Trabajando desde las hh:mm» / «En pausa desde las hh:mm» y debajo las horas trabajadas; mensajes distintos para «sin dar de alta» y «no fichas» (sin «Próximamente»); «Fichando…» solo en el botón pulsado; «Otro fichaje» y sus botones a 44 px. Con el registro apagado sigue «Próximamente» (correcto: aún no está en marcha). |
| **Nuevo trabajo** (móvil) | «← Mis trabajos» medía **19 px** de alto. | **Hecho**: 44 px. |
| **Ruta del día** | La urgencia ya se ve (#544). El título de cada parada sale **centrado** y la insignia de estado parte en dos líneas; el aviso amarillo «El trabajo de esta parada ya no está abierto o no es tuyo» confunde. | **Después de #597** (toca `RutaDia.tsx` y `ruta-dia.css`). No se toca aquí. |
| **Taller** | Urgencia ya visible (#544). Sin problemas de tamaño. | Nada. |
| **Recogida** | Los botones «Foto del equipo (entorno y estado)», «Intercambiar equipo», «Dar entrada en el taller…» van en **dos columnas** y el texto parte en hasta **4 líneas**; demasiados botones juntos por equipo. | **Después de #585** (custodia y traslados cambia la recogida y sus situaciones). Propuesta: una acción principal por equipo a lo ancho y el resto en «Más acciones». |
| **Entrega** | Enlace «taller» dentro del texto de 19 px. | **Después de #595** (entrega por mensajería cambia `Entrega.tsx`). |
| **Terminar trabajo** | Sin cobertura sale un aviso amarillo largo («Ahora mismo no se puede comprobar si la base admite…»). Es correcto pero largo. | Anotado: acortar el texto cuando se toque esta pantalla; no depende de ningún PR. |
| **Más** | Correcto: Mi día · Trabajo · Consultar, filas de 44 px o más. | Nada. |
| **Avisos** (oficina en el móvil) | Recién cambiada por #600 (tipo de trabajo). La insignia de tipo sale en su propia línea en «Incidencia» y en línea en los demás; «Editar» va desplazado; enlaces de plan y de trabajo de 19-22 px. | Anotado para la siguiente vuelta de Avisos (no se toca justo después de #600). |
| **Menú de la oficina en el móvil** | La fila de pestañas de arriba se desplaza de lado (es su diseño, #300); no es un fallo. | Nada. |

Falsos positivos de la medición, para que no se vuelvan a apuntar: el botón «Actualizar» de la cabecera mide 40 px pero tiene 4 px de zona de toque extra por cada lado (48 px); los `input` de foto ocultos (`oculto-visual`) y los textos «Día anterior/siguiente» de la Ruta son solo para lectores de pantalla.

## Lo que ya reflejaba bien el móvil (sin cambios)

- **Custodia por `recibido_en`** (#554): «Mis trabajos» y el Taller ya distinguen lo que ha entrado de verdad en el taller.
- **Pedidos sin plan** (#553) y **avisos con tipo de trabajo** (#600): son de la oficina; en el móvil del técnico no hay pantalla que los enseñe.

## Pendientes, por PR

- **Después de #597** (paradas resueltas desde oficina en la Ruta del día): título de la parada alineado a la izquierda, insignias en una línea, y quitar el aviso amarillo confuso (lo resuelve el propio #597).
- **Después de #595** (entrega por mensajería): repasar la Entrega a 412 px con el nuevo camino (enlace «taller» a 44 px, orden de los bloques Entregar / Resultado).
- **Después de #585** (custodia y traslados): Recogida con una acción principal por equipo y el resto plegado; la situación «Trasladado» con su color en «Mis trabajos» y en Equipos.
- **Después de #588** (expediente SAT): cuando el técnico pueda abrir expedientes y anotar la causa, decidir dónde va en el móvil (propuesta: en la tarjeta del trabajo de «Mis trabajos», no en la barra).

## Pruebas

`app/src/pantallas/MovilPuestaAlDia.test.tsx` (datos ficticios 9001): orden y marcas de urgencia en «Mis trabajos» (con la caducada como Normal, sin migración sin marcas, fallo de lectura avisado), urgencia en la cabecera de la recogida (y nada en Normal), los tres estados de «Mi jornada» con su hora, «Fichando…» solo en el botón pulsado, los mensajes de «no fichas» y «sin dar de alta», el motivo de baja junto al nombre en la tarjeta de Equipos y en la cabecera de la ficha del equipo.
