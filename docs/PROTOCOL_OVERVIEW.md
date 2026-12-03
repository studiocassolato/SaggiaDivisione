# SaggiaDivisione — Il protocollo in breve

*Overview tecnica · bozza 0.1 · 3 dicembre 2026*

## Un sistema distribuito, senza un server centrale obbligatorio

SaggiaDivisione nasce per condividere dati tra persone e dispositivi senza affidare lo storico e l'identità a un unico server. Il protocollo è generico: può alimentare una chatboard, un'applicazione per dividere le spese o altri servizi collaborativi.

Ogni dispositivo conserva localmente i dati e può funzionare anche offline. I relay sono punti di recapito: ricevono eventi, li conservano temporaneamente e li inoltrano quando i destinatari sono disponibili. Un Personal Node opzionale può conservare una replica permanente. Nessun nodo è il master e non è necessario usare una blockchain o raggiungere un consenso globale per ogni operazione.

```mermaid
flowchart LR
 A[Client Alice] <-->|Eventi e ACK| R[Relay]
 R <-->|Eventi e ACK| B[Telefono Bob]
 R <-->|Eventi e ACK| C[Laptop Bob]
 A <-->|Sync opzionale| P[Personal Node]
```

## Identità, autenticazione e comunicazione

L'identità dell'utente è crittografica e indipendente dai relay. Ogni dispositivo possiede chiavi proprie ed è autorizzato dall'identità dell'utente; può essere revocato senza eliminare l'intero account. L'autenticazione avviene mediante prova di possesso della chiave, mentre gli eventi sono firmati singolarmente. Le primitive previste sono Ed25519, X25519 e cifratura autenticata AEAD; TLS protegge il trasporto.

L'app contiene una lista iniziale di relay con hostname e chiave pubblica. In futuro gli stessi eventi potranno essere scambiati anche tramite rete locale, P2P diretto o file. Nei contesti privati il contenuto è cifrato end-to-end: il relay vede i metadati necessari alla consegna, non il contenuto. I gruppi hanno un proprietario e membership versionata.

## Gli eventi, non le sovrascritture

Ogni operazione genera un evento immutabile. Per modificare un messaggio o una spesa si aggiunge un nuovo evento, senza alterare quello originale. Ogni replica ricostruisce lo stato corrente a partire dagli eventi ricevuti. La causalità e gli ordinamenti logici (version vector e clock di Lamport) aiutano a gestire operazioni offline e concorrenti; le regole di conflitto appartengono all'applicazione.

Esempio chatboard: Alice scrive «Ci vediamo alle 20» e successivamente corregge in «Ci vediamo alle 21». Esistono due eventi, creazione e modifica, ma la UI mostra il testo aggiornato. Se due modifiche sono concorrenti, l'app deve risolverle in modo deterministico o mostrare il conflitto.

Esempio spese: Alice registra una cena da 60 euro, divisa in parti uguali con Bob. Bob deve 30 euro ad Alice. Se Alice corregge l'importo a 70 euro, una nuova revisione aggiorna il saldo a 35 euro. Due revisioni concorrenti non devono alterare il saldo silenziosamente: la risoluzione va gestita dalle regole dell'applicazione.

## Consegna indipendente e sincronizzazione

La conferma di consegna (ACK) appartiene al singolo dispositivo, non all'utente. Se Bob ha telefono e laptop e il telefono riceve un evento, il relay lo conserva per il laptop ancora offline. Solo dopo che entrambi lo hanno verificato e salvato persistentemente, il relay può rimuovere la copia temporanea, fatte salve le policy di revoca e scadenza. ACK non significa lettura umana.

La sincronizzazione confronta gli storici e recupera gli eventi mancanti da una replica disponibile. Non presuppone che i dispositivi dello stesso utente si parlino direttamente. Il recapito può essere ritentato senza duplicare gli effetti applicativi. Lo stato converge quando le repliche ricevono gli stessi eventi validi, ma durante una disconnessione può differire. Se tutte le copie sono perse, non esiste un recupero garantito.

## Primo PoC: chatboard distribuita

La chatboard è volutamente semplice: tutti gli utenti ammessi vedono tutti i messaggi. Serve a verificare autenticazione, firma, trasporto, modifica dei messaggi, ACK multi-dispositivo e recupero dello storico dopo periodi offline. La divisione delle spese aggiungerà successivamente gruppi privati, autorizzazioni di dominio, ripartizioni e saldi.

La specifica estesa è in [PROTOCOL.md](PROTOCOL.md). Formati wire, gestione dettagliata delle chiavi, routing tra relay, retention massima e conflitti di membership devono ancora essere definiti; questa overview descrive il modello architetturale, non una promessa di interoperabilità o sicurezza già verificata.