# Come funzionerà la divisione delle spese, spiegata semplice

*Guida introduttiva · aggiornata alla bozza 0.6 · 4 dicembre 2026*

> **Stato.** Spiega in parole semplici come la futura app di divisione spese, in stile Splitwise, funziona sopra il protocollo descritto in [PROTOCOL.md](PROTOCOL.md) 0.6 (§6, §7, §8, §9). Le basi sono in [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md) e [GUIDA_CHATBOARD.md](GUIDA_CHATBOARD.md). Le regole di questa guida sono **eseguite da un simulatore** che le prova su decine di migliaia di storie casuali, con furti e imbrogli ([cosa ha trovato](SIMULATORE_RISULTATI.md)). Non è una dimostrazione, e prima di usarle con soldi veri serve un controllo indipendente.

## L'idea in una frase

**Il saldo non è scritto da nessuna parte: ogni dispositivo lo calcola da solo**, sommando tutte le spese e i pagamenti del registro. Stesso registro, stesso saldo, su ogni telefono.

## Un paragone: il quaderno delle spese di casa

In una casa condivisa c'è un quaderno dove ognuno annota "ho pagato 90 € di spesa, da dividere in tre". Nessuno scrive "Bob deve 30 €": quello si ricava facendo i conti. Se una riga era sbagliata non la si cancella con il bianchetto: si scrive sotto la correzione, così tutti vedono cosa è cambiato e chi l'ha cambiato.

L'app funziona allo stesso modo. La differenza è che ognuno ha la propria copia del quaderno, le copie si allineano da sole, e ogni riga è firmata da chi l'ha scritta.

## Le righe del registro

| Evento | Cosa dice | Esempio |
| --- | --- | --- |
| `ExpenseCreated` | Chi ha pagato, quanto, in che valuta, e la quota di ciascuno | "Alice ha pagato 90,00 EUR. Quote: Alice 30, Bob 30, Carla 30" |
| `ExpenseEdited` | Corregge una spesa, indicando quale versione (o quali versioni) sostituisce | "La cena era 96,00 EUR, non 90,00" |
| `ExpenseDeleted` | Annulla una spesa, indicando quale versione sostituisce | "La cena è annullata" |
| `PaymentRecorded` | Qualcuno ha dato soldi a qualcun altro per saldare | "Bob ha dato 10,00 EUR ad Alice" |
| `PaymentConfirmed` | Chi ha ricevuto conferma, e può dire "è lo stesso pagamento che avevo già segnato io" | "Alice conferma di aver ricevuto 10,00 EUR da Bob" |
| `PaymentVoided` | Una delle due persone ritira un pagamento segnato per errore | "Quel pagamento non c'è mai stato" |

Tre regole tecniche semplici, che evitano discussioni sui centesimi:

- Gli importi sono **numeri interi nella moneta più piccola di quella valuta**: centesimi per l'euro, yen interi per lo yen (che non ha centesimi), millesimi per le poche valute che ne hanno tre. Niente virgole, niente arrotondamenti diversi da un telefono all'altro, e nessun rischio che una somma molto grande "sballi".
- **Le quote sono scritte nella spesa**, già calcolate da chi la inserisce. La somma delle quote deve fare esattamente il totale, altrimenti la spesa è scartata da tutti.
- **Ogni spesa ha la sua valuta.** I saldi si tengono separati per valuta, senza conversioni automatiche.

## Spese tra due persone

È semplicemente un gruppo con due membri.

1. Alice registra una cena da 60 € pagata da lei, divisa a metà. Ogni dispositivo calcola: **Bob deve 30 € ad Alice.**
2. Alice si accorge che erano 70 €. Aggiunge una correzione. Ogni dispositivo ricalcola: **Bob deve 35 €.** La versione da 60 € resta visibile nello storico.
3. Bob paga e registra "ho dato 35 € ad Alice". Alice conferma. **Saldo: zero.**

## Spese in gruppo

Alice, Bob e Carla in vacanza.

| Spesa | Pagata da | Totale | Quota di Alice | Quota di Bob | Quota di Carla |
| --- | --- | --- | --- | --- | --- |
| Cena | Alice | 90 € | 30 € | 30 € | 30 € |
| Taxi | Bob | 30 € | 10 € | 10 € | 10 € |

