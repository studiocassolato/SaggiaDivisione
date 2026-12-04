# Come funziona la chatboard, spiegata semplice

*Guida introduttiva · bozza 0.7 · 4 dicembre 2026*

> **Stato.** Spiega in parole semplici la chatboard del primo prototipo, come descritta in [PROTOCOL.md](PROTOCOL.md) 0.7 (§4, §9, §10, §16). Si parte da un utente già riconosciuto: vedi [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md). Le regole su messaggi, modifiche, conflitti e voci in sospeso sono **eseguite da un simulatore** che le prova su decine di migliaia di storie casuali ([cosa ha trovato](SIMULATORE_RISULTATI.md)). Le regole sulla **consegna** (relay, buste, riepiloghi, stati "replicata" e "ricevuta") non sono ancora provate: sono il prossimo lavoro del simulatore.

## L'idea in una frase

Ogni dispositivo tiene una copia completa della chat. **Non si modifica mai nulla: si aggiungono solo nuove righe a un registro**, e l'app ricostruisce quello che vedi leggendo il registro dall'inizio.

## Un paragone: il quaderno a penna

Pensa a un quaderno su cui si scrive solo a penna, senza gomma.

- Per scrivere un messaggio aggiungi una riga.
- Per correggerlo non cancelli: aggiungi una riga che dice "la riga 12 ora si legge così".
- Per eliminarlo aggiungi una riga che dice "la riga 12 è ritirata".

Ogni persona ha la sua copia del quaderno. Quando due copie si incontrano, ciascuna ricopia le righe che le mancano. Alla fine tutte le copie hanno le stesse righe e mostrano la stessa chat.

Ogni riga si chiama **evento**. Ogni evento è firmato dal dispositivo che lo ha scritto, quindi nessuno può aggiungere righe a nome di un altro senza avere in mano un suo dispositivo, e nessuno può cambiare una riga già firmata.

## I tre tipi di riga

| Evento | Cosa dice | Chi può scriverlo |
| --- | --- | --- |
| `MessageCreated` | "Nuovo messaggio: Ci vediamo alle 20" | Qualsiasi membro |
| `MessageEdited` | "Il messaggio X, che leggevo così, ora è: Ci vediamo alle 21" | Solo l'autore del messaggio X |
| `MessageDeleted` | "Il messaggio X è ritirato" | Solo l'autore del messaggio X |

Ogni evento ha un **codice identificativo calcolato dal suo contenuto**, come un'impronta digitale. Se qualcuno cambia anche una sola lettera, l'impronta cambia. Così "il messaggio X" indica sempre e solo quel testo esatto.

## Il viaggio di un messaggio

```mermaid
sequenceDiagram
    participant A as Telefono di Alice
    participant R as Relay
    participant B1 as Telefono di Bob
    participant B2 as Computer di Bob
    A->>A: Scrive la riga sul proprio quaderno e la firma
    A->>R: Spedisce la riga in una busta chiusa
    R->>B1: Consegna (Bob è online)
    B1->>B1: Controlla la firma e ricopia la riga
    Note over B2: Spento per due giorni
    B2->>R: Si riaccende: "dammi tutto dopo l'ultima riga che ho"
    R->>B2: Consegna
    B2->>B2: Controlla la firma e ricopia la riga
```

1. **Scrivi.** Il messaggio viene salvato subito sul tuo dispositivo. Funziona anche senza rete.
2. **Spedisci.** Appena c'è rete, il dispositivo manda al relay una busta chiusa che contiene l'evento.
3. **Il relay conserva.** Tiene la busta fino a una scadenza, di norma 90 giorni. Non la apre.
4. **Gli altri scaricano.** Ogni dispositivo ricorda fin dove ha letto e chiede "tutto quello che viene dopo". Per questo il telefono e il computer di Bob ricevono in momenti diversi senza perdersi nulla.
5. **Ognuno controlla.** Chi riceve verifica la firma e che l'autore faccia parte della board. Una riga con la firma sbagliata viene scartata: è l'unico caso in cui una riga si butta. Una riga a cui manca qualche riga precedente resta "in attesa" finché non arriva il resto.

### La busta chiusa

Per i gruppi privati il contenuto è cifrato: il messaggio è chiuso con una chiave usata una sola volta, e una copia di quella chiave è messa in una bustina sigillata per ciascun dispositivo destinatario. Solo quel dispositivo può aprire la sua bustina.

Nella board pubblica del prototipo tutti gli utenti ammessi leggono tutto, quindi la cifratura protegge solo dal relay e da chi non è ammesso.

## Modificare un messaggio

Alice scrive «Ci vediamo alle 20» e poi corregge in «Ci vediamo alle 21».

Nel registro ci sono due righe: la creazione e la modifica. La modifica dice quale messaggio corregge e **quale versione stava leggendo** chi l'ha scritta. L'app mostra il testo più recente con l'indicazione "modificato". La versione precedente resta nel registro.

