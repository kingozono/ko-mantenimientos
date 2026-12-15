<#
SAT-KO · Restaurar los objetos de Storage (fotos, firmas…) desde una copia nocturna (encargo PC-T, 15/12/2026).

La copia nocturna mete en el .7z una carpeta storage_AAAA-MM-DD_HHMM con:
  depositos.json   los depósitos (id, público o privado, límites)
  indice.tsv       depósito, ruta, tamaño y sha256 de cada objeto
  objetos\<depósito>\<ruta>   los ficheros

Pasos (ver copia/README.md):
  1. Descomprime el .7z con 7-Zip y la clave en un equipo de confianza.
  2. Comprueba la copia sin red:
       powershell -ExecutionPolicy Bypass -File restaurar_storage.ps1 -Carpeta <storage_…> -SoloComprobar
  3. Restaura en un proyecto de Supabase NUEVO (nunca encima del que funciona):
       powershell -ExecutionPolicy Bypass -File restaurar_storage.ps1 -Carpeta <storage_…>
     Pide la URL y la clave service_role del proyecto nuevo (no se guardan), crea los depósitos que falten,
     sube cada objeto sin sobrescribir y al final los vuelve a bajar y compara el sha256 con el índice.

Secretos: la clave se pide al ejecutar (Read-Host -AsSecureString) y solo vive en memoria. Nada en la línea de
órdenes ni en el registro. Repositorio público: sin datos ni secretos.
#>
param(
  [Parameter(Mandatory = $true)][string]$Carpeta,
  [switch]$SoloComprobar
)
$ErrorActionPreference = 'Stop'

function RutaApi([string]$ruta) { ($ruta -split '/' | ForEach-Object { [System.Uri]::EscapeDataString($_) }) -join '/' }
function FicheroDe([string]$deposito, [string]$ruta) {
  Join-Path (Join-Path (Join-Path $Carpeta 'objetos') $deposito) ($ruta -replace '/', [System.IO.Path]::DirectorySeparatorChar)
}
function Sha([string]$f) { (Get-FileHash -Algorithm SHA256 -Path $f).Hash.ToLowerInvariant() }
function TipoDe([string]$ruta) {
  switch -Regex ($ruta.ToLowerInvariant()) {
    '\.jpe?g$' { 'image/jpeg'; break }
    '\.png$'   { 'image/png'; break }
    '\.webp$'  { 'image/webp'; break }
    '\.pdf$'   { 'application/pdf'; break }
    default    { 'application/octet-stream' }
  }
}

# 1. Comprobación local: todo lo del índice está, con su tamaño y su sha256.
# @( ): con un solo objeto en el índice, Import-Csv no devuelve una lista (R-049/R-053).
$indice = @(Import-Csv -Path (Join-Path $Carpeta 'indice.tsv') -Delimiter "`t" -Encoding UTF8)
# En Windows PowerShell 5.1, ConvertFrom-Json entrega un array JSON como UN solo objeto: dentro de @( ) quedaría una lista
# de un elemento. Se guarda antes en una variable (R-049/R-053).
$json = Get-Content -Raw -Encoding UTF8 -Path (Join-Path $Carpeta 'depositos.json') | ConvertFrom-Json
$depositos = @($json)
$mal = 0
foreach ($o in $indice) {
  $f = FicheroDe $o.deposito $o.ruta
  if (-not (Test-Path $f)) { Write-Output "FALTA  $($o.deposito)/$($o.ruta)"; $mal++; continue }
  if ((Get-Item $f).Length -ne [long]$o.tamano -or (Sha $f) -ne $o.sha256) { Write-Output "DISTINTO  $($o.deposito)/$($o.ruta)"; $mal++ }
}
$sobran = @(Get-ChildItem -Recurse -File -Path (Join-Path $Carpeta 'objetos') -ErrorAction SilentlyContinue).Count - $indice.Count
Write-Output ("Copia local: {0} objetos en el índice, {1} con problemas, {2} ficheros de más · {3} depósitos" -f $indice.Count, $mal, [Math]::Max(0, $sobran), $depositos.Count)
if ($mal -gt 0) { Write-Output 'La copia no está entera: no se restaura.'; exit 1 }
if ($SoloComprobar) { exit 0 }

