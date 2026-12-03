# SaggiaDivisione — Specifica del protocollo distribuito

**Versione:** 0.2 — bozza architetturale, 3 dicembre 2026
**Stato:** decisioni consolidate e proposte da validare; non ancora una specifica wire interoperabile.

## 1. Scopo e principi

Il protocollo permette a utenti e dispositivi di condividere dati senza dipendere da un server applicativo centrale. SaggiaDivisione è il caso d'uso delle spese condivise; una chatboard distribuita costituisce il primo proof of concept (PoC). Il protocollo deve essere indipendente dal dominio applicativo.

Decisioni consolidate: local-first e offline-first; identità crittografiche portabili; dispositivi autorizzabili e revocabili; eventi firmati e append-only; relay federati con persistenza temporanea; Personal Node opzionale con persistenza permanente; assenza di master globale, blockchain o quorum obbligatorio. La convergenza è eventuale, non una garanzia di consistenza immediata. Un utente deve poter lavorare offline e sincronizzare successivamente.

Le sezioni marcate **Proposta** dettagliano un possibile contratto implementativo, non una decisione già approvata. Le scelte aperte sono riepilogate alla fine.

## 2. Attori e responsabilità

| Attore | Responsabilità | Persistenza |
|---|---|---|
| Utente | Identità logica, autorizzazione dei propri dispositivi | Identità e credenziali |
| Dispositivo | Firma, verifica, cifratura, applicazione e sincronizzazione degli eventi | Storico locale permanente |
| Relay | Discovery/recapito e store-and-forward; nessuna autorità sul dominio | Temporanea, fino ad ACK o policy di scadenza |
| Personal Node | Replica opzionale sempre disponibile per l'utente | Permanente secondo policy locale |
| Gruppo | Contesto di condivisione, membri e autorizzazioni | Eventi di membership replicati |

Il Personal Node non è un master: la sua indisponibilità non impedisce la creazione di eventi locali. Un relay non deve poter modificare eventi validi, decidere saldi o risolvere conflitti applicativi. I relay federano automaticamente messaggi pendenti, ACK firmati e prove di completamento, senza master né quorum. Il PoC richiede tre relay indipendenti in full mesh; la topologia di produzione resta aperta.

## 3. Separazione dei livelli

- **Identity Protocol:** utenti, dispositivi, prove di possesso delle chiavi, autorizzazione e revoca.
- **Event Protocol:** eventi immutabili, firma originale, contenuto, riferimenti causali e validazione.
- **Delivery Protocol:** destinatari, accodamento, retry, ACK per dispositivo e retention.
- **Synchronization Protocol:** riconciliazione delle repliche, individuazione di eventi mancanti e replay.

Il trasporto non definisce l'identità di un utente. HTTP/WebSocket sono candidati per il relay; LAN, Nearby, P2P diretto e scambio tramite file sono trasporti possibili. Tutti devono rispettare le medesime regole di autenticità e validazione. Non è richiesta la connessione diretta tra i dispositivi di un utente.

## 4. Identità e autenticazione

Ogni utente ha un'identità crittografica indipendente dal relay. Ogni dispositivo possiede chiavi proprie e un'autorizzazione riconducibile all'identità utente. Le credenziali private non devono essere trasmesse al relay. La revoca di un dispositivo non equivale alla cancellazione dell'utente.

Primitive previste: Ed25519 per le firme; X25519 per accordo di chiavi; AEAD per cifratura autenticata; TLS per protezione del trasporto. X25519 da solo non cifra né autentica: occorrono derivazione delle chiavi, autenticazione delle chiavi pubbliche, gestione dei nonce e un formato di envelope definiti. Evitare protocolli crittografici improvvisati.

**Proposta — autenticazione di sessione:** il relay genera una challenge casuale, monouso e a breve scadenza; il dispositivo firma una rappresentazione canonica che comprende challenge, identificatore del relay, contesto del protocollo e dispositivo. Il relay verifica firma, autorizzazione e stato di revoca e apre una sessione limitata. La firma della sessione non sostituisce la firma dei singoli eventi. Proteggere da replay e riutilizzo cross-protocol.

