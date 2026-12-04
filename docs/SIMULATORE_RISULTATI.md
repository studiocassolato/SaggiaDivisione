# Simulatore: cosa è stato costruito e cosa ha trovato

**Data:** 4 dicembre 2026 · **Protocollo provato:** bozza 0.5 · **Codice:** [simulator/](../simulator/)

Questo documento è scritto senza gergo. I dettagli tecnici sono nei test citati.

## 1. In due parole

- Le regole del protocollo ora esistono come **programma** (TypeScript), non solo come testo.
- Un simulatore finge un gruppo (persone, telefoni, le 24 parole, un ladro) e lo fa "giocare" a caso.
- **43 dei 64 scenari** del catalogo sono diventati test fissi e passano tutti. Gli altri 21 riguardano il trasporto (relay, consegne, inviti) e sono ancora da fare.
- In **40.000 partite a caso** con la regola attuale si rompe **una sola regola d'oro**, sempre la stessa: è un **difetto serio nel registro del proprietario** (R1). Nei giri di revisione su carta non era stato visto.
- Per R1 c'è una **correzione proposta**, già provata: altre 40.000 partite senza che si rompa nulla. **Non è ancora stata scritta nel protocollo**: è una scelta da confermare (§3).
- Scrivere il programma ha anche fatto emergere **un buco minore** (R2) e **14 punti in cui il testo non dice cosa fare** (§5).

## 2. Cosa controlla il simulatore

Alla fine di ogni partita verifica otto "regole d'oro":

| # | Regola d'oro | Esito con le regole 0.5 |
|---|---|---|
| 1 | Stessi eventi, in qualunque ordine arrivino, danno lo stesso stato | regge |
| 2 | I conti tornano: la somma dei saldi è zero, anche sul singolo telefono che ha visto solo una parte | regge |
| 3 | Niente sparisce: ogni evento ha uno stato, nessuno si perde | regge |
| 4 | Solo le 24 parole aggiungono dispositivi | regge |
| 5 | Chi cita non paga: bloccare un telefono non rovina le voci degli altri | regge |
| 6 | Dopo il blocco, niente di ciò che ha scritto il ladro produce effetti | regge |
| 7 | Dopo il blocco, le decisioni oneste del proprietario restano in vigore | **si rompe (R1)** |
| 8 | Tutto ciò che è "in sospeso" si può sbloccare con le conferme giuste | regge |

"Regge" significa: nessuna violazione in 20.000 partite oneste e 20.000 con ladri. Non è una dimostrazione; è molto più di una lettura.

## 3. R1 — Il ladro può far saltare decisioni oneste, e il blocco non le rimette a posto (grave)

### Cosa succede, con un esempio

Il registro del proprietario è una fila di decisioni: "aggiungo Bruno", "aggiungo Carla", e così via. Ogni decisione dice a quale decisione precedente si attacca.

1. Ad Anna, la proprietaria, rubano un telefono.
2. Il ladro scrive una decisione sua e la attacca **all'inizio** della fila, come alternativa a "aggiungo Bruno". Sceglie apposta un identificativo che gli fa vincere lo spareggio. Risultato: "aggiungo Bruno" e "aggiungo Carla" diventano nulle. Fin qui è il limite già dichiarato: finché non è bloccato, un telefono rubato del proprietario fa danni.
3. Anna se ne accorge e, dall'altro telefono, rifà una cosa qualunque, per esempio riammette Bruno. Il suo telefono, correttamente, attacca la nuova decisione **in fondo alla fila che in quel momento vale**, cioè dopo quella del ladro.
4. Anna blocca il telefono rubato, indicando bene da quando non fidarsi. La decisione del ladro diventa "trasparente", come se non ci fosse.

Qui arriva il difetto. Tolta di mezzo la decisione del ladro, quella rifatta da Anna al punto 3 si ritrova attaccata all'inizio della fila, **accanto** alla vecchia "aggiungo Bruno". Per le regole sono due alternative, e ne passa una sola, scelta dall'identificativo più basso: praticamente a caso.

