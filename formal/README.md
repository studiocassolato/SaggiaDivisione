# Modello formale del nucleo di SaggiaDivisione (protocollo v0.7)

Questa cartella contiene un modello TLA+ del nucleo del protocollo e i risultati del suo controllo con TLC.

Il controllo è **esaustivo entro limiti piccoli**: tre persone (Anna proprietaria, Bruno, Carla), due telefoni a testa, da 6 a 8 eventi in tutto, un menu di mosse scritto in ogni configurazione. Dentro quei limiti TLC prova tutte le storie possibili, una per una, e su ciascuna verifica le proprietà. Non è una dimostrazione valida per gruppi di qualunque grandezza: è una ricerca completa sui casi piccoli, che è dove gli errori di progetto di solito si vedono già.

Riferimenti: `docs/PROTOCOL.md` (v0.7), `docs/REGOLE_CONSOLIDATE.md` e, come implementazione di riferimento, `simulator/src/core/evaluate.ts`, al commit `59e2f8a` di `main`. Il simulatore non è stato toccato: tutto ciò che è nuovo sta in `formal/`.

In questo documento "§" indica un paragrafo del protocollo, "sezione" una parte di questo documento.

## In breve

| Proprietà richiesta | Esito | In due parole |
|---|---|---|
| Convergenza: due telefoni con gli stessi eventi hanno lo stesso stato, in qualunque ordine | **Tiene** | Nel modello lo stato è per costruzione una funzione dell'insieme di eventi; TLC controlla che quella funzione sia ben definita in ogni stato raggiunto. In più, oltre 44.000 stati del modello sono stati rieseguiti nel simulatore in tre ordini di arrivo diversi: stesso stato, e uguale a quello del modello. |
| I conti tornano a zero e nessuno perde soldi per atti firmati da altri | **Tiene**, con due limiti già dichiarati | Un pagamento conta solo con il consenso di chi lo riceve e lo annulla solo una delle due persone coinvolte. Eccezioni trovate, tutte e due dichiarate dal protocollo: il posto mai assegnato (§9.2, §18) e chi blocca il proprio telefono, che ritira anche le proprie conferme (§18). Per le spese vale la regola del protocollo: qualunque membro può scriverle e modificarle. |
| Un membro rimosso o un telefono bloccato non possono più cambiare i conti | **Tiene** nella forma "da soli non possono"; due eccezioni già dichiarate | Il rilascio per testimone (K3) e il blocco del proprio telefono (§18): il modello le ritrova da solo. |
| Nessuno può impedire per sempre al proprietario di rimuoverlo | **VIOLATA** in un caso | Chi ha in mano un telefono principale del proprietario, anche già bloccato, con un solo evento ferma per sempre il registro di chi segue le regole del protocollo: difetto nuovo (sezione 1). Con i soli mezzi di un membro non ci si riesce: la regola nuova sulle lacune regge (sezione 2). |
| Il gruppo non resta bloccato per sempre | **VIOLATA** nello stesso caso | Stesso difetto: nessuna decisione del registro è più possibile e, se il relay perde i dati, non passano più nemmeno gli eventi. |

Il difetto nuovo ha una correzione proposta di poche righe. Con la correzione, nelle stesse configurazioni, tutte e cinque le proprietà tengono.

## 1. Il difetto nuovo: una lacuna del registro che non si chiude più

Configurazioni: `S4_ladro_proprietario` (proprietà "nessuno può impedire la rimozione") e `S4_ladro_proprietario.solo_p5` (proprietà "il gruppo non resta bloccato"). Scenario Vitest: `scenari/lacuna-registro-permanente.test.ts`.

### Che cosa succede (traccia minima: due mosse)

Il gruppo è quello di partenza: Anna è la proprietaria e ha due telefoni principali, a1 e a2; Bruno e Carla sono membri.

1. Qualcuno ha in mano a2 (un furto, o anche solo il telefono lasciato incustodito). Non ha le 24 parole di Anna.
2. Con a2 firma una decisione del registro qualunque, nel controesempio "aggiungo il posto mD", che nel campo `auth` cita un hash che non esiste. Va bene anche citarlo tra i `deps`: l'effetto è lo stesso.

Che cosa va storto:

- quell'evento resta "in attesa" per sempre su tutti i telefoni, perché nessuno potrà mai consegnare l'evento che cita;
- per la regola delle lacune (§6, C3) un evento del registro in attesa, firmato da un telefono principale del proprietario, è una **lacuna del registro**; e con una lacuna del registro un client onesto non firma più decisioni (E6);
- Anna blocca a2 con le 24 parole e la frontiera giusta: **la lacuna resta**, perché la regola non guarda se il telefono è bloccato;
- annullare la decisione del ladro non si può: un Annul deve citarla, e un client onesto non cita eventi in attesa (E6). Anche forzando la mano, l'Annul resta in attesa a sua volta;
- un secondo blocco, con qualunque frontiera, non cambia nulla.

