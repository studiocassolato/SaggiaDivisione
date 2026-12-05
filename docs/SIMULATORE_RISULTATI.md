# Simulatore: cosa è stato costruito, cosa ha trovato, cosa è cambiato

**Data:** 4 dicembre 2026 · **Protocollo:** trovato sulla bozza 0.5, corretto nella bozza 0.6 · **Codice:** [simulator/](../simulator/)

Questo documento è scritto senza gergo. I dettagli tecnici sono nei test citati.

## 1. In due parole

- Le regole del protocollo ora esistono come **programma** (TypeScript), non solo come testo.
- Un simulatore finge un gruppo (persone, telefoni, le 24 parole, un ladro) e lo fa "giocare" a caso, poi controlla nove "regole d'oro".
- **Tutti i 64 scenari** del catalogo sono test fissi e passano. I 21 sul trasporto (relay, consegne, inviti, recupero) sono arrivati per ultimi, con un relay finto (§10).
- Sulla bozza 0.5 il simulatore ha trovato **un difetto serio nel registro del proprietario** (R1): dopo il furto e il blocco di un telefono, il gruppo poteva ritrovarsi senza membri. Otto giri di revisione su carta non l'avevano visto.
- La correzione è stata scritta e poi **attaccata apposta** da due revisori automatici con il simulatore come giudice. L'attacco ha trovato altri difetti, più sottili: una spesa o una rimozione onesta che, dopo il blocco, finiva sulla persona sbagliata (§4).
- **Tutto questo è corretto nella bozza 0.6**, e con le regole finali **40.000 partite a caso (20.000 oneste e 20.000 con ladri) non rompono nessuna regola d'oro**.
- Due **review esterne** della 0.6 hanno poi trovato altri difetti, quasi tutti nel programma e non nelle regole: sono corretti nella **bozza 0.7**, ognuno con il suo test (§9). Con le regole 0.7 definitive la corsa lunga completa è passata senza violazioni: 20.000 partite oneste, 20.000 con ladri, 20.000 in gruppi di due persone, 1.000 partite lunghe in gruppi da venti e 20.000 prove con eventi scritti male apposta (23 minuti su un PC).
- Limite dichiarato: le due correzioni del §4 sono state provate a caso e con i casi mirati delle due review, ma **non hanno ancora avuto un giro di attacco dedicato**.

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

**Dà più potere al ladro?** No, ma gli rende una cosa più comoda, e va detto. Un telefono rubato del proprietario, prima del blocco, ha sempre potuto aggiungere una decisione in fondo al registro: basta scriverla normalmente. Con questa regola può farlo anche partendo da un punto vecchio, purché dichiari di conoscere le ultime decisioni oneste: la sua si accoda **in silenzio**, senza creare un bivio che l'app segnalerebbe. Non può invece decidere quale di due decisioni oneste contemporanee vince (c'è un test apposta). Dopo il blocco le sue decisioni sono trasparenti in ogni caso; le voci oneste scritte nel frattempo sui posti che ha toccato vanno riscritte (§4).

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

- **Relay vero e cifratura vera delle buste**: il relay è finto e sta in memoria; "aprire una busta" riesce solo a chi è tra i destinatari, senza matematica dietro (§10).
- **Crittografia**: finta e ripetibile, per provare le regole e non la matematica.
- **Formato dei byte**: JSON ordinato al posto del CBOR.
- **Tutte le storie piccole**: il §17 le chiede; per ora c'è una storia di 7 eventi provata in tutti i 5.040 ordini di arrivo.
- La regola d'oro "si rientra sempre con le 24 parole" è provata solo in uno scenario, non a caso.
- Gli scenari T03 e T60 sono coperti solo in parte.
- Le partite a caso non provano due telefoni sullo stesso "slot".
- Le regole d'oro non controllano "i soldi vanno alla persona giusta": quello lo provano solo gli scenari fissi del §4.

## 8. Prossimi passi proposti

1. ~~Il relay finto con il tempo simulato e i 21 scenari mancanti.~~ Fatto (§10).
2. Un giro di attacco dedicato sulle due correzioni del §4.2, e uno sul trasporto ora che è eseguibile.
3. Solo dopo: formato dei dati e API, costruiti sullo stesso nucleo; poi relay vero e chatboard.

## 9. Le due review esterne della 0.6

