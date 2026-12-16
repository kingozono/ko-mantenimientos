<#
KO-MTO · Encargo #35 · Copia nocturna cifrada en S4 (postura A, decisión del 01/12/2026).

Hace cada noche, en el servidor S4:
  1. pg_dump de public y migracion con sus permisos, y de las cuentas (auth.users / identities,
     solo datos, para conservar los UUID).
  1b. Descarga todos los objetos de Storage (fotos, firmas…): lista los depósitos por la API, baja
     cada objeto y escribe un índice (depósito, ruta, tamaño, sha256). Si esta parte falla, la copia
     de la base se guarda igual y el registro dice «Storage FALLIDO» (encargo PC-T, 15/12/2026).
  2. Cifra los volcados y los objetos con 7-Zip (AES-256, nombres de fichero también cifrados) y lo comprueba.
  3. Lo sube a S4 con un nombre temporal y solo al final le da el nombre definitivo.
  4. Conserva las copias de los últimos 30 días y la última de cada mes; borra el resto.
  5. Anota el resultado en un registro (sin datos ni secretos).

Secretos: ninguno en este fichero. La cadena de conexión, la clave de cifrado y la clave
service_role de Storage (con la URL del proyecto) se guardan una sola vez con -Configurar
(o solo la de Storage con -ConfigurarStorage), cifradas con DPAPI (solo las puede leer el mismo usuario de Windows
en el mismo equipo). La clave de cifrado se guarda además en el gestor de contraseñas.

Uso:
  powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1 -Configurar   # una vez, a mano
  powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1 -ConfigurarStorage  # solo Storage, si ya estaba configurada
  powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1               # la tarea programada
  powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1 -Simular      # prueba sin red ni secretos (API falsa)
  powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1 -Simular -SimularFalloStorage
Repositorio público: sin datos ni secretos.
#>
param(
  [switch]$Configurar,
  [switch]$ConfigurarStorage,
  # Prueba completa sin red ni secretos: API de Storage falsa (2 depósitos, 4 objetos ficticios), volcados
  # falsos y un .zip sin cifrar en lugar del .7z. Destino y trabajo en una carpeta temporal.
  [switch]$Simular,
  [switch]$SimularFalloStorage,
  [switch]$SimularSinDepositos,
  # Ruta LOCAL del servidor S4 o ruta UNC (\\servidor\recurso\...). No una unidad mapeada (Y:):
  # la tarea programada corre sin sesión iniciada y no ve las unidades mapeadas.
  [string]$Destino   = '',
  [string]$Trabajo   = 'C:\KO-MTO\copia',
  [string]$PgDump    = 'C:\Program Files\PostgreSQL\17\bin\pg_dump.exe',
  [string]$SieteZip  = 'C:\Program Files\7-Zip\7z.exe',
  [int]$DiasGuardar  = 30
)
$ErrorActionPreference = 'Stop'
if ($Simular) {
  $raiz = Join-Path ([System.IO.Path]::GetTempPath()) ("ko-mto-simulacion_{0:yyyyMMddHHmmss}" -f (Get-Date))
  $Trabajo = Join-Path $raiz 'trabajo'
  $Destino = Join-Path $raiz 'destino'
  New-Item -ItemType Directory -Force -Path $Destino | Out-Null
}
$conexionXml = Join-Path $Trabajo 'conexion.xml'
$storageXml  = Join-Path $Trabajo 'storage.xml'
$claveXml    = Join-Path $Trabajo 'clave.xml'
$registro    = Join-Path $Trabajo 'registro.log'

function Anotar([string]$texto) {
  $linea = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $texto
  Add-Content -Path $registro -Value $linea -Encoding UTF8
  Write-Output $linea
}

New-Item -ItemType Directory -Force -Path $Trabajo | Out-Null