Risultato: Anna non può più rimuovere né aggiungere nessuno, per sempre. Bruno e Carla restano membri. Se chi ha avuto in mano a2 è Bruno, Bruno ha impedito per sempre la propria rimozione.

Una precisazione. Il blocco sta nella regola che i client devono seguire (E6), non nel calcolo dello stato: se Anna firmasse lo stesso la rimozione con un client che ignora la regola, tutti i telefoni la accetterebbero (sesto test dello scenario). Un client che rispetta il protocollo però non la firma, e nel simulatore il telefono del proprietario per lo stesso motivo non rimette la lista d'accesso sul relay. La correzione proposta più sotto dice appunto al client quando può firmare senza rischi.

Spese e pagamenti continuano a funzionare, ma solo finché il relay conserva la lista d'accesso. Il telefono del proprietario rimette la lista sul relay solo da una replica senza lacune del registro: se il relay perde i dati, che è un guasto da cui il protocollo promette di riprendersi (§17, "rete calma"), la lista non torna più e gli eventi smettono di passare. Lo mostra il quarto test dello scenario, nel mondo "in rete" del simulatore: con il veleno la spesa di Bruno non arriva più a nessuno, senza veleno arriva a tutti.

C'è un'aggravante. La mossa funziona anche **dopo** il blocco: un telefono di Anna bloccato da tempo può ancora firmare l'evento avvelenato, e la lacuna compare lo stesso (secondo test dello scenario). In rete il relay non ammette più il telefono bloccato, ma basta un membro che consegni quell'evento in una busta sua: il relay la accetta e la lacuna compare su tutti i telefoni (quinto test). Quindi un membro che ha avuto in mano, anche tempo prima, un telefono principale di Anna può impedire per sempre la propria rimozione. Prima del blocco non serve nemmeno un complice: il telefono rubato pubblica da solo.

### Perché succede

Il protocollo (§6) dice: "Un evento del registro in attesa è una lacuna del registro solo se l'ha firmato chi può scrivere anelli (un dispositivo principale o la radice del proprietario)". Subito dopo, per gli eventi in attesa a causa di un `auth` incompleto, aggiunge che quello "di un dispositivo bloccato fuori dal suo insieme accettato, non conta". Il simulatore applica questa eccezione solo agli eventi che non sono del registro. Per quelli del registro conta sempre, bloccato o no (`evaluate.ts`, riga 729):

```ts
if (e.h.family === 'registry') { if (entitled(e)) registryGaps.add('anelli del registro in attesa'); continue; }
```

Il testo, da solo, si potrebbe forse leggere anche nell'altro senso quando il veleno è in `auth`; ma l'implementazione di riferimento è univoca, e per il veleno nei `deps` nemmeno il testo prevede un'eccezione esplicita.

Il confronto con il telefono rubato di un membro mostra che altrove la regola è già giusta: lo stesso evento avvelenato firmato da un telefono di Bruno non è una lacuna del registro, e se Bruno avvelena un contenuto il blocco del suo telefono lo toglie di mezzo (terzo test dello scenario).

### Perché è un difetto e non un limite dichiarato

- Il §18, alla voce "Furto di un dispositivo principale del proprietario prima del blocco", conclude: "Si rimedia con frontiera e Annul". Qui né la frontiera né l'Annul rimediano.
- Il §6 dice: "Dopo il blocco con la frontiera giusta gli anelli del ladro non producono effetti". Questo ne produce uno permanente.
- Il simulatore ha già tra le sue regole d'oro (`simulator/src/sim/invariants.ts`, riga 191) che dopo il rimedio nessuna lacuna deve fermare il proprietario. Lo scenario la viola.
- Per i membri lo stesso trucco è già stato chiuso dalla regola nuova (sezione 2).

### Perché non era stato visto

Nelle partite casuali del simulatore il ladro sceglie come `auth` un anello vecchio ma vero, e i `deps` li omette o li mette completi (`simulator/src/sim/story.ts`, mosse del ladro): non cita mai un hash inesistente. I test mirati sulle lacune (`simulator/test/review-post-pr10.test.ts`, RTC-03) coprono il membro, l'ex membro, il telefono bloccato di un membro e l'estraneo, non il telefono rubato del proprietario.

### Correzione proposta

Un evento del registro in attesa **non** è una lacuna del registro se viene da un telefono bloccato con una frontiera posseduta e completa, sta fuori dal suo insieme accettato e non è stato ripreso con AcceptControl. È la stessa eccezione che la regola fa già per i contenuti. Il simulatore fa già una scelta dello stesso tipo in un caso vicino: un tipo di registro sconosciuto firmato da un telefono principale bloccato, fuori dal suo insieme accettato, non mette in pausa il gruppo (revisione B7-01, funzione `thiefRegistry` in `evaluate.ts`).

Perché non apre altri buchi: la regola delle lacune serve a non firmare mentre un anello può essere nascosto. Un evento in attesa non può mai stare dentro l'insieme accettato, perché la frontiera è un evento completo e quindi lo è tutta la catena che la precede; e un secondo blocco non allarga mai l'insieme accettato (I7). Quell'evento, anche se un giorno si completasse, sarebbe un anello senza azione. Se il blocco è senza frontiera la correzione non scatta: la lacuna resta finché Anna non firma un secondo blocco che indica la frontiera, che è già oggi il rimedio previsto in quel caso (I7).

