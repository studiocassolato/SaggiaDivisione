# Come funzionerà la divisione delle spese, spiegata semplice

*Guida introduttiva · 3 dicembre 2026*

> **Stato.** Spiega in parole semplici come la futura app di divisione spese, in stile Splitwise, funziona sopra il protocollo descritto in [PROTOCOL.md](PROTOCOL.md) 0.3 (§7, §8, §9). Le basi sono in [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md) e [GUIDA_CHATBOARD.md](GUIDA_CHATBOARD.md).

## L'idea in una frase

**Il saldo non è scritto da nessuna parte: ogni dispositivo lo calcola da solo**, sommando tutte le spese e i pagamenti del registro. Stesso registro, stesso saldo, su ogni telefono.

## Un paragone: il quaderno delle spese di casa

In una casa condivisa c'è un quaderno dove ognuno annota "ho pagato 90 € di spesa, da dividere in tre". Nessuno scrive "Bob deve 30 €": quello si ricava facendo i conti. Se una riga era sbagliata non la si cancella con il bianchetto: si scrive sotto la correzione, così tutti vedono cosa è cambiato e chi l'ha cambiato.

L'app funziona allo stesso modo. La differenza è che ognuno ha la propria copia del quaderno, le copie si allineano da sole, e ogni riga è firmata da chi l'ha scritta.

## Le righe del registro

| Evento | Cosa dice | Esempio |
| --- | --- | --- |
| `ExpenseCreated` | Chi ha pagato, quanto, in che valuta, e la quota di ciascuno | "Alice ha pagato 90,00 EUR. Quote: Alice 30, Bob 30, Carla 30" |
| `ExpenseEdited` | Corregge una spesa, indicando quale versione stava leggendo chi corregge | "La cena era 96,00 EUR, non 90,00" |
| `ExpenseDeleted` | Annulla una spesa | "La cena è annullata" |
| `PaymentRecorded` | Qualcuno ha dato soldi a qualcun altro per saldare | "Bob ha dato 10,00 EUR ad Alice" |
| `PaymentConfirmed` | Chi ha ricevuto conferma | "Alice conferma di aver ricevuto 10,00 EUR da Bob" |

Tre regole tecniche semplici, che evitano discussioni sui centesimi:

- Gli importi sono **numeri interi di centesimi**. Niente virgole, niente arrotondamenti diversi da un telefono all'altro.
- **Le quote sono scritte nella spesa**, già calcolate da chi la inserisce. La somma delle quote deve fare esattamente il totale, altrimenti la spesa è scartata da tutti.
- **Ogni spesa ha la sua valuta.** I saldi si tengono separati per valuta, senza conversioni automatiche.

## Spese tra due persone

È semplicemente un gruppo con due membri.

1. Alice registra una cena da 60 € pagata da lei, divisa a metà. Ogni dispositivo calcola: **Bob deve 30 € ad Alice.**
2. Alice si accorge che erano 70 €. Aggiunge una correzione. Ogni dispositivo ricalcola: **Bob deve 35 €.** La versione da 60 € resta visibile nello storico.
3. Bob paga e registra "ho dato 35 € ad Alice". Alice conferma. **Saldo: zero.**

## Spese in gruppo

Alice, Bob e Carla in vacanza.

| Spesa | Pagata da | Totale | Quota di Alice | Quota di Bob | Quota di Carla |
| --- | --- | --- | --- | --- | --- |
| Cena | Alice | 90 € | 30 € | 30 € | 30 € |
| Taxi | Bob | 30 € | 10 € | 10 € | 10 € |

Per ognuno il saldo è: quanto ha pagato, meno la somma delle sue quote.

| Persona | Ha pagato | Le sue quote | Saldo |
| --- | --- | --- | --- |
| Alice | 90 € | 40 € | **+50 €** (deve ricevere) |
| Bob | 30 € | 40 € | **−10 €** (deve dare) |
| Carla | 0 € | 40 € | **−40 €** (deve dare) |

La somma dei saldi fa sempre zero. È un controllo che l'app esegue a ogni calcolo.

### "Chi paga chi"

L'app propone il modo più breve per chiudere i conti: **Bob dà 10 € ad Alice, Carla dà 40 € ad Alice.** È solo un suggerimento calcolato sul momento, non una riga del registro. Diventa una riga solo quando qualcuno registra davvero un pagamento.

## Quando conta un pagamento

L'app non sposta denaro: registra solo ciò che le persone dichiarano. Per evitare furbizie:

- Se lo registra **chi ha ricevuto** i soldi ("Bob mi ha dato 10 €"), conta subito. Sta dichiarando una cosa a proprio sfavore.
- Se lo registra **chi ha pagato** ("ho dato 10 € ad Alice"), resta "da confermare" e non tocca il saldo finché Alice non conferma.

## Chi può correggere una spesa

Qualsiasi membro del gruppo, come in Splitwise. Non è un rischio nascosto, per tre motivi: ogni correzione è firmata, la versione precedente resta nello storico, e tutti ricevono una notifica con chi ha cambiato cosa.

## Se due persone correggono la stessa spesa insieme

Alice e Bob, entrambi offline, correggono la cena: lei scrive 96 €, lui 92 €. Quando i telefoni si sincronizzano il registro contiene due correzioni partite dalla stessa versione.

