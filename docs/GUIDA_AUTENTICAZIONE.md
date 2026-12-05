# Come funziona l'autenticazione, spiegata semplice

*Guida introduttiva · bozza 0.7 · 4 dicembre 2026*

> **Stato.** Questa guida spiega in parole semplici ciò che [PROTOCOL.md](PROTOCOL.md) 0.7 descrive in modo tecnico (§5, §6, §10, §12, §13). Le regole su dispositivi, blocchi e gruppi sono **eseguite da un simulatore** che le prova su decine di migliaia di storie casuali, furti compresi ([cosa ha trovato](SIMULATORE_RISULTATI.md)). Non è una dimostrazione; la parte sul collegamento al relay non è ancora provata, e manca un controllo indipendente della crittografia.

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
| **Frase di recupero** | 24 parole. È la tua chiave maestra: dimostra che sei tu anche se perdi tutto, ed è l'unica cosa che può aggiungere o bloccare un dispositivo | Su carta, in un posto sicuro. Non resta sul telefono |
| **Chiave del dispositivo** | Un timbro diverso per ogni telefono, tablet o computer | Dentro quel dispositivo, protetta dal sistema |
| **Elenco dei tuoi dispositivi** | Un registro firmato dalla chiave maestra che dice "questi dispositivi sono miei" e "questo l'ho bloccato" | Sui relay, dove i membri dei tuoi gruppi possono consultarlo |

Perché un timbro per dispositivo e non uno solo? Perché se ti rubano il telefono blocchi solo quel timbro, e gli altri dispositivi continuano a funzionare.

## La regola più importante: decide solo il foglio

**Per aggiungere un dispositivo o per bloccarne uno servono le 24 parole. Sempre.** Nessun telefono, da solo, può farlo.

Perché così rigido? Se un telefono potesse aggiungere o bloccare altri dispositivi, un ladro con il tuo telefono sbloccato potrebbe aggiungere un dispositivo suo o chiudere fuori i tuoi. Con una regola sola, che si capisce in una riga, questo non può succedere.

Il prezzo: il foglio con le parole ti serve qualche volta in più. In pratica quando compri un telefono nuovo e quando ne perdi uno.

## Prima installazione

1. L'app crea la tua chiave maestra e ti mostra le 24 parole. Le scrivi su carta.
2. L'app crea la chiave di questo dispositivo.
3. La chiave maestra firma la prima riga del registro: "questo telefono è mio".
4. La chiave maestra viene cancellata dal telefono. Da qui in poi lavora solo la chiave del dispositivo.

## Aggiungere un altro dispositivo

Ci sono due strade. In tutte e due servono le 24 parole.

**Strada A: scrivi le parole sul dispositivo nuovo.** Installi l'app, scegli "ho già un'identità", digiti le 24 parole. L'app firma la riga "anche questo è mio", ritrova i tuoi gruppi e cancella subito la chiave maestra dalla memoria.

**Strada B: scrivi le parole su un telefono di cui ti fidi già.** Serve quando il dispositivo nuovo è un computer, un browser o un apparecchio sempre acceso, dove non vuoi digitare le parole.

1. Il dispositivo nuovo inquadra un codice QR sul tuo telefono: così sa a quale identità sta per unirsi.
2. Il dispositivo nuovo mostra a sua volta un codice QR (o un testo da copiare), e tu lo apri con il telefono.
3. Su entrambi gli schermi compare lo stesso codice breve. Controlli che sia uguale. Serve a evitare che qualcuno ti faccia approvare un dispositivo suo.
4. Digiti le 24 parole sul telefono. Il telefono firma la riga per il dispositivo nuovo e cancella la chiave maestra.
5. Il dispositivo nuovo accetta la riga solo se è firmata dalla tua identità, quella del punto 1: nessuno può fargliene arrivare una di un'altra identità.

Puoi avere al massimo quattro dispositivi attivi. Ognuno occupa un "posto" numerato da 1 a 4: per aggiungerne un quinto devi prima bloccarne uno. Se per errore ne metti due nello stesso posto, nessuno dei due riesce più a collegarsi al server finché non ne blocchi uno; quello che avevano già scritto resta valido.

Quando aggiungi un dispositivo scegli anche se è **principale** o **semplice**. La differenza riguarda solo i gruppi che hai creato tu: da un dispositivo principale puoi far entrare e uscire le persone, da uno semplice no. Nessuno dei due può toccare gli altri tuoi dispositivi.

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
2. quel dispositivo compare nel registro del suo proprietario e non è bloccato. Se è stato bloccato, valgono solo le righe che il titolare ha dichiarato buone al momento del blocco; le altre restano visibili, "in sospeso", finché lui non le conferma.

Quindi un relay disonesto può ritardare o non consegnare, ma non può inventare un messaggio a tuo nome né modificarne uno.