### Se due modifiche si incrociano

Alice corregge lo stesso messaggio dal telefono e dal computer mentre entrambi sono offline. Quando si sincronizzano, il registro contiene due modifiche partite dalla stessa versione.

- L'app non ne butta via nessuna.
- Finché la questione è aperta mostra **l'ultima versione comune**, cioè quella da cui sono partite tutte e due le modifiche. La regola è la stessa su tutti i dispositivi, così tutti vedono lo stesso testo.
- Segnala che c'è stata una doppia modifica, e l'autore scrive una nuova versione che dice "sostituisco tutte e due": questo chiude la questione.

È la stessa regola usata per le spese. Un'unica eccezione: se una delle due "modifiche" è un'eliminazione, il messaggio si mostra come eliminato.

L'orologio del telefono **non** decide chi vince: un orologio si può sbagliare o truccare.

## Eliminare un messaggio

L'eliminazione è una riga che dice "ritirato". Da quel momento tutti vedono "messaggio eliminato" al posto del testo.

Tre cose da sapere, in tutta onestà:

- **Chi ha già letto il messaggio lo ha già letto.** Nessun sistema può cancellarlo dalla memoria o da uno screenshot.
- **Nella prima versione il testo viene nascosto, non distrutto.** Resta nella memoria dei dispositivi, anche se l'app non lo mostra più.
- **Un'eliminazione è definitiva.** Una modifica arrivata dopo non fa ricomparire il messaggio.
- **I messaggi sono legati alla tua identità.** Se perdi telefono e 24 parole e rientri con un'identità nuova, i tuoi vecchi messaggi restano, ma non puoi più modificarli né eliminarli.
- **La distruzione vera del testo è già prevista, ma arriverà dopo.** Ogni riga è fatta di tre pezzi: un'**etichetta** firmata (chi l'ha scritta, a quali righe si collega), una **parte fissa** con i dati che servono alle regole (per esempio gli importi di una spesa) e il **testo** libero. Tutto ciò che serve a tenere in ordine il quaderno sta nell'etichetta, quindi il testo si potrà strappare via senza rovinare nulla.

Perché non subito? Perché distruggere non si può disfare. Se un telefono rubato chiedesse di distruggere tutti i tuoi messaggi e tu lo bloccassi una settimana dopo, quei testi sarebbero già spariti da tutti i dispositivi. Prima di accendere questa funzione vogliamo aver provato con test automatici che i blocchi e i backup si comportino bene.

## Sapere se è arrivato

Ogni dispositivo pubblica ogni tanto un piccolo riepilogo: "ho tutto fino a qui". Con questi riepiloghi l'app mostra, per ogni tuo messaggio, uno di tre stati:

| Stato | Cosa vuol dire |
| --- | --- |
| **Salvato qui** | È solo su questo dispositivo. Se lo perdi adesso, il messaggio è perso |
| **Replicato** | Lo ha, testo compreso, anche il dispositivo di un'altra persona. Da qui in poi sopravvive alla perdita del tuo |
| **Distribuzione** | Un conteggio, per esempio "3 su 5": tre dispositivi lo hanno, uno è acceso ma non l'ha ancora preso, uno è spento da più di 90 giorni |

L'app scrive "consegnato a tutti" solo quando tutti i dispositivi dichiarano di averlo, e sono almeno uno. È una dichiarazione firmata di ciascun dispositivo, non una prova che lo conserverà. Se nessuno ha ancora dato notizie non lo scrive: il silenzio non è una conferma. Il conteggio può anche scendere, per esempio quando qualcuno aggiunge un telefono nuovo che deve ancora ricevere tutto.

Nessuno di questi stati vuol dire che una persona l'ha letto.

Con gli stessi riepiloghi l'app si accorge se a qualcuno manca qualcosa. In quel caso chi ha la riga mancante la rispedisce. Vale anche dopo la scadenza sul relay: se il computer di Bob resta spento quattro mesi, al rientro riceve ciò che manca dal telefono di Bob o da un altro membro.

## Un dispositivo nuovo e lo storico

Un telefono appena aggiunto non ha nulla. Lascia sul relay una richiesta: il suo riepilogo, che dice "non ho ancora niente". La richiesta resta lì per giorni. Il primo dispositivo del gruppo che si collega la vede e gli spedisce le righe mancanti in una casella riservata a lui, chiuse in buste che solo lui può aprire. Non serve essere online nello stesso momento.

Il relay da solo non basta, per due motivi: tiene solo le buste recenti, e quelle buste erano state chiuse per i dispositivi che esistevano allora, non per quello nuovo.

Il nuovo dispositivo confronta ciò che ha ricevuto con i riepiloghi degli altri. **Non può mai essere sicuro al cento per cento di avere tutto**: due persone potrebbero avere entrambe la stessa pagina mancante. Per questo l'app non scrive mai "storico completo", ma una di queste quattro cose:

- **non verificabile:** non ho ancora potuto confrontarmi con nessuno;
- **ci sono lacune note:** so che manca qualcosa e lo sto chiedendo;
- **allineato a una sola fonte:** non mi risulta manchi nulla, ma ho potuto confrontarmi con una sola altra persona (è sempre così nei gruppi di due);
- **allineato a più fonti:** non mi risulta manchi nulla, e ho confrontato con due o più persone.

Se una riga valida salta fuori più tardi, viene semplicemente aggiunta.

## Chi può stare nella board

Ogni board ha un **proprietario** che fa entrare e uscire le persone. La possibilità di nominare un vice arriverà dopo la prima versione.

Per entrare: ricevi un invito da un membro, la tua app lascia sul relay una richiesta d'ingresso, il proprietario la approva dopo aver controllato che il codice breve mostrato dalla sua app sia lo stesso che leggi tu sul tuo schermo (un invito può essere intercettato: il codice serve a non far entrare la persona sbagliata), e da quel momento ricevi i messaggi nuovi e lo storico. Non serve essere online insieme al proprietario.

Quando una persona esce, restano validi i suoi messaggi che un altro membro aveva già ricevuto prima dell'uscita e a cui aveva fatto seguire qualcosa di suo (è questo che li "testimonia"). Gli altri finiscono "in sospeso" finché un membro non li conferma.

## Cosa succede se…

| Situazione | Risultato |
| --- | --- |
| Il relay è irraggiungibile | Scrivi lo stesso. I messaggi partono quando torna la rete |
| Lo stesso messaggio arriva due volte | L'impronta è la stessa: viene riconosciuto e contato una volta |
| I messaggi arrivano in disordine | Ogni riga dice quali righe conosceva chi l'ha scritta. L'app le rimette in ordine e chiede quelle mancanti |
| Qualcuno altera un messaggio in transito | La firma non torna più: scartato |
| Il relay perde tutto | I dispositivi hanno le loro copie e ripubblicano |
| Un telefono difettoso o manomesso scrive due righe diverse con lo stesso numero | Si tengono entrambe, il dispositivo viene segnalato, e i riepiloghi permettono a tutti di accorgersi di chi ha quale delle due |
| Il proprietario abilita nel gruppo un tipo di riga nuovo, e qualcuno lo usa prima che tu abbia aggiornato l'app | La tua app conserva la riga, ti avvisa che la chat potrebbe essere incompleta e ti chiede di aggiornare. Finché non aggiorni puoi leggere ma non scrivere in quella chat |
| Qualcuno scrive un tipo di riga che il proprietario non ha abilitato | Non succede nulla: la riga resta lì senza effetti e nessuno viene messo in pausa. Solo il proprietario può introdurre novità nel gruppo |
| Blocchi un tuo telefono rubato, e un amico aveva risposto a un messaggio scritto dal ladro | Il messaggio del ladro finisce in sospeso. La risposta del tuo amico resta valida: chi cita non paga per ciò che ha citato |
| Tutti i dispositivi di tutti vanno persi | Lo storico è perso, salvo che qualcuno abbia un file di backup. Per questo conviene un backup o un dispositivo sempre acceso |

## Le scelte fatte, e perché

| Scelta | Perché | A cosa si rinuncia |
| --- | --- | --- |
| Solo aggiunte, mai sovrascritture | Due copie si possono sempre riunire senza perdere nulla | Il registro cresce nel tempo |
| Il relay conserva per un tempo fisso (di norma 90 giorni), non "finché tutti hanno ricevuto" | Regola semplice: il relay non deve tenere il conto di chi ha ricevuto cosa. L'app mostra comunque se un messaggio è arrivato a tutti | Chi resta offline più a lungo recupera dagli altri membri, non dal relay |
| Per i conflitti vale l'ultima versione comune | Una regola sola, uguale per messaggi e spese, senza sorteggi nascosti | In caso di doppia modifica si vede per un po' il testo vecchio |
| Un solo relay per gruppo, in un container Docker | Nessun protocollo tra server da progettare e proteggere. Chiunque può ospitare un relay | Se il relay è fermo si scrive lo stesso, ma i messaggi partono quando torna. Per cambiarlo si aggiunge quello nuovo e poi si toglie il vecchio con le 24 parole del proprietario |
| Solo l'autore modifica ed elimina | Regola chiara e verificabile da chiunque | Nessuna moderazione nel prototipo |
| Nessuna vittoria "per orario" | Gli orologi non sono affidabili | In caso di doppia modifica serve a volte un tocco dell'autore |

## Per approfondire

Le regole complete sono in [PROTOCOL.md](PROTOCOL.md) 0.7, la sintesi in [PROTOCOL_OVERVIEW.md](PROTOCOL_OVERVIEW.md).