**Proposta — registrazione dispositivo:** un dispositivo genera localmente le proprie chiavi; un'autorità dell'utente firma un certificato di autorizzazione che lega UserId, DeviceId e chiavi pubbliche. L'onboarding deve accertare il possesso della chiave privata del nuovo dispositivo. Il formato del certificato, il recupero dell'identità, la rotazione della chiave radice e la gestione delle revoche concorrenti restano aperti. Una revoca non può essere nota istantaneamente a repliche offline; la politica per eventi prodotti durante questa finestra è essenziale.

## 5. Discovery e bootstrap

L'app include una lista iniziale di relay, con hostname e chiave pubblica. Il bootstrap consente di trovare punti di accesso anche alla prima installazione, senza un registro unico obbligatorio. Distinguere relay conosciuto, fidato e disponibile: essere raggiungibile non equivale a essere autorizzato o affidabile.

**Proposta:** memorizzare configurazione, versione, stato di raggiungibilità e identità del relay; verificare la chiave attesa e TLS; consentire configurazione di relay aggiuntivi. Definire aggiornamento e rotazione delle chiavi di bootstrap senza fidarsi automaticamente di un endpoint che dichiara una nuova chiave. Relay e client possono propagare descrittori di relay conosciuti, senza attribuire loro automaticamente fiducia. Il formato dei descrittori, la discovery di utenti/dispositivi e la pubblicazione degli endpoint restano da specificare. I nomi visualizzati non sono identificatori sicuri.

## 6. Gruppi e membership

Il gruppo ha un proprietario e membership versionata. L'applicazione deve verificare non solo che la firma di un evento sia valida, ma anche che il suo autore fosse autorizzato a produrre quel tipo di evento secondo lo stato di membership rilevante. Le modifiche di membership devono essere verificabili anche offline.

**Proposta:** rappresentare creazione, invito/adesione, rimozione e cambio dei ruoli come eventi di controllo firmati. Ogni evento di contenuto riferisce la versione/epoca della membership e delle chiavi. Separare appartenenza al gruppo, autorizzazione a scrivere, accesso storico e diritto a ricevere eventi futuri. L'uscita o revoca non può cancellare dati già decrittati. Definire trasferimento di proprietà e comportamento in caso di owner perso o partizione.

## 7. Event model

Gli eventi sono immutabili, append-only. Una modifica o cancellazione applicativa produce un nuovo evento che riferisce l'oggetto o l'evento precedente. Non si sovrascrive un evento firmato. Tutte le repliche devono poter ricostruire la proiezione dal medesimo insieme di eventi validi.

### 7.1. Event ed Envelope

L'**Event** è l'unità immutabile di informazione; l'**Envelope** è l'unità di trasporto. Un intermediario autorizzato può trasportare un evento altrui in un nuovo envelope senza modificare l'evento né sostituirne la firma originale. Questo vale per gossip, nuovi dispositivi e recupero storico.

**Proposta — contratti logici, non formati wire:**

```text
Event {
  protocolVersion, applicationSchemaVersion, eventId, streamId, eventType,
  authorUserId, authorDeviceId, membershipVersion, deviceSequence,
  lamport, dependencies[], createdAt, payload, authorSignature
}
Envelope {
  protocolVersion, envelopeId, eventId, senderDeviceId,
  recipientDeviceIds[], recipientSetHash, authorizationContext,
  purpose, createdAt, encryptedEvent, senderSignature
}
```

La firma dell'autore copre la rappresentazione canonica dell'evento, esclusa la firma stessa; la firma del mittente copre i campi immutabili dell'envelope, inclusi ciphertext, EventId e recipient snapshot. Il tipo evento e altri metadati applicativi possono rimanere dentro l'evento cifrato se non necessari al recapito. La costruzione crittografica effettiva resta da validare (§12); i metadati mutabili di inoltro sono separati dalle parti firmate.

