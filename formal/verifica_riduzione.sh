#!/usr/bin/env bash
# La riduzione (POR nel modello) fa perdere qualche stato? Controllo pratico, su casi piccoli:
# TLC visita tutti gli stati una volta con la riduzione e una volta senza, e li stampa; poi si confrontano
# i due insiemi a meno del numero d'ordine degli eventi. Devono coincidere.
#
#     ./verifica_riduzione.sh              (qualche minuto; i file di lavoro vanno in /tmp/riduzione)
set -euo pipefail
cd "$(dirname "$0")"
W="${1:-/tmp/riduzione}"; mkdir -p "$W"
ESITO=0
# configurazione : numero di eventi
for RIGA in S1_onesti:6 S1_onesti.sei_telefoni:6 S3_ladro_membro:6 S4_ladro_proprietario:5; do
  IFS=: read -r C EV <<< "$RIGA"
  M="${C%%.*}"
  for R in TRUE FALSE; do
    sed -E "s/MaxEv = .*/MaxEv = $EV/; s/Checks = .*/Checks = {}/; s/SampleRate = .*/SampleRate = 1/; s/Riduzione = .*/Riduzione = $R/; s/^INVARIANT Ok/INVARIANT Esporta/" \
        "$C.cfg" > "$M._campione.cfg"
    ./esegui.sh "$M._campione" > "$W/$C.$R.txt" || true
    rm -f "$M._campione.cfg"
  done
  echo "== $C, $EV eventi"
  python3 verifica_riduzione.py "$W/$C.TRUE.txt" "$W/$C.FALSE.txt" || ESITO=1
done
exit $ESITO
