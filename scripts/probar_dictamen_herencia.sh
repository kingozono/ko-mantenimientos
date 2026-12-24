#!/usr/bin/env bash
# Prueba local y reproducible de la regla 6 de .github/workflows/dictamen.yml (herencia del dictamen tras
# un merge de main; administración, 22/12/2026). Extrae la función `heredar_dictamen` del propio workflow
# (entre sus marcadores), así que prueba el código que corre de verdad, y la ejecuta sobre un repositorio
# git temporal con commits ficticios. No usa red, ni GitHub, ni datos reales.
# Uso: bash scripts/probar_dictamen_herencia.sh
set -euo pipefail

RAIZ=$(cd "$(dirname "$0")/.." && pwd)
WF="$RAIZ/.github/workflows/dictamen.yml"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# Extrae la función: líneas entre los marcadores, sin la sangría del bloque `run:` del YAML.
sed -n '/# >>> heredar_dictamen/,/# <<< heredar_dictamen/p' "$WF" | sed 's/^          //' > "$TMP/funcion.sh"
grep -q '^heredar_dictamen() {' "$TMP/funcion.sh" || { echo "FALLO: no se encontró heredar_dictamen en $WF"; exit 1; }
# shellcheck disable=SC1091
source "$TMP/funcion.sh"

export GIT_AUTHOR_NAME=Prueba GIT_AUTHOR_EMAIL=prueba@example.com
export GIT_COMMITTER_NAME=Prueba GIT_COMMITTER_EMAIL=prueba@example.com
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
R="$TMP/repo"
g() { git -C "$R" "$@"; }
escribe() { printf '%s\n' "${@:2}" > "$R/$1"; }
sha() { g rev-parse HEAD; }

fallos=0
# comprobar NOMBRE ESPERADO(si|no) HEAD DICTAMENES_JSON [X_ESPERADO]
comprobar() {
  local nombre="$1" esperado="$2" head="$3" dj="$4" xesp="${5:-}" salida motivo res
  if salida=$(heredar_dictamen "$R" "${MAINREF:-refs/heads/main}" "$head" "$dj" 2>"$TMP/motivo"); then res=si; else res=no; fi
  motivo=$(cat "$TMP/motivo")
  if [ "$res" = "$esperado" ] && { [ "$res" = no ] || [ "$salida" = "$xesp" ]; }; then
    echo "OK     $nombre → $res${motivo:+ ($motivo)}"
  else
    echo "FALLO  $nombre → $res (esperado $esperado)${motivo:+ ($motivo)} ${salida}"
    fallos=1
  fi
}
dict() { # dict FICHERO "t sha veredicto" ...
  local f="$1"; shift
  printf '%s\n' "$@" | jq -R -s 'split("\n") | map(select(length > 0) | split(" ") | {t: .[0], sha: .[1], v: (.[2:] | join(" ")), quien: "conversacion"})' > "$f"
}

# --- Historia común: main con dos archivos; el PR cambia la línea 2 de a.txt (commit X) ---
git init -q -b main "$R"
escribe a.txt uno dos tres cuatro cinco
escribe b.txt alfa beta gamma
g add -A && g commit -qm base
g checkout -qb pr
escribe a.txt uno DOS-PR tres cuatro cinco
g commit -qam "cambio propio"
X=$(sha)
g checkout -q main
escribe b.txt alfa BETA-MAIN gamma
g commit -qam "main avanza"

# a) Merge limpio de main: se hereda.
g checkout -q pr
g merge -q --no-edit main
YA=$(sha)
dict "$TMP/a.json" "2026-12-22T10:00:00Z $X APROBABLE"
comprobar "a) merge limpio de main" si "$YA" "$TMP/a.json" "$X"

# a2) Dos merges limpios seguidos de main: se hereda.
g checkout -q main
escribe c.txt nuevo-en-main
g add -A && g commit -qm "main avanza otra vez"
g checkout -q pr
g merge -q --no-edit main
YA2=$(sha)
comprobar "a2) dos merges limpios de main" si "$YA2" "$TMP/a.json" "$X"

