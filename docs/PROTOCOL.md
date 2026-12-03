# SaggiaDivisione — Specifica del protocollo distribuito

**Versione:** 0.4 — bozza, 3 dicembre 2026
**Stato:** regole riviste dopo la review indipendente della 0.3 ([testo](../reviews/2026-12-03-protocol-v0.3-review.md), [decisioni punto per punto](../reviews/2026-12-03-protocol-v0.3-review-decisioni.md)). **Nessuna parte di questa versione è verificata.** Le regole nuove o cambiate nella 0.4 non sono mai state attaccate, nemmeno su carta. Non è una specifica wire interoperabile. Il passo successivo è il simulatore (§17), non altra carta.

Le spiegazioni senza gergo sono in [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md), [GUIDA_CHATBOARD.md](GUIDA_CHATBOARD.md) e [GUIDA_SPESE.md](GUIDA_SPESE.md). La sintesi è in [PROTOCOL_OVERVIEW.md](PROTOCOL_OVERVIEW.md). L'elenco compatto delle regole, in inglese, è in [REGOLE_CONSOLIDATE.md](REGOLE_CONSOLIDATE.md). Le differenze rispetto alla 0.3 sono in §19.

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

## 4. Eventi (livello 0)

**E1 — Struttura.** Evento = intestazione firmata + payload separato. L'intestazione contiene **tutto ciò che serve a ricostruire la struttura**; il payload contiene solo dati applicativi. Intestazione in CBOR ristretto con chiavi intere:

- `version`, `suite`, `groupId`, `signerType` (device | root), `deviceId`;
- `seq`, `prev` (hash dell'evento precedente dello stesso dispositivo nello stesso gruppo);
- `deps` (hash di teste note, E6);
- `auth` (hash di un evento del registro di controllo, C0);
- `refs` (hash degli eventi che questo evento prende di mira: dispositivo bloccato, evento confermato o annullato, versioni di una spesa o di un messaggio che si sostituiscono; massimo 16);
- `type` + `schemaVersion`;
- `payloadHash` (hash della parte fissa del payload) e, facoltativo, `erasableHash` (hash della parte cancellabile, §9.4);
- `createdAt` (solo informativo).

Gli eventi firmati dalla radice non hanno `seq`/`prev`: la radice è offline e non tiene stato. Due eventi radice non sono mai un "fork".

**E2 — Identificatore e firma.** `eventId = BLAKE2b-256(contesto || byte dell'intestazione)`. Firma Ed25519 su `(prefisso del tipo || eventId)`. Prefissi distinti per: evento, challenge del relay, busta, checkpoint, lista d'accesso, invito, manifest, richiesta di arruolamento. I byte ricevuti non si riserializzano mai.

**E3 — Niente orologi.** Nessun clock di Lamport sul filo. L'orario fisico non decide nulla.

**E4 — Fork di dispositivo.** Due eventi dello stesso dispositivo con lo stesso `prev` si conservano entrambi come eventi distinti; il dispositivo viene segnalato.

**E5 — Passato causale.** Il passato causale di un evento è la chiusura transitiva su `prev ∪ deps ∪ auth ∪ refs`. **Si calcola dalle sole intestazioni.** Un payload che cita come bersaglio un hash assente da `refs` rende l'evento invalido. **Attenzione:** il passato causale è dichiarato da chi firma, e un attaccante può dichiarare di sapere meno di quanto sa. Un'omissione voluta non si distingue da una vera ignoranza; per questo nessuna regola deve premiare chi omette, e il simulatore lo verifica (§17).

**E6 — Sequenze e deps.** `seq` parte da 0 con `prev = null`; un evento con `seq ≠ prev.seq + 1` è invalido. Un autore deve coprire **tutte** le teste che possiede: `deps` = le teste possedute, escluso il proprio `prev`, al massimo 16. Se le teste sono più di 16, il dispositivo pubblica prima uno o più eventi vuoti di tipo `Join`, concatenati tramite `prev`, ognuno con al massimo 16 teste, finché ne restano al massimo 16 per l'evento vero. Gli eventi firmati dalla radice non hanno il tetto di 16. Solo eventi **valutati** (E7) possono comparire in `deps`, `auth`, `refs` e nei checkpoint.

**E7 — In attesa.** Un evento si valuta solo quando tutto il suo passato causale è posseduto (bastano le intestazioni) e valutato. Fino ad allora è **in attesa**: conservato, mostrato come "mancano dati", senza effetto in alcun livello, e le dipendenze vengono richieste.

**E8 — Codifica.** Contesti e prefissi sono costanti ASCII di 16 byte, concatenate. Decoder rigido: decodifica, ricodifica canonica, confronto dei byte; ogni differenza (chiavi duplicate, interi non minimi, lunghezze indefinite, chiavi sconosciute, numeri in virgola mobile) è un rifiuto. Gli oggetti firmati che non sono eventi si firmano su `prefisso || BLAKE2b-256(prefisso || byte canonici senza il campo firma)`. Limiti: intestazione al massimo 8 KB, payload al massimo 64 KB. I vettori di test fanno parte della specifica.

**E9 — Versioni sconosciute.** Un evento con `version`, `suite`, `type` o `schemaVersion` che il client non conosce resta in attesa con l'avviso "serve aggiornare l'app", e con lui ciò che ne dipende. Non è mai scartato.

## 5. Identità (livello 1)

**Nella 0.4 questo livello è stato ridotto all'osso: tutti gli eventi d'identità sono firmati dalla radice.** Nessun dispositivo può aggiungere o bloccare un altro dispositivo. Spariscono quindi i dispositivi "admin" con poteri sugli altri, i blocchi incrociati, le conferme e le regole sui dispositivi "figli": erano la parte che aveva ceduto a ogni giro di attacco. Il prezzo è dichiarato: per aggiungere o bloccare un dispositivo servono le 24 parole.

Ogni utente ha una **catena d'identità**: un insieme a sé (`groupId := userId`) di eventi firmati dalla radice, conservato in chiaro sui relay (S0) e letto dai membri di ogni suo gruppo. Poiché un dispositivo esiste se c'è la sua aggiunta ed è bloccato se c'è il suo blocco, **il livello 1 non dipende dall'ordine degli eventi**.

**I1 — Radice.** Dalla frase di 24 parole si derivano, con contesti distinti: la chiave radice di firma, tenuta offline, e la **chiave di recupero** (X25519), la cui parte pubblica serve a sigillare manifest e backup che solo le 24 parole riaprono. `userId = hash(chiave pubblica radice)`. Nessuna rotazione della radice. Gli eventi d'identità citano in `deps` tutte le teste d'identità note.

**I2 — AddDevice**(chiave di firma, chiave di cifratura, `slot` ∈ 1..4, ruolo ∈ {principale, semplice}, chiave pubblica di recupero, prova di possesso firmata dal dispositivo). Valido solo se firmato dalla radice. Il ruolo **non** dà poteri sull'identità: "principale" significa soltanto che, nei gruppi di cui l'utente è proprietario, quel dispositivo può scrivere il registro di controllo (C1).

**I3 — BlockDevice**(bersaglio in `refs` = hash dell'AddDevice, `frontiers` = mappa per gruppo → hash evento, anche parziale o vuota). Valido solo se firmato dalla radice. Il blocco non si annulla mai. Le chiavi della mappa sono `H(groupId || nonce del blocco)`, così la catena non rivela l'elenco dei gruppi; le frontiere non fanno parte del passato causale.

**I4 — Soppressa** (blocchi incrociati: non possono più esistere).

**I5 — Stato dei dispositivi.** Un dispositivo è **valido** se esiste il suo AddDevice firmato dalla radice con prova di possesso corretta; è **bloccato** se esiste un BlockDevice che lo cita. Per ogni `slot`, se c'è un solo dispositivo valido non bloccato, quello è **attivo**; se ce n'è più di uno, sono tutti **in eccesso** finché l'utente non ne blocca. Un dispositivo in eccesso non riceve wrap e non accede al relay; i suoi eventi restano validi. Lo slot è una regola di risorse, non di validità, e solo chi ha le 24 parole può creare una collisione.

**I6 — Soppressa.**

**I7 — Frontiera e insieme accettato.** Per gruppo: l'insieme accettato di un dispositivo bloccato sono i suoi eventi antenati-o-uguali all'hash di frontiera lungo la sua catena `prev` in quel gruppo. Con più blocchi dello stesso dispositivo si intersecano gli insiemi dei blocchi che citano il gruppo; se nessuno lo cita, o l'evento di frontiera non è posseduto, l'insieme è vuoto. Gli eventi di un dispositivo bloccato fuori dall'insieme accettato si ignorano anche per ogni fine strutturale: non generano la segnalazione E4 e non incidono su C3. Un blocco senza frontiera è lecito (serve quando si blocca in fretta da un dispositivo che non ha ancora lo storico): le voci si recuperano poi in blocco con `Accept(deviceId, fino a hash)` (K3).

**I8.** La chiave di cifratura è fissata nell'AddDevice per tutta la vita del dispositivo. Chi vuole una chiave nuova aggiunge un dispositivo e blocca il vecchio.

**I9 — Reinstallazione, ripristino, crash.** Chiavi e contatore sono legati al dispositivo (non esportabili, esclusi dai backup). Il keystore di sistema conserva, accanto alle chiavi, un contatore (ultimo `seq` firmato per gruppo). Ogni firma segue tre passi, in quest'ordine:

1. transazione nel database: evento + voce di outbox;
2. scrittura del contatore nel keystore;
3. pubblicazione.

All'avvio, per ogni gruppo:

| Stato trovato | Significato | Azione |
|---|---|---|
| database = contatore | normale, oppure crash tra 2 e 3 | ripubblica dall'outbox (i duplicati si riconoscono dall'eventId) |
| database = contatore + 1 | crash tra 1 e 2 | completa il passo 2, poi pubblica |
| database più indietro del contatore, mancante o illeggibile | database vecchio ripristinato | **non firma nulla**, avvisa l'utente |
| contatore mancante, o database avanti di più di 1 | anomalia | **non firma nulla**, avvisa l'utente |

Seconda difesa, perché non tutte le piattaforme garantiscono che il contatore non torni indietro con un ripristino (§18): prima della prima firma dopo l'avvio, se il relay è raggiungibile, il dispositivo confronta il database con il proprio ultimo checkpoint; se il checkpoint mostra eventi propri che il database non ha, non firma. Dallo stato "non firma" si esce solo con conferma esplicita e con le 24 parole: il dispositivo ritira le chiavi e si arruola come dispositivo NUOVO; la stessa sessione blocca il vecchio. Database ripristinato senza chiavi: stessa strada; gli eventi del database si riusano dopo averli validati di nuovo.

## 6. Registro di controllo (livello 2)

Uno per gruppo, **lineare**.

**C0 — Catena del registro.** Il registro ha una catena propria, distinta dalla catena `prev` dei dispositivi. Per un evento del registro, `auth` è il **predecessore nel registro**. Per ogni altro evento, `auth` è la testa del registro nota all'autore. Il primo evento è `CreateGroup(userId del creatore, sale casuale, memberId del creatore, relay, tipi ammessi)`, con `auth = null`; `groupId = BLAKE2b-256(contesto || userId del creatore || sale)`. Così il proprietario può scrivere il registro da più dispositivi e intercalare eventi di contenuto senza ambiguità: `prev` dice cosa ha scritto quel dispositivo, `auth` dice a quale punto del registro ci si attacca.

**C1 — Chi scrive.** Solo il proprietario, cioè l'utente che ha creato il gruppo, tramite un suo dispositivo attivo con ruolo "principale" o tramite la radice. Tipi del registro: `CreateGroup`, `AddMember(memberId, userId facoltativo)`, `RemoveMember(memberId)`, `SetRelays`, `SetAllowedTypes`, `Rebind(memberId → nuovo userId)`.

**C2 — Annotazioni fuori registro.** `AcceptControl(hash)` e `Annul(hash)` (solo radice del proprietario) e `UndoRebind(hash del Rebind)` (C10) non sono anelli del registro: hanno il bersaglio in `refs`, citano la testa tramite `auth`, non creano mai fork e contano ovunque si trovino. Annul prevale sempre su AcceptControl.

**C3 — Fork** = due eventi del registro con lo stesso `auth`. Si valuta dopo C5, dall'inizio del registro in avanti. A ogni fork: (1) tra i figli dello stesso predecessore, è inefficace quello il cui passato causale contiene un fratello o un discendente di un fratello (l'autore conosceva l'altro ramo e ha biforcato lo stesso); (2) tra i rimanenti, uno firmato dalla radice batte quelli dei dispositivi; (3) poi vince l'eventId più basso; (4) i rami perdenti sono nulli: non hanno effetto, sono mostrati al proprietario come "da rifare", e tutti i membri sono avvisati. Eccezione: un `RemoveMember(M)` su un ramo nullo resta efficace contro M, salvo che esista un AddMember(M) efficace che ha quella rimozione nel proprio passato causale. Il punto (3) è l'unico spareggio per hash rimasto: riguarda solo due dispositivi dello stesso proprietario, e il perdente si rifà.

**C4.** La rimozione vince su un'aggiunta concorrente dello stesso membro; per riammettere serve un AddMember che abbia la rimozione nel passato causale.

**C5.** Gli eventi del registro firmati da un dispositivo sconosciuto, non "principale", o bloccato e fuori dall'insieme accettato, sono inefficaci; AcceptControl li rende efficaci, Annul li rende non accettabili per sempre. Se un AddMember è inefficace, annullato o nullo, i contenuti di quel membro vanno in quarantena (K2c), non vengono cancellati.

**C6.** I tipi di evento ammessi si valutano nello stato di controllo indicato da `auth`.

**C7.** Se `auth` punta a un evento di controllo nullo o inefficace, vale come se puntasse all'ultimo antenato efficace; se in quello stato l'autore non era membro, l'evento va in quarantena (K2c).

**C8 — Relay.** `SetRelays` elenca al massimo 2 relay e deve condividerne almeno uno con l'elenco in vigore al predecessore. Un SetRelays che toglie un relay è efficace solo se firmato dalla radice del proprietario.

**C9.** Il proprietario non può uscire né essere rimosso, e il suo posto non può essere ricollegato.

**C10 — Posti e Rebind.** Ogni membro ha un `memberId` (il posto nel gruppo), casuale, assegnato dall'AddMember. Un posto può non avere alcun utente (persona senza app). La storia di un posto è la sequenza, lungo il registro efficace, degli utenti a cui è stato collegato.

- `Rebind(memberId → U2)` è efficace solo se U2 non occupa già un altro posto del gruppo e il posto non è quello del proprietario. Da quel punto del registro il titolare è U2; il titolare precedente U1, se c'era, smette di essere membro come per una rimozione (i suoi eventi successivi seguono K2b).
- Due Rebind concorrenti sono un fork del registro: decide C3, non servono regole in più.
- `UndoRebind`, firmato dalla radice di U1 (il titolare sostituito), annulla quel Rebind: l'intervallo di U1 prosegue come se non fosse mai stato chiuso, e gli eventi di U2 su quel posto vanno in quarantena (K2d). Un UndoRebind è definitivo per quel Rebind. Serve a chi viene sostituito contro la propria volontà e ha ancora le 24 parole; chi le ha perse davvero non può firmarlo, ed è giusto così.
- Un evento di contenuto è attribuito al posto che il suo autore occupava nello stato di controllo indicato da `auth`. Il `memberId` non cambia mai: per questo debiti e crediti sopravvivono al cambio di identità.

## 7. Membership (livello 3)

**M1.** La membership di un utente è un insieme di intervalli: ognuno comincia a un AddMember o Rebind efficace verso quell'utente e finisce alla prima rimozione efficace (compresa l'eccezione di C3), al primo Rebind efficace che lo sostituisce, o al primo Leave efficace. Uscita e rimozione non cancellano debiti né crediti.