function ConfigurarStorage {
  # URL del proyecto (no es secreta, pero va junto a la clave) y clave service_role (secreta): las dos en un
  # PSCredential exportado con DPAPI. Nunca en la línea de órdenes, en el registro ni en el repositorio.
  Write-Output 'Storage: escribe la URL del proyecto de Supabase (https://<proyecto>.supabase.co).'
  $url = (Read-Host 'URL del proyecto').Trim().TrimEnd('/')
  if ($url -notmatch '^https://[a-z0-9-]+\.supabase\.co$') { throw 'La URL no tiene la forma https://<proyecto>.supabase.co' }
  Write-Output 'Pega la clave service_role (Project Settings > API keys). No se muestra.'
  $k = Read-Host -AsSecureString 'Clave service_role'
  [System.Management.Automation.PSCredential]::new($url, $k) | Export-Clixml -Path $storageXml
  Write-Output "Guardada cifrada (DPAPI) en $storageXml."
}

if ($Configurar) {
  Write-Output 'Pega la cadena de conexión de Supabase (Session pooler, con la contraseña). No se muestra.'
  $c = Read-Host -AsSecureString 'Cadena de conexión'
  $c | Export-Clixml -Path $conexionXml
  Write-Output 'Escribe la clave de cifrado de las copias (la misma que guardes en el gestor de contraseñas).'
  $k = Read-Host -AsSecureString 'Clave de cifrado'
  $k | Export-Clixml -Path $claveXml
  ConfigurarStorage
  Write-Output "Guardado cifrado (DPAPI) en $Trabajo. Ahora crea la tarea programada (ver copia/README.md)."
  exit 0
}
if ($ConfigurarStorage) { ConfigurarStorage; exit 0 }

function Leer([string]$ruta) {
  $s = Import-Clixml -Path $ruta
  [System.Net.NetworkCredential]::new('', $s).Password
}

# ── Storage ─────────────────────────────────────────────────────────────────────────────────────────
# API REST de Storage de Supabase con la clave service_role (ve también los depósitos privados, p. ej. firmas):
#   GET  /storage/v1/bucket                       : depósitos
#   POST /storage/v1/object/list/<depósito>       : contenido de una carpeta (paginado; las carpetas vienen sin id)
#   GET  /storage/v1/object/<depósito>/<ruta>     : el objeto
# En -Simular, las mismas llamadas las contesta una API falsa en memoria con datos ficticios.
$script:Falsa = @{
  depositos = @(
    @{ id = 'fotos'; name = 'fotos'; public = $false },
    @{ id = 'firmas'; name = 'firmas'; public = $false }
  )
  objetos = @{
    'fotos'  = @{ 'equipos/9001-01-01/foto1.jpg' = 'FOTO FICTICIA 1'; 'equipos/9001-01-01/foto2.jpg' = 'FOTO FICTICIA 2'; 'equipos/9001-02-01/a/b.jpg' = 'FOTO FICTICIA 3' }
    'firmas' = @{ 'recogidas/9001-01-01/firma.png' = 'FIRMA FICTICIA' }
  }
}

function RutaApi([string]$ruta) { ($ruta -split '/' | ForEach-Object { [System.Uri]::EscapeDataString($_) }) -join '/' }

function ListarDepositos($api) {
  if ($Simular) { if ($SimularFalloStorage) { throw 'Fallo simulado de la API de Storage' }; if ($SimularSinDepositos) { return @() }; return $script:Falsa.depositos }
  # En Windows PowerShell 5.1 Invoke-RestMethod entrega un array JSON como UN solo objeto: se guarda en una
  # variable antes de @() para que salga elemento a elemento.
  $r = Invoke-RestMethod -Method Get -Uri "$($api.Url)/storage/v1/bucket" -Headers $api.Cabeceras -TimeoutSec 120
  @($r)
}