## Ritrovare tutto con le 24 parole

Recuperare vuol dire tre cose diverse, e l'app te le mostra separate.

1. **Chi sei.** Bastano le 24 parole.
2. **In quali gruppi sei.** Ogni tuo dispositivo tiene aggiornato sui relay un piccolo elenco cifrato dei tuoi gruppi. Solo i tuoi dispositivi e le 24 parole possono aprirlo. L'app lo cerca sui relay che conosce. Se usi solo un relay tuo, che l'app non conosce, ti serve il suo indirizzo: **annotalo sul foglio insieme alle parole**. In alternativa un amico può mandarti un invito.
3. **Cosa c'era dentro.** Lo storico arriva dagli altri membri, oppure da un file di backup.

Se non resta nessuna copia da nessuna parte, le parole ti ridanno l'identità ma non i contenuti. Nessun sistema senza server centrale può promettere di più.

## Il backup

L'app può salvare un file di backup con tutto lo storico dei tuoi gruppi. Il file è cifrato in modo che **solo le 24 parole lo riaprano**. Non contiene le chiavi dei dispositivi.

Un backup contiene quello che c'era quando è stato fatto. Se è di un mese fa, l'ultimo mese lo recuperi dagli altri membri, se ce l'hanno.

## Se qualcosa va storto

| Cosa succede | Cosa fai | Cosa succede ai dati |
| --- | --- | --- |
| Perdi o ti rubano un telefono | Lo blocchi con le 24 parole, da un qualunque altro dispositivo | Il blocco vale subito sul dispositivo da cui lo fai, e sugli altri appena lo ricevono. Nel blocco indichi fin dove le voci di quel telefono sono buone: quelle dopo finiscono "in sospeso" e non contano finché non le confermi |
| Perdi tutti i dispositivi | Installi l'app e inserisci le 24 parole | La tua identità è la stessa. I gruppi li ritrovi dall'elenco cifrato, lo storico dagli altri membri o da un backup |
| Perdi i dispositivi e anche le 24 parole | Crei una nuova identità. Il proprietario di ogni gruppo ricollega il tuo posto alla nuova identità | I saldi restano, perché le spese sono legate al tuo posto nel gruppo e non alla chiave. Attenzione: se il proprietario sei tu, nessuno può farlo per te (vedi sotto) |
| Reinstalli l'app, o ripristini il telefono da un backup di sistema | L'app se ne accorge, non firma nulla, e ti chiede le 24 parole per ripresentarsi come dispositivo nuovo | Dipende da cosa è rimasto: quello che manca arriva dagli altri membri o da un file di backup |

Il blocco di un dispositivo non si può annullare. Se serve, si aggiunge un dispositivo nuovo.

**Se non hai il foglio con te** quando ti rubano il telefono, il blocco deve aspettare. Non è una catastrofe: quando lo farai potrai indicare a ritroso fin dove le voci erano tue, e tutto ciò che il ladro ha scritto dopo finirà "in sospeso".

**Se sei il proprietario di un gruppo e perdi dispositivi e parole**, quel gruppo resta leggibile e si possono ancora inserire spese, ma nessuno può più far entrare o uscire persone. Il rimedio è creare un gruppo nuovo e riportarvi i saldi; l'app lo fa in automatico e ogni membro può controllare che i numeri coincidano.

## Cosa può fare un ladro, detto con precisione

Chi ha in mano un tuo telefono **sbloccato** ha in mano il suo timbro. Quindi:

- **può** scrivere voci nuove a tuo nome, finché non lo blocchi. Dopo il blocco quelle voci finiscono "in sospeso";
- **non può** cambiare le voci già firmate, tue o di altri: la firma non tornerebbe più;
- **non può** aggiungere un dispositivo suo né bloccare i tuoi: per quello servono le 24 parole;
- se il telefono è un dispositivo principale e tu sei proprietario di un gruppo, **può** far entrare o uscire persone da quel gruppo finché non lo blocchi. Dopo il blocco quelle mosse perdono effetto, e le decisioni prese dai tuoi dispositivi onesti si rimettono in fila da sole (vedi il riquadro qui sotto). Se hai dovuto bloccare in fretta proprio il telefono con cui amministravi il gruppo, senza poter indicare fin dove le sue righe erano buone, membri e contenuti restano "in sospeso" (visibili, non persi) finché con le 24 parole non indichi, con un secondo blocco, fin dove le righe di quel telefono erano buone. Se in quel gruppo il telefono non aveva scritto nulla di buono, puoi dirlo esplicitamente: "di questo telefono, qui, non accetto niente";
- **può leggere** tutto quello che arriva al telefono finché gli altri non ricevono il blocco. Questo è un limite che nessun sistema senza server centrale può togliere: gli altri telefoni, finché non sanno del blocco, continuano a spedire anche a quello rubato. Il blocco ferma ciò che viene dopo e toglie valore a ciò che il ladro ha scritto, ma non può fargli dimenticare ciò che ha già letto.

