# App

Pantallas de oficina (PC) y del técnico (Android, instalable). La web de pruebas se publica en Cloudflare detrás de un acceso restringido (nunca pública).

## Cómo está hecha

- **Vite + React + TypeScript**, una sola web para PC y Android (diseño adaptable, botones de 44 px).
- **PWA**: se instala en Android desde Chrome («Añadir a pantalla de inicio»). El service worker guarda solo la app (HTML, JS, CSS, iconos), **nunca datos de Supabase**. Cuando hay versión nueva, avisa con «Actualizar»; no recarga sola.
- **Supabase**: la web usa solo la URL y la clave **pública** (anon / publishable). Los permisos los ponen las reglas por fila (RLS). Si alguien configura la clave de servicio (`service_role` o `sb_secret_…`), la web se niega a arrancar.
- Sin claves en el código: se leen de `app/.env.local` (en local) o del panel de variables de Cloudflare (al desplegar).
- `public/_headers`: cabeceras de seguridad para Cloudflare Pages (CSP: solo la propia web y `*.supabase.co`; sin marcos; sin indexar).

## Añadir una pantalla

Cada pantalla tiene sus propios ficheros, así que dos PR de pantallas distintas no se pisan:

- `src/pantallas/<Pantalla>.tsx` (y su prueba).
- `src/rutas/<pantalla>.tsx`: `export const rutas: RutaPantalla[]` con su ruta, el elemento (con `SoloOficina` / `SoloTecnico` de `componentes/Guardas.tsx`) y, si va en la cabecera, `menu: { texto, orden, para }`. `rutas/registro.ts` los recoge solos: no hay que tocar `App.tsx` ni `Marco.tsx`.
- `src/estilos/<pantalla>.css`: los estilos que solo usa esa pantalla. Se cargan solos después de `estilos.css` (`estilos/pantallas.ts`).
- `estilos.css` queda para lo común (base, listas, estados, campos, botones, bloques). Una regla de pantalla que deba ganar a una común con la misma especificidad, mejor más específica (p. ej. `.ficha .bloque h2`) que depender del orden de los ficheros.

## Cola sin conexión (#32)

Todo lo que anota el técnico pasa por `src/lib/cola`:

1. Se guarda primero en el móvil (IndexedDB) con su `clave_operacion` (uuid) y la hora del dispositivo. Sobrevive a cerrar la app y al modo avión.
2. Se envía **solo** por `fn_movil_enviar(clave, operacion, args, hecho_en)`, de una en una y en el orden en que se hicieron.
3. Respuesta `APLICADA` → «Registrada». `CONFLICTO` → «Registrada · la oficina la revisará» (cuenta como enviada; decide la oficina). Ninguna de las dos se reintenta.
4. Error de red o servidor caído → sigue «Pendiente de enviar» y se reintenta **con la misma clave** (el servidor no la duplica). Se para para no adelantar las siguientes.
5. Sesión caducada → sigue pendiente hasta volver a entrar. Rechazo del servidor (dato no válido) → «No aplicada», visible para avisar a la oficina.
6. Una anotación puede usar el resultado de otra anterior (`{ "$resultado": "<clave>" }`), por ejemplo recoger un trabajo abierto sin cobertura.

Se envía al anotar, al abrir la app, al volver la cobertura o la app al primer plano y cada 20 s mientras quede algo. No hay envío con la app cerrada (Background Sync): lo pendiente sale al volver a abrirla.

## En local

```bash
cd app
npm ci
cp .env.example .env.local     # y rellenar con los datos de ko-mantenimientos-pruebas
npm run dev                    # http://localhost:5173
npm test                       # pruebas (Vitest)
npm run build                  # comprueba tipos y genera dist/ (no se sube)
```

`.env.local` y `dist/` no se suben a GitHub (`.gitignore`).

## Despliegue (encargo #22, pendiente: lo activa administración)

Se hará con la integración de Git de **Cloudflare Pages**, sin tocar `.github/workflows/` y sin claves en GitHub:

| Ajuste en Cloudflare Pages | Valor |
|---|---|
| Rama de producción | `main` (despliegue automático) |
| Directorio raíz | `app` |
| Comando de build | `npm ci && npm run build` |
| Directorio de salida | `dist` |
| Variables (Production y Preview) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (clave pública de `ko-mantenimientos-pruebas`) |
| Vistas previas | Una por PR (automático en Pages) |

Antes de conectar el repositorio, Cloudflare Access tiene que proteger la web y las vistas previas (encargo #21). Sin Access, no se despliega.
