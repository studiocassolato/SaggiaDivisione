# SaggiaDivisione — Il protocollo in breve

*Overview tecnica · bozza 0.3 · 3 dicembre 2026*

## Un sistema distribuito, senza un server centrale obbligatorio

SaggiaDivisione nasce per condividere dati tra persone e dispositivi senza affidare storico e identità a un unico server. L'obiettivo finale è un'app per dividere le spese; una chatboard è il primo prototipo.

Ogni dispositivo conserva tutto lo storico e funziona anche offline. Il **relay** è un punto di recapito: riceve buste cifrate, le conserva per un tempo limitato e le consegna quando i destinatari si collegano. Non è un master, non decide nulla e non può leggere i contenuti. Non servono blockchain né consenso globale.

```mermaid
flowchart LR
 A[Telefono di Alice] <-->|Buste cifrate| R[Relay in Docker]
 R <-->|Buste cifrate| B[Telefono di Bob]
 R <-->|Buste cifrate| C[Computer di Bob]
 R <-->|Buste cifrate| P[Personal Node opzionale]
```

Tre principi guidano ogni scelta, in quest'ordine: **semplice**, **sicuro**, **niente sparisce da solo**.

## Identità e dispositivi

L'identità è una chiave radice, ricavata da una frase di 24 parole che resta su carta. Ogni dispositivo ha chiavi proprie e compare in un elenco firmato, la catena d'identità dell'utente. Un dispositivo può essere **principale** (aggiunge e blocca altri dispositivi) o **semplice** (legge e scrive). Il massimo è quattro per persona.

Il blocco di un dispositivo è immediato e definitivo. Dichiara fin dove le voci di quel dispositivo sono buone; ciò che viene dopo finisce "in sospeso". Un dispositivo non può bloccare quello che lo ha aggiunto: per quello servono le 24 parole. Un backup ripristinato o un'app reinstallata si presentano sempre come un dispositivo nuovo.

## Gli eventi, non le sovrascritture

Ogni operazione è un evento immutabile e firmato. Per correggere un messaggio o una spesa si aggiunge un evento nuovo. Ogni evento cita il precedente dello stesso dispositivo e gli eventi che l'autore conosceva; l'identificativo è l'impronta del contenuto. Non si usano orologi per decidere.

Ogni replica ricalcola lo stato da zero, a strati: chi sono i dispositivi validi, cosa ha deciso il proprietario, chi è membro, e infine i contenuti. Stesso insieme di eventi, stesso risultato su ogni dispositivo.

## Gruppi

Nella prima versione ogni gruppo ha **un solo proprietario**, chi lo crea. Solo lui aggiunge e rimuove membri, in un registro lineare. Non ci sono vice né passaggi di proprietà: sono rimandati perché le regole per i casi di disaccordo non hanno ancora retto agli attacchi.

## "In sospeso" invece di annullare

Quando un dispositivo viene bloccato o una persona esce dal gruppo, resta sempre una zona grigia: voci scritte offline che nessuno aveva ancora visto. Nessuna regola automatica per quella zona ha retto: o faceva sparire voci vere, o ne faceva comparire di false. La regola adottata è l'unica rimasta in piedi: quelle voci restano visibili, **in sospeso**, fuori dai saldi, finché una persona non le conferma con la propria firma.

## Consegna

Il contenuto viaggia in una **busta**: l'evento è cifrato con una chiave usata una sola volta, e una copia di quella chiave è sigillata per ciascun dispositivo valido del gruppo. Non ci sono chiavi di gruppo da gestire.

Il relay conserva le buste fino a una scadenza (da 7 a 90 giorni). Ogni dispositivo ricorda fin dove ha letto. Ogni dispositivo pubblica un riepilogo di ciò che possiede: serve a mostrare "consegnato" e a scoprire chi è rimasto indietro. Chi invia considera chiuso l'invio solo quando il dispositivo di un'altra persona ha l'evento. Un dispositivo nuovo riceve lo storico dagli altri membri, non dal relay.

Il relay sa chi fa parte di quale gruppo, perché controlla gli accessi. Non vede testi, importi né saldi.

## Spese

Importi in centesimi interi, quote esplicite, saldo calcolato e mai salvato. Due correzioni concorrenti rendono la spesa "in conflitto" e il saldo resta sull'ultima versione comune finché qualcuno non sceglie. Un pagamento dichiarato da chi paga conta solo dopo la conferma di chi riceve.

## Tecnologia

Client in TypeScript, React e Capacitor, con SQLite e libsodium. Il relay è distribuito come immagine Docker: un container e un volume per i dati. Si riusano solo componenti stabili; non si usano librerie local-first ancora immature.

## A che punto siamo

Le regole sono passate attraverso una review e otto giri di attacco su carta: 185 difetti trovati, 63 gravi, tutti corretti nel testo. La parte su spese, saldi e "in sospeso" ha retto per intero all'ultimo giro. Le regole su dispositivi, proprietario e relay hanno ceduto a ogni giro e le ultime correzioni non sono state riattaccate. Per questo il passo successivo è un **simulatore** che esegue le regole su migliaia di storie casuali, con un avversario che nasconde ciò che sa, si contraddice e pubblica in ritardo.

Questa overview descrive il modello, non una promessa di sicurezza già verificata. Prima di gestire soldi veri servono il simulatore e una revisione indipendente.

La specifica è in [PROTOCOL.md](PROTOCOL.md). Le spiegazioni senza gergo sono in [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md), [GUIDA_CHATBOARD.md](GUIDA_CHATBOARD.md) e [GUIDA_SPESE.md](GUIDA_SPESE.md).
