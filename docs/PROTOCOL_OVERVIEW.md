# SaggiaDivisione — Il protocollo in breve

*Overview tecnica · bozza 0.2 · 3 dicembre 2026*

## Un sistema distribuito, senza un server centrale obbligatorio

SaggiaDivisione nasce per condividere dati tra persone e dispositivi senza affidare lo storico e l'identità a un unico server. Il protocollo è generico: può alimentare una chatboard, un'applicazione per dividere le spese o altri servizi collaborativi.

Ogni dispositivo conserva localmente i dati e può funzionare anche offline. I relay sono punti di recapito: ricevono eventi, li conservano temporaneamente e li inoltrano quando i destinatari sono disponibili. Un Personal Node opzionale può conservare una replica permanente. Nessun nodo è il master e non è necessario usare una blockchain o raggiungere un consenso globale per ogni operazione.

```mermaid
flowchart LR
 A[Client Alice] <-->|Envelope e ACK| R1[Relay A]
 R1 <-->|Federazione| R2[Relay B]
 R2 <-->|Federazione| R3[Relay C]
 R3 <-->|Federazione| R1
 R2 <-->|Envelope e ACK| B[Telefono Bob]
 R3 <-->|Envelope e ACK| C[Laptop Bob]
 A <-->|Sync| P[Personal Node opzionale]
```

## Identità, autenticazione e comunicazione

L'identità dell'utente è crittografica e indipendente dai relay. Ogni dispositivo possiede chiavi proprie ed è autorizzato dall'identità dell'utente; può essere revocato senza eliminare l'intero account. L'autenticazione avviene mediante prova di possesso della chiave, mentre gli eventi sono firmati singolarmente. Le primitive previste sono Ed25519, X25519 e cifratura autenticata AEAD; TLS protegge il trasporto.

L'app contiene una lista iniziale di relay con hostname e chiave pubblica. In futuro gli stessi eventi potranno essere scambiati anche tramite rete locale, P2P diretto o file. Nei contesti privati il contenuto è cifrato end-to-end: il relay vede i metadati necessari alla consegna, non il contenuto. I gruppi hanno un proprietario e membership versionata. Relay e client propagano endpoint conosciuti, ma discovery non implica fiducia: bootstrap, conoscenza, trust e disponibilità sono proprietà distinte. Inviti via link/QR e associazione dei dispositivi richiedono prove di autorizzazione; i dettagli restano da validare.

## Gli eventi, non le sovrascritture

Ogni operazione genera un evento immutabile. Per modificare un messaggio o una spesa si aggiunge un nuovo evento, senza alterare quello originale. Ogni replica ricostruisce lo stato corrente a partire dagli eventi ricevuti. La causalità e gli ordinamenti logici (version vector e clock di Lamport) aiutano a gestire operazioni offline e concorrenti; le regole di conflitto appartengono all'applicazione.

Esempio chatboard: Alice scrive «Ci vediamo alle 20» e successivamente corregge in «Ci vediamo alle 21». Esistono due eventi, creazione e modifica, ma la UI mostra il testo aggiornato. Se due modifiche sono concorrenti, l'app deve risolverle in modo deterministico o mostrare il conflitto.

Esempio spese: Alice registra una cena da 60 euro, divisa in parti uguali con Bob. Bob deve 30 euro ad Alice. Se Alice corregge l'importo a 70 euro, una nuova revisione aggiorna il saldo a 35 euro. Due revisioni concorrenti non devono alterare il saldo silenziosamente: la risoluzione va gestita dalle regole dell'applicazione.

L'evento conserva la firma originale dell'autore; l'envelope è il contenitore di consegna, con firma del mittente e snapshot immutabile dei dispositivi destinatari conosciuti e autorizzati. Un client autorizzato può ridistribuire eventi altrui o cifrarli per un nuovo dispositivo tramite un nuovo envelope, senza rifirmarli come autore.

## Consegna indipendente e sincronizzazione

La conferma di consegna (ACK) appartiene al singolo dispositivo, non all'utente. Se Bob ha telefono e laptop e il telefono riceve un evento, il relay lo conserva per il laptop ancora offline. Solo dopo che entrambi lo hanno verificato e salvato persistentemente, il relay può rimuovere la copia temporanea, fatte salve le policy di revoca e scadenza. ACK non significa lettura umana. È firmato e vincolato a envelope e recipient snapshot: non completa altri envelope dello stesso evento. Event Store e outbox sono aggiornati atomicamente; accettazione del relay non equivale a consegna e i retry continuano fino agli ACK richiesti o a revoche valide.

I relay replicano automaticamente envelope, ACK e prove verificabili di completamento, riconciliandosi dopo le partizioni senza quorum. I tombstone di delivery impediscono la reintroduzione di consegne completate finché conservati; durata, quote e limiti anti-replay dopo GC restano aperti. Con un solo relay raggiungibile si opera sui dati disponibili, senza garanzia di accedere a quelli isolati altrove.

La sincronizzazione confronta gli storici e recupera gli eventi mancanti da una replica disponibile. Non presuppone che i dispositivi dello stesso utente si parlino direttamente. Il recapito può essere ritentato senza duplicare gli effetti applicativi. Lo stato converge quando le repliche ricevono gli stessi eventi validi, ma durante una disconnessione può differire. Il recupero può essere asincrono: il nuovo dispositivo lascia una richiesta sul relay, una replica risponde più tardi e il richiedente scarica e conferma in seguito. Nessuna contemporaneità online è richiesta. Se tutte le copie sono perse, non esiste un recupero garantito. Backup cifrato dell’identità e recupero dei dati sono distinti; un vecchio backup richiede attenzione a nuovi DeviceId e contatori. Il Personal Node è un normale dispositivo con ACK, anche limitabile a gruppi o sola lettura, e può esporre REST, MCP, Web UI o webhook.

## Primo PoC: chatboard distribuita

La chatboard è volutamente semplice: tutti gli utenti ammessi vedono tutti i messaggi. Serve a verificare autenticazione, firma, trasporto, modifica dei messaggi, ACK multi-dispositivo e recupero dello storico dopo periodi offline. Il PoC richiede tre relay indipendenti in full mesh, tre identità e almeno cinque dispositivi. Testa partizioni, crash, ACK contraffatti, storage pieno, rientro di relay obsoleti e perdita totale dei relay con ricostruzione dai client. La diagnostica rende visibili relay, gap conosciuti, percorsi e ACK pendenti. La divisione delle spese aggiungerà successivamente gruppi privati, autorizzazioni di dominio, ripartizioni e saldi.

La specifica estesa è in [PROTOCOL.md](PROTOCOL.md). Formati wire, gestione dettagliata delle chiavi, dettagli della federazione, inviti e recovery, retention di payload e tombstone e conflitti di membership devono ancora essere definiti; questa overview descrive il modello architetturale, non una promessa di interoperabilità o sicurezza già verificata.