Due revisori esterni hanno letto la bozza 0.6 e il programma del simulatore (i testi sono in `reviews/`, le risposte punto per punto in [reviews/2026-12-04-protocol-v0.6-review-decisioni.md](../reviews/2026-12-04-protocol-v0.6-review-decisioni.md)). Metodo seguito: **prima** ogni rilievo è diventato un test che falliva, **poi** è arrivata la correzione. Su 15 test scritti per la prima review, 12 fallivano: i rilievi erano veri.

Cosa hanno trovato, in parole semplici:

| Difetto | Esempio | Ora |
|---|---|---|
| Il programma giudicava una voce in un punto del registro più vecchio di quello che la voce conosceva | Bruno scrive una spesa agganciandola a una decisione del ladro; dopo il blocco la spesa finiva "da un non membro" anche se Bruno conosceva tutto il registro vero | Vale l'ultimo punto vero che la voce conosceva. Il testo lo diceva già: era sbagliato il programma |
| Una copia peggiore di un evento poteva cancellare quella buona | Un telefono ha un messaggio col testo; ne riceve una copia senza testo, e il testo spariva | Le copie si uniscono: resta sempre la più completa, in qualunque ordine |
| Confermare un pagamento "non applicabile" faceva contare un altro pagamento collegato | Bruno conferma una registrazione rimasta fuori dai conti dicendo "è lo stesso di quest'altra": l'altra contava senza che nessuno l'avesse confermata | Una registrazione mai valida è come se non ci fosse: non conferma e non collega nulla |
| Un tipo conosciuto in una versione futura veniva letto con le regole vecchie | Un "pagamento versione 2", ammesso dal proprietario, entrava nei saldi dei telefoni non aggiornati | Versione sconosciuta = non la capisco: resta fuori dai conti e il telefono dice "da aggiornare" |
| "Confermo tutto fino a qui" funzionava male in due modi | Un altro utente poteva sbloccare in blocco molte voci altrui; e sul proprio telefono bloccato la conferma si fermava alla prima decisione del registro incontrata | In blocco solo tra i propri telefoni, e arriva fino in fondo |
| Chi subentra su un posto poteva "fondere" un pagamento suo con uno del titolare precedente | Dario prende il posto di Bruno e dichiara che i 100 € ricevuti da lui e i 100 € ricevuti da Bruno sono lo stesso pagamento: ne spariva uno | Si collegano solo pagamenti con le stesse persone ai due capi |
| Nomi "trappola" come valuta | Una spesa in valuta `constructor` passava il controllo | Vale solo l'elenco chiuso delle valute |
| Il tetto di 20 membri era scritto ma non applicato | Il ventunesimo ingresso funzionava | Il ventunesimo ingresso non ha effetto |
| Il controllo "i conti tornano" guardava solo che la somma facesse zero | +100/−100 e +200/−200 fanno zero entrambi: un pagamento contato due volte non si vedeva | Un secondo calcolo rifà ogni saldo da capo; il controllo è stato provato truccando apposta i conti |
| Le partite a caso usavano quasi solo eventi "ben fatti" | Un telefono malevolo può firmare qualunque cosa | Nuova campagna con eventi storti; ha subito trovato due difetti (sotto) |

**Trovati dalla nuova campagna di eventi storti**, quindi dal simulatore e non dai revisori:

- Un membro qualunque poteva mettere in pausa i telefoni degli altri scrivendo il numero di versione come testo (`"1"` invece di `1`): il telefono lo scambiava per "una versione nuova che non conosco". Ora un'intestazione scritta male si scarta e basta.
- Un evento di una "famiglia" inesistente restava senza alcuno stato, cioè spariva in silenzio. Ora risulta scartato, con il motivo.

**Rilievi verificati e non accolti come difetti** (ognuno con un test che fissa il comportamento):

- *Stessa persona tolta e rimessa sullo stesso posto*: una vecchia decisione "tolgo Bruno" può colpire il suo secondo periodo. È la persona che il proprietario voleva togliere e nessun altro viene toccato: accettato e dichiarato.
- *Il ladro può decidere quale di due decisioni oneste vince*: provato, non è così.
- *Posto creato senza persona*: finché nel registro vero non ha mai avuto un titolare, i pagamenti verso di lui contano subito e chiunque può annullarli; un annullamento resta definitivo. È la regola voluta.

**Parte sul trasporto** (allora solo testo; ora eseguita, vedi §10): "replicato" è una dichiarazione dell'altro telefono e non una prova; l'atto di nascita del gruppo ha un suo campo nei riepiloghi; l'elenco cifrato dei gruppi dura 36 mesi invece di 12; chi "prenota" la risposta a un telefono nuovo e poi tace perde la prenotazione dopo un minuto; i blocchi ripetuti dello stesso telefono hanno un limite che si rinnova ogni 30 giorni; bloccando un proprio telefono il proprietario conferma nello stesso gesto la nuova lista d'accesso.