Il **recipient snapshot** è l'insieme immutabile dei dispositivi conosciuti e autorizzati al momento della creazione dell'envelope, con riferimento al contesto di autorizzazione. L'hash usa un insieme normalizzato e una serializzazione canonica da definire. Gli eventi di autorizzazione/revoca si propagano come eventi di controllo; un dispositivo aggiunto o scoperto dopo recupera lo storico secondo i permessi, senza ampliare retroattivamente lo snapshot.

Lo stesso EventId può comparire in envelope differenti, con destinatari diversi. EventId deduplica lo storico; EnvelopeId distingue consegne e ACK. Reimpacchettare o cambiare destinatari richiede un nuovo EnvelopeId. Un ID riutilizzato con contenuto differente è un'anomalia. Definire ID, serializzazione canonica, domain separation e negoziazione delle versioni prima dell'interoperabilità. Gli orari fisici sono informativi, non una fonte affidabile di ordine globale. Un relay può trasportare schemi applicativi sconosciuti; un client non deve applicarli senza supporto, né dichiararli validi senza le verifiche richieste.

## 8. Causalità, conflitti e proiezioni

Version vector e clock di Lamport sono strumenti previsti per causalità e ordinamento; la scelta della rappresentazione concreta resta aperta. Lamport da solo non distingue eventi concorrenti da eventi causalmente correlati. Un vector clock può farlo, ma richiede una strategia per dispositivi revocati, contatori e dimensione delle versioni. Non usare l'orologio di sistema come criterio unico di vittoria.

**Proposta:** identificare ogni flusso di origine per dispositivo e contatore monotono persistente; usare riferimenti di dipendenza o vettori per ricostruire causalità e lacune. Un contatore non deve ripartire dopo reinstallazione sotto la stessa identità di dispositivo. Un tie-break deterministico può ordinare la visualizzazione di eventi concorrenti, ma non stabilisce automaticamente quale transazione sia corretta.

La risoluzione dei conflitti è applicativa. Nella chatboard due modifiche concorrenti allo stesso messaggio possono essere mostrate o risolte con regole deterministiche. Nelle spese condivise sovrascrivere silenziosamente due revisioni concorrenti può alterare i saldi: rendere esplicito il conflitto e registrare la risoluzione come evento. I saldi sono proiezioni, non la fonte autorevole. Usare importi in unità minime intere e valuta esplicita nella futura applicazione spese.

## 9. Delivery e ACK per dispositivo

Decisione fondamentale aggiornata: la conferma di un dispositivo NON rappresenta la conferma di tutti i dispositivi dell'utente. Il relay conserva il messaggio fino alla conferma di ogni dispositivo destinatario, salvo revoche e policy di retention. Non si presume che i dispositivi dello stesso utente si parlino direttamente.

L'ACK significa ricezione, verifica e salvataggio persistente; non significa che la persona abbia letto il messaggio nella UI. Un ACK non deve precedere il commit locale. Un messaggio ricevuto due volte va deduplicato; la seconda ricezione può comunque generare nuovamente l'ACK.

**Registro di consegna:** mantenere per ogni envelope lo snapshot e lo stato pending/acknowledged/revoked/expired di ciascun destinatario. Ogni ACK è firmato dal dispositivo destinatario e lega almeno EnvelopeId, EventId, recipientSetHash e RecipientDeviceId, con contesto/versione del protocollo. Le prove sono verificabili indipendentemente da sessione e relay. Un ACK per A non soddisfa B; un ACK per un envelope non completa un altro envelope dello stesso evento. Un destinatario che possiede già l'evento può confermare un nuovo envelope dopo averlo verificato, senza duplicare l'evento.

