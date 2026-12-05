#!/usr/bin/env bash
# Esegue tutte le configurazioni, una dopo l'altra, e confronta l'esito di ciascuna con quello atteso
# (scritto nelle prime righe di ogni file .cfg: "Atteso: nessuna violazione" oppure "Atteso: VIOLAZIONE").
#
#     ./serie.sh                 tutte le configurazioni
#     ./serie.sh S4 S8           solo quelle il cui nome comincia con S4 o con S8
#
# Le uscite complete di TLC vanno in /tmp/serie-saggia (o nella cartella indicata da SERIE_OUT);
# per leggere una traccia:  python3 leggi_traccia.py /tmp/serie-saggia/S4_ladro_proprietario.txt
set -uo pipefail
cd "$(dirname "$0")"
OUT="${SERIE_OUT:-/tmp/serie-saggia}"
mkdir -p "$OUT"
ESITO=0
for F in *.cfg; do
  C="${F%.cfg}"
  case "$C" in *._campione|*._controprova) continue ;; esac
  if [ $# -gt 0 ]; then
    SCELTA=0
    for P in "$@"; do case "$C" in "$P"*) SCELTA=1 ;; esac; done
    [ "$SCELTA" = 1 ] || continue
  fi
  if grep -q 'Atteso: VIOLAZIONE' "$F"; then ATTESO=12; else ATTESO=0; fi
  INIZIO=$(date +%s)
  ./esegui.sh "$C" > "$OUT/$C.txt" 2>&1
  RC=$?
  SECONDI=$(( $(date +%s) - INIZIO ))
  STATI=$(grep -o '[0-9]* distinct states found' "$OUT/$C.txt" | tail -1 | grep -o '^[0-9]*')
  case "$RC" in
    0) COSA="nessuna violazione" ;;
    12) COSA=$(grep -o 'P[0-9a-z ]*: [^"]*\|LV: [^"]*' "$OUT/$C.txt" | head -1)
        [ -n "$COSA" ] || COSA=$(grep -o 'Invariant [A-Za-z0-9_]* is violated' "$OUT/$C.txt" | head -1)
        COSA="violazione: $COSA" ;;
    *) COSA="ERRORE di TLC (codice $RC)" ;;
  esac
  if [ "$RC" = "$ATTESO" ]; then GIUDIZIO="come atteso"; else GIUDIZIO="DIVERSO DAL PREVISTO"; ESITO=1; fi
  printf '%-44s %-22s %10s stati %5s s   %s\n' "$C" "$GIUDIZIO" "${STATI:-?}" "$SECONDI" "$COSA"
done
exit $ESITO