## 10. Il relay finto: consegne, inviti, recupero, telefoni che si spengono

Fino a qui nel simulatore la "rete" era copiare eventi da un telefono all'altro. Ora c'è un **relay finto**: un postino in memoria che segue le regole del §10 del protocollo, con un orologio che si sposta a comando (un telefono resta spento cento giorni in un millisecondo). Il gruppo di prova nasce come nascerebbe davvero: Anna crea il gruppo, Bruno e Carla entrano con un invito, e tutto ciò che un telefono sa lo ha ricevuto dal relay.

Il relay finto si può far comportare male: trattenere le buste a un telefono, svuotare le caselle, tornare a uno stato di ieri, perdere tutto.

### Cosa è stato provato

| Tema | Esempio | Esito |
|---|---|---|
| Buste scadute | Bruno scrive, poi il suo secondo telefono resta spento 100 giorni. Al rientro la busta sul relay non c'è più | La riceve dalla casella, da Anna, senza mai essere online insieme a lei |
| "Consegnato a tutti" | Nessuno si collega, o i riepiloghi degli altri sono scaduti | Mai dichiarato senza prove; il conteggio può anche scendere |
| Testo mancante | Carla ha l'intestazione di un messaggio ma non il testo | Il suo riepilogo non "copre" il messaggio; Bruno continua a ripubblicarlo e glielo manda in casella |
| Autore che non manda mai il testo | Bruno spedisce solo l'intestazione | Nessuno rispedisce a vuoto, le caselle restano vuote, il resto scorre |
| Valanga di eventi | 300 messaggi senza testo, 140 eventi firmati con le 24 parole | Il riepilogo resta sotto i 64 KB e non dichiara coperture false |
| Relay che nasconde un blocco | Anna blocca il telefono rubato, il relay "non lo sa" | I membri se lo passano in casella e smettono di cifrare per quel telefono; se il relay l'ha solo perso, il primo che si collega lo rimette |
| Ingresso a tempi sfasati | Anna invita lunedì, Bruno chiede martedì, Anna ammette mercoledì, lo storico arriva sabato | Funziona; Bruno non firma nulla finché non ha visto il proprio ingresso |
| Sala d'attesa | Sei richieste con lo stesso invito; undici da inviti di Bruno | La sesta e l'undicesima sono rifiutate; un altro membro può ancora invitare |
| Lista d'accesso | Senza il proprietario, contatore saltato, firmata da chi non può | Rifiutate. Solo le 24 parole possono saltare il contatore |
| Telefono del proprietario rubato | Il ladro fa entrare un complice con una lista formalmente perfetta | Dopo il blocco l'app mostra "esce: il complice" e con la conferma lo toglie; da sola non toglie mai nessuno |
| Relay tornato indietro | Il relay torna a quando Carla c'era ancora (o non c'era ancora) | Tutti avvisati. Carla si ricollega ma non apre nulla: le buste seguono il registro, non la lista |
| Cambio di relay | Carla ha il telefono spento durante il trasloco; il vecchio relay viene spento | Ritrova il gruppo con un invito di Bruno, e prende il relay nuovo dal proprio registro, non dall'invito |
| Sole 24 parole | Telefono nuovo, gruppo su un relay che l'app non conosce | Identità dalle parole, gruppo dall'elenco cifrato, storia dagli altri |
| Unico telefono rubato e bloccato | Il ladro prova a svuotare l'elenco dei gruppi | Non può: l'elenco resta, e Carla lo rilegge con le parole |
| Completezza | Due fonti d'accordo, ma una spesa esiste solo su un telefono spento | Lo stato dice "allineato a 2 fonti", mai "completo"; la spesa si aggiunge quando arriva |
| Telefono che si spegne a metà firma | In ognuno dei punti tra database, contatore e pubblicazione | Al riavvio riprende senza doppioni e senza biforcare la propria catena |
| Database vecchio ripristinato | Il sistema rimette il database di ieri | Il telefono non firma più; se ne esce solo riarruolandolo con le 24 parole |
| Due firme nello stesso istante | Chat e spesa premute insieme | In fila su un client onesto; con un client guasto nasce un fork e tutti lo vedono |
| Riepilogo bugiardo | Carla dichiara che "il telefono di Bruno" ha una testa che Bruno non conosce | Bruno continua a firmare. Si ferma solo davanti a un evento con la sua vera firma che non ha |
| Proprietario perso | Anna perde tutto; Bruno apre un gruppo nuovo e riporta i saldi | I saldi tornano al centesimo; se Bruno "aggiusta" un riporto, Carla lo scopre rifacendo i conti dal gruppo vecchio |

