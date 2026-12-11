# Asignación de técnico (#306) · puntos de asignación y propuesta

Encargo de administración del 11/12/2026. Este documento recoge **dónde se asigna hoy** el técnico y **qué se propone**. Se implementa en este mismo PR cuando administración confirme las preguntas del final. Repositorio público: solo usuarios ficticios, sin nombres ni ID reales. No se configura producción ni se reasigna nada de forma retroactiva.

## 1. Situación actual (comprobada en `main`, 578fac0)

### Dónde se guarda el técnico
| Tabla | Columna | Quién la rellena hoy |
|---|---|---|
| `trabajos` | `tecnico_id` (puede ser nula) | Solo el disparador `asignar_tecnico` (`fn_trabajo_asignar_tecnico`, migración `20261202110000_acceso_rls.sql`): si el trabajo lo abre un **técnico**, queda asignado a él. Si lo abre la oficina o la administración, queda **sin técnico**. No hay pantalla ni función para cambiarlo. |
| `salidas` | `tecnico_id` | La oficina, en «Preparar salida» (selector). Por defecto: el único técnico activo; si hay varios, el de la última salida no anulada; si no, el primero por nombre (`tecnicoPorDefecto`, `lib/salidas.ts`). Las salidas que crea «Confirmar visitas» al aplazar a otro día heredan el técnico de la salida original (`lib/llamadas.ts`). |
| `planes` | — | **No existe** técnico habitual. |
| Empresa | — | **No existe** técnico predeterminado. |

### Puntos de creación de trabajos (todos pasan por `fn_trabajo_abrir`)
| # | Dónde | Quién | Técnico resultante hoy |
|---|---|---|---|
| T1 | `fn_pedidos_preparar` (Pedidos › «Abrir trabajos y generar TXT») | Oficina o administración | Sin técnico |
| T2 | `fn_aviso_registrar`, aviso de **reparación** (Avisos › «Nuevo aviso») | Oficina o administración | Sin técnico |
| T3 | Cola del móvil, operación `trabajo_abrir` (`fn_movil_ejecutar`) | Técnico | El propio técnico (disparador) |
| T4 | Llamada directa a `fn_trabajo_abrir` (pruebas y simulador) | Cualquiera con perfil activo | Según el disparador |

