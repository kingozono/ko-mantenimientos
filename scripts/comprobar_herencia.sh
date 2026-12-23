#!/usr/bin/env bash
# Comprobación MANUAL de la herencia del dictamen (segunda revisión / red; regla 6 de dictamen.yml).
# La usa quien integra para el dictamen en conversación, que el estado `dictamen` no comprueba: por ejemplo,
# si Codex aprueba directamente el último commit Y y el dictamen en conversación (la red) es sobre un X anterior.
# Ejecuta EXACTAMENTE la función `heredar_dictamen` del propio .github/workflows/dictamen.yml (la extrae entre
# sus marcadores), así que aplica TODOS los controles del estado y ninguno menos:
#   · X es antecesor de Y; ningún NO APROBABLE sobre X ni sobre un commit entre X e Y;
#   · cada commit de la cadena de primeros padres de X..Y es un merge de dos padres cuyo segundo padre está
#     en main, la cadena llega a X, y el árbol de cada merge es IDÉNTICO al de `git merge-tree --write-tree`
#     de sus dos padres (sin conflicto);
#   · cambio propio idéntico: mismo `git patch-id --verbatim`, mismo diff ENTERO con posiciones (cabeceras
#     @@), y mismos archivos, tipo de cambio y modos.
# Fallo cerrado: ante cualquier error, duda o dato que falte, NO hay herencia (código 1) y hace falta
# dictamen nuevo sobre Y. Solo «HEREDA» (código 0) permite dar por bueno el dictamen sobre X.
#
# Uso (antes, `git fetch origin` para tener main y el PR al día):
#   bash scripts/comprobar_herencia.sh [-C REPO] [--main REF] X Y [SHA_NO_APROBABLE ...]
#   X  = SHA completo del dictamen APROBABLE en conversación.
#   Y  = SHA completo del último commit del PR (el que se va a integrar).
#   SHA_NO_APROBABLE = cada commit del PR con un NO APROBABLE de cualquier revisor (Codex incluido).
#   REF por defecto: refs/remotes/origin/main.
set -uo pipefail

no_hereda() { echo "NO HAY HERENCIA: $*" >&2; exit 1; }
trap 'no_hereda "error inesperado (fallo cerrado)"' ERR

RAIZ=$(cd "$(dirname "$0")/.." && pwd) || no_hereda "no se encontró la raíz del repositorio"
WF="$RAIZ/.github/workflows/dictamen.yml"
REPO=$(pwd)
MAIN=refs/remotes/origin/main
while [ $# -gt 0 ]; do
  case "$1" in
    -C) [ $# -ge 2 ] || no_hereda "falta el valor de -C"; REPO="$2"; shift 2 ;;
    --main) [ $# -ge 2 ] || no_hereda "falta el valor de --main"; MAIN="$2"; shift 2 ;;
    --) shift; break ;;
    -*) no_hereda "opción desconocida: $1" ;;
    *) break ;;
  esac
done
[ $# -ge 2 ] || no_hereda "uso: comprobar_herencia.sh [-C REPO] [--main REF] X Y [SHA_NO_APROBABLE ...]"
X="$1"; Y="$2"; shift 2
for s in "$X" "$Y" "$@"; do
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

# Dictámenes: los NO APROBABLE indicados (antes en fecha) y el APROBABLE sobre X como último.
{
  for s in "$@"; do printf '2000-01-01T00:00:00Z %s NO APROBABLE\n' "$s"; done
  printf '2000-01-02T00:00:00Z %s APROBABLE\n' "$X"
} | jq -R -s 'split("\n") | map(select(length > 0) | split(" ") | {t: .[0], sha: .[1], v: (.[2:] | join(" ")), quien: "conversacion"})' \
  > "$TMP/dictamenes.json" || no_hereda "no se pudieron preparar los dictámenes"

trap - ERR
if salida=$(heredar_dictamen "$REPO" "$MAIN" "$Y" "$TMP/dictamenes.json" 2>"$TMP/motivo") && [ "$salida" = "$X" ]; then
  echo "HEREDA: el dictamen APROBABLE sobre ${X:0:7} vale para ${Y:0:7} (solo merges automáticos limpios de main, cambio propio idéntico)"
  exit 0
fi
no_hereda "$(cat "$TMP/motivo" 2>/dev/null || echo 'motivo desconocido')"
