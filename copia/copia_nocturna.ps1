<#
KO-MTO · Encargo #35 · Copia nocturna cifrada en S4 (postura A, decisión del 01/12/2026).

Hace cada noche, en el servidor S4:
  1. pg_dump de los esquemas public y migracion (formato custom).
  2. Cifra el volcado con 7-Zip (AES-256, nombres de fichero también cifrados).
  3. Deja el .7z en la carpeta restringida de S4 y borra el volcado sin cifrar.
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

$volcado = $null
try {
  foreach ($p in @($PgDump, $SieteZip, $conexionXml, $claveXml)) {
    if (-not (Test-Path $p)) { throw "Falta $p (¿instalado y configurado?)" }
  }
  if (-not $Destino) { throw 'Falta -Destino (carpeta restringida de S4)' }
  if (-not (Test-Path $Destino)) { throw "No existe la carpeta de destino $Destino" }

  $marca   = Get-Date -Format 'yyyy-MM-dd_HHmm'
  $volcado = Join-Path $Trabajo "ko-mto_$marca.dump"
  $cifrado = Join-Path $Destino "ko-mto_$marca.7z"

  # 1. Volcado (la cadena de conexión va por variable de entorno del proceso, no en la línea de órdenes)
  $env:KO_MTO_CONEXION = Leer $conexionXml
  & $PgDump --dbname=$env:KO_MTO_CONEXION --format=custom --no-owner --no-privileges `
            --schema=public --schema=migracion --file=$volcado
  if ($LASTEXITCODE -ne 0) { throw "pg_dump terminó con código $LASTEXITCODE" }
  Remove-Item Env:\KO_MTO_CONEXION
  $tam = (Get-Item $volcado).Length
  if ($tam -lt 1024) { throw "Volcado demasiado pequeño ($tam bytes)" }

  # 2-3. Cifrado AES-256 directamente en S4; nombres de fichero también cifrados (-mhe=on)
  $clave = Leer $claveXml
  & $SieteZip a -t7z -mhe=on -mx=5 "-p$clave" $cifrado $volcado | Out-Null
  $clave = $null
  if ($LASTEXITCODE -ne 0) { throw "7-Zip terminó con código $LASTEXITCODE" }
  & $SieteZip t "-p$(Leer $claveXml)" $cifrado | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "La copia cifrada no pasa la comprobación de 7-Zip" }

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
  Anotar ("OK  copia {0} ({1:N0} KB cifrada), {2} copias antiguas borradas" -f (Split-Path $cifrado -Leaf), ((Get-Item $cifrado).Length / 1KB), $borradas)
  $codigo = 0
}
catch {
  Anotar ("ERROR  {0}" -f $_.Exception.Message)
  $codigo = 1
}
finally {
  if ($volcado -and (Test-Path $volcado)) { Remove-Item $volcado -Force }
  if (Test-Path Env:\KO_MTO_CONEXION) { Remove-Item Env:\KO_MTO_CONEXION }
}
exit $codigo