function ListarCarpeta($api, [string]$deposito, [string]$prefijo, [int]$desde) {
  if ($Simular) {
    $hijos = @{}
    foreach ($r in $script:Falsa.objetos[$deposito].Keys) {
      if ($prefijo -and -not $r.StartsWith("$prefijo/")) { continue }
      $resto = if ($prefijo) { $r.Substring($prefijo.Length + 1) } else { $r }
      $nombre, $mas = $resto.Split('/', 2)
      $hijos[$nombre] = if ($mas) { @{ name = $nombre; id = $null } } else { @{ name = $nombre; id = 'x' } }
    }
    return @($hijos.Values | Sort-Object { $_.name } | Select-Object -Skip $desde -First 1000)
  }
  $cuerpo = @{ prefix = $prefijo; limit = 1000; offset = $desde; sortBy = @{ column = 'name'; order = 'asc' } } | ConvertTo-Json
  $r = Invoke-RestMethod -Method Post -Uri "$($api.Url)/storage/v1/object/list/$(RutaApi $deposito)" -Headers $api.Cabeceras `
      -ContentType 'application/json' -Body $cuerpo -TimeoutSec 120
  @($r)
}

function BajarObjeto($api, [string]$deposito, [string]$ruta, [string]$fichero) {
  New-Item -ItemType Directory -Force -Path (Split-Path $fichero -Parent) | Out-Null
  if ($Simular) { [System.IO.File]::WriteAllText($fichero, $script:Falsa.objetos[$deposito][$ruta]); return }
  Invoke-WebRequest -Method Get -Uri "$($api.Url)/storage/v1/object/$(RutaApi $deposito)/$(RutaApi $ruta)" -Headers $api.Cabeceras `
    -OutFile $fichero -UseBasicParsing -TimeoutSec 600 | Out-Null
}

function ObjetosDe($api, [string]$deposito, [string]$prefijo) {
  # Recorre la carpeta (y sus subcarpetas) página a página y devuelve las rutas de los objetos.
  $desde = 0
  while ($true) {
    $lote = ListarCarpeta $api $deposito $prefijo $desde
    foreach ($e in $lote) {
      $ruta = if ($prefijo) { "$prefijo/$($e.name)" } else { $e.name }
      if ($null -eq $e.id) { ObjetosDe $api $deposito $ruta } else { $ruta }
    }
    if ($lote.Count -lt 1000) { break }
    $desde += 1000
  }
}

function CopiarStorage([string]$carpeta) {
  # Devuelve el número de objetos; lanza si algo falla (el llamador anota «Storage FALLIDO» y sigue).
  $api = $null
  if (-not $Simular) {
    if (-not (Test-Path $storageXml)) { throw 'Storage sin configurar: ejecuta una vez -ConfigurarStorage' }
    $cred = Import-Clixml -Path $storageXml
    $clave = $cred.GetNetworkCredential().Password
    $api = @{ Url = $cred.UserName; Cabeceras = @{ apikey = $clave; Authorization = "Bearer $clave" } }
  }
  New-Item -ItemType Directory -Force -Path $carpeta | Out-Null
  $indice = [System.Collections.Generic.List[string]]::new()
  $indice.Add("deposito`truta`ttamano`tsha256")
  $depositos = @(ListarDepositos $api)
  # R-049/R-053: 0 depósitos no es «OK»: casi siempre es una clave sin permisos o el proyecto equivocado.
  if ($depositos.Count -eq 0) { throw 'La API de Storage no devuelve ningún depósito (¿clave o proyecto equivocados?)' }
  # Configuración de cada depósito, para recrearlos igual al restaurar (restaurar_storage.ps1).
  @($depositos | ForEach-Object { @{ id = $_.id; name = $_.name; public = [bool]$_.public
      file_size_limit = $_.file_size_limit; allowed_mime_types = $_.allowed_mime_types } }) |
    ConvertTo-Json -Depth 3 | Set-Content -Path (Join-Path $carpeta 'depositos.json') -Encoding UTF8
  $n = 0
  foreach ($d in $depositos) {
    foreach ($ruta in @(ObjetosDe $api $d.id '')) {
      # Revisión de #470: la ruta del objeto se usa como ruta de disco. Nada de «..», «.» ni caracteres que Windows no
      # admite: si aparece uno, falla Storage entero (la base ya está copiada) y lo dice.
      foreach ($seg in @($d.id) + ($ruta -split '/')) {
        if ($seg -eq '' -or $seg -eq '.' -or $seg -eq '..' -or $seg -match '[\\:*?"<>|]') { throw "Nombre de objeto no admitido: $($d.id)/$ruta" }
      }
      $fichero = Join-Path (Join-Path $carpeta 'objetos') (Join-Path $d.id ($ruta -replace '/', [System.IO.Path]::DirectorySeparatorChar))
      BajarObjeto $api $d.id $ruta $fichero
      $h = (Get-FileHash -Algorithm SHA256 -Path $fichero).Hash.ToLowerInvariant()
      # Entre paréntesis: dentro de .Add( ) las comas separarían argumentos del método, no del -f.
      $indice.Add(("{0}`t{1}`t{2}`t{3}" -f $d.id, $ruta, (Get-Item $fichero).Length, $h))
      $n++
    }
  }
  $indice | Set-Content -Path (Join-Path $carpeta 'indice.tsv') -Encoding UTF8
  $n
}