# b) Merge con conflicto que toca el cambio propio: no se hereda.
g checkout -qb pr-b "$YA2"
g checkout -q main
escribe a.txt uno DOS-MAIN tres cuatro cinco
g commit -qam "main toca la misma línea"
MAIN_CONFLICTO=$(sha)
g checkout -q pr-b
if g merge -q --no-edit main >/dev/null 2>&1; then echo "FALLO: se esperaba conflicto"; exit 1; fi
escribe a.txt uno DOS-PR tres cuatro cinco   # se resuelve conservando el texto del PR
g add -A && g commit -qm "merge con conflicto resuelto a mano" --no-edit
YB=$(sha)
comprobar "b) conflicto resuelto a mano sobre el cambio propio" no "$YB" "$TMP/a.json"

# Desde aquí, main vuelve a la línea de antes del conflicto para los demás casos.
g branch -qf main "$YA2^2"
g checkout -q main
escribe d.txt otro-cambio-de-main
g add -A && g commit -qm "main sigue"

# b2) Merge «malvado»: merge limpio de main, pero con una línea más del PR colada en el merge.
g checkout -qb pr-b2 "$YA2"
g merge -q --no-commit main 2>/dev/null
escribe a.txt uno DOS-PR tres cuatro cinco seis
g add -A && g commit -qm "merge con cambio colado" --no-edit
YB2=$(sha)
comprobar "b2) merge con un cambio propio colado" no "$YB2" "$TMP/a.json"

# c) Commit propio después de X: no se hereda.
g checkout -qb pr-c "$YA2"
escribe a.txt uno DOS-PR tres CUATRO-PR cinco
g commit -qam "otro cambio propio"
g merge -q --no-edit main
YC=$(sha)
comprobar "c) commit propio después de X" no "$YC" "$TMP/a.json"

# c2) Commit propio que deja el cambio propio IGUAL (lo cambia y lo deshace): tampoco, no es un merge.
g checkout -qb pr-c2 "$YA2"
escribe a.txt uno DOS-PR tres cuatro cinco seis
g commit -qam "añade"
escribe a.txt uno DOS-PR tres cuatro cinco
g commit -qam "deshace"
YC2=$(sha)
comprobar "c2) commits propios que se anulan" no "$YC2" "$TMP/a.json"

# d) NO APROBABLE sobre X: no se hereda.
dict "$TMP/d1.json" "2026-12-22T10:00:00Z $X NO APROBABLE"
comprobar "d) NO APROBABLE sobre X" no "$YA" "$TMP/d1.json"
dict "$TMP/d2.json" "2026-12-22T09:00:00Z $X NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE"
comprobar "d2) APROBABLE y NO APROBABLE sobre X (contradictorios)" no "$YA" "$TMP/d2.json"
dict "$TMP/d3.json" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T11:00:00Z $YA NO APROBABLE"
comprobar "d3) NO APROBABLE posterior sobre un commit entre X e Y" no "$YA2" "$TMP/d3.json"
dict "$TMP/d5.json" "2026-12-22T09:00:00Z $YA NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE"
comprobar "d5) NO APROBABLE (anterior en fecha) sobre un commit entre X e Y" no "$YA2" "$TMP/d5.json"
dict "$TMP/d4.json" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T11:00:00Z 0000000000000000000000000000000000000000 NO APROBABLE"
comprobar "d4) el último dictamen del PR es NO APROBABLE" no "$YA" "$TMP/d4.json"

# e) Merge de una rama que no es main: no se hereda.
g checkout -qb otra main
escribe e.txt rama-ajena
g add -A && g commit -qm "rama que no es main"
g checkout -qb pr-e "$YA2"
g merge -q --no-edit otra
YE=$(sha)
comprobar "e) merge de una rama que no es main" no "$YE" "$TMP/a.json"

# f) X que ya no es antecesor del último commit (historia reescrita): no se hereda.
g checkout -qb pr-f main
escribe a.txt uno DOS-PR tres cuatro cinco
g commit -qam "mismo cambio, otra historia"
YF=$(sha)
comprobar "f) X no es antecesor del último commit" no "$YF" "$TMP/a.json"

