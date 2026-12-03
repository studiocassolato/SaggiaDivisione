# Come funziona l'autenticazione, spiegata semplice

*Guida introduttiva · 3 dicembre 2026*

> **Stato.** Questa guida spiega in parole semplici ciò che [PROTOCOL.md](PROTOCOL.md) 0.3 descrive in modo tecnico (§5, §10, §12, §13). Le regole sono uscite da una review e da otto giri di attacco su carta; vanno ancora provate con test automatici.

## L'idea in una frase

Non esistono nome utente e password, e nessun server ha un tuo account: **sei tu a possedere una chiave segreta, e dimostri chi sei usandola**, senza mai mostrarla a nessuno.

## Un paragone: il timbro personale

Immagina un timbro che solo tu possiedi. Chiunque può riconoscere la tua impronta, ma nessuno può rifarla senza il timbro.

- Il **timbro** è la *chiave privata*: resta sul tuo dispositivo e non esce mai.
- Il **modello dell'impronta**, che tutti possono vedere, è la *chiave pubblica*.
- **Timbrare un foglio** si chiama *firmare*. Chi ha il modello dell'impronta controlla che la firma sia autentica.

Tutto il sistema si regge su questo: ogni cosa importante è firmata, e chiunque può controllare la firma.

## I tre oggetti che devi conoscere

| Oggetto | Cos'è | Dove sta |
| --- | --- | --- |
| **Frase di recupero** | 24 parole. È la tua chiave maestra: dimostra che sei tu anche se perdi tutto | Su carta, in un posto sicuro. Non resta sul telefono |
| **Chiave del dispositivo** | Un timbro diverso per ogni telefono, tablet o computer | Dentro quel dispositivo, protetta dal sistema |
| **Elenco dei tuoi dispositivi** | Un registro firmato che dice "questi dispositivi sono miei" e "questo l'ho bloccato" | Copiato in ogni gruppo di cui fai parte, così tutti possono consultarlo |

Perché un timbro per dispositivo e non uno solo? Perché se ti rubano il telefono blocchi solo quel timbro, e gli altri dispositivi continuano a funzionare.

## Prima installazione

1. L'app crea la tua chiave maestra e ti mostra le 24 parole. Le scrivi su carta.
2. L'app crea la chiave di questo dispositivo.
3. La chiave maestra firma la prima riga del registro: "questo telefono è mio".
4. La chiave maestra viene tolta dal telefono. Da qui in poi lavora solo la chiave del dispositivo.

## Aggiungere un secondo dispositivo

1. Il nuovo dispositivo crea la propria chiave e mostra un codice QR.
2. Lo inquadri con un tuo dispositivo principale già attivo.
3. Su entrambi gli schermi compare lo stesso codice breve. Controlli che sia uguale e confermi. Serve a evitare che qualcuno ti faccia inquadrare il QR di un dispositivo suo.
4. Il telefono firma una nuova riga del registro: "anche questo computer è mio", e indica se è principale o semplice.
5. Gli altri tuoi dispositivi ricevono un avviso.

## Come ti riconosce il relay

Il relay è il server di recapito: riceve i messaggi cifrati e li tiene per un periodo limitato, così i destinatari possono scaricarli. È un programma che gira in un container Docker, e chiunque può ospitarne uno. Ogni volta che ti colleghi succede questo:

```mermaid
sequenceDiagram
    participant D as Il tuo dispositivo
    participant R as Relay
    D->>R: Vorrei collegarmi
    R->>D: Firma questo numero casuale, vale per pochi secondi
    D->>R: Ecco la firma
    R->>R: La firma è valida? Il dispositivo è nel registro di un utente ammesso? È bloccato?
    R->>D: Collegato
```

Il numero casuale è diverso ogni volta. Chi intercetta la risposta non può riusarla: la volta dopo il relay chiederà di firmare un numero diverso.

**Il relay non riceve mai la tua chiave.** Vede solo firme.

## Perché non basta fidarsi del relay

Il collegamento serve solo a ricevere e spedire. La sicurezza vera sta altrove: **ogni messaggio e ogni spesa portano la firma del dispositivo che li ha creati**. Chi li riceve controlla da solo due cose:

1. la firma è autentica;
2. quel dispositivo compare nel registro del suo proprietario e non è bloccato.

