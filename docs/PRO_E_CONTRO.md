# Senza server centrale o con un database centrale? Pro e contro

*4 dicembre 2026 · riferito alla bozza 0.7 del protocollo · scritto senza gergo*

Questo documento confronta due modi di costruire un'app per dividere le spese, e più sotto una terza strada che sta in mezzo.

- **Il modo classico: un database centrale.** Un'azienda (o tu stesso) tiene un server con dentro gli account, i gruppi e tutte le spese. I telefoni sono "finestre" su quel server. È come funzionano Splitwise, Tricount e quasi tutte le app.
- **Il modo di SaggiaDivisione.** Ogni telefono tiene la copia completa dei conti. Un piccolo server di recapito, il *relay*, passa da un telefono all'altro buste chiuse che non può aprire. La tua identità è una frase di 24 parole scritta su carta.

Non c'è un vincitore assoluto. In breve: **la nostra soluzione protegge meglio i dati e funziona senza rete, ma chiede di più alle persone e a chi la costruisce.**

## Il confronto in una tabella

| Tema | Database centrale | SaggiaDivisione | Chi sta meglio |
|---|---|---|---|
| **Chi può leggere le spese** | Chi gestisce il server, i suoi dipendenti, chi lo buca, chi glielo ordina per legge | Solo i telefoni dei membri del gruppo. Il relay vede buste chiuse | Noi |
| **Cosa vede comunque il server** | Tutto | Chi fa parte di quale gruppo, quando qualcuno scrive e quanto è grande il messaggio. Non testi, importi, saldi | Noi, ma non è "zero" |
| **Furto dei dati in massa** | Un solo colpo al server espone tutti gli utenti | Non esiste un posto solo con i dati di tutti. Bisogna rubare un telefono alla volta | Noi |
| **Qualcuno altera i conti di nascosto** | Chi controlla il server può farlo, e devi fidarti che non lo faccia | Ogni riga è firmata da chi l'ha scritta: né il relay né un altro membro possono cambiarla o inventarne una a tuo nome | Noi |
| **Telefono rubato** | Cambi la password da un altro dispositivo e il ladro è fuori in un minuto | Serve il foglio con le 24 parole per bloccarlo. Finché non lo fai il ladro legge ciò che arriva e può scrivere a tuo nome; dopo il blocco ciò che ha scritto perde effetto, ma qualche voce va ricontrollata a mano | Database centrale |
| **Password dimenticata, telefono perso** | "Ho dimenticato la password": un'email e rientri | Le 24 parole ti ridanno l'identità. I gruppi li ritrovi se almeno un relay ha ancora il tuo elenco cifrato; lo storico torna se almeno un altro membro, o un tuo backup, lo ha ancora. Se perdi telefoni **e** parole, nessuno può ridarti l'accesso: il proprietario del gruppo deve ricollegare il tuo posto a un'identità nuova | Database centrale |
| **Di chi sono i dati** | Stanno sul server di qualcun altro, alle sue condizioni | Stanno sui telefoni dei membri. Nessuno può toglierteli o cambiarti le regole | Noi |
| **Se il servizio chiude o cambia prezzo** | Perdi l'accesso, o paghi | Il gruppo continua sui telefoni. Il relay si può cambiare o ospitare in proprio (è un container Docker), ma finché non ce n'è uno nuovo i telefoni non si parlano | Noi |
| **Senza rete** | Di solito non funziona, o funziona a metà | Funziona tutto: scrivi, correggi, vedi i saldi. Si allinea quando torna la rete | Noi |
| **Due persone correggono la stessa spesa insieme** | Il server decide chi arriva prima; raro e semplice | Può succedere davvero (erano offline): la spesa va "in conflitto" e una persona sceglie | Database centrale |
| **Saldi uguali per tutti, subito** | Sì, c'è una sola copia | Uguali solo quando i telefoni si sono parlati. Nel frattempo ognuno vede ciò che ha ricevuto | Database centrale |
| **Storico al sicuro** | Ci pensa il server, con i suoi backup | Ci pensano i membri: se **tutti** perdono tutto, lo storico è perso. Conviene un backup o un dispositivo sempre acceso | Database centrale |
| **Cancellare davvero un dato** | Si cancella sul server (se ti fidi) | Difficile: le copie sono sui telefoni degli altri. Nella prima versione "eliminare" nasconde soltanto | Database centrale |
| **Nuovo telefono** | Scarichi l'app, fai login | Servono le 24 parole (o un telefono fidato su cui digitarle) | Database centrale |
| **Aiuto quando qualcosa va storto** | Un'assistenza può guardare e sistemare | Nessuno può "guardare dentro": l'app deve spiegarsi da sola | Database centrale |
| **Fatica per costruirla** | Tecnica nota, tempi brevi | Molto più difficile: le regole vanno provate una a una. È il motivo del simulatore | Database centrale |
| **Costo per farla girare** | Server, database, backup, sicurezza: cresce con gli utenti | Un relay piccolo che non calcola nulla; chiunque può ospitarne uno. Ci aspettiamo che costi meno, ma **non l'abbiamo ancora misurato**: ogni voce viaggia in più copie cifrate, una per dispositivo | Probabilmente noi, da misurare |