# 2. Proyecto NUEVO: URL y clave service_role, solo en memoria.
$url = (Read-Host 'URL del proyecto NUEVO (https://<proyecto>.supabase.co)').Trim().TrimEnd('/')
if ($url -notmatch '^https://[a-z0-9-]+\.supabase\.co$') { throw 'La URL no tiene la forma https://<proyecto>.supabase.co' }
if ((Read-Host 'Escribe PROYECTO NUEVO para confirmar que no es el que está funcionando') -ne 'PROYECTO NUEVO') { throw 'Cancelado' }
$sec = Read-Host -AsSecureString 'Clave service_role del proyecto nuevo'
$clave = [System.Net.NetworkCredential]::new('', $sec).Password
$cab = @{ apikey = $clave; Authorization = "Bearer $clave" }

# 3. Depósitos: se crean los que falten con su configuración (un 409/400 «ya existe» no es error).
foreach ($d in $depositos) {
  $cuerpo = @{ id = $d.id; name = $d.name; public = [bool]$d.public }
  if ($d.file_size_limit) { $cuerpo.file_size_limit = $d.file_size_limit }
  if ($d.allowed_mime_types) { $cuerpo.allowed_mime_types = @($d.allowed_mime_types) }
  try {
    Invoke-RestMethod -Method Post -Uri "$url/storage/v1/bucket" -Headers $cab -ContentType 'application/json' -Body ($cuerpo | ConvertTo-Json) | Out-Null
    Write-Output "Depósito creado: $($d.id)"
  } catch {
    if ("$($_.Exception.Message) $($_.ErrorDetails.Message)" -match 'already exists|Duplicate|409') { Write-Output "Depósito ya existía: $($d.id)" } else { throw }
  }
}

# 4. Objetos: sin sobrescribir (x-upsert: false). Si ya existe uno, se comprueba en el paso 5.
$subidos = 0
foreach ($o in $indice) {
  $f = FicheroDe $o.deposito $o.ruta
  $c = $cab.Clone(); $c['x-upsert'] = 'false'
  try {
    Invoke-RestMethod -Method Post -Uri "$url/storage/v1/object/$(RutaApi $o.deposito)/$(RutaApi $o.ruta)" -Headers $c `
      -ContentType (TipoDe $o.ruta) -InFile $f | Out-Null
    $subidos++
  } catch {
    if ("$($_.Exception.Message) $($_.ErrorDetails.Message)" -match 'already exists|Duplicate|409') { Write-Output "Ya estaba: $($o.deposito)/$($o.ruta)" } else { throw }
  }
}

# 5. Comprobación: se baja cada objeto del proyecto nuevo y se compara su sha256 con el índice.
$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('sat-ko-comprobar_' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
$iguales = 0; $distintos = 0
try {
  foreach ($o in $indice) {
    $f = Join-Path $tmp 'objeto'
    Invoke-WebRequest -Method Get -Uri "$url/storage/v1/object/$(RutaApi $o.deposito)/$(RutaApi $o.ruta)" -Headers $cab -OutFile $f -UseBasicParsing | Out-Null
    if ((Sha $f) -eq $o.sha256) { $iguales++ } else { $distintos++; Write-Output "DISTINTO en el proyecto nuevo: $($o.deposito)/$($o.ruta)" }
    Remove-Item $f -Force
  }
} finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output ("Restaurado: {0} subidos · comprobados {1} iguales y {2} distintos de {3} en el índice" -f $subidos, $iguales, $distintos, $indice.Count)
if ($distintos -gt 0 -or ($iguales -ne $indice.Count)) { exit 1 }
exit 0