Per ognuno il saldo è: quanto ha pagato, meno la somma delle sue quote.

| Persona | Ha pagato | Le sue quote | Saldo |
| --- | --- | --- | --- |
| Alice | 90 € | 40 € | **+50 €** (deve ricevere) |
| Bob | 30 € | 40 € | **−10 €** (deve dare) |
| Carla | 0 € | 40 € | **−40 €** (deve dare) |

La somma dei saldi fa sempre zero. È un controllo che l'app esegue a ogni calcolo.

### "Chi paga chi"

L'app propone il modo più breve per chiudere i conti: **Bob dà 10 € ad Alice, Carla dà 40 € ad Alice.** È solo un suggerimento calcolato sul momento, non una riga del registro. Diventa una riga solo quando qualcuno registra davvero un pagamento.

## Quando conta un pagamento

L'app non sposta denaro: registra solo ciò che le persone dichiarano. Per evitare furbizie:

- Se lo registra **chi ha ricevuto** i soldi ("Bob mi ha dato 10 €"), conta subito. Sta dichiarando una cosa a proprio sfavore.
- Se lo registra **chi ha pagato** ("ho dato 10 € ad Alice"), resta "da confermare" e non tocca il saldo finché Alice non conferma.

### Se lo segnano tutti e due

Bob dà 50 € ad Alice. La sera, senza rete, Bob segna "ho dato 50 € ad Alice" e Alice segna "Bob mi ha dato 50 €". Sono due righe per un solo pagamento vero. Se Alice confermasse anche la riga di Bob senza pensarci, il registro conterebbe 100 €.

Per questo, quando Alice sta per confermare, l'app si accorge che esiste già una riga uguale e le chiede: **"È lo stesso pagamento che hai già segnato, o un altro?"**

- "È lo stesso": le due righe vengono collegate e contano **una volta sola**.
- "È un altro": contano tutte e due, perché Bob ha davvero pagato due volte 50 €.

L'app non decide mai da sola che due righe uguali sono un doppione: due pagamenti veri possono avere lo stesso importo. Si limita a segnalare i "possibili doppioni".

**Un caso che l'app non può risolvere da sola.** Alice, senza rete, segna "Bob mi ha dato 50 €" sia dal telefono sia dal computer. Sono due righe valide, firmate da chi riceve, e il registro conta 100 € finché qualcuno non interviene. L'app lo mostra a tutti e due come "possibile doppione", e lo tiene in evidenza finché uno dei due non collega le righe, non ne ritira una, o non dice che sono davvero due pagamenti. Il protocollo garantisce che una riga non conti due volte; non può sapere quanti pagamenti sono avvenuti nel mondo reale.

**Se colleghi per sbaglio** due righe che erano pagamenti diversi, non esiste un tasto "scollega": si segna di nuovo, a parte, il pagamento che manca.

### Se un pagamento è stato segnato per errore

I pagamenti non si correggono: si ritirano e si riscrivono. Una delle due persone coinvolte può ritirare il pagamento, tutti ricevono la notifica, e il ritiro è definitivo. Se serviva solo cambiare l'importo, si segna un pagamento nuovo.

Ritirare una riga toglie **solo quella riga**. Esempio: Alice e Bob segnano tutti e due lo stesso pagamento da 50 €; Bob si accorge del doppione e ritira la sua riga nello stesso momento in cui Alice le collega. La riga di Alice continua a contare, e i 50 € restano pagati. Il collegamento fatto da chi riceve resta comunque: due righe dichiarate "lo stesso pagamento" non tornano mai a contare come due. Per ritirare un pagamento intero l'app ritira tutte le sue righe e te lo dice.

## Chi può correggere una spesa

Qualsiasi membro del gruppo, come in Splitwise. Non è un rischio nascosto, per tre motivi: ogni correzione è firmata, la versione precedente resta nello storico, e tutti ricevono una notifica con chi ha cambiato cosa.

## Se due persone correggono la stessa spesa insieme

Alice e Bob, entrambi offline, correggono la cena: lei scrive 96 €, lui 92 €. Quando i telefoni si sincronizzano il registro contiene due correzioni partite dalla stessa versione.