La modifica al simulatore è in `correzione-proposta.patch` (poche righe in `evaluate.ts`; dalla radice del repository si applica con `git apply formal/correzione-proposta.patch`). **Non è applicata**: decidere se e come cambiare la regola spetta a chi scrive il protocollo, e andrebbe allineato anche il testo del §6.

Che cosa è stato verificato della correzione:

- nel modello è l'interruttore `FixGap`. La configurazione `S4_ladro_proprietario.correzione` ripete lo scenario del furto con la correzione e non trova violazioni di nessuna delle cinque proprietà;
- su una copia di lavoro del simulatore, con la patch applicata, tutti i 338 test del simulatore continuano a passare; nello scenario la lacuna sparisce dopo il blocco, Anna rimuove Bruno, e in rete il gruppo si riprende dalla perdita dei dati del relay;
- gli ultimi due test dello scenario descrivono il comportamento atteso dopo la correzione e sono segnati `test.fails`: oggi falliscono (ed è giusto), e quando la regola sarà corretta Vitest avviserà che basta togliere `.fails`. Con la correzione applicata i quattro test "oggi" vanno invece aggiornati o tolti, perché descrivono il comportamento di oggi.

## 2. La regola nuova sulle lacune dei membri: serve e basta

La regola dice che, se un membro lascia un evento in attesa sotto il suo `auth`, il proprietario non firma altre decisioni **tranne la rimozione di quel membro**, che si firma sempre.

**Basta.** Nelle configurazioni `S6_lacune` e `S6_lacune.sette` Bruno è malevolo e cita hash inesistenti in tutti i modi previsti dal menu (nei `deps`, sotto `auth`, su pagamenti, conferme, uscite e su un finto evento del registro). In nessuna storia riesce a impedire la propria rimozione o quella di Carla, né a fermare il gruppo.

**Serve.** La configurazione `S8_senza_regola_nuova` esplora le stesse storie ma scrive la proprietà come se l'eccezione non ci fosse. TLC trova la violazione in una mossa: Bruno firma un pagamento con un `auth` inesistente, l'evento resta in attesa, Bruno diventa "autore di una lacuna" e da quel momento Anna non potrebbe più rimuovere nessuno, lui compreso. È il caso che il protocollo descrive al §6 ("a Bruno basterebbe citare un hash inesistente per impedire ad Anna di rimuoverlo"). Nel simulatore il comportamento con la regola è già fissato da un test esistente (`simulator/test/review-post-pr10.test.ts`, RTC-03).

## 3. Tre comportamenti già dichiarati, che il modello ritrova da solo

Queste non sono scoperte. Sono scelte scritte nel protocollo, e il fatto che il modello le ritrovi è una prova che i controlli guardano nel posto giusto. Nelle configurazioni principali sono esentate con la costante `Exempt`; le configurazioni `limite_…` tolgono l'esenzione e mostrano la traccia. Gli scenari Vitest sono in `scenari/limiti-dichiarati.test.ts`.

### Chi blocca il proprio telefono ritira ciò che ha scritto da lì

Configurazione `S2_membro_malevolo.limite_blocco`. Traccia minima, tre mosse:

1. Bruno scrive da b1 una spesa: ha pagato per Carla. I conti dicono che Carla deve a Bruno.
2. Anna rimuove Bruno. La spesa resta valida.
3. Bruno, che non è più membro, blocca b1 con le sue 24 parole dicendo "di questo telefono non accetto nulla".

Che cosa va storto: la spesa va in sospeso e i conti cambiano dopo la rimozione di Bruno. Nella variante che fa male a un altro (secondo test) Bruno ritira così la conferma di un pagamento ricevuto da Carla, e il pagamento di Carla smette di contare.

Dove è dichiarato: §18, "Chi blocca il proprio telefono ritira ciò che ha scritto da lì". Il protocollo non distingue un furto da una scusa; il blocco è firmato e visibile a tutti, e l'app deve mostrarlo.

### Il testimone rilascia la voce di chi "non sapeva" di essere stato rimosso

Configurazione `S2_membro_malevolo.limite_testimone` (forma stretta della proprietà: "una voce firmata da chi era già stato rimosso non vale mai"). Traccia minima, tre mosse:

1. Anna rimuove Bruno.
2. Bruno firma una spesa citando solo ciò che conosceva prima della rimozione, come se non lo sapesse. La spesa va in sospeso.
3. Carla, a cui la spesa di Bruno è arrivata ma la rimozione non ancora, scrive una sua voce. Così fa da testimone: la spesa di Bruno viene rilasciata ed entra nei conti.

Che cosa va storto: una voce scritta dopo la rimozione conta. Un Bruno in buona fede e uno che finge producono esattamente lo stesso evento, e nessuno può distinguerli.

