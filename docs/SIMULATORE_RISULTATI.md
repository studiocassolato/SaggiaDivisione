# Simulatore: cosa è stato costruito, cosa ha trovato, cosa è cambiato

**Data:** 4 dicembre 2026 · **Protocollo:** trovato sulla bozza 0.5, corretto nella bozza 0.6 · **Codice:** [simulator/](../simulator/)

Questo documento è scritto senza gergo. I dettagli tecnici sono nei test citati.

## 1. In due parole

- Le regole del protocollo ora esistono come **programma** (TypeScript), non solo come testo.
- Un simulatore finge un gruppo (persone, telefoni, le 24 parole, un ladro) e lo fa "giocare" a caso, poi controlla nove "regole d'oro".
- **43 dei 64 scenari** del catalogo sono test fissi e passano tutti. Gli altri 21 riguardano il trasporto (relay, consegne, inviti) e sono ancora da fare.
- Sulla bozza 0.5 il simulatore ha trovato **un difetto serio nel registro del proprietario** (R1): dopo il furto e il blocco di un telefono, il gruppo poteva ritrovarsi senza membri. Otto giri di revisione su carta non l'avevano visto.
- La correzione è stata scritta e poi **attaccata apposta** da due revisori automatici con il simulatore come giudice. L'attacco ha trovato altri difetti, più sottili: una spesa o una rimozione onesta che, dopo il blocco, finiva sulla persona sbagliata (§4).
- **Tutto questo è corretto nella bozza 0.6**, e con le regole finali **40.000 partite a caso (20.000 oneste e 20.000 con ladri) non rompono nessuna regola d'oro**.
- Limite dichiarato: le due ultime correzioni (§4) sono state provate a caso ma **non attaccate di nuovo**.

## 2. Cosa controlla il simulatore

Alla fine di ogni partita verifica nove "regole d'oro":

| # | Regola d'oro | Con le regole 0.5 | Con le regole 0.6 |
|---|---|---|---|
| 1 | Stessi eventi, in qualunque ordine arrivino, danno lo stesso stato | regge | regge |
| 2 | I conti tornano: la somma dei saldi è zero, anche sul singolo telefono che ha visto solo una parte | regge | regge |
| 3 | Niente sparisce: ogni evento ha uno stato, nessuno si perde | regge | regge |
| 4 | Solo le 24 parole aggiungono dispositivi | regge | regge |
| 5 | Chi cita non paga: bloccare un telefono non rovina le voci degli altri | regge | regge |
| 6 | Dopo il blocco, niente di ciò che ha scritto il ladro produce effetti | regge | regge |
| 7 | Dopo il blocco, le decisioni oneste del proprietario restano in vigore | **si rompeva (R1)** | regge |
| 8 | Tutto ciò che è "in sospeso" si può sbloccare con le conferme giuste | regge | regge |
| 9 | Chi è stato ammesso con una decisione ancora valida non finisce in sospeso come "non membro" | non c'era | regge |

"Regge" significa: nessuna violazione in 20.000 partite oneste e 20.000 con ladri. **Non è una dimostrazione**; è molto più di una lettura.

Le regole d'oro non vedevano i difetti del §4: lì i conti tornavano, nessuna regola si rompeva, ma i soldi finivano alla persona sbagliata. Li ha trovati un attaccante che cercava apposta "cose che un utente onesto troverebbe sbagliate". Ora sono scenari fissi.

## 3. R1: il ladro faceva saltare decisioni oneste, e il blocco non le rimetteva a posto

### Cosa succedeva, con un esempio

Il registro del proprietario è una fila di decisioni: "aggiungo Bruno", "aggiungo Carla", e così via. Ogni decisione dice a quale decisione precedente si attacca.

