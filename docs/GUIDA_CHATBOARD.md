# Come funziona la chatboard, spiegata semplice

*Guida introduttiva · 3 dicembre 2026*

> **Stato.** Descrive la chatboard del primo prototipo secondo le scelte uscite dalla review. Sono proposte: dove differiscono da [PROTOCOL.md](PROTOCOL.md) 0.2 è indicato in fondo. Si parte da un utente già riconosciuto: vedi [GUIDA_AUTENTICAZIONE.md](GUIDA_AUTENTICAZIONE.md).

## L'idea in una frase

Ogni dispositivo tiene una copia completa della chat. **Non si modifica mai nulla: si aggiungono solo nuove righe a un registro**, e l'app ricostruisce quello che vedi leggendo il registro dall'inizio.

## Un paragone: il quaderno a penna

Pensa a un quaderno su cui si scrive solo a penna, senza gomma.

- Per scrivere un messaggio aggiungi una riga.
- Per correggerlo non cancelli: aggiungi una riga che dice "la riga 12 ora si legge così".
- Per eliminarlo aggiungi una riga che dice "la riga 12 è ritirata".

Ogni persona ha la sua copia del quaderno. Quando due copie si incontrano, ciascuna ricopia le righe che le mancano. Alla fine tutte le copie hanno le stesse righe e mostrano la stessa chat.

Ogni riga si chiama **evento**. Ogni evento è firmato dal dispositivo che lo ha scritto, quindi nessuno può aggiungere righe a nome di un altro.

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
3. **Il relay conserva.** Tiene la busta per un periodo fissato, per esempio 90 giorni. Non la apre.
4. **Gli altri scaricano.** Ogni dispositivo ricorda fin dove ha letto e chiede "tutto quello che viene dopo". Per questo il telefono e il computer di Bob ricevono in momenti diversi senza perdersi nulla.
5. **Ognuno controlla.** Chi riceve verifica la firma e che l'autore faccia parte della board. Se qualcosa non torna, la riga viene scartata.

### La busta chiusa

Per i gruppi privati il contenuto è cifrato: il messaggio è chiuso con una chiave usata una sola volta, e una copia di quella chiave è messa in una bustina sigillata per ciascun dispositivo destinatario. Solo quel dispositivo può aprire la sua bustina.

Nella board pubblica del prototipo tutti gli utenti ammessi leggono tutto, quindi la cifratura protegge solo dal relay e da chi non è ammesso.

## Modificare un messaggio

Alice scrive «Ci vediamo alle 20» e poi corregge in «Ci vediamo alle 21».

Nel registro ci sono due righe: la creazione e la modifica. La modifica dice quale messaggio corregge e **quale versione stava leggendo** chi l'ha scritta. L'app mostra il testo più recente con l'indicazione "modificato". La versione precedente resta nel registro.

### Se due modifiche si incrociano

Alice corregge lo stesso messaggio dal telefono e dal computer mentre entrambi sono offline. Quando si sincronizzano, il registro contiene due modifiche partite dalla stessa versione.

- L'app non ne butta via nessuna.
- Per mostrare un testo sceglie con una regola fissa, uguale su tutti i dispositivi, così tutti vedono lo stesso.
- Segnala che c'è stata una doppia modifica, e l'autore può scrivere una nuova versione che chiude la questione.

L'orologio del telefono **non** decide chi vince: un orologio si può sbagliare o truccare.

## Eliminare un messaggio

L'eliminazione è una riga che dice "ritirato". Da quel momento tutti vedono "messaggio eliminato".

Due cose da sapere, in tutta onestà:

- **Chi ha già letto il messaggio lo ha già letto.** Nessun sistema può cancellarlo dalla memoria o da uno screenshot.
- **Il testo viene davvero rimosso** dai dispositivi dopo un breve periodo di grazia. Resta solo l'intestazione, senza contenuto, perché serve a mantenere coerente il registro. Sul relay la rimozione avviene al meglio possibile, e in ogni caso alla scadenza della busta.

Il periodo di grazia esiste per un motivo: se un telefono rubato elimina tutti i tuoi messaggi, puoi bloccarlo e annullare le eliminazioni prima che il testo sparisca davvero.

## Sapere se è arrivato

Ogni dispositivo pubblica ogni tanto un piccolo riepilogo: "ho tutto fino a qui". Con questi riepiloghi l'app mostra "consegnato" e si accorge se a qualcuno manca qualcosa. In quel caso chi ha la riga mancante la rispedisce.

"Consegnato" vuol dire che il dispositivo l'ha salvato, non che la persona l'ha letto.

## Un dispositivo nuovo e lo storico

Un telefono appena abbinato non ha nulla. Chiede lo storico e glielo manda un altro tuo dispositivo, oppure un altro membro. Il relay da solo non basta: tiene solo le buste recenti.

Per sicurezza il nuovo dispositivo confronta ciò che ha ricevuto con una seconda fonte, quando esiste. Così nessuno può dargli una chat con dei pezzi mancanti senza che se ne accorga.

## Chi può stare nella board

Ogni board ha un **proprietario** che fa entrare e uscire le persone. La possibilità di nominare un vice arriverà dopo la prima versione. Quando una persona esce, i suoi messaggi già visti restano. Quelli che arrivano dopo finiscono "in sospeso" finché un membro non li conferma.

## Cosa succede se…

| Situazione | Risultato |
| --- | --- |
| Il relay è irraggiungibile | Scrivi lo stesso. I messaggi partono quando torna la rete |
| Lo stesso messaggio arriva due volte | L'impronta è la stessa: viene riconosciuto e contato una volta |
| I messaggi arrivano in disordine | Ogni riga dice quali righe conosceva chi l'ha scritta. L'app le rimette in ordine e chiede quelle mancanti |
| Qualcuno altera un messaggio in transito | La firma non torna più: scartato |
| Il relay perde tutto | I dispositivi hanno le loro copie e ripubblicano |
| Tutti i dispositivi di tutti vanno persi | Lo storico è perso. Per questo conviene un backup o un dispositivo sempre acceso |

## Le scelte fatte, e perché

| Scelta | Perché | A cosa si rinuncia |
| --- | --- | --- |
| Solo aggiunte, mai sovrascritture | Due copie si possono sempre riunire senza perdere nulla | Il registro cresce nel tempo |
| Il relay conserva per un tempo fisso | Regola semplice: niente conferme per ogni messaggio e per ogni dispositivo | Chi resta offline più a lungo recupera dagli altri membri, non dal relay |
| Un solo relay nel prototipo, fino a tre in seguito, che non si parlano | I dispositivi scrivono e leggono su tutti i relay del gruppo: nessun protocollo tra server | Un relay nuovo viene riempito dai dispositivi |
| Solo l'autore modifica ed elimina | Regola chiara e verificabile da chiunque | Nessuna moderazione nel prototipo |
| Nessuna vittoria "per orario" | Gli orologi non sono affidabili | In caso di doppia modifica serve a volte un tocco dell'autore |

## Differenze rispetto a PROTOCOL.md 0.2

- La 0.2 prevede conferme firmate per ogni dispositivo, prove di completamento, tombstone e tre relay che si sincronizzano tra loro. Qui c'è una conservazione a scadenza e nessun dialogo tra relay. La review spiega il motivo: stesso risultato pratico con molta meno complessità.
- La 0.2 lascia aperto il codice identificativo degli eventi. Qui è l'impronta del contenuto.
