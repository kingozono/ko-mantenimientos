# Copia nocturna cifrada en S4 (encargo #35)

Decisión del 01/12/2026: **postura A**. Una tarea programada en el servidor S4 hace cada noche una copia cifrada de la base de datos de Supabase y la guarda en una carpeta restringida de S4. Se conservan 30 días y la última copia de cada mes.

En este repositorio solo hay código. Ningún secreto, ningún dato.

## Qué copia

- **Esquemas `public` y `migracion`:** todos los datos de la app, con sus permisos (`GRANT`) y sus políticas RLS (`pg_dump` en formato custom).
- **Cuentas de acceso** (`auth.users` y `auth.identities`, solo datos): conservan los UUID a los que apuntan `usuarios` y los registros de trabajo. Incluyen las contraseñas cifradas (hash); por eso todo va dentro del `.7z`.
- **Objetos de Storage** (encargo PC-T, 15/12/2026): fotos, firmas y cualquier otro depósito. El script **pide la lista de depósitos a la API** (no hay una lista escrita a mano), baja todos los objetos de cada uno y los mete en el **mismo `.7z` cifrado**, en una carpeta `storage_AAAA-MM-DD_HHMM` con:
  - `objetos\<depósito>\<ruta>`: los ficheros;
  - `indice.tsv`: depósito, ruta, tamaño y sha256 de cada objeto;
  - `depositos.json`: cada depósito con su configuración (público o privado, límites), para recrearlo igual.
- **Primero la base, después Storage.** El `.7z` con los dos volcados se cifra, se comprueba y se publica en S4 **antes** de bajar nada de Storage. Si Storage va bien, sus objetos se añaden y el mismo `.7z` se publica otra vez (sustituye al de solo la base). Así, si Storage falla o se queda colgado, la copia de la base de esa noche ya está a salvo.
- **0 depósitos no es «OK»:** si la API no devuelve ningún depósito (clave o proyecto equivocados), cuenta como `Storage FALLIDO`. También falla si un objeto tiene un nombre que no vale como ruta de disco en Windows (`..`, `:`, `?`, `*`…).
- **Si falla Storage, la base se copia igual.** El registro dice `Storage FALLIDO: <motivo>` y la línea final `OK  copia … · Storage FALLIDO: …`; la tarea termina con **código 2** para que el Programador de tareas la marque como fallida. Si todo va bien, la línea final acaba en `· Storage OK (N objetos)` y el código es 0. Código 1: no se hizo la copia.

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
   - te pide la cadena de conexión, la clave de cifrado, la **URL del proyecto** (`https://<proyecto>.supabase.co`) y la **clave `service_role`** (Supabase → Project Settings → API keys). Las cuatro se guardan cifradas con DPAPI en `C:\KO-MTO\copia` (`conexion.xml`, `clave.xml`, `storage.xml`);
   - si la copia ya estaba configurada antes de este cambio, basta con añadir Storage: `copia_nocturna.ps1 -ConfigurarStorage`;
   - la clave `service_role` salta todas las protecciones de la base y de Storage: **nunca** en el repositorio, en la línea de órdenes, en el chat ni en el registro; solo en ese `storage.xml` cifrado. Si se filtra, se rota en Supabase y se vuelve a ejecutar `-ConfigurarStorage`;
   - **la clave de cifrado va también al gestor de contraseñas:** sin ella, las copias no se pueden abrir.
6. **Tarea programada** (Programador de tareas → Crear tarea):
   - «Ejecutar tanto si el usuario inició sesión como si no»; el usuario es el del paso 5;
   - desencadenador: diario a las 03:00;
   - acción: `powershell.exe` con los argumentos
     `-ExecutionPolicy Bypass -File C:\KO-MTO\copia\copia_nocturna.ps1 -Destino "RUTA\DE\COPIAS_KO-MTO"`.
7. **Prueba:** clic derecho en la tarea → **Ejecutar**. En `C:\KO-MTO\copia\registro.log` debe aparecer `OK  copia ko-mto_AAAA-MM-DD_HHMM.7z … · Storage OK (N objetos)` y el `.7z` en la carpeta de destino.