1. Ad Anna, la proprietaria, rubano un telefono.
2. Il ladro scrive una decisione sua e la attacca **all'inizio** della fila, come alternativa a "aggiungo Bruno". Sceglie apposta un identificativo che gli fa vincere lo spareggio. Risultato: "aggiungo Bruno" e "aggiungo Carla" diventano nulle. Fin qui è il limite già dichiarato: finché non è bloccato, un telefono rubato del proprietario fa danni.
3. Anna se ne accorge e, dall'altro telefono, rifà una cosa qualunque, per esempio riammette Bruno. Il suo telefono, correttamente, attacca la nuova decisione **in fondo alla fila che in quel momento vale**, cioè dopo quella del ladro.
4. Anna blocca il telefono rubato, indicando bene da quando non fidarsi. La decisione del ladro diventa "trasparente", come se non ci fosse.

Qui c'era il difetto. Tolta di mezzo la decisione del ladro, quella rifatta da Anna al punto 3 si ritrovava attaccata all'inizio della fila, **accanto** alla vecchia "aggiungo Bruno". Per le regole 0.5 erano due alternative, e ne passava una sola, scelta dall'identificativo più basso: praticamente a caso.

- Se vinceva la nuova: **tutte le decisioni originali restavano nulle**. Carla non era più nel gruppo senza che nessuno l'avesse tolta.
- Se vinceva la vecchia: era nulla la decisione rifatta, e chi nel frattempo ci si era appoggiato finiva in sospeso.

Il simulatore l'ha trovato da solo alla partita numero 4.581, ridotta dal programma a 12 mosse. Test: `simulator/test/trovati.test.ts`.

### La correzione: "chi sapeva viene dopo"

Prima due decisioni attaccate allo stesso punto erano sempre rivali. Ora, **prima di spareggiare, si guarda chi sapeva di chi.** Se la decisione B è stata scritta da un telefono che aveva già visto la decisione A, B non è una rivale di A: viene semplicemente dopo. Lo spareggio resta solo tra decisioni scritte davvero in contemporanea, senza sapere l'una dell'altra.

Nell'esempio: la decisione rifatta da Anna conosceva "aggiungo Bruno" e "aggiungo Carla", quindi dopo il blocco si accoda in fondo, e nessuna diventa nulla.

**Dà più potere al ladro?** No. Prima del blocco il ladro può già vincere lo spareggio quando vuole (limite dichiarato). Se dichiara di conoscere la decisione onesta, la sua finisce in coda come una normale aggiunta; se non lo dichiara, è la situazione di prima. Dopo il blocco le sue decisioni sono trasparenti in entrambi i casi.

## 4. Il giro di attacco sulla correzione

Come deciso, la regola nuova non è entrata nel protocollo senza prima provare a romperla. Due revisori automatici l'hanno attaccata da due lati, scrivendo scenari veri nel simulatore.

### 4.1. Attacco alla regola in sé

| Trovato | Cosa succedeva | Esito |
|---|---|---|
| Ancora avvelenata | Una spesa onesta scritta "sopra" una decisione del ladro, dopo il blocco, veniva giudicata in un punto vecchio del registro scelto dal ladro, e finiva in sospeso senza motivo | **Corretto**: vale l'ultima decisione valida che l'autore conosceva (C7) |
| Le 24 parole "smemorate" | Una decisione firmata con le 24 parole poteva dichiarare di conoscere solo 16 cose; un ladro che inonda il gruppo di eventi faceva sì che non "conoscesse" le decisioni originali, e R1 tornava | **Corretto**: prima di firmare con le 24 parole il telefono pubblica ciò che serve perché la decisione conosca tutto (E6) |
| Annullo contro secondo blocco | Caso non definito: una decisione annullata a mano e poi "coperta" da un blocco successivo | **Corretto**: l'annullo vale per sempre (C2) |
| Effetto che cambia in silenzio | Dopo il blocco una decisione onesta può restare al suo posto ma non fare più ciò che faceva | **Dichiarato**: l'app mostra al proprietario le sue decisioni rimaste senza effetto |
| Spareggio tra due telefoni onesti | Due telefoni dello stesso proprietario che decidono insieme senza rete: uno perde e va rifatto | **Limite già dichiarato**, invariato |