**Transactional Outbox:** creazione dell'evento nell'Event Store e registrazione della consegna pendente avvengono nella stessa transazione locale. L'outbox può contenere riferimenti anziché una seconda copia integrale del payload. L'evento rimane nello storico permanente; l'outbox resta pendente fino agli ACK richiesti o a revoche valide per i destinatari residui. Accettazione durevole da parte di un relay non equivale a consegna: retry con backoff/jitter e ripubblicazione su altri relay continuano fino alle prove richieste. Scadenza, rifiuto o errore permanente restano visibili e non diventano successo; conservare la possibilità di recupero secondo policy. Anche la prova di completamento deve essere verificata dal client prima di chiudere l'outbox.

Sul ricevente, evento/inbox e stato necessario a rigenerare l'ACK sono persistiti atomicamente prima dell'invio. Un crash dopo commit e prima dell'ACK deve consentirne la rigenerazione al riavvio.

Esempio: Bob ha telefono e laptop. Alice pubblica E1. Il relay riceve ACK dal telefono, ma il laptop è offline: E1 rimane disponibile. Il laptop torna online, valida e salva E1, poi conferma. Solo allora la copia temporanea può essere rimossa secondo policy.

Il destinatario deve distinguere eventi non ancora applicabili per dipendenze mancanti da eventi invalidi. **Proposta:** persistere i primi in una inbox verificata e chiedere le dipendenze; definire esplicitamente se tale persistenza soddisfa l'ACK. Non confermare come valido un evento non verificabile.

## 10. Retention e disponibilità

La persistenza temporanea evita di trasformare ogni relay in un archivio permanente. La persistenza a lungo termine appartiene ai client e ai Personal Node opzionali. La rimozione di una copia dal relay non equivale alla cancellazione logica del contenuto dal gruppo.

Un dispositivo inattivo indefinitamente può impedire il garbage collection. Occorre definire retention massima, quote, revoca/inattività e recupero dopo scadenza. La scadenza è una rinuncia alla garanzia di recapito da quel relay, non un ACK fittizio. Dopo la scadenza il recupero dipende dalla presenza di almeno una replica raggiungibile. Se tutte le copie permanenti sono perse, il protocollo non può recuperare l'evento.

### 10.1. Prove di completamento e tombstone

**Proposta — DeliveryCompletion:** `{ envelopeId, eventId, recipientSetHash, receipts[], revocationProofs[] }`, con snapshot firmato o riferimento verificabile all'envelope. Ogni relay verifica autonomamente la copertura di tutti i destinatari: ACK valido del relativo dispositivo oppure revoca emessa dall'autorità competente, applicabile a quella consegna. L'autorità, la causalità e la validità temporale delle revoche restano da precisare; una revoca ambigua non giustifica GC. Non basta la dichiarazione di completamento firmata da un relay.

Verificata la prova, il relay può eliminare il payload e conservare un **tombstone di delivery** con le evidenze necessarie a verificarlo. È distinto da un evento applicativo di cancellazione. Se B torna online con un envelope che A ha già completato, A propaga la prova e B elimina la copia dopo verifica; non ricomincia la consegna. ACK e completamenti devono riconciliarsi anche quando il payload è già stato eliminato. Nessun relay elimina una copia solo assumendo che un altro la conservi.

Durata di tombstone, retention dei payload, quote e trattamento dei relay assenti oltre tale durata sono **aperti**. Con memoria limitata non si garantisce la soppressione eterna dei replay: dopo GC delle prove un vecchio envelope può riapparire. Occorrono limiti espliciti e una politica da validare per replay, scadenze ed eventuali epoche di rientro; la deduplicazione locale dell'EventId evita effetti duplicati ma non tutto il traffico. Distinguere retry dello stesso envelope, trasferimento storico intenzionale in nuovo envelope, duplicato e replay ostile. Una scadenza del payload non produce una prova di completamento.

### 10.2. Federazione automatica relay-relay

La federazione replica automaticamente envelope pendenti, ACK firmati e prove di completamento tra peer autorizzati. Ogni relay può accettare e recapitare autonomamente senza maggioranza, leader o contatto con un altro relay. Con un solo relay raggiungibile si opera sui dati presenti o successivamente pubblicati su quel relay; non si promette accesso immediato a dati isolati altrove.

