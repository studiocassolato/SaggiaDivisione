#!/usr/bin/env bash
# Rilancia tutti i modelli in tutte le varianti e confronta gli esiti con quelli attesi.
#
#   ./verifica.sh            tutti i modelli
#   ./verifica.sh 02         solo i file che cominciano per "02"
#
# Serve tamarin-prover 1.12 (con maude) nel PATH. Gli esiti attesi sono in attesi.txt; i
# riepiloghi finiscono in risultati/. Lo script esce con 0 solo se ogni esito coincide.
# Variabili: TEMPO (secondi per variante, 900), USCITE (cartella per le uscite complete di
# Tamarin, con le tracce degli attacchi; per default una cartella temporanea).

set -u
cd "$(dirname "$0")"

[ -d "$HOME/.nix-profile/bin" ] && PATH="$HOME/.nix-profile/bin:$PATH"
export PATH LANG=C.UTF-8 LC_ALL=C.UTF-8      # senza UTF-8 Tamarin si ferma stampando i simboli

command -v tamarin-prover >/dev/null || { echo "tamarin-prover non trovato nel PATH" >&2; exit 2; }

TEMPO="${TEMPO:-900}"
USCITE="${USCITE:-$(mktemp -d)}"
SOLO="${1:-}"
mkdir -p risultati "$USCITE"

# Le varianti di ogni modello: una per riga, opzioni separate da spazi; "base" = nessuna opzione.
varianti() {
  case "$1" in
    01_*) printf '%s\n' base SENZA_LEGAME_RELAY FIRMA_OPACA SENZA_PREFISSI ;;
    02_*) printf '%s\n' base SENZA_FURTI PRECALCOLO COMPLEANNO INVITO_AUTENTICO RELAY_ONESTO \
            "RELAY_ONESTO PRECALCOLO" \
            FIX_DUE_SENSI \
            FIX_CODICE "FIX_CODICE PRECALCOLO" "FIX_CODICE COMPLEANNO" \
            "FIX_CODICE COMPLEANNO INVITO_AUTENTICO" \
            FIX_RICHIESTA "FIX_RICHIESTA PRECALCOLO" "FIX_RICHIESTA COMPLEANNO" \
            "FIX_RICHIESTA FIX_DUE_SENSI" \
            "FIX_RICHIESTA FIX_CODICE" "FIX_RICHIESTA FIX_CODICE PRECALCOLO" \
            "FIX_RICHIESTA FIX_CODICE COMPLEANNO" \
            "FIX_RICHIESTA FIX_CODICE COMPLEANNO SENZA_FURTI" \
            "FIX_RICHIESTA FIX_CODICE COMPLEANNO INVITO_AUTENTICO" ;;
    03_*) printf '%s\n' base AIUTO_ANCHE_IN_ATTESA BLOCCHI_CON_GLI_EVENTI ;;
    04_*) printf '%s\n' base SENZA_FURTI PRECALCOLO "QR_ANDATA PRECALCOLO" QR_RITORNO \
            "QR_ANDATA QR_RITORNO PRECALCOLO" \
            FIX_CODICE_DOPO "FIX_CODICE_DOPO PRECALCOLO" FIX_POP "FIX_POP PRECALCOLO" ;;
  esac
}

ottenuti="$USCITE/ottenuti.txt"; : > "$ottenuti"
riepilogo="risultati/riepilogo.txt"
{
  echo "SaggiaDivisione - verifica formale"
  echo "$(tamarin-prover --version 2>&1 | grep -o 'tamarin-prover [0-9][0-9.]*' | head -1), maude $(maude --version 2>/dev/null | head -1)"
  echo
} > "$riepilogo"

for file in 0*.spthy; do
  case "$file" in "$SOLO"*) ;; *) continue ;; esac
  modello="${file%.spthy}"
  while IFS= read -r variante; do
    opzioni=""; [ "$variante" != base ] && for v in $variante; do opzioni="$opzioni -D$v"; done
    nome="${modello}__$(echo "$variante" | tr ' ' '+')"
    inizio=$(date +%s)
    # shellcheck disable=SC2086
    timeout "$TEMPO" tamarin-prover --prove $opzioni "$file" > "$USCITE/$nome.txt" 2> "$USCITE/$nome.err"
    codice=$?
    durata=$(( $(date +%s) - inizio ))
    {
      echo "== $modello  [$variante]  (${durata}s)"
      if [ $codice -ne 0 ]; then echo "   NON TERMINATO (codice $codice)"; fi
      if grep -q "wellformedness check failed" "$USCITE/$nome.txt"; then echo "   AVVISO: controlli di forma falliti"; fi
      sed -n '/^summary of summaries/,$p' "$USCITE/$nome.txt" \
        | sed -n -E 's/^  ([A-Za-z0-9_]+) \((all-traces|exists-trace)\): (verified|falsified).*\(([0-9]+) steps\).*/\1 \2 \3 \4/p' \
        | while read -r lemma tipo esito passi; do
            printf '   %-74s %-12s %-9s %s passi\n' "$lemma" "$tipo" "$esito" "$passi"
            echo "$modello|$variante|$lemma|$esito" >> "$ottenuti"
          done
      echo
    } | tee -a "$riepilogo"
  done < <(varianti "$file")
done

# Confronto con gli esiti attesi (solo per i modelli lanciati).
attesi_filtrati="$USCITE/attesi.txt"
grep -v '^#' attesi.txt | grep -v '^$' | grep "^${SOLO}" | sort > "$attesi_filtrati"
sort -o "$ottenuti" "$ottenuti"
if diff "$attesi_filtrati" "$ottenuti" > "$USCITE/differenze.txt"; then
  echo "ESITO: tutti i $(wc -l < "$ottenuti") esiti coincidono con quelli attesi." | tee -a "$riepilogo"
  esito=0
else
  { echo "ESITO: ci sono differenze ('<' atteso, '>' ottenuto):"; cat "$USCITE/differenze.txt"; } | tee -a "$riepilogo"
  esito=1
fi
echo "Uscite complete di Tamarin (con le tracce): $USCITE"
exit $esito
