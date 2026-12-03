# SaggiaDivisione — Specifica del protocollo distribuito

**Versione:** 0.3 — bozza consolidata, 3 dicembre 2026
**Stato:** regole consolidate dopo la review e otto giri di attacco su carta. Non è ancora una specifica wire interoperabile: le regole dei livelli 1 e 2 vanno ancora verificate con un simulatore (§17) e le correzioni dell'ultimo giro non sono state riattaccate.

Le spiegazioni senza gergo sono in [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md), [GUIDA_CHATBOARD.md](GUIDA_CHATBOARD.md) e [GUIDA_SPESE.md](GUIDA_SPESE.md). La sintesi è in [PROTOCOL_OVERVIEW.md](PROTOCOL_OVERVIEW.md). Le differenze rispetto alla 0.2 sono in §19.

## 1. Scopo e principi

Il protocollo permette a utenti e dispositivi di condividere dati senza un server applicativo centrale. L'obiettivo finale è SaggiaDivisione, un'app di spese condivise; una chatboard è il primo proof of concept (PoC).

Principi, in ordine di priorità:

1. **Semplice.** Poche regole, nessun componente esterno che non sia stabile e adatto.
2. **Sicuro.** Nel dubbio si chiude (fail-closed).
3. **Niente sparisce da solo.** Nessuna regola automatica cancella o annulla un dato: ciò che è dubbio resta visibile, "in sospeso", fuori dai saldi, finché una persona non lo conferma.

Proprietà di base: local-first e offline-first; eventi firmati, immutabili, append-only; nessun master, quorum o blockchain; convergenza eventuale. **Lo stato è una funzione deterministica dell'INSIEME degli eventi valutati che una replica possiede**: stesso insieme, stesso stato, qualunque sia l'ordine di arrivo. L'orologio di sistema non decide mai nulla.

### 1.1. Perimetro della prima versione

Tagli deliberati, per ridurre le regole da verificare:

- **Un solo proprietario per gruppo: chi lo crea, per sempre.** Niente vice, niente passaggio di proprietà.
- **Un relay per gruppo** (due solo durante una migrazione). Nessun dialogo tra relay.
- **Nessuna rotazione della chiave di cifratura** dei dispositivi. Nessuna forward secrecy dichiarata.
- Gruppi da 2 a 20 utenti, al massimo 4 dispositivi per utente.

Conseguenza accettata: se il proprietario perde tutti i dispositivi e anche le 24 parole, il gruppo va ricreato. Vice, passaggio di proprietà e più relay rientreranno quando il simulatore li coprirà.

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

1. **Identità** — quali dispositivi di ogni utente sono validi o bloccati (§5).
2. **Controllo** — il registro lineare del proprietario: membri, relay, tipi ammessi (§6).
3. **Membership** — gli intervalli in cui ogni utente è membro (§7).
4. **Contenuto** — eventi applicativi, quarantena e rilasci (§8).

Nessun livello dipende da uno successivo. Nessun risultato è "definitivo in cache": si ricalcola sull'intero insieme.

## 4. Eventi (livello 0)

**E1 — Struttura.** Evento = intestazione firmata + payload separato. Intestazione in CBOR ristretto con chiavi intere: `version`, `suite`, `groupId`, `signerType` (device | root), `deviceId`, `seq`, `prev` (hash dell'evento precedente dello stesso dispositivo nello stesso contesto), `deps` (hash di teste note, max 16), `auth` (hash della testa del registro di controllo nota all'autore), `type` + `schemaVersion`, `payloadHash`, `createdAt` (solo informativo). Gli eventi firmati dalla radice non hanno `seq`/`prev`: la radice è offline e non tiene stato. Due eventi radice non sono mai un "fork".

**E2 — Identificatore e firma.** `eventId = BLAKE2b-256(contesto || byte dell'intestazione)`. Firma Ed25519 su `(prefisso del tipo || eventId)`. Prefissi distinti per: evento, challenge del relay, busta, checkpoint, lista d'accesso, invito. I byte ricevuti non si riserializzano mai.