**Proposta di flusso:** autenticazione reciproca dei relay e controllo delle autorizzazioni; persistenza locale prima dell'accettazione; inoltro ai peer con deduplicazione per EnvelopeId; propagazione indipendente di ACK/completamenti; riconciliazione periodica e dopo riconnessione (**anti-entropy**) degli inventari di pending, ricevute e tombstone. Richiedere elementi mancanti con paginazione, limiti e backpressure; tollerare duplicati, riordino e ACK arrivati prima del payload. Un record non verificabile va isolato o richiesto con il suo contesto, mai usato per cancellare dati.

Il PoC usa tre relay indipendenti in full mesh. Aggiunta o sostituzione di relay non cambia identità o eventi. Protocollo wire, inventari, politica di replica, ammissione dei peer e topologia futura restano da validare; discovery non autorizza automaticamente un peer a ricevere dati. I relay non decifrano i payload privati, ma verificano firme e prove di delivery necessarie alle proprie decisioni. Una loro ricevuta di storage non è un ACK destinatario.

A storage esaurito, il relay rifiuta esplicitamente nuove accettazioni senza dichiararle persistite; il client mantiene la consegna pendente e prova altri relay. Non eliminare messaggi non consegnati fuori da una policy dichiarata. La perdita totale dei relay deve essere recuperabile aggiungendo relay fidati, autenticandosi, ripubblicando pending e riconciliando gli storici dalle repliche superstiti, senza backup dei vecchi relay.

## 11. Sincronizzazione e anti-entropy

Delivery e sincronizzazione sono complementari. Delivery spinge eventi verso destinatari specifici; sincronizzazione confronta gli storici per colmare lacune dopo offline prolungato, reinstallazione autorizzata o perdita di una coda relay. Può avvenire con altri client o Personal Node, attraverso qualsiasi trasporto supportato e con verifica identica.

**Proposta — sequenza:** autenticazione reciproca o tramite sessione; scambio dei contesti accessibili e riepiloghi per origine; richiesta degli intervalli/ID mancanti; trasferimento paginato di eventi; verifica e commit idempotente; aggiornamento del riepilogo; ripetizione fino a convergenza o interruzione. Un massimo contatore non dimostra l'assenza di lacune: rappresentare intervalli o gap. Eventi ricevuti fuori ordine devono essere gestibili; non avanzare un watermark contiguo oltre un buco.

La convergenza richiede che gli eventi validi arrivino a tutte le repliche autorizzate interessate e che i reducer siano deterministici. Snapshot e compattazione non fanno parte del PoC: un futuro snapshot deve conservare prove, causalità e storia necessarie per riconciliazione e revoche.

### 11.1. Gossip e recupero asincrono

Ogni client autorizzato può propagare eventi originati da altri, ACK firmati e prove di completamento, tramite relay o trasporti diretti. La propagazione conserva autenticità e permessi; non dipende dal mittente originale. Ripubblicare lo stesso envelope è un retry; trasferire lo storico a destinatari diversi richiede un nuovo envelope e autorizzazione all'accesso storico. Non inoltrare chiavi o dati a soggetti non autorizzati.

**Proposta — messaggi di controllo:** `SyncRequest` indica contesto autorizzato, riepilogo con gap e dati richiesti; `SyncResponse` porta eventi originali o riepiloghi; `SyncContinuation` prosegue pagine tramite cursore; `SyncReceipt` conferma quanto verificato e salvato. Correlazione richiesta/risposta, cursori riprendibili, limiti e scadenze restano da specificare. Questi messaggi usano envelope autenticati e, quando necessario, cifrati; beneficiano di persistenza temporanea, federazione e ACK di delivery. SyncReceipt descrive il progresso della sincronizzazione e non sostituisce implicitamente gli ACK degli envelope.

