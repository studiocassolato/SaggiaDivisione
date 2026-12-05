# SaggiaDivisione — Specifica del protocollo distribuito

**Versione:** 0.7 — bozza, 4 dicembre 2026
**Stato:** le regole dei livelli 1–4, del dominio (spese, pagamenti, chat) e del trasporto (§10, §12, §13) sono **eseguite** dal simulatore in [simulator/](../simulator/): i 64 scenari del catalogo di partenza (T01–T64) come test fissi, più i 31 nati dal simulatore e dalle review (T65–T95), più decine di migliaia di partite casuali con avversario (§17). Il trasporto è provato contro un relay finto con il tempo simulato, non contro un relay vero. **Non è una dimostrazione**: alcune regole sono state provate a caso ma non ancora attaccate da un revisore (§18). Non è una specifica wire interoperabile.

Le spiegazioni senza gergo sono in [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md), [GUIDA_CHATBOARD.md](GUIDA_CHATBOARD.md) e [GUIDA_SPESE.md](GUIDA_SPESE.md). La sintesi è in [PROTOCOL_OVERVIEW.md](PROTOCOL_OVERVIEW.md). L'elenco compatto delle regole, in inglese, è in [REGOLE_CONSOLIDATE.md](REGOLE_CONSOLIDATE.md). Come si è arrivati a queste regole è raccontato in [SIMULATORE_RISULTATI.md](SIMULATORE_RISULTATI.md) e in [reviews/](../reviews/); questo documento descrive solo le regole in vigore.

## 1. Scopo e principi

Il protocollo permette a utenti e dispositivi di condividere dati senza un server applicativo centrale. L'obiettivo finale è SaggiaDivisione, un'app di spese condivise; una chatboard è il primo proof of concept (PoC).

Principi, in ordine di priorità:

1. **Semplice.** Poche regole, nessun componente esterno che non sia stabile e adatto.
2. **Sicuro.** Nel dubbio si chiude (fail-closed).
3. **Niente sparisce da solo.** Nessuna regola automatica cancella o annulla un dato: ciò che è dubbio resta visibile, "in sospeso", fuori dai saldi, finché una persona non lo conferma.

Proprietà di base: local-first e offline-first; eventi firmati, immutabili, append-only; nessun master, quorum o blockchain; convergenza eventuale. **Lo stato è una funzione deterministica dell'INSIEME degli eventi valutati che una replica possiede**: stesso insieme, stesso stato, qualunque sia l'ordine di arrivo. L'orologio di sistema non decide mai nulla. Nessuna regola usa il valore numerico di un hash per scegliere un vincitore, con l'unica eccezione dichiarata in C3.

### 1.1. Perimetro della prima versione

Tagli deliberati, per ridurre le regole da verificare:

- **Un solo proprietario per gruppo: chi lo crea, per sempre.** Niente vice, niente passaggio di proprietà.
- **Solo le 24 parole aggiungono e bloccano dispositivi.** Nessun dispositivo ha poteri sugli altri dispositivi (§5).
- **Un relay per gruppo** (due solo durante una migrazione). Nessun dialogo tra relay.
- **Nessuna rotazione della chiave di cifratura** dei dispositivi. Nessuna forward secrecy dichiarata.
- Gruppi da 2 a 20 utenti, al massimo 4 dispositivi attivi per utente.
- **Nessuna cancellazione fisica dei dati** (§9.4): il formato la prevede, ma nella prima versione "eliminare" è solo logico.
- **Nessun annullamento di un Rebind da parte di chi è stato sostituito** (C10).

Conseguenza accettata: se il proprietario perde tutti i dispositivi e anche le 24 parole, il gruppo non è più amministrabile; i dati restano e si copiano in un gruppo nuovo (§13.2). Vice, passaggio di proprietà, più relay e poteri delegati ai dispositivi rientreranno quando il simulatore li coprirà.

### 1.2. Componenti riusati

Solo componenti stabili: **libsodium** (firme, cifratura, hash), **TLS**, **CBOR** in forma ristretta, **SQLite**, frase mnemonica di 24 parole in stile BIP39. Valutati ed esclusi perché immaturi o non adatti: Evolu, Keyhive/Beelay, p2panda, MLS e derivati.

## 2. Attori

| Attore | Responsabilità | Persistenza |
|---|---|---|
| Utente | Identità (chiave radice), elenco dei propri dispositivi | 24 parole, fuori dai dispositivi |
| Dispositivo | Firma, verifica, cifra, valuta le regole, sincronizza | Storico completo, permanente |
| Relay | Store-and-forward di buste cifrate; controllo d'accesso | Temporanea, a scadenza |
| Proprietario | Unico autore del registro di controllo del gruppo | — |
| Personal Node (opzionale) | Un normale dispositivo sempre acceso dell'utente | Storico completo |

Il relay non ha autorità sul dominio: non decide saldi, membership o conflitti. Può omettere o ritardare, non falsificare. Conosce chi fa parte di quale gruppo; non può leggere i contenuti.

## 3. Livelli di valutazione

Ogni replica ricalcola lo stato da zero, a strati, ognuno dei quali dipende solo dai precedenti:

1. **Identità** — quali dispositivi di ogni utente esistono e quali sono bloccati (§5).
2. **Controllo** — il registro lineare del proprietario: membri, relay, tipi ammessi (§6).
3. **Membership** — gli intervalli in cui ogni utente è membro (§7).
4. **Contenuto** — eventi applicativi, quarantena e rilasci (§8).

Nessun livello dipende da uno successivo. Nessun risultato è "definitivo in cache": si ricalcola sull'intero insieme.

### 3.1. Sei domande distinte su ogni evento

Le parole "valido", "attivo", "efficace" non sono sinonimi. Di ogni evento si chiedono sei cose diverse, e la risposta a una non decide le altre. Un evento può essere autentico, completo, senza effetti e replicato ovunque.

