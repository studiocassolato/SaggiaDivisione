# SaggiaDivisione — Specifica del protocollo distribuito

**Versione:** 0.1 — bozza architetturale, 3 dicembre 2026  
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

Il Personal Node non è un master: la sua indisponibilità non impedisce la creazione di eventi locali. Un relay non deve poter modificare eventi validi, decidere saldi o risolvere conflitti applicativi. I relay non sono necessariamente collegati tra loro; l'esatta topologia di inoltro resta da specificare.

## 3. Separazione dei livelli

- **Identity Protocol:** utenti, dispositivi, prove di possesso delle chiavi, autorizzazione e revoca.
- **Event Protocol:** envelope, firma, contenuto, riferimenti causali e validazione.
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

**Proposta:** memorizzare configurazione, versione, stato di raggiungibilità e identità del relay; verificare la chiave attesa e TLS; consentire configurazione di relay aggiuntivi. Definire aggiornamento e rotazione delle chiavi di bootstrap senza fidarsi automaticamente di un endpoint che dichiara una nuova chiave. La discovery di utenti/dispositivi, la pubblicazione degli endpoint e la propagazione delle informazioni tra relay non sono ancora specificate. I nomi visualizzati non sono identificatori sicuri.

## 6. Gruppi e membership

Il gruppo ha un proprietario e membership versionata. L'applicazione deve verificare non solo che la firma di un evento sia valida, ma anche che il suo autore fosse autorizzato a produrre quel tipo di evento secondo lo stato di membership rilevante. Le modifiche di membership devono essere verificabili anche offline.

**Proposta:** rappresentare creazione, invito/adesione, rimozione e cambio dei ruoli come eventi di controllo firmati. Ogni evento di contenuto riferisce la versione/epoca della membership e delle chiavi. Separare appartenenza al gruppo, autorizzazione a scrivere, accesso storico e diritto a ricevere eventi futuri. L'uscita o revoca non può cancellare dati già decrittati. Definire trasferimento di proprietà e comportamento in caso di owner perso o partizione.

## 7. Event model

Gli eventi sono immutabili, append-only. Una modifica o cancellazione applicativa produce un nuovo evento che riferisce l'oggetto o l'evento precedente. Non si sovrascrive un evento firmato. Tutte le repliche devono poter ricostruire la proiezione dal medesimo insieme di eventi validi.

**Proposta — envelope logico (nomi e formato non normativi):**

```json
{
  "protocolVersion": 1,
  "eventId": "opaque-unique-id",
  "streamId": "group-or-board-id",
  "eventType": "application-defined",
  "authorUserId": "user-id",
  "authorDeviceId": "device-id",
  "membershipVersion": "membership-reference",
  "deviceSequence": 42,
  "lamport": 87,
  "dependencies": ["event-id"],
  "createdAt": "2026-12-03T16:00:00Z",
  "ciphertext": "...",
  "signature": "..."
}
```

Il tipo evento e altri metadati applicativi possono essere collocati nel payload cifrato se non necessari al recapito. La firma deve coprire tutti i campi immutabili rilevanti e il contenuto cifrato; i metadati mutabili di inoltro vanno separati. Definire serializzazione canonica, identificatori e domain separation prima di implementare l'interoperabilità. Gli orari fisici hanno funzione informativa, non sono una fonte affidabile di ordine globale. Un ID riutilizzato con contenuto differente è un'anomalia, non una normale duplicazione.

## 8. Causalità, conflitti e proiezioni

Version vector e clock di Lamport sono strumenti previsti per causalità e ordinamento; la scelta della rappresentazione concreta resta aperta. Lamport da solo non distingue eventi concorrenti da eventi causalmente correlati. Un vector clock può farlo, ma richiede una strategia per dispositivi revocati, contatori e dimensione delle versioni. Non usare l'orologio di sistema come criterio unico di vittoria.

**Proposta:** identificare ogni flusso di origine per dispositivo e contatore monotono persistente; usare riferimenti di dipendenza o vettori per ricostruire causalità e lacune. Un contatore non deve ripartire dopo reinstallazione sotto la stessa identità di dispositivo. Un tie-break deterministico può ordinare la visualizzazione di eventi concorrenti, ma non stabilisce automaticamente quale transazione sia corretta.

La risoluzione dei conflitti è applicativa. Nella chatboard due modifiche concorrenti allo stesso messaggio possono essere mostrate o risolte con regole deterministiche. Nelle spese condivise sovrascrivere silenziosamente due revisioni concorrenti può alterare i saldi: rendere esplicito il conflitto e registrare la risoluzione come evento. I saldi sono proiezioni, non la fonte autorevole. Usare importi in unità minime intere e valuta esplicita nella futura applicazione spese.

## 9. Delivery e ACK per dispositivo

Decisione fondamentale aggiornata: la conferma di un dispositivo NON rappresenta la conferma di tutti i dispositivi dell'utente. Il relay conserva il messaggio fino alla conferma di ogni dispositivo destinatario, salvo revoche e policy di retention. Non si presume che i dispositivi dello stesso utente si parlino direttamente.

L'ACK significa ricezione, verifica e salvataggio persistente; non significa che la persona abbia letto il messaggio nella UI. Un ACK non deve precedere il commit locale. Un messaggio ricevuto due volte va deduplicato; la seconda ricezione può comunque generare nuovamente l'ACK.

**Proposta — registro di consegna:** per ogni evento conservare un insieme di destinatari DeviceId e lo stato pending/acknowledged/revoked/expired di ciascuno. L'ACK lega almeno EventId, DeviceId e contesto di consegna, ed è autenticato; per inoltro tra relay è preferibile una prova firmata verificabile. L'ACK del dispositivo A non può soddisfare quello di B. Il mittente conserva separatamente l'outbox finché non ha evidenza della presa in carico richiesta; accettazione del relay e ACK del destinatario sono stati distinti.