Un nuovo telefono pubblica una richiesta sul relay e si disconnette. Una replica autorizzata si collega ore dopo, riceve la richiesta e pubblica risposte paginabili cifrate per il telefono. Quest'ultimo torna online, verifica firme originali e permessi, salva, conferma e richiede le pagine successive. I client non devono essere online contemporaneamente. Retry e richieste duplicate sono idempotenti; un relay vuoto non può produrre lo storico: serve almeno una replica o backup con dati e chiavi necessari.

## 12. Cifratura e confini di fiducia

Il contenuto deve essere cifrato end-to-end quando il contesto è privato; il relay può vedere metadati necessari al recapito ma non il payload. Per la chatboard pubblica, la visibilità universale è una regola applicativa deliberata e non dimostra la riservatezza di gruppi privati. TLS resta necessario anche con E2E.

**Proposta:** definire un envelope cifrato autenticato per destinatari o chiavi di gruppo con epoche. La scelta tra cifratura per dispositivo e chiavi di gruppo, la distribuzione/rotazione, il recupero storico, forward secrecy e post-compromise security restano aperti. Non dichiarare queste proprietà prima di averle progettate e verificate. Proteggere chiavi locali con i servizi sicuri della piattaforma; considerare backup cifrato e perdita del dispositivo. Un relay malevolo può omettere, ritardare o osservare traffico e metadati: la firma non garantisce disponibilità né anonimato.

## 13. Affidabilità, abusi e limiti

**Proposta:** retry con backoff e jitter; limiti di dimensione, rate limit, quota per identità e relay; paginazione e backpressure; gestione esplicita degli errori permanenti e transitori. Verificare input non fidato prima di allocazioni costose; bloccare replay, duplicati e invii non autorizzati. Definire limiti di dipendenze, eventi fuori ordine e richieste di sync. Un'identità crittografica non prova che l'utente sia una persona unica: una board pubblica richiede policy anti-spam e moderazione separate.

Un sistema senza quorum può avere partizioni e stati temporaneamente diversi. Non promettere consistenza forte, consegna esattamente una volta o disponibilità in assenza di qualsiasi replica. Il modello pratico è recapito ritentabile almeno una volta quando possibile e applicazione idempotente.

## 14. PoC: distributed chatboard

Board comune: tutti gli utenti ammessi vedono tutti i messaggi. Non occorre implementare subito gruppi privati o contabilità. Il PoC deve verificare identità, comunicazione, persistenza, autenticità, modifiche e sincronizzazione; non soltanto una chat WebSocket centralizzata.

**Proposta di eventi:** `MessageCreated`, `MessageEdited`, `MessageDeleted`; gli ultimi due riferiscono il messaggio e la revisione di base. Per il PoC soltanto l'autore modifica/cancella i propri messaggi; il conflitto concorrente deve essere osservabile. Un tombstone è una cancellazione logica, non una garanzia di cancellazione fisica.

**Criteri di accettazione proposti:**

1. Due identità su dispositivi distinti si autenticano e condividono un messaggio tramite relay.
2. Il destinatario offline riceve dopo il ritorno online; riavvio del relay non perde la coda persistita.
3. Due dispositivi dello stesso utente ricevono indipendentemente; l'ACK del primo non elimina la consegna al secondo.
4. Crash dopo commit e prima dell'ACK: il retry non duplica il messaggio.
5. Firma alterata o dispositivo non autorizzato: evento respinto; challenge riutilizzata: autenticazione respinta.
6. Creazione e modifica offline, invio fuori ordine e duplicati: proiezione coerente dopo sync.
7. Modifiche concorrenti: esito deterministico o conflitto esplicito; nessuna perdita silenziosa della storia.
8. Relay non raggiungibile: creazione locale e recupero successivo. Verificare obbligatoriamente i tre relay federati e, separatamente, una replica permanente opzionale.
9. Revoca e scadenza: il comportamento rispetta la policy definita; recupero storico mediante replica superstite.