- L'app **non sceglie di nascosto** e non usa l'orologio per decidere.
- La spesa compare come **"in conflitto"**. Nel saldo continua a valere l'**ultima versione comune**, cioè quella da cui sono partite entrambe le correzioni: 90 €.
- Un membro sceglie la versione giusta, o ne scrive una nuova. Questa scelta è una riga firmata che dice "sostituisco sia la 96 sia la 92". Da quel momento c'è di nuovo una versione sola e il saldo la usa.

```mermaid
flowchart TD
    O[Cena 90 EUR] --> A[Alice: 96 EUR]
    O --> B[Bob: 92 EUR]
    A --> S[Scelta: 96 EUR]
    B --> S
```

### E se arriva una terza correzione in ritardo?

Carla, che era senza rete da giorni, aveva corretto la stessa cena in 100 € partendo dalla versione da 90. La sua correzione arriva dopo che il conflitto è stato chiuso.

L'app tratta tutti allo stesso modo: ora ci sono di nuovo due proposte, "96" e "100", e l'ultima versione che hanno in comune è quella da 90 €. La spesa torna "in conflitto", il saldo usa 90 € e tutti vengono avvisati, finché qualcuno sceglie tra 96 e 100.

Questo vuol dire che **un saldo può tornare per un po' a un valore precedente**. È una scelta voluta: la regola è una sola, dà lo stesso risultato su ogni telefono, e non c'è mai un sorteggio nascosto. Quello che è garantito è altro: un conflitto si vede sempre, non si chiude mai senza la firma di qualcuno, e chiunque può sempre correggere un importo apposta.

Così un conflitto non cambia mai i saldi in silenzio.

## Persone senza l'app

Si può inserire nel gruppo "Zio Mario" anche se non ha installato nulla. È un **partecipante virtuale**: ha un posto nel gruppo e un saldo, ma nessuna chiave e nessun dispositivo. Siccome non può confermare nulla, un pagamento verso di lui conta appena qualcuno lo segna. Se un giorno installa l'app, il proprietario del gruppo collega quel posto alla sua identità, e tutti lo vedono. I pagamenti già contati restano contati: Zio Mario non deve riconfermare il passato. Da quel momento, però, è lui a confermare i pagamenti nuovi.

Lo stesso meccanismo protegge chi perde tutto: le spese sono legate al **posto nel gruppo**, non alla chiave. Se perdi telefono e frase di recupero, il proprietario ricollega il tuo posto alla tua nuova identità e i saldi restano.

Tre precisazioni:

- **Un posto non sparisce mai.** Se una persona viene rimossa, il suo posto resta con il suo saldo, senza nessuno seduto sopra. Attenzione: non diventa come il posto di Zio Mario. I pagamenti verso un posto rimasto vuoto restano "da confermare" finché qualcuno non torna a occuparlo, altrimenti chiunque potrebbe segnare "ho pagato" a chi è appena stato tolto e azzerare il proprio debito.
- **Chi esce da solo resta intestatario del posto finché il proprietario non lo libera.** L'app del proprietario glielo propone appena vede l'uscita. Fino a quel momento i pagamenti verso chi è uscito restano "da confermare" e non entrano nei saldi: nessuno può più confermarli al suo posto. È un limite dichiarato della prima versione.
- **Se qualcuno viene sostituito a torto dal proprietario**, non può annullare la sostituzione da solo: deve chiedere al proprietario di rimetterlo al suo posto. Le sue voci scritte nel frattempo restano visibili, "in sospeso". È un limite del gruppo con un solo proprietario, che può comunque escludere chiunque.
- **Il proprietario non può farlo per sé stesso.** Se è lui a perdere telefono e parole, vedi più sotto "Se il proprietario perde tutto".

## Quando qualcuno esce o perde il telefono