### Recupero quando mancano informazioni

Era il limite dichiarato dopo le review (§9). Ora è provato:

- **Blocco senza sapere l'ultimo evento buono.** Carla blocca il telefono perso da uno nuovo che non ha ancora la storia. Tutto ciò che veniva da quel telefono va "in sospeso", uguale su tutti i telefoni. Quando ha la storia, Carla indica l'ultimo evento suo con un secondo blocco e tutto torna valido.
- **Relay che trattiene eventi a un solo telefono.** Finché dura, quel telefono vede conti diversi dagli altri. Ma lo sa: i riepiloghi altrui gli mostrano qualcosa che non ha, e l'app dice "con lacune note". Chi ha scritto vede "3 raggiunti, 1 in attesa", non "consegnato a tutti". Se il relay trattiene solo le buste, la casella ripara da sola.
- **Ciò che tutti hanno perso non torna.** Una spesa che avevano solo due telefoni, distrutti lo stesso giorno, non esiste più. I telefoni rimasti concordano tra loro sulla storia senza quella spesa, e nessuno può accorgersene: è il motivo per cui l'app non scrive mai "completo".

### Partite a caso sulla rete

Oltre agli scenari fissi: partite in cui cinque telefoni scrivono e si collegano in ordine sparso, passano giorni o mesi, e il relay ogni tanto trattiene le buste a qualcuno, butta le caselle, torna a una copia vecchia o perde tutto. Poi il relay torna onesto e si controlla che tutti abbiano gli stessi eventi e lo stesso stato, che nessuno abbia mai dichiarato una consegna non vera, e che nessun telefono abbia smesso di firmare per un falso allarme.

Per fidarsi dei controlli li abbiamo messi alla prova: rompendo apposta il programma in tre punti (riepilogo troppo generoso, nessun aiuto via casella, outbox chiusa troppo presto), la prima partita se ne accorge ogni volta.

### Cosa ha fatto cambiare nel testo del protocollo

Costruire il relay ha fatto emergere quattro punti che il testo non diceva. Sono piccoli e non cambiano nessuna regola su soldi o membri:

1. **La prima lista arriva con l'identità di chi crea il gruppo.** Il relay deve riconoscere il telefono che firma la prima lista, ma accettava identità solo di chi era già in una lista: un cane che si morde la coda. Ora la catena d'identità del creatore viaggia insieme alla prima lista.
2. **Il riepilogo porta la data e si ripubblica a ogni collegamento.** Senza data, chi vede un riepilogo vecchio non sa distinguere "gli manca" da "non si è ancora collegato", e spedirebbe in casella cose che stanno già sul relay. Ora si manda in casella solo ciò che manca a chi si è collegato *dopo*.
3. **Un solo contatore del riepilogo per gruppo, uguale su tutti i relay.** Con un contatore per relay, durante un trasloco gli altri scartavano il riepilogo "nuovo" di Carla perché aveva un numero più basso di quello vecchio. Trovato dallo scenario del cambio di relay.
4. **Se il relay ha perso tutto, il telefono del proprietario rimette scheda e lista da zero.** Era implicito in "i dispositivi ripubblicano"; ora è scritto.

Nel programma delle regole è cambiata una riga: una frontiera di blocco che indica un evento non ricevuto ora viene dichiarata come lacuna subito, anche se di quel telefono non si ha nessun altro evento.

### Cosa resta da dire

- **Chi viene rimosso ora lo viene a sapere.** Prima di pubblicare la lista che lo toglie, il telefono del proprietario gli lascia in casella un'ultima busta con il registro fino al punto in cui esce: la sua app mostra "sei stato rimosso" e il gruppo passa tra quelli passati (scenario T91). Limite noto: un telefono che la persona aggiunge *dopo* la rimozione non riceve l'avviso.
- **Un membro scorretto può far comparire "con lacune note" agli altri** dichiarando cose inventate nel proprio riepilogo. Non ferma nessuno e non tocca i conti.
- Il relay è finto: niente cifratura vera, niente rete vera, niente ritardi casuali di pochi secondi. Sono il lavoro successivo.

## 11. La review interna del relay finto

Prima di far leggere il lavoro ai revisori esterni, tre revisori automatici hanno provato a smontarlo, ognuno con un compito diverso.