## Privacy

**Pro.** Con un database centrale chi lo gestisce può leggere chi ha speso cosa, con chi e quando. Lo possono leggere anche un dipendente curioso, un intruso, o chi ha il potere di chiederlo. Da noi testi, importi, quote e saldi viaggiano in buste che solo i telefoni dei membri aprono. Il relay non può leggerle nemmeno volendo.

**Contro.** Non è anonimato. Il relay sa **chi fa parte di quale gruppo** e **quando** qualcuno scrive, perché deve controllare gli accessi e consegnare le buste. Chi gestisce il relay sa quindi chi parla con chi, anche se non cosa dice. E dentro al gruppo tutti vedono tutto, come in qualunque app di spese: la protezione è verso l'esterno, non tra i membri.

**Esempio.** Un gruppo "Casa via Roma" con quattro coinquilini. Con un server centrale, il gestore sa che Anna ha pagato 430 € di affitto il giorno 3. Da noi il relay sa solo che quattro persone formano un gruppo e che il giorno 3 qualcuno ha spedito una busta.

## Sicurezza

**Pro.**
- Non c'è un "forziere" unico da svaligiare: un attacco riuscito a un relay porta via buste chiuse.
- Nessuno può falsificare una spesa a tuo nome o modificare una riga già scritta: la firma non tornerebbe, e ogni telefono lo controlla da sé.
- Non esistono password da rubare o da indovinare.
- Un relay disonesto può al massimo ritardare o non consegnare. Non può cambiare i conti.

**Contro.**
- **Tutto pesa sulle 24 parole.** Chi le trova diventa te. Chi le perde insieme ai telefoni non può essere "ripristinato" da nessuno.
- **Il telefono rubato è più pericoloso che con un server.** Con un server cambi la password e hai finito. Da noi, finché non blocchi il telefono con le 24 parole, il ladro legge ciò che arriva e può scrivere a tuo nome. Se il telefono era del proprietario del gruppo può anche far entrare e uscire persone. Dopo il blocco le sue mosse perdono effetto, ma ciò che ha letto resta letto, e qualche spesa o decisione di quei giorni va rifatta a mano.
- **Le regole sono nuove.** Un database centrale usa tecniche con decenni di collaudo. Le nostre regole sono state provate da un simulatore su decine di migliaia di storie, e proprio lì è saltato fuori un difetto serio che le letture non avevano visto (ora corretto). È un buon segno sul metodo, ma dice anche che il rischio di errori è reale. Prima di usarla con soldi veri serve un controllo indipendente.
- **Il proprietario è un punto debole.** Ogni gruppo ha un solo proprietario. Se perde tutto, il gruppo non è più amministrabile e i saldi vanno riportati in un gruppo nuovo.

## Proprietà del dato

**Pro.** I conti stanno sui telefoni delle persone a cui appartengono. Nessuna azienda può chiudere il servizio e portarseli via, venderli, usarli per pubblicità, o cambiare le condizioni d'uso. Se un relay non ti piace più, il proprietario del gruppo ne indica un altro: i dati non devono "traslocare", perché sono già sui telefoni.

**Contro.** Essere proprietari vuol dire anche essere responsabili. Nessuno fa i backup al posto tuo: se tutti i membri perdono tutti i dispositivi e nessuno aveva un backup, lo storico non esiste più. E "cancellare" è più debole: una volta che un dato è arrivato sul telefono di un altro, nessuno può obbligare quel telefono a distruggerlo. Con un server centrale almeno c'è un posto solo dove cancellare, e qualcuno a cui chiederlo.

## Accesso ai dati

**Pro.** Hai con te tutto ciò che il tuo telefono ha ricevuto: storico, saldi, chi ha cambiato cosa. Non dipendi da un servizio acceso, da un abbonamento o da una connessione. Puoi fare un file di backup che solo le tue 24 parole riaprono.

**Contro.**
- **Entrare è più scomodo.** Niente "accedi con email": servono le 24 parole per ogni dispositivo nuovo.
- **Niente accesso dal browser al volo.** Un computer condiviso o un browser non sono posti sicuri per le 24 parole: vanno trattati come dispositivi temporanei.
- **Un telefono nuovo non ha subito tutto.** Deve ricevere lo storico dagli altri membri o da un backup, e non può mai essere certo al cento per cento che sia completo: l'app dice con quante fonti ha potuto confrontarsi.
- **Chi resta offline molto a lungo** (oltre i 90 giorni in cui il relay conserva le buste) recupera dagli altri membri, non dal relay.

## Usabilità