- L'app **non sceglie di nascosto** e non usa l'orologio per decidere.
- La spesa compare come **"in conflitto"**. Nel saldo continua a valere l'ultima versione su cui tutti erano d'accordo, cioè 90 €.
- Un membro sceglie la versione giusta, o ne scrive una nuova. Questa scelta è a sua volta una riga firmata del registro. Da quel momento il saldo non torna più alla versione vecchia, nemmeno se arriva in ritardo un'altra correzione.

Così un conflitto non cambia mai i saldi in silenzio.

## Persone senza l'app

Si può inserire nel gruppo "Zio Mario" anche se non ha installato nulla. È un **partecipante virtuale**: ha un posto nel gruppo e un saldo, ma nessuna chiave e nessun dispositivo. Se un giorno installa l'app, il proprietario del gruppo collega quel posto alla sua identità, e tutti lo vedono.

Lo stesso meccanismo protegge chi perde tutto: le spese sono legate al **posto nel gruppo**, non alla chiave. Se perdi telefono e frase di recupero, il proprietario ricollega il tuo posto alla tua nuova identità e i saldi restano.

## Quando qualcuno esce o perde il telefono

- **Uscire da un gruppo non cancella debiti né crediti.** Le spese che almeno un altro membro aveva già visto prima dell'uscita restano valide, e il saldo resta.
- **Telefono rubato.** Lo blocchi con le 24 parole o da un altro tuo dispositivo principale (vedi la guida sull'autenticazione). Le spese che quel telefono manda dopo il blocco finiscono **"in sospeso"**: visibili a tutti, ma fuori dai saldi finché non le confermi da un tuo dispositivo valido.
- **Persona rimossa dal gruppo.** Le spese che aveva inserito offline e che nessuno aveva ancora visto finiscono "in sospeso" finché un membro del gruppo non le conferma.

Perché la conferma a mano? Perché nessuna regola automatica ha retto agli attacchi: o permetteva di far sparire spese vere, o di farne comparire di false. La conferma non si può imbrogliare: chi conferma una spesa falsa avrebbe potuto inserirla lui stesso, e il suo nome resta comunque scritto accanto.

## Cancellare dati personali

Importi e quote non si cancellano: servono a far tornare i conti di tutti. Si possono invece cancellare davvero nome, foto, note e allegati. Dopo la cancellazione le spese restano, intestate a un posto anonimo nel gruppo.

## Cosa vede il relay

Vede che un certo gruppo esiste, chi ne fa parte e quando qualcuno scrive. **Non vede importi, descrizioni, quote né saldi**: viaggiano in buste chiuse che solo i dispositivi dei membri possono aprire.

## Le scelte fatte, e perché

| Scelta | Perché | A cosa si rinuncia |
| --- | --- | --- |
| Il saldo si calcola, non si salva | Non può esistere un saldo "sbagliato" diverso dal registro | Un registro molto lungo richiede più calcolo; si risolverà con riepiloghi periodici |
| Importi in centesimi interi, quote esplicite | Tutti i dispositivi ottengono lo stesso numero al centesimo | Chi inserisce la spesa decide a chi va il centesimo che avanza |
| Conflitti visibili, mai risolti di nascosto | I soldi non devono cambiare senza che qualcuno lo veda | Ogni tanto serve un tocco per scegliere la versione giusta |
| Pagamenti confermati da chi riceve | Nessuno può azzerarsi un debito da solo | Un passaggio in più per chi riceve |
| Chiunque nel gruppo può correggere | È ciò che ci si aspetta da un'app di questo tipo, ed è tutto tracciato | Un membro dispettoso può creare confusione, ma resta visibile e rimediabile |
| Un proprietario per gruppo. Il vice e il passaggio di proprietà arrivano dopo la prima versione | Una sola voce decide chi entra e chi esce. Con due voci le regole per i casi di disaccordo non hanno ancora retto agli attacchi | Il gruppo non è del tutto "senza capo". Nella prima versione, se il proprietario perde tutto, il gruppo va ricreato |
| Niente sparisce da solo: "in sospeso" | È la regola più semplice rimasta in piedi dopo otto giri di attacco; i dettagli vanno ancora provati con test automatici | Qualche conferma a mano dopo un furto o un'uscita |

## Rischi che restano

- **L'app non verifica i pagamenti veri.** Registra dichiarazioni firmate, non bonifici.
- **In un gruppo di due non c'è un terzo che faccia da testimone.** Se i due non sono d'accordo, il registro mostra le due versioni e chi le ha scritte, ma non può decidere chi ha ragione.
- **Se il proprietario perde tutto, comprese le 24 parole, il gruppo va ricreato.** Vale per la prima versione, che non ha un vice.
- **Il proprietario decide chi sta nel gruppo.** Non può cambiare i saldi né le spese altrui senza che resti scritto, ma può escludere una persona. In un gruppo di due, può anche lasciare "in sospeso" le ultime spese dell'altro che nessun terzo ha visto.
- **Se tutti perdono tutto, lo storico è perso.** Conviene un backup, o un dispositivo sempre acceso che tenga una copia.

## Per approfondire

Le regole complete sono in [PROTOCOL.md](PROTOCOL.md) 0.3, la sintesi in [PROTOCOL_OVERVIEW.md](PROTOCOL_OVERVIEW.md).
