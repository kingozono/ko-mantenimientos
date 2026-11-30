<#
KO-MTO · Encargo #35 · Copia nocturna cifrada en S4 (postura A, decisión del 01/12/2026).

Hace cada noche, en el servidor S4:
  1. pg_dump de public y migracion con sus permisos, y de las cuentas (auth.users / identities,
     solo datos, para conservar los UUID).
  2. Cifra los volcados con 7-Zip (AES-256, nombres de fichero también cifrados) y lo comprueba.
  3. Lo sube a S4 con un nombre temporal y solo al final le da el nombre definitivo.
  4. Conserva las copias de los últimos 30 días y la última de cada mes; borra el resto.
  5. Anota el resultado en un registro (sin datos ni secretos).

Secretos: ninguno en este fichero. La cadena de conexión y la clave de cifrado se guardan una
sola vez con -Configurar, cifradas con DPAPI (solo las puede leer el mismo usuario de Windows
en el mismo equipo). La clave de cifrado se guarda además en el gestor de contraseñas.

Uso:
  powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1 -Configurar   # una vez, a mano
  powershell -ExecutionPolicy Bypass -File copia_nocturna.ps1               # la tarea programada
Repositorio público: sin datos ni secretos.
#>
param(
  [switch]$Configurar,
  # Ruta LOCAL del servidor S4 o ruta UNC (\\servidor\recurso\...). No una unidad mapeada (Y:):
  # la tarea programada corre sin sesión iniciada y no ve las unidades mapeadas.
  [string]$Destino   = '',
  [string]$Trabajo   = 'C:\KO-MTO\copia',
  [string]$PgDump    = 'C:\Program Files\PostgreSQL\17\bin\pg_dump.exe',
  [string]$SieteZip  = 'C:\Program Files\7-Zip\7z.exe',
  [int]$DiasGuardar  = 30
)
$ErrorActionPreference = 'Stop'
$conexionXml = Join-Path $Trabajo 'conexion.xml'
$claveXml    = Join-Path $Trabajo 'clave.xml'
$registro    = Join-Path $Trabajo 'registro.log'

function Anotar([string]$texto) {
  $linea = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $texto
  Add-Content -Path $registro -Value $linea -Encoding UTF8
  Write-Output $linea
}

New-Item -ItemType Directory -Force -Path $Trabajo | Out-Null

if ($Configurar) {
  Write-Output 'Pega la cadena de conexión de Supabase (Session pooler, con la contraseña). No se muestra.'
  $c = Read-Host -AsSecureString 'Cadena de conexión'
  $c | Export-Clixml -Path $conexionXml
  Write-Output 'Escribe la clave de cifrado de las copias (la misma que guardes en el gestor de contraseñas).'
  $k = Read-Host -AsSecureString 'Clave de cifrado'
  $k | Export-Clixml -Path $claveXml
  Write-Output "Guardado cifrado (DPAPI) en $Trabajo. Ahora crea la tarea programada (ver copia/README.md)."
  exit 0
}

function Leer([string]$ruta) {
  $s = Import-Clixml -Path $ruta
  [System.Net.NetworkCredential]::new('', $s).Password
}

$volcado = $null; $volcadoAuth = $null; $local = $null; $subiendo = $null
try {
  foreach ($p in @($PgDump, $SieteZip, $conexionXml, $claveXml)) {
    if (-not (Test-Path $p)) { throw "Falta $p (¿instalado y configurado?)" }
  }
  if (-not $Destino) { throw 'Falta -Destino (carpeta restringida de S4)' }
  if (-not (Test-Path $Destino)) { throw "No existe la carpeta de destino $Destino" }

  $marca   = Get-Date -Format 'yyyy-MM-dd_HHmm'
  $volcado     = Join-Path $Trabajo "ko-mto_$marca.dump"
  $volcadoAuth = Join-Path $Trabajo "ko-mto_$marca`_cuentas.dump"
  $local       = Join-Path $Trabajo "ko-mto_$marca.7z"
  $subiendo    = Join-Path $Destino "parcial_ko-mto_$marca.tmp"
  $cifrado     = Join-Path $Destino "ko-mto_$marca.7z"

  # 1. Volcados. La conexión va por variables de entorno de libpq (PGHOST, PGPASSWORD…):
  #    ni la contraseña ni la cadena aparecen en la línea de órdenes de pg_dump.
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
  $tam = (Get-Item $volcado).Length
  if ($tam -lt 1024) { throw "Volcado demasiado pequeño ($tam bytes)" }

  # 2. Cifrado AES-256 en local (nombres de fichero también cifrados) y comprobación.
  & $SieteZip a -t7z -mhe=on -mx=5 "-p$(Leer $claveXml)" $local $volcado $volcadoAuth | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "7-Zip terminó con código $LASTEXITCODE" }
  & $SieteZip t "-p$(Leer $claveXml)" $local | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "La copia cifrada no pasa la comprobación de 7-Zip" }

  # 3. Publicación en S4: primero con un nombre fuera del patrón de rotación; solo cuando la
  #    copia está entera (mismo tamaño) recibe su nombre definitivo. Una copia a medias nunca
  #    cuenta como «última del mes» ni puede provocar que se borre una buena.
  Copy-Item $local $subiendo -Force
  if ((Get-Item $subiendo).Length -ne (Get-Item $local).Length) { throw 'La copia en S4 no está completa' }
  Move-Item $subiendo $cifrado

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
  Anotar ("OK  copia {0} ({1:N0} KB cifrada), {2} copias antiguas borradas" -f (Split-Path $cifrado -Leaf), ((Get-Item $cifrado).Length / 1KB), $borradas)
  $codigo = 0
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
  foreach ($v in 'PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE') { Remove-Item "Env:\$v" -ErrorAction SilentlyContinue }
}
exit $codigo