Configurazione minima del PoC: **tre relay indipendenti in full mesh, tre identità, almeno cinque dispositivi e una board**. Un client headless che condivida il core applicativo è una proposta utile per rendere ripetibili gli scenari di guasto.

**Ulteriori test di accettazione:**

10. Pubblicazione su A e ricezione da B senza ulteriore intervento del mittente: replica automatica e ACK convergono su tutti i relay.
11. Un solo relay disponibile accetta e recapita senza quorum; un nuovo dispositivo presenta prove di autorizzazione verificabili localmente.
12. Partizione e rientro di B dopo il completamento su A: anti-entropy propaga il tombstone e impedisce la resurrezione entro la retention delle prove.
13. ACK contraffatti, per altro dispositivo o altro recipientSetHash non completano la consegna; prova incompleta o revoca non verificabile non permette GC.
14. Due envelope dello stesso evento con snapshot diversi restano indipendenti; il destinatario conferma entrambi senza duplicare lo storico.
15. Nuovo dispositivo non noto al mittente recupera lo storico anche con client mai contemporaneamente online, relay inizialmente vuoti e ripresa dopo interruzione di una pagina.
16. Crash prima/dopo commit di Event Store e outbox, e perdita del relay prima della replica: nessuna creazione confermata localmente perde lo stato pendente; retry su altro relay fino agli ACK.
17. Mittente originale offline: un altro client autorizzato propaga evento e ACK, senza sostituire la firma dell'autore.
18. Perdita totale e sostituzione dei tre relay: ripubblicazione pending e recupero storico da client superstiti senza restore dei relay.
19. Quota/storage esaurito e scadenza di payload/tombstone: rifiuto esplicito, retry alternativo, stato non consegnato e limite anti-replay osservabili.
20. Discovery di relay non fidato non modifica il trust; invito, pairing, revoca e ripristino di vecchio backup rispettano autorizzazioni e unicità delle sequenze.

**Diagnostica del PoC:** mostrare raggiungibilità e identità dei relay, stato federazione/ultima riconciliazione, eventi locali e gap conosciuti, dispositivi e recipient snapshot, outbox/retry/errori, ACK pendenti, scadenze/completamenti e percorso di arrivo. Separare «nessuna lacuna conosciuta», «consegna in corso», «offline» e «conflitto»: nessuna replica può escludere eventi ancora offline. Log correlati tramite EventId/EnvelopeId, senza payload privati, credenziali o chiavi; dettaglio e retention dei log da definire.

## 15. Applicazione futura: divisione spese

Una spesa nasce con un evento, contiene pagatore, importo, valuta e ripartizione. Modifiche, annullamenti e regolazioni sono nuovi eventi. Ogni replica calcola saldi locali dallo storico valido. Una modifica concorrente richiede una regola di dominio; la semplice vittoria dell'ultimo timestamp non è sufficiente. Il protocollo non esegue pagamenti bancari e non garantisce che una dichiarazione di pagamento corrisponda a un trasferimento reale.

Un **partecipante virtuale** può figurare nella ripartizione economica senza avere installato l'app. È un concetto applicativo: non possiede implicitamente identità crittografica, dispositivi o ACK. L'associazione successiva a un utente reale deve essere esplicita e verificabile secondo le regole del dominio.

## 16. Integrazione e stack

Stack discusso: TypeScript, React, Capacitor, .NET, SQLite e Docker. Separare core del protocollo, adattatori di storage/trasporto e applicazione. **Proposta:** relay .NET containerizzato, client React/Capacitor e storage SQLite dove supportato; definire adattatore web e compatibilità crittografica prima di scegliere librerie. Un eventuale MCP è un'interfaccia sopra un client/nodo autorizzato, non sostituisce il protocollo: accesso limitato per identità, consenso per azioni e nessuna esposizione di chiavi private. L'integrazione MCP resta da progettare.

### 16.1. Personal Node