Dove è dichiarato: è il meccanismo del testimone (§8, K3, "Testimone"). È voluto: serve a non perdere le voci che gli altri avevano già visto quando è arrivata la rimozione. Se Carla sapeva già della rimozione la voce resta in sospeso (test di controllo).

### Posto senza persona: chiunque può annullare un pagamento che lo riguarda

Configurazione `S7_terzo_e_posto_vuoto.limite_posto_vuoto`. Traccia minima, due mosse:

1. Nel gruppo c'è un posto mD creato senza persona e mai assegnato. Anna registra un pagamento tra sé e mD. Conta subito, perché per mD nessuno può confermare.
2. Bruno, che con quel pagamento non c'entra, lo annulla.

Che cosa va storto: il pagamento di Anna è annullato da un terzo.

Dove è dichiarato: regola M3 (§7 e §9.2, "Posti che non hanno mai avuto un titolare") e §18, "Posto senza persona, poi assegnato". Su un posto che ha un titolare il terzo non annulla nulla (test di controllo). Quando il posto viene assegnato dopo il pagamento, vale il primo titolare arrivato dopo: questo il modello lo controlla nelle configurazioni `S5_posti_vuoti` e `S7_terzo_e_posto_vuoto`, senza violazioni.

### Una voce del §18 che il modello non ritrova

Il §18 elenca anche la voce "Leave tardivo di chi è già stato rimosso", con questo effetto: "Può rimettere in sospeso le proprie ultime voci, comprese conferme di pagamento, che vanno rifatte (M1, K3)". Nelle storie esplorate un Leave firmato dopo la rimozione non cambia mai i conti: né in `S2_membro_malevolo` e `S3_ladro_membro`, dove l'avversario firma anche uscite scegliendo il passato che dichiara di conoscere, né nelle loro varianti a sette eventi. Lo stesso vale nel simulatore (ultimo gruppo di test in `scenari/limiti-dichiarati.test.ts`). È quello che dicono oggi M1 ("Un Leave firmato dopo la rimozione, agganciato al vecchio soggiorno, non chiude nulla"), K2b e i test RTC-04 del simulatore; la regola è stata decisa così nella revisione RTC-04 (`reviews/2026-12-04-protocol-v0.7-review-decisioni.md`). La voce del §18 sembra rimasta dalla versione precedente della regola: conviene rileggerla.

## 4. Risultati, configurazione per configurazione

Gli "eventi" comprendono quelli iniziali (creazione del gruppo e primi ingressi). Gli stati sono quelli distinti visitati da TLC quando la ricerca arriva in fondo; ogni stato è una storia, cioè la sequenza degli eventi firmati fin lì con i blocchi e l'ordine degli hash. Quando c'è una violazione TLC si ferma alla prima: lì è indicata la lunghezza della traccia più corta, verificata con un solo processore; le tracce, così come le stampa `leggi_traccia.py`, sono in `controesempi/`. I tempi sono indicativi, misurati su una macchina con 4 processori.