**Il primo ha confrontato il programma con il testo delle regole, il secondo ha attaccato recupero e spegnimenti.** Insieme 19 rilievi, tutti corretti, ognuno con un test che prima falliva (`simulator/test/review-interna.test.ts`). I sei più seri:

1. **Una copia ritoccata di un blocco occupava il posto di quella vera.** Chi mandava al relay un blocco con lo stesso numero ma contenuto alterato impediva al blocco vero di entrare: il telefono rubato restava dentro. Ora il relay ricalcola il numero dal contenuto.
2. **Chi aveva cambiato molti telefoni restava fuori.** Il limite "8 telefoni nuovi in 30 giorni" contava anche i vecchi già bloccati, e scattava quando una persona ripresentava tutta la sua storia in una volta. Ora contano solo i telefoni non bloccati.
3. **Chiunque poteva prenotare il turno di risposta a una casella**, anche un telefono bloccato, e far aspettare gli altri. Ora serve essere riconosciuti dal relay.
4. **Un evento finto con il mio nome fermava il mio telefono al riavvio.** Il controllo "qualcuno ha firmato al posto mio?" guardava il nome dichiarato e non la firma. Ora contano solo gli eventi con la mia firma vera.
5. **Riporto dei saldi truccato scambiando i posti.** Nel gruppo nuovo, chi scriveva i riporti poteva mettere le etichette giuste ma i soldi sui posti sbagliati, trasformando un debito in un credito. Il controllo incrociato ora verifica anche i posti.
6. **La seconda difesa contro il database tornato indietro non partiva da sola.** Ora il telefono si confronta con il relay prima della prima firma dopo ogni riavvio.

**Il terzo ha controllato se i test "mordono".** Ha tolto i controlli dal programma uno alla volta (189 prove) e ha guardato se qualche test se ne accorgeva. In 88 casi nessun test se ne accorgeva: il controllo c'era, ma se un domani qualcuno lo avesse tolto per sbaglio, nessuno l'avrebbe saputo. Il gruppo più grosso riguardava il relay: nessun test provava a entrare da estraneo, da telefono bloccato o da membro di un altro gruppo. Ora c'è `simulator/test/controlli-relay.test.ts` (15 test): accessi rifiutati a ogni sportello, limiti su buste e riepiloghi (scadenze, 64 destinatari, 600 l'ora, 5000 al giorno, 64 KB), turni e spazio delle caselle, inviti ritoccati o di ex membri, elenco dei gruppi, liste firmate male. Ogni test è stato verificato togliendo di nuovo il controllo: fallisce.

Lo stesso giro ha trovato un controllo che mancava davvero: chi ha già il gruppo e riceve un invito (per ritrovare il relay dopo un trasloco) non ne verificava la firma. Ora sì.

### I controlli del telefono e le partite a caso