### Dónde influye el técnico del trabajo
- **Permisos:** el técnico ve y registra los trabajos suyos **y los que no tienen técnico** (RLS en `trabajos`, `fn_trabajo_es_mio`, borradores y recibir en el taller). Un trabajo asignado a **otro** técnico deja de verse en su móvil.
- **Paneles:** el filtro «Sin técnico» en Trabajos y Equipos, y el recuento `trabajos_sin_tecnico`.
- **Ruta del día:** las paradas toman el trabajo abierto del plan **que el técnico puede ver** (#236).

## 2. Propuesta

### Base de datos (una migración, con pgTAP y usuarios ficticios)
1. **Predeterminado de empresa:** tabla de una sola fila `ajustes_empresa (tecnico_predeterminado_id → usuarios)` con RLS: la leen oficina y administración, y solo se cambia con `fn_ajuste_tecnico_predeterminado(clave, tecnico)`, **solo administración**. Tiene que ser un técnico activo o nulo. Deja un evento con antes y después.
2. **Técnico habitual del plan:** `planes.tecnico_habitual_id` (nulo por defecto: **nada retroactivo**). Se cambia con `fn_plan_tecnico_habitual(clave, plan, tecnico)`, oficina o administración, con las mismas reglas y evento.
3. **Al abrir un trabajo** (`fn_trabajo_asignar_tecnico`), por este orden y **solo si el trabajo no trae técnico explícito**:
   1. lo abre un técnico → él mismo (como ahora);
   2. técnico habitual del plan, si está activo;
   3. predeterminado de la empresa, si está activo;
   4. sin técnico (como ahora).
   - El evento `trabajo_abrir` guarda el técnico elegido y de dónde viene: `HABITUAL`, `PREDETERMINADO`, `PROPIO` o `NINGUNO`.
4. **Asignar un trabajo abierto sin técnico:** `fn_trabajo_asignar(clave, trabajo, tecnico)`, oficina o administración, solo si el trabajo está **ABIERTO y sin técnico**, y con un técnico activo. Deja un evento. Un trabajo con técnico no se cambia desde aquí: sería una reasignación, y el encargo no la pide.
5. Nada en bloque: cada función actúa sobre un solo registro. No se tocan trabajos cerrados ni históricos, ni se modifica lo ya asignado.

### Pantallas
- **Administración › Datos:** «Técnico predeterminado». Selector de técnicos activos y la opción «Ninguno». Si el elegido deja de estar activo, se avisa.
- **Ficha del plan (oficina y administración):** «Técnico habitual», que se ve y se cambia. Debajo se indica el que se usará al abrir un trabajo («habitual», «predeterminado de la empresa» o «ninguno»).
- **Al crear trabajos** (Pedidos › generar, Avisos › reparación): antes de confirmar se ve a quién se asignará y por qué, y se puede elegir otro técnico activo. La elección explícita se envía y manda sobre la regla.
- **Trabajos:** en los abiertos **sin técnico**, «Asignar técnico» (oficina y administración); en el resto se muestra el asignado.
- **Preparar salida:** el técnico por defecto pasa a ser el **predeterminado activo**. Si no está configurado o no está activo, se mantiene la regla actual y se dice («Sin técnico predeterminado: se propone el de la última salida»). Siempre se puede cambiar.
- **Diferencias:** si en una parada el técnico del trabajo no coincide con el de la salida, se muestra «Trabajo asignado a otro técnico». No se cambia nada solo.

### Pruebas (usuarios ficticios)
- Dos técnicos ficticios, uno de ellos **inactivo**, más oficina y administración ficticias.
- Prioridad: explícito > propio > habitual activo > predeterminado activo > ninguno. Con el habitual inactivo se pasa al predeterminado.
- Trabajos sin asignar; asignar uno abierto sin técnico; no se puede asignar uno cerrado ni uno ya asignado.
- Accesos: el técnico no cambia ajustes, habitual ni asignación; la oficina no cambia el predeterminado.
- Ningún registro existente cambia al aplicar la migración (sin reasignación retroactiva).

## 3. Decisiones de administración (11/12/2026) y lo implementado

- **Respuestas:** sí a las cuatro preguntas (técnico propio; habitual cambiado por oficina y administración, predeterminado solo por administración; asignar solo los que no tienen técnico; en salidas, el predeterminado primero).
- **Además:** con **un único técnico activo** y sin predeterminado configurado, se usa ese **automáticamente**, sin configurar nada (origen `UNICO_ACTIVO`). Si algún día hay dos técnicos activos, deja de aplicarse sola y Datos › Planes indica que conviene configurarlo. No se escribe ningún nombre ni ID real.
- **Implementado en este PR:**
  - migración `20261211110000_tecnico_predeterminado.sql`;
  - pgTAP `054` (24 pruebas); `001` con la tabla nueva y `007` con la función interna;
  - `lib/tecnicos.ts` y `componentes/Tecnicos.tsx`:
    - ficha del plan: «Técnico habitual del plan» y a quién irá un trabajo nuevo y por qué;
    - Datos › Planes: «Técnico predeterminado de la empresa», que solo cambia administración;
    - Trabajos: «Asignar técnico» en los abiertos sin técnico;
    - Preparar salida: el predeterminado primero.
- **Corrección tras el dictamen sobre 5d30a64:**
  - La previsión (`fn_tecnico_para_plan`) solo la consultan oficina y administración, con los mismos permisos que la ficha del plan. El técnico y quien no tiene perfil la reciben rechazada.
  - La asignación automática usa una función interna, `fn_tecnico_previsto`, que no depende de quién abre el trabajo.
  - **Elección explícita al abrir**, con el selector «Técnico del trabajo»:
    - en **Pedidos**, va un `tecnico_id` en cada pedido de `fn_pedidos_preparar`;
    - en el **aviso de reparación**, va `p_tecnico_id` en `fn_aviso_registrar`;
    - la elección manda (origen `ELEGIDO`), tiene que ser un técnico activo y una incidencia no la admite;
    - en «Automático» no se envía nada y se aplica la regla, incluido el único técnico activo.
- **Pendiente:** el aviso «Trabajo asignado a otro técnico» en las paradas de una salida. Con un solo técnico activo, no cambia nada.

### Preguntas que se hicieron
1. **Trabajos que abre el propio técnico (T3):** ¿siguen asignados a él aunque el plan tenga otro técnico habitual? Propuesta: **sí**, como ahora.
2. **¿Quién cambia el técnico habitual del plan?** Propuesta: **oficina y administración**. El predeterminado de la empresa, **solo administración**.
3. **Asignar en Trabajos:** ¿solo los que no tienen técnico, como dice el encargo, o también cambiar uno ya asignado? Propuesta: **solo los que no tienen técnico**. Cambiar uno ya asignado sería otro encargo.
4. **Preparar salida:** ¿el predeterminado manda sobre «el de la última salida»? Propuesta: **sí**, y si falta, la regla actual.

Después de aplicar la migración (con aprobado y copia del día), administración configura los valores reales **en privado**, desde la pantalla. No se escriben en el repositorio.

## Cuarta vuelta (autorizada por administración, 11/12/2026): aviso por parada en «Preparar salida»

- En cada parada, si el técnico de la salida **no es el ya asignado al trabajo**, se avisa: «Trabajo asignado a otro técnico: …». El trabajo es el enlazado o, si la parada no tiene, el único abierto del plan.
- Si el técnico de la salida **no es el habitual del plan**, se avisa: «Técnico habitual del plan: …». No se repite si coincide con el del trabajo.
- Solo es un aviso: **no se reasigna nada** (ni trabajo, ni plan, ni salida). Desaparece al elegir en la salida el técnico que coincide. En salidas cerradas no se muestra.
- Pruebas con dos técnicos ficticios en `EditarSalida.test.tsx` y `salidas.test.ts`.