- **Uscire da un gruppo non cancella debiti né crediti.** Restano valide le spese che un altro membro aveva già ricevuto prima dell'uscita e a cui aveva fatto seguire una riga sua: è questo che le "testimonia". Averle solo viste scorrere sullo schermo non basta.
- **Telefono rubato.** Lo blocchi con le 24 parole (vedi la guida sull'autenticazione), indicando fin dove le sue voci sono buone. Le spese oltre quel punto finiscono **"in sospeso"**: visibili a tutti, ma fuori dai saldi finché non le confermi da un tuo dispositivo valido.
- **Persona rimossa dal gruppo.** Le spese che aveva inserito offline e che nessuno aveva ancora testimoniato finiscono "in sospeso" finché un altro membro del gruppo non le conferma.
- **Due motivi insieme.** Se una spesa è in sospeso sia perché il telefono è stato bloccato sia perché la persona è stata rimossa, servono due conferme: quella del titolare (per il telefono) e quella di un altro membro (per la rimozione). Una non vale per l'altra.
- **Confermare non crea posti.** Se una spesa confermata nomina un posto che nel gruppo non esisteva, resta "non applicabile" e fuori dai saldi finché qualcuno non la riscrive sui posti giusti. Così non nasce mai un saldo intestato a nessuno.
- **Ogni spesa ricorda chi sedeva sui posti che nomina.** Una spesa dice "ha pagato il posto 3", ma chi la scrive pensa a una persona. Per questo ogni spesa e ogni pagamento portano con sé anche "sul posto 3 c'era Bruno". Serve in un caso preciso: se al proprietario rubano un telefono e il ladro scambia i posti di Bruno e Carla, Bruno potrebbe scrivere "ha pagato il posto di Carla" credendolo il suo. Quando il telefono rubato viene bloccato i posti tornano quelli veri. Senza quel promemoria la cena pagata da Bruno diventerebbe, in silenzio, un credito di Carla. Con il promemoria l'app si accorge che i posti non coincidono: la spesa esce dai conti con l'avviso **"i posti sono cambiati"** e Bruno la riscrive con un tocco. È una novità della 0.6, nata da un attacco provato nel simulatore.
- **Se il proprietario decide da due suoi dispositivi scollegati tra loro**, può capitare che le due serie di decisioni siano state prese senza sapere l'una dell'altra. Ne vale una sola; l'altra è "da rifare", e se dentro c'era una rimozione, quella rimozione non vale finché il proprietario non la ripete. Tutti i membri vengono avvisati. Se invece una decisione è stata presa sapendo dell'altra, non c'è nessuno scontro: viene semplicemente dopo.
- **Una rimozione ricorda chi voleva togliere.** "Tolgo Sam dal posto 3" non fa nulla se su quel posto, nel frattempo, risulta esserci un'altra persona (per esempio perché Sam ce l'aveva messo un ladro, e il blocco ha rimesso Bruno). Il proprietario vede la decisione come "senza effetto" e, se serve, la rifà.
- **Chi cita non paga.** Se il telefono di Alice viene bloccato e una sua spesa finisce in sospeso, le spese che gli altri avevano scritto dopo averla vista restano valide.

Perché la conferma a mano? Perché nessuna regola automatica ha retto agli attacchi: o permetteva di far sparire spese vere, o di farne comparire di false. La conferma non si può imbrogliare: chi conferma una spesa falsa avrebbe potuto inserirla lui stesso, e il suo nome resta comunque scritto accanto.

## Cancellare dati personali

Importi e quote non si cancellano mai: servono a far tornare i conti di tutti. Nome, foto, descrizioni, note e allegati stanno invece in una parte separata di ogni riga, fatta apposta per poter essere distrutta senza toccare i conti.

**Nella prima versione questa distruzione non è ancora attiva**: eliminare una descrizione la nasconde, ma i dati restano sui dispositivi. Il motivo è che una distruzione non si può disfare, e va accesa solo dopo aver provato che non possa essere usata da un telefono rubato per fare danni irreparabili. Quando sarà attiva varrà comunque un limite: nessuno può obbligare un telefono manomesso a distruggere la sua copia.

## Se il proprietario perde tutto

Se il proprietario perde tutti i dispositivi e anche le 24 parole, il gruppo non sparisce: si legge e si possono ancora inserire spese. Ma nessuno può più far entrare o uscire persone.

Il rimedio previsto è questo: un membro crea un gruppo nuovo e invita gli altri. L'app riporta i saldi nel gruppo nuovo con normali spese chiamate "riporto dal gruppo precedente", una per ogni debito rimasto. Il telefono di ogni membro confronta da solo il riporto con i saldi che aveva calcolato nel gruppo vecchio, e avvisa se qualcosa non coincide. Il gruppo vecchio resta consultabile.

## Cosa vede il relay