**E3 — Niente orologi.** Nessun clock di Lamport sul filo. L'orario fisico non decide nulla.

**E4 — Fork di dispositivo.** Due eventi dello stesso dispositivo con lo stesso `prev` si conservano entrambi come eventi distinti; il dispositivo viene segnalato.

**E5 — Passato causale.** Il passato causale di un evento è la chiusura transitiva su `prev ∪ deps ∪ auth ∪` gli hash che il payload cita come bersaglio (blocco, Accept, Annul, spesa modificata…). **Attenzione:** il passato causale è dichiarato da chi firma, e un attaccante può dichiarare di sapere meno di quanto sa. Nessuna regola deve premiare chi omette.

**E6 — Sequenze e deps.** `seq` parte da 0 con `prev = null`; un evento con `seq ≠ prev.seq + 1` è invalido. `deps` = le teste possedute dall'autore, escluso il proprio `prev`, ordinate per eventId, le prime 16. Solo eventi **valutati** (E7) possono comparire in `deps`, `auth` e nei checkpoint.

**E7 — In attesa.** Un evento si valuta solo quando tutto il suo passato causale è posseduto e valutato. Fino ad allora è **in attesa**: conservato, mostrato come "mancano dati", senza effetto in alcun livello, e le dipendenze vengono richieste.

**E8 — Codifica.** Contesti e prefissi sono costanti ASCII di 16 byte, concatenate. Decoder rigido: decodifica, ricodifica canonica, confronto dei byte; ogni differenza (chiavi duplicate, interi non minimi, lunghezze indefinite, chiavi sconosciute) è un rifiuto. Gli oggetti firmati che non sono eventi si firmano su `prefisso || BLAKE2b-256(prefisso || byte canonici senza il campo firma)`. I vettori di test fanno parte della specifica.

## 5. Identità (livello 1)

Ogni utente ha una **catena d'identità**: un DAG a sé (`groupId := userId`), i cui `prev`/`deps` citano solo eventi d'identità. È replicata in ogni gruppo dell'utente e conservata in chiaro sul relay (§10, S0).

**I1 — Radice.** Chiave radice derivata da una frase di 24 parole, tenuta offline. `userId = hash(chiave pubblica radice)`. Nessuna rotazione della radice. Gli eventi d'identità firmati dalla radice citano **tutte** le teste d'identità note, senza il tetto di 16.

**I2 — AddDevice**(chiave di firma, chiave di cifratura, permesso ∈ {admin, write}, prova di possesso), firmato dalla radice o da un dispositivo admin valido e non bloccato. **Tetto:** per ogni utente contano al massimo 4 dispositivi validi non bloccati, scelti con ordine fisso (prima quelli aggiunti dalla radice, poi eventId crescente). Gli altri sono "in eccesso": non ricevono wrap e non accedono al relay; l'utente viene avvisato.