**Simulación sin red ni secretos** (para probar el script en cualquier equipo con PowerShell):
```powershell
powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1 -Simular                       # API falsa: 2 depósitos, 4 objetos ficticios
powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1 -Simular -SimularFalloStorage  # la API falla
powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1 -Simular -SimularSinDepositos  # la API no devuelve depósitos (código 2)
```
Trabaja en una carpeta temporal (la dice al final), no usa pg_dump, 7-Zip ni ninguna clave, y deja un `.7z` que en realidad es un `.zip` **sin cifrar** con volcados de ceros y los objetos ficticios. La primera debe terminar con código 0 y `SIMULACIÓN · OK … · Storage OK (4 objetos)`; la segunda con código 2, una línea `Storage FALLIDO: Fallo simulado de la API de Storage` y la copia de la base igualmente hecha. Abriendo el `.zip` de la primera, `restaurar_storage.ps1 -Carpeta <storage_…> -SoloComprobar` debe decir `4 objetos en el índice, 0 con problemas`.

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

## Restaurar y comprobar los objetos de Storage

Con `restaurar_storage.ps1` (no se instala en la tarea; se usa solo al comprobar o restaurar):

1. **Comprobar la copia (sin red, una vez al mes junto a lo anterior):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File restaurar_storage.ps1 -Carpeta "…\storage_AAAA-MM-DD_HHMM" -SoloComprobar
   ```
   Recorre `indice.tsv` y comprueba que **cada objeto está, con su tamaño y su sha256**. Debe decir `N objetos en el índice, 0 con problemas`. Para contar a mano: el número de líneas de `indice.tsv` menos la cabecera es el número de ficheros bajo `objetos\`.
2. **Restaurar en un proyecto NUEVO** (nunca encima del que funciona; administración, o Claude con su aprobado), después de restaurar la base:
   ```powershell
   powershell -ExecutionPolicy Bypass -File restaurar_storage.ps1 -Carpeta "…\storage_AAAA-MM-DD_HHMM"
   ```
   - primero hace la comprobación del paso 1 y no sigue si falla;
   - pide la URL y la clave `service_role` **del proyecto nuevo** (solo en memoria, no se guardan) y que escribas `PROYECTO NUEVO`;
   - crea los depósitos que falten con su configuración de `depositos.json` (los privados, como el de firmas, siguen privados);
   - sube cada objeto a su misma ruta **sin sobrescribir** (las rutas que guarda la base siguen valiendo);
   - **comprobación final:** vuelve a bajar cada objeto del proyecto nuevo y compara su sha256 con el índice. Debe terminar en `comprobados N iguales y 0 distintos de N en el índice` y con código 0.
3. **Después:** en la app, abre un trabajo con fotos y una recogida con firma y comprueba que se ven.

## Notas de seguridad

- **Lo que no se guarda en claro:** los volcados sin cifrar solo existen unos segundos en `C:\KO-MTO\copia` y se borran siempre, incluso si hay error. En S4 solo queda el `.7z`, cifrado en AES-256 y con los nombres de fichero también cifrados.
- **Copias a medias:** se suben con un nombre temporal (`parcial_…`) que la rotación no ve, y solo reciben el nombre definitivo cuando están enteras. Una copia rota nunca puede hacer que se borre una buena.
- **Por dónde pasan los secretos:**
  - la conexión va a `pg_dump` por las variables de entorno de libpq (`PGHOST`, `PGPASSWORD`…), no por la línea de órdenes;
  - 7-Zip solo acepta la clave por la línea de órdenes, así que durante unos segundos es visible para un administrador del propio servidor.
  - la clave `service_role` va a la API de Storage en las cabeceras de la petición (`apikey`, `Authorization`), dentro del propio PowerShell: nunca en la línea de órdenes ni en el registro;
  - los objetos de Storage se bajan a `C:\KO-MTO\copia\storage_…` solo mientras se hace el `.7z`, y se borran siempre, incluso si hay error.
- **Qué hay en `registro.log`:** solo la hora, el nombre del fichero, el tamaño, el número de objetos de Storage y los errores. Ningún dato ni secreto.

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

## Nota para quien edite los scripts

Los `.ps1` se guardan en **UTF-8 con BOM**. Windows PowerShell 5.1 lee un fichero sin BOM como ANSI y rompe las tildes, y algunos caracteres (como «→») pueden llegar a cortar una cadena. Si un editor quita el BOM, el script deja de funcionar en el servidor.