**M2 — Leave.** È un evento di livello 3, non di contenuto. È efficace se: firma valida; dispositivo valido e (non bloccato, oppure il Leave è nell'insieme accettato); autore membro nello stato di controllo del proprio `auth`; autore diverso dal proprietario. Chiude l'intervallo individuato da `auth`. Non va mai in quarantena e non è mai bersaglio di un Accept.

**M3 — Partecipanti senza app.** Spese e saldi sono legati al `memberId`, non alla chiave. Per un posto senza utente agisce chiunque nel gruppo (§9.2).

## 8. Contenuti e quarantena (livello 4)

**K1 — Validità di base.** Firma valida; dispositivo valido nella catena d'identità dell'autore (se l'AddDevice non è ancora posseduto l'evento resta in attesa); tipo ammesso (C6); `groupId` firmato uguale al gruppo di ricezione; un AddMember o Rebind verso l'autore nel passato causale (altrimenti l'evento è invalido e mostrato come "da un non membro").

**K2 — Motivi di quarantena** (evento visibile, conservato, fuori dai saldi):

- (a) evento di un dispositivo bloccato, fuori dall'insieme accettato;
- (b) evento di un membro M il cui `auth` cade in un intervallo chiuso da R (rimozione, Rebind o Leave) e che non è nel passato causale di R, oppure il cui `auth` non cade in alcun intervallo (R = l'evento che ha aperto il vuoto);
- (c) evento il cui AddMember è inefficace, annullato o nullo;
- (d) evento firmato da un'identità sostitutiva il cui Rebind è stato annullato.

**K3 — Rilasci. Ogni motivo si rilascia per conto suo.** Un evento esce dalla quarantena solo quando **tutti** i motivi che lo riguardano sono rilasciati.

- *Il motivo (a)* si rilascia con `Accept(eventHash)` oppure `Accept(deviceId, fino a hash lungo prev)` firmato da un altro dispositivo valido non bloccato **dello stesso utente**, o dalla sua radice. È una questione tra l'utente e i propri dispositivi.
- *I motivi (b), (c), (d)* si rilasciano con un `Accept` firmato da **un utente diverso** dall'autore del bersaglio, purché l'Accept sia valido di base e non in quarantena in quell'iterazione. È una questione tra l'autore e il gruppo.
- *Testimone* (solo per b): l'evento è nel passato causale di un evento E di un ALTRO utente, tale che E sia valido di base, non in quarantena in quell'iterazione, e R non sia nel passato causale di E.

Un Accept dello stesso utente non tocca (b), (c), (d); un Accept di un altro utente non tocca (a). Così nessuna conferma aggira una restrizione di natura diversa.

**K4 — Punto fisso.** Si parte con tutti i motivi attivi e si applicano i rilasci finché nulla cambia (minimo punto fisso; monotono perché i livelli 1–3 sono già fissati e i rilasci possono solo togliere motivi).

**K5.** Niente viene cancellato automaticamente. Un riferimento di dominio a un evento in quarantena, invalido o in attesa (per esempio la modifica di una spesa in sospeso) è mostrato come orfano e non applicato.

**Perché la conferma a mano regge:** chi conferma una voce falsa avrebbe potuto inserirla lui stesso, e la sua firma resta accanto.

## 9. Regole di dominio

### 9.1. Versioni: una sola regola per spese e messaggi

Un oggetto modificabile (spesa, messaggio) è un grafo di **versioni**. La prima versione è l'evento di creazione. Ogni versione successiva cita in `refs` una o più **versioni madri** dello stesso oggetto: quelle che sostituisce. Una versione che cita più madri è ciò che la 0.3 chiamava Resolution: non serve un tipo a parte. Si considerano solo le versioni valide di base e non in quarantena, le cui madri lo sono a loro volta (K5).

- **Teste** = versioni che nessun'altra versione sostituisce.
- **Una sola testa:** è la versione in vigore.
- **Più teste:** l'oggetto è **in conflitto**, e vale la **versione comune**, calcolata così: si prendono le versioni che sono antenate-o-uguali di *tutte* le teste; tra queste, quelle che non hanno discendenti nello stesso insieme; se ne resta una, è lei; se ne restano più d'una, si ripete il calcolo trattandole come teste. Il calcolo termina sempre, al più tardi sulla versione di creazione.
- **Per chiudere un conflitto** qualcuno firma una versione che cita come madri tutte le teste. Se ne cita solo alcune, il conflitto resta aperto tra la nuova versione e le teste non citate.

Conseguenze, tutte ricavate dalla regola e non aggiunte a parte:

- Una modifica tardiva, scritta senza conoscere una chiusura già fatta, riapre il conflitto: il saldo torna alla versione comune finché qualcuno non richiude. **La 0.3 prometteva che il saldo "non torna mai indietro": quella promessa è ritirata**, perché valeva solo dopo una Resolution e non dopo una modifica semplice, e perché per mantenerla serviva uno spareggio per hash. Quello che resta garantito: un conflitto è sempre visibile, non si chiude mai senza una firma, e correggere volontariamente un importo è sempre possibile.
- Due chiusure concorrenti e diverse dello stesso conflitto sono due teste: vale la versione comune sotto di loro. Nessuno spareggio per hash.
- Annullare è una versione come le altre, con stato "annullata". Annullamento e modifica concorrenti sono un conflitto.

Il risultato dipende solo dall'insieme delle versioni, non dall'ordine di arrivo.

### 9.2. Spese e pagamenti (K6)

**Importi.** Interi positivi nell'**unità minima della valuta** (centesimi per EUR, unità per JPY, millesimi per KWD), al massimo 10^12. Valuta = codice ISO 4217 da un elenco chiuso che fa parte della versione dello schema, con il numero di decimali, usato solo per mostrare l'importo. Nessun calcolo usa decimali o virgola mobile. Sul filo gli importi sono interi CBOR in forma minima. Le somme si calcolano con interi a precisione arbitraria (`BigInt`), così non esiste overflow. Saldi separati per valuta, nessuna conversione.

**Spese.** `ExpenseCreated`, `ExpenseEdited`, `ExpenseDeleted` seguono §9.1. Ogni versione porta il contenuto completo: chi ha pagato (un `memberId`), totale, valuta, quote (al massimo 64, intere, non negative) la cui somma è **esattamente** il totale, altrimenti la versione è invalida. Qualsiasi membro può modificare o annullare una spesa. Il saldo è una proiezione, mai un dato salvato.

**Pagamenti.** Un pagamento vero deve contare una volta sola, anche se lo registrano in due.

- `PaymentRecorded(da, a, importo, valuta)`: una **registrazione**. Può firmarla qualunque membro.
- `PaymentConfirmed(registrazione, stessoDi facoltativo)`: firmata da chi **riceve**. Con `stessoDi = Q` dichiara che la registrazione confermata e Q descrivono lo stesso pagamento reale; è valida solo se Q ha stessi `da`, `a`, importo e valuta.
- `PaymentVoided(registrazione)`: firmata da una delle due parti. È definitiva; per rimediare si registra un pagamento nuovo.

Le registrazioni collegate da `stessoDi` formano un **pagamento logico** (da sola, una registrazione è un pagamento logico a sé). Un pagamento logico conta nel saldo, **una volta**, se: almeno una sua registrazione è firmata da chi riceve oppure confermata da chi riceve, e nessuna sua registrazione è annullata. Annullamento e conferma concorrenti: vince l'annullamento.

Nessun doppione viene mai fuso in automatico: due pagamenti veri possono essere identici. Quando chi riceve sta per confermare una registrazione e ne esiste già una uguale che conta, l'app chiede "è lo stesso pagamento o un altro?"; due registrazioni uguali, concorrenti ed entrambe contate sono segnalate come "possibile doppione".

Per un posto senza utente (M3): un pagamento verso quel posto conta appena registrato, e qualunque membro può annullarlo.

L'invariante "la somma dei saldi è zero" non basta a scoprire un doppione; per questo il simulatore verifica a parte l'assenza di doppia contabilizzazione (§17).

### 9.3. Chatboard

`MessageCreated`, `MessageEdited`, `MessageDeleted` seguono §9.1; modifica ed eliminazione solo da parte dell'autore. In conflitto si mostra la versione comune con l'avviso "modifiche in conflitto", e nessuna versione è scartata. Unica eccezione: se una qualunque testa è `MessageDeleted`, il messaggio è mostrato come eliminato (chi ha chiesto di eliminare non deve veder ricomparire il testo).

### 9.4. Redact: cancellazione fisica

Il payload ha due parti: una **fissa** (`payloadHash`) e una **cancellabile** (`erasableHash`). Per ogni tipo lo schema dice cosa sta dove. Nella parte cancellabile stanno solo dati che non servono a nessuna regola: testo dei messaggi, descrizioni e note delle spese, profilo, allegati. Importi, quote, valuta, posti e ogni riferimento strutturale stanno nella parte fissa o nell'intestazione, e non si cancellano mai. Gli eventi d'identità, di controllo e di membership non hanno parte cancellabile.

- `Redact(bersaglio)` è firmato dall'autore del bersaglio ed è un evento di contenuto come gli altri (può finire in quarantena).
- Un Redact efficace si esegue dopo un periodo di grazia di 7 giorni contati sul dispositivo: la replica distrugge i byte della parte cancellabile e annota "cancellato da quel Redact". Intestazione, parte fissa e firma restano: **chi ricostruisce da zero dopo un Redact ottiene lo stesso stato strutturale**.
- Un evento con la parte cancellabile assente è valido. Se un Redact efficace lo spiega è "cancellato"; altrimenti è "contenuto mancante" e viene richiesto agli altri.
- Una versione successiva di un oggetto la cui versione madre è stata cancellata resta valida: cita la madre per hash, non per contenuto.
- Se il Redact finisce in quarantena (per esempio perché il dispositivo che l'ha firmato viene bloccato) non si esegue. Se era già stato eseguito, i byte distrutti non tornano: la replica mostra "cancellazione contestata" e li riprende da un'altra replica, se una li ha ancora.
- `MessageDeleted` è l'eliminazione logica (il messaggio non si mostra più); l'app la accompagna con un Redact del testo.

**Cosa non si promette:** la cancellazione avviene sulle repliche che cooperano. Chi ha già letto ha già letto; un client modificato o un backup altrui possono conservare i byte. Sul relay è al meglio possibile, e in ogni caso alla scadenza della busta.

## 10. Relay, consegna, cifratura

**S0 — Identità sul relay.** Per ogni userId il relay conserva in chiaro gli eventi d'identità: accetta solo eventi che verificano sotto la radice di quell'userId, al massimo 256 per utente in tutto, con un limite di frequenza. Non ne rimuove e valuta il livello 1 da sé (dopo la 0.4 è un controllo di firme e di presenza). Possono depositarli il titolare, un co-membro o chi è in sala d'attesa (S8). La catena è leggibile dagli utenti che condividono una lista d'accesso con il titolare e dalla radice del titolare, che si autentica firmando la challenge. Esaurito il tetto di 256 (oltre cento cambi di dispositivo) l'utente passa a una nuova identità con Rebind.

**S1 — Accesso.** Il dispositivo firma una challenge del relay (casuale, monouso, breve, legata all'identità del relay) sopra TLS. Accedono i dispositivi attivi (I5). Per gruppo il relay tiene una **lista d'accesso** = userId dei membri + contatore; la lista firma anche `groupId`, identità del relay e hash della lista precedente. Una nuova lista è accettata solo se firmata da un dispositivo attivo "principale" del proprietario (lo userId del proprietario è legato al `groupId`, quindi un relay vuoto verifica la prima lista senza storia) con contatore esattamente precedente + 1, oppure dalla radice del proprietario con un contatore più alto. Una lista firmata dalla radice si sostituisce solo con una della radice più alta o con una di dispositivo che ne cita l'hash. A ogni sincronizzazione i client confrontano la lista con il registro di controllo; se non coincidono avvisano i membri e il client del proprietario ripubblica.

**S2 — Registro delle buste.** Per gruppo, append-only, fino a una scadenza firmata dal mittente (minimo 7 giorni, massimo 90; **predefinita 90**), con offset locali e un "epoch id" casuale. Il client che legge invia (epoch id, offset, hash della busta a quell'offset); il relay conserva l'hash originale di ogni offset della epoch corrente, anche dopo scadenza o Redact; se non coincide risponde "reset" e il client rilegge da zero deduplicando per eventId. Per non crescere all'infinito il relay può aprire una **nuova epoch** scartando gli hash delle buste scadute: per i client è un normale "reset". Quote per dispositivo autenticato e per gruppo; il mittente dichiarato nella busta deve coincidere con il dispositivo autenticato; buste identiche si salvano una volta.

**S3 — Busta.** Intestazione (versione, suite, tag del gruppo, scadenza, dispositivo mittente) + testo cifrato + al massimo 64 wrap, il tutto coperto dalla firma del mittente. Testo cifrato = l'evento completo firmato dall'autore, sotto XChaCha20-Poly1305 con chiave casuale di 32 byte e nonce di 24 byte nuovi per ogni busta, intestazione come dato associato. Ogni wrap = quella chiave sigillata con `crypto_box_seal` per la chiave X25519 di un dispositivo destinatario; nessun identificativo di destinatario, ordine mescolato. I wrap vanno **sempre a tutti** i dispositivi attivi dei membri attuali. Oltre 64 destinatari si pubblicano più buste con lo stesso evento (20 utenti × 4 dispositivi = 80: al massimo due). Non ci sono chiavi di gruppo.

**S4.** Chiavi di firma e di cifratura separate per dispositivo. Un backup ripristinato o una reinstallazione sono sempre un dispositivo NUOVO (I9).

**S5 — Checkpoint.** Uno per dispositivo per gruppo sul relay, sostituito e non accodato, firmato, cifrato per tutti i dispositivi attivi, con contatore crescente e scadenza di 90 giorni. Contenuto:

- per ogni dispositivo autore, **l'insieme delle teste** della sua catena `prev` che la replica possiede in modo contiguo e ha valutato: di norma una, più d'una se quel dispositivo ha un fork (E4);
- per gli eventi firmati da radici (che non hanno catena), il loro numero e l'hash dell'elenco ordinato dei loro eventId.

**Un checkpoint copre un evento se l'evento è una delle teste elencate o un loro antenato lungo `prev`**: conta l'hash, non il numero di sequenza. Due repliche che possiedono rami diversi di un fork pubblicano teste diverse e se ne accorgono. Se l'hash degli eventi radice differisce, le repliche si scambiano l'elenco. Un checkpoint con contatore non superiore all'ultimo visto si ignora. Usi: stati di consegna (S6); etichetta "attivo" (solo interfaccia); scoprire lacune. Chi riceve una busta valida in cui nessun wrap si apre non pubblica nulla: rilegge i checkpoint altrui e chiede una risincronizzazione solo se mostrano un evento che non possiede. Chi vede dai checkpoint che a un dispositivo mancano eventi li manda alla sua casella, con il ritardo casuale di S7.

**S6 — Outbox e stati di consegna.** L'evento e la consegna pendente si scrivono nella stessa transazione locale. Ogni evento proprio ha tre stati distinti, mostrati all'utente:

1. **Salvato qui:** solo su questo dispositivo.
2. **Replicato:** un dispositivo di un altro utente lo copre nel proprio checkpoint (gruppo con un solo utente: un altro proprio dispositivo). Da qui l'evento sopravvive alla perdita di questo dispositivo, e l'outbox si chiude. Prima di questo stato l'evento viene ripubblicato prima della scadenza.
3. **Consegnato a tutti:** lo coprono i checkpoint di tutti i dispositivi attivi dei membri attuali che hanno un checkpoint non scaduto. Un dispositivo senza checkpoint valido è **inattivo**: è elencato come "non raggiunto, inattivo da N giorni" e non blocca lo stato.

Nessuno dei tre stati significa "letto da una persona". La conservazione sul relay resta a scadenza, non "fino a conferma di tutti": un dispositivo che rientra dopo la scadenza della busta riceve gli eventi mancanti dagli altri (S5, S7), purché esista ancora una replica che li ha.

**S7 — Storico per dispositivi nuovi o rientranti.** Casella per dispositivo sul relay, scrivibile solo dai co-membri; qualunque membro valido risponde con blocchi di eventi originali firmati (identità e registro di controllo per primi), dopo un ritardo casuale (0–30 s) e solo se la lacuna non è già coperta. Quota per (utente scrivente, casella). **La completezza non si può dimostrare**: due fonti possono avere la stessa lacuna. Il dispositivo mostra quindi uno di questi stati, e mai "completo":

- **con lacune note:** ci sono eventi in attesa, oppure un checkpoint altrui mostra teste che la replica non possiede;
- **allineato a una sola fonte:** nessuna lacuna nota, ma il confronto è stato possibile con i checkpoint di un solo altro utente (inevitabile nei gruppi di due);
- **allineato a N fonti:** nessuna lacuna nota rispetto ai checkpoint di N ≥ 2 altri utenti.

Un evento valido che arriva dopo, da chiunque, si aggiunge normalmente.

**S8 — Inviti, ingresso, cambio relay.** Invito = oggetto firmato da un dispositivo attivo di un membro attuale, con `groupId`, elenco relay, hash della testa di controllo, un identificativo casuale e una scadenza (al massimo 7 giorni). L'ingresso segue quest'ordine, senza dipendenze circolari:

1. **Sala d'attesa.** Il nuovo utente si presenta al relay con la propria chiave di dispositivo e l'invito. Il relay verifica la firma dell'invito (conosce i dispositivi dei membri) e gli concede solo due cose: depositare la propria catena d'identità (S0; si verifica da sola, a partire dallo userId) e una **richiesta d'ingresso** con il proprio userId. Non può leggere nulla. Al massimo 5 richieste per invito e 20 pendenti per gruppo.
2. **Ammissione.** Un dispositivo "principale" del proprietario vede la richiesta, firma `AddMember` e pubblica la nuova lista d'accesso (S1).
3. **Accesso.** Il relay, che valuta lista e identità, ammette i dispositivi del nuovo membro.
4. **Storico.** Da quel momento le buste nuove hanno un wrap anche per lui; lo storico arriva nella sua casella (S7).
5. **Prima firma.** Il nuovo membro valida tutto a partire dal `groupId` legato al creatore, prende i relay solo dal registro, e **non firma né pubblica eventi del gruppo finché non ha valutato il proprio AddMember efficace**.

Chi possiede già il gruppo usa i relay di un invito solo per scaricare eventi di controllo, validati come estensione del registro che ha già; non abbandona mai un relay noto se non per un SetRelays efficace (C8). Dopo N giorni senza relay raggiungibile, con accesso negato, o senza checkpoint di altri utenti, il client mostra "potresti essere stato spostato o rimosso: chiedi un nuovo invito a un membro".

**S9 — Manifest personale.** Serve a ritrovare gruppi e relay partendo dalle sole 24 parole, e a far conoscere a un dispositivo i gruppi in cui l'utente è entrato da un altro.

- **Contenuto:** elenco dei gruppi dell'utente, ognuno con i suoi relay (indirizzo e chiave pubblica), più un contatore; riempito a multipli di 1 KB.
- **Forma:** una busta come in S3, i cui destinatari sono i dispositivi attivi dello stesso utente **più la chiave pubblica di recupero** (I1). La firma il dispositivo che la scrive.
- **Dove:** ogni dispositivo scrive il proprio manifest, uno per dispositivo, sostituito quando il contatore cresce, (a) su tutti i relay dei propri gruppi e (b) sui relay dell'elenco iniziale dell'app che lo accettano. Un relay può accettare identità e manifest di chiunque (sono piccoli e limitati): è una scelta di chi lo gestisce.
- **Lettura:** i dispositivi dell'utente e la sua radice. Chi legge fa **l'unione** dei manifest trovati su tutti i relay e di tutti i dispositivi. Ogni voce è solo un indizio: il gruppo si valida da zero come in S8. Per questo un manifest vecchio o manomesso non fa danni: al peggio manca una voce (che un'altra copia fornisce) o ce n'è una in più (che non supera la validazione).
- **Limite dichiarato:** serve raggiungere almeno un relay che abbia una copia. Se l'utente usa solo relay propri, non presenti nell'elenco iniziale, deve conoscerne l'indirizzo (conviene annotarlo insieme alle 24 parole) o farsi mandare un invito da un membro. Senza nessuna di queste strade l'identità si recupera, i gruppi no.

**Cosa non si promette.** Consistenza forte, consegna esattamente una volta, disponibilità senza alcuna replica, completezza dimostrabile dello storico, forward secrecy, anonimato verso il relay.

## 11. Cosa vede il relay

Vede: chi fa parte di quale gruppo, gli elenchi dei dispositivi, quando qualcuno scrive, la dimensione delle buste e dei manifest. Non vede: testi, importi, quote, saldi, tipi di evento, l'elenco dei gruppi contenuto in un manifest.

## 12. Onboarding

- **Prima installazione:** l'app genera la radice, mostra le 24 parole, crea le chiavi del dispositivo, la radice firma il primo AddDevice (principale, slot 1) e viene cancellata dal dispositivo.
- **Altro dispositivo, strada A (parole sul dispositivo nuovo):** l'utente digita le 24 parole sul dispositivo nuovo; l'app ricostruisce la radice in memoria, legge catena d'identità e manifest, firma l'AddDevice e cancella la radice. È lo stesso percorso del recupero (§13).
- **Altro dispositivo, strada B (parole su un dispositivo già fidato):** il nuovo dispositivo mostra una **richiesta di arruolamento** (le sue chiavi pubbliche e la prova di possesso) come QR o testo. L'utente la apre su un proprio telefono, confronta il codice breve mostrato dai due schermi, digita lì le 24 parole; il telefono firma l'AddDevice, lo pubblica, aggiorna il proprio manifest (che ora ha un wrap per il nuovo dispositivo) e restituisce al nuovo, come QR o testo, l'AddDevice e gli indirizzi dei relay. Così le 24 parole non si digitano mai su un computer condiviso, in un browser o su un Personal Node.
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

- **Contenuto:** gli eventi originali firmati dei gruppi dell'utente (intestazioni e payload) e l'elenco dei gruppi con i relay. **Mai** chiavi di dispositivo né contatori.
- **Cifratura:** flusso cifrato di libsodium (`crypto_secretstream`, XChaCha20-Poly1305) con una chiave casuale, sigillata con `crypto_box_seal` per la chiave pubblica di recupero (I1). Il dispositivo scrive backup senza custodire alcun segreto; **solo le 24 parole li riaprono**.
- **Ripristino:** si arruola un dispositivo nuovo con le 24 parole e si importa il file. Ogni evento è validato come se arrivasse da un altro membro. Un backup vecchio dà uno storico vecchio; il resto arriva dagli altri, se c'è. Quindi "ripristinare un backup" non garantisce da solo di non perdere nulla.
- Il database locale è protetto dalla cifratura dello spazio di archiviazione del sistema operativo; il protocollo non aggiunge altro.

### 13.2. Proprietario perso

Se il proprietario perde tutti i dispositivi e le 24 parole, il gruppo continua a funzionare per spese e messaggi, ma nessuno può più aggiungere o togliere membri né cambiare relay. Rimedio previsto: un membro crea un **gruppo nuovo**, invita gli altri, e l'app vi riporta i saldi con normali spese di "riporto dal gruppo precedente", una per ogni debito residuo, citando il vecchio `groupId` nella nota. Ogni membro che possiede il vecchio gruppo confronta in automatico il riporto con i saldi che calcola da sé e segnala le differenze. Il vecchio gruppo resta consultabile. Non serve alcun tipo di evento nuovo.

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
3. Due dispositivi dello stesso utente ricevono in momenti diversi, ognuno con il proprio cursore; i tre stati di consegna (S6) sono corretti in ogni momento.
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
15. Quota esaurita: rifiuto esplicito, stato "non consegnato" visibile.
16. Dispositivo con fork: due repliche con rami diversi se ne accorgono dai checkpoint e si allineano.
17. Eliminazione di un messaggio: dopo il periodo di grazia il testo non c'è più sulle repliche cooperanti, e un dispositivo nuovo ricostruisce lo stesso stato.
18. Ingresso di un nuovo membro secondo i cinque passi di S8, con proprietario e nuovo membro mai online insieme.

Diagnostica: stato del relay, lacune note, outbox, checkpoint, eventi in attesa e in sospeso con il motivo. Log correlati per eventId, senza contenuti né chiavi.

## 17. Simulatore: prerequisito, non accessorio

Otto giri di revisione su carta della 0.3 avevano trovato 185 difetti, 63 gravi (numeri dichiarati dagli autori, non verificati dal revisore esterno). Negli ultimi giri ogni correzione dei livelli 1 e 2 aveva introdotto errori nuovi. La 0.4 ha tolto regole dal livello 1 invece di correggerle ancora, ma **né le parti tolte né quelle aggiunte sono state riattaccate**. Queste regole non si verificano più leggendole.

Ordine di lavoro: (1) nucleo in TypeScript puro; (2) simulatore; (3) relay Docker; (4) chatboard; (5) spese. **Il simulatore viene prima della chatboard.**

Il simulatore genera migliaia di storie casuali con dispositivi virtuali e a ogni storia verifica:

- **convergenza:** repliche con lo stesso insieme di eventi hanno lo stesso stato, in ogni permutazione dell'ordine di arrivo;
- **niente sparisce:** nessun evento valido di base diventa invisibile; al peggio è in sospeso e rilasciabile;
- **recupero:** da ogni stato raggiungibile l'utente rientra con le 24 parole, a condizione che esista almeno una replica;
- **saldi:** la somma è zero per ogni valuta;
- **nessuna doppia contabilizzazione:** ogni pagamento logico conta al più una volta;
- **Redact:** una replica ricostruita da zero dopo un Redact ha lo stesso stato strutturale delle altre.

Avversario: omette `deps`, biforca `prev`, pubblica in ritardo, usa dispositivi rubati prima e dopo il blocco; relay che omette, riordina e torna a uno stato vecchio.

### 17.1. Catalogo di regressione

Oltre alle storie casuali si mantiene un catalogo permanente: **ogni difetto trovato diventa uno scenario riproducibile con il risultato atteso**. Voci iniziali, dai test chiesti dalla review:

| # | Scenario |
|---|---|
| T01 | Installazione vuota, sole 24 parole, gruppo su relay fuori dall'elenco iniziale (S9) |
| T02 | Due dispositivi di Bob con connessioni mai sovrapposte, buste scadute, un dispositivo inattivo oltre 90 giorni (S6) |
| T03 | Scambio di checkpoint tra repliche con rami diversi di un fork; fork scoperto tardi (S5) |
| T04 | Due fonti concordi ma incomplete; fonte unica; evento valido che arriva dopo un recupero (S7) |
| T05 | Ricostruzione da zero dopo Redact; modifica di una versione cancellata; blocco tardivo di chi ha firmato il Redact (§9.4) |
| T06 | Pagamento registrato da debitore e creditore in concorrenza; doppia conferma; stesso importo ripetuto davvero; annullamento (§9.2) |
| T07 | Due chiusure diverse dello stesso conflitto; chiusura parziale; modifica su un ramo già sostituito; annullamento concorrente; versione madre in quarantena; ogni permutazione di arrivo (§9.1) |
| T08 | Due dispositivi nello stesso slot; quinto dispositivo (I5) |
| T09 | Più di 16 teste: eventi Join, anche con teste create apposta da un avversario (E6) |
| T10 | Rebind concorrenti; UndoRebind; Rebind verso un utente già presente; posto senza utente (C10) |
| T11 | Evento con due motivi di quarantena: un solo Accept non lo rilascia (K3) |
| T12 | Ingresso con proprietario e invitato mai online insieme; invito scaduto; sala d'attesa piena (S8) |
| T13 | Proprietario che scrive il registro da due dispositivi intercalando messaggi (C0, C3) |
| T14 | Crash in ognuno dei punti tra i tre passi di I9; database ripristinato |
| T15 | Backup vecchio importato su dispositivo nuovo (§13.1) |
| T16 | Valute con 0, 2 e 3 decimali; importo massimo; somme oltre 2^53 (§9.2) |
| T17 | Proprietario perso: gruppo nuovo con riporto e controllo incrociato (§13.2) |

## 18. Punti aperti e rischi noti

| Tema | Stato |
|---|---|
| Tutte le regole nuove della 0.4 (§19) | Scritte, mai attaccate: primi casi per il simulatore |
| Correzioni dell'ottavo giro rimaste (C2, C3(1), C8) | Scritte, mai riattaccate |
| 24 parole necessarie per aggiungere e bloccare dispositivi | Scelta voluta. Se il foglio non è a portata di mano il blocco tarda; il danno è limitato perché la frontiera vale anche a posteriori |
| Digitare le 24 parole su un telefono | Il telefono deve essere fidato in quel momento. Mai nel browser o su dispositivi condivisi (strada B, §12) |
| Spareggio per eventId in C3(3) | Unico rimasto. Manipolabile solo da chi ha un dispositivo principale del proprietario; rimediabile con la radice |
| Furto di un dispositivo principale del proprietario prima del blocco | Può aggiungere e rimuovere membri finché non è bloccato; si rimedia con frontiera e Annul |
| Modifiche tardive che riaprono un conflitto chiuso | Accettato (§9.1): visibile, mai silenzioso |
| Gruppo di due | Nessun terzo testimone; lo storico si confronta con una sola fonte |
| Scoperta dei gruppi senza alcun relay con una copia del manifest | Nessun recupero dei gruppi finché non si ottiene un indirizzo o un invito (S9) |
| Contatore nel keystore | Da verificare su Android, iOS e browser che non torni indietro con un ripristino; per questo esiste la seconda difesa di I9 |
| Vice, passaggio di proprietà, più relay permanenti, rotazione delle chiavi, poteri delegati ai dispositivi | Fuori dalla prima versione |
| Allegati | Tipo previsto tra i cancellabili; formato e trasporto non definiti |
| Riepiloghi periodici per storici lunghi | Non progettati |
| Verifiche di libreria | Verifica Ed25519 rigorosa in libsodium; funzioni disponibili nella build standard di libsodium.js (`crypto_box_seal`, `crypto_secretstream`); derivazione di radice e chiave di recupero dalle 24 parole |
| Anti-spam e moderazione della board pubblica | Fuori dal protocollo |
| Audit crittografico indipendente | Necessario prima di gestire soldi veri. La review della 0.3 era documentale, non un audit |

## 19. Cosa cambia rispetto alla 0.3

Ogni riga risponde a un punto della review; la motivazione estesa è nel [documento delle decisioni](../reviews/2026-12-03-protocol-v0.3-review-decisioni.md).

| Punto | 0.3 | 0.4 |
|---|---|---|
| R01 | Con le 24 parole si recuperava l'identità, non l'elenco dei gruppi | Manifest personale (S9) e chiave di recupero (I1); recupero in tre gradini (§13) |
| R02 | Un solo stato "non ancora replicato" | Tre stati di consegna (S6); scadenza predefinita 90 giorni; conservazione ancora a scadenza |
| R03 | Checkpoint con un solo "ultimo evento" per autore | Insieme delle teste; copertura per hash e ascendenza (S5) |
| R04 | "Storico incompleto" finché mancava la seconda conferma | Tre stati onesti, mai "completo"; caso della fonte unica previsto (S7) |
| R05 | Riferimenti strutturali nel payload; Redact poteva romperli | Campo `refs` nell'intestazione; payload diviso in parte fissa e parte cancellabile (E1, E5, §9.4) |
| R06 | Stesso pagamento registrato da due persone poteva contare doppio | Pagamento logico, collegamento esplicito, annullamento (§9.2) |
| K6 | Regola a parole, con Resolution e spareggio per hash | Un solo algoritmo sulle versioni (§9.1); ritirata la promessa "il saldo non torna indietro" |
| R07 | Tetto di 4 dispositivi deciso per ordine di hash | Slot assegnati dalla radice (I2, I5) |
| R08 | Oltre 16 teste, le altre si perdevano | Eventi Join: si coprono sempre tutte (E6) |
| R09, R16 | 16 eventi d'identità per firmatario; hash degli offset per sempre | 256 eventi per utente; nuova epoch per compattare (S0, S2) |
| R10 | Rebind solo accennato | C10 |
| R11 | Un Accept poteva sembrare valere per ogni motivo | Ogni motivo si rilascia per conto suo (K3) |
| R12 | Ordine dell'ingresso non scritto | Cinque passi con sala d'attesa (S8) |
| R13 | "Predecessore" del registro ambiguo rispetto a `prev` | C0: per gli eventi del registro `auth` è il predecessore |
| R14 | Un solo caso di ripristino descritto | Tabella degli stati e seconda difesa (I9) |
| R15 | Backup non definito | §13.1 |
| R17, R18 | "Centesimi interi" | Unità minima per valuta, limiti, interi senza overflow (§9.2) |
| R19 | "Il gruppo va ricreato" | Procedura di riporto in un gruppo nuovo (§13.2) |
| §5 review | Un relay | Un relay; adattatore che non esclude il secondo (§15) |
| §7 review | Dispositivi admin che aggiungono e bloccano | Solo le 24 parole aggiungono e bloccano (§5): soppresse I4, I6, conferme e regola dei "figli" |
| §8 review | Simulatore citato | Ordine di lavoro e catalogo di regressione (§17) |

Le differenze tra 0.2 e 0.3 restano descritte nella storia del repository (commit `b7675eb`).
