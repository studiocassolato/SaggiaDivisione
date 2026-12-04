# SaggiaDivisione — Il protocollo in breve

*Overview tecnica · bozza 0.7 · 5 dicembre 2026*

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

Nella prima versione ogni gruppo ha **un solo proprietario**, chi lo crea. Solo lui aggiunge e rimuove membri, in un registro lineare: una fila di decisioni, ognuna attaccata alla precedente. Non ci sono vice né passaggi di proprietà. Se il proprietario perde tutto, il gruppo resta leggibile e utilizzabile ma non più amministrabile: i saldi si riportano in un gruppo nuovo.

Due regole tengono in ordine il registro anche quando un telefono del proprietario viene rubato:

- **Chi sapeva viene dopo.** Se due decisioni risultano attaccate allo stesso punto, si guarda se una è stata scritta sapendo dell'altra: in quel caso non sono rivali, la seconda viene semplicemente dopo. Solo due decisioni prese davvero in contemporanea si contendono il posto, e la perdente va rifatta. Così, bloccato il telefono rubato, le decisioni oneste si rimettono in fila da sole.
- **La rimozione si può sempre firmare.** Un membro non può impedire al proprietario di toglierlo, per esempio citando apposta un evento che non esiste: un buco creato da lui ferma le altre decisioni, non la sua rimozione. Allo stesso modo un telefono del proprietario già bloccato non può tenere fermo il registro.
- **Le decisioni dicono "chi", non solo "quale posto".** "Tolgo Sam dal posto 3" non fa nulla se, tolte di mezzo le mosse del ladro, sul posto 3 c'è Bruno. Allo stesso modo una spesa ricorda chi occupava i posti che nomina: se dopo il blocco non coincidono, esce dai conti con un avviso e va riscritta, invece di passare in silenzio a un'altra persona.

## "In sospeso" invece di annullare

Quando un dispositivo viene bloccato o una persona esce dal gruppo, resta sempre una zona grigia: voci scritte offline che nessuno aveva ancora visto. Nessuna regola automatica per quella zona ha retto: o faceva sparire voci vere, o ne faceva comparire di false. Quelle voci restano visibili, **in sospeso**, fuori dai saldi, finché una persona non le conferma con la propria firma. Se una voce è in sospeso per due motivi diversi, servono le due conferme giuste: una non vale per l'altra.

Chi esce dal gruppo chiude da quel momento: ciò che scrive dopo non conta, ma ciò che aveva già scritto o confermato resta valido. Un'uscita scritta mentre il proprietario lo stava già rimuovendo chiude comunque.

Un'app che non conosce una novità ammessa dal proprietario non firma più nulla in quel gruppo finché non viene aggiornata: mostra ciò che ha, ma non rischia di scrivere con regole vecchie.

## Consegna

Il contenuto viaggia in una **busta**: l'evento è cifrato con una chiave usata una sola volta, e una copia di quella chiave è sigillata per ciascun dispositivo attivo del gruppo. Non ci sono chiavi di gruppo da gestire.

Il relay conserva le buste fino a una scadenza (di norma 90 giorni). Il telefono dice solo "per quanto tempo", mai una data: la scadenza la calcola il relay con il proprio orologio, così un telefono avanti di qualche secondo non viene rifiutato. Ogni dispositivo pubblica un riepilogo di ciò che possiede. Con i riepiloghi l'app mostra tre cose di ogni voce: **salvata qui**, **replicata** (il dispositivo di un'altra persona dichiara di averla per intero), e un **conteggio** di quanti dispositivi l'hanno ricevuta, quanti sono in attesa e quanti sono inattivi. Nessuna vuol dire "letta". Chi resta offline oltre la scadenza riceve ciò che manca dagli altri membri, non dal relay.

Un dispositivo nuovo lascia sul relay una richiesta di storico, che resta lì finché un altro dispositivo del gruppo si collega e risponde. Non può mai essere certo che lo storico sia completo: l'app dice se ci sono lacune note e con quante fonti ha potuto confrontarsi, anche quando sono zero.

Il relay sa chi fa parte di quale gruppo, perché controlla gli accessi. Non vede testi, importi né saldi. Per questo il telefono pubblica l'elenco dei membri solo sui relay scelti dal proprietario nel registro: un invito (valido al massimo 7 giorni) serve a farsi trovare e a ricevere, non a spostare i dati del gruppo su un relay qualunque.

## Spese

Importi interi nell'unità minima della valuta, quote esplicite, saldo calcolato e mai salvato. Due correzioni concorrenti rendono la spesa "in conflitto": vale l'ultima versione comune finché qualcuno non sceglie, con una regola unica che dà lo stesso risultato su ogni dispositivo. Un pagamento dichiarato da chi paga conta solo dopo la conferma di chi riceve, e lo può annullare solo la persona che lo ha ricevuto, non chi le subentra nel posto; se lo registrano tutti e due, chi riceve dice se è lo stesso pagamento, così conta una volta sola. I possibili doppioni vengono segnalati, mai fusi in automatico.

## Tecnologia

Client in TypeScript, React e Capacitor, con SQLite e libsodium. Il nucleo delle regole è un modulo a sé, eseguibile senza interfaccia. Il relay è distribuito come immagine Docker: un container e un volume per i dati. Si riusano solo componenti stabili; non si usano librerie local-first ancora immature.

## A che punto siamo

**Non è una dimostrazione, ma non è solo carta.** Le regole su identità, registro, membri, voci in sospeso, spese, pagamenti e chat esistono come **programma**, e un **simulatore** le fa "giocare" su decine di migliaia di storie casuali, con un avversario che nasconde ciò che sa, si contraddice, pubblica in ritardo e ruba telefoni. In più prova **tutte** le storie di un gruppo minuscolo entro limiti dichiarati, in ogni ordine di arrivo. Le regole sono state attaccate da revisori esterni, da un giro di attacco con il simulatore come giudice e da audit con strumenti di sicurezza dedicati; ogni difetto trovato diventa un test fisso. Cosa ha trovato è raccontato senza gergo in [SIMULATORE_RISULTATI.md](SIMULATORE_RISULTATI.md).

Cosa manca: la consegna (relay, buste, inviti, recupero) è provata contro un relay finto con il tempo simulato, non ancora contro un relay vero né con la cifratura vera; il formato dei byte non è ancora scritto; e prima di gestire soldi veri serve un audit crittografico indipendente. Dopo vengono il relay, la chatboard e l'app delle spese.

Se ti chiedi perché tutta questa fatica invece di un normale server con un database: [PRO_E_CONTRO.md](PRO_E_CONTRO.md).

La specifica è in [PROTOCOL.md](PROTOCOL.md); come si è arrivati a queste regole è raccontato in [SIMULATORE_RISULTATI.md](SIMULATORE_RISULTATI.md) e in [reviews/](../reviews/). Le spiegazioni senza gergo sono in [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md), [GUIDA_CHATBOARD.md](GUIDA_CHATBOARD.md) e [GUIDA_SPESE.md](GUIDA_SPESE.md).
