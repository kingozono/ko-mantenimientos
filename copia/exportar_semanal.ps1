<#
KO-MTO · Encargo #54 · Exportación semanal legible en S4 (para consultar si la app cae).

Cada semana, en el servidor S4:
  1. Ejecuta las consultas de copia\consultas\*.sql (vencimientos con contacto, servicios de 24 meses
     y salidas de los próximos 21 días) y guarda un CSV por consulta, listo para abrir con Excel
     (separador «;», UTF-8 con BOM para que salgan bien las tildes).
  2. Lo deja en una carpeta «semana_AAAA-MM-DD» dentro de la carpeta restringida de S4; se crea con
     un nombre temporal y solo recibe el definitivo cuando están todos los ficheros.
  3. Conserva las 8 últimas semanas.
Secretos: usa los mismos que copia_nocturna.ps1 (-Configurar de ese script). Nunca en GitHub ni Drive.
Repositorio público: sin datos ni secretos.
#>
param(
  [string]$Destino   = '',   # ruta local del servidor o UNC; no una unidad mapeada (Y:)
  [string]$Trabajo   = 'C:\KO-MTO\copia',
  [string]$Psql      = 'C:\Program Files\PostgreSQL\17\bin\psql.exe',
  [int]$Semanas      = 8
)
$ErrorActionPreference = 'Stop'
$conexionXml = Join-Path $Trabajo 'conexion.xml'
$registro    = Join-Path $Trabajo 'registro_exportacion.log'
$consultas   = Join-Path $PSScriptRoot 'consultas'
$variables   = 'PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE'

function Anotar([string]$texto) {
  $linea = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $texto
  Add-Content -Path $registro -Value $linea -Encoding UTF8
  Write-Output $linea
}
function Leer([string]$ruta) {
  [System.Net.NetworkCredential]::new('', (Import-Clixml -Path $ruta)).Password
}

$parcial = $null
try {
  foreach ($p in @($Psql, $conexionXml, $consultas)) {
    if (-not (Test-Path $p)) { throw "Falta $p (¿instalado y configurado con copia_nocturna.ps1 -Configurar?)" }
  }
  if (-not $Destino) { throw 'Falta -Destino (carpeta restringida de S4)' }
  if (-not (Test-Path $Destino)) { throw "No existe la carpeta de destino $Destino" }

  $marca   = Get-Date -Format 'yyyy-MM-dd'
  $final   = Join-Path $Destino "semana_$marca"
  $parcial = Join-Path $Destino "parcial_semana_$marca"
  if (Test-Path $final) { throw "Ya existe $final (¿segunda ejecución el mismo día?)" }
  if (Test-Path $parcial) { Remove-Item $parcial -Recurse -Force }
  New-Item -ItemType Directory -Path $parcial | Out-Null

  # Conexión por variables de libpq: la contraseña no aparece en la línea de órdenes.
  $uri = [System.Uri](Leer $conexionXml)
  $usuario, $pass = $uri.UserInfo.Split(':', 2)
  $env:PGHOST     = $uri.Host
  $env:PGPORT     = if ($uri.Port -gt 0) { "$($uri.Port)" } else { '5432' }
  $env:PGDATABASE = $uri.AbsolutePath.TrimStart('/')
  $env:PGUSER     = [System.Uri]::UnescapeDataString($usuario)
  $env:PGPASSWORD = [System.Uri]::UnescapeDataString($pass)
  $env:PGSSLMODE  = 'require'

  $bom = New-Object System.Text.UTF8Encoding($true)
  $resumen = @()
  foreach ($q in Get-ChildItem -Path $consultas -Filter '*.sql' | Sort-Object Name) {
    $csv = Join-Path $parcial ($q.BaseName + '.csv')
    & $Psql --no-psqlrc --quiet --csv -P csv_fieldsep=';' -v ON_ERROR_STOP=1 -f $q.FullName -o $csv
    if ($LASTEXITCODE -ne 0) { throw "psql ($($q.Name)) terminó con código $LASTEXITCODE" }
    # Excel en español: UTF-8 con BOM para que lea bien las tildes.
    $texto = [System.IO.File]::ReadAllText($csv, [System.Text.Encoding]::UTF8)
    [System.IO.File]::WriteAllText($csv, $texto, $bom)
    $filas = ([System.IO.File]::ReadAllLines($csv)).Count - 1
    $resumen += "$($q.BaseName) $filas"
  }
  foreach ($v in $variables) { Remove-Item "Env:\$v" -ErrorAction SilentlyContinue }

  Rename-Item -Path $parcial -NewName (Split-Path $final -Leaf)
  $parcial = $null

  # Rotación: las $Semanas carpetas más recientes; restos «parcial_» de más de un día fuera.
  Get-ChildItem -Path $Destino -Directory -Filter 'semana_*' | Sort-Object Name -Descending |
    Select-Object -Skip $Semanas | Remove-Item -Recurse -Force
  Get-ChildItem -Path $Destino -Directory -Filter 'parcial_semana_*' |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-1) } | Remove-Item -Recurse -Force
  Anotar ("OK  {0}: {1}" -f (Split-Path $final -Leaf), ($resumen -join ', '))
  $codigo = 0
}
catch {
  Anotar ("ERROR  {0}" -f $_.Exception.Message)
  $codigo = 1
}
finally {
  if ($parcial -and (Test-Path $parcial)) { Remove-Item $parcial -Recurse -Force }
  foreach ($v in $variables) { Remove-Item "Env:\$v" -ErrorAction SilentlyContinue }
}
exit $codigo