Esempio: Bob ha telefono e laptop. Alice pubblica E1. Il relay riceve ACK dal telefono, ma il laptop è offline: E1 rimane disponibile. Il laptop torna online, valida e salva E1, poi conferma. Solo allora la copia temporanea può essere rimossa secondo policy.

Il destinatario deve distinguere eventi non ancora applicabili per dipendenze mancanti da eventi invalidi. **Proposta:** persistere i primi in una inbox verificata e chiedere le dipendenze; definire esplicitamente se tale persistenza soddisfa l'ACK. Non confermare come valido un evento non verificabile.

## 10. Retention e disponibilità

La persistenza temporanea evita di trasformare ogni relay in un archivio permanente. La persistenza a lungo termine appartiene ai client e ai Personal Node opzionali. La rimozione di una copia dal relay non equivale alla cancellazione logica del contenuto dal gruppo.

Un dispositivo inattivo indefinitamente può impedire il garbage collection. Occorre definire retention massima, quote, revoca/inattività e recupero dopo scadenza. La scadenza è una rinuncia alla garanzia di recapito da quel relay, non un ACK fittizio. Dopo la scadenza il recupero dipende dalla presenza di almeno una replica raggiungibile. Se tutte le copie permanenti sono perse, il protocollo non può recuperare l'evento.

**Proposta:** fotografare i destinatari autorizzati al momento dell'invio; i dispositivi aggiunti dopo recuperano lo storico mediante sincronizzazione secondo permessi. I dispositivi revocati non bloccano indefinitamente la coda, ma la revoca deve essere verificata. La semantica di ACK/GC tra relay multipli, l'eventuale trasferimento di responsabilità e il trattamento dei destinatari sconosciuti richiedono un contratto preciso. Nessun relay dovrebbe eliminare la propria copia assumendo senza prova che un altro la conservi.

## 11. Sincronizzazione e anti-entropy

Delivery e sincronizzazione sono complementari. Delivery spinge eventi verso destinatari specifici; sincronizzazione confronta gli storici per colmare lacune dopo offline prolungato, reinstallazione autorizzata o perdita di una coda relay. Può avvenire con altri client o Personal Node, attraverso qualsiasi trasporto supportato e con verifica identica.

**Proposta — sequenza:** autenticazione reciproca o tramite sessione; scambio dei contesti accessibili e riepiloghi per origine; richiesta degli intervalli/ID mancanti; trasferimento paginato di eventi; verifica e commit idempotente; aggiornamento del riepilogo; ripetizione fino a convergenza o interruzione. Un massimo contatore non dimostra l'assenza di lacune: rappresentare intervalli o gap. Eventi ricevuti fuori ordine devono essere gestibili; non avanzare un watermark contiguo oltre un buco.

La convergenza richiede che gli eventi validi arrivino a tutte le repliche autorizzate interessate e che i reducer siano deterministici. Snapshot e compattazione non fanno parte del PoC: un futuro snapshot deve conservare prove, causalità e storia necessarie per riconciliazione e revoche.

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
8. Relay non raggiungibile: creazione locale e recupero successivo. Testare un secondo relay e una replica permanente quando disponibili.
9. Revoca e scadenza: il comportamento rispetta la policy definita; recupero storico mediante replica superstite.

## 15. Applicazione futura: divisione spese

Una spesa nasce con un evento, contiene pagatore, importo, valuta e ripartizione. Modifiche, annullamenti e regolazioni sono nuovi eventi. Ogni replica calcola saldi locali dallo storico valido. Una modifica concorrente richiede una regola di dominio; la semplice vittoria dell'ultimo timestamp non è sufficiente. Il protocollo non esegue pagamenti bancari e non garantisce che una dichiarazione di pagamento corrisponda a un trasferimento reale.

## 16. Integrazione e stack

Stack discusso: TypeScript, React, Capacitor, .NET, SQLite e Docker. Separare core del protocollo, adattatori di storage/trasporto e applicazione. **Proposta:** relay .NET containerizzato, client React/Capacitor e storage SQLite dove supportato; definire adattatore web e compatibilità crittografica prima di scegliere librerie. Un eventuale MCP è un'interfaccia sopra un client/nodo autorizzato, non sostituisce il protocollo: accesso limitato per identità, consenso per azioni e nessuna esposizione di chiavi private. L'integrazione MCP resta da progettare.

## 17. Decisioni ancora necessarie prima della specifica wire

| Tema | Da definire |
|---|---|
| Identità | Formato certificati, recupero, pairing, revoca concorrente e validità temporale |
| Discovery | Lookup utenti/dispositivi, routing tra relay, trust e aggiornamento bootstrap |
| Eventi | Schema canonico, firma, ID, versioning, limiti, payload e dipendenze |
| Causalità | Rappresentazione vettori/clock, gap, equivocation e conflitti |
| Membership | Autorità, inviti, owner recovery, epoche, revoca durante partizioni |
| E2E | Protocollo di distribuzione chiavi, AEAD/KDF, rotazione e history access |
| Delivery | Snapshot destinatari, ACK verificabili, semantica multi-relay e responsabilità outbox |
| Retention | Durata, quote, inattività, recupero dopo expiry e GC |
| Sync | Messaggi, paging, autorizzazione, riepiloghi e snapshot futuri |
| PoC | Politiche pubbliche, storage web, test interoperabilità e threat model |

Questi punti non impediscono di prototipare, ma impediscono di dichiarare oggi una specifica completa e interoperabile. Prima del rilascio sono necessari test di partizione/crash, test crittografici e una revisione indipendente della sicurezza.