- Se vince la nuova: **tutte le decisioni originali restano nulle**. Carla non è più nel gruppo senza che nessuno l'abbia tolta, e le sue spese finiscono in sospeso.
- Se vince la vecchia: è nulla la decisione rifatta, e chi nel frattempo ci si era appoggiato finisce in sospeso.

Il protocollo oggi promette il contrario: che il blocco "lascia in vigore tutto ciò che gli onesti hanno scritto" (C3). **Quella frase è falsa.**

### Quanto è grave

- Non si perdono dati e non si creano soldi finti: le voci finiscono "in sospeso", visibili, e si sbloccano una per una.
- Ma il gruppo può ritrovarsi **senza membri dopo aver fatto tutto giusto**, e rimediare significa rifare a mano ogni ammissione e confermare a mano ogni voce.
- Serve il furto di un telefono del proprietario, quindi non è un attacco che può fare chiunque.

### Come è stato trovato

Prima ragionando mentre scrivevo il programma, poi dal simulatore da solo: partita numero 4.581, che il programma ha ridotto a 12 mosse. Test: `simulator/test/trovati.test.ts` (tre test con la regola attuale, tre con la correzione).

### Correzione proposta: "chi sapeva viene dopo"

Oggi due decisioni attaccate allo stesso punto sono sempre trattate come rivali. La proposta: **prima di spareggiare, si guarda chi sapeva di chi.** Se la decisione B è stata scritta da un telefono che aveva già visto la decisione A, B non è una rivale di A: viene semplicemente dopo. Lo spareggio per identificativo resta solo tra decisioni scritte davvero in contemporanea, senza sapere l'una dell'altra.

Nell'esempio: la decisione rifatta da Anna conosceva "aggiungo Bruno" e "aggiungo Carla", quindi dopo il blocco si accoda in fondo, e tutto torna com'era.

**Dà più potere al ladro?** No. Prima del blocco il ladro può già vincere lo spareggio quando vuole (limite dichiarato). Se dichiara di conoscere la decisione onesta, la sua finisce in coda come una normale aggiunta; se non lo dichiara, è la situazione di oggi. Dopo il blocco le sue decisioni sono trasparenti in entrambi i casi.

**È stata provata?** Sì: 20.000 partite oneste e 20.000 con ladri, tutte e otto le regole d'oro rispettate. Si prova con `FUZZ_C3=knowledge npm run fuzz`.

**Perché non l'ho già scritta nel protocollo.** Cambia la regola C3, che è la parte che ha ceduto più volte nelle revisioni su carta. Ora c'è il simulatore a sorvegliarla, e la correzione regge, ma è una regola nuova e va attaccata prima di essere adottata. In questa PR il protocollo è cambiato solo dove dichiarava il falso: la frase di C3 è corretta e il limite è scritto nel §18. La regola nuova è nel codice come variante sperimentale, spenta.

**La mia scelta, dichiarata:** adottare la correzione nella 0.6 dopo un giro di attacco mirato su questa sola regola, con il simulatore come giudice.

## 4. R2 — Manca il modo di dire "di questo telefono non accetto niente" (medio)

Quando si blocca un telefono si può indicare "fidatevi fino a qui" (la frontiera). Se non la si indica, il blocco vale lo stesso e si può aggiungerla dopo.

Il problema: **"non l'ho ancora indicata" e "non c'è niente da accettare" si scrivono allo stesso modo.** Due conseguenze:

1. Il protocollo dice al proprietario di non toccare il registro finché a un blocco manca la frontiera. Ma se il telefono bloccato in quel gruppo non aveva mai scritto nulla, una frontiera non si può indicare, e l'attesa non finisce mai.
2. Se il proprietario scrive comunque nel registro e poi aggiunge la frontiera, le decisioni del telefono bloccato tornano in vigore e si scontrano con quelle nuove. È la prima partita rotta dal simulatore (7 mosse). Nasceva da un mio errore nel programmare il comportamento del telefono onesto, ma ha mostrato che la regola esiste solo come raccomandazione al client, e che un client distratto fa danni.