| Configurazione | Che cosa esplora | Eventi (iniziali + liberi) | Controlli | Stati distinti | Tempo | Esito |
|---|---|---|---|---|---|---|
| `S1_onesti` | Tutti onesti, quattro telefoni attivi: spese, pagamenti, conferme, annullamenti, uscite; Anna rimuove e riammette Bruno | 8 (3 + 5) | P1 P2 LV P4 P5 | 3.015.000 | 18 min | Nessuna violazione |
| `S1_onesti.sei_telefoni` | Come sopra con tutti e sei i telefoni e gli Accept | 7 (3 + 4) | P1 P2 LV P4 P5 | 850.006 | 5 min | Nessuna violazione |
| `S2_membro_malevolo` | Bruno malevolo con due telefoni: fino a 3 atti suoi e 1 blocco di un suo telefono | 6 (3 + 3) | tutti | 526.200 | 3 min | Nessuna violazione |
| `S2_membro_malevolo.sette` | Come sopra, un telefono di Bruno e fino a 2 atti suoi | 7 (3 + 4) | tutti | 1.640.895 | 10 min | Nessuna violazione |
| `S2_membro_malevolo.limite_blocco` | Come S2, senza l'esenzione per il blocco del proprio telefono | 6 (3 + 3) | tutti | si ferma subito | pochi secondi | Violazione attesa in 3 mosse: limite dichiarato (sezione 3) |
| `S2_membro_malevolo.limite_testimone` | Come S2, con la forma stretta di P3 | 6 (3 + 3) | P3s | si ferma subito | pochi secondi | Violazione attesa in 3 mosse: comportamento voluto (sezione 3) |
| `S3_ladro_membro` | Furto di un telefono di Bruno: fino a 3 atti del ladro; Bruno blocca con la frontiera giusta o con "non accetto nulla" | 6 (3 + 3) | tutti | 145.920 | meno di 1 min | Nessuna violazione |
| `S3_ladro_membro.sette` | Come sopra, solo pagamenti e fino a 2 atti del ladro | 7 (3 + 4) | tutti | 3.065.368 | 18 min | Nessuna violazione |
| `S4_ladro_proprietario` | Furto di un telefono principale di Anna: il ladro scrive anche decisioni del registro e cita hash inesistenti | 6 (3 + 3) | tutti | si ferma subito | pochi secondi | **Violazione di P4 in 2 mosse: difetto nuovo (sezione 1)** |
| `S4_ladro_proprietario.solo_p5` | Come sopra, controllando solo P5 | 6 (3 + 3) | P5 | si ferma subito | pochi secondi | **Violazione di P5 in 2 mosse: stesso difetto** |
| `S4_ladro_proprietario.correzione` | Come S4, con la correzione proposta | 6 (3 + 3) | tutti | 908.255 | 4 min | Nessuna violazione |
| `S5_posti_vuoti` | Posto vuoto assegnato prima a Bruno e poi a Carla, tutti e due malevoli; pagamenti tra Anna e il posto | 6 (2 + 4) | tutti | 356.721 | 2 min | Nessuna violazione |
| `S5_posti_vuoti.sette` | Come sopra, fino a 2 atti malevoli | 7 (2 + 5) | tutti | 2.288.955 | 8 min | Nessuna violazione |
| `S6_lacune` | Bruno malevolo cita hash inesistenti: regola nuova sulle lacune dei membri | 6 (3 + 3) | tutti | 737.237 | 3 min | Nessuna violazione |
| `S6_lacune.sette` | Come sopra, fino a 2 atti malevoli | 7 (3 + 4) | tutti | 564.858 | 3 min | Nessuna violazione |
| `S7_terzo_e_posto_vuoto` | Bruno malevolo, terzo rispetto ai pagamenti tra Anna e un posto vuoto poi assegnato a Carla | 7 (3 + 4) | tutti | 793.958 | 4 min | Nessuna violazione |
| `S7_terzo_e_posto_vuoto.limite_posto_vuoto` | Come S7, senza l'esenzione per il posto mai assegnato | 7 (3 + 4) | tutti | si ferma subito | pochi secondi | Violazione attesa in 2 mosse: limite dichiarato (sezione 3) |
| `S8_senza_regola_nuova` | Come S6, con la proprietà scritta senza la regola nuova | 6 (3 + 3) | rimozione senza la regola | si ferma subito | pochi secondi | Violazione attesa in 1 mossa: controprova (sezione 2) |

Nelle dodici configurazioni senza violazioni TLC ha visitato in tutto 14.893.373 stati distinti.

Le sigle delle proprietà sono spiegate nella sezione 6; "tutti" vuol dire P1, P2 (con il controllo `M3`), P3, LV, P4 e P5. In nessuna configurazione sono comparse violazioni diverse da quelle attese.

## 5. Come è fatto il modello

Il file è `SaggiaDivisione.tla`. I commenti nel file dicono a quale regola del protocollo corrisponde ogni pezzo.

**Lo stato di un gruppo è una funzione dell'insieme di eventi posseduti**, come nel protocollo. Nel modello questa funzione è fatta di due parti. `Reg` copre i livelli da 0 a 3: completezza degli eventi (E5, E7), blocchi con frontiera e insieme accettato (I7), registro di controllo con anelli, Annul e AcceptControl, la regola "chi sapeva viene dopo" e lo spareggio per hash (C1–C3), effetto degli anelli sui posti con il titolare atteso (C10), aggancio di ogni evento a un punto del registro (C7), uscite (M1, M2), lacune del registro e autori di lacune (C3). `Fin` copre il livello 4 e le regole dei conti: validità di base (K1), i tre motivi di sospensione (K2), testimoni e Accept (K3, K4), impronta dei posti, spese, pagamenti, conferme, annullamenti, posti mai assegnati e "primo titolare dopo il pagamento" (§9.2).

**Che cosa è astratto.** Firme e cifratura non ci sono: ognuno può firmare solo con le chiavi che ha. L'identificativo di un evento è il suo numero d'ordine. Di ogni evento si tiene direttamente il passato causale, cioè quello che il protocollo ricava da `prev`, `auth`, `deps` e `refs`. "Citare un hash che non esiste" è un segno sull'evento: resta in attesa per sempre. Gli importi valgono tutti 1.

**L'ordine degli hash.** Serve solo allo spareggio tra decisioni concorrenti. Il modello non calcola hash: per ogni nuovo anello prova tutte le posizioni possibili rispetto agli anelli che non conosce. Così copre tutti gli ordini che degli hash veri potrebbero avere, e solo quelli.

**Chi fa che cosa.**