Vede che un certo gruppo esiste, chi ne fa parte e quando qualcuno scrive. **Non vede importi, descrizioni, quote né saldi**: viaggiano in buste chiuse che solo i dispositivi dei membri possono aprire.

## Le scelte fatte, e perché

| Scelta | Perché | A cosa si rinuncia |
| --- | --- | --- |
| Il saldo si calcola, non si salva | Non può esistere un saldo "sbagliato" diverso dal registro | Un registro molto lungo richiede più calcolo; si risolverà con riepiloghi periodici |
| Importi interi nella moneta più piccola, quote esplicite | Tutti i dispositivi ottengono lo stesso numero al centesimo, in qualunque valuta | Chi inserisce la spesa decide a chi va il centesimo che avanza |
| Conflitti visibili, mai risolti di nascosto | I soldi non devono cambiare senza che qualcuno lo veda | Ogni tanto serve un tocco per scegliere la versione giusta |
| In conflitto vale l'ultima versione comune, sempre | Una regola sola, senza sorteggi; stesso risultato ovunque | Una correzione arrivata in ritardo può riportare per un po' il saldo a un valore precedente |
| Pagamenti confermati da chi riceve | Nessuno può azzerarsi un debito da solo | Un passaggio in più per chi riceve |
| I doppioni di pagamento li indica una persona, non l'app | Due pagamenti veri possono essere identici | Una domanda in più al momento della conferma |
| Chiunque nel gruppo può correggere | È ciò che ci si aspetta da un'app di questo tipo, ed è tutto tracciato | Un membro dispettoso può creare confusione, ma resta visibile e rimediabile |
| Un proprietario per gruppo. Il vice e il passaggio di proprietà arrivano dopo la prima versione | Una sola voce decide chi entra e chi esce. Con due voci le regole per i casi di disaccordo non hanno ancora retto agli attacchi | Il gruppo non è del tutto "senza capo". Nella prima versione, se il proprietario perde tutto, i saldi vanno riportati in un gruppo nuovo |
| Niente sparisce da solo: "in sospeso" | È la regola più semplice rimasta in piedi dopo le prove su carta, e regge anche nel simulatore | Qualche conferma a mano dopo un furto o un'uscita |
| Spese e rimozioni ricordano le persone, non solo i posti | Dopo il furto di un telefono del proprietario niente finisce in silenzio alla persona sbagliata | Qualche spesa o decisione di quei giorni va riscritta a mano |

## Rischi che restano

- **L'app non verifica i pagamenti veri.** Registra dichiarazioni firmate, non bonifici.
- **In un gruppo di due non c'è un terzo che faccia da testimone.** Se i due non sono d'accordo, il registro mostra le due versioni e chi le ha scritte, ma non può decidere chi ha ragione.
- **Se il proprietario perde tutto, comprese le 24 parole, il gruppo non è più amministrabile** e i saldi vanno riportati in un gruppo nuovo. Vale per la prima versione, che non ha un vice.
- **Chi ha in mano un telefono sbloccato può inserire spese a nome del suo titolare** finché il telefono non viene bloccato. Non può cambiare quelle già firmate.
- **Il proprietario decide chi sta nel gruppo.** Non può cambiare i saldi né le spese altrui senza che resti scritto, ma può escludere una persona. In un gruppo di due, può anche lasciare "in sospeso" le ultime spese dell'altro che nessun terzo ha visto.
- **Se tutti perdono tutto, lo storico è perso.** Conviene un file di backup, o un dispositivo sempre acceso che tenga una copia. Un backup contiene ciò che c'era quando è stato fatto, non quello che è venuto dopo.
- **Dopo il furto di un telefono del proprietario qualche spesa va riscritta.** Quelle scritte in quei giorni su posti che il ladro aveva scambiato escono dai conti con un avviso; non si perdono, ma serve una persona che le riscriva.
- **Queste regole sono provate da un simulatore, non dimostrate.** Le due regole più recenti (le spese e le rimozioni che "ricordano le persone") sono state provate a caso ma non ancora attaccate di nuovo da un revisore.

## Per approfondire

Le regole complete sono in [PROTOCOL.md](PROTOCOL.md) 0.6, la sintesi in [PROTOCOL_OVERVIEW.md](PROTOCOL_OVERVIEW.md).