**Proposta:** permettere una frontiera che significa esplicitamente "nessun evento", per esempio indicando l'evento di creazione del gruppo. Piccola e senza effetti collaterali noti. La correzione di R1 dovrebbe togliere anche lo scontro del punto 2, ma questo non è stato verificato.

## 5. Punti in cui il testo non dice cosa fare

Per scrivere il programma ho dovuto decidere. Ogni scelta va confermata o corretta nel testo, altrimenti due programmatori diversi farebbero due app che non vanno d'accordo.

| # | Punto vago | Scelta fatta nel simulatore |
|---|---|---|
| D1 | Un evento firmato con le 24 parole porta solo l'impronta dell'utente; per verificarlo serve la chiave pubblica, che il formato non prevede | L'evento porta anche la chiave pubblica |
| D2 | Un evento qualunque deve indicare un punto del registro. Se indica un evento che non è del registro? | Scartato |
| D3 | I tipi di evento ammessi valgono "nel punto del registro indicato" o "in tutto il registro"? Il testo dice entrambe le cose (C6) | In tutto il registro (l'unione) |
| D4 | "Un'ammissione verso l'autore nel suo passato": vale anche una finta, firmata da chi non è il proprietario? | Sì per questo controllo; poi la voce va comunque in sospeso |
| D5 | Voce di chi non risulta membro nel punto indicato: è il motivo (b) o il motivo (c)? | (b) se era stato membro prima, altrimenti (c). Gli effetti sono identici |
| D6 | Quali eventi fanno da "testimone"? | Contenuti, conferme e Join firmati da un telefono. Non le uscite, non il registro, non gli eventi firmati con le 24 parole |
| D7 | Conferma di un pagamento la cui registrazione è in sospeso: K5 dice "non applicata", §9.2 dice che i collegamenti valgono sempre | La conferma e il collegamento valgono; la registrazione in sospeso continua a non contare |
| D8 | Numero di sequenza sbagliato: evento "invalido" (resta e si può citare) o "scartato"? | Scartato |
| D9 | L'evento di creazione del gruppo fa parte della catena numerata del telefono? | No: il primo evento dopo ha numero 0 |
| D10 | "Ogni versione porta il contenuto completo": anche l'eliminazione di una spesa? | No, è vuota |
| D11 | Una conferma (Accept) può avere più bersagli? | Uno solo |
| D12 | La regola speciale dei posti "senza app" vale anche per un posto creato già con un titolare? | No |
| D13 | Si può ricollegare (Rebind) un posto vuoto? E verso chi lo occupa già? | Sì; no (senza effetto) |
| D14 | Un evento con una versione sconosciuta non si sa leggere: come si fa a tenerlo "in attesa" e sapere cosa cita? | Resta in attesa lui e chi lo cita |

Nessuna di queste scelte ha rotto una regola d'oro. D1, D3 e D7 sono le più importanti da fissare.

## 6. Cosa non è coperto

- **Trasporto**: relay vero, buste cifrate, checkpoint, "consegnato a", liste d'accesso, inviti, manifest, cambio di relay. 21 scenari, elencati in `simulator/test/da-fare.test.ts`. Nel simulatore la rete è "copiare eventi da un telefono all'altro, anche in parte e in disordine".
- **Crash del telefono e ripristini** (I9).
- **Crittografia**: finta e ripetibile, per provare le regole e non la matematica.
- **Formato dei byte**: JSON ordinato al posto del CBOR.
- **Tutte le storie piccole**: il §17 le chiede; per ora c'è una storia di 7 eventi provata in tutti i 5.040 ordini di arrivo.
- La regola d'oro "si rientra sempre con le 24 parole" è provata solo in uno scenario, non a caso.
- Gli scenari T03 e T60 sono coperti solo in parte.

## 7. Prossimi passi proposti

1. Decidere su R1 (correzione "chi sapeva viene dopo") e R2 (frontiera "nessun evento"), e fissare i 14 punti vaghi: diventa la 0.6.
2. Aggiungere al simulatore il relay finto con le sue regole (liste d'accesso, checkpoint, stati di consegna) e coprire i 21 scenari mancanti.
3. Solo dopo: formato dei dati e API, costruiti sullo stesso nucleo.
