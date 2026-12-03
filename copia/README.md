# Copia nocturna cifrada en S4 (encargo #35)

Decisión del 01/12/2026: **postura A**. Una tarea programada en el servidor S4 hace cada noche una copia cifrada de la base de datos de Supabase y la guarda en una carpeta restringida de S4. Se conservan 30 días y la última copia de cada mes.

En este repositorio solo hay código. Ningún secreto, ningún dato.

## Qué copia

- **Esquemas `public` y `migracion`:** todos los datos de la app, con sus permisos (`GRANT`) y sus políticas RLS (`pg_dump` en formato custom).
- **Cuentas de acceso** (`auth.users` y `auth.identities`, solo datos): conservan los UUID a los que apuntan `usuarios` y los registros de trabajo. Incluyen las contraseñas cifradas (hash); por eso todo va dentro del `.7z`.
- **Fuera de la copia:** las fotos de Storage. Todavía no hay fotos; se añadirán cuando la app las suba.

## Instalación en el servidor S4 (una vez)

1. **Herramientas:**
   - PostgreSQL 17, **solo «Command Line Tools»** en el instalador; da `pg_dump.exe`;
   - 7-Zip.
2. **Carpeta del script:** crea `C:\KO-MTO\copia` y copia dentro `copia_nocturna.ps1`.
3. **Carpeta de destino restringida en S4:** por ejemplo, dentro de `25_SAT_Y_MANTENIMIENTO\APLICACION MANTENIMIENTO\COPIAS_KO-MTO`. Permisos solo para administración y para el usuario que ejecuta la tarea. Usa la **ruta local del servidor** (p. ej. `D:\…`) o la ruta UNC, **no** la letra `Y:`.
4. **Cadena de conexión:**
   - dónde está: Supabase → proyecto → **Connect** → **Session pooler**; copia la URI;
   - la contraseña es la de la base de datos. Si no se conoce, se cambia en Database → Settings, y eso no afecta a la web.
5. **Guardar los secretos cifrados** (DPAPI: solo ese usuario y ese equipo pueden leerlos). Con el **mismo usuario** que ejecutará la tarea:
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\KO-MTO\copia\copia_nocturna.ps1 -Configurar
   ```
   - te pide la cadena de conexión y la clave de cifrado;
   - **la clave de cifrado va también al gestor de contraseñas:** sin ella, las copias no se pueden abrir.
6. **Tarea programada** (Programador de tareas → Crear tarea):
   - «Ejecutar tanto si el usuario inició sesión como si no»; el usuario es el del paso 5;
   - desencadenador: diario a las 03:00;
   - acción: `powershell.exe` con los argumentos
     `-ExecutionPolicy Bypass -File C:\KO-MTO\copia\copia_nocturna.ps1 -Destino "RUTA\DE\COPIAS_KO-MTO"`.
7. **Prueba:** clic derecho en la tarea → **Ejecutar**. En `C:\KO-MTO\copia\registro.log` debe aparecer `OK  copia ko-mto_AAAA-MM-DD_HHMM.7z …` y el `.7z` en la carpeta de destino.

## Comprobar que una copia se puede restaurar (una vez al mes)

1. Copia el `.7z` a un equipo de confianza y descomprímelo con 7-Zip y la clave.
2. `pg_restore --list ko-mto_….dump` tiene que listar las tablas (`planes`, `servicios`, `eventos`…).
3. **Restauración real, si hiciera falta:** se hace en un proyecto de Supabase **nuevo**, nunca encima del que esté funcionando. Primero las cuentas, para que existan los UUID, y luego la app con sus permisos:
   ```
   pg_restore --no-owner --data-only -d "CADENA_DEL_PROYECTO_NUEVO" ko-mto_…_cuentas.dump
   pg_restore --no-owner -d "CADENA_DEL_PROYECTO_NUEVO" ko-mto_….dump
   ```
   - **Comprobación después:** las 3 cuentas entran y cada una ve lo de su rol. Las pruebas `015`/`017` describen qué debe ver cada rol.
   - **Quién lo hace:** administración, o Claude con su aprobado.

## Notas de seguridad

- **Lo que no se guarda en claro:** los volcados sin cifrar solo existen unos segundos en `C:\KO-MTO\copia` y se borran siempre, incluso si hay error. En S4 solo queda el `.7z`, cifrado en AES-256 y con los nombres de fichero también cifrados.
- **Copias a medias:** se suben con un nombre temporal (`parcial_…`) que la rotación no ve, y solo reciben el nombre definitivo cuando están enteras. Una copia rota nunca puede hacer que se borre una buena.
- **Por dónde pasan los secretos:**
  - la conexión va a `pg_dump` por las variables de entorno de libpq (`PGHOST`, `PGPASSWORD`…), no por la línea de órdenes;
  - 7-Zip solo acepta la clave por la línea de órdenes, así que durante unos segundos es visible para un administrador del propio servidor.
- **Qué hay en `registro.log`:** solo la hora, el nombre del fichero, el tamaño y los errores. Ningún dato ni secreto.

## Exportación semanal legible (encargo #54)

Es una copia **para consultar** si la app cae. No sirve para restaurar: para eso está la copia nocturna. `exportar_semanal.ps1` deja cada semana, en una carpeta restringida de S4, una carpeta `semana_AAAA-MM-DD` con tres ficheros que se abren con Excel:

| Fichero | Qué tiene |
|---|---|
| `vencimientos.csv` | Todos los planes con su vencimiento, estado, prioridad, dirección y contacto |
| `salidas.csv` | Salidas de hoy a 21 días con sus paradas, en orden |
| `servicios.csv` | Servicios de los últimos 24 meses |

- «ID plan» y el CP salen como `="…"`: Excel los muestra tal cual, sin convertir el plan en fecha ni quitar los ceros del CP. Si se copian a otra hoja, pegar como valores.
- Conserva las 8 últimas semanas. Nunca va a GitHub ni a Drive.
- Las consultas están en `copia/consultas/`.
- Usa la misma cadena de conexión que la copia nocturna: no hay que configurar nada más.

**Instalación**, después de la copia nocturna:
1. Copia `exportar_semanal.ps1` y la carpeta `consultas\` a `C:\KO-MTO\copia\`.
2. Crea la carpeta de destino restringida, por ejemplo `…\APLICACION MANTENIMIENTO\EXPORTACION_SEMANAL_KO-MTO`. Usa la ruta local o la ruta UNC, no `Y:`.
3. Crea una tarea programada semanal, por ejemplo los lunes a las 06:00, con el mismo usuario que la copia nocturna:
   - programa: `powershell.exe`;
   - argumentos: `-ExecutionPolicy Bypass -File C:\KO-MTO\copia\exportar_semanal.ps1 -Destino "RUTA\DE\EXPORTACION_SEMANAL_KO-MTO"`.
4. **Prueba:** ejecuta la tarea a mano. En `C:\KO-MTO\copia\registro_exportacion.log` debe salir `OK  semana_… : salidas N, servicios N, vencimientos N`. Abre `vencimientos.csv` con doble clic: las tildes y las columnas tienen que verse bien.
