# App

Pantallas de oficina (PC) y del técnico (Android, instalable). La web de pruebas se publica en Cloudflare detrás de un acceso restringido (nunca pública).

## Cómo está hecha

- **Vite + React + TypeScript**, una sola web para PC y Android (diseño adaptable, botones de 44 px).
- **PWA**: se instala en Android desde Chrome («Añadir a pantalla de inicio»). El service worker guarda solo la app (HTML, JS, CSS, iconos), **nunca datos de Supabase**. Cuando hay versión nueva, avisa con «Actualizar»; no recarga sola.
- **Supabase**: la web usa solo la URL y la clave **pública** (anon / publishable). Los permisos los ponen las reglas por fila (RLS). Si alguien configura la clave de servicio (`service_role` o `sb_secret_…`), la web se niega a arrancar.
- Sin claves en el código: se leen de `app/.env.local` (en local) o del panel de variables de Cloudflare (al desplegar).
- `public/_headers`: cabeceras de seguridad para Cloudflare Pages (CSP: solo la propia web y `*.supabase.co`; sin marcos; sin indexar).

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