- Un telefono onesto firma guardando una di queste viste: ciò che sapeva già, tutto ciò che esiste di completo, oppure ciò che sapeva più un altro evento con tutto il suo passato. È così che il modello rende "gli eventi arrivano in qualunque ordine": conta che cosa un telefono ha visto quando firma. Cita sempre tutto ciò che vede e indica come `auth` la testa del registro che vede.
- Il proprietario onesto firma ingressi e rimozioni dal menu della configurazione. La regola del client sulle lacune (niente decisioni con una lacuna del registro; se la lacuna è di un membro, solo la rimozione di quel membro) è scritta nei suoi passi, ma lì non scatta: le viste oneste contengono solo eventi completi, come se l'evento in attesa non gli fosse ancora arrivato. Così si esplorano più storie, non meno. La regola lavora davvero nello sguardo in avanti di P4 e P5 (sezione 6), che parte dalla vista completa.
- I membri onesti scrivono spese e pagamenti, confermano i pagamenti che ricevono, annullano quelli che li riguardano, escono (Leave), accettano voci in sospeso scritte davvero da una persona onesta.
- Il **membro malevolo** ha i propri telefoni e le proprie 24 parole. Per ogni evento sceglie tipo, contenuto, punto del registro, passato che dichiara di conoscere, e se citare un hash inesistente. Il passato dichiarato è il minimo indispensabile, oppure tutto, oppure il minimo più un altro evento con il suo passato (nelle configurazioni più strette solo il minimo o tutto: costante `AdvPast`). Può bloccare un proprio telefono con la frontiera che vuole.
- Il **ladro** ha la chiave di un telefono rubato, non le 24 parole. Firma come il membro malevolo. Se il telefono è del proprietario può scrivere anche decisioni del registro.
- La **vittima** blocca il telefono rubato con la frontiera giusta oppure con "non accetto nulla". Il proprietario può poi riprendere i propri anelli (AcceptControl) e annullare quelli del ladro (Annul).

**Gli scenari.** I file `S…tla` fissano il menu di decisioni e di coppie di posti; i file `.cfg` fissano i limiti (numero di eventi, di atti dell'avversario, di blocchi), chi è malevolo, quale telefono può essere rubato, quali telefoni agiscono e quali proprietà controllare. Le persone sono sempre tre con due telefoni a testa, ma per tenere i tempi ragionevoli in ogni configurazione ne agiscono solo alcuni (costante `ActiveDevs`); tutti e sei insieme agiscono in `S1_onesti.sei_telefoni`. Le prime righe di ogni `.cfg` dicono che cosa ci si aspetta.

## 6. Come sono scritte le proprietà

Le proprietà sono controllate sulla vista completa (tutti gli eventi e tutti i blocchi) di ogni stato raggiunto, più alcuni controlli sul singolo passo.

**P1, convergenza.** Nel modello due telefoni con gli stessi eventi hanno lo stesso stato per costruzione, quindi qui non c'è nulla da "trovare". TLC controlla però che la funzione sia ben definita: un utente occupa al più un posto, le permanenze di una persona non si accavallano, ogni anello del registro efficace conosce quelli che lo precedono, lo spareggio ha sempre un solo vincitore. La parte che riguarda l'implementazione vera è il confronto della sezione 7: gli stessi eventi, dati a `evaluate.ts` in tre ordini diversi, danno lo stesso stato.

**P2, i conti.** Che la somma dei saldi sia zero nel modello è vero per costruzione (ogni voce toglie a uno ciò che dà a un altro, e gli importi valgono 1): il controllo c'è ma dice poco, e arrotondamenti e divisioni non sono modellati. La parte che conta è "nessuno perde soldi per atti firmati da altri", scritta così: un pagamento conta solo se chi lo riceve ha acconsentito, registrandolo lui stesso o confermandolo, e quel consenso viene da una persona che ha occupato il posto dal pagamento in poi e non da un ladro già bloccato (`Consent`); un pagamento si annulla solo per mano di una delle due persone del pagamento, dove per un posto allora vuoto vale il primo titolare arrivato dopo (`VoidRight`); un atto di un membro malevolo ancora al suo posto non cambia la sorte di un pagamento di cui non è parte, né di spese già scritte. Quest'ultimo è un controllo sul passo; nei file `.cfg` la sua sigla è `M3`, che sta per "membro terzo" e non va confusa con la regola M3 del protocollo sui posti senza persona. Non scatta quando l'atto rilascia voci in sospeso, facendo da testimone o con un Accept: lì il cambiamento dei conti è il meccanismo voluto dal protocollo (K3). Per le spese il protocollo stabilisce che qualunque membro può scriverle, modificarle e annullarle (§9.2): che un membro possa addebitare una spesa a un altro è la regola, non una violazione. Allo stesso modo chi ha ricevuto un pagamento può sempre annullarlo, perché è una delle due parti. Il blocco del proprio telefono da parte di un membro ancora al suo posto non è controllato: ritira ciò che quel telefono ha scritto, conferme comprese, ed è il limite dichiarato della sezione 3 (lì il controllo riguarda l'ex membro).

**P3, rimossi e bloccati.** Tre controlli. Sul passo: un evento firmato da chi non ha più un posto, o da un telefono già bloccato, non cambia spese valide, pagamenti contati e annullamenti. Sullo stato: dopo il blocco fatto dalla vittima, nulla di ciò che ha firmato il ladro ha effetto (`ThiefNeutral`). Sul blocco: un ex membro che blocca il proprio telefono non cambia i conti (cade per il limite dichiarato, sezione 3). La forma stretta, sigla P3s, dice che una voce firmata da chi era già rimosso non vale mai, e cade per il testimone (sezione 3).

