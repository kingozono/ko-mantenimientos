# #339 · Equipos y foto de etiqueta — diseño y propuesta auditada

Estado: **propuesta**. Nada de este documento se ha aplicado. La parte B necesita migración y el «aprobado» de administración.
Repositorio público: sin datos reales; los ejemplos usan el equipo ficticio 501 y los planes `9001-xx-xx`.

## 1. Qué se edita hoy en la ficha del equipo

Datos → Equipos → editar (`/datos/equipos/:id`) guarda con `fn_dato_editar`: solo administración, con evento y comprobación `antes` (si otra persona cambió el equipo, avisa y no pisa).

| Campo | ¿Se edita? | Notas |
|---|---|---|
| Centro (`centro_id`) | Solo en el alta | Cambiar de centro no está en la ficha; es otra operación (ver inventario, 4.6) |
| Modelo (`modelo`, `modelo_id`) | Sí | `modelo_id` lo enlaza al catálogo (#178) |
| Número de serie | Sí | Formato `KO-00000` si es la pegatina del taller (#282); único |
| Dónde se mantiene | Sí | TALLER / CENTRO |
| Minutos estimados | Sí | Entero ≥ 1 |
| Activo | Sí | Baja lógica; nada se borra |
| Configuración de referencia | Sí, aparte | Bloque «Configuración» (#153) |
| **Foto de la etiqueta** | **No se ve ni se gestiona** | Es lo que cubre este encargo |

Conclusión: los campos del equipo ya se corrigen con los permisos actuales. Lo que falta es la foto.

## 2. Parte A — lo que entra ahora (permisos actuales, sin migración)

Rama `equipos-foto-339`:

1. **Técnico: «Usar foto» / «Repetir» / «Descartar» antes de enviar** (`componentes/FotosRegistro.tsx`). La foto se ve en pequeño. No entra en la cola hasta pulsar «Usar foto». Un formato no admitido se avisa sin entrar en la cola. Una vez enviada, el técnico no la cambia, igual que hoy.
2. **Fotos de la etiqueta en la ficha del equipo, solo lectura** (`componentes/FotosEquipo.tsx` + `lib/fotosEquipo.ts`).
   - Junta las fotos enviadas del propio equipo (`equipos/<id>`) y de sus intervenciones (`trabajo_equipos` de ese equipo).
   - Orden: de la más reciente a la más antigua. La primera se señala «Última foto», que **no** es la oficial.
   - «Ver foto» abre un enlace firmado de 5 minutos al depósito privado.
   - Permisos que usa, todos existentes: la RLS `oficina_lee` de `fotos` y la política `fotos_ve` del depósito.
   - **Sin montar todavía**: va en `DatoFicha.tsx` (una línea junto a `ConfiguracionEquipo`), el mismo archivo que cambia #342. Se monta en un PR pequeño después de integrar #342.

Pruebas: `FotosEquipo.test.tsx` (4) y 2 casos nuevos en `Recogida.test.tsx`.

Se puede añadir más adelante, sin migración: subir una foto desde la ficha con `FotosRegistro tabla="equipos"`. `fn_foto_permitida` ya admite a la oficina en `equipos/<id>`. Queda fuera de este turno para no tocar la ficha compartida.

## 3. Parte B — foto oficial: marcar, sustituir, retirar (**requiere migración y «aprobado»**)

### Reglas

- La foto oficial es un **puntero** a una foto ya registrada. Marcarla, sustituirla o retirarla **no borra ni mueve** ningún archivo del depósito. Tampoco cambia la fila de `fotos` ni el parte (`trabajo_equipos`, `servicios`, albaranes): un parte cerrado sigue mostrando la foto que se hizo.
- Solo **administración** puede hacerlo. Técnico y oficina: sin cambio de permisos.
- Siempre con **motivo**, autor, fecha y fila en `eventos`. El historial es completo: nunca se actualiza una fila de oficial, se cierra y se abre otra.
- **Concurrencia**: la llamada lleva la oficial que se ve en pantalla (`p_antes`). Si otra persona la cambió entre medias, error «La foto oficial ha cambiado: recarga» y no se pisa.
- **Idempotente** por clave de operación: repetir no duplica.
- La foto tiene que ser de ese equipo: `equipos/<id>`, o un `trabajo_equipos` no anulado con ese `equipo_id`.

### Migración propuesta (borrador; no está en `supabase/migrations/`)

```sql
create table public.equipos_foto_oficial (
  id              bigint generated always as identity primary key,
  equipo_id       bigint not null references public.equipos (id),
  foto_id         bigint not null references public.fotos (id),
  motivo          text not null check (length(btrim(motivo)) > 0),
  marcada_por     uuid not null references public.usuarios (id),
  marcada_en      timestamptz not null default now(),
  retirada_en     timestamptz,
  retirada_por    uuid references public.usuarios (id),
  motivo_retirada text,
  clave_operacion uuid not null unique,
  check ((retirada_en is null) = (retirada_por is null)),
  check (retirada_en is null or length(btrim(coalesce(motivo_retirada, ''))) > 0)
);
create unique index equipos_foto_oficial_vigente on public.equipos_foto_oficial (equipo_id) where retirada_en is null;
create index equipos_foto_oficial_foto_idx on public.equipos_foto_oficial (foto_id);
alter table public.equipos_foto_oficial enable row level security;
revoke insert, update, delete on public.equipos_foto_oficial from authenticated;   -- solo por funciones
create policy oficina_lee on public.equipos_foto_oficial for select to authenticated
  using ((select public.fn_es_oficina()));

-- Marca (o sustituye) la oficial. p_antes: foto_id oficial que se veía (null si no había).
create function public.fn_equipo_foto_oficial_marcar(
  p_clave uuid, p_equipo_id bigint, p_foto_id bigint, p_motivo text, p_antes bigint)
returns bigint language plpgsql security definer set search_path = '' as $$ … $$;
--   1. rol = administracion; motivo no vacío; clave ya usada → mismo resultado o error «otros datos».
--   2. lock del equipo (select … for update en equipos).
--   3. la foto es del equipo y está ENVIADA.
--   4. vigente actual ≠ p_antes → 'La foto oficial ha cambiado: recarga'. Si ya es esa foto → error «ya es la oficial».
--   5. cierra la vigente (retirada_* con «Sustituida: <motivo>»), inserta la nueva, evento 'equipo_foto_oficial_marcar'.

-- Retira la oficial sin poner otra (el equipo queda sin oficial).
create function public.fn_equipo_foto_oficial_retirar(
  p_clave uuid, p_equipo_id bigint, p_motivo text, p_antes bigint)
returns void language plpgsql security definer set search_path = '' as $$ … $$;
--   mismas comprobaciones; evento 'equipo_foto_oficial_retirar'.
```

Pruebas pgTAP previstas (`supabase/tests/0xx_foto_oficial.sql`):

- solo administración (oficina y técnico, error);
- foto de otro equipo, error; foto PENDIENTE, error;
- `p_antes` desfasado, error y nada cambia;
- sustituir deja exactamente una vigente y la anterior cerrada con motivo;
- retirar deja cero vigentes;
- clave repetida: mismo id, sin fila nueva; clave con otros datos, error;
- los objetos del depósito, `fotos` y el `trabajo_equipos` del parte quedan idénticos (recuento y contenido);
- sin `insert/update/delete` directos desde `authenticated`.

### Pantalla (cuando exista la migración)

- En «Fotos de la etiqueta»: insignia «Oficial» en la vigente y botones «Marcar como oficial» en las demás. Más «Retirar oficial», que pide motivo y avisa de que la foto y el parte no cambian.
- Historial plegable: quién, cuándo, motivo.

### Qué necesita «aprobado»

Es una tabla nueva con RLS y dos funciones con permiso para administración. Por la regla de CLAUDE.md, la migración y su aplicación en producción necesitan PR propio, APROBABLE y «aprobado» expreso. No hay cambio en las políticas del depósito ni en `fn_foto_permitida`.

## 4. Inventario: operaciones sin corrección en pantalla

Revisión de las funciones de la base de datos frente a las llamadas desde `app/src`, al 12/12/2026. Ningún dato real.

| # | Operación | Hoy | Propuesta |
|---|---|---|---|
| 4.1 | `fn_rectificar` en `servicios` | El técnico rectifica en el taller; la oficina no tiene pantalla para un servicio ya cerrado | Botón «Rectificar» con motivo en la ficha del trabajo, solo administración, con la misma función |
| 4.2 | `rectificaciones` admite `paradas`, `albaranes`, `trabajo_alcance`, pero `fn_rectificar` solo `servicios` y `trabajo_equipos` | Sin vía para corregir esas tres | Decidir si hace falta; si sí, ampliar la función (migración) |
| 4.3 | `fn_albaran_sin_servicio`, `fn_albaran_asignar_plan` | Sin llamada en la app (la vinculación sí sale en la ficha) | Pantalla de albaranes pendientes de casar, o confirmar que se usan solo desde importación |
| 4.4 | `fn_trabajo_sellar_anulacion` | Sin llamada en la app | Confirmar si es interna; si no, botón con motivo |
| 4.5 | Salidas cerradas (`fn_salida_cerrar`) | No hay reabrir ni corregir una salida cerrada | Corrección con motivo (migración), o documentar que se corrige con un trabajo nuevo |
| 4.6 | Cambiar un equipo de centro | `centro_id` solo en el alta | Operación «Trasladar equipo» con motivo y evento, que no toque partes cerrados (migración) |
| 4.7 | Taller: situación de un equipo ya ENTREGADO | Sin corrección en pantalla tras la entrega | Rectificar con motivo (4.1) |
| 4.8 | Documentos ERP (pedidos marcados como importados) | Hay retirar y marcar importado; no hay desmarcar | Decidir si «desmarcar importado» hace falta; nunca escribe en Velneo/Líder |
| 4.9 | Fotos enviadas | Ni se ven en la ficha ni se pueden señalar como erróneas | Parte A (ver) + parte B (oficial) |

Las filas 4.3, 4.4 y 4.8 son «a confirmar»: puede que se usen desde procesos que no son pantalla.

## 5. Siguiente paso

1. Revisión independiente del PR de la parte A.
2. Tras integrar #342: montar `FotosEquipo` en la ficha (PR pequeño).
3. Si administración quiere la foto oficial: PR aparte con la migración de la parte B y sus pruebas, para dictamen y «aprobado».
