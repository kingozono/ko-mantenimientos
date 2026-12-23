#!/usr/bin/env bash
# Comprobación MANUAL de la herencia del dictamen (segunda revisión / red; regla 6 de dictamen.yml).
# La usa quien integra para el dictamen en conversación, que el estado `dictamen` no comprueba: por ejemplo,
# si Codex aprueba directamente el último commit Y y el dictamen en conversación (la red) es sobre un X anterior.
# Ejecuta EXACTAMENTE la función `heredar_dictamen` del propio .github/workflows/dictamen.yml (la extrae entre
# sus marcadores), así que aplica TODOS los controles del estado y ninguno menos:
#   · X es antecesor de Y; ningún NO APROBABLE sobre X ni sobre un commit entre X e Y, ni ninguno, sobre el
#     commit que sea, con fecha igual o posterior al primer dictamen sobre X (un rechazo posterior anula);
#   · cada commit de la cadena de primeros padres de X..Y es un merge de dos padres cuyo segundo padre está
#     en main, la cadena llega a X, y el árbol de cada merge es IDÉNTICO al de `git merge-tree --write-tree`
#     de sus dos padres (sin conflicto);
#   · cambio propio idéntico: mismo `git patch-id --verbatim`, mismo diff ENTERO con posiciones (cabeceras
#     @@), y mismos archivos, tipo de cambio y modos.
# Fallo cerrado: ante cualquier error, duda o dato que falte, NO hay herencia (código 1) y hace falta
# dictamen nuevo sobre Y. Solo «HEREDA» (código 0) permite dar por bueno el dictamen sobre X.
#
# Uso (antes, `git fetch origin` para tener main y el PR al día):
#   bash scripts/comprobar_herencia.sh [-C REPO] [--main REF] --dictamenes FICHERO X Y
#   X  = SHA completo del dictamen APROBABLE en conversación que se quiere heredar.
#   Y  = SHA completo del último commit del PR (el que se va a integrar).
#   FICHERO (obligatorio) = TODOS los dictámenes del PR, de todos los revisores (en conversación y Codex, sus
#     hallazgos incluidos), uno por línea: `FECHA SHA VEREDICTO`, con la FECHA REAL de GitHub en UTC
#     (AAAA-MM-DDTHH:MM:SSZ), el SHA completo y APROBABLE o NO APROBABLE. Tiene que estar el de X.
#     Si no se tiene el historial completo, o hay cualquier duda sobre él, NO hay herencia.
#   REF por defecto: refs/remotes/origin/main.
set -uo pipefail

no_hereda() { echo "NO HAY HERENCIA: $*" >&2; exit 1; }
trap 'no_hereda "error inesperado (fallo cerrado)"' ERR

RAIZ=$(cd "$(dirname "$0")/.." && pwd) || no_hereda "no se encontró la raíz del repositorio"
WF="$RAIZ/.github/workflows/dictamen.yml"
REPO=$(pwd)
MAIN=refs/remotes/origin/main
DICT=""
while [ $# -gt 0 ]; do
  case "$1" in
    -C) [ $# -ge 2 ] || no_hereda "falta el valor de -C"; REPO="$2"; shift 2 ;;
    --main) [ $# -ge 2 ] || no_hereda "falta el valor de --main"; MAIN="$2"; shift 2 ;;
    --dictamenes) [ $# -ge 2 ] || no_hereda "falta el valor de --dictamenes"; DICT="$2"; shift 2 ;;
    --) shift; break ;;
    -*) no_hereda "opción desconocida: $1" ;;
    *) break ;;
  esac
done
USO="uso: comprobar_herencia.sh [-C REPO] [--main REF] --dictamenes FICHERO X Y"
[ $# -eq 2 ] || no_hereda "$USO"
[ -n "$DICT" ] || no_hereda "falta --dictamenes con el historial completo de dictámenes del PR ($USO)"
[ -f "$DICT" ] && [ -r "$DICT" ] || no_hereda "no se puede leer el fichero de dictámenes «$DICT»"
X="$1"; Y="$2"
for s in "$X" "$Y"; do
  [[ "$s" =~ ^[0-9a-f]{40}$ ]] || no_hereda "«$s» no es un SHA completo de 40 caracteres"
done
command -v jq >/dev/null || no_hereda "falta jq"
[ -f "$WF" ] || no_hereda "no se encontró $WF"

TMP=$(mktemp -d) || no_hereda "no se pudo crear un directorio temporal"
trap 'rm -rf "$TMP"' EXIT
sed -n '/# >>> heredar_dictamen/,/# <<< heredar_dictamen/p' "$WF" | sed 's/^          //' > "$TMP/funcion.sh"
grep -q '^heredar_dictamen() {' "$TMP/funcion.sh" || no_hereda "no se encontró heredar_dictamen en $WF"
# shellcheck disable=SC1091
source "$TMP/funcion.sh"

# Historial con FECHAS REALES. Cualquier línea mal formada: fallo cerrado.
nl=0
while IFS= read -r linea || [ -n "$linea" ]; do
  linea=${linea%$'\r'}
  [[ "$linea" =~ ^[[:space:]]*$ ]] && continue
  [[ "$linea" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\ [0-9a-f]{40}\ (APROBABLE|NO\ APROBABLE)$ ]] \
    || no_hereda "línea de dictámenes mal formada: «$linea» (FECHA SHA VEREDICTO)"
  nl=$((nl + 1))
done < "$DICT"
[ "$nl" -gt 0 ] || no_hereda "el fichero de dictámenes está vacío"
jq -R -s 'split("\n") | map(gsub("\r"; "") | select(test("\\S")) | split(" ") | {t: .[0], sha: .[1], v: (.[2:] | join(" ")), quien: "historial"})' \
  < "$DICT" > "$TMP/todos.json" || no_hereda "no se pudieron leer los dictámenes"
[ "$(jq --arg x "$X" '[ .[] | select(.sha == $x and .v == "APROBABLE") ] | length' "$TMP/todos.json")" -gt 0 ] \
  || no_hereda "en el historial no hay un APROBABLE sobre ${X:0:7}"
# Se apartan solo los APROBABLE sobre OTROS commits con fecha posterior al último sobre X (p. ej., el de Codex
# directo sobre Y): no anulan nada y harían que el «último dictamen» no fuese el de X. Todo NO APROBABLE se queda,
# con su fecha real, y la función rechaza cualquiera sobre X, entre X e Y, o igual o posterior al dictamen sobre X.
jq --arg x "$X" '([ .[] | select(.sha == $x) | .t ] | max) as $tm
  | [ .[] | select(.sha == $x or .v != "APROBABLE" or .t <= $tm) ]' "$TMP/todos.json" > "$TMP/dictamenes.json" \
  || no_hereda "no se pudieron preparar los dictámenes"

trap - ERR
if salida=$(heredar_dictamen "$REPO" "$MAIN" "$Y" "$TMP/dictamenes.json" 2>"$TMP/motivo") && [ "$salida" = "$X" ]; then
  echo "HEREDA: el dictamen APROBABLE sobre ${X:0:7} vale para ${Y:0:7} (solo merges automáticos limpios de main, cambio propio idéntico)"
  exit 0
fi
no_hereda "$(cat "$TMP/motivo" 2>/dev/null || echo 'motivo desconocido')"