**LV, Leave.** L'uscita chiude solo da quel momento: nel passo in cui un membro onesto esce, nessuna voce già scritta cambia sorte.

**P4, rimozione.** In ogni stato raggiunto si guarda avanti: dopo che la vittima ha bloccato il telefono rubato con la frontiera giusta, il proprietario riesce a rimuovere ciascuno degli altri utenti seguendo le regole del client? Se una lacuna è di un membro, lo rimuove per primo: è qui che viene esercitata la regola nuova.

**P5, gruppo non bloccato.** Stesso sguardo in avanti: dopo i rimedi, il proprietario può ancora prendere una decisione che ha effetto, e ogni membro onesto può ancora scrivere una spesa che vale.

P4 e P5 sono quindi scritte come "da qui un rimedio esiste", non come proprietà temporali con ipotesi di equità sulla rete.

## 7. Quanto fidarsi del modello

Un modello può essere sbagliato quanto un programma. Tre controlli incrociati dicono quanto questo è vicino al simulatore e se i suoi controlli funzionano.

**Confronto con il simulatore** (`scenari/conformita.test.ts`). TLC stampa un campione di stati del modello, ognuno con i suoi eventi e lo stato che il modello ne ricava. Ogni stato viene ricostruito nel simulatore con gli stessi `prev`, `auth` e `deps` e con hash veri nello stesso ordine scelto dal modello, valutato con `evaluate.ts` in tre ordini di arrivo e confrontato su tredici aspetti: registro efficace, titolari dei posti, membri attuali, eventi in attesa, eventi scartati, lacuna del registro, autori di lacune, uscite efficaci, voci in sospeso, spese valide, pagamenti contati, annullamenti, saldi. Esito: nessuna differenza su 44.530 stati presi dai sette scenari principali, e nemmeno su un secondo campione indipendente di 41.041 stati. Nel repository restano i campioni piccoli (`tracce/`, 1.784 stati), che il test rilegge a ogni esecuzione. I campioni sono estratti a caso: chi rilancia `campiona.sh` ne ottiene altri, in numero simile.

**Controprova** (`controprova.sh`). Si toglie apposta una regola dal modello e si guarda se TLC se ne accorge. Cinque regole tolte, cinque violazioni trovate: pagamento che conta senza conferma, voci di un rimosso non più sospese, voci di un telefono bloccato non più sospese, uscita che chiude tutta la permanenza, annullamento concesso a chi subentra su un posto. La sesta controprova è la configurazione `S8_senza_regola_nuova` della sezione 2.

**Riduzione** (`verifica_riduzione.sh`). Per risparmiare tempo, tra due firme oneste consecutive che non si conoscono il modello esplora un solo ordine. Lo script visita tutti gli stati con e senza questa scorciatoia su quattro casi piccoli e controlla che gli insiemi di stati coincidano. Coincidono: 3.484, 15.823, 92.368 e 9.638 stati nei quattro casi (contati senza badare al numero d'ordine degli eventi), gli stessi con e senza scorciatoia.

Due cose vanno dette con franchezza. Primo: questi controlli incrociati hanno trovato due errori **nel modello** (non nel protocollo), tutti e due corretti prima della serie di risultati riportata qui: una prima versione della scorciatoia tagliava troppo, e una prima rappresentazione dell'ordine degli hash non copriva tutti gli ordini possibili. Secondo: il confronto con il simulatore riguarda la funzione di stato; il comportamento dei client onesti (che cosa firmano e quando) è preso dal testo del protocollo.

TLC riconosce gli stati già visti con un'impronta a 64 bit: c'è quindi una probabilità, molto piccola, che due stati diversi siano stati confusi e che uno dei due non sia stato controllato. La stima più alta stampata da TLC è 1,8·10⁻⁶, meno di due su un milione, in `S3_ladro_membro.sette`; in `S6_lacune` è 9,0·10⁻⁷ e nelle altre è sotto una su dieci milioni. In cinque configurazioni (`S1_onesti`, `S1_onesti.sei_telefoni`, `S5_posti_vuoti`, `S5_posti_vuoti.sette`, `S6_lacune.sette`) la confusione è esclusa del tutto: gli stati generati e quelli distinti sono lo stesso numero, e uno stato confuso con un altro sarebbe stato contato come già visto.

## 8. Che cosa non è coperto

Il modello copre il nucleo chiesto. Restano fuori, e quindi su questi punti i risultati non dicono nulla:

- gruppi più grandi di tre persone e storie più lunghe di 6–8 eventi; più di un telefono rubato per storia; più di un blocco per storia; blocchi senza frontiera; furto delle 24 parole;
- un proprietario malevolo: nel modello Anna è sempre onesta, e l'unico modo di agire a suo nome è rubarle un telefono;
- più avversari insieme: in ogni storia c'è un solo membro malevolo oppure un solo telefono rubato (fa eccezione `S5_posti_vuoti`, con Bruno e Carla malevoli uno dopo l'altro sullo stesso posto). Due complici che si fanno da testimoni a vicenda, per esempio, non sono esplorati;
- Rebind, vice e passaggio di proprietà; tipi e versioni ammessi (SetAllowedTypes, E9); Join e limite delle 16 teste; fork della catena `prev` e numeri di sequenza;
- modifica ed eliminazione delle spese, messaggi, pagamenti logici e collegamenti "stesso di"; Accept "fino a" e Accept firmato dalla radice; impronte dei posti false (rendono solo la voce non applicabile);
- una persona onesta che accetta con un Accept una voce scritta dall'avversario: è una decisione esplicita di una persona, e nel modello gli onesti accettano solo voci scritte davvero da onesti;
- importi veri, divisioni, arrotondamenti, valute;
- tutto il trasporto: relay, buste, cifratura, checkpoint, liste d'accesso, recupero, backup, custodia delle chiavi. Gli unici punti toccati, fuori dal modello, sono i due test "in rete" della sezione 1;
- viste oneste più varie delle tre descritte nella sezione 5 (per esempio un telefono che ha ricevuto due storie indipendenti ma non tutto), e passati dichiarati dall'avversario più vari di quelli elencati lì;
- le proprietà "per sempre" sono verificate come esistenza di un rimedio a partire da ogni stato raggiunto, non come proprietà temporali;
- è stato usato solo TLC, non Apalache.

