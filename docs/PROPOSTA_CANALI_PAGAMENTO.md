# Proposta: i canali di pagamento nel profilo

*Proposta di progetto · non in vigore · riferita alla bozza 0.7 del protocollo · 4 dicembre 2026*

> **Stato.** È una proposta da discutere, non una regola. Le regole in vigore sono solo quelle di [PROTOCOL.md](PROTOCOL.md). Nulla di quanto segue è eseguito dal simulatore. Le scelte ancora da fare sono raccolte in fondo, in [Decisioni aperte](#decisioni-aperte).

## L'idea in breve

Ogni persona associa alla propria identità i canali con cui gli altri possono pagarla: IBAN, PayPal.me, Satispay, Revolut e simili. Quando l'app suggerisce "Bob dà 10 € ad Alice", accanto al suggerimento compare un pulsante che apre lo strumento di pagamento con importo e destinatario già compilati. Fatto il pagamento, Bob lo registra e Alice lo conferma, esattamente come oggi.

I canali stanno sul telefono di ogni membro del gruppo, quindi sono a disposizione anche senza rete. Serve la rete solo per il pagamento vero e proprio.

L'app continua a **non spostare denaro** e a non verificare i pagamenti veri ([GUIDA_SPESE.md](GUIDA_SPESE.md)). Il pulsante risparmia soltanto la fatica di chiedere l'IBAN e di ricopiare l'importo. Le regole su spese e pagamenti (§9.2) non cambiano: un pagamento segnato da chi paga conta solo quando chi riceve lo conferma.

## Perché serve una regola e non basta un campo nel profilo

Nel resto del protocollo un furto fa danni sulla carta, e il blocco del dispositivo li rimette a posto. Con i canali di pagamento l'app indirizza soldi veri, e un bonifico partito verso la persona sbagliata nessun blocco lo riporta indietro. Ci sono due attacchi da tenere presenti.

**1. Telefono rubato e sbloccato.** Se i canali li può cambiare un dispositivo, il ladro sostituisce l'IBAN di Alice con il proprio. Dopo il blocco la modifica finisce "in sospeso", ma i pagamenti fatti nel frattempo dagli amici di Alice sono persi.

**2. Telefono principale rubato al proprietario del gruppo.** Finché non viene bloccato può cambiare chi siede su un posto, anche in silenzio, senza lasciare biforcazioni visibili nel registro (§18). Il ladro si mette sul posto di chi è in credito, con canali suoi regolarmente firmati e magari con il nome della persona che ha scalzato, perché i nomi sono autodichiarati. L'impronta dei posti (§9.2) protegge il registro: dopo il blocco i pagamenti verso il ladro escono dai conti. Non protegge però il conto corrente di chi ha pagato.

La proposta risponde al primo attacco con una regola del protocollo (le 24 parole firmano i canali) e al secondo con regole dell'app (niente pulsante verso un posto che ha appena cambiato titolare).

## La scheda di pagamento

### Cosa contiene

Una **scheda** è l'elenco dei canali di una persona. Per ogni canale riporta il tipo, l'identificativo, l'intestatario, le valute accettate, una nota facoltativa ("PayPal solo amici e familiari", per evitare commissioni) e l'ordine di preferenza.

Il tipo viene da un **elenco chiuso** che fa parte della versione dello schema, come già avviene per le valute (§9.2). Per esempio `iban`, `paypalme`, `satispay`, `revolut`. Un tipo che il client non conosce si mostra come testo, senza pulsante. Non sono ammessi link liberi: un indirizzo qualunque in un profilo sarebbe un invito al phishing. Nel dubbio si chiude.

L'intestatario serve anche fuori dall'app: per i bonifici SEPA la banca di chi paga confronta il nome del beneficiario con l'IBAN, e un nome sbagliato fa scattare un avviso.

### Chi la firma: le 24 parole

**Proposta: la scheda la firma la radice, cioè le 24 parole, come un AddDevice.** Un telefono, da solo, non può né crearla né cambiarla, quindi il ladro del primo attacco non può toccarla.

Il prezzo è che per aggiungere, cambiare o togliere un canale serve il foglio. È accettabile per due ragioni. I canali cambiano di rado. E la regola resta quella su cui si regge tutto il progetto, "decide solo il foglio", senza eccezioni da spiegare. L'alternativa, la firma del dispositivo con degli avvisi, è descritta tra le [decisioni aperte](#decisioni-aperte).

La firma della radice usa un **prefisso proprio** ("scheda di pagamento"), distinto da quelli elencati in E2, così una firma su una scheda non può essere scambiata per nessun'altra cosa.

### Una scheda per ogni gruppo

La radice firma una scheda distinta per ogni gruppo. La firma copre `groupId`, un numero di versione `n` e l'impronta dell'elenco dei canali. Questo ha tre vantaggi.

Si sceglie cosa dare a quale gruppo, per esempio l'IBAN alla famiglia e solo PayPal al gruppo del calcetto. Una scheda non vale in un gruppo diverso da quello per cui è stata firmata, quindi nessuno può "trapiantarla" altrove con il sigillo di autenticità. E aggiornare tutti i gruppi costa una sola volta il foglio: con le parole in memoria il telefono firma tutte le schede nella stessa sessione, le pubblica, e poi cancella la radice come sempre.

### Quale scheda vale

In un gruppo, per ogni utente vale la scheda autentica con il **numero di versione più alto**. È un contatore, non un orologio: l'orologio di sistema continua a non decidere nulla.

Se ci sono due schede autentiche con lo stesso numero più alto e contenuto diverso, la scheda di quell'utente è **in conflitto**: l'app non mostra pulsanti verso di lui finché non arriva una versione con un numero più alto. Due schede così le può produrre solo chi ha le 24 parole, quindi è un errore del titolare, non un attacco. Non si spareggia con il valore degli hash.

Un telefono rubato può soltanto ripubblicare schede vecchie, che perdono contro quelle più recenti. Per togliere un canale si firma una versione nuova senza quel canale; per toglierli tutti, una versione con l'elenco vuoto.

La regola dà lo stesso risultato su ogni replica qualunque sia l'ordine di arrivo, perché dipende solo dall'insieme delle schede possedute.

### Come viaggia

La scheda viaggia dentro un evento del gruppo, di un tipo nuovo (per esempio `PaymentChannels`), famiglia *membri*.

**Chi lo pubblica.** L'evento ha effetto solo se l'ha firmato un dispositivo dello stesso utente la cui radice ha firmato la scheda. Un evento di un altro utente che porta la scheda di qualcun altro è senza effetto.

**Quarantena.** L'evento segue le regole di ogni contenuto, quarantena compresa (§8). La firma della radice è un requisito in più, non un'eccezione: la scheda portata da un evento in sospeso non vale finché l'evento non viene rilasciato. Visto che i dispositivi onesti dell'utente pubblicano comunque la versione più recente, la prudenza non costa nulla.

**Parte fissa e parte cancellabile.** `groupId`, `n`, l'impronta dell'elenco e la firma della radice stanno nella parte fissa, perché servono alla regola "vince il numero più alto". La firma della radice non può stare nella parte cancellabile: per E2 due copie dello stesso evento possono differire proprio lì, e una copia che ne fosse priva toglierebbe alla scheda la sua prova di autenticità. L'elenco dei canali sta nella parte cancellabile (§9.4) e si controlla contro l'impronta. Così, quando la cancellazione fisica sarà attiva, un IBAN vecchio si potrà eliminare davvero, e una versione cancellata continuerà a perdere contro quelle più recenti. Un evento con la parte cancellabile assente resta valido per l'ordine delle versioni ma non produce alcun pulsante.

**Un dominio proprio.** Il tipo va messo in un dominio nuovo, `profilo`, insieme al futuro profilo con nome e foto (§18). Per E9, un tipo nuovo ammesso dal proprietario mette "da aggiornare" il suo dominio sui client vecchi, che smettono di scrivere in quel dominio. Se la scheda stesse nel dominio *spese*, una sua modifica futura impedirebbe a chi non aggiorna l'app di inserire spese. Con un dominio proprio, al peggio, un client vecchio smette di mostrare i pulsanti di pagamento. Lo stesso vale per una versione futura dello schema della scheda, che per E9 un client vecchio tratta come opaca. Il dominio va previsto **fin dalla prima versione dello schema**: oggi E9 conosce solo *chat*, *spese* e *servizio*, e un dominio che un client non conosce non ha un comportamento definito.

**Cosa vede il relay.** Nulla: la scheda viaggia cifrata nelle buste, come ogni contenuto. Per questo **non va messa nella catena d'identità**, che il relay conserva in chiaro (S0) e da cui chi gestisce il relay leggerebbe gli IBAN di tutti.

**Recupero.** Le schede pubblicate dall'utente tornano insieme allo storico dei gruppi. Dopo un recupero con le 24 parole non serve reinserirle.

**Partecipanti senza app.** Un posto senza titolare (lo "Zio Mario") non ha chiavi, quindi non ha una scheda. Se un altro membro scrive l'IBAN di Zio Mario in una nota, è una dichiarazione di quel membro e l'app la mostra come tale ("inserito da Bruno"), senza pulsante.

## Regole dell'app

Queste non sono regole del protocollo e non cambiano nessun saldo. Possono usare l'orologio, perché servono solo a decidere che cosa mostrare.

Il pulsante di pagamento compare solo se:

- il posto di chi deve ricevere ha un titolare con una scheda valida per quel gruppo e non in conflitto;
- la scheda contiene un canale nella valuta del debito;
- il posto non ha cambiato titolare di recente e l'identità del titolare non è nuova nel gruppo. Altrimenti l'app mostra "questo posto ha cambiato titolare il …" e invita a verificare con la persona per un'altra strada. È la difesa contro il secondo attacco;
- la scheda non è cambiata di recente. Altrimenti l'app mostra che cosa è cambiato ("nuovo IBAN dal 3 dicembre") e chiede una conferma esplicita.

Quando su un dispositivo dell'utente arriva una scheda sua che non ha firmato quel dispositivo, l'app chiede: "sul tuo profilo è comparsa una nuova scheda di pagamento: sei stato tu?". Serve nel caso estremo in cui qualcuno abbia messo le mani sulle 24 parole.

Dopo il pagamento l'app propone a chi ha pagato un `PaymentRecorded` già compilato, che resta "da confermare" come sempre. Non registra mai da sola un pagamento come avvenuto e non conferma mai al posto di chi riceve.

## Cosa va detto all'utente

La scheda di un gruppo la vedono tutti i membri di quel gruppo; il relay no.

Ciò che si è dato non si riprende. Nella prima versione "eliminare" nasconde soltanto (§9.4), e chi esce da un gruppo si tiene la copia che aveva. Smette anche di ricevere gli aggiornamenti, quindi può restare con dati vecchi: un conto chiuso, o un nome utente abbandonato che su alcuni servizi qualcun altro può riprendersi.

Non esiste un elenco generale degli utenti, perché non c'è un server centrale che lo tenga. La scheda la vede solo chi condivide un gruppo con te.

## Fuori dal perimetro

**Verifica automatica degli incassi.** Leggere il conto di chi riceve, o ricevere le notifiche di PayPal e simili, per confermare da soli i pagamenti. Servirebbe un server centrale con le credenziali dei servizi, che vedrebbe chi paga chi e quanto, oppure un servizio di informazione sui conti, che è un'attività regolata. Il guadagno sarebbe un tocco in meno.

**Pagare dentro l'app.** Incassare e girare denaro tra gli utenti è prestazione di servizi di pagamento, riservata a banche e istituti autorizzati (art. 114-sexies TUB). Appoggiandosi a un prestatore autorizzato si evita l'autorizzazione, ma tornano l'identificazione degli utenti, un server centrale e un terzo che vede tutti gli importi.

**Commissioni e cambi.** Oggi un pagamento ha una sola valuta e non esistono conversioni (§9.2). Un debito in dollari pagato in euro non si registra correttamente. E con le commissioni l'importo inviato e quello ricevuto possono essere diversi: il controllo dei possibili doppioni confronta registrazioni con lo stesso importo, quindi due registrazioni dello stesso pagamento con importi diversi non vengono segnalate e contano entrambe. È un problema che esiste anche senza questa proposta, ma i pulsanti lo renderebbero più frequente. Serve una decisione a parte.

## Decisioni aperte

**1. Chi firma la scheda.** La proposta è la radice. L'alternativa è il dispositivo, come per un messaggio, con versioni secondo §9.1. È più comoda, perché non serve il foglio, ma lascia aperto il primo attacco fino al blocco: i soli rimedi sono avvisi dell'app, che riducono il rischio senza eliminarlo. Con la firma del dispositivo, inoltre, due modifiche contemporanee da due telefoni darebbero un conflitto da risolvere a mano.

**2. Una scheda per gruppo o una sola per tutti.** La proposta è una per gruppo. Una sola per tutti è più semplice, ma costringe a dare gli stessi canali a ogni gruppo e permette di presentarla autentica anche in gruppi per cui non era pensata.

**3. Il primo elenco chiuso dei tipi di canale**, con il formato dell'identificativo di ciascuno e il modo in cui l'app costruisce il link o il QR.

**4. Quanto vale "di recente"** negli avvisi delle regole dell'app.

**5. Commissioni e cambi**, vedi sopra.

**6. Mostrare la scheda a chi non sta in nessun gruppo comune**, per esempio con un QR firmato. Fuori dalla prima versione.

## Scenari proposti per il simulatore

Se la proposta viene accolta, questi scenari vanno aggiunti al catalogo (§17.1) con un numero definitivo.

| # | Scenario |
|---|---|
| P1 | Schede autentiche con numeri diversi, arrivate in ordini diversi: su ogni replica vale la più alta |
| P2 | Due schede autentiche con lo stesso numero più alto e contenuto diverso: in conflitto su ogni replica, nessun pulsante finché non arriva un numero più alto |
| P3 | Telefono rubato che ripubblica una scheda vecchia: perde contro quella nuova, anche per un membro appena entrato che le riceve entrambe |
| P4 | Scheda firmata per il gruppo A pubblicata nel gruppo B: senza effetto |
| P5 | Scheda pubblicata da un dispositivo di un altro utente: senza effetto |
| P6 | Evento con la scheda pubblicato da un dispositivo poi bloccato, fuori frontiera: l'evento è in sospeso e vale la versione più alta tra quelle non in sospeso |
| P7 | Scheda con la parte cancellabile assente: conta per l'ordine delle versioni, nessun pulsante |
| P8 | Ladro sul telefono principale del proprietario che si mette sul posto di chi è in credito: dopo il blocco i pagamenti verso di lui non contano (come T66 e T67); prima del blocco l'app non mostra il pulsante perché il titolare è cambiato di recente (test dell'app, non del protocollo) |