Test: `simulator/test/attacco-regola.test.ts` (19 test).

### 4.2. Attacco alle conseguenze: soldi e membri

Qui è uscita la cosa più importante. La radice era una sola: **una decisione o una spesa nomina un "posto", ma chi la scrive pensa a una persona.** Se il ladro cambia chi sta su un posto, gli onesti scrivono guardando il mondo del ladro; quando il blocco rimette i posti veri, ciò che hanno scritto viene riletto su posti diversi. Succedeva già nella 0.5, la regola nuova lo rendeva solo più frequente.

**Esempio 1: i soldi alla persona sbagliata.** Il ladro scambia i posti di Bruno e Carla. Sullo schermo il gruppo sembra uguale. Bruno paga una cena da 900 € e l'app scrive "ha pagato il posto 3", che in quel momento è il suo. Anna blocca il telefono rubato: i posti tornano quelli veri, e il posto 3 è di nuovo di Carla. La cena restava valida, ma ora diceva che aveva pagato Carla: Bruno, che aveva pagato 900 €, risultava in debito di 300, e Carla in credito di 600. Nessun avviso.

**Esempio 2: la rimozione che colpisce l'innocente.** Il ladro mette uno sconosciuto, Sam, al posto di Bruno. Anna toglie "chi sta sul posto 2", cioè Sam, e poi blocca il telefono rubato. Il blocco rimette Bruno sul posto 2, e la rimozione di Anna, che è ancora lì, toglieva Bruno. Capitava anche **senza nessun ladro**: telefono perso, decisioni rifatte, poi riconosciute quelle del telefono perso.

**Esempio 3: il pagamento mai confermato che conta da solo.** Una spesa nominava un posto che dopo il blocco non esisteva più. Il rimedio previsto era "il proprietario crea quel posto". Ma un posto creato così, senza titolare, è come quello di una persona senza app: i pagamenti verso di lui contano appena registrati. Un "ti ho già restituito 900 €" che nessuno aveva mai confermato cominciava a contare.

### Le due correzioni

1. **Le decisioni dicono "chi", non solo "quale posto".** Una rimozione ora dice "tolgo Sam dal posto 2". Se sul posto 2 c'è un altro, non fa nulla, e il proprietario la vede come "senza effetto". Lo stesso per il ricollegamento di un posto.
2. **Spese e pagamenti ricordano chi sedeva sui posti.** La cena di Bruno ora dice "ha pagato il posto 3, **dove c'ero io**". Dopo il blocco non è più vero: la spesa esce dai conti con l'avviso "i posti sono cambiati" e Bruno la riscrive. Non passa a Carla.

In più, il rimedio "creare dopo il posto mancante" è stato **tolto**: una voce su un posto che non c'era si riscrive e basta. E l'app, quando riammette qualcuno, riusa il suo vecchio posto invece di crearne uno nuovo, così le voci scritte nel frattempo restano buone.

Risultato sugli scenari dell'attaccante: tutti chiusi. Su 300 storie mirate con ladro i casi di "rimozione sulla persona sbagliata" erano 28, più 15 su 300 storie senza ladro; ora sono zero. Test: `simulator/test/attacco-conseguenze.test.ts` (14 test).

### Cosa resta vero dopo le correzioni, detto onestamente

- Dopo il furto di un telefono del proprietario, **niente finisce più in silenzio alla persona sbagliata** e nessuna decisione onesta viene annullata per colpa del ladro.
- **Non è vero che "tutto torna com'era" da solo.** Ciò che è stato scritto guardando il mondo del ladro (qualche spesa, qualche decisione) resta fuori dai conti o senza effetto, con un avviso, e una persona deve rifarlo. È il prezzo: meglio un avviso che un errore invisibile.
- Le due correzioni qui sopra **non sono state attaccate di nuovo**. Sono eseguite, hanno i loro test e reggono nelle partite a caso, ma il giro di attacco successivo è ancora da fare.

## 5. R2: mancava il modo di dire "di questo telefono non accetto niente"