# Cifra en local (AES-256, nombres de fichero también cifrados) y lo comprueba. En -Simular: un .zip normal, sin clave.
function Empaquetar([string[]]$rutas) {
  if (Test-Path $local) { Remove-Item $local -Force }
  if ($Simular) {
    Compress-Archive -Path $rutas -DestinationPath ($local + '.zip') -Force
    Move-Item ($local + '.zip') $local -Force
    return
  }
  & $SieteZip a -t7z -mhe=on -mx=5 "-p$(Leer $claveXml)" $local @rutas | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "7-Zip terminó con código $LASTEXITCODE" }
  & $SieteZip t "-p$(Leer $claveXml)" $local | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "La copia cifrada no pasa la comprobación de 7-Zip" }
}

# Publicación en S4: primero con un nombre fuera del patrón de rotación; solo cuando la copia está entera (mismo tamaño)
# recibe su nombre definitivo (sustituye a la anterior de la misma ejecución). Una copia a medias nunca cuenta como
# «última del mes» ni puede provocar que se borre una buena.
function Publicar {
  Copy-Item $local $subiendo -Force
  if ((Get-Item $subiendo).Length -ne (Get-Item $local).Length) { throw 'La copia en S4 no está completa' }
  Move-Item $subiendo $cifrado -Force
}