**Pro.**
- **Offline vero.** In montagna, in aereo, all'estero senza dati: inserisci la spesa e vedi il saldo. Con un server centrale spesso non puoi nemmeno aprire il gruppo.
- **Veloce.** Tutto è già sul telefono, non c'è da aspettare un server.
- **Nessun account da creare.** Niente email, niente password, niente conferme.

**Contro.**
- **Le 24 parole spaventano.** Vanno scritte su carta e custodite. Per molte persone è il primo vero ostacolo.
- **I telefoni possono non essere d'accordo per un po'.** Se due persone sono offline, vedono saldi diversi finché non si sincronizzano. È normale, ma va spiegato bene nell'app.
- **Ogni tanto serve una decisione a mano.** Due correzioni fatte insieme danno una spesa "in conflitto"; una spesa arrivata dopo un'uscita o un furto resta "in sospeso" finché qualcuno non la conferma. Un server centrale non ha questi stati: decide lui. La nostra scelta è che i soldi non cambino mai in silenzio, e il prezzo è qualche tocco in più.
- **Più stati da capire.** "Salvata qui", "replicata", "in sospeso", "in conflitto", "i posti sono cambiati": sono onesti, ma sono più di "fatto / non fatto".
- **Limiti della prima versione.** Gruppi fino a 20 persone, 4 dispositivi a testa, un solo proprietario, nessun vice.

## La terza strada: server centrale, ma con i dati cifrati sui telefoni

Tra i due estremi ne esiste un terzo, e va detto: un **server centrale che però non può leggere nulla**. I telefoni tengono la copia dei conti e funzionano senza rete; il server conserva e smista dati cifrati che solo i membri aprono. Privacy e uso offline, quindi, **non sono un'esclusiva nostra**.

| Tema | Database classico | Server centrale con dati cifrati | SaggiaDivisione |
|---|---|---|---|
| Il gestore può leggere le spese | Sì | No | No |
| Funziona senza rete | Di rado | Sì | Sì |
| Ogni riga è firmata dal suo autore | Si può fare | Si può fare | Sì |
| Chi decide chi è nel gruppo e in che ordine valgono le cose | Il server | Di solito ancora il server | I telefoni, con regole uguali per tutti |
| Si può cambiare chi fa da server senza perdere nulla | No | A volte | Sì |
| Dipendenza da chi fornisce il servizio | Alta | Media | Bassa |
| Fatica per costruirla | Bassa | Medio-alta | Molto alta |

Quello che distingue davvero SaggiaDivisione non è la cifratura e non è l'offline. È questo: **chi fornisce il server non ha alcuna autorità sui conti.** Non decide chi è membro, non decide quale versione vale, non può essere l'unico a tenere i dati. Si può sostituire come si cambia fornitore di corrente. È un vantaggio vero, ma è anche la ragione di quasi tutta la complessità di questo progetto: se per te basta che il gestore non legga, la terza strada costa molto meno.

## Per chi ha senso, e per chi no

**Ha senso** se per te contano: che nessun estraneo legga le spese; che l'app funzioni senza rete; che i dati restino tuoi anche se chi ha fatto l'app sparisce; che nessuno possa ritoccare i conti di nascosto.

**Ha meno senso** se vuoi soprattutto comodità: entrare con un'email, recuperare l'accesso con un clic, avere un'assistenza che sistema le cose, non dover custodire nulla.

## Il prezzo dal punto di vista di chi la costruisce

Con un database centrale l'app delle spese sarebbe un progetto ordinario. Con questa soluzione la parte difficile non è l'app ma **le regole**: cosa succede quando due telefoni che non si sono parlati dicono cose diverse, quando un telefono viene rubato, quando qualcuno esce dal gruppo mentre altri scrivevano offline. Ogni regola va provata, perché un errore non si corregge "sul server": finisce su tutti i telefoni.

Per questo il progetto ha messo il simulatore prima di tutto il resto. Finora ha ripagato: ha trovato un difetto serio e ha permesso di correggerlo e di riprovare la correzione in poche ore invece che scoprirlo con i soldi veri di qualcuno. Resta però il costo più alto di questa strada, e resta da fare la parte sulla consegna dei messaggi.

## Una via di mezzo che il progetto già prevede

Chi vuole più comodità senza rinunciare alla riservatezza può tenere un **dispositivo sempre acceso** (un piccolo computer di casa, il "Personal Node"): fa da copia di sicurezza sempre aggiornata e rende più facile ricevere lo storico su un telefono nuovo. Non è un server centrale: è un tuo dispositivo come gli altri, e non decide nulla.

## Per approfondire

- [Il protocollo in breve](PROTOCOL_OVERVIEW.md)
- [Guida: autenticazione](GUIDA_AUTENTICAZIONE.md), per le 24 parole e il telefono rubato
- [Guida: divisione delle spese](GUIDA_SPESE.md), per conflitti e voci in sospeso
- [Cosa ha trovato il simulatore](SIMULATORE_RISULTATI.md)
