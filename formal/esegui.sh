#!/usr/bin/env bash
# Esegue TLC su una configurazione di questa cartella:
#     ./esegui.sh S1_onesti                      (usa S1_onesti.tla e S1_onesti.cfg)
#     ./esegui.sh S2_membro_malevolo.sette       (usa S2_membro_malevolo.tla e S2_membro_malevolo.sette.cfg)
# Dopo il nome si possono aggiungere altre opzioni di TLC.
# Serve Java (11 o successivo) e tla2tools.jar: lo si scarica da
#     https://github.com/tlaplus/tlaplus/releases      (file tla2tools.jar)
# e lo si mette in questa cartella, oppure si indica il percorso nella variabile TLA_JAR.
# Altre variabili: TLC_HEAP (memoria, predefinito 6g), TLC_WORKERS (predefinito: tutti i processori),
# TLC_META (cartella di lavoro di TLC, predefinito /tmp/tlc-saggia).
set -euo pipefail
cd "$(dirname "$0")"
JAR="${TLA_JAR:-tla2tools.jar}"
[ -f "$JAR" ] || { echo "Manca tla2tools.jar: vedi le istruzioni in README.md"; exit 2; }
[ $# -ge 1 ] || { echo "uso: ./esegui.sh NOME_CONFIGURAZIONE [opzioni di TLC]"; ls *.cfg | sed 's/\.cfg$//; s/^/   /'; exit 2; }
C="${1%.cfg}"; shift
M="${C%%.*}"
exec java -XX:+UseParallelGC -Xmx"${TLC_HEAP:-6g}" -cp "$JAR" tlc2.TLC -workers "${TLC_WORKERS:-auto}" \
  -metadir "${TLC_META:-/tmp/tlc-saggia}/$C" -noGenerateSpecTE -config "$C.cfg" "$@" "$M.tla"
