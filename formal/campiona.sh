#!/usr/bin/env bash
# Produce i campioni per il confronto tra il modello e il simulatore (scenari/conformita.test.ts).
# Per ogni scenario TLC visita tutti gli stati (senza controllare le proprieta') e ne stampa circa uno ogni
# "passo"; ogni stato stampato porta gli eventi e lo stato calcolato dal modello.
#
#     ./campiona.sh                 circa 250 stati per scenario, in tracce/   (quelli tenuti nel repository)
#     ./campiona.sh 25 /tmp/tanti   venticinque volte di piu', in un'altra cartella; poi:
#                                   cd ../simulator && TRACCE=/tmp/tanti npx vitest run --config ../formal/scenari/vitest.config.mjs conformita
set -euo pipefail
cd "$(dirname "$0")"
MOLT="${1:-1}"
DEST="${2:-tracce}"
mkdir -p "$DEST"
# scenario : numero di eventi : uno stato ogni N
for RIGA in S1_onesti:7:360 S2_membro_malevolo:6:2100 S3_ladro_membro:6:580 S4_ladro_proprietario:6:3600 \
            S5_posti_vuoti:6:1400 S6_lacune:6:2900 S7_terzo_e_posto_vuoto:7:3200; do
  IFS=: read -r S EV OGNI <<< "$RIGA"
  OGNI=$(( OGNI / MOLT )); [ "$OGNI" -ge 1 ] || OGNI=1
  sed -E "s/MaxEv = .*/MaxEv = $EV/; s/Checks = .*/Checks = {}/; s/SampleRate = .*/SampleRate = $OGNI/; s/^INVARIANT Ok/INVARIANT Esporta/" \
      "$S.cfg" > "$S._campione.cfg"
  # si tolgono le righe iniziali di TLC che riportano percorsi e dettagli della macchina: non servono al confronto
  ./esegui.sh "$S._campione" | grep -v '^Parsing file \|^Running \|^Semantic processing \|^Linting of ' \
    | gzip -9 > "$DEST/$S.txt.gz" || true
  rm -f "$S._campione.cfg"
  echo "$S: $(zcat "$DEST/$S.txt.gz" | grep -c '"CONF"') stati campionati"
done