# h) Merge limpio de main que además cambia el modo (permisos) de un archivo: no se hereda.
g checkout -qb pr-h "$YA2"
g merge -q --no-commit main 2>/dev/null
chmod +x "$R/a.txt"
g add -A && g commit -qm "merge que cambia el modo" --no-edit
YH=$(sha)
comprobar "h) merge que cambia el modo de un archivo" no "$YH" "$TMP/a.json"

# --- P1 del revisor sobre 852c38f: patch-id no mira las posiciones, y cada merge tiene que ser el automático ---
# Historia aparte, con un archivo de bloques repetidos: el mismo texto aparece igual en dos sitios, con el
# mismo contexto alrededor, así que cambiar uno u otro da el mismo patch-id.
bloque() { printf '%s\n' "== $1 ==" ctx1 ctx2 ctx3 valor ctx4 ctx5 ctx6; }
repetidos() { { echo cabecera; bloque A; echo separador; bloque A; echo final; } > "$R/r.txt"; }
g checkout -qb main-r "$X~1"
repetidos
g add -A && g commit -qm "base con bloques repetidos"
g checkout -qb pr-r
sed -i '0,/^valor$/s//VALOR-PR/' "$R/r.txt"   # el PR cambia el PRIMER bloque
g commit -qam "cambio en el primer bloque"
XR=$(sha)
g checkout -q main-r
escribe m.txt main-avanza
g add -A && g commit -qm "main-r avanza"
MR=$(sha)

# i) Bloques repetidos: el merge «deshace» el cambio del primer bloque y lo pone en el segundo, con el
#    mismo texto. Mismo patch-id, mismos archivos y modos: el código de 852c38f lo heredaba. No se hereda.
g checkout -qb pr-i "$XR"
g merge -q --no-commit main-r 2>/dev/null
repetidos
awk 'BEGIN{n=0} /^valor$/{n++; if(n==2){print "VALOR-PR"; next}} {print}' "$R/r.txt" > "$R/r.tmp" && mv "$R/r.tmp" "$R/r.txt"
g add -A && g commit -qm "merge que mueve el cambio al otro bloque" --no-edit
YI=$(sha)
dict "$TMP/r.json" "2026-12-22T10:00:00Z $XR APROBABLE"
MAINREF=refs/heads/main-r
[ "$(g diff "$XR~1" "$XR" | git patch-id --verbatim | cut -d' ' -f1)" = "$(g diff main-r "$YI" | git patch-id --verbatim | cut -d' ' -f1)" ] \
  || { echo "FALLO: el caso i) tenía que dar el mismo patch-id (si no, no prueba nada)"; fallos=1; }
comprobar "i) bloques repetidos: mismo texto en otra posición" no "$YI" "$TMP/r.json"

# j) Merge resuelto a mano con un árbol distinto del automático (añade una línea) y otro merge que la
#    quita: el resultado final coincide con el reviewed, pero un merge de la cadena no es el automático.
#    El código de 852c38f solo miraba el final y lo heredaba. No se hereda.
g checkout -qb pr-j "$XR"
g merge -q --no-commit main-r 2>/dev/null
escribe m.txt main-avanza linea-colada
g add -A && g commit -qm "merge a mano con árbol distinto" --no-edit
g checkout -q main-r
escribe n.txt main-avanza-mas
g add -A && g commit -qm "main-r avanza otra vez"
g checkout -q pr-j
g merge -q --no-commit main-r 2>/dev/null
escribe m.txt main-avanza
g add -A && g commit -qm "merge que deja todo como el automático" --no-edit
YJ=$(sha)
comprobar "j) merge resuelto a mano con árbol distinto del automático" no "$YJ" "$TMP/r.json"

# k) Control positivo: merges limpios (los automáticos) de main-r sobre el mismo archivo de bloques: SÍ se hereda.
g checkout -qb pr-k "$XR"
g merge -q --no-edit "$MR"
g merge -q --no-edit main-r
YK=$(sha)
comprobar "k) control positivo: merges automáticos limpios" si "$YK" "$TMP/r.json" "$XR"