Quando si blocca un telefono si indica "fidatevi fino a qui" (la frontiera). Se non la si indica, il blocco vale lo stesso e si può aggiungerla dopo. Il problema: **"non l'ho ancora indicata" e "non c'è niente da accettare" si scrivevano allo stesso modo.** Se il telefono bloccato in quel gruppo non aveva mai scritto nulla, il proprietario restava in attesa per sempre di una frontiera che non poteva indicare.

**Corretto nella 0.6:** la frontiera può indicare l'evento di creazione del gruppo, e significa "nessun evento".

## 6. Punti in cui il testo non diceva cosa fare

Per scrivere il programma ho dovuto decidere. La 0.6 li fissa tutti nel testo (ognuno nel punto di PROTOCOL.md che lo riguarda), con queste scelte:

| # | Punto vago | Scelta, ora nel protocollo |
|---|---|---|
| D1 | Un evento firmato con le 24 parole portava solo l'impronta dell'utente; per verificarlo serve la chiave pubblica | L'evento porta anche la chiave pubblica |
| D2 | Un evento che indica come "punto del registro" un evento che non è del registro | Scartato |
| D3 | I tipi di evento ammessi valgono "da un punto in poi" o "in tutto il registro"? | In tutto il registro |
| D4 | "Un'ammissione verso l'autore nel suo passato": vale anche una finta? | Sì per questo controllo; poi la voce va comunque in sospeso |
| D5 | Voce di chi non risulta membro: motivo (b) o (c)? | (b) se era stato membro prima, altrimenti (c). Stessi effetti |
| D6 | Quali eventi fanno da "testimone"? | Contenuti, conferme e Join firmati da un telefono |
| D7 | Conferma di un pagamento la cui registrazione è in sospeso | Conferma e collegamento valgono; la registrazione in sospeso continua a non contare |
| D8 | Numero di sequenza sbagliato | Scartato |
| D9 | L'evento di creazione del gruppo fa parte della catena numerata del telefono? | No |
| D10 | L'eliminazione di una spesa porta un contenuto? | No, è vuota |
| D11 | Una conferma (Accept) può avere più bersagli? | Uno solo |
| D12 | La regola dei posti "senza app" vale per un posto creato già con un titolare? | No |
| D13 | Si può ricollegare un posto vuoto? E verso chi lo occupa già? | Sì; no (senza effetto) |
| D14 | Un evento con una versione sconosciuta | Resta in attesa lui e chi lo cita |
| D15 | Annullo di una decisione, poi secondo blocco che la coprirebbe | L'annullo vale per sempre |

## 7. Cosa non è coperto

- **Trasporto**: relay vero, buste cifrate, checkpoint, "consegnato a", liste d'accesso, inviti, manifest, cambio di relay. 21 scenari, elencati in `simulator/test/da-fare.test.ts`. Nel simulatore la rete è "copiare eventi da un telefono all'altro, anche in parte e in disordine".
- **Crash del telefono e ripristini** (I9).
- **Crittografia**: finta e ripetibile, per provare le regole e non la matematica.
- **Formato dei byte**: JSON ordinato al posto del CBOR.
- **Tutte le storie piccole**: il §17 le chiede; per ora c'è una storia di 7 eventi provata in tutti i 5.040 ordini di arrivo.
- La regola d'oro "si rientra sempre con le 24 parole" è provata solo in uno scenario, non a caso.
- Gli scenari T03 e T60 sono coperti solo in parte.
- Le regole d'oro non controllano "i soldi vanno alla persona giusta": quello lo provano solo gli scenari fissi del §4.

## 8. Prossimi passi proposti

1. Un secondo giro di attacco, mirato solo sulle due correzioni del §4.2.
2. Aggiungere al simulatore il relay finto con le sue regole (liste d'accesso, checkpoint, stati di consegna) e coprire i 21 scenari mancanti.
3. Solo dopo: formato dei dati e API, costruiti sullo stesso nucleo; poi relay vero e chatboard.