Dopo i controlli del relay, anche quelli del telefono: `simulator/test/controlli-telefono.test.ts` (23 test). Coprono l'aiuto in casella (si aspetta chi ha già prenotato, si manda una volta sola, mai a un telefono bloccato), l'avviso di rimozione (fino all'uscita e non oltre, solo ciò che manca, mai a un telefono bloccato), i riepiloghi (oltre 64 destinatari, numero che riparte dal relay, 8 o 9 messaggi senza testo, limite dei 64 KB, elenco lungo di eventi radice), lo stato dello storico, la lista d'accesso, il recupero con le 24 parole, gli spegnimenti a metà firma e il riporto dei saldi. Verifica come per il relay: tolto il controllo, il test fallisce, in 30 casi su 31. L'unico che non fallisce è un controllo doppione: un riporto cancellato viene già scartato da un altro controllo.

**Le partite a caso sulla rete ora si muovono.** Prima il gruppo restava sempre uguale, con un solo relay sempre acceso. Ora, durante una partita, Anna può rimuovere Carla, Dario può entrare con un invito (anche dopo un tentativo fallito), Bruno può bloccare il suo secondo telefono, e metà delle partite usano due relay, con il secondo che si spegne e si riaccende. Ogni busta che parte viene controllata: nessuna può essere cifrata per Carla se contiene un evento scritto dopo la sua rimozione, né per il telefono bloccato da chi sapeva del blocco. "Replicato" deve voler dire che lo ha un'altra persona. A rete calma, altri due giri non devono far partire nessuna busta. Abbiamo provato a togliere cinque controlli importanti: le partite se ne accorgono in tutti e cinque i casi.

**E hanno trovato un difetto vero.** Chi entra in un gruppo *dopo* che qualcuno è stato rimosso non riusciva a verificare i vecchi eventi della persona uscita: restavano "in sospeso" per sempre, e il suo storico restava "con lacune note". Il motivo è che per verificarli gli serve la catena d'identità di chi è uscito. Il relay però non gliela dà, perché i due non sono mai stati nello stesso gruppo. E nemmeno gli altri membri gliela mandavano, perché si scambiavano solo le catene dei membri attuali. Ora il riepilogo di ogni telefono conta le catene d'identità di **tutti quelli che hanno occupato un posto**, compresi gli ex membri. Chi non le ha le riceve in casella dagli altri. La regola è aggiornata nel testo del protocollo (S5), con un test fisso.

Le partite hanno anche mostrato un caso in cui "con lacune note" è la risposta giusta: se un evento è rimasto solo sul telefono di chi è stato rimosso o bloccato (scritto mentre il relay lo nascondeva, e poi il relay ha perso tutto), nessun altro può più averlo, e ogni telefono lo dice. Non è un difetto: è il protocollo che non promette ciò che non può sapere.

### Cosa resta aperto

- Una parte dei casi del terzo revisore riguarda controlli secondari, per esempio le ripubblicazioni prima della scadenza. Non hanno ancora un test dedicato.
- Le partite a caso non fanno ancora rientrare chi è stato rimosso, e non cambiano il proprietario.

## 12. Le review esterne della 0.7 e il dossier di audit

Cinque fonti (due review di Fable, due di Grok, un dossier di audit) hanno esaminato la 0.7 con il relay finto. Ogni rilievo è stato riprodotto con un test sul codice di prima; le decisioni sono in [reviews/2026-12-04-protocol-v0.7-review-decisioni.md](../reviews/2026-12-04-protocol-v0.7-review-decisioni.md).

Cosa è venuto fuori, in parole semplici:

- **Un membro poteva far cadere il programma di tutti** mandando una sola busta con dentro un oggetto scritto male. Ora tutto ciò che non ha la forma di un evento si ignora all'ingresso.
- **Un membro poteva impedire al proprietario di rimuoverlo**: un suo messaggio citava un evento inesistente, il gruppo restava "con lacune note" per sempre, e con lacune note il proprietario non firma decisioni. Ora contano solo le lacune che possono nascondere una decisione.
- **Il blocco firmato da un ex membro non arrivava**: Bruno, rimosso, blocca il telefono che gli avevano rubato; il relay non lo conosceva più e la spesa da 900 del ladro restava nei conti. Ora il relay ricorda chi è stato nel gruppo.
- **Chi subentra su un posto poteva annullare un pagamento ricevuto da chi c'era prima**: Carla perdeva 500. Ora conferme e annullamenti valgono solo per la persona scritta nell'impronta.
- **Una voce "in sospeso" che non sarebbe mai stata valida** poteva unire due pagamenti; dopo l'Accept il saldo raddoppiava. Ora i controlli definitivi vengono prima.
- **Trasporto**: un disturbatore poteva tenere ferma per ore la casella di un telefono nuovo; uno storico più grande della quota non arrivava mai; nove testi mancanti facevano rispedire 120 buste a ogni giro. Tutti corretti.
- Il **controllo indipendente dei conti** ora verifica anche, dagli eventi grezzi, che ogni pagamento che conta abbia il sì di chi riceve.

Tutti i test: 292, verdi.

**Prova lunga sul PC di Nicola (2000 partite sulla rete).** Alla partita 149 un controllo è fallito: "Dario ha 19 eventi su 20". Non era un difetto del protocollo ma del controllo finale. Bruno blocca il suo secondo telefono, che aveva scritto un messaggio mai arrivato a nessuno; il messaggio successivo dello stesso telefono, che gli altri hanno, resta "mancano dati" per sempre, e nessuno lo inoltra a Dario, entrato dopo. È il comportamento giusto: un evento che non si potrà mai valutare non serve a nessuno, e rispedirlo farebbe partire buste all'infinito. Ora il controllo lo sa, e la partita è diventata un test fisso.

Le stesse 2000 partite nel cloud hanno trovato un secondo caso, questo sì un difetto (introdotto dalla correzione V7-07 di oggi): Anna lasciava il turno di risposta nella casella di Bruno perché un altro lo aveva chiesto, ma quell'altro poi non aveva più nulla da mandare, e la sua vecchia richiesta teneva ferma la casella per 10 minuti. Ora una richiesta conta solo se è recente (2 minuti). Anche questa partita è un test fisso.

**Giro di attacco della sera (4 dicembre).** Due agent avversari hanno cercato di rompere le parti nuove (relay finto, telefono, correzioni del giorno). Hanno trovato 8 difetti, tutti corretti:

- **Un estraneo poteva spiare Anna** creando un suo gruppo sullo stesso relay e mettendoci Anna senza chiederle niente: leggeva la sua catena d'identità e poteva disturbare la casella dei suoi telefoni. Ora conta solo chi è entrato davvero nel gruppo.
- **Una sola chiamata bloccava per sempre la casella di un telefono**: una prenotazione con un numero enorme, poi silenzio. Ora una prenotazione ferma scade.
- **Il ladro di un telefono poteva restare "accettato" nel registro** con un passaggio di controllo falso o annullato dal proprietario. Ora conta solo quello vero firmato dalla radice e non annullato.
- **Chi subentra su un posto non poteva confermare i pagamenti ricevuti**: effetto collaterale della correzione di oggi. Ora conferma chi occupa il posto; annulla solo la persona scritta nell'impronta.
- **Telefoni usa-e-getta** (aggiungi e blocca all'infinito) gonfiavano la catena d'identità e riempivano il relay. Ora il limite di 8 al mese conta anche quelli bloccati.
- **Nove testi mancanti facevano rispedire messaggi a ogni giro.** Ora il riepilogo ne elenca fino a 64.

Resta aperto, solo nel simulatore: il codice breve usa un hash veloce invece di uno lento. Tutti i test: 303, verdi.

**Le due review esterne della sera (4 dicembre).** Arrivate dopo il giro di attacco, guardavano la versione di prima delle correzioni: 52 rilievi, di cui 4 già chiusi. Dei nuovi, corretti nel simulatore e nel testo:

- **Bruno poteva ancora impedire ad Anna di rimuoverlo**, citando nel posto giusto un evento inesistente. Ora conta chi ha firmato: un buco creato da un membro ferma le decisioni di Anna, ma non la rimozione di quel membro; dopo la rimozione non conta più.
- **Un ex membro si riprendeva dei soldi** con un'uscita "tardiva" che faceva perdere valore alle sue vecchie conferme. Ora un'uscita non tocca ciò che l'autore aveva già scritto.
- **Un pagamento a un posto vuoto** poteva essere annullato da chiunque occupasse quel posto in futuro. Ora agisce solo il primo titolare dopo il pagamento.
- **Un orologio avanti di un millesimo di secondo** faceva rifiutare buste e riepiloghi. Ora il telefono dice "valido per 90 giorni" e la data la mette il relay; per gli inviti c'è una tolleranza di 5 minuti.
- **Chi veniva rimosso mentre era spento** a volte non se ne accorgeva; **dopo una perdita dati il relay dimenticava gli ex membri**. Corretti tutti e due.
- I **controlli automatici delle partite** ora rifanno da sé chi ha firmato ogni annullamento e ogni conferma. Prova: con l'errore "conferma chiunque" reintrodotto apposta, le partite a caso se ne accorgono in meno di un secondo.

Restano aperte soprattutto le regole da scrivere prima del formato dei byte e della crittografia vera (parole di recupero, chiavi, codici brevi). Tutti i test: 326, verdi.

**Audit del telefono (Trail of Bits, 5 dicembre).** Un audit fatto con le skill Trail of Bits su telefono, processo che firma e riporto (`audit/2026-12-05-telefono-keystore-riporto.md`) ha trovato 7 problemi: 1 alto, 2 medi, 4 bassi. Li abbiamo riprodotti tutti con un test: tutti veri. Il più serio: un altro membro poteva infilare nel telefono di una persona un finto "documento d'identità", che poi girava tra i telefoni e faceva rifiutare per sempre le sue richieste di entrare in gruppi nuovi, anche dopo il recupero con le 24 parole. Ora il telefono non tiene ciò che non verifica e il relay non butta via una richiesta intera per un elemento sbagliato. Gli altri: un riporto interrotto a metà raddoppiava i debiti se rilanciato; alcune firme scavalcavano il processo che firma e al riavvio il telefono smetteva di firmare; la seconda difesa risultava fatta anche con l'accesso negato; tre problemi minori su ammissione, richiesta con due relay e firme di chi non è membro. Correzioni nel file delle decisioni 0.7, §10; test in `test/audit-telefono.test.ts`. Tutti i test: 338, verdi.

**Storie piccole, tutte (5 dicembre, notte).** Fino a qui il simulatore giocava partite a caso: tante, ma una storia rara poteva sfuggire. Ora prova **tutte** le storie di un gruppo minuscolo: Anna con due telefoni, Bruno e Carla con uno, fino a 4 mosse oltre all'inizio del gruppo, ogni mossa fatta sia sapendo tutto sia senza aver ricevuto le ultime novità, e per ogni storia tutti gli ordini in cui un telefono può ricevere gli eventi. Sono 104.473 situazioni diverse in quattro temi (registro, pagamenti, ladro di un membro, ladro di un telefono della proprietaria), con un membro disonesto che conferma e annulla pagamenti non suoi e scrive spese dopo essere uscito. Hanno trovato un difetto: se Bruno esce e intanto Anna lo rimuove senza saperlo, le spese che Bruno scrive dopo la propria uscita restavano valide. Corretto (regola M1): un'uscita contemporanea alla rimozione conta. Per essere sicuri che i controlli funzionino ho messo apposta quattro errori nel valutatore: le storie piccole li trovano tutti. Dettagli nel file delle decisioni 0.7, §11. Tutti i test: 342, verdi.

**Verifica delle correzioni (5 dicembre, notte).** Un secondo audit (`audit/2026-12-05-verifica-correzioni.md`) ha ricontrollato tutte le correzioni dei giorni prima. Ha trovato 9 problemi nuovi e una nota sul testo; li abbiamo riprodotti tutti con un test prima di correggere: tutti veri. I più seri, in parole semplici:

- **Un estraneo poteva spacciarsi per "ex compagno di gruppo" di Anna.** Bastava creare un gruppo proprio e scrivere Anna tra gli ex membri: il relay gli faceva leggere i telefoni di Anna e scrivere nella sua casella. Era un effetto collaterale di una correzione del giorno prima. Ora l'elenco degli ex membri serve solo a ricordare chi è stato in lista.
- **Un membro poteva tenere ferma la casella di un telefono nuovo** chiedendo "rispondo io" ogni 30 secondi senza mandare mai nulla. Ora chiedere di nuovo non allunga il turno: lo allunga solo mandare qualcosa.
- **Un invito con un relay estraneo** faceva pubblicare al telefono di Anna l'elenco dei membri su quel relay. Ora il telefono scrive solo sui relay scelti dal proprietario; un invito serve solo a farsi trovare. E un invito di 10 anni viene rifiutato.
- **Il confronto "ho tutto?"** guardava solo chi aveva *più* eventi: un altro con meno eventi ma con il blocco di un telefono rubato che a me manca non veniva notato. Ora conta qualunque differenza.
- Più quattro problemi bassi (ammissione a gruppo pieno o con il registro incompleto, buste di un millesimo di secondo, una richiesta d'ingresso che spariva, firme in un gruppo creato male) e sette contraddizioni tra i documenti.

I test dell'audit, con il comportamento giusto, sono in `test/verifica-correzioni.test.ts`. Tutti i test: 354, verdi.

**I modelli formali (5 dicembre, mattina).** Un revisore esterno ha scritto due modelli matematici del protocollo e li ha fatti controllare da programmi che provano tutte le mosse possibili. Il primo (TLA+) prova tutte le storie di un gruppo di tre persone: tutto tiene, salvo il caso del telefono rubato della proprietaria che "avvelena" il registro, che avevamo già corretto stanotte (NUOVO-04). Il secondo (Tamarin) guarda chiavi, firme, inviti e buste con un relay che mente, e ha trovato tre cose nuove:

- **Il codice da confrontare a voce** non va legato all'invito, come avevamo pensato: chi attacca potrebbe mandare a Bruno un invito falso scelto apposta e trovare in poche ore un'identità con lo stesso codice. Resta legato solo alla persona, ma più lungo (12 caratteri invece di 8).
- **Aggiungere un computer "via testo"**: chi attacca poteva far finire il computer nuovo dentro la propria identità. Ora il computer sa prima, da un QR, a chi appartiene, e accetta solo la risposta di quella persona.
- **Un telefono bloccato** continuava a ricevere tutto il nuovo finché anche un solo telefono del gruppo non sapeva del blocco (basta un relay che glielo nasconda). Ora i blocchi viaggiano dentro ogni busta: chi riceve un evento riceve anche i blocchi che conosceva chi l'ha scritto.

In più il telefono del proprietario ora controlla da sé ogni richiesta d'ingresso (invito vero, per questo gruppo, firmato da un membro attuale) invece di fidarsi del relay. Test in `test/modelli-formali.test.ts`. Tutti i test: 363, verdi.