# l) Conservador, a propósito: main añade líneas ENCIMA del cambio propio en el mismo archivo. El merge es
#    el automático y el patch-id es igual, pero las posiciones del diff cambian: no se hereda (dictamen nuevo).
g checkout -q main-r
{ echo linea-nueva-de-main; cat "$R/r.txt"; } > "$R/r.tmp" && mv "$R/r.tmp" "$R/r.txt"
g commit -qam "main-r añade una línea arriba de r.txt"
g checkout -qb pr-l "$YK"
g merge -q --no-edit main-r
YL=$(sha)
comprobar "l) main desplaza las líneas del cambio propio (conservador)" no "$YL" "$TMP/r.json"
MAINREF=refs/heads/main

# m) P1 del revisor sobre de0cb9b, en la función del estado: NO APROBABLE sobre Z (anterior a X en la historia)
#    con fecha posterior al dictamen sobre X. Último dictamen NO APROBABLE: no se hereda. A la misma hora: tampoco.
ZF=$(g rev-parse "$X~1")
dict "$TMP/m1.json" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T11:00:00Z $ZF NO APROBABLE"
comprobar "m) NO APROBABLE posterior en el tiempo sobre Z anterior a X" no "$YA" "$TMP/m1.json"
dict "$TMP/m2.json" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T10:00:00Z $ZF NO APROBABLE"
comprobar "m2) NO APROBABLE a la misma hora que el dictamen sobre X" no "$YA" "$TMP/m2.json"
dict "$TMP/m3.json" "2026-12-22T10:00:00Z $ZF NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE"
comprobar "m3) ídem, en el otro orden" no "$YA" "$TMP/m3.json"
dict "$TMP/m4.json" "2026-12-22T09:00:00Z $ZF NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE"
comprobar "m4) control positivo: NO APROBABLE anterior en el tiempo sobre Z" si "$YA" "$TMP/m4.json" "$X"
dict "$TMP/m5.json" "2026-12-22T09:00:00+01:00 $ZF NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE"
comprobar "m5) fecha no válida en el historial (fallo cerrado)" no "$YA" "$TMP/m5.json"

# g) Dictamen ya sobre el último commit: no aplica la herencia (lo resuelve SOBRE_HEAD).
dict "$TMP/g.json" "2026-12-22T10:00:00Z $YA APROBABLE"
comprobar "g) el dictamen ya es sobre el último commit" no "$YA" "$TMP/g.json"

# --- Workflow completo: el paso entero de dictamen.yml con `gh` simulado y el historial del repositorio temporal ---
# Comprueba la integración (base del PR, descarga del historial, punto único y descripción del estado).
mkdir -p "$TMP/bin" "$TMP/mock" "$TMP/rt" "$TMP/trabajo"
cat > "$TMP/bin/gh" <<'GH'
#!/usr/bin/env bash
# gh simulado: `gh api [--paginate] RUTA [-q FILTRO] [-f clave=valor]...`. Lee $MOCK/<ruta>.json.
set -euo pipefail
shift  # api
ruta="" q="."; campos=()
while [ $# -gt 0 ]; do
  case "$1" in
    --paginate) ;;
    -q) q="$2"; shift ;;
    -f) campos+=("$2"); shift ;;
    *) ruta="$1" ;;
  esac
  shift