Dentro i limiti di ogni configurazione il menu è ridotto (per esempio due coppie di posti per spese e pagamenti): è scritto nei file `.cfg` e `S…tla`.

## 9. Come rifare tutto

Servono Java (11 o successivo) e `tla2tools.jar`, da scaricare da <https://github.com/tlaplus/tlaplus/releases> e mettere in questa cartella (oppure indicarne il percorso nella variabile `TLA_JAR`). Per gli scenari serve Node con le dipendenze del simulatore (`cd simulator && npm ci`).

```sh
cd formal
./serie.sh                                     # tutte le configurazioni, con l'esito confrontato con quello atteso
./esegui.sh S1_onesti                          # una configurazione sola; senza argomenti elenca quelle disponibili
./esegui.sh S4_ladro_proprietario > uscita.txt # una configurazione che trova una violazione...
python3 leggi_traccia.py uscita.txt            # ...e la sua traccia in forma breve
./controprova.sh                               # i controlli si accorgono di una regola tolta?
./verifica_riduzione.sh                        # la scorciatoia perde stati?
./campiona.sh                                  # rigenera i campioni di tracce/ per il confronto con il simulatore

cd ../simulator
npx vitest run --config ../formal/scenari/vitest.config.mjs   # confronto con il simulatore e scenari
```

Per avere la traccia più corta di una violazione conviene un solo processore: `TLC_WORKERS=1 ./esegui.sh …`. Per ripetere il confronto su decine di migliaia di stati: `./campiona.sh 25 /tmp/tanti`, poi dalla cartella `simulator` lo stesso comando Vitest preceduto da `TRACCE=/tmp/tanti`.

La serie completa richiede circa un'ora e venti minuti su 4 processori. Il limite di memoria per TLC è 6 GB e si cambia con la variabile `TLC_HEAP`.

Strumenti usati per i risultati riportati: TLC 2026.12.03 (rev. 5073dc5), OpenJDK 21, Node 22, Vitest 3.2.

## 10. I file

| File | Che cos'è |
|---|---|
| `SaggiaDivisione.tla` | Il modello: funzione di stato, mosse, proprietà |
| `S1_onesti.tla` … `S7_terzo_e_posto_vuoto.tla` | I sette scenari (menu di decisioni e di coppie di posti) |
| `S8_senza_regola_nuova.tla` | La controprova della regola nuova sulle lacune dei membri |
| `*.cfg` | Le configurazioni: limiti, chi è malevolo, che cosa controllare, esito atteso |
| `esegui.sh` | Lancia TLC su una configurazione |
| `serie.sh` | Lancia tutte le configurazioni e confronta ogni esito con quello atteso |
| `leggi_traccia.py` | Stampa in forma breve il controesempio trovato da TLC |
| `controesempi/` | Le tracce più corte delle sei configurazioni che trovano una violazione, in forma breve |
| `controprova.sh` | Toglie una regola alla volta e verifica che i controlli se ne accorgano |
| `verifica_riduzione.sh`, `verifica_riduzione.py` | Verificano che la scorciatoia non perda stati |
| `campiona.sh`, `tracce/` | Campioni di stati del modello per il confronto con il simulatore |
| `scenari/conformita.test.ts`, `scenari/tla.ts` | Il confronto tra modello e `evaluate.ts` |
| `scenari/lacuna-registro-permanente.test.ts` | Lo scenario del difetto nuovo |
| `scenari/limiti-dichiarati.test.ts` | Gli scenari dei tre comportamenti già dichiarati |
| `scenari/vitest.config.mjs` | Fa girare gli scenari con il Vitest del simulatore, senza toccarlo |
| `correzione-proposta.patch` | La correzione proposta per `evaluate.ts` (non applicata) |
