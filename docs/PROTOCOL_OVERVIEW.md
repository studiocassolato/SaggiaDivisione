# SaggiaDivisione — Il protocollo in breve

*Overview tecnica · bozza 0.5 · 4 dicembre 2026*

## Un sistema distribuito, senza un server centrale obbligatorio

SaggiaDivisione nasce per condividere dati tra persone e dispositivi senza affidare storico e identità a un unico server. L'obiettivo finale è un'app per dividere le spese; una chatboard è il primo prototipo.

Ogni dispositivo conserva tutto lo storico e funziona anche offline. Il **relay** è un punto di recapito: riceve buste cifrate, le conserva per un tempo limitato e le consegna quando i destinatari si collegano. Non è un master, non decide nulla e non può leggere i contenuti. Non servono blockchain né consenso globale. Se il relay è fermo si continua a scrivere in locale: si ferma il recapito, non si perdono i dati.

```mermaid
flowchart LR
 A[Telefono di Alice] <-->|Buste cifrate| R[Relay in Docker]
 R <-->|Buste cifrate| B[Telefono di Bob]
 R <-->|Buste cifrate| C[Computer di Bob]
 R <-->|Buste cifrate| P[Personal Node opzionale]
```

Tre principi guidano ogni scelta, in quest'ordine: **semplice**, **sicuro**, **niente sparisce da solo**.

## Identità e dispositivi

L'identità è una chiave radice, ricavata da una frase di 24 parole che resta su carta. Ogni dispositivo ha chiavi proprie e compare in un elenco firmato dalla radice. Il massimo è quattro dispositivi attivi per persona.

**Solo le 24 parole aggiungono o bloccano un dispositivo.** Nessun dispositivo ha potere sugli altri: un telefono rubato non può aggiungerne uno suo né chiudere fuori i tuoi. Ha un prezzo: per queste due operazioni serve il foglio.

Il blocco è definitivo. Vale subito dove viene firmato e sugli altri dispositivi appena lo ricevono. Dichiara fin dove le voci di quel dispositivo sono buone; ciò che viene dopo finisce "in sospeso", senza alcuna conseguenza per chi nel frattempo le aveva citate. C'è un limite che nessun sistema di questo tipo può togliere: finché gli altri non ricevono il blocco continuano a mandare i contenuti anche al dispositivo rubato, e ciò che il ladro ha già letto resta letto. Un'app reinstallata o un database ripristinato si presentano sempre come un dispositivo nuovo.

## Ritrovare tutto con le 24 parole

Il recupero ha tre gradini, tenuti distinti:

1. **Identità:** bastano le 24 parole.
2. **Gruppi:** ogni dispositivo tiene aggiornato sui relay un piccolo elenco cifrato dei propri gruppi (il *manifest*), che solo i dispositivi dell'utente e le 24 parole possono aprire. Serve raggiungere almeno un relay che ne abbia una copia.
3. **Contenuti:** arrivano dagli altri membri o da un file di backup, anch'esso apribile solo con le 24 parole.

## Gli eventi, non le sovrascritture

Ogni operazione è un evento immutabile e firmato. Per correggere un messaggio o una spesa si aggiunge un evento nuovo. Ogni evento cita il precedente dello stesso dispositivo e gli eventi che l'autore conosceva; l'identificativo è l'impronta del contenuto. Non si usano orologi per decidere.

Tutto ciò che serve a ricostruire la struttura sta nell'intestazione firmata. I testi liberi (messaggi, note) stanno in una parte separata, pensata per poter essere cancellata davvero senza rompere nulla. Nella prima versione però "eliminare" nasconde soltanto: la cancellazione fisica è rimandata, perché non si può disfare.

Di ogni evento si tengono distinte sei domande: è autentico, è completo, chi firma ne aveva titolo, può avere effetti, entra nei conti, chi ce l'ha. Un evento autentico e completo non esce mai dal registro: può perdere gli effetti, non il posto.

Ogni replica ricalcola lo stato da zero, a strati: quali dispositivi esistono, cosa ha deciso il proprietario, chi è membro, e infine i contenuti. Stesso insieme di eventi, stesso risultato su ogni dispositivo.

## Gruppi

