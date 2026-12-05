#!/usr/bin/env bash
# Controprova: i controlli sanno davvero accorgersi di un errore?
# Si toglie apposta una regola dal modello (costante Guasto) e si guarda se TLC trova la violazione attesa.
# Se una riga dice "NON TROVATA", quel controllo non sta controllando niente.
#
#     ./controprova.sh
set -uo pipefail
cd "$(dirname "$0")"
ESITO=0
# regola tolta | configurazione di partenza | eventi | messaggio atteso | che cosa vuol dire
while IFS='|' read -r GUASTO CFG EV ATTESO SPIEGA; do
  M="${CFG%%.*}"
  sed -E "s/Guasto = .*/Guasto = \"$GUASTO\"/; s/MaxEv = .*/MaxEv = $EV/" "$CFG.cfg" > "$M._controprova.cfg"
  ./esegui.sh "$M._controprova" > "/tmp/controprova-$GUASTO.txt" 2>&1
  rm -f "$M._controprova.cfg"
  if grep -qF "$ATTESO" "/tmp/controprova-$GUASTO.txt"; then echo "trovata      $GUASTO: $SPIEGA"
  else echo "NON TROVATA  $GUASTO: $SPIEGA (vedi /tmp/controprova-$GUASTO.txt)"; ESITO=1; fi
done <<'TABELLA'
consenso|S2_membro_malevolo|6|un pagamento conta senza il consenso di chi lo riceve|un pagamento conta anche senza la conferma di chi riceve
rimosso|S2_membro_malevolo|6|stato rimosso o bloccato ha cambiato i conti|le voci di chi e' stato rimosso non vanno piu' in sospeso
blocco|S3_ladro_membro|6|un atto del ladro ha effetto dopo il blocco|le voci di un telefono bloccato non vanno piu' in sospeso
uscita|S1_onesti|6|un Leave ha cambiato voci|l'uscita chiude tutta la permanenza, non solo "da quel momento"
annullo|S5_posti_vuoti.sette|7|annullato da chi non c|chi subentra su un posto puo' annullare i pagamenti di chi c'era prima
TABELLA
exit $ESITO