Quindi un relay disonesto può ritardare o non consegnare, ma non può inventare un messaggio a tuo nome né modificarne uno.

## Se qualcosa va storto

| Cosa succede | Cosa fai | Cosa succede ai dati |
| --- | --- | --- |
| Perdi o ti rubano un telefono | Lo blocchi con le 24 parole, oppure da un dispositivo principale che non sia stato aggiunto da quel telefono | Quello che aveva già inviato resta. Quello che arriva dopo il blocco finisce "in sospeso" e non conta finché non lo confermi |
| Perdi tutti i dispositivi | Installi l'app e inserisci le 24 parole | La tua identità è la stessa. Lo storico lo recuperi dagli altri membri |
| Perdi i dispositivi e anche le 24 parole | Crei una nuova identità. Il proprietario di ogni gruppo ricollega il tuo nome alla nuova identità | I saldi restano, perché le spese sono legate al tuo posto nel gruppo e non alla chiave |
| Ripristini un vecchio backup del telefono, o reinstalli l'app | L'app te lo segnala, chiede conferma e si presenta come un dispositivo nuovo da riabbinare | Nessuna perdita |

Il blocco di un dispositivo non si può annullare. Se serve, si aggiunge un dispositivo nuovo. Un dispositivo già bloccato non può bloccarne altri.

Non tutti i dispositivi possono bloccare. Quando ne aggiungi uno scegli se è **principale** (può aggiungere e bloccare altri dispositivi) o **semplice** (può solo leggere e scrivere). Così un tablet di casa rubato non può chiudere fuori il tuo telefono. Ogni persona può avere al massimo quattro dispositivi attivi.

C'è un'eccezione importante: **un dispositivo non può bloccare quello che lo ha aggiunto.** Se dal telefono hai aggiunto il computer e poi ti rubano il telefono, per bloccarlo servono le 24 parole. La regola esiste perché altrimenti un ladro potrebbe aggiungere un dispositivo suo e usarlo per mettere in dubbio tutta la storia del telefono rubato.

## Cosa vede il relay

- **Vede:** chi fa parte di quale gruppo, l'elenco dei dispositivi di ciascuno, quando qualcuno scrive, quanto è grande un messaggio.
- **Non vede:** il testo dei messaggi, gli importi, i nomi dati alle spese.

## Le scelte fatte, e perché

| Scelta | Perché | A cosa si rinuncia |
| --- | --- | --- |
| Nessuna password, solo chiavi | Non c'è un archivio di password da rubare | Se perdi le 24 parole e tutti i dispositivi, nessuno può "reimpostarti" l'accesso |
| Una chiave per dispositivo | Un furto si risolve bloccando un solo dispositivo | Ogni dispositivo va abbinato una volta |
| La chiave maestra non resta sul telefono | Un telefono rubato non dà accesso alla chiave maestra | Per i casi gravi serve ritrovare il foglio con le parole |
| Un dispositivo non blocca quello che lo ha aggiunto | Un ladro non può usare un dispositivo "figlio" per screditare il telefono rubato | Per bloccare il primo telefono servono le 24 parole |
| Il blocco è definitivo | Nel dubbio è più sicuro chiudere | Un blocco fatto per errore si rimedia aggiungendo un dispositivo nuovo |
| La chiave di cifratura di un dispositivo non cambia nel tempo | Cambiarla ogni poche settimane proteggeva poco e apriva un punto debole | Se temi che un dispositivo sia compromesso, lo blocchi e ne aggiungi uno nuovo |
| Il relay conosce i membri dei gruppi | Molto più semplice, e ha retto agli attacchi | Chi gestisce il relay sa chi parla con chi, non cosa dice |

## Rischi che restano

- Un ladro con un telefono principale **sbloccato** può bloccare i dispositivi che quel telefono non ha come "genitore" e far finire "in sospeso" le tue voci. Non può cancellarle né falsificarle: rientri con le 24 parole e le riconfermi in un colpo solo.
- Chi mette le mani sulle 24 parole diventa te. Vanno custodite come un documento.
- Nel browser le chiavi sono meno protette che su un telefono. Il client web va considerato un dispositivo temporaneo.

## Per approfondire

Le regole complete sono in [PROTOCOL.md](PROTOCOL.md) 0.3, la sintesi in [PROTOCOL_OVERVIEW.md](PROTOCOL_OVERVIEW.md).