$volcado = $null; $volcadoAuth = $null; $local = $null; $subiendo = $null; $carpetaStorage = $null; $estadoStorage = ''
try {
  if (-not $Simular) {
    foreach ($p in @($PgDump, $SieteZip, $conexionXml, $claveXml)) {
      if (-not (Test-Path $p)) { throw "Falta $p (¿instalado y configurado?)" }
    }
  }
  if (-not $Destino) { throw 'Falta -Destino (carpeta restringida de S4)' }
  if (-not (Test-Path $Destino)) { throw "No existe la carpeta de destino $Destino" }

  $marca   = Get-Date -Format 'yyyy-MM-dd_HHmm'
  $volcado     = Join-Path $Trabajo "ko-mto_$marca.dump"
  $volcadoAuth = Join-Path $Trabajo "ko-mto_$marca`_cuentas.dump"
  $local       = Join-Path $Trabajo "ko-mto_$marca.7z"
  $subiendo    = Join-Path $Destino "parcial_ko-mto_$marca.tmp"
  $cifrado     = Join-Path $Destino "ko-mto_$marca.7z"
  $carpetaStorage = Join-Path $Trabajo "storage_$marca"

  # 1. Volcados. La conexión va por variables de entorno de libpq (PGHOST, PGPASSWORD…):
  #    ni la contraseña ni la cadena aparecen en la línea de órdenes de pg_dump.
  if ($Simular) {
    [System.IO.File]::WriteAllBytes($volcado, [byte[]]::new(4096))
    [System.IO.File]::WriteAllBytes($volcadoAuth, [byte[]]::new(512))
  } else {
    $uri = [System.Uri](Leer $conexionXml)
    $usuario, $pass = $uri.UserInfo.Split(':', 2)
    $env:PGHOST     = $uri.Host
    $env:PGPORT     = if ($uri.Port -gt 0) { "$($uri.Port)" } else { '5432' }
    $env:PGDATABASE = $uri.AbsolutePath.TrimStart('/')
    $env:PGUSER     = [System.Uri]::UnescapeDataString($usuario)
    $env:PGPASSWORD = [System.Uri]::UnescapeDataString($pass)
    $env:PGSSLMODE  = 'require'

    # Datos de la app con sus permisos (GRANT/REVOKE y políticas): sin --no-privileges.
    & $PgDump --format=custom --no-owner --schema=public --schema=migracion --file=$volcado
    if ($LASTEXITCODE -ne 0) { throw "pg_dump (app) terminó con código $LASTEXITCODE" }
    # Cuentas con sus UUID originales (public.usuarios.id apunta a auth.users.id): solo datos.
    & $PgDump --format=custom --no-owner --data-only --table=auth.users --table=auth.identities --file=$volcadoAuth
    if ($LASTEXITCODE -ne 0) { throw "pg_dump (cuentas) terminó con código $LASTEXITCODE" }
    foreach ($v in 'PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE') { Remove-Item "Env:\$v" -ErrorAction SilentlyContinue }
  }
  $tam = (Get-Item $volcado).Length
  if ($tam -lt 1024) { throw "Volcado demasiado pequeño ($tam bytes)" }

  # 2. La BASE primero (R-049/R-053): se cifra, se comprueba y se publica en S4 antes de tocar Storage. Si después Storage
  #    falla o se queda colgado, la copia de la base de esta noche ya está a salvo.
  Empaquetar @($volcado, $volcadoAuth)
  Publicar

  # 3. Storage. Si va bien, sus objetos se AÑADEN al mismo .7z (mismo nombre, misma clave) y se publica de nuevo,
  #    sustituyendo al de solo la base. Un fallo aquí no toca la copia ya publicada: se anota y se sigue.
  try {
    $nObjetos = CopiarStorage $carpetaStorage
    Empaquetar @($volcado, $volcadoAuth, $carpetaStorage)
    Publicar
    $estadoStorage = "Storage OK ($nObjetos objetos)"
  } catch {
    $estadoStorage = "Storage FALLIDO: $($_.Exception.Message)"
    Anotar $estadoStorage
  }

  # 4. Rotación: últimos $DiasGuardar días + la más reciente de cada mes
  $copias = Get-ChildItem -Path $Destino -Filter 'ko-mto_*.7z' | Sort-Object Name
  $limite = (Get-Date).AddDays(-$DiasGuardar)
  $ultimaDelMes = $copias | Group-Object { $_.Name.Substring(7, 7) } |
                  ForEach-Object { ($_.Group | Sort-Object Name | Select-Object -Last 1).FullName }
  $borradas = 0
  foreach ($f in $copias) {
    if ($f.LastWriteTime -lt $limite -and $ultimaDelMes -notcontains $f.FullName) {
      Remove-Item $f.FullName; $borradas++
    }
  }
  # Restos de ejecuciones cortadas (nombre temporal) de más de un día: no son copias válidas.
  Get-ChildItem -Path $Destino -Filter 'parcial_ko-mto_*.tmp' |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-1) } | Remove-Item -Force
  $simulado = if ($Simular) { 'SIMULACIÓN · ' } else { '' }
  Anotar ("{4}OK  copia {0} ({1:N0} KB cifrada), {2} copias antiguas borradas · {3}" -f (Split-Path $cifrado -Leaf), ((Get-Item $cifrado).Length / 1KB), $borradas, $estadoStorage, $simulado)
  # 0: todo bien · 2: la base está copiada pero Storage FALLIDO (la tarea programada lo muestra como error).
  $codigo = if ($estadoStorage.StartsWith('Storage FALLIDO')) { 2 } else { 0 }
  if ($Simular) { Write-Output "Simulación en $raiz" }
}
catch {
  Anotar ("ERROR  {0}" -f $_.Exception.Message)
  $codigo = 1
}
finally {
  # Nada sin cifrar ni a medias se queda: volcados y .7z locales, y el parcial de S4.
  foreach ($f in @($volcado, $volcadoAuth, $local, $subiendo)) {
    if ($f -and (Test-Path $f)) { Remove-Item $f -Force }
  }
  if ($carpetaStorage -and (Test-Path $carpetaStorage)) { Remove-Item $carpetaStorage -Recurse -Force }
  foreach ($v in 'PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE') { Remove-Item "Env:\$v" -ErrorAction SilentlyContinue }
}
exit $codigo