Il Personal Node è un normale dispositivo autorizzato dell'utente, con proprie chiavi e ACK quando incluso nello snapshot. Può essere limitato a determinati gruppi e alla sola lettura: può confermare la persistenza dei dati senza acquisire il diritto di generare modifiche applicative. Offre una replica permanente anche quando gli smartphone sono spenti, senza essere obbligatorio. Può esporre REST API, MCP, Web UI e webhook con autenticazione e permessi espliciti; contratti, gestione degli accessi ed esposizione di rete restano da progettare.

### 16.2. Inviti, pairing e bootstrap operativo

Inviti via link/QR e scambio di identità in prossimità devono verificare identità e permessi, senza fidarsi dei nomi visualizzati. **Proposte da validare:** invito con autorizzazione firmata già utilizzabile mentre l'invitante è offline, oppure richiesta che attende approvazione successiva; definire scadenza, destinatario, monouso, revoca e protezione dai replay. Associare un nuovo dispositivo richiede prova di possesso delle sue chiavi e certificato autorizzato, non il semplice possesso del link.

Distinguere quattro proprietà: **bootstrap** (distribuito nell'app), **known** (scoperto), **trusted** (esplicitamente autorizzato), **available** (raggiungibile). Non sono stati esclusivi: un relay può essere fidato e offline. Link, QR e configurazione manuale possono condividere endpoint e identità dei relay; l'importazione deve verificare la chiave e rendere esplicito il trust. Nessuna pubblicità di peer cambia da sola l'autorizzazione.

Per il PoC è **proposta** una whitelist locale delle identità utente con certificati firmati dei dispositivi, verificabili anche dall'unico relay online. La challenge prova il possesso della chiave, non il diritto di accesso; verificare entrambi. Politica di ammissione, distribuzione della whitelist e aggiornamento revoche restano aperti, inclusa la finestra di revoche ignote durante partizioni.

### 16.3. Backup e ripristino

Il backup cifrato deve includere identità utente e credenziali di recupero, gruppi, relay e relativi riferimenti di trust, contatti e, secondo il modello crittografico, chiavi necessarie allo storico. L'Event Store completo è consigliato; senza di esso il recupero dei dati dipende da repliche superstiti. Trasferire l'identità non equivale a recuperare lo storico. Il relay temporaneo non è un backup.

Dopo il ripristino di un vecchio backup è preferibile generare nuove chiavi e un nuovo DeviceId, autorizzarlo e riconciliare dati e revoche, evitando riuso di contatori o nonce. Non riattivare automaticamente credenziali revocate. Formato del backup, protezione delle credenziali, recovery della root key, rotazione e autorità di riassociazione restano da validare; non promettere recupero se sono perdute tutte le copie o le chiavi necessarie.

## 17. Decisioni ancora necessarie prima della specifica wire

| Tema | Da definire |
|---|---|
| Identità | Formato certificati, recupero, pairing, revoca concorrente e validità temporale |
| Discovery | Lookup utenti/dispositivi, descrittori, ammissione peer e aggiornamento bootstrap |
| Eventi | Schema canonico Event/Envelope, firme, ID, versioning, limiti e dipendenze |
| Causalità | Rappresentazione vettori/clock, gap, equivocation e conflitti |
| Membership | Autorità, inviti, owner recovery, epoche, revoca durante partizioni |
| E2E | Protocollo di distribuzione chiavi, AEAD/KDF, rotazione e history access |
| Delivery | Formato snapshot/ACK/completamenti, verifica revoche, inventari federazione e retry |
| Retention | Durata payload/tombstone, quote, inattività, replay dopo GC e rientro relay |
| Sync | Messaggi, paging, autorizzazione, riepiloghi e snapshot futuri |
| PoC | Politiche pubbliche, storage web, test interoperabilità e threat model |

Questi punti non impediscono di prototipare, ma impediscono di dichiarare oggi una specifica completa e interoperabile. Prima del rilascio sono necessari test di partizione/crash, test crittografici e una revisione indipendente della sicurezza.