**I3 — BlockDevice**(bersaglio = hash dell'AddDevice del bersaglio, `frontiers` = mappa per gruppo → hash evento, anche parziale). La validità si decide **una volta sola**, guardando solo il passato causale P del blocco: è valido se firmato dalla radice, oppure da un dispositivo admin D ≠ bersaglio tale che l'AddDevice di D sia in P, D sia valido valutando il livello 1 sul solo P, e nessun blocco valido di D sia in P. Inoltre:

- un dispositivo non può bloccare sé stesso;
- **un blocco firmato da un discendente del bersaglio (un dispositivo aggiunto dal bersaglio, anche indirettamente) non è valido: serve la radice;**
- le frontiere non fanno parte di P; le chiavi della mappa sono `H(groupId || nonce del blocco)`, così la catena non rivela l'elenco dei gruppi;
- il blocco non si annulla mai.

**I4 — Blocchi incrociati.** Due admin non bloccati che si bloccano a vicenda in concorrenza: entrambi i blocchi valgono; l'utente rientra con la radice, che aggiunge un dispositivo NUOVO.

**I5 — Validità dei dispositivi.** Fissato da I3 l'insieme dei blocchi validi, la validità è un minimo punto fisso: i dispositivi aggiunti dalla radice sono validi; un dispositivo aggiunto dall'admin D è valido se e solo se D è valido e (D non ha blocchi validi, oppure l'AddDevice è nel passato causale di ogni blocco valido di D ed esiste un `Confirm(dispositivo)` firmato dalla radice o da un dispositivo valido senza blocchi). Un `Confirm` firmato dalla radice basta sempre, senza condizioni.

**I6.** Gli eventi d'identità firmati da un dispositivo bloccato contano solo se stanno nel passato causale di ogni suo blocco valido. Non si applica ai BlockDevice, la cui validità è già fissata da I3.

**I7 — Frontiera e insieme accettato.** Per gruppo: l'insieme accettato di un dispositivo bloccato sono i suoi eventi antenati-o-uguali all'hash di frontiera lungo la sua catena `prev` in quel gruppo. Con più blocchi validi: si intersecano gli insiemi dei blocchi che citano il gruppo; un blocco che non cita il gruppo non esprime opinione se un altro lo cita; se nessuno lo cita, o l'evento di frontiera non è posseduto, l'insieme è vuoto. Una frontiera firmata dalla radice prevale su quelle dei dispositivi; più frontiere della radice si intersecano. Gli eventi di un dispositivo bloccato fuori dall'insieme accettato si ignorano anche per ogni fine strutturale: non generano la segnalazione E4 e non incidono su C3.

**I8.** La chiave di cifratura è fissata nell'AddDevice per tutta la vita del dispositivo. Chi vuole una chiave nuova aggiunge un dispositivo e blocca il vecchio.

**I9 — Reinstallazione e ripristino.** Chiavi e contatore sono legati al dispositivo (non esportabili, esclusi dai backup). Il keystore di sistema conserva, accanto alle chiavi, un contatore monotono (ultimo `seq` firmato per contesto), scritto dopo il commit del database e prima della pubblicazione. All'avvio: se il database manca, è illeggibile o è più indietro del contatore, oppure il contatore manca, il dispositivo **non firma nulla** e avvisa l'utente. Solo dopo conferma esplicita ritira le chiavi e si arruola come dispositivo NUOVO; l'arruolamento del sostituto include il blocco del vecchio. Database ripristinato senza chiavi: stessa strada. Il client web è sempre un dispositivo "write" temporaneo.

## 6. Registro di controllo (livello 2)

Uno per gruppo, **lineare**: ogni evento di controllo cita il predecessore.

**C1 — Chi scrive.** Solo il proprietario, cioè l'utente che ha creato il gruppo (`groupId` = hash che include lo userId del creatore e un sale casuale), tramite un suo dispositivo admin valido e non bloccato o tramite la radice. Tipi nel registro: `AddMember(userId, memberId)`, `RemoveMember(userId)`, `SetRelays`, `SetAllowedTypes`, `Rebind(memberId → nuovo userId)`.

**C2 — Annotazioni fuori registro.** `AcceptControl(hash)` e `Annul(hash)` (solo radice del proprietario) e `UndoRebind` (vecchia radice di quel memberId) non sono anelli del registro: citano la testa solo tramite `auth`, non creano mai fork e contano ovunque si trovino. Annul prevale sempre su AcceptControl.

**C3 — Fork** = due eventi di controllo con lo stesso predecessore P. Si valuta dopo C5, dall'alto verso il basso. A ogni fork: (1) tra i figli di P, è inefficace quello il cui passato causale contiene un fratello o un discendente di un fratello (l'autore conosceva l'altro ramo e ha biforcato lo stesso); (2) tra i rimanenti, uno firmato dalla radice batte quelli dei dispositivi; (3) poi vince l'eventId più basso; (4) i rami perdenti sono nulli: non hanno effetto, sono mostrati al proprietario come "da rifare", e tutti i membri sono avvisati. Eccezione: un `RemoveMember(M)` su un ramo nullo resta efficace contro M, salvo che esista un AddMember(M) efficace che ha quella rimozione nel proprio passato causale.

**C4.** La rimozione vince su un'aggiunta concorrente dello stesso membro; per riammettere serve un AddMember che abbia la rimozione nel passato causale.

**C5.** Gli eventi di controllo firmati da un dispositivo non valido, o bloccato e fuori dall'insieme accettato, sono inefficaci; AcceptControl li rende efficaci, Annul li rende non accettabili per sempre. Se un AddMember è inefficace, annullato o nullo, i contenuti di quel membro vanno in quarantena (K2c), non vengono cancellati.

**C6.** I tipi di evento ammessi si valutano nello stato di controllo indicato da `auth`.

**C7.** Se `auth` punta a un evento di controllo nullo o inefficace, vale come se puntasse all'ultimo antenato efficace; se in quello stato l'autore non era membro, l'evento va in quarantena (K2c).

**C8 — Relay.** `SetRelays` elenca al massimo 2 relay e deve condividerne almeno uno con l'elenco in vigore al predecessore. **Un SetRelays che toglie un relay è efficace solo se firmato dalla radice del proprietario.**

**C9.** Il proprietario non può uscire né essere rimosso.

## 7. Membership (livello 3)

**M1.** La membership di un utente è un insieme di intervalli: ognuno comincia a un AddMember efficace e finisce alla prima rimozione efficace (compresa l'eccezione di C3) o al primo Leave efficace. Uscita e rimozione non cancellano debiti né crediti.

**M2 — Leave.** È un evento di livello 3, non di contenuto. È efficace se: firma valida; dispositivo valido al livello 1 e (non bloccato, oppure il Leave è nell'insieme accettato); autore membro nello stato di controllo del proprio `auth`; autore diverso dal proprietario. Chiude l'intervallo individuato da `auth`. Non va mai in quarantena e non è mai bersaglio di un Accept.

**M3 — Partecipanti virtuali e Rebind.** Spese e saldi sono legati al `memberId` (il posto nel gruppo), non alla chiave. Un memberId può non avere alcun utente (persona senza app). `Rebind` collega il posto a un'identità; serve anche a chi ha perso dispositivi e 24 parole.

## 8. Contenuti e quarantena (livello 4)

**K1 — Validità di base.** Firma valida; dispositivo presente nella catena d'identità dell'autore; tipo ammesso (C6); `groupId` firmato uguale al gruppo di ricezione; un AddMember dell'autore nel passato causale (altrimenti l'evento è invalido e mostrato come "da un non membro").

**K2 — Candidati alla quarantena** (visibili, conservati, fuori dai saldi):

- (a) evento di un dispositivo non valido al livello 1, oppure bloccato e fuori dall'insieme accettato;
- (b) evento di un membro M il cui `auth` cade in un intervallo chiuso da R (rimozione o Leave) e che non è nel passato causale di R, oppure il cui `auth` non cade in alcun intervallo (R = la rimozione che ha aperto il vuoto);
- (c) evento il cui AddMember è inefficace, annullato o nullo;
- (d) evento firmato da un'identità sostitutiva il cui Rebind è stato annullato.

**K3 — Rilasci.**

- *Esplicito:* `Accept(eventHash)` oppure `Accept(deviceId, fino a hash lungo prev)`. Per (a): firmato da un altro dispositivo valido non bloccato dello stesso utente, o dalla sua radice. Per (b), (c), (d): firmato da un utente diverso dall'autore del bersaglio, purché l'Accept sia valido di base e non in quarantena in quell'iterazione.
- *Testimone* (solo per b): l'evento è nel passato causale di un evento E di un ALTRO utente, tale che E sia valido di base, non in quarantena in quell'iterazione, e R non sia nel passato causale di E.

**K4 — Punto fisso.** Si parte con tutti i candidati in quarantena e si applicano i rilasci finché nulla cambia (minimo punto fisso; monotono perché i livelli 1–3 sono già fissati e i rilasci possono solo togliere dalla quarantena).

**K5.** Niente viene cancellato automaticamente. Un riferimento di dominio a un evento in quarantena (per esempio la modifica di una spesa in sospeso) è mostrato come orfano e non applicato.

**Perché la conferma a mano regge:** chi conferma una voce falsa avrebbe potuto inserirla lui stesso, e la sua firma resta accanto.

## 9. Regole di dominio

**Spese (K6).** Importi in centesimi interi, valuta esplicita, saldi separati per valuta. Quote esplicite che sommano al totale, altrimenti la spesa è invalida. Il saldo è una proiezione, mai un dato salvato. Qualsiasi membro può modificare o annullare una spesa (firmato, storico conservato). Modifiche concorrenti ⇒ spesa "in conflitto": il saldo usa l'ultima versione comune finché non c'è una `Resolution` firmata, che cita l'insieme esatto delle versioni che risolve. Una modifica che non ha la Resolution nel passato causale e non è nell'insieme citato apre un NUOVO conflitto la cui ultima versione comune è quella risolta: il saldo non torna mai indietro. Due Resolution concorrenti diverse sullo stesso insieme sono un nuovo conflitto; nel frattempo vale quella con eventId minore. Un pagamento registrato da chi paga conta solo dopo la conferma di chi riceve; registrato da chi riceve conta subito.

**Chatboard.** `MessageCreated`, `MessageEdited`, `MessageDeleted`; modifica ed eliminazione solo da parte dell'autore, citando la versione di base. Doppia modifica concorrente: nessuna versione è scartata, la visualizzazione sceglie con regola fissa e segnala il conflitto.

**Redact.** Cancellazione fisica solo per un elenco chiuso di tipi (profilo, note, allegati, testo dei messaggi), mai per importi e quote. Resta l'intestazione firmata. La cancellazione fisica avviene dopo un periodo di grazia; un blocco sospende i Redact pendenti del dispositivo bloccato. Sul relay è al meglio possibile.

## 10. Relay, consegna, cifratura

**S0 — Catene d'identità sul relay.** Gli eventi d'identità sono conservati in chiaro, per userId, in un insieme append-only. Può aggiungerne chi è autenticato, se verificano sotto la radice o i dispositivi di quell'utente; al massimo 16 eventi per dispositivo firmatario, con limite di frequenza per quelli della radice. Il relay non ne rimuove e valuta il livello 1 da sé. La catena è leggibile solo da utenti che condividono una lista d'accesso con il titolare, e dalla radice del titolare, che si autentica firmando la challenge: così funziona il rientro con le 24 parole su un'installazione vuota.

**S1 — Accesso.** Il dispositivo firma una challenge del relay (casuale, monouso, breve, legata all'identità del relay) sopra TLS. Per gruppo il relay tiene una **lista d'accesso** = userId dei membri + contatore; la lista firma anche `groupId`, identità del relay e hash della lista precedente. Una nuova lista è accettata solo se firmata da un dispositivo admin valido non bloccato del proprietario (lo userId del proprietario è legato al `groupId`, quindi un relay vuoto verifica la prima lista senza storia) con contatore esattamente precedente + 1, oppure dalla radice del proprietario con un contatore più alto. Una lista firmata dalla radice si sostituisce solo con una della radice più alta o con una di dispositivo che ne cita l'hash. A ogni sincronizzazione i client confrontano la lista con il registro di controllo; se non coincidono avvisano i membri e il client del proprietario ripubblica.

**S2 — Registro delle buste.** Per gruppo, append-only, fino a una scadenza firmata dal mittente (minimo 7 giorni, massimo 90), con offset locali e un "epoch id" casuale. Il client che legge invia (epoch id, offset, hash della busta a quell'offset); il relay conserva per sempre l'hash originale di ogni offset, anche dopo scadenza o Redact; se non coincide risponde "reset" e il client rilegge da zero deduplicando per eventId. Quote per dispositivo autenticato e per gruppo; il mittente dichiarato nella busta deve coincidere con il dispositivo autenticato; buste identiche si salvano una volta.

**S3 — Busta.** Intestazione (versione, suite, tag del gruppo, scadenza, dispositivo mittente) + testo cifrato + al massimo 64 wrap, il tutto coperto dalla firma del mittente. Testo cifrato = l'evento completo firmato dall'autore, sotto XChaCha20-Poly1305 con chiave casuale di 32 byte e nonce di 24 byte nuovi per ogni busta, intestazione come dato associato. Ogni wrap = quella chiave sigillata con `crypto_box_seal` per la chiave X25519 di un dispositivo destinatario; nessun identificativo di destinatario, ordine mescolato. I wrap vanno **sempre a tutti** i dispositivi validi non bloccati dei membri attuali (entro il tetto I2). Oltre 64 destinatari si pubblicano più buste con lo stesso evento. Non ci sono chiavi di gruppo.

**S4.** Chiavi di firma e di cifratura separate per dispositivo. Un backup ripristinato o una reinstallazione sono sempre un dispositivo NUOVO (I9).

**S5 — Checkpoint.** Uno per dispositivo per gruppo sul relay, sostituito e non accodato, firmato, cifrato per tutti i dispositivi validi, con contatore crescente e scadenza; contenuto: per ogni dispositivo autore, l'ultimo evento contiguo valutato posseduto. Serve a: indicatore "consegnato"; etichetta "attivo" (solo interfaccia); scoprire lacune. Un checkpoint che regredisce si ignora. Chi riceve una busta valida in cui nessun wrap si apre non pubblica nulla: rilegge i checkpoint altrui e chiede una risincronizzazione solo se mostrano un evento che non possiede. Chi vede dai checkpoint che a un dispositivo mancano eventi li manda alla sua casella, con il ritardo casuale di S7.

**S6 — Outbox.** L'evento e la consegna pendente si scrivono nella stessa transazione locale. L'outbox si chiude solo quando un dispositivo di un altro utente copre l'evento nel proprio checkpoint (gruppo con un solo utente: un altro proprio dispositivo). Fino ad allora lo stato "non ancora replicato" è visibile e l'evento viene ripubblicato prima della scadenza.

**S7 — Storico per dispositivi nuovi o rientranti.** Casella per dispositivo sul relay, scrivibile solo dai co-membri; qualunque membro valido risponde con blocchi di eventi originali firmati, dopo un ritardo casuale (0–30 s) e solo se la lacuna non è già coperta. Quota per (utente scrivente, casella). Il dispositivo mostra "storico incompleto" finché le sequenze per autore non raggiungono teste confermate da due utenti diversi, quando esistono.

**S8 — Inviti e cambio relay.** Invito = oggetto firmato da un dispositivo valido di un membro attuale, con `groupId`, elenco relay e hash della testa di controllo. Un NUOVO membro lo usa solo per trovare il gruppo: valida tutto a partire dal `groupId` legato al creatore, prende i relay solo dal registro, e non firma né pubblica finché non ha valutato il proprio AddMember efficace. Chi possiede già il gruppo usa i relay di un invito solo per scaricare eventi di controllo, validati come estensione del registro che ha già; non abbandona mai un relay noto se non per un SetRelays efficace (C8). Dopo N giorni senza relay raggiungibile, con accesso negato, o senza checkpoint di altri utenti, il client mostra "potresti essere stato spostato o rimosso: chiedi un nuovo invito a un membro".

**Cosa non si promette.** Consistenza forte, consegna esattamente una volta, disponibilità senza alcuna replica, forward secrecy, anonimato verso il relay.

## 11. Cosa vede il relay

Vede: chi fa parte di quale gruppo, gli elenchi dei dispositivi, quando qualcuno scrive, la dimensione delle buste. Non vede: testi, importi, quote, saldi, tipi di evento.

## 12. Onboarding

- **Prima installazione:** l'app genera la radice, mostra le 24 parole, crea la chiave del dispositivo, la radice firma il primo AddDevice (admin) e viene rimossa dal dispositivo.
- **Secondo dispositivo:** il nuovo genera le chiavi e mostra un QR; un dispositivo admin lo inquadra; i due schermi mostrano lo stesso codice breve da confrontare; l'admin firma l'AddDevice.
- **Bootstrap dei relay:** l'app include un elenco iniziale (hostname e chiave pubblica). Raggiungibile non significa fidato: i relay di un gruppo sono solo quelli del suo registro di controllo.

## 13. Recupero

| Caso | Strada |
|---|---|
| Dispositivo perso o rubato | BlockDevice da un altro admin che non discende da quello perso, oppure con le 24 parole; le voci fuori frontiera vanno in sospeso e si confermano in blocco |
| Tutti i dispositivi persi | 24 parole su installazione nuova: stessa identità, dispositivo nuovo, storico dagli altri membri |
| Dispositivi e 24 parole persi | Nuova identità; il proprietario fa Rebind del posto nel gruppo |
| Backup ripristinato o app reinstallata | Dispositivo nuovo, dopo conferma (I9) |
| Relay perso | I dispositivi ripubblicano dallo storico locale |
| Tutte le repliche perse | Nessun recupero |

## 14. Personal Node

È un normale dispositivo dell'utente, sempre acceso, di solito con permesso "write". Dà una replica permanente quando i telefoni sono spenti. Non ha ruoli speciali nel protocollo. Eventuali API, MCP o interfacce web stanno sopra di esso, con permessi espliciti e senza esporre chiavi; sono da progettare.

## 15. Stack e distribuzione

- **Client:** TypeScript, React, Capacitor; SQLite dove disponibile; libsodium. Il nucleo del protocollo (eventi, livelli 1–4) è un modulo separato dall'interfaccia e dagli adattatori di storage e trasporto, eseguibile anche senza interfaccia per i test.
- **Relay:** distribuito come **immagine Docker**: un container con un volume per i dati (SQLite) e TLS davanti. Chiunque può ospitarne uno. Il linguaggio del relay non è fissato; poiché il relay deve valutare il livello 1 (S0), si raccomanda che riusi lo stesso modulo di verifica dei client, per non scrivere due volte le stesse regole.
- **Trasporto:** HTTPS/WebSocket verso il relay. Altri trasporti (LAN, file) sono possibili in futuro e devono rispettare le stesse verifiche.

## 16. PoC: chatboard

Una board comune: tutti gli utenti ammessi vedono tutto. Configurazione minima: **un relay in Docker, tre identità, almeno cinque dispositivi, una board**, più un client senza interfaccia per ripetere gli scenari.

Criteri di accettazione:

1. Due identità su dispositivi distinti si autenticano e si scambiano un messaggio tramite il relay.
2. Destinatario offline: riceve al rientro. Riavvio del relay: nessuna busta persa.
3. Due dispositivi dello stesso utente ricevono in momenti diversi, ognuno con il proprio cursore.
4. Firma alterata, dispositivo non in catena o bloccato, challenge riusata: rifiuto.
5. Creazione e modifica offline, arrivo in disordine, duplicati: stessa proiezione su tutti.
6. Doppia modifica concorrente: conflitto visibile, nessuna versione persa.
7. Relay irraggiungibile: si scrive in locale, l'outbox mostra "non ancora replicato" e si chiude dopo il rientro.
8. Blocco di un dispositivo: le sue voci fuori frontiera vanno in sospeso e si rilasciano con Accept.
9. Rimozione di un membro: le voci già viste restano, le altre vanno in sospeso.
10. Relay ripristinato da backup o svuotato: i client se ne accorgono (S2) e ripubblicano.
11. Dispositivo nuovo: recupera lo storico dalla casella con client mai online insieme; "storico incompleto" finché manca la seconda conferma.
12. App reinstallata o backup ripristinato: nessuna firma finché l'utente non conferma; ne esce un dispositivo nuovo.
13. Rientro con le 24 parole su installazione vuota.
14. Migrazione di relay: aggiunta del nuovo, rimozione del vecchio solo con la radice; un client rimasto offline ritrova il gruppo.
15. Quota esaurita: rifiuto esplicito, stato "non consegnato" visibile.

Diagnostica: stato del relay, lacune note, outbox, checkpoint, eventi in attesa e in sospeso con il motivo. Log correlati per eventId, senza contenuti né chiavi.

## 17. Simulatore: prerequisito, non accessorio

Otto giri di revisione su carta hanno trovato 185 difetti, 63 gravi. Negli ultimi tre giri ogni correzione dei livelli 1 e 2 ha introdotto errori nuovi. Queste regole non si possono più verificare leggendole.

Prima di qualunque uso reale il nucleo va eseguito in un simulatore che genera migliaia di storie casuali e a ogni storia verifica:

- **convergenza:** repliche con lo stesso insieme di eventi hanno lo stesso stato, in qualunque ordine di arrivo;
- **niente sparisce:** nessun evento valido di base diventa invisibile; al peggio è in sospeso e rilasciabile;
- **recupero:** da ogni stato raggiungibile l'utente rientra con le 24 parole;
- **il saldo somma a zero** e non torna indietro dopo una Resolution.

Il simulatore deve includere un avversario che: omette `deps`, biforca `prev`, pubblica in ritardo, usa dispositivi rubati prima e dopo il blocco, e un relay che omette, riordina e torna a uno stato vecchio.

## 18. Punti aperti e rischi noti

| Tema | Stato |
|---|---|
| Correzioni dell'ottavo giro (C2, C3(1), I3 sui discendenti, K2(a), C8, tetto I2) | Scritte, mai riattaccate: primi casi per il simulatore |
| Ordine del tetto di 4 dispositivi e spareggi per eventId (C3, K6) | Manipolabili da chi può generare molti eventi; il danno è recuperabile con la radice. Da rivedere |
| Furto di un admin del proprietario prima del blocco | Può aggiungere e rimuovere membri finché non è bloccato; si rimedia con frontiera e Annul |
| Gruppo di due | Nessun terzo testimone: il registro mostra chi ha scritto cosa, non chi ha ragione |
| Vice, passaggio di proprietà, più relay, rotazione delle chiavi | Fuori dalla prima versione |
| Riepiloghi periodici per storici lunghi | Non progettati |
| Verifiche di libreria | Verifica Ed25519 rigorosa in libsodium; funzioni disponibili nella build standard di libsodium.js; keystore di Android, iOS e browser; derivazione della radice dalle 24 parole |
| Anti-spam e moderazione della board pubblica | Fuori dal protocollo |
| Revisione indipendente | Necessaria prima di gestire soldi veri |

## 19. Cosa cambia rispetto alla 0.2

| 0.2 | 0.3 | Perché |
|---|---|---|
| ACK firmati per dispositivo, prove di completamento, tombstone di consegna | Conservazione a scadenza, checkpoint, outbox chiuso dalla copertura di un altro utente | Stesso risultato pratico con molte meno regole; un dispositivo inattivo non blocca più la pulizia |
| Tre relay in full mesh con federazione e anti-entropy | Un relay, nessun dialogo tra relay; i client ripubblicano | La federazione era la parte più costosa e meno necessaria |
| Recipient snapshot e `recipientSetHash` | Wrap a tutti i dispositivi validi, senza elenco dei destinatari | Più semplice, meno metadati |
| Clock di Lamport e version vector | `prev` per dispositivo e `deps` | Bastano, e non si possono truccare |
| Cifratura: scelta aperta tra per-dispositivo e chiavi di gruppo | Chiave usa-e-getta per busta, sigillata per dispositivo | Nessuna gestione di chiavi di gruppo |
| Certificati, revoca e recupero aperti | Catena d'identità, blocco definitivo con frontiera, 24 parole | §5 |
| Membership "versionata", autorità aperta | Registro lineare del solo proprietario | §6 |
| Eventi prodotti durante la finestra di revoca: politica aperta | Quarantena con conferma a mano | Ogni regola automatica provata è stata rotta |
| Relay con tecnologia indicata | Immagine Docker, linguaggio non fissato | §15 |

La review completa e il dettaglio dei giri di attacco sono nei documenti di lavoro del progetto ("Review del protocollo SaggiaDivisione" e "Soluzioni per il protocollo SaggiaDivisione").