### Dopo il furto di un telefono del proprietario: cosa torna a posto da solo e cosa no

Un esempio. Anna è la proprietaria; le rubano un telefono. Il ladro, dal telefono rubato, mette uno sconosciuto, Sam, al posto di Bruno. Anna se ne accorge, toglie Sam, e poi blocca il telefono rubato indicando fin dove le sue righe erano buone.

- **Torna a posto da solo:** le mosse del ladro spariscono dagli effetti. Bruno è di nuovo al suo posto. Le decisioni che Anna aveva preso prima e durante il furto restano tutte valide e in ordine: nessuna "scavalca" o annulla le altre.
- **Non colpisce la persona sbagliata:** la decisione "tolgo Sam" resta scritta, ma ora su quel posto c'è Bruno, non Sam. Ogni decisione ricorda **chi** voleva togliere: non trova Sam e non fa nulla. Bruno resta.
- **Va ricontrollato a mano:** ciò che è stato scritto *guardando il mondo del ladro* può non avere più senso. L'app mostra ad Anna le sue decisioni rimaste senza effetto, e ai membri le spese scritte in quei giorni su posti che nel frattempo erano stati scambiati: sono fuori dai conti con l'avviso "i posti sono cambiati" e basta riscriverle. Niente passa in silenzio a un'altra persona.

## Cosa vede il relay

- **Vede:** chi fa parte di quale gruppo, l'elenco dei dispositivi di ciascuno, quando qualcuno scrive, quanto è grande un messaggio.
- **Non vede:** il testo dei messaggi, gli importi, i nomi dati alle spese, l'elenco cifrato dei tuoi gruppi.

## Le scelte fatte, e perché

| Scelta | Perché | A cosa si rinuncia |
| --- | --- | --- |
| Nessuna password, solo chiavi | Non c'è un archivio di password da rubare | Se perdi le 24 parole e tutti i dispositivi, nessuno può "reimpostarti" l'accesso |
| Una chiave per dispositivo | Un furto si risolve bloccando un solo dispositivo | Ogni dispositivo va aggiunto una volta |
| La chiave maestra non resta sul telefono | Un telefono rubato non dà accesso alla chiave maestra | Per aggiungere o bloccare serve ritrovare il foglio con le parole |
| Solo le 24 parole aggiungono e bloccano dispositivi | Una regola sola, che un ladro non può aggirare. Se un telefono potesse comandarne altri, servirebbero molte regole in più, difficili da far reggere | Meno comodità: niente blocco "al volo" da un altro telefono senza il foglio |
| Il blocco è definitivo | Nel dubbio è più sicuro chiudere | Un blocco fatto per errore si rimedia aggiungendo un dispositivo nuovo |
| La chiave di cifratura di un dispositivo non cambia nel tempo | Cambiarla ogni poche settimane proteggeva poco e apriva un punto debole | Se temi che un dispositivo sia compromesso, lo blocchi e ne aggiungi uno nuovo |
| Il relay conosce i membri dei gruppi | Molto più semplice | Chi gestisce il relay sa chi parla con chi, non cosa dice |
| L'elenco che il relay usa per far entrare le persone è solo un "permesso di consegna" | Chi è davvero membro lo decide il registro che ogni telefono controlla da sé: un relay disonesto non può far diventare membro nessuno | Se l'elenco del relay resta indietro, qualcuno può non riuscire a collegarsi finché il proprietario non lo aggiorna |
| Elenco dei gruppi cifrato sui relay | Con le sole 24 parole ritrovi anche i gruppi, non solo l'identità | Serve raggiungere almeno un relay che ne abbia una copia |

## Rischi che restano

- Chi mette le mani sulle 24 parole diventa te. Vanno custodite come un documento.
- Le 24 parole vanno digitate solo su un dispositivo di cui ti fidi. Mai in un browser o su un computer condiviso: per quelli c'è la strada B.
- Un ladro con il telefono sbloccato può scrivere a tuo nome e leggere ciò che arriva finché non lo blocchi (vedi sopra).
- Nel browser le chiavi sono meno protette che su un telefono. Il client web va considerato un dispositivo temporaneo.
- Dopo il furto di un telefono del proprietario, alcune decisioni e alcune spese scritte in quei giorni vanno rifatte a mano (vedi il riquadro sopra). L'app le mostra, ma serve una persona.
- Le regole su dispositivi e gruppi sono provate da un simulatore, non dimostrate; quelle sul collegamento al relay sono provate contro un relay finto, non ancora contro uno vero.

## Per approfondire

Le regole complete sono in [PROTOCOL.md](PROTOCOL.md) 0.7, la sintesi in [PROTOCOL_OVERVIEW.md](PROTOCOL_OVERVIEW.md).