| Domanda | Termine usato | Dove si decide |
|---|---|---|
| Firma, hash e formato tornano? | **autentico** (altrimenti *scartato*: l'unico caso in cui un evento si butta) | E2, E8 |
| Possiedo tutto ciò che cita? | **completo** (altrimenti *in attesa*) | E5, E7 |
| Chi firma aveva titolo per quel tipo, nel contesto che dichiara? | **autorizzato** (altrimenti *inefficace* o *invalido*, secondo §8.1) | §5–§8, matrice §8.1 |
| Blocchi, membership e quarantena gli lasciano produrre effetti? | **efficace** (altrimenti *in sospeso*) | I7, C5, K2–K4 |
| Entra nei saldi o nella chat? | **applicato** (altrimenti *in conflitto*, *orfano*, *non applicabile*) | §9 |
| Quali dispositivi dichiarano di averlo, contenuto compreso? | **replicato** | S5, S6 |

Regola generale che ne discende: **un evento autentico e completo resta sempre nel grafo**, qualunque cosa gli succeda dopo. Può perdere gli effetti, mai il posto: altri eventi possono citarlo, e chi lo cita non ne viene danneggiato.

## 4. Eventi (livello 0)

**E1 — Struttura.** Evento = intestazione firmata + payload separato. L'intestazione contiene **tutto ciò che serve a ricostruire la struttura**; il payload contiene solo dati applicativi. Intestazione in CBOR ristretto con chiavi intere:

- `version`, `suite`, `groupId` (assente nel solo `CreateGroup`, C0), `signerType` (device | root), `deviceId` (= eventId dell'AddDevice di quel dispositivo, I2; negli eventi firmati da una radice al suo posto ci sono `signerUserId` e la chiave pubblica della radice, che deve dare proprio quel `userId` (I1): altrimenti l'evento si scarta);
- `seq`, `prev` (hash dell'evento precedente dello stesso dispositivo nello stesso gruppo);
- `deps` (hash di teste note, E6);
- `auth` (hash di un evento del registro di controllo, C0);
- `refs` (hash degli eventi che questo evento prende di mira: dispositivo bloccato, evento confermato o annullato, versioni di una spesa o di un messaggio che si sostituiscono; massimo 16);
- `type` + `schemaVersion`;
- `payloadHash` (hash della parte fissa del payload) e, facoltativo, `erasableHash` (hash della parte cancellabile, §9.4);
- `createdAt` (solo informativo).

Gli eventi firmati dalla radice non hanno `seq`/`prev`: la radice è offline e non tiene stato. Due eventi radice non sono mai un "fork".

**E2 — Identificatore e firma.** `eventId = BLAKE2b-256(contesto || byte dell'intestazione)`. Firma Ed25519 su `(prefisso del tipo || eventId)`. Prefissi distinti per: evento, challenge del relay, busta, checkpoint, lista d'accesso, invito, manifest, richiesta di arruolamento. I byte ricevuti non si riserializzano mai.

**Forma dell'intestazione.** Un evento la cui intestazione ha campi mancanti o del tipo sbagliato (versione che non è un intero, `deps` che non è una lista di hash, famiglia che non è una delle tre di E9, e così via) si **scarta** al livello 0, chiunque lo abbia firmato: resta elencato come scartato, con il motivo, e non ha alcuna conseguenza. In particolare non mette "da aggiornare" nessuno: quello succede solo per una versione d'intestazione ben formata che il registro ammette (E9). Si scarta anche un evento che cita **lo stesso hash due volte** in `deps` o in `refs`: un autore onesto non lo fa mai, e due letture diverse dello stesso doppione darebbero conti diversi. Byte che non hanno nemmeno la forma di un evento (niente intestazione, niente identificativo), o il cui identificativo non è l'hash della loro intestazione, non sono quell'evento: si ignorano del tutto e non compaiono nemmeno tra gli scartati. Così un falso con l'identificativo di un evento vero non ne occupa il posto, e il risultato non dipende dall'ordine in cui arrivano.

**Più copie dello stesso evento.** L'`eventId` copre l'intestazione, non la firma né i byte della parte cancellabile: due copie con lo stesso `eventId` possono quindi differire lì. Chi riceve una copia di un evento che possiede già **unisce**, non sostituisce: tiene una firma valida, se una delle copie ce l'ha; tiene la parte cancellabile, se una delle copie ne porta una che corrisponde a `erasableHash`. Una parte cancellabile che non corrisponde all'hash si ignora, come se mancasse, e non fa scartare l'evento. Il risultato non dipende dall'ordine in cui le copie arrivano, e una copia peggiore non rovina mai una migliore. Se la firma non si può ancora controllare (manca l'AddDevice di chi ha firmato), la replica **conserva tutte le copie con firme diverse** e unisce subito la parte cancellabile che corrisponde all'hash; quando la chiave arriva, ripete l'unione e tiene la copia con la firma valida. Quella è la copia che inoltra agli altri: una replica non inoltra mai una copia di cui sa che la firma è falsa quando ne possiede una buona.

**E3 — Niente orologi.** Nessun clock di Lamport sul filo. L'orario fisico non decide nulla.

**E4 — Fork di dispositivo.** Due eventi dello stesso dispositivo con lo stesso `prev` si conservano entrambi come eventi distinti; il dispositivo viene segnalato.

**E5 — Passato causale.** Il passato causale di un evento è la chiusura transitiva su `prev ∪ deps ∪ auth ∪ refs`. **Si calcola dalle sole intestazioni.** Un payload che cita come bersaglio un hash assente da `refs` rende quel riferimento nullo: l'evento resta nel grafo ma, per il dominio, è come se non citasse nulla, e una versione successiva rimasta senza madri è esclusa (§9.1). **Attenzione:** il passato causale è dichiarato da chi firma, e un attaccante può dichiarare di sapere meno di quanto sa. Un'omissione voluta non si distingue da una vera ignoranza; per questo nessuna regola deve premiare chi omette, e il simulatore lo verifica (§17).

**E6 — Sequenze e deps.** `seq` parte da 0 con `prev = null`, anche per il dispositivo che ha firmato il CreateGroup (che non fa parte della catena numerata); un evento con `seq ≠ prev.seq + 1` si scarta. Un autore deve coprire **tutte** le teste che possiede: `deps` = le teste possedute, escluso il proprio `prev`, al massimo 16. Se le teste sono più di 16, il dispositivo pubblica prima uno o più eventi vuoti di tipo `Join`, concatenati tramite `prev`, ognuno con al massimo 16 teste, finché ne restano al massimo 16 per l'evento vero. Il tetto di 16 vale anche per gli eventi firmati dalla radice, che non hanno `prev` e non possono concatenare Join: prima di firmare con la radice, il dispositivo su cui si digitano le 24 parole pubblica con le proprie chiavi i Join necessari. Le 24 parole firmano eventi di gruppo sempre **da un dispositivo arruolato e non bloccato dello stesso utente**: su un'installazione nuova l'app prima arruola il dispositivo (I2), poi firma; un blocco libera lo slot del dispositivo bloccato, quindi uno slot c'è sempre. Se non può (dispositivo senza storico), la radice cita le teste che conosce, anche nessuna: per gli eventi che non sono anelli del registro ha solo l'effetto prudente di lasciare più voci in sospeso. Gli anelli del registro si firmano solo da una replica senza **lacune del registro** (C3), e **coprono sempre tutte le teste, anche quando li firma la radice**: da C3 in poi ciò che un anello dichiara di conoscere decide il suo posto nel registro, quindi un anello che dichiara meno di quanto il suo autore sa rischia di risultare rivale di decisioni che voleva solo seguire. Solo eventi **valutati** (E7) possono comparire in `deps`, `auth`, `refs` e nei checkpoint: un evento che cita un evento posseduto e **scartato** si scarta a sua volta (altrimenti resterebbe in attesa per sempre). Vale anche per chi cita un evento con una versione d'intestazione che il gruppo non ammette (E9): lo si sa solo a registro calcolato, ma il risultato è lo stesso. "Valutato" significa completo e passato per i quattro livelli, **qualunque sia l'esito**: un evento in sospeso o senza effetti è valutato e si può citare.

**E7 — In attesa.** Un evento si valuta solo quando tutto il suo passato causale è posseduto (intestazione e parte fissa del payload; la parte cancellabile non serve) e valutato. Fino ad allora è **in attesa**: conservato, mostrato come "mancano dati", senza effetto in alcun livello, e le dipendenze vengono richieste.

**E8 — Codifica.** Contesti e prefissi sono costanti ASCII di 16 byte, concatenate. Decoder rigido: decodifica, ricodifica canonica, confronto dei byte; ogni differenza (chiavi duplicate, interi non minimi, lunghezze indefinite, chiavi sconosciute, numeri in virgola mobile) è un rifiuto. Gli oggetti firmati che non sono eventi si firmano su `prefisso || BLAKE2b-256(prefisso || byte canonici senza il campo firma)`. Limiti: intestazione al massimo 8 KB, payload al massimo 64 KB. I vettori di test fanno parte della specifica.

**E9 — Versioni e tipi sconosciuti.** Il codice di ogni tipo dichiara la sua famiglia: *identità* (firma solo la radice dell'utente), *registro* (firma solo il proprietario), oppure *membri*; per la famiglia *membri* dichiara anche il dominio: *chat*, *spese* o *servizio* (Accept, Leave, Join). Per i tipi noti il dominio scritto nell'evento deve essere quello del tipo, altrimenti l'evento non è valido di base (K1): una spesa scritta come "chat" non deve poter sparire da tutti gli elenchi pur restando valida. `SetAllowedTypes` (C6) elenca le versioni d'intestazione e le coppie (tipo, `schemaVersion`) ammesse nel gruppo. Il principio è uno: **una novità ha conseguenze sui client vecchi solo se il proprietario l'ha ammessa nel registro.** Un client onesto non firma con una versione o un tipo che il registro non ammette ancora.

- **Versione d'intestazione** (`version`, `suite`) che il registro non ammette: i byte non sono un evento del gruppo e si scartano, per i client vecchi come per quelli nuovi. Se il registro la ammette e il client non la conosce: li conserva in attesa, insieme a ogni evento che li cita, e segna **l'intero gruppo** "da aggiornare".
- **Famiglia registro**, tipo o `schemaVersion` sconosciuti: se firmato dal proprietario resta in attesa con ciò che ne dipende, e l'intero gruppo è "da aggiornare" (il proprietario ha scelto di usare una novità), finché il proprietario non lo annulla con `Annul`: un evento annullato non mette in pausa nessuno; se però lo ha firmato un suo dispositivo principale **bloccato**, fuori dall'insieme accettato (I7) e senza `AcceptControl`, è un anello senza azione: si valuta, si può citare e annullare, e non mette in pausa nessuno; se firmato da altri è inefficace come ogni evento del registro firmato dalla persona sbagliata (§8.1), resta nel grafo senza conseguenze.
- **Famiglia identità**, tipo o `schemaVersion` sconosciuti: l'evento è opaco e **non blocca nulla**. Il livello 1 non dipende dall'ordine (§5): un `AddDevice` o un `BlockDevice` di tipo noto vale appena è autentico, qualunque altro evento d'identità manchi o sia sconosciuto (I3). Così un client non aggiornato applica sempre un blocco. Gli eventi dei gruppi non citano mai eventi d'identità in `deps`.
- **Famiglia membri**, tipo o `schemaVersion` sconosciuti: l'evento è **opaco**. Resta nel grafo, conta come valutato, si può citare, non blocca nulla. Se la coppia **non** è ammessa dal registro, finisce lì: è un evento non ammesso (K1), senza altre conseguenze. Se **è** ammessa, e l'evento è efficace (non in sospeso), il client segna "da aggiornare" il dominio dichiarato dal codice (chat o spese), oppure l'intero gruppo se il dominio è *servizio*. **Vale anche per un tipo noto con uno `schemaVersion` sconosciuto**: un `PaymentRecorded` di schema 2 non si legge con le regole dello schema 1, è opaco e non entra nei conti. I tipi di servizio (Accept, Leave, Join) sono sempre ammessi solo nello schema 1; con un altro schema seguono la regola generale: un Leave o un Accept di schema sconosciuto non ha effetto, e mette in pausa il gruppo solo se il proprietario ha ammesso quella coppia e, per un Leave, solo se lo firma chi potrebbe uscire davvero (un membro in quel punto, non il proprietario, non un dispositivo bloccato fuori dall'insieme accettato).

"Da aggiornare" vuol dire: il client mostra che ciò che vede potrebbe essere incompleto e **non firma nuovi eventi** in quel dominio o in quel gruppo finché l'app non viene aggiornata. Solo il proprietario, ammettendo una novità, può quindi mettere in pausa i client vecchi; un membro qualunque, un ex membro o un dispositivo rubato non possono. Per i tipi di *chat* e *spese* client vecchi e nuovi decidono quarantena e testimoni allo stesso modo, perché K1 guarda solo l'intestazione. Per un tipo di *servizio* nuovo non è garantito: per questo mette in pausa l'intero gruppo.

## 5. Identità (livello 1)

**Tutti gli eventi d'identità sono firmati dalla radice.** Nessun dispositivo può aggiungere o bloccare un altro dispositivo: non esistono dispositivi "admin" con poteri sugli altri. Il prezzo è dichiarato: per aggiungere o bloccare un dispositivo servono le 24 parole.

Ogni utente ha una **catena d'identità**: un insieme a sé (`groupId := userId`) di eventi firmati dalla radice, conservato in chiaro sui relay (S0) e letto dai membri di ogni suo gruppo. Poiché un dispositivo esiste se c'è la sua aggiunta ed è bloccato se c'è il suo blocco, **il livello 1 non dipende dall'ordine degli eventi**.

**I1 — Radice.** Dalla frase di 24 parole si derivano, con contesti distinti: la chiave radice di firma, tenuta offline, e la **chiave di recupero** (X25519), la cui parte pubblica serve a sigillare manifest e backup che solo le 24 parole riaprono. `userId = hash(chiave pubblica radice)`. Nessuna rotazione della radice. Gli eventi d'identità hanno versione d'intestazione e `schemaVersion` uguali a 1 e non hanno `deps`, `auth`, `prev`, `seq` né dominio; l'AddDevice non ha `refs`, il BlockDevice ne ha esattamente uno (il bersaglio). Un evento d'identità di forma diversa non ha alcun effetto. I `deps` non servono, perché questo livello non dipende dall'ordine, e le lacune si scoprono dai riepiloghi (S5).

**I2 — AddDevice**(chiave di firma, chiave di cifratura, `slot` ∈ 1..4, ruolo ∈ {principale, semplice}, chiave pubblica di recupero, prova di possesso firmata dal dispositivo). Valido solo se firmato dalla radice. La prova di possesso è la firma del dispositivo, con il prefisso della richiesta di arruolamento, sulle proprie due chiavi pubbliche **e sullo userId dell'identità in cui entra**: così non si può riusare sotto un'altra radice. `deviceId` = eventId dell'AddDevice: chi copia chiavi e prova di un dispositivo altrui in un proprio AddDevice ottiene un `deviceId` diverso, con cui non può firmare nulla. Il ruolo **non** dà poteri sull'identità: "principale" significa soltanto che, nei gruppi di cui l'utente è proprietario, quel dispositivo può scrivere il registro di controllo (C1).

**I3 — BlockDevice**(bersaglio in `refs` = hash dell'AddDevice, `frontiers` = mappa per gruppo → hash evento, anche parziale o vuota). Valido solo se firmato dalla radice. Il blocco non si annulla mai. Le chiavi della mappa sono `H(groupId || nonce del blocco)`, così la catena non rivela l'elenco dei gruppi; le frontiere non fanno parte del passato causale. **Un AddDevice o un BlockDevice autentico ha effetto appena è posseduto**: non c'è nulla da aspettare, e un blocco non viene mai ritardato.

**I5 — Stato dei dispositivi.** Un dispositivo è **valido** se esiste il suo AddDevice firmato dalla radice con prova di possesso corretta; è **bloccato** se esiste un BlockDevice che lo cita. Per ogni `slot`, se c'è un solo dispositivo valido non bloccato, quello è **attivo**; se ce n'è più di uno, sono tutti **in eccesso** finché l'utente non ne blocca. Un dispositivo in eccesso non riceve wrap e non accede al relay. **"Attivo" e "in eccesso" riguardano solo questo: accesso al relay e wrap.** Non toccano mai la validità o l'autorità: gli eventi firmati da un dispositivo valido e non bloccato valgono allo stesso modo prima, durante e dopo una collisione di slot, compresi gli eventi del registro di controllo. Solo chi ha le 24 parole può creare una collisione.

**I7 — Frontiera e insieme accettato.** Per gruppo: l'insieme accettato di un dispositivo bloccato sono i suoi eventi antenati-o-uguali all'hash di frontiera lungo la sua catena `prev` in quel gruppo. Con più blocchi dello stesso dispositivo si intersecano gli insiemi dei blocchi che citano il gruppo; se nessuno lo cita, se l'evento di frontiera non è posseduto, o se non è un evento di quel dispositivo in quel gruppo, l'insieme è vuoto (nel secondo caso il gruppo è "con lacune note", S7, finché l'evento non arriva). Gli eventi di un dispositivo bloccato fuori dall'insieme accettato **restano nel grafo** (§3.1): contano come posseduti e valutati, altri eventi possono citarli in `deps` e `refs`, e un Accept può prenderli di mira. Chi li ha citati non subisce alcuna conseguenza. Quello che perdono sono gli effetti: i contenuti sono in sospeso (K2a), un Leave è semplicemente inefficace (M2), non generano la segnalazione E4 e, se sono eventi del registro, sono anelli senza azione (C3, C5). Fa eccezione il `CreateGroup`, che nessun blocco tocca (C0). Un blocco senza frontiera è lecito (serve quando si blocca in fretta da un dispositivo che non ha ancora lo storico). **Per dire "di questo dispositivo, in questo gruppo, non accetto nulla" la frontiera indica il CreateGroup del gruppo**: è una frontiera valida, l'insieme accettato è vuoto e non c'è nulla da aspettare. Così "non l'ho ancora indicata" e "non c'è niente da accettare" non si confondono più. Si rimedia in due modi: con un **secondo blocco dello stesso dispositivo che indica la frontiera** (i blocchi che non citano il gruppo non entrano nell'intersezione), che rimette in vigore in un colpo solo contenuti, uscite e anelli del registro fino a quel punto; oppure, per i soli contenuti, con `Accept(deviceId, fino a hash)` (K3). Un secondo blocco **non allarga** mai la frontiera di un primo che citava il gruppo (gli insiemi si intersecano): dopo un "non accetto nulla" o una frontiera troppo corta restano solo `AcceptControl` per gli anelli e `Accept` per i contenuti. Per questo, nel dubbio, il client propone un blocco senza frontiera.

**I8.** La chiave di cifratura è fissata nell'AddDevice per tutta la vita del dispositivo. Chi vuole una chiave nuova aggiunge un dispositivo e blocca il vecchio.

**I9 — Reinstallazione, ripristino, crash.** Chiavi e contatore sono legati al dispositivo (non esportabili, esclusi dai backup). Il keystore di sistema conserva, accanto alle chiavi, un contatore (ultimo `seq` firmato per gruppo). **Su ogni dispositivo firma un solo processo**, che mette in fila le firme per gruppo: due firme non partono mai in parallelo. Ogni firma segue tre passi, in quest'ordine:

1. transazione nel database: evento + voce di outbox;
2. scrittura del contatore nel keystore;
3. pubblicazione.

All'avvio, per ogni gruppo:

| Stato trovato | Significato | Azione |
|---|---|---|
| database = contatore | normale, oppure crash tra 2 e 3 | ripubblica dall'outbox (i duplicati si riconoscono dall'eventId) |
| database avanti del contatore esattamente degli eventi dell'ultima transazione (di norma 1; di più se la firma ha richiesto eventi Join, E6) | crash tra 1 e 2 | completa il passo 2, poi pubblica |
| database più indietro del contatore, mancante o illeggibile | database vecchio ripristinato | **non firma nulla**, avvisa l'utente |
| contatore mancante, o database avanti senza una transazione che lo spieghi | anomalia | **non firma nulla**, avvisa l'utente |

Quando il dispositivo entra in un gruppo (o ne crea uno) scrive **prima** nel keystore il contatore di quel gruppo con valore −1, **poi** crea il gruppo nel database. Un contatore a −1 con il gruppo assente dal database è quindi lo stato normale di un ingresso interrotto, e si riprende da lì. "Contatore mancante" indica sempre un'anomalia, mai un gruppo nuovo.

Nel confronto contano solo gli eventi davvero propri (identificativo corretto e firma della propria chiave): un evento che si limita a dichiarare il dispositivo come autore non sposta nulla. **Tutte** le firme del dispositivo passano dal processo che firma, comprese quelle fatte per conto dell'utente da altre funzioni (ammettere un membro, emettere un invito, i riporti di §13.2, i Join che il dispositivo firma prima di un evento della radice, E6). Il processo che firma applica anche S8.5 ed E9: non firma eventi di un gruppo che per le regole non esiste (per esempio un CreateGroup scritto male) o di cui il dispositivo non è membro attuale (salvo il creatore prima del proprio primo AddMember), né mentre c'è un aggiornamento in sospeso. Il processo che firma non distingue i domini: un aggiornamento in sospeso, anche solo per la chat, ferma tutte le firme del gruppo. È più prudente di E9, che chiede di fermare almeno quel dominio, e più semplice da garantire.

Seconda difesa, perché non tutte le piattaforme garantiscono che il contatore non torni indietro con un ripristino (§18): prima della prima firma dopo l'avvio, se il relay è raggiungibile, il processo che firma confronta da sé il database con il proprio ultimo checkpoint (non è un passo lasciato all'interfaccia). Il confronto conta come fatto solo se il relay ha concesso l'accesso; se lo ha negato, resta da fare alla firma successiva, come quando il dispositivo è offline; se mostra eventi propri che il database non ha, non firma. Lo stesso se riceve da chiunque un evento autentico firmato con la propria chiave che il database non ha. Un semplice hash nel checkpoint di un altro non basta: chiunque potrebbe inventarlo per fermare un dispositivo altrui. Dallo stato "non firma" si esce solo con conferma esplicita e con le 24 parole: il dispositivo ritira le chiavi e si arruola come dispositivo NUOVO; la stessa sessione blocca il vecchio. Database ripristinato senza chiavi: stessa strada; gli eventi del database si riusano dopo averli validati di nuovo.

**Cosa non si promette.** Queste difese rendono un fork improbabile su un client onesto, non impossibile: database e contatore possono essere ripristinati insieme, il dispositivo può firmare offline prima di poter confrontare il checkpoint, il relay può nascondere informazioni. Un fork resta sempre **rilevabile** (E4, S5) e **rimediabile** (blocco e dispositivo nuovo).

## 6. Registro di controllo (livello 2)

Uno per gruppo, **lineare**.

**C0 — Catena del registro.** Il registro ha una catena propria, distinta dalla catena `prev` dei dispositivi. Per un evento del registro, `auth` è il **predecessore nel registro**. Per ogni altro evento, `auth` è la testa del registro nota all'autore. Il primo evento è `CreateGroup(memberId del creatore, relay, tipi ammessi)`: il creatore è l'utente che lo firma. Ha `auth = null`, nessun `prev`, `deps` o `refs`, nessun dominio, versione d'intestazione e `schemaVersion` uguali a 1, e **nessun** `groupId` nell'intestazione. Nel payload `memberId` è un testo non vuoto, i relay sono una lista di 1 o 2 testi senza doppioni (un gruppo senza relay non potrebbe mai riceverne uno, C8), i tipi ammessi mancano oppure sono una lista di stringhe senza doppioni; un CreateGroup che non ha questa forma si scarta, e il gruppo non esiste; `groupId = BLAKE2b-256(contesto || userId del creatore || eventId del CreateGroup)`. Un `groupId` ammette quindi **un solo** CreateGroup: un secondo, anche firmato da un dispositivo principale del proprietario, darebbe un gruppo diverso. Ogni altro evento ha `auth` non nullo, che deve essere un evento di tipo registro (altrimenti l'evento si scarta), e ogni hash che cita (`prev`, `deps`, `auth`, `refs`) deve essere un evento con lo stesso `groupId` o il CreateGroup di quel gruppo; un evento che non rispetta queste forme si scarta. Il CreateGroup, se firmato da un dispositivo valido principale del creatore o dalla sua radice, è sempre efficace, **anche se quel dispositivo è bloccato**: senza di lui il gruppo non esiste. Un dispositivo rubato può quindi fondare gruppi a nome della vittima, ma sono gruppi nuovi e vuoti, e nessun relay ne accetta la prima lista da un dispositivo bloccato (S1).

**C1 — Chi scrive.** Solo il proprietario, cioè l'utente che ha creato il gruppo, tramite un suo dispositivo valido con ruolo "principale" (non bloccato, oppure bloccato ma con l'evento dentro l'insieme accettato) o tramite la radice. Non conta che il dispositivo sia attivo o in eccesso (I5). Tipi del registro: `CreateGroup`, `AddMember(memberId, userId facoltativo)`, `RemoveMember(memberId, atteso)`, `SetRelays`, `SetAllowedTypes`, `Rebind(memberId → nuovo userId, atteso)`. `atteso` è il titolare che il proprietario vede su quel posto mentre firma (C10). `memberId` e `userId` sono testi non vuoti; altrimenti l'anello è senza effetto.

**C2 — Annotazioni fuori registro.** `AcceptControl(hash)` e `Annul(hash)` (solo radice del proprietario) non sono anelli del registro: hanno il bersaglio in `refs`, citano la testa tramite `auth`, non creano mai fork e contano ovunque si trovino. Annul prevale sempre su AcceptControl, **e vale per sempre**: un anello annullato firmato da un dispositivo bloccato resta senza azione anche se un blocco successivo indica una frontiera che lo comprende.

**C3 — Anelli e fork.** Sono **anelli** del registro gli eventi di tipo registro firmati da chi ne ha titolo: un dispositivo valido principale del proprietario, o la sua radice (§8.1). Un anello firmato da un dispositivo bloccato, fuori dall'insieme accettato, e non reso efficace da `AcceptControl` (C5), è un **anello senza azione**: non aggiunge né toglie nulla, e per la catena è **trasparente**, cioè i suoi figli contano come figli del suo più vicino antenato che ha un'azione. Gli eventi di tipo registro firmati da chi non ne ha titolo non sono anelli.

**Ordine del registro: chi sapeva viene dopo.** Il registro efficace è una fila sola e si costruisce dall'inizio, un anello alla volta. Al primo passo i *candidati* sono gli anelli con azione che, tolti di mezzo gli anelli trasparenti, hanno come predecessore il CreateGroup. A ogni passo:

1. tra i candidati si mettono da parte quelli che hanno **un altro candidato nel proprio passato causale** (E5): chi è stato scritto sapendo di un altro non è suo rivale, viene semplicemente dopo;
2. tra quelli rimasti passa quello con l'eventId più basso. Se erano più d'uno è un **fork**: due decisioni prese davvero senza sapere l'una dell'altra;
3. i candidati del passo successivo sono i figli dell'anello appena passato (sempre tolti di mezzo gli anelli trasparenti), più i vecchi candidati che lo hanno nel proprio passato causale. Gli altri vecchi candidati, scritti senza sapere dell'anello passato, sono **nulli** con tutto ciò che li segue: non hanno effetto, sono mostrati al proprietario come "da rifare", e tutti i membri sono avvisati.

Ne segue che ogni anello del registro efficace conosce tutti quelli che lo precedono. Un evento del registro il cui predecessore è nullo, o non è un anello, è nullo anche lui e non viene mai riattaccato altrove. I vincoli di ogni anello (C8, C10) si verificano sullo stato accumulato dagli anelli che lo precedono nel registro efficace.

**Perché due anelli con lo stesso predecessore non sono sempre rivali.** Il ladro attacca un suo anello all'inizio del registro; la proprietaria, onesta, rifà una decisione e il suo telefono la attacca in fondo alla fila che in quel momento vale, cioè dopo l'anello del ladro; poi blocca il telefono rubato. L'anello del ladro diventa trasparente e la decisione rifatta si ritrova con lo stesso predecessore della prima decisione originale. Se fossero trattate da rivali, una delle due diventerebbe nulla con tutto il suo seguito, e nel caso peggiore il gruppo resterebbe senza membri dopo che la proprietaria ha fatto tutto giusto. Ma la decisione rifatta conosceva le originali: quindi si accoda in fondo, e nulla diventa nullo.

**Non dà più potere a chi mente.** Prima del blocco un dispositivo rubato del proprietario può già far vincere i propri anelli (limite dichiarato, §18). Se dichiara di conoscere un anello onesto, il suo si accoda come una normale aggiunta; se non lo dichiara, è un normale spareggio. Dopo il blocco i suoi anelli sono trasparenti in entrambi i casi. Un dispositivo onesto che dichiara meno di quanto sa (E5) ottiene solo di rendere rivale, e quindi forse nullo, il proprio anello.

**Ciò che resta vero e ciò che no.** Dopo il blocco con la frontiera giusta gli anelli del ladro non producono effetti e nessun anello onesto diventa nullo *per colpa loro*. Non è vero che "tutto torna com'era" senza eccezioni: una decisione onesta presa guardando il mondo del ladro può non avere più senso nel mondo vero (per esempio "tolgo lo sconosciuto dal posto di Bruno"). Per questo RemoveMember e Rebind dicono chi si aspettano di trovare (C10): in quel caso non fanno nulla, invece di colpire la persona sbagliata. **Il client mostra al proprietario, dopo ogni blocco di un suo dispositivo principale, i propri anelli rimasti senza effetto o il cui effetto è cambiato**, perché li ricontrolli.

Lo spareggio per eventId resta solo tra decisioni concorrenti: di norma due dispositivi onesti dello stesso proprietario che scrivono insieme senza rete, e il perdente si rifà. La radice non vince per diritto: una radice usata da un dispositivo rimasto indietro annullerebbe tutto ciò che non conosce. Per questo un client firma anelli solo da una replica senza **lacune del registro**, cioè quelle che possono nascondere un anello. Conta chi ha firmato l'evento che aspetta, non il campo in cui manca qualcosa: chi firma sceglie da sé i campi, chi firma no.
- Un evento del registro in attesa è una lacuna del registro solo se l'ha firmato chi può scrivere anelli (un dispositivo principale o la radice del proprietario). Quello di chiunque altro non sarà mai un anello. Non lo è nemmeno quello di un dispositivo principale bloccato, fuori dall'insieme accettato, né un evento (per esempio un `Annul` del proprietario) che aspetta soltanto eventi di un dispositivo così: quegli eventi non avranno mai azione, quindi ciò che manca sotto di loro non può nascondere un anello.
- Un evento in attesa perché gli manca qualcosa sotto il suo `auth`: se è del proprietario, è una lacuna del registro. Se è di un membro attuale, ferma le decisioni del proprietario **tranne la rimozione di quel membro**, che si può firmare sempre: altrimenti a Bruno basterebbe citare un hash inesistente per impedire ad Anna di rimuoverlo. Dopo la rimozione non conta più. Se è di chi non occupa più un posto, o di un dispositivo bloccato fuori dal suo insieme accettato, non conta.
- La frontiera mancante del blocco di un dispositivo del proprietario.

Un contenuto che cita un hash inesistente in `deps`, o la frontiera inventata sul blocco del telefono di un membro, sono lacune note (S7) ma non del registro.

Prima di firmare un `AcceptControl` o un secondo blocco di un proprio dispositivo principale, il client calcola il registro che ne risulterebbe e mostra al proprietario gli anelli che cambierebbero esito: in casi rari (tre dispositivi del proprietario che scrivono insieme senza rete, un blocco senza frontiera) ridare l'azione a un anello può annullarne un altro che prima vinceva.

**C4 — Rami nulli.** Un ramo nullo è nullo per intero, rimozioni comprese: una rimozione finita su un ramo perdente non vale finché il proprietario non la rifà. Il proprietario e tutti i membri sono avvisati (C3). Un fork può nascere solo tra dispositivi principali del proprietario; se a crearlo è un dispositivo rubato, il blocco con frontiera rende trasparenti i suoi anelli, e gli anelli onesti si rimettono in fila da soli (C3).

**C5 — Cosa si può sanare e cosa no.**

| Difetto di un evento del registro | Esito | Rimedio |
|---|---|---|
| Firma o formato sbagliati | scartato | nessuno: non è mai stato un evento |
| Dispositivo il cui AddDevice non è ancora posseduto | in attesa | arriva l'AddDevice |
| Firmato da chi non è il proprietario, o da un suo dispositivo non "principale" | inefficace per sempre: non è un anello | il proprietario lo rifà da un dispositivo che può |
| Firmato da un dispositivo principale del proprietario bloccato, fuori dall'insieme accettato | anello senza azione (C3) | `AcceptControl` della radice gli ridà l'azione; `Annul` lo lascia senza azione per sempre; un secondo blocco con frontiera ridà l'azione a tutti quelli fino a quel punto (I7), tranne quelli annullati (C2) |

`AcceptControl` e `Annul` valgono **solo** per l'ultima riga. Quando il proprietario ha bloccato senza frontiera il dispositivo con cui amministrava, l'app gli propone, appena lo storico è arrivato, un secondo blocco con la frontiera giusta. Tre cose restano distinte: un evento che **non è un anello** (terza riga); un **anello senza azione** (quarta riga); e un anello con azione che non si può applicare (per esempio un AddMember verso un posto già occupato, C10), che è semplicemente **senza effetto**. Se un AddMember è inefficace, senza azione, annullato o nullo, i contenuti di quel membro vanno in quarantena (K2c), non vengono cancellati.

**C6.** `SetAllowedTypes` elenca le versioni d'intestazione e le coppie (tipo, `schemaVersion`) ammesse nel gruppo. **Può solo aggiungere**: ogni SetAllowedTypes porta soltanto le voci nuove, come lista di stringhe (se anche una sola voce non è una stringa, l'evento non ha effetto), e l'elenco in vigore è l'unione di tutti quelli sul registro efficace, **in qualunque punto del registro si trovino**: un tipo è ammesso o non lo è per tutto il gruppo, non "da un certo punto in poi". Togliere un tipo non si potrebbe far rispettare, perché basterebbe firmare citando un punto del registro precedente al divieto. Se un evento è ammesso si valuta nello stato di controllo indicato dal suo `auth`. I tipi di servizio (Accept, Leave, Join) sono sempre ammessi e non compaiono nell'elenco.

**C7.** Per un evento che **non** è del registro: se `auth` punta a un evento che non sta sul registro efficace (anello nullo, anello senza azione, evento di tipo registro che non è un anello), vale come se puntasse all'**ultimo anello del registro efficace che sta nel passato causale dell'evento stesso** (tutto ciò che l'evento cita, direttamente o no, con `prev`, `deps`, `auth` e `refs`; non solo ciò che conosceva il suo `auth`), o al CreateGroup se non ce n'è nessuno. Questo è il **punto del registro** dell'evento: lì si decide se l'autore era membro, quale posto occupava, e si confronta l'impronta dei posti (§9.2). È ben definito perché ogni anello del registro efficace conosce tutti i precedenti (C3). Non si risale lungo la catena `auth`: un anello del ladro potrebbe "ancorare" i contenuti onesti scritti sopra di lui a un punto vecchio scelto da lui. Se nello stato così indicato l'autore non occupava alcun posto, l'evento va in quarantena (K2). Per gli eventi del registro vale C3: non si riattaccano.

**C8 — Relay.** `SetRelays` elenca al massimo 2 relay, come stringhe senza doppioni (altrimenti non ha effetto), e deve condividerne almeno uno con l'elenco in vigore al predecessore. Un SetRelays che toglie un relay è efficace solo se firmato dalla radice del proprietario.

**C9.** Il proprietario non può uscire né essere rimosso, e il suo posto non può essere ricollegato.

**C10 — Posti e Rebind.** Ogni membro ha un `memberId` (il posto nel gruppo), casuale. **Un posto creato da un AddMember efficace non viene mai tolto**: può avere un titolare, oppure nessuno (persona senza app, membro rimosso). **Chi è il titolare di un posto lo dice solo il registro**: un Leave chiude la membership di chi esce (livello 3) ma non libera il posto; per liberarlo serve un RemoveMember, che il client del proprietario propone appena vede il Leave. La storia di un posto è la sequenza, lungo il registro efficace, degli utenti a cui è stato collegato. Poiché il registro efficace è lineare, in ogni suo punto ogni posto ha al più un titolare e ogni utente occupa al più un posto.

- `AddMember(memberId, U)`: se il posto non esiste lo crea; se esiste ed è senza titolare lo assegna a U; se ha un titolare è senza effetto. È senza effetto anche se U occupa già un altro posto.
- **Tetto di 20 membri.** Un AddMember o un Rebind che darebbe un titolare a un posto vuoto o nuovo è senza effetto se, in quel punto del registro, 20 posti hanno già un titolare. Creare un posto senza titolare (persona senza app) e sostituire il titolare di un posto occupato restano possibili. È una regola di validità, uguale per tutti: su questo numero si reggono i limiti delle buste (S3).
- `RemoveMember(memberId, atteso)` toglie il titolare, non il posto né il suo saldo. **Ha effetto solo se in quel punto del registro il titolare è proprio `atteso`.**
- `Rebind(memberId → U2, atteso)` ha effetto solo se U2 non occupa già un altro posto del gruppo, il posto non è quello del proprietario, **e in quel punto del registro il titolare è proprio `atteso`** (che può essere "nessuno": si può ricollegare un posto vuoto). Un Rebind verso chi occupa già quel posto è senza effetto. Da quel punto del registro il titolare è U2; il titolare precedente U1, se c'era, smette di essere membro come per una rimozione (i suoi eventi successivi seguono K2b).
- **Perché `atteso`.** Una decisione del registro nomina un posto, ma chi la prende pensa a una persona. Se il ladro mette uno sconosciuto nel posto di Bruno e la proprietaria toglie "chi sta nel posto di Bruno", dopo il blocco su quel posto c'è di nuovo Bruno: senza `atteso` la rimozione colpirebbe lui. Con `atteso` la decisione dice "tolgo lo sconosciuto da questo posto", non lo trova e non fa nulla. Un RemoveMember o un Rebind senza `atteso` è senza effetto. AddMember non ne ha bisogno: vale già solo su un posto vuoto o nuovo e per un utente senza posto.
- **Riammettere.** Per riammettere una persona che aveva già un posto, il client propone **lo stesso `memberId`**, non uno nuovo: così le voci scritte nel frattempo su quel posto restano applicabili qualunque cosa succeda poi al registro (§9.2, Posti nominati).
- Due Rebind concorrenti sono un fork del registro: decide C3, non servono regole in più.
- **Un Rebind non si annulla.** Chi viene sostituito a torto ha gli stessi rimedi di chi viene rimosso a torto: le sue voci successive restano visibili, in sospeso, e il proprietario può ricollegare di nuovo il posto. Il proprietario può comunque escludere chiunque: è un limite dichiarato del modello a proprietario unico.
- Un evento di contenuto è attribuito al posto che il suo autore occupava nello stato di controllo efficace indicato da `auth` (dopo C7). Il `memberId` non cambia mai: per questo debiti e crediti sopravvivono al cambio di identità.

## 7. Membership (livello 3)

**M1.** La membership di un utente è un insieme di intervalli lungo il registro: ognuno comincia a un AddMember o Rebind efficace verso quell'utente (per il proprietario, al CreateGroup) e finisce alla prima rimozione efficace del suo posto o al primo Rebind efficace che lo sostituisce. **Solo il registro apre e chiude un intervallo.** Un Leave efficace non sposta la fine dell'intervallo: dichiara che l'utente è uscito, e da quel momento l'utente non è più un membro attuale (non riceve wrap, S3) pur restando titolare del posto finché il proprietario non lo libera (C10). Le **chiusure** di un intervallo sono: la rimozione o il Rebind che lo termina, e ogni Leave efficace il cui `auth` cade nell'intervallo (possono essere più d'uno, da dispositivi diversi), purché il Leave non conosca già l'anello che termina l'intervallo: un Leave firmato dopo la rimozione, agganciato al vecchio soggiorno, non chiude nulla; uno contemporaneo alla rimozione sì (altrimenti chi esce e intanto viene rimosso continuerebbe a scrivere spese valide dopo la propria uscita). In ogni caso un Leave pesa solo sulle voci che lo conoscono (K2b). Contano tutte per la quarantena (K2b). L'utente torna membro solo se il proprietario libera il posto e lo riassegna (RemoveMember, poi AddMember). Uscita e rimozione non cancellano debiti né crediti.

**M2 — Leave.** È un evento di livello 3, non di contenuto. È efficace se: firma valida; dispositivo valido e (non bloccato, oppure il Leave è nell'insieme accettato); tipo e `schemaVersion` noti (E9); autore membro nel proprio punto del registro (C7); autore diverso dal proprietario. È una chiusura dell'intervallo in cui cade quel punto (M1). Non va mai in quarantena e non è mai bersaglio di un Accept.

**M3 — Partecipanti senza app.** Spese e saldi sono legati al `memberId`, non alla chiave. Per un posto senza utente agisce chiunque nel gruppo (§9.2).

## 8. Contenuti e quarantena (livello 4)

**K1 — Validità di base. Si decide guardando solo l'intestazione.** Firma valida; dispositivo valido nella catena d'identità dell'autore (se l'AddDevice non è ancora posseduto l'evento resta in attesa); coppia (tipo, `schemaVersion`) ammessa (C6); `groupId` firmato uguale al gruppo di ricezione; un AddMember o Rebind verso l'autore nel passato causale, oppure, per il proprietario, il CreateGroup (altrimenti l'evento è invalido e mostrato come "da un non membro"). Per questo controllo basta che l'evento citato sia di quel tipo e nomini l'autore, anche se è inefficace o firmato da chi non poteva: se poi l'autore è davvero membro lo decide K2. Per gli eventi che la matrice §8.1 fa firmare a una radice, al posto del dispositivo si verifica la radice indicata da `signerUserId`. I controlli sul contenuto (quote che sommano al totale, posti nominati, riferimenti) non fanno parte di K1: decidono solo se l'evento si **applica** (§9).

**K2 — Motivi di quarantena** (evento visibile, conservato, fuori dai saldi):

- (a) evento di un dispositivo bloccato, fuori dall'insieme accettato;
- (b) evento di un membro M il cui `auth` cade in un intervallo che ha almeno una chiusura e che non è nel passato causale di **tutte** le chiusure di quell'intervallo (M1), oppure il cui `auth` non cade in alcun intervallo. Per una chiusura che è un Leave vale il contrario: conta solo per gli eventi che hanno quel Leave nel proprio passato, cioè scritti dopo l'uscita. Chi esce non ritira così ciò che aveva già scritto, confermato o annullato: altrimenti un Leave che "dimentica" le proprie dipendenze toglierebbe valore alle sue conferme di pagamento, e chi aveva pagato perderebbe i soldi;
- (c) evento il cui autore, nello stato di controllo efficace indicato da `auth`, non occupa alcun posto perché il suo AddMember o Rebind è inefficace, senza azione, annullato o nullo. Se in quel punto l'autore non occupa un posto ma **era stato membro prima**, il motivo è (b); se non lo è mai stato, è (c). Gli effetti sono gli stessi.

**K3 — Rilasci. Ogni motivo si rilascia per conto suo.** Un evento esce dalla quarantena solo quando **tutti** i motivi che lo riguardano sono rilasciati.

- *Il motivo (a)* si rilascia con `Accept(eventHash)` oppure `Accept(deviceId, fino a hash lungo prev)` (rilascia il bersaglio e tutte le voci in sospeso che lo precedono nella catena di quel dispositivo; decisioni del registro e Leave che stanno in mezzo non interrompono la risalita) firmato da un altro dispositivo valido **dello stesso utente**, purché l'Accept stesso non sia in quarantena in quell'iterazione, o dalla sua radice. È una questione tra l'utente e i propri dispositivi. Bloccare in seguito il dispositivo che aveva confermato non disfa le conferme che la sua frontiera copre.
- *I motivi (b) e (c)* si rilasciano con un `Accept` firmato da **un utente diverso** dall'autore del bersaglio, purché l'Accept sia valido di base e non in quarantena in quell'iterazione. È una questione tra l'autore e il gruppo.
- *Testimone* (solo per b, e solo se l'`auth` del bersaglio cade in un intervallo): l'evento è nel passato causale di un evento E di un ALTRO utente, tale che E sia un contenuto, un Accept o un Join firmato da un dispositivo (non un Leave, non un evento del registro, non un evento firmato da una radice), sia valido di base, **non abbia alcun motivo di quarantena, nemmeno uno già rilasciato**, e nessuna chiusura di quell'intervallo sia nel passato causale di E. Un evento uscito dalla quarantena grazie a un Accept non fa mai da testimone: altrimenti confermare un saluto innocuo sbloccherebbe a catena tutto ciò che quel saluto citava. Se l'`auth` del bersaglio non cade in alcun intervallo serve sempre un Accept esplicito.

Un Accept dello stesso utente non tocca (b) e (c); un Accept di un altro utente non tocca (a). Così nessuna conferma aggira una restrizione di natura diversa.

**Un Accept toglie il dubbio, non crea posti.** Un Accept ha un solo bersaglio. Rilasciare un evento non basta a farlo entrare nei conti: deve anche essere applicabile (§9.2, Posti nominati), cioè nominare posti che esistono e sono occupati da chi l'autore aveva visto. Inoltre un evento che ha avuto il motivo (b) o (c), comunque sia stato rilasciato (Accept o testimone), vale come contenuto ma **non esercita ruoli legati a un posto**: non conta come conferma di "chi riceve" né come annullamento di "una delle parti". Chi conferma o testimonia può garantire una spesa che avrebbe potuto scrivere lui; non può prestare a un altro un ruolo che non ha. Una conferma di pagamento rimasta in mezzo a una rimozione si rifà. Più in generale, un evento il cui autore non occupa alcun posto nel punto indicato da `auth` non esercita mai ruoli legati a un posto.

**K4 — Punto fisso.** Si parte con tutti i motivi attivi e si applicano i rilasci finché nulla cambia (minimo punto fisso; monotono perché i livelli 1–3 sono già fissati e i rilasci possono solo togliere motivi).

**K5.** Niente viene cancellato automaticamente. Un riferimento di dominio a un evento escluso (in quarantena, non applicabile, opaco o in attesa; per esempio la modifica di una spesa in sospeso) è mostrato come orfano e non applicato. Questo vale solo per i riferimenti di dominio (`refs` verso versioni e registrazioni): la semplice dipendenza causale (`deps`, `prev`) da un evento in sospeso non ha alcuna conseguenza.

**Perché la conferma a mano regge:** chi conferma una voce falsa avrebbe potuto inserirla lui stesso, e la sua firma resta accanto.

### 8.1. Chi può firmare cosa

Un evento firmato da chi non compare nella colonna giusta è inefficace (registro) o invalido (tutto il resto), e nessuna conferma lo sana. La tabella dice **chi ha titolo a firmare**; se poi quell'evento produce effetti lo decidono blocchi e membership (I7, K2), che mettono in sospeso senza invalidare.

| Tipo | Dispositivo | Radice |
|---|---|---|
| AddDevice, BlockDevice | mai | la radice di quell'utente |
| CreateGroup, AddMember, RemoveMember, SetAllowedTypes, Rebind, SetRelays che aggiunge | dispositivo principale del proprietario | radice del proprietario |
| SetRelays che toglie un relay | mai | radice del proprietario |
| AcceptControl, Annul | mai | radice del proprietario |
| Leave | dispositivo valido dell'utente che esce | mai |
| Accept per il motivo (a) | altro dispositivo valido dello stesso utente | radice dello stesso utente |
| Accept per i motivi (b), (c) | dispositivo valido di un utente diverso dall'autore, con un AddMember o Rebind verso di lui nel passato causale (K1) | mai |
| Contenuti (messaggi, spese, pagamenti) e Join | dispositivo valido di un utente con un AddMember o Rebind verso di lui nel passato causale (K1) | mai |

Dove la tabella dice "AddMember o Rebind verso di lui", per il proprietario vale il CreateGroup. La radice firma solo ciò che è in tabella: non scrive messaggi né spese.

## 9. Regole di dominio

### 9.1. Versioni: una sola regola per spese e messaggi

Un oggetto modificabile (spesa, messaggio) è un grafo di **versioni**. La prima versione è l'evento di creazione. Ogni versione successiva cita in `refs` una o più **versioni madri** dello stesso oggetto: quelle che sostituisce. Una versione che cita più madri chiude un conflitto: non serve un tipo a parte. **Quali versioni contano.** Una versione è *esclusa* se: non è valida di base; è in quarantena; è opaca (E9); il suo contenuto non rispetta lo schema (per esempio quote che non sommano al totale); è **non applicabile** perché i posti che nomina non esistono o non sono più occupati da chi l'autore aveva visto (§9.2, Posti nominati); non è una creazione e non ha alcuna madre valida in `refs`; cita come madri versioni di oggetti diversi o di tipo diverso (due spese distinte, una spesa e un messaggio); è la modifica o l'eliminazione di un messaggio non firmata dall'autore della creazione (§9.3); oppure una delle sue madri è esclusa (orfana, K5). Vale per ogni versione, rilasciata o no. Le versioni escluse restano visibili con il motivo, ma per il calcolo che segue è come se non ci fossero: non sono teste e non sostituiscono nulla. Una versione che non si riesce ad attribuire ad alcun oggetto (nessuna madre valida, madri di oggetti diversi) non compare sotto nessuna spesa o messaggio: sta in un **elenco a parte di versioni orfane**, ognuna con il suo motivo. Una versione non applicabile si rimedia in un modo solo: qualcuno scrive una versione nuova, sui posti giusti, che cita come madri **le madri** della versione esclusa, non lei (o una spesa nuova, se la versione esclusa era la creazione). Creare dopo il posto mancante non la rimette in gioco: farebbe contare da sole voci che nessuno ha ricontrollato.

- **Teste** = versioni che nessun'altra versione sostituisce.
- **Una sola testa:** è la versione in vigore.
- **Più teste:** l'oggetto è **in conflitto**, e vale la **versione comune**, calcolata così: si prendono le versioni che sono antenate-o-uguali di *tutte* le teste; tra queste, quelle che non hanno discendenti nello stesso insieme; se ne resta una, è lei; se ne restano più d'una, si ripete il calcolo trattandole come teste. Il calcolo termina sempre, al più tardi sulla versione di creazione.
- **Per chiudere un conflitto** qualcuno firma una versione che cita come madri tutte le teste. Se ne cita solo alcune, il conflitto resta aperto tra la nuova versione e le teste non citate.
- **Più di 16 teste.** Una versione può citare al massimo 16 madri (E1). Con più teste si chiude a tappe: una versione ne sostituisce 16, la successiva sostituisce quella e le rimanenti. A ogni tappa vale la regola qui sopra, senza eccezioni: finché restano più teste si usa la versione comune.

Conseguenze, tutte ricavate dalla regola e non aggiunte a parte:

- Una modifica tardiva, scritta senza conoscere una chiusura già fatta, riapre il conflitto: il saldo torna alla versione comune finché qualcuno non richiude. **Il saldo può quindi tornare per un po' a un valore precedente**: impedirlo richiederebbe uno spareggio per hash. Quello che è garantito: un conflitto è sempre visibile, non si chiude mai senza una firma, e correggere volontariamente un importo è sempre possibile.
- Due chiusure concorrenti e diverse dello stesso conflitto sono due teste: vale la versione comune sotto di loro. Nessuno spareggio per hash.
- Annullare è una versione come le altre, con stato "annullata". Annullamento e modifica concorrenti sono un conflitto.

Il risultato dipende solo dall'insieme delle versioni, non dall'ordine di arrivo.

### 9.2. Spese e pagamenti (K6)

**Importi.** Interi positivi nell'**unità minima della valuta** (centesimi per EUR, unità per JPY, millesimi per KWD), al massimo 10^12. Valuta = codice ISO 4217 da un elenco chiuso che fa parte della versione dello schema, con il numero di decimali, usato solo per mostrare l'importo. Un valore che non è esattamente uno dei codici dell'elenco (qualunque altra stringa, o qualcosa che non è una stringa) rende la voce esclusa. Nessun calcolo usa decimali o virgola mobile. Sul filo gli importi sono interi CBOR in forma minima. Le somme si calcolano con interi a precisione arbitraria (`BigInt`), così non esiste overflow. Saldi separati per valuta, nessuna conversione.

**Spese.** `ExpenseCreated`, `ExpenseEdited`, `ExpenseDeleted` seguono §9.1. Ogni versione porta il contenuto completo (l'eliminazione è vuota): chi ha pagato (un `memberId`), totale, valuta, quote (al massimo 64, intere, non negative) la cui somma è **esattamente** il totale, senza lo stesso `memberId` ripetuto, altrimenti la versione è esclusa (§9.1). Qualsiasi membro può modificare o annullare una spesa. Il saldo è una proiezione, mai un dato salvato.

**Pagamenti.** Un pagamento vero deve contare una volta sola, anche se lo registrano in due.

- `PaymentRecorded(da, a, importo, valuta)`, con `da` diverso da `a` (altrimenti è esclusa): una **registrazione**. Può firmarla qualunque membro.
- `PaymentConfirmed(registrazione, stessoDi facoltativo)`: firmata da chi **riceve**. Con `stessoDi = Q` dichiara che la registrazione confermata e Q descrivono lo stesso pagamento reale; il collegamento vale solo se Q è una registrazione con stessi `da`, `a`, importo e valuta **e la stessa impronta dei posti** (le stesse persone ai due capi), altrimenti resta la sola conferma. Collegare spetta solo alla **persona** che riceve: quella che l'impronta indica su `a`, oppure, se allora il posto era vuoto, il primo titolare assegnato dopo la registrazione. Chi subentra su un posto conferma, ma non collega pagamenti ricevuti da altri.
- `PaymentVoided(registrazione)`: firmata da una delle due parti. Cita in `refs` **esattamente** la registrazione; la conferma cita in `refs` la registrazione, più `stessoDi` come secondo e ultimo elemento se c'è. Un annullamento o una conferma con altri riferimenti è escluso. **Toglie dal conto quella sola registrazione.** È definitiva; per rimediare si registra un pagamento nuovo.

Le registrazioni collegate da `stessoDi` (in qualunque verso, anche a catena) formano un **pagamento logico**; da sola, una registrazione è un pagamento logico a sé. I collegamenti valgono anche quando passano per una registrazione **annullata** o **in sospeso** (la conferma e il collegamento valgono, la registrazione continua a non contare): quella registrazione non conta, ma continua a tenere unite le altre. Una registrazione che invece **non è mai stata valida** (non valida di base, opaca, fuori schema, non applicabile) è come se non ci fosse, **anche se è anche in sospeso**: i controlli definitivi si fanno prima, e "in sospeso" si dice solo di ciò che un Accept potrebbe davvero far valere. Vale per ogni voce: una modifica di un messaggio altrui è "non firmata dall'autore", non "in sospeso". non si conferma, non si annulla e non collega nulla. Confermarla dichiarando `stessoDi = Q` non conferma Q. Un pagamento logico conta nel saldo, **una volta**, se valgono tutte e due queste cose: contiene almeno una registrazione non annullata e non esclusa; e almeno una sua registrazione è stata firmata oppure confermata da chi riceve (una conferma vale per tutto il pagamento logico, perché chi riceve, collegando, ha dichiarato che è lo stesso pagamento). Annullamento e conferma concorrenti della stessa registrazione: quella registrazione è annullata. Così annullare un doppione non fa sparire il pagamento vero a cui era collegato, e annullare la registrazione "al centro" di più collegamenti non fa contare due volte le altre. Per ritirare un intero pagamento vanno annullate tutte le sue registrazioni: l'app lo fa in un colpo solo e lo dice.

Nessun doppione viene mai fuso in automatico: due pagamenti veri possono essere identici. Quando chi riceve sta per confermare una registrazione e ne esiste già una uguale che conta, l'app chiede "è lo stesso pagamento o un altro?".

**Cosa garantisce il protocollo, e cosa no.** Garantisce che ogni *pagamento logico* conti al più una volta. **Non** può garantire che ogni pagamento *reale* sia registrato una volta sola: se chi riceve lo segna dal telefono e, senza rete, anche dal computer, sono due registrazioni valide e il registro conta il doppio finché una persona non interviene. Per questo due registrazioni con stessi `da`, `a`, importo e valuta, non collegate, entrambe contate e nessuna nel passato causale dell'altra, sono un **possibile doppione**: l'app deve mostrarlo a entrambe le parti finché chi riceve non le collega (`PaymentConfirmed` con `stessoDi`), una delle parti non ne annulla una, o non dichiarano sul proprio dispositivo che sono pagamenti distinti. Davanti a un possibile doppione l'app propone a chi riceve di collegare e a chi paga di annullare solo una registrazione firmata da lui; se alla fine risultano annullate tutte le registrazioni della coppia, lo segnala a entrambi come "pagamento ritirato per intero". Il saldo intanto le conta entrambe: sospenderle farebbe dipendere il saldo da ciò che ciascuno dichiara di aver visto.

**Un collegamento sbagliato si rimedia annullando.** Non esiste un evento per "scollegare". Se tre registrazioni sono state collegate per errore ma i pagamenti veri erano due, si registra di nuovo, a parte, il pagamento mancante (le tre restano un pagamento solo), e volendo si annulla la registrazione di troppo. Una sola procedura di rimedio, tutta tracciata.

**Posti nominati e impronta dei posti.** Ogni versione di una spesa (tranne l'eliminazione) e ogni registrazione di pagamento porta, nella parte fissa del payload, l'**impronta dei posti** (`seen`): per ciascun posto che nomina (chi ha pagato e le quote; `da` e `a`), in ordine di `memberId`, chi lo occupava, oppure "nessuno", nello stato di controllo indicato dal proprio `auth`, così come lo vedeva l'autore mentre firmava. La voce è **non applicabile** se, nel punto del registro efficace a cui si aggancia (C7):

- uno dei posti nominati non esiste, oppure
- i titolari di quei posti non sono quelli dell'impronta, o l'impronta manca.

Non è una quarantena: non c'è un dubbio da togliere, quindi nessun Accept la rilascia. La voce resta visibile con il motivo ("i posti sono cambiati") e si rimedia riscrivendola (§9.1). Vale anche per conferme e annullamenti di una registrazione non applicabile: restano senza conseguenze sui conti.

*Perché.* Una spesa dice "ha pagato il posto X", ma chi la scrive pensa a una persona. Se il ladro scambia i posti di Bruno e Carla, Bruno scrive "ha pagato il posto di Carla" credendolo il suo; dopo il blocco i posti tornano quelli veri e, senza impronta, la sua cena da 900 diventerebbe in silenzio un credito di Carla. Con l'impronta la voce dice anche "e su quel posto c'ero io": dopo il blocco non è più vero, e la voce esce dai conti finché Bruno non la riscrive. Lo stesso succede a una voce scritta su un posto che dopo il blocco non esiste più. Un cambio di titolare fatto **dopo** (un Rebind successivo) non tocca nulla: l'impronta si confronta solo con il punto del registro a cui la voce si aggancia, e debiti e crediti restano del posto (C10). Conferme e annullamenti non portano impronta propria: valgono solo se chi li firma occupa, nel punto del proprio `auth`, il posto giusto. Un **annullamento** vale inoltre solo se chi lo firma è proprio la persona che l'impronta della registrazione indica su quel posto (se allora il posto era vuoto, su quel lato annulla il primo titolare assegnato dopo la registrazione, e nessun altro). Così chi subentra su un posto non può annullare i pagamenti di chi c'era prima: un pagamento ricevuto da Bruno e confermato da lui resta contato anche se il posto passa a Dario, e poi a Eva. Una **conferma** di chi subentra invece vale: può solo far contare un pagamento a carico del proprio posto, e dopo un Rebind è l'unico modo di confermare ciò che il titolare precedente aveva ricevuto.

Nel formato dei byte l'impronta potrà essere un hash di quella lista: è un dettaglio della specifica dei byte, la regola non cambia.

**Chi è "chi riceve" e chi sono "le parti".** Ogni atto (registrazione, conferma, annullamento) si giudica nel punto del registro efficace indicato dal **proprio** `auth`: conta chi occupa i posti in quel punto. Chi agisce con un `auth` vecchio dopo essere stato sostituito o rimosso ricade in K2(b), e un rilascio con Accept non gli restituisce il ruolo (K3).

**Posti che non hanno mai avuto un titolare (M3).** La regola speciale vale solo per i posti creati senza utente e mai assegnati (la persona senza app); non vale per un posto creato già con un titolare, nemmeno se poi resta vuoto. Nessuno può confermare per loro: un pagamento verso quel posto conta appena registrato, e qualunque membro può annullare un pagamento che lo riguarda. C'è una sola condizione, che impedisce di usare apposta un `auth` vecchio. Sia F la prima assegnazione efficace di quel posto (AddMember o Rebind). Se F non esiste, l'atto vale. Se F esiste, l'atto vale solo se sta nel passato causale di F; altrimenti si applicano le regole normali: la registrazione va confermata dal titolare, l'annullamento è senza effetto se non lo firma una delle parti. Ciò che contava prima dell'arrivo del titolare continua a contare: lui non deve riconfermare il passato.

**Posti rimasti vuoti.** Un posto che ha avuto un titolare e lo ha perso (rimozione), o il cui titolare è uscito (Leave), **non** torna alla regola speciale: altrimenti chiunque potrebbe azzerare un debito verso chi è stato appena rimosso. I pagamenti verso quel posto restano "da confermare" finché il posto non ha di nuovo un titolare. È un limite dichiarato.

L'invariante "la somma dei saldi è zero" non basta a scoprire un doppione; per questo il simulatore rifà i conti da capo con un calcolo indipendente e confronta ogni saldo, posto per posto e valuta per valuta (§17).

### 9.3. Chatboard

`MessageCreated`, `MessageEdited`, `MessageDeleted` seguono §9.1; modifica ed eliminazione solo da parte dell'autore. In conflitto si mostra la versione comune con l'avviso "modifiche in conflitto", e nessuna versione è scartata. Unica eccezione: se nel grafo c'è una qualunque versione `MessageDeleted` non esclusa, anche se non è più una testa, il messaggio è mostrato come eliminato: un'eliminazione non si annulla con una modifica successiva, e chi ha chiesto di eliminare non vede ricomparire il testo. "Autore" è l'identità (`userId`) che ha firmato la creazione, non il posto: dopo un Rebind i vecchi messaggi restano come sono, e né il nuovo titolare né altri possono modificarli.

### 9.4. Eliminazione: logica subito, fisica rimandata

**Nella prima versione "eliminare" è solo logico.** `MessageDeleted` e `ExpenseDeleted` nascondono il contenuto a tutti, ma i byte restano sui dispositivi. La cancellazione fisica (`Redact`) è **progettata ma non attiva**.

Perché è rimandata: una cancellazione fisica non si può disfare, e il protocollo non sa mai con certezza che una richiesta di cancellazione sia "definitiva". Un telefono rubato può chiedere di cancellare tutto; se il titolare lo blocca dopo che le repliche hanno già distrutto i byte, la richiesta diventa senza effetto ma i dati non tornano. Nessun periodo di attesa risolve il problema in un sistema dove i dispositivi possono restare offline a lungo. È in conflitto diretto con il principio "niente sparisce da solo", e va attivata solo dopo che blocchi e backup saranno stati verificati con il simulatore.

Cosa c'è già, perché non serva cambiare formato più avanti:

- Il payload ha due parti: una **fissa** (`payloadHash`) e una **cancellabile** (`erasableHash`). Per ogni tipo lo schema dice cosa sta dove. Nella parte cancellabile stanno solo dati che non servono a nessuna regola: testo dei messaggi, descrizioni e note delle spese, profilo, allegati. Importi, quote, valuta, posti e ogni riferimento strutturale stanno nella parte fissa o nell'intestazione. Gli eventi d'identità, di controllo e di membership non hanno parte cancellabile.
- Un evento con la parte cancellabile assente è valido ed è mostrato come "contenuto mancante"; il contenuto viene richiesto agli altri.

Quando sarà attivata, la cancellazione fisica dovrà rispettare almeno questo: `Redact` firmato dall'autore del bersaglio, soggetto a quarantena come ogni contenuto; intestazione, parte fissa e firma sempre conservate, così chi ricostruisce da zero ottiene lo stesso stato strutturale; nessuna esecuzione finché il Redact è in sospeso; dopo l'importazione di un backup le cancellazioni efficaci si rieseguono, perché un backup vecchio contiene anche ciò che era stato cancellato; un eventuale periodo di attesa decorre da quando la replica valuta efficace il Redact, mai da `createdAt`; un Redact verso un evento senza parte cancellabile è senza effetto. E dovrà dichiarare ciò che non può promettere: la cancellazione avviene solo sulle repliche che cooperano, e una cancellazione già eseguita e poi contestata non si recupera se nessuno ha più i byte.

## 10. Relay, consegna, cifratura

**S0 — Identità sul relay.** Per ogni userId il relay conserva in chiaro gli eventi d'identità: accetta solo eventi che verificano sotto la radice di quell'userId e il cui identificativo corrisponde al contenuto (altrimenti una copia alterata, con l'identificativo e la firma dell'originale, occuperebbe il posto dell'evento vero). **Non esiste un tetto a vita**: un tetto potrebbe far rifiutare proprio il blocco di un dispositivo rubato. Il relay conserva solo `AddDevice` e `BlockDevice` validi e ben formati (I1, I3): qualunque altro evento d'identità lo rifiuta, perché non saprebbe a cosa serve e occuperebbe spazio. Rifiuta il singolo evento, non il resto del deposito: in sala d'attesa decide solo se il dispositivo che chiede risulta, dalla parte accettata, di quell'utente. Anche i client fanno girare (depositi, sala d'attesa, riepiloghi delle catene, caselle) solo `AddDevice` e `BlockDevice` autentici, e non conservano un evento d'identità che non verifica sotto la radice del suo utente: altrimenti un co-membro potrebbe far girare per sempre una catena "sporca" che fa rifiutare le richieste d'ingresso del titolare. Un `BlockDevice` si accetta solo se il relay ha già l'`AddDevice` del bersaglio, o lo riceve nello stesso deposito. Un deposito rifiutato non conta nei limiti. Ci sono solo limiti di frequenza, e sono fatti così: un `BlockDevice` verso un dispositivo che non ha ancora alcun blocco è **sempre** accettato; gli `AddDevice` sono limitati a 8 ogni 30 giorni per utente, contati al momento del deposito anche se il dispositivo viene bloccato dopo (altrimenti coppie "aggiungo e blocco" riempirebbero il relay senza fine): solo l'`AddDevice` di un dispositivo **già** bloccato passa sempre, e chi deposita una catena intera (sala d'attesa, relay che ha perso i dati) deposita prima i blocchi, così una catena lunga non resta fuori; i blocchi ulteriori dello stesso dispositivo (servono solo ad aggiungere frontiere) a 4 ogni 30 giorni per dispositivo. Il client mette in ogni blocco le frontiere di **tutti** i gruppi che conosce in quel momento, così di norma ne bastano uno o due. Sono limiti di trasporto del relay, non regole di validità: un evento d'identità autentico ricevuto per altra via vale comunque. Il relay non ne rimuove (unica eccezione: la catena depositata da chi era in sala d'attesa e non è mai entrato in una lista d'accesso di quel relay si toglie 30 giorni dopo la scadenza della richiesta) e valuta il livello 1 da sé (è un controllo di firme e di presenza). Possono depositarli il titolare, un co-membro, chi è in sala d'attesa (S8) o chi crea un gruppo, insieme alla prima lista (S1). Il relay ricorda, per ogni gruppo, gli utenti che sono stati almeno una volta nella sua lista: un **ex membro** può continuare a depositare la propria catena, e i membri attuali di quel gruppo continuano a leggerla. Serve al blocco del telefono che gli avevano rubato mentre era nel gruppo: senza, le spese scritte dal ladro resterebbero nei conti. La catena è leggibile dagli utenti che condividono una lista d'accesso con il titolare (o che sono ora nella lista di un gruppo in cui il titolare è stato), purché entrambi siano **entrati davvero** in quel gruppo, cioè si siano collegati con un dispositivo ammesso: una lista da sola non basta, perché chiunque può creare un gruppo e scriverci dentro chi vuole. Lo stesso vale per scrivere e prenotare nelle caselle (S7); dai membri di un gruppo in cui il titolare ha una richiesta d'ingresso pendente (S8) e dalla radice del titolare, che si autentica firmando la challenge. Nessun altro la legge.

**S1 — Accesso.** Il dispositivo firma una challenge del relay (casuale, monouso, breve, legata all'identità del relay) sopra TLS. Accedono i dispositivi attivi (I5). Il relay non può leggere il registro di controllo, che è cifrato: per decidere chi entra usa due oggetti in chiaro.

- **Scheda del gruppo**, depositata una volta sola insieme alla prima lista: `userId` del creatore ed eventId del CreateGroup. Chiunque ricalcola `groupId = BLAKE2b-256(contesto || userId || eventId)` (C0) e verifica così chi è il proprietario, senza bisogno di storia. La prima lista ha contatore 0 e nessuna lista precedente, e arriva insieme alla catena d'identità del creatore (S0), che si verifica da sola a partire dallo `userId` della scheda: senza, il relay non saprebbe riconoscere il dispositivo che firma. Il relay rifiuta ogni lista che non contenga lo `userId` del proprietario (C9).
- **Lista d'accesso** = userId dei membri + contatore, più gli userId degli **ex membri** secondo il registro: non entrano, ma il relay li ricorda come se fossero stati nella lista (S0), anche dopo aver perso i dati. Essere tra gli ex membri di una lista non fa diventare compagni di gruppo di nessuno: non dà accesso alle identità, alle caselle o alle prenotazioni degli altri utenti, altrimenti chiunque potrebbe scrivere chi vuole tra gli "ex membri" del proprio gruppo. Firma anche `groupId`, identità del relay, hash della lista precedente e **l'hash dell'evento del registro da cui è stata ricavata** (opaco per il relay, verificabile dai membri).

**La lista è un permesso di trasporto, non un'autorità.** Dice al relay a chi consegnare; non dice a nessuno chi è membro. Chi è membro lo decide solo il registro che ogni client valuta da sé, e un client **non cifra mai eventi né manda storico** a dispositivi di utenti che secondo il proprio registro non sono membri, qualunque cosa dica la lista. Due sole eccezioni. Il checkpoint di un dispositivo che non ha ancora alcun registro (S7): non contiene eventi, e viene cifrato per gli utenti della lista. E l'**avviso di rimozione**: prima di pubblicare una lista che toglie un utente, il dispositivo del proprietario lascia nella casella dei suoi dispositivi attivi (S7) il registro fino all'anello con cui quell'utente esce, con ciò che serve a valutarlo (comprese le catene d'identità di chi ha firmato quegli eventi: dopo la lista nuova il relay non gliele fa più leggere) e nulla di successivo, una volta sola. Vale solo per chi, secondo il registro, è stato davvero membro: non per un intruso aggiunto da un dispositivo poi bloccato. La lista è leggibile dai dispositivi che ammette e da quelli del proprietario indicato dalla scheda.

Una nuova lista è accettata solo se firmata da un dispositivo valido non bloccato "principale" del proprietario con contatore esattamente precedente + 1 e l'hash della lista che il relay ha in quel momento, oppure dalla radice del proprietario con un contatore più alto. Solo la radice può saltare: così un dispositivo rubato non può "bruciare" il contatore, e dopo un ritorno indietro del relay è la radice a rimettere una lista valida. Una lista firmata dalla radice si sostituisce solo con una della radice più alta o con una di dispositivo che ne cita l'hash. A ogni sincronizzazione i client confrontano la lista con il registro di controllo. Segnalano ai membri, senza cambiare il proprio comportamento, quando: la lista non coincide con i membri nel punto del registro che dichiara; quel punto sta su un ramo nullo o inefficace; il contatore è più basso dell'ultimo già visto (relay tornato indietro). In tutti questi casi il client del proprietario ripubblica la lista corretta appena si collega; se il relay non ha più alcuna lista per il gruppo (ha perso i dati), rimette scheda e lista da zero. **Non pubblica mai da solo, però, una lista che toglie utenti**: lo fa solo il dispositivo su cui il proprietario ha appena firmato la rimozione, oppure dopo una sua conferma esplicita. Quando il proprietario blocca un proprio dispositivo, il client gli propone **nello stesso gesto** di ripubblicare la lista ricavata dal registro dopo il blocco, mostrando chi ne esce: è la conferma esplicita che serve per togliere dal relay gli intrusi aggiunti da quel dispositivo. Una replica incompleta, o un blocco senza frontiera, fanno vedere un registro più corto di quello vero, e una lista ricavata da lì chiuderebbe fuori membri legittimi. Finché non lo fa, il danno possibile è di trasporto: un membro legittimo che non riesce a collegarsi, o un ex membro che riceve buste che non può aprire, perché i wrap seguono il registro e non la lista.

**S2 — Registro delle buste.** Per gruppo, append-only, per una durata scelta dal mittente (minimo 7 giorni, massimo 90; **predefinita 90**; gli stessi limiti valgono per le buste nelle caselle, S7). Il mittente dichiara la **durata**, non una data: la scadenza la calcola il relay con il proprio orologio quando accetta la busta, perché l'orologio di un telefono è spesso avanti o indietro di qualche secondo e una data "90 giorni da adesso" verrebbe rifiutata per un millisecondo. Il registro ha offset locali e un "epoch id" casuale. Il client che legge invia (epoch id, offset, hash della busta a quell'offset); il relay conserva l'hash originale di ogni offset della epoch corrente, anche dopo la scadenza; se non coincide risponde "reset" e il client rilegge da zero deduplicando per eventId. Il client conta i reset per relay: oltre 3 in un giorno avvisa "relay anomalo" e rallenta le riletture. Per non crescere all'infinito il relay può aprire una **nuova epoch** scartando gli hash delle buste scadute: per i client è un normale "reset". Quote per dispositivo autenticato e per utente; il mittente dichiarato nella busta deve coincidere con il dispositivo autenticato; buste identiche si salvano una volta.

**S3 — Busta.** Intestazione (versione, suite, tag del gruppo, durata, dispositivo mittente) + testo cifrato + al massimo 64 wrap, il tutto coperto dalla firma del mittente. Testo cifrato = l'evento completo firmato dall'autore, sotto XChaCha20-Poly1305 con chiave casuale di 32 byte e nonce di 24 byte nuovi per ogni busta, intestazione come dato associato. Ogni wrap = quella chiave sigillata con `crypto_box_seal` per la chiave X25519 di un dispositivo destinatario; nessun identificativo di destinatario, ordine mescolato. I wrap vanno **sempre a tutti** i dispositivi attivi dei membri attuali. Oltre 64 destinatari si pubblicano più buste con lo stesso evento (20 utenti × 4 dispositivi = 80: al massimo due). Non ci sono chiavi di gruppo. **I blocchi viaggiano con gli eventi:** dentro il testo cifrato, insieme all'evento, il mittente mette i BlockDevice che conosce per i dispositivi del proprietario e dei membri attuali; chi apre la busta li applica (dopo averli verificati, I3) prima di valutare l'evento e prima di rispondere a richieste di storico. Senza questa regola basterebbe un solo telefono a cui il relay nasconde un blocco per far arrivare al telefono bloccato, come "aiuto" per lo storico (S7), anche gli eventi scritti da chi del blocco sapeva già.

**S4.** Chiavi di firma e di cifratura separate per dispositivo. Un backup ripristinato o una reinstallazione sono sempre un dispositivo NUOVO (I9).

**S5 — Checkpoint.** Uno per dispositivo per gruppo sul relay, sostituito e non accodato, firmato, cifrato per tutti i dispositivi attivi, con contatore crescente e durata di 90 giorni. Data di pubblicazione e scadenza le mette il relay, con il proprio orologio, quando lo accetta: anche qui il telefono non dichiara date. Il contatore è uno solo per gruppo, lo stesso su tutti i relay del gruppo, così chi legge da due relay sa qual è il più recente. Il dispositivo lo ripubblica **a ogni connessione**, anche se il contenuto non è cambiato: la data dice agli altri che si è collegato *dopo* un certo evento, e la scadenza conta dall'ultima connessione. È un oggetto di trasporto, non un evento del gruppo: un dispositivo attivo può pubblicarlo, anche vuoto, prima di aver validato alcunché (S7). Quando cambia l'insieme dei dispositivi attivi, ogni dispositivo ricifra e ripubblica il proprio checkpoint alla prima connessione, così i nuovi arrivati possono leggerlo. Contenuto:

- per ogni dispositivo autore, **l'insieme delle teste** della sua catena `prev` che la replica possiede in modo contiguo (intestazione e parte fissa) e ha valutato: di norma una, più d'una se quel dispositivo ha un fork (E4);
- per ogni dispositivo autore, fino a 64 eventId che la replica possiede **senza la parte cancellabile**, pur avendone una dichiarata (`erasableHash` presente, byte assenti). Se a un autore ne mancano più di 64, la testa resta quella vera e l'elenco si ferma a 64, con in più il numero di sequenza del sessantacinquesimo: da lì in avanti, un evento di quell'autore che dichiara una parte cancellabile non è coperto, e chi aiuta glielo manda in casella una volta sola, non a ogni riepilogo nuovo;
- gli eventId degli eventi firmati da radici che la replica possiede per quel gruppo (non hanno catena), fino a 128; oltre, solo il loro numero e l'hash dell'elenco ordinato, e l'elenco si scambia su richiesta;
- per il proprietario e per **chiunque abbia occupato un posto**, anche se ora è uscito, il numero e l'hash dell'elenco ordinato degli eventId della sua catena d'identità posseduti dalla replica. Se due repliche differiscono si scambiano l'elenco. Gli ex membri servono: chi entra dopo una rimozione non può leggere dal relay la catena di chi è uscito (S0), ma ne ha bisogno per verificare i suoi eventi vecchi, e la riceve così.

- **il CreateGroup**, con un campo a sé (posseduto: sì o no). Non sta in nessuna catena `prev` (C0, E6) e non è un evento radice quando lo firma un dispositivo, ma senza di lui il gruppo non si ricostruisce: per questo è coperto in modo esplicito. Una replica che non lo possiede non può aver valutato nulla e pubblica un checkpoint vuoto; chi vede un checkpoint senza CreateGroup lo manda per primo.

Ogni elenco ha quindi una dimensione massima nota per ciascun autore, qualunque cosa faccia un membro. Il numero degli autori però cresce con gli anni (dispositivi sostituiti e bloccati): vedi §18.

**Un checkpoint copre un evento se** l'evento è una delle teste elencate o un loro antenato lungo `prev` (oppure, per un evento radice, è nell'elenco; quando l'elenco supera i 128 e non c'è, solo se numero e hash coincidono con quelli di chi confronta) **e non compare tra quelli posseduti senza contenuto** (né sta, dichiarando un contenuto, oltre il sessantacinquesimo mancante del suo autore). Conta l'hash, non il numero di sequenza. Così un checkpoint non fa credere al mittente che un testo sia al sicuro quando chi lo dichiara ha solo l'intestazione; e un autore che non pubblica mai il contenuto di un suo evento non blocca la sincronizzazione di nessuno: quell'evento resta "contenuto mancante" per tutti, e nessuno ha nulla da rispedire.

**Identità.** Il riepilogo delle catene d'identità serve a non dipendere dal relay per sapere di un blocco: se una replica vede che a un altro membro, o al relay, manca un evento d'identità che lei possiede (per esempio un BlockDevice che il relay ha "perso"), lo rideposita sul relay (S0) e lo manda nella casella di chi non lo ha. Due repliche che possiedono rami diversi di un fork pubblicano teste diverse e se ne accorgono. Un checkpoint con contatore non superiore all'ultimo visto si ignora. Un checkpoint è un'**attestazione** firmata, non una prova: il dispositivo *dichiara* di possedere l'evento. Un destinatario disonesto può dichiararlo senza averlo salvato. "Replicato" (S6) significa quindi "un altro dispositivo attesta di averlo", ed è affidabile se almeno uno dei dispositivi che attestano è onesto e conserva i dati. Per questo l'app consiglia di tenere il proprio storico finché esiste più di un'attestazione, e un backup (§13.1) resta l'unica copia di cui l'utente è certo.

Usi: stati di consegna (S6); etichetta "attivo" (solo interfaccia); scoprire lacune. Chi riceve una busta valida in cui nessun wrap si apre non pubblica nulla: rilegge i checkpoint altrui e chiede una risincronizzazione solo se mostrano un evento che non possiede. Chi vede dai checkpoint che a un dispositivo mancano eventi li manda alla sua casella, con il ritardo casuale di S7. Un checkpoint più vecchio dell'evento non dice che l'evento manca: dice solo che quel dispositivo non si è ancora collegato, e la busta lo aspetta sul relay. In casella si manda quindi solo ciò che manca in un checkpoint pubblicato **dopo** che l'evento era disponibile sul relay: vuol dire che la busta è scaduta, non aveva un wrap per quel dispositivo, o il relay la trattiene. Chi ha solo l'intestazione di un evento senza la parte cancellabile non lo rispedisce.

**S6 — Outbox e stati di consegna.** L'evento e la consegna pendente si scrivono nella stessa transazione locale. Per ogni evento proprio l'app mostra tre informazioni distinte, tutte basate su **prove positive** (checkpoint che coprono l'evento), mai sull'assenza di notizie:

1. **Salvato qui:** sempre vero dopo la scrittura locale.
2. **Replicato:** lo copre il checkpoint di almeno un dispositivo attivo di un altro membro attuale (gruppo con un solo utente: un altro proprio dispositivo attivo). Da qui esiste almeno un'altra copia, e l'outbox si chiude; prima, l'evento viene ripubblicato prima della scadenza. Quando cambiano i membri, il client ricontrolla gli eventi già chiusi: se l'unico che li attestava è uscito, l'outbox si riapre. Se alla scadenza della busta qualche dispositivo è ancora "in attesa" (punto 3), il dispositivo dell'autore gli manda l'evento nella casella, una volta, come farebbe chiunque altro lo possieda (S5). "Replicato" significa una copia in più, non una garanzia: se l'unico altro dispositivo che lo ha sparisce insieme a quello dell'autore, l'evento è perso.
3. **Distribuzione:** un conteggio, non un sì o no. Sui dispositivi attivi dei membri attuali, escluso il proprio: quanti lo hanno (**raggiunti**), quanti hanno un checkpoint valido che non lo copre ancora (**in attesa**), quanti non hanno alcun checkpoint valido (**inattivi**). Per esempio "3 su 5: 3 raggiunti, 1 in attesa, 1 inattivo". L'app scrive "consegnato a tutti" solo se i raggiunti sono tutti e sono almeno uno: con zero dispositivi raggiunti non si dichiara mai una consegna.

Questi stati **non sono una scala che si sale soltanto**: un dispositivo nuovo, un rientro, un checkpoint che scade o un blocco cambiano l'insieme dei destinatari, e il conteggio può scendere. Nessuno stato significa "letto da una persona". La conservazione sul relay resta a scadenza, non "fino a conferma di tutti": un dispositivo che rientra dopo la scadenza della busta riceve gli eventi mancanti dagli altri (S5, S7), purché esista ancora una replica che li ha.

**S7 — Storico per dispositivi nuovi o rientranti.**

- **La richiesta è il checkpoint.** Un dispositivo a cui manca lo storico pubblica il proprio checkpoint (S5), anche vuoto. Può farlo appena il relay lo ammette, cioè appena il suo AddDevice è sul relay e il suo utente è nella lista d'accesso: non deve prima aver ricevuto o validato nulla, e non firma alcun evento del gruppo. Se non ha ancora un registro, lo cifra per i dispositivi attivi degli utenti della lista d'accesso (S1). Vale su qualunque relay che lo ammetta, compreso quello indicato da un invito: è così che ritrova il gruppo chi è rimasto indietro dopo un cambio di relay. La richiesta resta sul relay finché non viene sostituita o scade (90 giorni), quindi chi risponde può collegarsi anche giorni dopo, senza mai essere online insieme a chi chiede.
- **Chi risponde.** Qualunque dispositivo di un membro che, secondo il **proprio** registro, riconosce il richiedente come dispositivo attivo di un membro attuale. Risponde nella **casella** del richiedente (una per dispositivo sul relay, scrivibile e prenotabile solo dai dispositivi attivi dei co-membri, con le stesse verifiche di S2 su mittente, scadenza e numero di wrap; il titolare può sempre svuotare la propria, anche quando non è più in alcuna lista: è così che riceve l'avviso di rimozione, S1) con buste cifrate per lui che contengono gli eventi originali firmati (solo eventi che chi risponde ha **valutato**: un evento posseduto ma non ancora valutato non si rispedisce, perché chi risponde potrebbe non aver ancora visto una rimozione o un blocco che lo riguarda), identità e registro di controllo per primi, poi il resto **in ordine causale** (ogni evento dopo quelli che cita): se la quota fa arrivare lo storico a rate, ogni rata si valuta subito e il checkpoint successivo chiede la rata dopo. Aspetta un ritardo casuale (0–30 s) e salta ciò che un altro ha già mandato: il relay mostra ai co-membri, per ogni casella, chi sta già rispondendo e a quale contatore del checkpoint del richiedente; chi arriva dopo aspetta 10 minuti prima di mandare lo stesso materiale. La prenotazione vale solo finché arrivano buste: se per 60 secondi nella casella non arriva nulla da chi ha prenotato, decade, e lo stesso utente non può prenotare di nuovo lo stesso contatore. Chiedere di nuovo la prenotazione senza mandare buste non la allunga; e chi la chiede mentre un altro la tiene conta come in attesa del turno. Così chi dichiara "rispondo io" e poi tace ritarda gli altri di un minuto, non di più. Una prenotazione scaduta (60 secondi di silenzio o turno finito) non difende più il suo contatore, per quanto alto. Il turno vale per la **casella**, non per il contatore: passare a un contatore nuovo non lo allunga, e dopo 10 minuti, se un altro utente ha chiesto il turno negli ultimi 2 minuti, tocca a lui; chi lo ha appena avuto non lo riprende finché l'altro continua a chiederlo (una richiesta lasciata cadere non tiene ferma la casella). Così un membro che prenota a ogni nuovo checkpoint e manda buste inutili non tiene fermo lo storico di un telefono nuovo. Anche l'elenco degli eventi radice oltre i 128 (S5) viaggia così: chi vede in un checkpoint un numero o un hash diverso dal proprio manda nella casella dell'altro gli eventi radice che possiede; non serve un messaggio di richiesta a parte.
- **Avanzamento.** Man mano che riceve, il richiedente ripubblica il checkpoint aggiornato; chi risponde manda solo ciò che ancora manca. Se dopo 7 giorni la richiesta non ha avuto risposta, il client lo dice all'utente ("nessun altro dispositivo si è ancora collegato").
- **Limiti.** Quota per (utente scrivente, casella); vedi §19. Quando il titolare svuota la casella, o una busta in casella scade, la quota di chi l'aveva mandata si libera. **La completezza non si può dimostrare**: due fonti possono avere la stessa lacuna. Il dispositivo mostra quindi uno di questi quattro stati, e mai "completo":

- **non verificabile, nessuna fonte:** non c'è alcun checkpoint leggibile di un altro utente con cui confrontarsi (per esempio subito dopo un recupero, o quando tutti gli altri sono inattivi);
- **con lacune note:** ci sono eventi in attesa, oppure un checkpoint altrui mostra teste che la replica non possiede, o un elenco di eventi radice diverso dal proprio, o una catena d'identità diversa dalla propria (anche più corta: può contenere proprio il blocco che manca), oppure la replica possiede eventi senza la parte cancellabile che dichiarano;
- **allineato a una sola fonte:** nessuna lacuna nota, ma il confronto è stato possibile con i checkpoint di un solo altro utente (inevitabile nei gruppi di due);
- **allineato a N fonti:** nessuna lacuna nota rispetto ai checkpoint di N ≥ 2 altri utenti.

Accanto allo stato l'app mostra la data del checkpoint più recente tra le fonti: "allineato" dice con chi ci si è confrontati, non quanto è fresco il confronto.

Un evento valido che arriva dopo, da chiunque, si aggiunge normalmente.

**S8 — Inviti, ingresso, cambio relay.** Invito = oggetto firmato da un dispositivo attivo di un membro attuale, con `groupId`, elenco relay, hash della testa di controllo, un identificativo casuale e una scadenza (al massimo 7 giorni). L'invito passa di mano in mano e porta una data scritta dal telefono di chi invita: relay e telefoni la confrontano con una tolleranza di 5 minuti. L'ingresso segue quest'ordine, senza dipendenze circolari:

1. **Sala d'attesa.** Il nuovo utente si presenta al relay con l'invito e firmando una challenge con la propria chiave di dispositivo: senza questa prova chiunque potrebbe presentarsi con la catena d'identità, pubblica, di un altro. Il relay verifica la firma dell'invito (conosce i dispositivi dei membri) e gli concede solo due cose: depositare la propria catena d'identità (S0; si verifica da sola, a partire dallo userId) e una **richiesta d'ingresso** con il proprio userId. Non può leggere nulla. Una richiesta scade insieme al suo invito, con la stessa tolleranza di 5 minuti (una richiesta accettata nella tolleranza deve restare visibile al proprietario); al massimo 5 richieste per invito e 10 pendenti per membro che invita (lo stesso utente che riprova non ne consuma altre), così un solo membro non può riempire la sala. Il proprietario può rifiutare una richiesta, che viene tolta. Un invito non è legato a una persona: chi lo intercetta può presentare una richiesta. Per questo il client del proprietario mostra, per ogni richiesta, quale invito ha usato, chi l'aveva emesso e un codice breve che il client del proprietario ricava da sé dallo userId della richiesta (non lo dichiara chi chiede), e che il proprietario confronta con quello che il nuovo arrivato legge sul proprio schermo prima di ammetterlo. Il codice si ricava **solo dallo userId** (non dall'invito: tutto ciò che il telefono di chi entra prende da un invito che non può controllare, chi attacca lo può far variare e cercare una coincidenza a coppie), ha almeno 60 bit (12 caratteri da un alfabeto di 32, oppure un QR con l'impronta intera) ed è ricavato con un hash lento: così nemmeno una tabella calcolata una volta per tutte trova un'identità con lo stesso codice. **La richiesta d'ingresso è firmata** dal dispositivo di chi entra e porta con sé l'invito usato; il telefono del proprietario la verifica da sé, senza fidarsi del relay: invito firmato da un dispositivo attivo di un membro attuale secondo il suo registro, per questo gruppo, non scaduto (con la tolleranza), e firma della richiesta di un dispositivo dell'identità che chiede. Una richiesta che non si verifica non viene mostrata.
2. **Ammissione.** Un dispositivo "principale" del proprietario vede la richiesta, firma `AddMember` e pubblica la nuova lista d'accesso (S1). Non firma l'ingresso se il registro ha lacune (E6) o se il gruppo ha già 20 membri (C10): lo dice al proprietario invece di firmare un AddMember senza effetto. Se una rimozione aspetta ancora la conferma, pubblica intanto, relay per relay, una lista che aggiunge il nuovo membro e lascia per ora chi è in uscita. Con più relay, la richiesta è inviata se almeno uno l'ha accettata; il telefono mostra l'esito di ciascuno.
3. **Accesso.** Il relay, che valuta lista e identità, ammette i dispositivi del nuovo membro.
4. **Storico.** Da quel momento le buste nuove hanno un wrap anche per lui; lo storico arriva nella sua casella (S7).
5. **Prima firma.** Il nuovo membro valida tutto a partire dal `groupId` legato al creatore, prende i relay solo dal registro, e **non firma né pubblica eventi del gruppo finché non ha valutato il proprio AddMember efficace**.

Chi possiede già il gruppo usa i relay di un invito solo per pubblicare il proprio checkpoint (S7) e ricevere eventi, che valida come estensione del registro che ha già; non abbandona mai un relay noto se non per un SetRelays efficace (C8). Scheda del gruppo, lista d'accesso, catene d'identità, buste ed eventi li scrive solo sui relay del proprio registro: un membro non può fargli pubblicare l'elenco dei membri su un relay che il proprietario non ha mai scelto. Un invito con una scadenza oltre 7 giorni (più la tolleranza) si rifiuta.

**Quando togliere il relay vecchio.** Durante una migrazione i client pubblicano su entrambi i relay. Prima di firmare (con la radice) il SetRelays che toglie il vecchio, il client del proprietario mostra, per ogni dispositivo attivo con un checkpoint valido sul relay vecchio, se ne ha pubblicato uno anche sul nuovo. Il criterio operativo è: tutti i dispositivi non inattivi sono passati, oppure sono trascorsi 90 giorni dall'aggiunta del relay nuovo. È un aiuto alla decisione, non una prova di completezza: chi resta indietro ritrova il gruppo con un invito.

Dopo N giorni senza relay raggiungibile, con accesso negato, o senza checkpoint di altri utenti, il client mostra "potresti essere stato spostato o rimosso: chiedi un nuovo invito a un membro".

**S9 — Manifest personale.** Serve a ritrovare gruppi e relay partendo dalle sole 24 parole, e a far conoscere a un dispositivo i gruppi in cui l'utente è entrato da un altro.

- **Contenuto:** elenco dei gruppi dell'utente, ognuno con i suoi relay (indirizzo e chiave pubblica), più un contatore; riempito a multipli di 1 KB.
- **Forma:** una busta come in S3, i cui destinatari sono i dispositivi attivi dello stesso utente **più la chiave pubblica di recupero** (I1). La firma il dispositivo che la scrive, che deve essere attivo (I5): il relay rifiuta il manifest di un dispositivo bloccato.
- **Dove:** ogni dispositivo scrive il proprio manifest, uno per dispositivo, sostituito quando il contatore cresce, (a) su tutti i relay dei propri gruppi e (b) sui relay dell'elenco iniziale dell'app che lo accettano. Un relay può accettare identità e manifest di chiunque (sono piccoli e limitati): è una scelta di chi lo gestisce.
- **Vita:** ogni dispositivo riscrive il proprio manifest per intero almeno ogni 30 giorni e a ogni cambio (gruppo nuovo, gruppo lasciato, relay cambiato). Un manifest non rinnovato da 36 mesi scade (un gruppo usato solo per le vacanze può restare fermo più di un anno). Il manifest di un dispositivo bloccato **non** viene tolto prima: per chi ha perso l'unico telefono e lo ha bloccato, è l'unica copia rimasta dell'elenco dei gruppi.
- **Lettura:** i dispositivi dell'utente e la sua radice. Chi legge fa **l'unione** dei manifest trovati su tutti i relay e di tutti i dispositivi. Ogni voce è solo un indizio: il gruppo si valida da zero come in S8. Per questo un manifest vecchio o manomesso non fa danni: al peggio manca una voce (che un'altra copia fornisce) o ce n'è una in più (che non supera la validazione). Dopo la validazione l'app separa tre cose: **gruppi attuali** (sono membro), **gruppi passati** (ne sono uscito o sono stato rimosso: restano consultabili se ho i dati) e **indizi scaduti** (gruppo o relay non raggiungibile o non valido), e riscrive il proprio manifest con i soli gruppi attuali.
- **Limite dichiarato:** serve raggiungere almeno un relay che abbia una copia. Se l'utente usa solo relay propri, non presenti nell'elenco iniziale, deve conoscerne l'indirizzo (conviene annotarlo insieme alle 24 parole) o farsi mandare un invito da un membro. Senza nessuna di queste strade l'identità si recupera, i gruppi no.
- **Indirizzi dei relay** (manifest, inviti, elenco iniziale): l'app si collega solo in `https`, senza seguire redirect, con limiti di tempo e di dimensione, a un numero limitato di indirizzi per tentativo, e mai a indirizzi di rete locale o privata, a meno che l'utente li abbia inseriti lui. Un manifest o un invito non devono poter usare il telefono per sondare la rete di casa.

**Cosa non si promette.** Consistenza forte, consegna esattamente una volta, disponibilità senza alcuna replica, completezza dimostrabile dello storico, forward secrecy, anonimato verso il relay.

## 11. Cosa vede il relay

Vede: chi fa parte di quale gruppo, gli elenchi dei dispositivi, quando qualcuno scrive, la dimensione delle buste e dei manifest. Non vede: testi, importi, quote, saldi, tipi di evento, l'elenco dei gruppi contenuto in un manifest.

## 12. Onboarding

- **Prima installazione:** l'app genera la radice, mostra le 24 parole, crea le chiavi del dispositivo, la radice firma il primo AddDevice (principale, slot 1) e viene cancellata dal dispositivo.
- **Altro dispositivo, strada A (parole sul dispositivo nuovo):** l'utente digita le 24 parole sul dispositivo nuovo; l'app ricostruisce la radice in memoria, legge catena d'identità e manifest, firma l'AddDevice e cancella la radice. È lo stesso percorso del recupero (§13).
- **Altro dispositivo, strada B (parole su un dispositivo già fidato):** il nuovo dispositivo legge prima dal telefono fidato, con un QR, lo userId dell'utente; poi mostra una **richiesta di arruolamento** (le sue chiavi pubbliche e la prova di possesso, che nomina quello userId, I2) come QR o testo. L'utente la apre su un proprio telefono, confronta il codice breve mostrato dai due schermi (almeno 60 bit, come in S8), digita lì le 24 parole; il telefono firma l'AddDevice, lo pubblica, aggiorna il proprio manifest (che ora ha un wrap per il nuovo dispositivo) e restituisce al nuovo, come QR o testo, l'AddDevice e gli indirizzi dei relay. Il nuovo dispositivo accetta solo un AddDevice firmato dalla radice di quello userId: altrimenti chi attacca potrebbe consegnargli un AddDevice della propria radice e farlo finire nella propria identità. Così le 24 parole non si digitano mai su un computer condiviso, in un browser o su un Personal Node.
- **Bootstrap dei relay:** l'app include un elenco iniziale (hostname e chiave pubblica). Raggiungibile non significa fidato: i relay di un gruppo sono solo quelli del suo registro di controllo.

## 13. Recupero

Il recupero ha tre gradini distinti, e l'app li mostra separati: **identità** (bastano le 24 parole), **gruppi** (serve un manifest, S9), **contenuti** (serve almeno un'altra replica o un backup).

| Caso | Strada |
|---|---|
| Dispositivo perso o rubato | BlockDevice con le 24 parole, da qualunque dispositivo. Le voci fuori frontiera vanno in sospeso e si confermano in blocco. Il blocco vale subito dove viene firmato; gli altri lo applicano quando lo ricevono |
| Tutti i dispositivi persi | 24 parole su installazione nuova: stessa identità, dispositivo nuovo; gruppi dal manifest; storico dagli altri membri o da un backup |
| Dispositivi e 24 parole persi | Nuova identità; il proprietario fa Rebind del posto (C10). Se chi ha perso tutto è il proprietario: §13.2 |
| Backup di sistema ripristinato o app reinstallata | Dispositivo nuovo, dopo conferma e 24 parole (I9) |
| Relay perso | I dispositivi ripubblicano dallo storico locale |
| Tutte le repliche e tutti i backup persi | Nessun recupero dei contenuti |

### 13.1. Backup

Un backup è un file, non una copia del telefono.

- **Contenuto:** gli eventi originali firmati dei gruppi dell'utente (intestazioni e payload), le catene d'identità dei membri e l'elenco dei gruppi con i relay. **Mai** chiavi di dispositivo né contatori.
- **Cifratura:** flusso cifrato di libsodium (`crypto_secretstream`, XChaCha20-Poly1305) con una chiave casuale, sigillata con `crypto_box_seal` per la chiave pubblica di recupero (I1). Il dispositivo scrive backup senza custodire alcun segreto; **solo le 24 parole li riaprono**.
- **Ripristino:** si arruola un dispositivo nuovo con le 24 parole e si importa il file. Ogni evento è validato come se arrivasse da un altro membro. Un backup vecchio dà uno storico vecchio; il resto arriva dagli altri, se c'è. Dopo l'importazione lo stato si ricalcola per intero: un backup non può far tornare in vigore una versione sostituita né togliere un blocco. Quindi "ripristinare un backup" non garantisce da solo di non perdere nulla.
- Il database locale è protetto dalla cifratura dello spazio di archiviazione del sistema operativo; il protocollo non aggiunge altro.

### 13.2. Proprietario perso

Se il proprietario perde tutti i dispositivi e le 24 parole, il gruppo continua a funzionare per spese e messaggi, ma nessuno può più aggiungere o togliere membri né cambiare relay. Rimedio previsto: un membro crea un **gruppo nuovo**, invita gli altri, e l'app vi riporta i saldi con normali spese di "riporto dal gruppo precedente", una per ogni debito residuo (più d'una se il debito supera il limite di una singola spesa), citando nella parte fissa (non nella nota, che è cancellabile) il vecchio `groupId` e i vecchi `memberId` dei due posti coinvolti, così l'abbinamento è scritto e chiunque lo può controllare. Chi controlla non si fida dell'abbinamento di chi ha scritto i riporti: ricalcola il proprio (per `userId`, più quelli a mano che conferma lui) e verifica che ogni riporto sia scritto per intero proprio su quei posti nuovi, oltre a sommare gli importi. I posti si abbinano per `userId`; per i posti senza titolare e per chi ha cambiato identità l'abbinamento lo fa a mano chi crea il gruppo. L'app scrive i riporti solo quando **tutti** i posti con un saldo hanno un abbinamento (altrimenti non ne scrive nessuno), e salta i debiti già riportati, riconosciuti dalle spese di riporto correnti con lo stesso vecchio gruppo e gli stessi due vecchi posti: così un riporto interrotto si può rilanciare senza raddoppiare nulla. Dopo il riporto l'app smette di proporre nuove voci nel gruppo vecchio; se ne arrivano comunque, il confronto si ripete e segnala la differenza. Ogni membro che possiede il vecchio gruppo confronta in automatico il riporto con i saldi che calcola da sé e segnala le differenze. Il vecchio gruppo resta consultabile. Non serve alcun tipo di evento nuovo.

## 14. Personal Node

È un normale dispositivo dell'utente, sempre acceso, di solito con ruolo "semplice", arruolato con la strada B (§12). Dà una replica permanente quando i telefoni sono spenti. Non ha ruoli speciali nel protocollo. Eventuali API, MCP o interfacce web stanno sopra di esso, con permessi espliciti e senza esporre chiavi; sono da progettare.

## 15. Stack e distribuzione

- **Client:** TypeScript, React, Capacitor; SQLite dove disponibile; libsodium. Il nucleo del protocollo (eventi, livelli 1–4, §9) è un modulo TypeScript puro, senza dipendenze da interfaccia, database e rete, eseguibile da solo per il simulatore.
- **Relay:** distribuito come **immagine Docker**: un container con un volume per i dati (SQLite) e TLS davanti. Chiunque può ospitarne uno. Il linguaggio del relay non è fissato; si raccomanda che riusi lo stesso modulo di verifica dei client.
- **Trasporto:** HTTPS/WebSocket verso il relay, dietro un adattatore. L'adattatore non deve dare per scontato che il relay sia uno solo: già la migrazione ne usa due, con pubblicazione su entrambi e deduplicazione per eventId. Tenere due relay in modo permanente non è promesso né provato nella prima versione, ma niente nel protocollo lo impedisce.

## 16. PoC: chatboard

Una board comune: tutti gli utenti ammessi vedono tutto. Configurazione minima: **un relay in Docker, tre identità, almeno cinque dispositivi, una board**, più un client senza interfaccia per ripetere gli scenari.

Criteri di accettazione:

1. Due identità su dispositivi distinti si autenticano e si scambiano un messaggio tramite il relay.
2. Destinatario offline: riceve al rientro. Riavvio del relay: nessuna busta persa.
3. Due dispositivi dello stesso utente ricevono in momenti diversi, ognuno con il proprio cursore; salvato, replicato e conteggio di distribuzione (S6) sono corretti in ogni momento, anche quando un dispositivo è inattivo.
4. Firma alterata, dispositivo non in catena o bloccato, challenge riusata: rifiuto.
5. Creazione e modifica offline, arrivo in disordine, duplicati: stessa proiezione su tutti.
6. Doppia modifica concorrente: conflitto visibile, nessuna versione persa, stessa versione mostrata da tutti.
7. Relay irraggiungibile: si scrive in locale, lo stato resta "salvato qui" e passa a "replicato" dopo il rientro.
8. Blocco di un dispositivo con le 24 parole: le sue voci fuori frontiera vanno in sospeso e si rilasciano con Accept.
9. Rimozione di un membro: le voci già testimoniate restano, le altre vanno in sospeso.
10. Relay ripristinato da backup o svuotato: i client se ne accorgono (S2) e ripubblicano.
11. Dispositivo nuovo: recupera lo storico dalla casella con client mai online insieme; lo stato dello storico (S7) è corretto.
12. App reinstallata o database ripristinato: nessuna firma finché l'utente non conferma con le 24 parole; ne esce un dispositivo nuovo.
13. Rientro con le sole 24 parole su installazione vuota, con il gruppo su un relay **non** presente nell'elenco iniziale: identità, gruppi e contenuti recuperati e mostrati come tre gradini.
14. Migrazione di relay: aggiunta del nuovo, rimozione del vecchio solo con la radice; un client rimasto offline ritrova il gruppo.
15. Quota esaurita: rifiuto esplicito del relay, l'evento resta "salvato qui" con il motivo visibile.
16. Dispositivo con fork: due repliche con rami diversi se ne accorgono dai checkpoint e si allineano.
17. Eliminazione di un messaggio: sparisce per tutti (eliminazione logica); un evento con la parte cancellabile assente è mostrato come "contenuto mancante" e non rompe nulla.
18. Ingresso di un nuovo membro secondo i cinque passi di S8, con proprietario e nuovo membro mai online insieme.
19. Un client vecchio riceve un tipo di messaggio che non conosce: lo conserva, segna la chat "da aggiornare", non blocca gli altri messaggi e smette di scrivere in quel dominio (E9).
20. Blocco di un dispositivo dopo che un altro utente ne ha citato una voce: i messaggi dell'altro utente restano validi (I7).

Diagnostica: stato del relay, lacune note, outbox, checkpoint, eventi in attesa e in sospeso con il motivo. Log correlati per eventId, senza contenuti né chiavi.

## 17. Simulatore: prerequisito, non accessorio

Regole come queste non si verificano leggendole: nelle revisioni su carta ogni giro trovava difetti nelle correzioni del precedente. Per questo le regole sono eseguite, e ogni difetto trovato diventa un test.

Ordine di lavoro: (1) nucleo in TypeScript puro; (2) simulatore; (3) relay Docker; (4) chatboard; (5) spese. **Il simulatore viene prima della chatboard.**

**Stato al 4 dicembre 2026.** Il nucleo e il simulatore esistono in [simulator/](../simulator/): coprono identità, registro, membership, quarantena, spese, pagamenti e chat, con i 64 scenari del catalogo di partenza (T01–T64) come test fissi, più i 31 nati dal simulatore e dalle review (T65–T95), gli scenari di un giro di attacco fatto con il simulatore come giudice (`simulator/test/attacco-*.test.ts`), i controesempi di una review esterna (`simulator/test/review-06.test.ts`), partite casuali con avversario in gruppi da 2 a 20 persone ed eventi malformati firmati da dispositivi veri. Il trasporto (§10, §12, §13), i crash di I9 e il recupero quando mancano informazioni (frontiera sconosciuta, relay che trattiene eventi, dati persi da tutti) sono eseguiti contro un **relay finto con il tempo simulato** (`simulator/src/sim/relay.ts`, `client.ts`, `keystore.ts`, `riporto.ts`; scenari in `simulator/test/trasporto-*.test.ts`), comprese partite casuali in cui il relay trattiene buste, torna a uno stato vecchio o perde tutto. Le storie piccole sono provate tutte entro limiti dichiarati (§17). Il simulatore non copre ancora la cifratura vera delle buste né un relay vero. I risultati sono in [SIMULATORE_RISULTATI.md](SIMULATORE_RISULTATI.md).

Il simulatore genera migliaia di storie casuali con dispositivi virtuali e a ogni storia verifica:

- **convergenza:** repliche con lo stesso insieme di eventi hanno lo stesso stato, in ogni permutazione dell'ordine di arrivo;
- **niente sparisce:** nessun evento valido di base diventa invisibile; al peggio è in sospeso e rilasciabile;
- **recupero:** da ogni stato raggiungibile l'utente rientra con le 24 parole, a condizione che esista almeno una replica;
- **saldi:** la somma è zero per ogni valuta;
- **conti rifatti da capo:** un calcolo indipendente dal valutatore ricostruisce ogni saldo, posto per posto e valuta per valuta, e deve coincidere; ogni pagamento logico conta al più una volta. Il controllo stesso è provato truccando apposta i saldi (deve accorgersene);
- **eventi malformati:** intestazioni e payload storti, schemi sconosciuti e copie alterate, firmati da membri, estranei e dispositivi senza poteri, non mandano mai in errore il calcolo e non cambiano il registro;
- **chi cita non paga:** bloccare un dispositivo o mettere in sospeso un evento non cambia mai lo stato di un evento di un altro autore che lo citava solo in `deps`;
- **consegna:** "replicato" e "raggiunto" compaiono solo con un checkpoint che copre l'evento, contenuto compreso; in ogni momento di ogni partita, "consegnato a tutti" è dichiarato solo se tutti gli altri dispositivi hanno davvero l'evento, e l'outbox si chiude solo se esiste un'altra copia;
- **rete calma:** dopo qualunque sequenza di guasti del relay (buste trattenute, caselle svuotate, ritorno a uno stato vecchio, perdita totale) e di telefoni spenti anche oltre le scadenze, quando il relay torna onesto tutti i dispositivi finiscono con gli stessi eventi e lo stesso stato, nessuno smette di firmare per un falso allarme, e la lista d'accesso torna quella del registro.

Oltre alle storie casuali, il simulatore genera **tutte** le storie piccole entro limiti dichiarati, in ogni ordine di arrivo: i difetti delle regole stanno quasi sempre in storie brevi (`simulator/src/sim/piccole.ts`). Limiti: 3 utenti (la proprietaria con due telefoni, due membri con un telefono), un gruppo che parte con 2 o 3 eventi (CreateGroup e gli AddMember iniziali), e fino a N mosse che scrivono qualcosa (4 nel cloud, di più sul PC). Ogni mossa di un telefono si fa sia con ciò che sa già (in contemporanea) sia dopo aver ricevuto dal relay tutto ciò che c'è. Le mosse sono divise in temi, perché con tutte insieme le storie crescono troppo in fretta:
- **registro:** spese, ingresso di un membro, rimozione, uscita, conferme di voci in sospeso;
- **pagamenti:** pagamenti, conferme e annullamenti, rimozione, uscita;
- **ladro:** furto del telefono di un membro, spese, pagamenti e annullamenti del ladro anche nascosti, blocco con frontiera, rimozione;
- **ladro della proprietaria:** come sopra, ma il telefono rubato è della proprietaria, e il ladro rimuove membri.

In due temi un membro è **disonesto**: conferma o annulla pagamenti che non lo riguardano, conferma da sé un pagamento fatto da lui, scrive spese dopo essere stato rimosso o essere uscito. Le storie che finiscono nello stesso stato si controllano una volta sola. Su ogni stato raggiunto valgono le regole delle partite casuali, più: per **ogni sottoinsieme** degli eventi della storia (ciò che un telefono può avere in mano se il relay consegna in un ordine qualsiasi) i conti tornano e nessun evento sparisce; a rete calma, dopo il blocco del ladro, la proprietaria riesce a rimuovere chiunque; una spesa o un pagamento di chi era già uscito o rimosso non conta, controllato senza usare i motivi assegnati dal valutatore. Le proprietà hanno i nomi del modello TLA+: Convergenza, ContiAZero, RimossiSenzaEffetto, BloccatiSenzaEffetto, RimozioneSemprePossibile, NessunBloccoPermanente.

**Il calcolo da zero è il riferimento.** La prima implementazione ricalcola tutto a ogni evento ed è volutamente ingenua. Ogni versione più veloce che verrà (calcolo incrementale, cache) deve dare lo stesso identico risultato del riferimento su tutte le storie, casuali ed esaustive.

Avversario: omette `deps`, biforca `prev`, pubblica in ritardo, usa dispositivi rubati prima e dopo il blocco; relay che omette, riordina e torna a uno stato vecchio.

### 17.1. Catalogo di regressione

Oltre alle storie casuali si mantiene un catalogo permanente: **ogni difetto trovato diventa uno scenario riproducibile con il risultato atteso**.

| # | Scenario |
|---|---|
| T01 | Installazione vuota, sole 24 parole, gruppo su relay fuori dall'elenco iniziale (S9) |
| T02 | Due dispositivi di Bob con connessioni mai sovrapposte, buste scadute, un dispositivo inattivo oltre 90 giorni (S6) |
| T03 | Scambio di checkpoint tra repliche con rami diversi di un fork; fork scoperto tardi (S5) |
| T04 | Due fonti concordi ma incomplete; fonte unica; evento valido che arriva dopo un recupero (S7) |
| T05 | Evento con la parte cancellabile assente: valido, "contenuto mancante", richiesto agli altri; versione successiva di un oggetto la cui madre non ha più il testo (§9.4) |
| T06 | Pagamento registrato da debitore e creditore in concorrenza; doppia conferma; stesso importo ripetuto davvero; annullamento (§9.2) |
| T07 | Due chiusure diverse dello stesso conflitto; chiusura parziale; modifica su un ramo già sostituito; annullamento concorrente; versione madre in quarantena; ogni permutazione di arrivo (§9.1) |
| T08 | Due dispositivi nello stesso slot; quinto dispositivo (I5) |
| T09 | Più di 16 teste: eventi Join, anche con teste create apposta da un avversario (E6) |
| T10 | Rebind concorrenti; Rebind verso un utente già presente; posto senza utente; riammissione nello stesso posto (C10) |
| T11 | Evento con due motivi di quarantena: un solo Accept non lo rilascia (K3) |
| T12 | Ingresso con proprietario e invitato mai online insieme; invito scaduto; sala d'attesa piena (S8) |
| T13 | Proprietario che scrive il registro da due dispositivi intercalando messaggi (C0, C3) |
| T14 | Crash in ognuno dei punti tra i tre passi di I9; database ripristinato |
| T15 | Backup vecchio importato su dispositivo nuovo (§13.1) |
| T16 | Valute con 0, 2 e 3 decimali; importo massimo; somme oltre 2^53 (§9.2) |
| T17 | Proprietario perso: gruppo nuovo con riporto e controllo incrociato (§13.2) |
| T18 | Blocco che lascia fuori frontiera un evento citato nelle `deps` di un altro utente: l'evento dell'altro resta valutato ed efficace (I7) |
| T19 | Accept di un evento fuori frontiera: il riferimento si verifica, si rilascia solo il motivo (a) (I7, K3) |
| T20 | Collisione di slot sul dispositivo che ha creato il gruppo: nessun evento del registro cambia stato (I5, C1) |
| T21 | Stesso utente proposto per due posti con Rebind successivi e concorrenti: mai due posti (C10) |
| T22 | Accept di una spesa che nomina un posto assente dal registro efficace: "non applicabile", nessun saldo fantasma; creare dopo il posto non la rimette in gioco: si riscrive (K3, §9.2) |
| T23 | Tipo sconosciuto di dominio seguito da eventi noti; tipo sconosciuto di struttura (E9) |
| T24 | Conflitto con 17 e con 40 teste, chiuso a tappe in ordini diversi (§9.1) |
| T25 | Stesso pagamento registrato da due dispositivi di chi riceve: contati entrambi, "possibile doppione" visibile, poi collegati (§9.2) |
| T26 | Tre registrazioni collegate per errore, annullamento, nuova registrazione (§9.2) |
| T27 | Pagamento verso un posto mai assegnato, poi Rebind: continua a contare; chi può annullarlo prima e dopo. Pagamento verso un posto rimasto vuoto dopo una rimozione: "da confermare" (§9.2) |
| T28 | Nessun checkpoint valido dei destinatari: mai "consegnato a tutti" (S6) |
| T29 | Checkpoint di chi ha l'intestazione ma non il testo: non copre l'evento, l'outbox resta aperta (S5) |
| T30 | Molti eventi d'identità del proprietario: il primo blocco di un dispositivo è sempre accettato (S0) |
| T31 | Recupero con 24 parole quando buste e checkpoint altrui non hanno wrap per il dispositivo nuovo: richiesta di storico soddisfatta giorni dopo (S7) |
| T32 | Lista d'accesso ricavata da un ramo nullo, o riportata indietro dal relay: nessun wrap a non membri, avviso, ripubblicazione (S1) |
| T33 | Due firme richieste insieme sullo stesso dispositivo: in fila su un client onesto; fork rilevato se il client è guasto (I9) |
| T34 | Backup vecchio importato: nessuna versione sostituita torna in vigore, nessun blocco sparisce (§13.1) |
| T35 | Migrazione di relay con un dispositivo che non passa mai al nuovo, e che rientra con un invito dopo la rimozione del vecchio (S7, S8) |
| T36 | Un membro firma un evento con `schemaVersion` inesistente, ammessa e non ammessa; lo stesso da un dispositivo bloccato: nessun dominio va in pausa se il proprietario non l'ha ammessa (E9) |
| T37 | Pagamento o annullamento su un posto senza titolare firmato con `auth` vecchio dopo che il posto ha ricevuto un titolare (§9.2) |
| T38 | Leave seguito da AddMember di un altro utente sullo stesso posto, con e senza RemoveMember in mezzo (C10, M1) |
| T39 | RemoveMember su ramo nullo: non ha effetto, tutti sono avvisati, il proprietario la rifà; fork creato da un dispositivo rubato e poi bloccato: il suo anello perde l'azione e il ramo onesto vince (C3) |
| T40 | Anelli onesti attaccati a un anello del ladro, che aveva anche un fratello nascosto con eventId più basso: dopo il blocco entrambi sono trasparenti e gli anelli onesti restano; `AcceptControl` di uno dei due (C3, C7) |
| T41 | Versione che nomina un posto inesistente, poi riscritta citando le sue madri; poi il posto viene creato (§9.1) |
| T42 | Accept (a) firmato da un dispositivo poi bloccato con frontiera successiva all'Accept (K3) |
| T43 | Autore che non pubblica mai la parte cancellabile di un suo evento: nessun reinvio a vuoto, caselle non riempite (S5) |
| T44 | Blocco dell'unico dispositivo e poi recupero con le 24 parole: il manifest c'è ancora (S9) |
| T45 | Relay che nasconde un BlockDevice: gli altri membri lo ridepositano e se lo scambiano (S5) |
| T46 | Dispositivo recuperato senza registro: pubblica il checkpoint cifrato per la lista e riceve lo storico (S1, S7) |
| T47 | Posto con titolare, poi rimosso, poi riassegnato: pagamenti registrati in ciascuna fase, con `auth` attuale e vecchio (§9.2) |
| T48 | Registrazione di pagamento verso un posto inesistente: esclusa, nessun saldo fantasma (§9.2) |
| T49 | Conferma di pagamento firmata da un ex titolare e rilasciata con Accept: non vale come conferma (K3) |
| T50 | Dispositivo principale rubato che prova a saltare il contatore della lista d'accesso (S1) |
| T51 | Membro che pubblica migliaia di eventi senza contenuto o di eventi radice: i checkpoint restano entro il limite e non dichiarano coperture false (S5) |
| T52 | Byte con una versione d'intestazione non ammessa dal registro: scartati da tutti; ammessa ma sconosciuta a un client vecchio: gruppo "da aggiornare" (E9) |
| T53 | Blocco senza frontiera del dispositivo con cui il proprietario ha creato e amministrato il gruppo: il CreateGroup resta efficace, un secondo blocco con frontiera ripristina il resto, nessuna lista che toglie utenti viene pubblicata da sola, nemmeno da un altro dispositivo del proprietario con lo storico completo (C0, I7, S1) |
| T54 | Secondo CreateGroup con gli stessi dati firmato da un dispositivo principale rubato: è un altro gruppo (C0) |
| T55 | `BlockDevice` che cita un evento d'identità di tipo sconosciuto: un client vecchio lo applica subito (E9, I3) |
| T56 | Registrazione annullata da chi paga mentre chi riceve la collega a una già contata: quella contata continua a contare. Tre registrazioni collegate a una centrale, poi annullata la centrale: contano una volta. Annullata la sola registrazione confermata di una coppia collegata: l'altra conta (§9.2) |
| T57 | Accept di un messaggio innocuo in sospeso che cita una spesa in sospeso di un altro: la spesa resta in sospeso (K3) |
| T58 | Due Leave concorrenti da due dispositivi; Leave e RemoveMember concorrenti; Leave con `auth` vecchio da un dispositivo rimasto indietro: l'intervallo non si sposta, i testimoni rilasciano ciò che gli altri avevano già visto (M1, K2b) |
| T59 | Due `SetAllowedTypes`, uno dei quali perde e poi riacquista l'azione: l'elenco in vigore è sempre l'unione (C6) |
| T60 | Radice che firma con più di 16 teste note, con e senza Join preparati dal dispositivo; anello firmato dalla radice da un dispositivo rimasto indietro: non vince per diritto (E6, C3) |
| T63 | Checkpoint di un membro che attribuisce a un altro dispositivo una testa inventata: quel dispositivo continua a firmare (I9) |
| T64 | Evento che cita un evento di un altro gruppo; CreateGroup con `deps`; evento non CreateGroup con `auth` nullo: scartati (C0) |
| T61 | Modifica di un messaggio che cita come madre un'eliminazione: resta eliminato; versione che cita due oggetti distinti: esclusa (§9.1, §9.3) |
| T62 | Lista d'accesso senza il proprietario, o prima lista con contatore diverso da 0: rifiutate dal relay (S1) |

**Scenari aggiunti dal simulatore, dal giro di attacco e dalla review esterna** (già test fissi in `simulator/test/trovati.test.ts`, `attacco-*.test.ts`, `review-06.test.ts`, `trasporto-*.test.ts` e `review-interna.test.ts`):

| # | Scenario |
|---|---|
| T65 | Decisione onesta rifatta sopra un anello del ladro, poi blocco con frontiera: nessun anello onesto diventa nullo (C3) |
| T66 | Ladro che scambia i posti di due membri; spesa scritta nel frattempo; blocco: la spesa non passa all'altra persona, è "non applicabile" (§9.2) |
| T67 | Ladro che mette un intruso nel posto di un membro; il proprietario toglie l'intruso; blocco: il membro vero resta (C10, `atteso`) |
| T68 | Senza ladro: telefono perso, decisione rifatta, poi AcceptControl delle decisioni del telefono perso: la decisione rifatta non colpisce chi è arrivato dopo (C10) |
| T69 | Voce che nomina un posto inesistente; il proprietario crea dopo quel posto: la voce resta fuori, e un pagamento mai confermato non conta (§9.1, §9.2) |
| T70 | Riammissione sullo stesso posto contro riammissione su un posto nuovo, poi blocco (C10) |
| T71 | Anello del ladro usato come `auth` da contenuti onesti: dopo il blocco valgono nel punto giusto del registro (C7) |
| T72 | Annul di un anello, poi secondo blocco con una frontiera che lo comprende: resta senza azione (C2) |
| T73 | Anello firmato con le 24 parole con più di 16 teste: il dispositivo pubblica prima i Join, l'anello conosce tutto (E6) |
| T74 | Contenuto con `auth` su un anello del ladro ma che cita anelli veri più recenti: vale nel punto più recente che conosceva (C7) |
| T75 | Copie dello stesso evento con e senza parte cancellabile, con parte alterata, con firma falsa, in ogni ordine: resta la più completa (E2) |
| T76 | Conferma di una registrazione non applicabile con `stessoDi` verso una valida: quella valida resta da confermare (§9.2) |
| T77 | Tipo noto con schema sconosciuto: `PaymentRecorded` fuori dai conti, `Leave` senza effetto, `BlockDevice` e `AddDevice` opachi (E9) |
| T78 | Accept "fino a qui" firmato da un altro utente: rilascia solo il bersaglio (K3) |
| T79 | Modifica che non appartiene a nessun oggetto: elencata tra le versioni orfane (§9.1) |
| T80 | Valute e posti con nomi ostili (`constructor`, `__proto__`): valuta rifiutata, posto trattato come gli altri (§9.2) |
| T81 | Stessa persona tolta e rimessa sullo stesso posto da un telefono perso, decisione rifatta, poi AcceptControl (C10) |
| T82 | Ventunesimo membro: AddMember e Rebind senza effetto, posto senza titolare ancora creabile (C10) |
| T84 | "Fino a qui" su una catena con una decisione del registro o un Leave in mezzo: rilascia anche ciò che viene prima (K3) |
| T85 | Nuovo titolare che prova a collegare un pagamento suo a uno del titolare precedente: restano due pagamenti (§9.2) |
| T86 | Gruppo di cui manca il CreateGroup: eventi in attesa e lacuna dichiarata (S7) |
| T83 | Intestazione malformata o famiglia inesistente, firmata da un membro: scartata con il motivo, nessuno va "da aggiornare" (E2) |
| T87 | Relay che perde tutto: il proprietario rimette scheda e lista, gli altri identità e checkpoint, lo storico torna dalle caselle (§13) |
| T88 | Prenotazione della risposta a una casella seguita dal silenzio: decade dopo 60 secondi e non si può ripetere (S7) |
| T89 | Blocco senza frontiera dopo un recupero, poi secondo blocco con la frontiera; frontiera che indica un evento non ricevuto: lacuna dichiarata (I7) |
| T91 | Avviso di rimozione: chi viene tolto trova in casella il registro fino alla propria uscita e nulla di successivo; nessun avviso a un intruso (S1) |
| T92 | Riporto con le etichette giuste ma scritto sui posti nuovi sbagliati, o modificato dopo: scoperto dal controllo incrociato (§13.2) |
| T93 | Copia alterata di un evento d'identità depositata sul relay; catena d'identità lunga in sala d'attesa e dopo un relay perso (S0) |
| T94 | Evento che dichiara un dispositivo come autore con firma falsa: non lo ferma al riavvio; firma con eventi Join interrotta a metà (I9) |
| T95 | Sessione senza challenge firmata, richiesta d'ingresso a nome altrui, date e mittenti falsi verso il relay: rifiutati (S1, S7, S8) |
| T90 | Relay che trattiene buste e caselle a un solo dispositivo: nessuna consegna dichiarata a vuoto, lacuna nota a chi è indietro, riallineamento quando smette (S5, S6) |

## 18. Punti aperti e rischi noti

| Tema | Stato |
|---|---|
| Versione d'intestazione nota ma non ammessa | E9 la scarta anche per un client che la conosce. Il simulatore conosce solo la versione 1, quindi il caso non si presenta ancora: il controllo va scritto e provato quando nascerà la versione 2 |
| Regole di trasporto (§10, §12, §13) | Eseguite contro un relay finto con il tempo simulato: tutti gli scenari del catalogo e partite casuali con un relay che trattiene, torna indietro e perde tutto. Mancano: la cifratura vera delle buste, un relay vero, e un giro di attacco dedicato |
| Avviso di rimozione | Arriva ai dispositivi che l'utente aveva al momento della rimozione (S1). Un dispositivo arruolato dopo non lo riceve: vede solo l'accesso negato (S8). Se il relay perde i dati prima che l'avviso sia ritirato, l'avviso è perso |
| Manifest svuotato dal ladro prima del blocco | Chi ha in mano l'unico dispositivo di un utente può riscriverne il manifest vuoto finché non viene bloccato: i gruppi si ritrovano allora solo con un indirizzo annotato o un invito (S9) |
| Firme di trasporto | Buste, checkpoint e manifest portano la firma del mittente nella specifica; nel simulatore l'autenticità è data dalla sessione con il relay, quindi un relay che *falsifica* un checkpoint non è ancora simulato |
| Checkpoint bugiardo | Un membro può dichiarare per un altro dispositivo una testa inventata: non ferma nessuno (I9), ma gli altri vedono "con lacune note" finché quel checkpoint non viene sostituito o scade |
| `atteso` (C10) e impronta dei posti (§9.2) | Eseguite, provate su partite casuali e con i casi mirati di una review esterna; un giro di attacco dedicato resta da fare |
| Stessa persona tolta e rimessa sullo stesso posto | `atteso` e l'impronta dicono *chi* occupa il posto, non *da quando*: una decisione "tolgo Bruno" scritta durante la sua prima permanenza può colpire la seconda. Accettato: la persona è quella che il proprietario voleva togliere; nessun altro viene toccato (T81) |
| Recupero con informazioni mancanti | Provato con il relay finto: blocco senza frontiera (tutto ciò che viene da quel dispositivo resta in sospeso, uguale per tutti, finché un secondo blocco non indica la frontiera), frontiera che indica un evento non ricevuto (lacuna dichiarata), relay che trattiene eventi a un dispositivo (chi è indietro lo vede dai checkpoint altrui). Non si promette convergenza tra repliche con insiemi diversi, né il recupero di eventi persi da tutti: in quel caso nessuna lacuna è *nota*, ed è il motivo per cui lo stato non dice mai "completo" |
| "Replicato" | È un'attestazione di un altro dispositivo, non una prova che i dati siano conservati (S5) |
| Checkpoint in gruppi longevi | Il numero di dispositivi storici non ha tetto: dopo anni l'elenco delle teste può superare i 64 KB anche senza fork. Prima della specifica dei byte va previsto un checkpoint a pagine, o un riepilogo dei soli dispositivi attivi più un inventario dello storico su richiesta |
| Buste vecchie dopo una rimozione | Chi viene rimosso non può aprire le buste nuove, ma può ancora scaricare e aprire quelle scritte per lui quando era membro, finché non scadono sul relay. La rimozione non rende illeggibile a posteriori ciò che era stato cifrato per lui |
| Costo del calcolo da zero | Il passato causale di ogni evento occupa memoria che cresce col quadrato dello storico. Va bene per il riferimento; la versione veloce andrà verificata contro di esso (§17) |
| Chi blocca il proprio telefono ritira ciò che ha scritto da lì | Il protocollo non distingue un furto da una scusa (I7): anche un ex membro può bloccare il proprio telefono con "non accetto nulla" e far sparire le sue conferme e i suoi annullamenti. Accettato perché il blocco è firmato con le 24 parole e visibile a tutti: l'app deve mostrarlo ("Bruno ha ritirato N atti dopo essere uscito") |
| Decisioni e voci scritte guardando il mondo del ladro | Dopo il blocco non colpiscono più la persona sbagliata, ma restano senza effetto o "non applicabili" e **vanno rifatte a mano**: l'app deve mostrarle (C3, §9.2) |
| Riammissione con un posto nuovo | Se il proprietario riammette una persona con un `memberId` nuovo invece del suo, le voci scritte su quel posto nuovo possono risultare non applicabili dopo un blocco e vanno riscritte (C10: il client riusa il posto) |
| Segreti già usciti | Limite di fondo, non rimediabile: finché un dispositivo non riceve un blocco continua a cifrare anche per il dispositivo rubato e a fidarsi delle sue voci. Il blocco però viaggia dentro ogni busta di chi lo conosce (S3): un telefono rimasto all'oscuro lo riceve con il primo evento scritto da chi sapeva, e da lì non rispedisce più nulla al telefono bloccato. Il blocco toglie gli effetti a posteriori; non può far "dimenticare" al ladro ciò che ha già letto |
| Doppio pagamento registrato due volte da chi riceve | Il protocollo lo segnala ma lo conta finché una persona non interviene (§9.2) |
| Client non aggiornati | Un tipo nuovo di un dominio ferma la scrittura in quel dominio sui client vecchi finché non si aggiornano (E9) |
| Cancellazione fisica | Rimandata (§9.4). Nella prima versione i dati "eliminati" restano sui dispositivi |
| Rebind fatto a torto dal proprietario | Nessun rimedio autonomo per chi lo subisce (C10) |
| Rimozione finita su un ramo perdente del registro | Non vale finché il proprietario non la rifà; tutti sono avvisati (C3, C4) |
| Blocco senza frontiera del dispositivo con cui il proprietario amministrava | Finché il proprietario non firma un secondo blocco con la frontiera, membri e contenuti restano in sospeso: visibili, non persi (I7) |
| Leave tardivo di chi è già stato rimosso | Nessun effetto sui conti: un Leave pesa solo sulle voci che lo conoscono (K2b), quindi non toglie valore a voci e conferme già scritte. Se firmato senza sapere della rimozione chiude il soggiorno (M1), altrimenti resta senza effetto |
| Pagamenti verso chi è uscito o è stato rimosso | Restano "da confermare" finché il posto non ha di nuovo un titolare (§9.2) |
| Chiavi "non esportabili" | libsodium tiene le chiavi nella memoria dell'app: va verificato, per ogni piattaforma, come custodirle in modo che non escano dal dispositivo né finiscano in un backup |
| 24 parole necessarie per aggiungere e bloccare dispositivi | Scelta voluta. Se il foglio non è a portata di mano il blocco tarda; il danno è limitato perché la frontiera vale anche a posteriori |
| Digitare le 24 parole su un telefono | Il telefono deve essere fidato in quel momento. Mai nel browser o su dispositivi condivisi (strada B, §12) |
| Spareggio per eventId in C3 | Unico rimasto. Vale solo tra anelli con azione scritti senza sapere l'uno dell'altro; il perdente è nullo e si rifà. Un dispositivo rubato del proprietario, prima del blocco, può provocarlo apposta |
| Furto di un dispositivo principale del proprietario prima del blocco | Può aggiungere e rimuovere membri finché non è bloccato, **in silenzio**: gli basta accodare la sua decisione alle ultime oneste, senza provocare alcun fork visibile. Le voci oneste scritte nel frattempo sui posti che ha toccato diventano "non applicabili" dopo il blocco e vanno riscritte. Si rimedia con frontiera e Annul |
| Posto senza persona, poi assegnato | Finché il posto non ha mai avuto un titolare nel registro efficace, i pagamenti verso di lui contano appena registrati e chiunque può annullarli (M3); un annullamento resta definitivo anche dopo l'arrivo del titolare, che registra un pagamento nuovo. Se la prima assegnazione era di un dispositivo poi bloccato, conta l'assegnazione rifatta |
| Modifiche tardive che riaprono un conflitto chiuso | Accettato (§9.1): visibile, mai silenzioso |
| Gruppo di due | Nessun terzo testimone; lo storico si confronta con una sola fonte |
| Scoperta dei gruppi senza alcun relay con una copia del manifest | Nessun recupero dei gruppi finché non si ottiene un indirizzo o un invito (S9) |
| Contatore nel keystore | Da verificare su Android, iOS e browser che non torni indietro con un ripristino; per questo esiste la seconda difesa di I9 |
| Vice, passaggio di proprietà, più relay permanenti, rotazione delle chiavi, poteri delegati ai dispositivi | Fuori dalla prima versione |
| Allegati | Previsti nella parte cancellabile; formato e trasporto non definiti |
| Profilo (nome, foto) | Citato tra i dati cancellabili, ma il tipo di evento non è ancora definito. Per i canali di pagamento c'è una proposta, non in vigore: [PROPOSTA_CANALI_PAGAMENTO.md](PROPOSTA_CANALI_PAGAMENTO.md) |
| Chi esce con Leave | Resta nella lista d'accesso del relay finché il proprietario non libera il posto: riceve buste che non può aprire, perché i wrap seguono il registro |
| Messaggi dopo un Rebind | Chi rientra con un'identità nuova non può più modificare i propri vecchi messaggi (§9.3) |
| Riepiloghi periodici per storici lunghi | Non progettati |
| Verifiche di libreria | Verifica Ed25519 rigorosa in libsodium; funzioni disponibili nella build standard di libsodium.js (`crypto_box_seal`, `crypto_secretstream`); derivazione di radice e chiave di recupero dalle 24 parole |
| Anti-spam e moderazione della board pubblica | Fuori dal protocollo |
| Audit crittografico indipendente | Necessario prima di gestire soldi veri. Le revisioni esterne ricevute finora sono documentali, non audit |

## 19. Limiti predefiniti

Sono **limiti di trasporto**, applicati dal relay o dal client per difendersi dagli abusi. Non sono regole di validità, salvo dove indicato: un evento autentico e completo vale anche se è arrivato aggirando un limite.

| Cosa | Limite | Natura |
|---|---|---|
| Intestazione / payload di un evento | 8 KB / 64 KB | validità (E8) |
| `deps` / `refs` per evento | 16 / 16 | validità (E1, E6) |
| Quote di una spesa | 64 | validità (§9.2) |
| Posti con un titolare | 20 | validità (C10) |
| Importo | 10^12 unità minime | validità (§9.2) |
| Wrap per busta | 64 | formato (S3) |
| Scadenza di una busta | da 7 a 90 giorni, predefinita 90 | trasporto (S2) |
| Checkpoint: scadenza / dimensione | 90 giorni / 64 KB | trasporto (S5) |
| AddDevice per utente | 8 ogni 30 giorni | trasporto (S0) |
| Blocchi ulteriori dello stesso dispositivo | 4 ogni 30 giorni | trasporto (S0); il primo è sempre accettato |
| Buste per dispositivo / per utente | 600 l'ora / 5 000 al giorno | trasporto (S2); nessuna quota comune al gruppo, che un solo membro potrebbe esaurire |
| Casella dello storico | 200 MB per (utente scrivente, casella) | trasporto (S7) |
| Richieste d'ingresso | 5 per invito, 10 pendenti per membro che invita | trasporto (S8) |
| Validità di un invito | al massimo 7 giorni | trasporto (S8) |
| Manifest | 16 KB; rinnovo ogni 30 giorni; scadenza 36 mesi | trasporto (S9) |

Gli elenchi di ogni autore in un checkpoint hanno un tetto (S5), ma il numero di autori no: crescono con gli autori storici le teste, gli elenchi dei testi mancanti (fino a 64 per autore) e le catene d'identità riassunte. Con molti autori, ciascuno con molti testi cancellati, il riepilogo può superare i 64 KB (per esempio 28 telefoni con 64 testi mancanti ciascuno): il relay lo rifiuta e il telefono avvisa; il riepilogo a pagine è tra i lavori aperti (§18). Anche le teste di un dispositivo che produce fork a ripetizione crescono: se il checkpoint supera i 64 KB la replica omette le teste di quel dispositivo, cioè dichiara di non coprire nulla di suo, e lo segnala; non dichiara mai una copertura che non ha. Il dispositivo che biforca è già segnalato da E4 e va bloccato dal suo titolare. I numeri di questa tabella sono punti di partenza da tarare con il prototipo.
