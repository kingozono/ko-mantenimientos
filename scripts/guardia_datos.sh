#!/usr/bin/env bash
# Guardia de datos: falla si el repositorio contiene ficheros de datos o patrones de datos personales.
# Repositorio público: ningún dato real puede entrar.
set -euo pipefail

fallos=0

# 1. Ficheros de datos prohibidos
prohibidos=$(git ls-files | grep -Ei '\.(xlsx|xlsm|xls|csv|dump|backup)$|(^|/)\.env($|\.)' | grep -v '\.env\.example$' || true)
if [ -n "$prohibidos" ]; then
  echo "ERROR: ficheros de datos o secretos en el repositorio:"
  echo "$prohibidos"
  fallos=1
fi

# Ficheros de texto a revisar (se excluye la propia guardia)
mapfile -t ficheros < <(git ls-files | grep -v '^scripts/guardia_datos.sh$')

revisar() {
  local nombre="$1" patron="$2"
  local hallado
  hallado=$(grep -EnI "$patron" "${ficheros[@]}" 2>/dev/null || true)
  if [ -n "$hallado" ]; then
    echo "ERROR: posible $nombre:"
    echo "$hallado"
    fallos=1
  fi
}

# 2. Teléfonos españoles (9 cifras empezando por 6, 7, 8 o 9)
revisar "teléfono" '(^|[^0-9])(\+34[ -]?)?[6789][0-9]{2}[ .-]?[0-9]{3}[ .-]?[0-9]{3}([^0-9]|$)'
# 3. NIF / CIF
revisar "NIF/CIF" '(^|[^A-Za-z0-9])([0-9]{8}[A-HJ-NP-TV-Z]|[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-J])([^A-Za-z0-9]|$)'
# 4. Emails que no sean de ejemplo
emails=$(grep -EnoI '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "${ficheros[@]}" 2>/dev/null \
  | grep -Ev '@(example\.(com|org|es)|users\.noreply\.github\.com|anthropic\.com)' || true)
if [ -n "$emails" ]; then
  echo "ERROR: emails en el repositorio:"
  echo "$emails"
  fallos=1
fi
# 5. IDs de plan reales: todo cccc-cc-pp que no sea del cliente ficticio 9001
#    (se toleran fechas ISO 19xx-/20xx-)
planes=$(grep -EnoI '(^|[^0-9-])[0-9]{4}-[0-9]{2}-[0-9]{2}([^0-9-]|$)' "${ficheros[@]}" 2>/dev/null \
  | grep -Ev ':[^0-9]*(9001|19[0-9]{2}|20[0-9]{2})-' || true)
if [ -n "$planes" ]; then
  echo "ERROR: IDs de plan que no son del cliente ficticio 9001:"
  echo "$planes"
  fallos=1
fi

if [ "$fallos" -ne 0 ]; then
  echo "Guardia de datos: FALLA. Retira los datos reales antes de continuar."
  exit 1
fi
echo "Guardia de datos: OK"