Nella prima versione ogni gruppo ha **un solo proprietario**, chi lo crea. Solo lui aggiunge e rimuove membri, in un registro lineare. Non ci sono vice né passaggi di proprietà. Se il proprietario perde tutto, il gruppo resta leggibile e utilizzabile ma non più amministrabile: i saldi si riportano in un gruppo nuovo.

## "In sospeso" invece di annullare

Quando un dispositivo viene bloccato o una persona esce dal gruppo, resta sempre una zona grigia: voci scritte offline che nessuno aveva ancora visto. Nessuna regola automatica per quella zona ha retto: o faceva sparire voci vere, o ne faceva comparire di false. Quelle voci restano visibili, **in sospeso**, fuori dai saldi, finché una persona non le conferma con la propria firma. Se una voce è in sospeso per due motivi diversi, servono le due conferme giuste: una non vale per l'altra.

## Consegna

Il contenuto viaggia in una **busta**: l'evento è cifrato con una chiave usata una sola volta, e una copia di quella chiave è sigillata per ciascun dispositivo attivo del gruppo. Non ci sono chiavi di gruppo da gestire.

Il relay conserva le buste fino a una scadenza (di norma 90 giorni). Ogni dispositivo pubblica un riepilogo di ciò che possiede. Con i riepiloghi l'app mostra tre cose di ogni voce: **salvata qui**, **replicata** (ce l'ha per intero il dispositivo di un'altra persona), e un **conteggio** di quanti dispositivi l'hanno ricevuta, quanti sono in attesa e quanti sono inattivi. Nessuna vuol dire "letta". Chi resta offline oltre la scadenza riceve ciò che manca dagli altri membri, non dal relay.

Un dispositivo nuovo lascia sul relay una richiesta di storico, che resta lì finché un altro dispositivo del gruppo si collega e risponde. Non può mai essere certo che lo storico sia completo: l'app dice se ci sono lacune note e con quante fonti ha potuto confrontarsi, anche quando sono zero.

Il relay sa chi fa parte di quale gruppo, perché controlla gli accessi. Non vede testi, importi né saldi.

## Spese

Importi interi nell'unità minima della valuta, quote esplicite, saldo calcolato e mai salvato. Due correzioni concorrenti rendono la spesa "in conflitto": vale l'ultima versione comune finché qualcuno non sceglie, con una regola unica che dà lo stesso risultato su ogni dispositivo. Un pagamento dichiarato da chi paga conta solo dopo la conferma di chi riceve; se lo registrano tutti e due, chi riceve dice se è lo stesso pagamento, così conta una volta sola. I possibili doppioni vengono segnalati, mai fusi in automatico.

## Tecnologia

Client in TypeScript, React e Capacitor, con SQLite e libsodium. Il nucleo delle regole è un modulo a sé, eseguibile senza interfaccia. Il relay è distribuito come immagine Docker: un container e un volume per i dati. Si riusano solo componenti stabili; non si usano librerie local-first ancora immature.

## A che punto siamo

**Niente di tutto questo è verificato.** Il protocollo è passato per più review esterne, tutte fatte leggendo i documenti. Quella sulla 0.3 ha portato alla 0.4, che ha semplificato la parte sui dispositivi togliendo regole. Quelle sulla 0.4 hanno portato alla 0.5, che non riscrive nulla: corregge punti precisi e rimanda due funzioni (la cancellazione fisica e l'annullamento di un ricollegamento) perché complicavano più di quanto servissero.

Il passo successivo non è altra carta ma un **simulatore**: il nucleo delle regole eseguito su migliaia di storie casuali, con un avversario che nasconde ciò che sa, si contraddice e pubblica in ritardo, più un catalogo di casi che cresce a ogni difetto trovato. Viene prima della chatboard. Prima di gestire soldi veri serve anche un audit crittografico indipendente.

La specifica è in [PROTOCOL.md](PROTOCOL.md); le review e le decisioni prese su ciascuna sono in [reviews/](../reviews/). Le spiegazioni senza gergo sono in [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md), [GUIDA_CHATBOARD.md](GUIDA_CHATBOARD.md) e [GUIDA_SPESE.md](GUIDA_SPESE.md).