done
if [[ "$ruta" == */statuses/* ]]; then printf '%s\n' "${campos[@]}" > "$MOCK/estado.txt"; exit 0; fi
jq -r -c "$q" "$MOCK/$(printf '%s' "${ruta%%\?*}" | tr '/' '_').json"
GH
chmod +x "$TMP/bin/gh"
# Sin dependencias: el bloque `run:` va del `run: |` del paso al final del fichero; las variables son las
# líneas `CLAVE: 'valor'` del bloque `env:` (comillas simples de YAML sin '' dentro: valen igual en bash).
sed -n '/^        run: |$/,$p' "$WF" | tail -n +2 | sed 's/^          //' > "$TMP/run.sh"
sed -n '/^        env:$/,/^        run: |$/p' "$WF" | sed -n "s/^          \([A-Z_]*\): \('[^']*'\)$/export \1=\2/p" > "$TMP/env.sh"
grep -q '^export CODEX_DICTAMINA=' "$TMP/env.sh" && grep -q '^export RUTAS_CON_DICTAMEN=' "$TMP/env.sh" \
  || { echo "FALLO: no se pudieron leer las variables del paso"; exit 1; }
M="$TMP/mock"
REPO_FALSO=prueba/repo-falso
flujo() { # flujo HEAD COMENTARIOS_JSON → deja el estado publicado en $M/estado.txt
  local head="$1" comentarios="$2"
  g update-ref refs/pull/7/head "$head"
  jq -n --arg h "$head" '{head: {sha: $h, ref: "pr"}, base: {ref: "main"}, commits: 1, changed_files: 1}' > "$M/repos_${REPO_FALSO//\//_}_pulls_7.json"
  printf '%s' "$comentarios" > "$M/repos_${REPO_FALSO//\//_}_issues_7_comments.json"
  echo '[]' > "$M/repos_${REPO_FALSO//\//_}_pulls_7_reviews.json"
  echo '[]' > "$M/repos_${REPO_FALSO//\//_}_issues_7_labels.json"
  echo '[{"author":{"login":"prueba"},"committer":{"login":"prueba"},"commit":{"author":{"email":"prueba@example.com"},"committer":{"email":"prueba@example.com"},"message":"x"}}]' > "$M/repos_${REPO_FALSO//\//_}_pulls_7_commits.json"
  echo '[]' > "$M/repos_${REPO_FALSO//\//_}_pulls_7_comments.json"
  echo '[{"filename":"scripts/x.sh"}]' > "$M/repos_${REPO_FALSO//\//_}_pulls_7_files.json"
  rm -rf "$TMP/rt/historial.git" "$M/estado.txt"
  ( cd "$TMP/trabajo" && source "$TMP/env.sh" && \
    PATH="$TMP/bin:$PATH" MOCK="$M" REPO="$REPO_FALSO" PR=7 GH_TOKEN=x RUNNER_TEMP="$TMP/rt" \
    GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$R/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/$REPO_FALSO.git" \
    bash -euo pipefail "$TMP/run.sh" >"$TMP/salida.txt" 2>&1 ) || { echo "FALLO: el paso del workflow terminó con error"; cat "$TMP/salida.txt"; fallos=1; }
}
comprobar_estado() { # NOMBRE ESTADO DESCRIPCION
  local e d
  e=$(sed -n 's/^state=//p' "$M/estado.txt" 2>/dev/null); d=$(sed -n 's/^description=//p' "$M/estado.txt" 2>/dev/null)
  if [ "$e" = "$2" ] && [ "$d" = "$3" ]; then echo "OK     $1 → $e · $d"; else echo "FALLO  $1 → «$e · $d» (esperado «$2 · $3»)"; fallos=1; fi
}
C_X=$(jq -n --arg x "$X" '[{created_at: "2026-12-22T10:00:00Z", updated_at: "2026-12-22T10:00:00Z", user: {login: "kingozono"}, body: ("Dictamen sobre " + $x + ": APROBABLE")}]')
flujo "$YA" "$C_X"
comprobar_estado "workflow a) merge limpio de main" success "APROBABLE heredado de ${X:0:7}: solo merge de main"
flujo "$YC" "$C_X"
comprobar_estado "workflow c) commit propio después de X" pending "Falta el dictamen sobre el último commit"
flujo "$YE" "$C_X"
comprobar_estado "workflow e) merge de una rama que no es main" pending "Falta el dictamen sobre el último commit"
C_XN=$(jq -n --arg x "$X" '[{created_at: "2026-12-22T10:00:00Z", updated_at: "2026-12-22T10:00:00Z", user: {login: "kingozono"}, body: ("Dictamen sobre " + $x + ": NO APROBABLE")}]')
flujo "$YA" "$C_XN"
comprobar_estado "workflow d) NO APROBABLE sobre X" pending "Falta el dictamen sobre el último commit"
C_Y=$(jq -n --arg x "$YA" '[{created_at: "2026-12-22T10:00:00Z", updated_at: "2026-12-22T10:00:00Z", user: {login: "kingozono"}, body: ("Dictamen sobre " + $x + ": APROBABLE")}]')
flujo "$YA" "$C_Y"
comprobar_estado "workflow: dictamen directo sobre el último commit (sin herencia)" success "Dictamen APROBABLE sobre el último commit"

# --- Segunda revisión (red) a mano: scripts/comprobar_herencia.sh (dictamen NO APROBABLE sobre d7fd4a4) ---
# Prueba de aceptación del procedimiento manual de CLAUDE.md, AGENTS.md y docs/DECISIONES.md: quien integra
# comprueba con este script que el dictamen en conversación sobre X vale para Y. Tiene que aplicar TODOS los
# controles del estado (cada merge idéntico a merge-tree, patch-id --verbatim, diff con posiciones, archivos y
# modos) y fallar cerrado. Escenario del P1: Codex aprueba directamente Y (estado en verde) y la red es sobre X.
CH="$RAIZ/scripts/comprobar_herencia.sh"
lineas() { local f="$1"; shift; printf '%s\n' "$@" > "$f"; } # lineas FICHERO "FECHA SHA VEREDICTO" ...
manual() { # manual NOMBRE ESPERADO(si|no) MAINREF FICHERO_DICTAMENES X [Y]
  local nombre="$1" esperado="$2" mref="$3" df="$4" res out
  shift 4
  if out=$(bash "$CH" -C "$R" --main "$mref" --dictamenes "$df" "$@" 2>&1); then res=si; else res=no; fi
  if [ "$res" = "$esperado" ] && { { [ "$res" = si ] && [[ "$out" == HEREDA:* ]]; } || { [ "$res" = no ] && [[ "$out" == "NO HAY HERENCIA:"* ]]; }; }; then
    echo "OK     manual $nombre → $res ($out)"
  else
    echo "FALLO  manual $nombre → $res (esperado $esperado) $out"; fallos=1
  fi
}
C_YI=$(jq -n --arg x "$YI" '[{created_at: "2026-12-22T12:00:00Z", updated_at: "2026-12-22T12:00:00Z", user: {login: "kingozono"}, body: ("Dictamen sobre " + $x + ": APROBABLE")}]')
flujo "$YI" "$C_YI"
comprobar_estado "red: APROBABLE directo sobre Y manipulado (el estado no mira la red)" success "Dictamen APROBABLE sobre el último commit"
H="$TMP/h"; mkdir -p "$H"
lineas "$H/xr.txt" "2026-12-22T10:00:00Z $XR APROBABLE" "2026-12-22T12:00:00Z $YI APROBABLE"
manual "red: X → Y con el cambio movido de bloque (mismo patch-id)" no refs/heads/main-r "$H/xr.txt" "$XR" "$YI"
manual "red: merge resuelto a mano con árbol distinto del automático" no refs/heads/main-r "$H/xr.txt" "$XR" "$YJ"
manual "red: main desplaza las posiciones del cambio propio" no refs/heads/main-r "$H/xr.txt" "$XR" "$YL"
lineas "$H/x.txt" "2026-12-22T10:00:00Z $X APROBABLE"
manual "red: merge con un cambio propio colado" no refs/heads/main "$H/x.txt" "$X" "$YB2"
manual "red: conflicto resuelto a mano" no refs/heads/main "$H/x.txt" "$X" "$YB"
manual "red: commit propio después de X" no refs/heads/main "$H/x.txt" "$X" "$YC"
manual "red: merge de una rama que no es main" no refs/heads/main "$H/x.txt" "$X" "$YE"
manual "red: merge que cambia el modo" no refs/heads/main "$H/x.txt" "$X" "$YH"
manual "red: X no es antecesor de Y" no refs/heads/main "$H/x.txt" "$X" "$YF"
lineas "$H/nx.txt" "2026-12-22T09:00:00Z $X NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE"
manual "red: NO APROBABLE sobre X" no refs/heads/main "$H/nx.txt" "$X" "$YA2"
lineas "$H/nyb.txt" "2026-12-22T09:00:00Z $YA NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE"
manual "red: NO APROBABLE (anterior en fecha) sobre un commit entre X e Y" no refs/heads/main "$H/nyb.txt" "$X" "$YA2"
# P1 del revisor sobre de0cb9b: Z ANTERIOR a X en la historia, pero rechazado DESPUÉS en el tiempo, y Codex
# aprueba directamente Y tras un merge limpio. Con las fechas ficticias de de0cb9b daba HEREDA.
Z=$(g rev-parse "$X~1")
lineas "$H/z.txt" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T11:00:00Z $Z NO APROBABLE" "2026-12-22T12:00:00Z $YA2 APROBABLE"
manual "red: Z anterior a X con NO APROBABLE posterior en el tiempo y Codex APROBABLE sobre Y" no refs/heads/main "$H/z.txt" "$X" "$YA2"
lineas "$H/z2.txt" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T11:00:00Z $Z NO APROBABLE"
manual "red: Z anterior a X con NO APROBABLE posterior en el tiempo" no refs/heads/main "$H/z2.txt" "$X" "$YA2"
lineas "$H/z3.txt" "2026-12-22T10:00:00Z $Z NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE"
manual "red: NO APROBABLE a la misma hora que el dictamen sobre X" no refs/heads/main "$H/z3.txt" "$X" "$YA2"
lineas "$H/z4.txt" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T11:00:00Z $YA2 NO APROBABLE"
manual "red: NO APROBABLE posterior sobre el propio Y" no refs/heads/main "$H/z4.txt" "$X" "$YA2"
# Fallo cerrado: historial que falta, vacío, mal formado, sin el dictamen sobre X, o argumentos mal dados.
: > "$H/vacio.txt"
manual "red: fallo cerrado, historial vacío" no refs/heads/main "$H/vacio.txt" "$X" "$YA2"
manual "red: fallo cerrado, historial inexistente" no refs/heads/main "$H/no-existe.txt" "$X" "$YA2"
lineas "$H/mal.txt" "2026-12-22T10:00:00Z $X APROBABLE" "ayer $Z NO APROBABLE"
manual "red: fallo cerrado, fecha no ISO" no refs/heads/main "$H/mal.txt" "$X" "$YA2"
lineas "$H/mal2.txt" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T11:00:00Z ${Z:0:7} NO APROBABLE"
manual "red: fallo cerrado, SHA abreviado en el historial" no refs/heads/main "$H/mal2.txt" "$X" "$YA2"
lineas "$H/sinx.txt" "2026-12-22T12:00:00Z $YA2 APROBABLE"
manual "red: fallo cerrado, sin dictamen sobre X en el historial" no refs/heads/main "$H/sinx.txt" "$X" "$YA2"
if out=$(bash "$CH" -C "$R" --main refs/heads/main "$X" "$YA2" 2>&1); then echo "FALLO  manual red: sin --dictamenes → HEREDA ($out)"; fallos=1
else echo "OK     manual red: fallo cerrado, sin --dictamenes → no ($out)"; fi
manual "red: fallo cerrado, SHA abreviado" no refs/heads/main "$H/x.txt" "${X:0:7}" "$YA2"
manual "red: fallo cerrado, main inexistente" no refs/heads/no-existe "$H/x.txt" "$X" "$YA2"
manual "red: fallo cerrado, Y inexistente" no refs/heads/main "$H/x.txt" "$X" 0123456789012345678901234567890123456789
manual "red: fallo cerrado, sin Y" no refs/heads/main "$H/x.txt" "$X"
# Controles positivos.
manual "red: control positivo, merges automáticos limpios de main" si refs/heads/main "$H/x.txt" "$X" "$YA2"
lineas "$H/p.txt" "2026-12-22T09:00:00Z $Z NO APROBABLE" "2026-12-22T10:00:00Z $X APROBABLE" "2026-12-22T12:00:00Z $YA2 APROBABLE"
manual "red: control positivo, rechazo anterior en el tiempo sobre Z y Codex APROBABLE sobre Y" si refs/heads/main "$H/p.txt" "$X" "$YA2"
lineas "$H/xrk.txt" "2026-12-22T10:00:00Z $XR APROBABLE"
manual "red: control positivo, bloques repetidos sin mover" si refs/heads/main-r "$H/xrk.txt" "$XR" "$YK"

if [ "$fallos" -ne 0 ]; then echo "Herencia del dictamen: HAY FALLOS"; exit 1; fi
echo "Herencia del dictamen: todas las pruebas en verde"
