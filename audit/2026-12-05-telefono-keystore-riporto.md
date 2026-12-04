# Audit del telefono: `client.ts`, `keystore.ts`, `riporto.ts` (2026-12-05)

Audit di sola lettura. Codice di riferimento: ramo `claude/project-thread-8mfg53` al commit `4e8231b` (contiene la PR 11). Regole: `docs/PROTOCOL.md` v0.7 e `docs/REGOLE_CONSOLIDATE.md`. Skill Trail of Bits seguite: audit-context-building, spec-to-code-compliance, sharp-edges, fp-check. Nessun file del simulatore è stato modificato: i test di prova sono stati eseguiti in un file temporaneo (`simulator/test/zz-audit-telefono.test.ts`), poi cancellato. Il codice dei test è riportato qui sotto, rilievo per rilievo.

---

## Riassunto in parole semplici

Ho trovato **7 problemi nuovi**: **1 di gravità alta, 2 media, 4 bassa**. Tutti e 7 sono **confermati da un test** che li riproduce sul simulatore.

| N. | Gravità | Cosa succede | Conseguenza concreta |
|---|---|---|---|
| TEL-01 | **Alta** | Un altro membro di un gruppo può infilare nel telefono di una persona un finto "documento d'identità". Il telefono lo conserva e lo passa anche agli altri telefoni. Da quel momento, ogni volta che la persona chiede di entrare in un gruppo nuovo, il server rifiuta la richiesta, perché nel pacchetto c'è quel documento falso. Rifare il telefono con le 24 parole non basta: gli altri membri gli rimandano il documento falso. Lo stesso blocco capita, senza alcuna cattiveria, se un'app più nuova della stessa persona scrive un tipo di dato d'identità che il server non conosce. | **Accesso negato**: la persona non riesce più a entrare in nessun gruppo nuovo, in modo permanente. I gruppi in cui è già dentro continuano a funzionare. |
| TEL-02 | **Media** | Quando il proprietario di un gruppo perde tutto, un membro crea un gruppo nuovo e "riporta" i debiti. Se un membro non è ancora entrato nel gruppo nuovo, il riporto si ferma a metà con un errore, ma i debiti scritti fino a quel punto restano. Quando lo si rilancia, quei debiti vengono scritti una seconda volta. | **Soldi spostati**: nel gruppo nuovo un debito risulta doppio (nel test Bruno deve 20 invece di 10). Il controllo incrociato lo segnala, ma qualcuno deve accorgersene e correggere a mano. |
| TEL-03 | **Media** | Alcune firme non passano dal "guardiano" del telefono che tiene il conto delle firme: il riporto dei debiti, e gli eventi tecnici ("Join") che il telefono firma prima di un gesto fatto con le 24 parole in un gruppo con molta attività. Al riavvio il guardiano vede più firme di quante ne aveva contate e crede che il telefono sia stato ripristinato da un backup vecchio. | **Gruppo bloccato per quel telefono**: smette di firmare nel gruppo e va riarruolato con le 24 parole. Nel caso del riporto è proprio il telefono di chi ha appena creato il gruppo nuovo. |
| TEL-04 | Bassa | La "seconda difesa" contro i backup vecchi deve confrontare il telefono con l'ultimo riepilogo che il telefono stesso ha lasciato sul server. Se in quel momento il server risponde ma rifiuta l'accesso, il confronto non avviene, ma il telefono lo considera fatto e firma. | **Conti diversi tra telefoni, per poco**: nasce un "fork", cioè due versioni della storia di quel telefono. Tutti lo vedono e lo gestiscono allo stesso modo, ma il telefono va riarruolato. Serve una combinazione rara: backup e contatore ripristinati insieme, più accesso negato proprio in quel momento. |
| TEL-05 | Bassa | Il proprietario rimuove un membro e, prima di confermare la nuova lista d'accesso, ammette un membro nuovo. L'ammissione parte, ma la lista sul server non viene aggiornata, e la funzione non lo dice. | **Nuovo membro bloccato fuori** dal server finché il proprietario non conferma la rimozione. |
| TEL-06 | Bassa | Chi chiede di entrare in un gruppo con più server riceve come risposta solo quella dell'ultimo server. Se il primo server accetta e l'ultimo ha perso i dati, il telefono dice "rifiutata". | Messaggio sbagliato: chi chiede crede di essere stato respinto, mentre il proprietario vede la richiesta. Nessun effetto sui conti. |
| TEL-07 | Bassa | Il guardiano delle firme controlla solo i backup e lo stato "non firmare". Non controlla se il telefono è davvero membro del gruppo, né se deve prima aggiornarsi. | Un telefono che non è (ancora) membro firma un evento. Gli altri lo scartano tutti allo stesso modo, quindi i conti non cambiano. |

Ho controllato anche 7 sospetti che si sono rivelati **falsi positivi** (sezione 6), 3 dei quali verificati con un test. Ho escluso i problemi già scritti nelle review del 2026-12-04 e in `audit/audit-context.md`, e cito l'originale quando un rilievo ne è una variante nuova (sezione 7).

---

## 1. Perimetro e metodo

| File | Righe | Ruolo |
|---|---|---|
| `simulator/src/sim/client.ts` | 634 | Il telefono visto dalla rete: buste, riepiloghi (checkpoint), caselle, liste d'accesso, inviti, manifest, recupero |
| `simulator/src/sim/keystore.ts` | 114 | Il processo che firma (I9): contatore nel keystore, tabella di avvio, seconda difesa |
| `simulator/src/sim/riporto.ts` | 91 | Proprietario perso (§13.2): riporto dei saldi in un gruppo nuovo e controllo incrociato |

Dipendenze lette per seguire i flussi: `sim/world.ts` (`Replica.add`, `User.rootSign`, `Device.sign`), `sim/relay.ts` (`depositIdentity`, `requestEntry`, `postMailbox`, `publishList`), `core/copies.ts`, `core/evaluate.ts` (forma di `GroupState`, `evalIdentity`, schema delle spese), `test/rete.ts`.

Come ho tradotto la "porta 3" di fp-check (impatto reale), come nelle review precedenti: soldi persi o spostati, gruppo bloccato in modo permanente, conti diversi tra repliche oneste, accesso indebito o negato. Gravità: Alta / Media / Bassa corrispondono a High / Medium / Low della tabella di sharp-edges.

Suite completa del ramo: 24 file e 303 test, tutti verdi (eseguita insieme al file temporaneo: 25 file, 317 test, tutti verdi). I test temporanei girano con `npx vitest run test/zz-audit-telefono.test.ts`: 14 test, tutti passati (7 confermano i rilievi, 3 i falsi positivi, 4 sono controlli o varianti).

---

## 2. Schede per funzione (audit-context-building)

Formato di ogni scheda: **Scopo**, **Ingressi e assunzioni** (con il livello di fiducia e la riga che stabilisce l'assunzione, oppure `nothing found`), **Uscite ed effetti**, **Blocchi**, **Dipendenze**, **Domande aperte**.

### 2.1 `keystore.ts`

#### Tipi `Startup`, `CrashPoint`, `Crash`, `DbSnapshot` (L11-L15)
- **Scopo:** descrivono gli esiti della tabella di avvio, i due punti di spegnimento simulati e cosa fa parte del database.
- **Assunzioni:** il database contiene `store`, `last`, `groups`, `closed`, `posted`, `pending` (L15). Non trovo nessuna riga che stabilisca dove vivono `cursors`, `cpCounter`, `manifestCounter`, `noSign`, `avail`, `helped`, `undecided`: `nothing found`.
- **Domande aperte:** in un telefono vero il cursore di lettura del relay starebbe nel database e tornerebbe indietro con un ripristino; nel simulatore resta in memoria. Questo rende la seconda difesa un po' più debole nel simulatore che nella realtà (vedi FP-1).

#### `SigningApp.constructor(phone)` (L28)
- **Scopo:** collega il processo che firma al telefono (`phone.gate`).
- **Ingressi:** `phone` (fidato).
- **Effetti:** sovrascrive `phone.gate` senza controllare se ce n'era già uno.
- **Assunzioni:** "un solo processo firma" (I9): `nothing found` che impedisca un secondo `SigningApp` sullo stesso `Phone` (sharp edge SE-08).

#### `get d()` (L29)
- **Scopo:** scorciatoia per `phone.d`. Nessun effetto.

#### `snapshot()` (L32)
- **Scopo:** copia del database (per simulare un backup di sistema).
- **Uscite:** `DbSnapshot` con copie superficiali di mappe e insiemi. Gli `Ev` sono condivisi per riferimento (non vengono mai mutati: `nothing found` di mutazioni in `Replica`).

#### `restore(s)` (L33-L37)
- **Scopo:** ripristino del database da un backup.
- **Effetti:** sostituisce `store`, `last`, `groups`, `closed`, `posted`, `pending` e svuota `status` (L36), quindi `canSign` resta falso fino a `restart()`.
- **Assunzioni:** il keystore (`counters`) non torna indietro. Lo dice il commento a L4. Il test della seconda difesa (`trasporto-crash.test.ts:94-109`) lo fa tornare indietro a mano.
- **Domande aperte:** `phone.noSign`, `toCompare`, `cpCounter` e `manifestCounter` non vengono toccati. Per i contatori vedi RTC-40 (già noto). Per `noSign` vedi FP-1.

#### `dbSeq(g)` (L39-L45)
- **Scopo:** l'ultimo numero (`seq`) firmato da questo dispositivo che il database conosce.
- **Ingressi:** `g` (fidato). Legge `d.store` (dati semi-fidati: possono contenere copie arrivate dalla rete).
- **Uscite:** `undefined` se il gruppo non è in `groups`, altrimenti il massimo `seq` dei soli eventi davvero propri: id giusto e firma propria (L43, come chiede I9).
- **Domande aperte:** legge `store` e non `undecided`. È una questione già aperta in `audit-context.md`, quindi esclusa.

#### `enter(g, crashBeforeDb)` (L48-L53)
- **Scopo:** ingresso in un gruppo o creazione: prima il contatore a -1 nel keystore, poi il gruppo nel database.
- **Effetti:** `counters.set(g,-1)` solo se il contatore manca (L49); `groups.add`; `status = 'pubblica'`.
- **Assunzioni:** chi crea o entra in un gruppo chiama `enter` **prima** di scrivere nel database: `nothing found`. `Device.createGroup` (`world.ts:155-160`) e `admit`/`requestEntry` non lo chiamano, e i test lo chiamano dopo `createGroup` (vedi FP-4 e SE-05).
- **Domande aperte:** `enter` su un gruppo per cui `startup` aveva deciso 'non firmare' rimette `status='pubblica'`. Resta protetto solo perché anche `phone.noSign` contiene il gruppo (L70, L81).

#### `startup(g)` (L56-L72)
- **Scopo:** la tabella di avvio di I9.
- **Blocchi:**
  - contatore mancante: 'niente' se manca anche il gruppo, altrimenti 'non firmare' (L59);
  - gruppo assente dal database: 'riprendi ingresso' se il contatore è -1, altrimenti 'non firmare' (L60);
  - database uguale al contatore: 'pubblica' (L61);
  - database avanti esattamente della transazione aperta: 'completa il passo 2' (L63);
  - tutto il resto: 'non firmare' (L64).
- **Effetti:** `toCompare.add(g)` sempre (L65); 'completa il passo 2' aggiorna il contatore e pubblica (L66); 'pubblica' pubblica (L69); 'non firmare' aggiunge `phone.noSign` e un avviso (L70).
- **Assunzioni:** ogni firma propria nel database è passata da `sign` e quindi dal contatore: `nothing found` che lo garantisca (TEL-03).

#### `restart()` (L74-L79)
- **Scopo:** riavvio: rifà `startup` per ogni gruppo noto al database o al keystore.

#### `canSign(g)` (L81)
- **Scopo:** si firma solo con status 'pubblica' e senza `noSign`.
- **Domande aperte:** ha lo stesso nome di `Phone.canSign` (`client.ts:575`) ma un significato diverso: non guarda membri né `toUpdate` (TEL-07).

#### `sign(g, make, crash)` (L84-L98)
- **Scopo:** una firma nei tre passi.
- **Blocchi:**
  - seconda difesa: alla prima firma dopo l'avvio, se `relaysOf(g)` non è vuoto, `phone.pull(g)` e poi `toCompare.delete(g)`, comunque sia andato il confronto (L86, TEL-04);
  - `canSign` (L87);
  - `before`/`after` letti da `d.last.get(g)` (L88, L90);
  - passo 1: `make()` (L89) e transazione aperta `pending` (L91);
  - passo 2: contatore (L93), solo se `after > before`;
  - passo 3: `push` (L96).
- **Assunzioni:** `make` firma **solo** nel gruppo `g` e solo eventi che aggiornano `d.last`: `nothing found` (SE-02). `make` non lancia eccezioni dopo aver firmato qualcosa: `nothing found` (variante di TEL-02).

#### `signTogether(g, makes, inFila)` (L105-L113)
- **Scopo:** due firme nello stesso istante. In fila (onesto) oppure in parallelo (client guasto, per creare un fork).
- **Effetti con `inFila=false`:** salta `canSign` e la seconda difesa, e scrive nel contatore il `seq` del fork (L110). È voluto (commento L100-L104, test T33): FP-2.

### 2.2 `riporto.ts`

#### `debtsOf(balances)` (L11-L26)
- **Scopo:** dai saldi per posto ai debiti "chi deve quanto a chi", in ordine deterministico: valute e posti in ordine alfabetico, accoppiamento avido.
- **Ingressi:** `balances` da `GroupState` (fidato, calcolato da `evaluate`; oggetti senza prototipo, `evaluate.ts:1037-1040`).
- **Assunzioni:** in ogni valuta i saldi sommano a zero. Lo garantisce la costruzione dei saldi: spesa con pagante `+totale` e quote `-somma = -totale` (`evaluate.ts:833`); pagamento con `+importo` e `-importo` (`evaluate.ts:1023`). Se non fosse così, il resto verrebbe ignorato in silenzio.
- **Uscite:** `Debt[]`.

#### `matchSeats(oldSt, newSt, byHand)` (L29-L38)
- **Scopo:** abbinare i vecchi posti ai nuovi: per titolare (`userId`), più quelli indicati a mano, che vincono.
- **Assunzioni:** i valori di `byHand` sono posti esistenti nel gruppo nuovo: `nothing found`. Se non lo sono, `seatsCheck` scarta la spesa e il controllo incrociato segnala il riporto mancante.
- **Uscite:** `map` (senza prototipo, L30) e `unmatched`, che comprende i posti il cui titolare non è (ancora) nel gruppo nuovo.

#### `carryOver(on, newG, oldG, oldSt, map, maxAmount)` (L41-L57)
- **Scopo:** una spesa di riporto per ogni debito, divisa in più spese se supera `maxAmount`.
- **Blocchi:** per ogni debito cerca pagante e debitore in `map`; se ne manca uno **lancia un'eccezione a metà ciclo** (L45), quando i debiti precedenti sono già stati firmati; poi firma con `on.sign` (L50), che è `Device.sign` diretto e **non passa dal processo che firma**.
- **Assunzioni:** `map` copre tutti i posti con saldo diverso da zero: verificato solo mentre si firma (L45). `maxAmount > 0`: `nothing found` (FP-3).
- **Effetti:** eventi firmati e salvati nel database di `on`; li pubblica la prossima sincronizzazione. In caso di eccezione la lista di quelli già firmati non viene restituita.

#### `checkCarry(oldG, oldSt, newSt, newEvents, map)` (L66-L91)
- **Scopo:** il controllo incrociato di §13.2, fatto da ciascuno con il **proprio** abbinamento.
- **Blocchi:** considera solo le spese correnti, non cancellate, con `carry.groupId === oldG` (L71-L74); richiede pagante uguale a `map[creditore]`, una sola quota verso `map[debitore]` e importo pari al totale (L76-L77); somma per vecchio posto e confronta con i saldi del gruppo vecchio (L83-L89).
- **Domande aperte:** a L84 `oldSt.balances[cur] ?? {}` è RTC-33, già noto. Nessuno chiama `checkCarry` in automatico durante la sincronizzazione: §13.2 dice "in automatico" (vedi la tabella di conformità).

### 2.3 `client.ts`

#### `Net` (L10-L24): `addRelay` (L16-L21), `get` (L22), `nonce` (L23)
- **Scopo:** la rete finta. `get` restituisce `undefined` per un relay irraggiungibile. È fidata (è un'infrastruttura di test).

#### `signerDevice(e)` (L26)
- **Scopo:** il dispositivo firmatario, o `undefined` per una firma della radice. Ingresso semi-fidato: richiede `e.h.signer` già controllato con `shaped`.

#### `findCreateGroup(store, g)` (L29-L37)
- **Scopo:** trovare l'atto di nascita del gruppo.
- **Assunzioni:** non ricalcola `eventIdOf(e.h)` né verifica l'`AddDevice` del firmatario (L33): è la stessa famiglia di P-07 (copie con id sbagliato in `store`). Non lo riporto di nuovo.

#### `identityUsers(st)` (L43-L45)
- **Scopo:** di chi serve la catena d'identità: il proprietario, chiunque abbia occupato un posto e i titolari attuali.

#### `checkpointBody(store, g, st)` (L48-L86)
- **Scopo:** il riepilogo S5.
- **Blocchi:** teste per autore tra gli eventi valutati (L52-L68); fino a 64 testi mancanti più `noErasableFrom` (L69-L71); radici fino a 128 (L73-L74); riepilogo delle catene d'identità (L75-L78); taglio a 64 KB (L80-L84, P-09 già noto).
- **Assunzioni:** il riepilogo d'identità conta **tutti** gli eventi d'identità presenti in `store`, anche quelli non autentici (L76): `nothing found` di un filtro (parte di TEL-01).
- **Domande aperte:** il commento a L64-L66 parla ancora di "8" testi mancanti e del "nono", mentre il codice e S5 dicono 64. È solo documentazione: nessuna gravità.

#### `causalOrder(evs)` (L89-L108)
- **Scopo:** ordinamento topologico deterministico, con gli eventi non ordinabili in coda.

#### `rootSummary(store, g, st)` (L112-L115)
- **Scopo:** numero e hash degli eventi della radice valutati.

#### `covers(body, e, store, myRoots)` (L121-L133)
- **Scopo:** dire se un riepilogo copre un evento (S5): testo mancante, soglia oltre il sessantacinquesimo, catena `prev` a partire dalle teste.

#### Campi di `Phone` (L139-L165)
- **Assunzioni:** `noSign` è solo in memoria (L151) e `gate` è pubblico e opzionale (L157). Nessuna riga dice che lo stato "non firmare" sopravvive al riavvio del processo: `nothing found` (FP-1).

#### `signed(g, make)` (L158-L162)
- **Scopo:** firma passando dal cancello, se c'è; altrimenti rispetta `noSign`. **Unico chiamante:** `admit` (L570).

#### `constructor`, `me`, `user`, `st`, `ident`, `sess`, `alert` (L166-L172)
- **Scopo:** accessori. `ident()` ricalcola il livello 1 dallo `store` a ogni chiamata. `alert` non ripete un avviso già presente.

#### `relaysOf(g)` (L174-L178)
- **Scopo:** relay del registro più gli indizi (inviti, manifest), **tolti solo quelli irraggiungibili**. Un relay che nega l'accesso resta nell'elenco (rilevante per TEL-04).

#### `recipients(g)` (L180-L185)
- **Scopo:** i wrap, cioè tutti i dispositivi attivi dei membri attuali secondo il **mio** registro (S1, S3).

#### `envelope(...)` (L186-L188), `outbox(g)` (L190-L194), `outboxHas(e)` (L196)
- **Scopo:** busta con scadenza predefinita di 90 giorni (S2); eventi da pubblicare (miei o della mia radice, più il CreateGroup).

#### `syncIdentity(g)` (L199-L213)
- **Scopo:** depositare sul relay le catene che il relay non ha (blocchi per primi, L207) e importare quelle che mancano.
- **Effetti:** prova a depositare **ogni** evento d'identità di `store`, compresi quelli non autentici; il relay li rifiuta uno per uno senza conseguenze (L210).

#### `incoming(e)` (L215-L224)
- **Scopo:** ingresso di ogni evento dalla rete (registro delle buste, casella, identità).
- **Blocchi:** seconda difesa I9 su un evento autentico con la mia firma che il database non ha (L218-L221); poi `d.add(e)` **senza altri filtri** (L223).
- **Assunzioni:** `Replica.add` scarta ciò che non va conservato. In realtà conserva la prima copia di qualunque oggetto con la forma di un evento, anche con firma sbagliata (`world.ts:26-27`, `copies.ts:22`): parte di TEL-01.

#### `push(g)` (L227-L243)
- **Scopo:** pubblicare l'outbox, ripubblicare prima della scadenza, più buste oltre 64 destinatari.

#### `pull(g)` (L245-L294)
- **Scopo:** leggere registro, casella e riepiloghi; seconda difesa sul **proprio** riepilogo (L269-L273); chiudere e riaprire l'outbox (L282-L293).
- **Blocchi:** con accesso negato (L250-L257) svuota solo la casella e passa oltre: **non legge alcun riepilogo**.
- **Uscite:** nessuna. Chi chiama non sa se il confronto della seconda difesa è avvenuto (TEL-04).

#### `validCps(g)` (L296)
- **Scopo:** i riepiloghi altrui non scaduti.

#### `publishCheckpoint(g)` (L299-L327)
- **Scopo:** pubblicare il proprio riepilogo a ogni connessione, con un solo contatore per tutti i relay (S5) e la richiesta di storico se manca il registro (S7).
- **Effetti:** dopo che la seconda difesa è scattata, ripubblica un riepilogo con la testa del database vecchio, che sostituisce la prova sul relay (FP-1).

#### `delivery(g, id)` (L330-L349)
- **Scopo:** gli stati di consegna di S6.

#### `help(g)` (L352-L404)
- **Scopo:** mandare in casella ciò che manca a un altro (S5, S7).
- **Blocchi:** risponde solo ai dispositivi attivi dei membri attuali (L371-L372); invia solo se il riepilogo è più recente dell'evento (L385); manda una sola volta oltre la soglia dei testi (L377-L378); **identità**: se il riepilogo d'identità di un altro è diverso dal mio gli manda tutti i miei eventi d'identità di quell'utente, autentici o no (L389-L394), con chiave legata al contatore, quindi di nuovo a ogni riepilogo nuovo.
- **Assunzioni:** gli eventi d'identità di `store` sono autentici: `nothing found` (TEL-01).

#### `sync(g)` (L407)
- **Scopo:** un giro completo (leggi, pubblica, riepilogo, aiuto, controllo della lista, leggi, riepilogo).

#### `historyStatus(g)` (L410-L422)
- **Scopo:** i quattro stati di S7. Lacune già note: P-04, V7-11, RTC-23.

#### `wantedUsers(st)` (L426)
- **Scopo:** la lista ricavata dal registro: i titolari dei posti.

#### `publishList(g, o)` (L428-L447)
- **Scopo:** pubblicare la lista d'accesso; non toglie utenti senza `confirmRemovals` (L435).
- **Uscite:** `{ok, why}`. `admit` la ignora (TEL-05).
- **Domande aperte:** la firma passa da `signRaw` senza cancello (RTC-16, già noto).

#### `farewell(g, r, leaving)` (L454-L481)
- **Scopo:** l'avviso di rimozione. Lacune già note: P-03.

#### `listDiff(g)` (L483-L492), `migration(g, old, new)` (L494-L500)
- **Scopo:** aiuti alla decisione del proprietario (S1, S8). Nessun effetto.

#### `followInvite(inv)` (L502-L508)
- **Scopo:** usare i relay di un invito valido (firmato da un dispositivo attivo di un membro attuale e non scaduto).

#### `checkList(g)` (L510-L540)
- **Scopo:** confrontare la lista con il registro, avvisare, e far ripubblicare la lista al proprietario. Il blocco del registro con lacune (`registryGaps`) è rispettato (L518, L535).

#### `invite(g, days)` (L543-L549)
- **Scopo:** invito firmato. Controlla `noSign` ma non passa dal cancello (RTC-16, già noto).

#### `codeOf` (L552), `code` (L553)
- **Scopo:** codice breve a 40 bit con hash veloce (RTC-12 / V7, già noto).

#### `requestEntry(inv)` (L554-L565)
- **Scopo:** sala d'attesa (S8.1) su ogni relay dell'invito.
- **Blocchi:** `chain` = **tutti** gli eventi d'identità del proprio utente presenti in `store` (L556); un solo `out` sovrascritto per ogni relay raggiungibile (L557-L563).
- **Assunzioni:** la catena contiene solo eventi che il relay accetta: `nothing found`. Il relay rifiuta l'intera richiesta al primo elemento rifiutato (`relay.ts:428`) (TEL-01). Il risultato di un relay è rappresentativo di tutti: `nothing found` (TEL-06).

#### `pendingRequests(g)` (L566)
- **Scopo:** richieste in attesa, con il codice breve ricavato dal client.

#### `admit(g, req, memberId)` (L568-L573)
- **Scopo:** il proprietario ammette: legge la catena di chi chiede, firma `AddMember` passando dal cancello, pubblica la lista, pubblica gli eventi.
- **Assunzioni:** `publishList` riesce: `nothing found` (TEL-05). `req.groupId === g`: `nothing found` (è un uso scorretto dell'API; nessun chiamante lo sbaglia).

#### `canSign(g)` (L575)
- **Scopo:** la regola S8.5 (non firmare prima del proprio AddMember efficace) più E9 (`toUpdate`) più `noSign`. **Nessun percorso di firma la chiama** (TEL-07).

#### `groupKind(g)` (L579-L583)
- **Scopo:** le tre scatole di S9.

#### `writeManifest(groups)` (L584-L602)
- **Scopo:** il manifest S9 sui relay dei gruppi e su quelli dell'elenco iniziale.
- **Domande aperte:** non controlla `noSign` (stessa famiglia di RTC-16); un rifiuto del relay finisce solo in `out[rid]=false`, senza avviso (RTC-40).

#### `recoverWithWords(user, net, extra)` (L609-L621)
- **Scopo:** installazione nuova con le 24 parole: legge identità e manifest.
- **Domande aperte:** lo slot del dispositivo nuovo è quello predefinito del simulatore (`world.ts:74`, `min(n,4)`). Una collisione di slot rende "in eccesso" entrambi i telefoni (variante di RTC-36; nel simulatore è un dettaglio dell'aiutante di test, quindi non lo riporto come rilievo).

#### `readManifestsWithWords(user, net, extra)` (L624-L634)
- **Scopo:** l'unione dei manifest trovati. Ogni voce è solo un indizio (S9).

---

## 3. Conformità alle regole del telefono (spec-to-code-compliance)

Verdetti: **implementata**, **parziale**, **contraddetta**, **più forte della regola**, **assente**, **non decidibile** (non modellata nel simulatore).

### 3.1 I9: processo che firma, contatore, avvio

| Regola (PROTOCOL.md) | Codice | Verdetto | Nota |
|---|---|---|---|
| Un solo processo firma e mette in fila le firme per gruppo (L136) | `keystore.ts:84-98`, `:105-109` | implementata (nel modello a un solo thread) | Nessun blocco contro un secondo `SigningApp` sullo stesso telefono (L28): SE-08 |
| Tre passi in ordine: database, contatore, pubblicazione (L138-L140) | `keystore.ts:89-96` | implementata | |
| Tabella di avvio, quattro righe (L144-L149) | `keystore.ts:56-72` | implementata | 'completa il passo 2' copre anche i Join (`tx.from..tx.to`, L63) |
| Ingresso: prima contatore -1, poi gruppo nel database (L151) | `keystore.ts:48-53` | parziale | L'ordine vale solo se chi chiama usa `enter` prima; `createGroup` (`world.ts:155-160`) e l'ingresso non lo fanno. Se ne manca la chiamata il risultato è sicuro (FP-4) |
| Contano solo gli eventi propri autentici (L153) | `keystore.ts:43` | implementata | |
| **Tutte** le firme passano dal processo che firma (L153) | `client.ts:158-162` (solo `admit`, L570); `riporto.ts:50`; `world.ts:101` | **contraddetta** | TEL-03. Per liste, inviti e challenge c'è già RTC-16 |
| Seconda difesa: prima della prima firma dopo l'avvio, se il relay è raggiungibile, confronto con il proprio ultimo riepilogo (L155) | `keystore.ts:86`; `client.ts:269-273` | parziale | TEL-04: il confronto risulta fatto anche quando il relay nega l'accesso |
| Evento autentico con la propria firma che il database non ha: non firma (L155) | `client.ts:218-221` | implementata | |
| Un hash nel riepilogo di un altro non basta (L155) | `client.ts:269` (solo `c.device === this.me`) | implementata | |
| Da "non firma" si esce solo con le 24 parole (L155) | `client.ts:151` (nessuna riga toglie `noSign`) | implementata | Lo stato è solo in memoria; altri canali lo fanno riscattare (FP-1) |

### 3.2 S0-S9 (lato telefono)

| Regola | Codice | Verdetto | Nota |
|---|---|---|---|
| S0: il relay conserva solo `AddDevice`/`BlockDevice` validi; il client deposita prima i blocchi | `client.ts:207-210`, `:596-597`; `relay.ts:137-147` | parziale | Il client manda anche eventi d'identità che il relay deve rifiutare. In `requestEntry` (L556) un solo rifiuto blocca tutta la richiesta (`relay.ts:428`): TEL-01 |
| S1: accesso con challenge firmata | `client.ts:171` | implementata | Forma della challenge: RTC-16 |
| S1: i wrap seguono il registro, non la lista | `client.ts:180-185` | implementata | |
| S1: riepilogo senza registro cifrato per gli utenti della lista | `client.ts:308-312` | implementata | |
| S1: avviso di rimozione | `client.ts:454-481` | parziale | P-03 (già noto) |
| S1: una lista che toglie utenti solo dal dispositivo che ha firmato la rimozione o dopo una conferma | `client.ts:435` | più forte della regola | Chiede sempre la conferma, anche sul dispositivo che ha appena firmato la rimozione. Con `admit` blocca fuori il nuovo membro: TEL-05 |
| S1: controllo lista contro registro, avvisi, ripubblicazione del proprietario, relay che ha perso tutto | `client.ts:510-540` | implementata | |
| S2: reset, rilettura da zero, conteggio dei reset | `client.ts:260` | parziale | Conteggio senza finestra né avviso: C7-04 (già noto) |
| S2: scadenza predefinita 90 giorni; ripubblicazione prima della scadenza | `client.ts:186`, `:236` | implementata | `posted` dopo un reset: RTC-35 (già noto) |
| S3: wrap a tutti i dispositivi attivi; oltre 64, più buste | `client.ts:180-185`, `:237-240` | implementata | |
| S4: chiavi di firma e cifratura separate | non modellato | non decidibile | |
| S5: teste, 64 testi mancanti con `noErasableFrom`, radici fino a 128, catene d'identità, CreateGroup | `client.ts:48-86` | implementata | Il riepilogo d'identità conta anche eventi non autentici (L76): parte di TEL-01. Commento L64-L66 non aggiornato (8 invece di 64). Limite di 64 KB: P-09 |
| S5: un contatore per gruppo, uguale su tutti i relay; ripubblicazione a ogni connessione; ripresa del numero dopo un riavvio | `client.ts:303-320`, `:272` | implementata | |
| S5: riepilogo con contatore non superiore all'ultimo visto: ignorato | `client.ts:276-277` | implementata | |
| S5: regola di copertura | `client.ts:121-133` | implementata | |
| S5/S7: in casella solo ciò che manca **dopo** la disponibilità; mai senza testo; oltre la soglia una volta sola | `client.ts:380-386`, `:377-378` | implementata | |
| S5 "Identità": se a un altro manca un evento d'identità, lo si rideposita e lo si manda | `client.ts:389-394`, `:210` | parziale | Manda anche gli eventi d'identità non autentici: TEL-01 |
| S6: salvato, replicato, distribuzione; "consegnato a tutti" solo con almeno un raggiunto | `client.ts:330-349` | implementata | |
| S6: riapertura dell'outbox quando cambiano i membri | `client.ts:285-293` | implementata | Questione aperta già in `audit-context.md` |
| S7: la richiesta è il riepilogo; risponde chi riconosce il richiedente secondo il proprio registro; identità prima, poi ordine causale; prenotazione; avviso dopo 7 giorni | `client.ts:299-327`, `:352-404` | implementata | Il ritardo casuale di 0-30 s non è modellato (non decidibile) |
| S7: quattro stati dello storico | `client.ts:410-422` | parziale | P-04, V7-11, RTC-23 (già noti) |
| S8: invito con relay, testa di controllo, id, scadenza | `client.ts:543-549` | implementata | Il cancello: RTC-16 |
| S8.1: richiesta con challenge firmata dal dispositivo | `client.ts:554-565` | parziale | TEL-01 (catena non filtrata), TEL-06 (esito dell'ultimo relay) |
| S8.1: codice breve di almeno 40 bit con hash lento | `client.ts:552` | parziale | RTC-12 (già noto) |
| S8.2: il proprietario firma AddMember **e** pubblica la nuova lista | `client.ts:568-573` | parziale | La lista può non partire senza che `admit` lo dica: TEL-05 |
| S8.5: niente firme prima del proprio AddMember efficace | `client.ts:575` | parziale | La regola esiste ma nessun percorso di firma la applica: TEL-07 |
| S8: chi ha già il gruppo usa i relay di un invito solo come indizio | `client.ts:502-508` | implementata | |
| S8: "potresti essere stato spostato o rimosso" | `client.ts:246`, `:255` | più forte della regola | Avvisa subito, non dopo N giorni. Per i dispositivi in eccesso: RTC-36 |
| S9: contenuto, destinatari (dispositivi attivi più chiave di recupero), dove scriverlo | `client.ts:584-602` | implementata | Riempimento a 1 KB non modellato |
| S9: riscrivere ogni 30 giorni e con i soli gruppi attuali | nessuna riga | assente (lo deve fare chi chiama) | |
| S9: lettura per unione; tre scatole | `client.ts:624-634`, `:579-583` | implementata | |

### 3.3 §13.2 Proprietario perso

| Regola | Codice | Verdetto | Nota |
|---|---|---|---|
| Una spesa di riporto per ogni debito, più d'una oltre il limite | `riporto.ts:43-55` | implementata | Non atomica: se si ferma a metà, ripetere raddoppia i debiti già scritti (TEL-02) |
| Vecchio `groupId` e vecchi `memberId` nella parte fissa, non nella nota | `riporto.ts:52` | implementata | `carry` sta nel payload, non nella parte cancellabile |
| Abbinamento per `userId`, a mano per posti vuoti e identità cambiate | `riporto.ts:29-38` | implementata | |
| Chi controlla usa il **proprio** abbinamento e verifica posti e importi per intero, più le somme | `riporto.ts:66-91` | implementata | RTC-33 (già noto) |
| Dopo il riporto l'app smette di proporre voci nel gruppo vecchio | nessuna riga | assente (interfaccia) | |
| Se arrivano voci nel gruppo vecchio, il confronto si ripete | `riporto.ts:66-91` (funzione senza stato) | implementata | Test T17 |
| Ogni membro con il gruppo vecchio confronta **in automatico** | nessuna chiamata in `sync` | parziale / non decidibile | `checkCarry` è una funzione pura che nessuno chiama da sé |
| Nessun tipo di evento nuovo | `riporto.ts:50` (`ExpenseCreated`) | implementata | |
| (implicito) Le firme del riporto passano dal processo che firma (I9) | `riporto.ts:50` | contraddetta | TEL-03 |

---

## 4. Sharp edges: API del keystore e contatore I9

**Superficie dell'API.** `new SigningApp(phone)`, `enter`, `startup`/`restart`, `sign(g, make, crash?)`, `signTogether(g, makes, inFila)`, `snapshot`/`restore`. Campi pubblici e modificabili: `counters`, `groups`, `status`, `pending`, `toCompare`; sul telefono `gate` e `noSign`.

**Modello delle minacce** (sharp-edges): lo sviluppatore distratto (dimentica un passo), quello confuso (scambia due cose con lo stesso nome), il malintenzionato (una configurazione che spegne le difese).

| ID | Sharp edge | Chi ci cade | Gravità | Esito |
|---|---|---|---|---|
| SE-01 | Il cancello è opzionale e va usato a ogni chiamata: `Device.sign`, `msg`, `expense`, `join` firmano senza passarci. Anche funzioni di libreria (`carryOver`, i Join di `rootSign`) firmano direttamente | distratto | Media | **TEL-03** (confermato) |
| SE-02 | `sign(g, make)`: il gruppo e la funzione sono slegati. Il contatore si aggiorna solo se `d.last.get(g)` cambia (L88-L93). Se `make` firma in un altro gruppo, o forza `prev` (in quel caso `Device.sign` non aggiorna `last`, `world.ts:151`), una firma esiste senza essere contata e al riavvio dà 'non firmare' | confuso | Bassa | Stesso meccanismo di TEL-03; nessun chiamante onesto lo fa, quindi non lo conto a parte |
| SE-03 | Due `canSign` con lo stesso nome: `SigningApp.canSign` (I9) e `Phone.canSign` (S8.5, E9). Il cancello obbligatorio usa il primo | confuso | Bassa | **TEL-07** (confermato) |
| SE-04 | `toCompare` viene consumato anche quando il confronto non è avvenuto (accesso negato) | distratto | Bassa | **TEL-04** (confermato) |
| SE-05 | `enter()` va chiamato a mano, e prima di scrivere nel database. Se lo si dimentica il risultato è sicuro: non si firma (`admit` lancia) | distratto | nessuna (sicuro) | FP-4 (test) |
| SE-06 | `signTogether(..., inFila=false)`: un booleano che spegne `canSign`, la seconda difesa e la coerenza del contatore | malintenzionato | nessuna nel simulatore | FP-2: serve ai test; in un client vero non deve esistere |
| SE-07 | Campi pubblici modificabili: chi ha il riferimento può fare `phone.noSign.clear()` o `phone.gate = null` e azzerare le difese | malintenzionato | informativa | Comodo nei test; un client vero deve chiudere l'interfaccia |
| SE-08 | Un secondo `new SigningApp(phone)` sostituisce in silenzio il cancello (L28), mentre il primo resta utilizzabile con contatori propri | distratto | informativa | Rompe "un solo processo"; nessun chiamante lo fa |
| SE-09 | `carryOver(..., maxAmount)` con `maxAmount <= 0n` va in un ciclo infinito (L46-L48) | distratto | nessuna (parametro di test) | FP-3 |
| SE-10 | `noSign` vive solo in memoria e `restore()` non lo tocca | — | nessuna | FP-1 (test) |

**Il contatore I9 in una frase.** Il contatore non viene ricavato dall'evento firmato, ma dalla differenza di `d.last.get(g)` prima e dopo `make()`. Funziona solo se ogni firma propria passa da `sign` e cambia `d.last` di quel gruppo. Qualsiasi altra firma resta fuori dal conto: TEL-03 e SE-02.

---

## 5. Rilievi, fp-check e test

Preambolo comune dei test (era in testa al file temporaneo `simulator/test/zz-audit-telefono.test.ts`):

```ts
import { describe, expect, test } from 'vitest';
import { keypair, makeEvent } from '../src/core/crypto.js';
import type { Ev } from '../src/core/types.js';
import { Phone, recoverWithWords } from '../src/sim/client.js';
import { SigningApp } from '../src/sim/keystore.js';
import { DAY, type VirtualRelay } from '../src/sim/relay.js';
import { carryOver, checkCarry, matchSeats } from '../src/sim/riporto.js';
import type { Device, User } from '../src/sim/world.js';
import { entra, giro, ownChain, rete } from './rete.js';

const sess = (d: Device, r: VirtualRelay) => r.session(d.deviceId, (m) => d.signRaw(m));
const nuovo = (t: ReturnType<typeof rete>, nome: string) => { const u = t.w.user(nome); const d = u.addDevice(); ownChain(t.w, d); return { u, d, p: new Phone(d, t.net) }; };
/** un "evento d'identità" con la forma giusta ma firmato con una chiave qualsiasi: non vale nulla */
const spazzatura = (u: User, nonce: string): Ev => makeEvent({
  v: 1, groupId: u.userId, signer: { kind: 'root', userId: u.userId, rootPub: u.rootPub }, deps: [], auth: null, refs: [],
  family: 'identity', type: 'AddDevice', schemaVersion: 1, payload: { slot: 3, role: 'simple', signPub: 'x', pop: 'y', nonce },
}, keypair('falso').secret);

function vecchio() {
  const t = rete();
  t.a1.expense(t.g, 'mA', 90, { mA: 30, mB: 30, mC: 30 });
  t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 });
  t.c1.expense(t.g, 'mC', 500, { mA: 500 }, 'JPY');
  giro(t.all, t.g, 2);
  const n = nuovo(t, 'anna-nuova');
  return { ...t, pn: n.p };
}
```

### TEL-01 [ALTA] Una catena d'identità "sporca" fa rifiutare per sempre le richieste d'ingresso

**Variante nuova di:** P-07 (`Replica.add` conserva copie che non dovrebbe) e A-4.1.4b (il relay non conserva tipi d'identità sconosciuti). La conseguenza qui descritta (blocco permanente dell'ingresso nei gruppi) non è in nessuno dei due.

**Dove.**
- `client.ts:223`: `incoming` conserva qualunque oggetto con la forma di un evento. `Replica.add` tiene la prima copia anche con la firma sbagliata (`world.ts:26-27`, `copies.ts:22`), benché per gli eventi d'identità la firma sia sempre verificabile.
- `client.ts:76` e `:389-394`: il riepilogo d'identità conta quegli eventi, e `help` li rimanda a ogni telefono il cui riepilogo è diverso.
- `client.ts:556`: `requestEntry` manda come catena **tutti** gli eventi d'identità del proprio utente.
- `relay.ts:428`: il relay deposita la catena e al **primo** rifiuto annulla tutta la richiesta.

**Regole.** S0: il relay rifiuta ogni evento d'identità che non sia un `AddDevice`/`BlockDevice` valido. E2: un evento con firma sbagliata si scarta. S8.1: la sala d'attesa deve permettere di presentarsi con la propria catena.

**Scenario.**
1. Carla, membro dello stesso gruppo di Bruno, deposita nella casella di Bruno un `AddDevice` finto per l'utente Bruno: forma corretta, firma qualsiasi. La casella è scrivibile da ogni co-membro, `relay.ts:374-376`.
2. Il telefono di Bruno lo conserva. Al giro successivo `help` lo diffonde a tutti i telefoni dei membri, compresi gli altri di Bruno.
3. Ogni `requestEntry` di Bruno, verso qualunque gruppo, viene rifiutata con "non verifica sotto la radice di quell'utente".
4. Bruno rifà il telefono con le 24 parole: il telefono nuovo è pulito, ma al primo giro gli altri membri gli rimandano l'evento finto e il blocco torna.

**Senza attaccante (A2).** Se un'app più nuova di Bruno firma con la sua radice un evento d'identità di un tipo che il relay non conosce (E9 vuole che i tipi sconosciuti siano "opachi"), le richieste d'ingresso di Bruno vengono rifiutate con "tipo d'identità sconosciuto a questo relay".

```ts
describe('A — catena d\'identità sporca: la richiesta d\'ingresso viene rifiutata', () => {
  test('controllo: senza spazzatura Bruno entra in un gruppo nuovo', () => {
    const t = rete();
    const g3 = t.a1.createGroup('mA'); expect(t.pa1.publishList(g3).ok).toBe(true); t.pa1.sync(g3);
    expect(t.pb1.requestEntry(t.pa1.invite(g3)).ok).toBe(true);
  });
  test('un co-membro mette un falso evento d\'identità nella casella: Bruno non entra più in nessun gruppo, nemmeno dopo il recupero', () => {
    const t = rete();
    const j = spazzatura(t.bruno, 'j1');
    expect(t.r1.postMailbox(sess(t.c1, t.r1), t.b1.deviceId, { groupId: t.g, sender: t.c1.deviceId, expiresAt: t.net.clock.now + 7 * DAY, wraps: [t.b1.deviceId], event: j, nonce: 'z' }).ok).toBe(true);
    t.pb1.sync(t.g);
    expect(t.b1.store.has(j.id)).toBe(true);
    const g3 = t.a1.createGroup('mA'); expect(t.pa1.publishList(g3).ok).toBe(true); t.pa1.sync(g3);
    expect(t.pb1.requestEntry(t.pa1.invite(g3))).toEqual({ ok: false, why: 'non verifica sotto la radice di quell\'utente' });
    giro(t.all, t.g, 3); // gli altri telefoni la ricevono e la rispediscono (help, riepilogo d'identità diverso)
    for (const d of [t.a1, t.a2, t.b2, t.c1]) expect(d.store.has(j.id), d.name).toBe(true);
    expect(t.pb2.requestEntry(t.pa1.invite(g3)).ok).toBe(false);
    const { phone } = recoverWithWords(t.bruno, t.net);
    expect(phone.d.store.has(j.id)).toBe(false);
    giro([...t.all, phone], t.g, 3);
    expect(phone.d.store.has(j.id)).toBe(true);
    expect(phone.requestEntry(t.pa1.invite(g3)).ok).toBe(false);
  });
});

describe('A2 — senza attaccante: un tipo d\'identità nuovo, autentico', () => {
  test('la radice di Bruno firma un evento d\'identità di un tipo futuro: le sue richieste d\'ingresso vengono rifiutate', () => {
    const t = rete();
    t.bruno.rootSign(t.b1, t.bruno.userId, 'identity' as any, 'TipoFuturo', {}, []);
    const g3 = t.a1.createGroup('mA'); expect(t.pa1.publishList(g3).ok).toBe(true); t.pa1.sync(g3);
    expect(t.pb1.requestEntry(t.pa1.invite(g3))).toEqual({ ok: false, why: 'tipo d\'identità sconosciuto a questo relay' });
  });
});
```

Esito: passano tutti e tre.

**fp-check.**
```
BUG #1 TRUE POSITIVE — catena d'identità non filtrata in Phone.requestEntry (client.ts:556) + rifiuto in blocco (relay.ts:428):
  ingresso nei gruppi nuovi negato per sempre, anche dopo il recupero con le 24 parole
  Gate 1 (Process) PASS: flusso casella -> incoming -> Replica.add -> help -> requestEntry -> relay tracciato con le righe
  Gate 2 (Reachability) PASS: basta essere co-membri (relay.ts:376); oppure nessun attaccante (A2)
  Gate 3 (Real Impact) PASS: accesso negato permanente a una funzione essenziale (entrare nei gruppi)
  Gate 4 (PoC) PASS: test A e A2
  Gate 5 (Math Bounds) PASS: un solo elemento rifiutato su n basta (relay.ts:428, ritorno a undo al primo errore)
  Gate 6 (Environment) PASS: nessun percorso toglie eventi dallo store; il recupero non aiuta (test)
```
**Avvocato del diavolo.**
- *Serve un co-membro malintenzionato.* Vero, ma basta un solo membro di un solo gruppo, e il caso A2 non richiede alcun attaccante.
- *I gruppi esistenti funzionano.* Vero: il blocco riguarda solo l'ingresso nei gruppi nuovi. Proprio per questo nessuno se ne accorge finché non serve.
- *Basta cancellare l'evento.* Nel codice non c'è un percorso che tolga eventi dallo `store`, e gli altri membri lo rimandano.
- *Il relay potrebbe accettare la parte buona.* S0 dice di rifiutare l'evento, non per forza l'intero deposito; è una correzione possibile su entrambi i lati.

Gravità **Alta**: attacco a basso costo, effetto permanente che sopravvive al recupero, e un caso innescabile anche da un client onesto più nuovo.

**Correzione suggerita (non applicata).**
- Nel client: in `requestEntry`, e in ogni deposito, mandare solo gli eventi che `evalIdentity` accetta come `AddDevice`/`BlockDevice` autentici del proprio utente.
- In `incoming`/`Replica.add`: non conservare eventi d'identità con firma della radice sbagliata (la firma è sempre verificabile).
- Contare nel riepilogo d'identità e rimandare con `help` solo eventi autentici.
- Nella regola S0: "un elemento rifiutato non fa rifiutare il resto della catena".

### TEL-02 [MEDIA] Riporto interrotto a metà: ripeterlo raddoppia i debiti già scritti

**Dove.** `riporto.ts:43-55`: l'eccezione "posto senza abbinamento" (L45) arriva dopo che i debiti precedenti sono già firmati (L50), e la lista di quelli già firmati non viene restituita. Non c'è alcun controllo che salti i debiti già riportati.

**Regola.** §13.2: "una [spesa di riporto] per ogni debito residuo". Il controllo incrociato esiste, ma segnala soltanto.

**Scenario realistico.** Bruno crea il gruppo nuovo e invita gli altri. Anna (identità nuova) è entrata, Carla non ancora. `matchSeats` lascia `mC` senza abbinamento, e il riporto firma "mB deve 10 a mA" prima di fermarsi su "mC deve 40 a mA". Quando entra Carla, Bruno rilancia il riporto, che firma di nuovo anche "mB deve 10 a mA".

```ts
describe('B — riporto interrotto a metà e ripetuto', () => {
  test('il primo debito resta firmato, il secondo tentativo lo firma di nuovo: il debito di Bruno raddoppia', () => {
    const t = vecchio();
    const g2 = t.b1.createGroup('n1'); expect(t.pb1.publishList(g2).ok).toBe(true); t.pb1.sync(g2);
    entra(g2, t.pb1, t.pn, 'n3', t.w); // Carla non è ancora entrata
    giro([t.pb1, t.pn], g2, 3);
    const oldSt = t.b1.state(t.g);
    const m1 = matchSeats(oldSt, t.b1.state(g2), { mA: 'n3' });
    expect(m1.unmatched).toEqual(['mC']);
    expect(() => carryOver(t.b1, g2, t.g, oldSt, m1.map)).toThrow('posto senza abbinamento: mC');
    expect([...t.b1.store.values()].filter((e) => e.h.groupId === g2 && e.h.payload?.carry).length).toBe(1);
    entra(g2, t.pb1, t.pc1, 'n2', t.w);
    giro([t.pb1, t.pc1, t.pn], g2, 3);
    carryOver(t.b1, g2, t.g, oldSt, matchSeats(oldSt, t.b1.state(g2), { mA: 'n3' }).map);
    giro([t.pb1, t.pc1, t.pn], g2, 3);
    expect(oldSt.balances.EUR.mB).toBe('-10');
    expect(t.c1.state(g2).balances.EUR.n1).toBe('-20');
    const diff = checkCarry(t.g, t.c1.state(t.g), t.c1.state(g2), t.c1.store.values(), matchSeats(t.c1.state(t.g), t.c1.state(g2), { mA: 'n3' }).map);
    expect(diff).toContain('mB EUR: nel gruppo vecchio -10, riportato -20');
  });
});
```

Esito: passa. Nel gruppo nuovo Bruno risulta debitore di 20 euro invece che di 10, e `checkCarry` lo segnala.

**Variante dentro il processo che firma (lega TEL-02 e TEL-03).** Anche avvolgere il riporto in `app.sign(...)`, come chiede I9, non basta: l'eccezione esce da `make()` dopo che il primo debito è stato firmato, `pending` non viene scritto (L91 non viene raggiunta) e al riavvio il telefono risulta 'non firmare'.

```ts
test('variante di B dentro il processo che firma: il riporto che si ferma a metà lascia il database avanti senza transazione', () => {
  const t = vecchio();
  const app = new SigningApp(t.pb1);
  const g2 = t.b1.createGroup('n1'); app.enter(g2);
  expect(t.pb1.publishList(g2).ok).toBe(true); t.pb1.sync(g2);
  entra(g2, t.pb1, t.pn, 'n3', t.w);
  giro([t.pb1, t.pn], g2, 3);
  const oldSt = t.b1.state(t.g);
  const map = matchSeats(oldSt, t.b1.state(g2), { mA: 'n3' }).map;
  expect(() => app.sign(g2, () => carryOver(t.b1, g2, t.g, oldSt, map).at(-1)!)).toThrow('posto senza abbinamento: mC');
  expect(app.restart()[g2]).toBe('non firmare');
});
```

**fp-check.**
```
BUG #2 TRUE POSITIVE — carryOver non atomico né idempotente (riporto.ts:45, :50): ripetere dopo l'errore raddoppia i debiti riportati
  Gate 1 PASS · Gate 2 PASS: percorso onesto (membro non ancora entrato -> posto senza abbinamento -> nuovo tentativo)
  Gate 3 PASS: soldi spostati nel gruppo nuovo (debito doppio) · Gate 4 PASS: test B e variante
  Gate 5 PASS: per ogni debito d gia' firmato prima dell'errore, il secondo giro aggiunge di nuovo d.amount
  Gate 6 PASS (attenuato): checkCarry lo segnala a chi ha il gruppo vecchio, ma non lo impedisce ne' lo corregge
```
**Avvocato del diavolo.**
- *Il controllo incrociato lo vede.* Sì, ed è il motivo per cui la gravità è Media e non Alta: i conti restano sbagliati finché qualcuno non cancella il doppione a mano.
- *Bisognerebbe aspettare che entrino tutti.* L'API non lo dice e lancia l'errore solo a metà.

**Correzione suggerita.** Controllare tutti gli abbinamenti **prima** di firmare il primo riporto. Saltare i debiti già riportati, riconoscendoli dalle spese con lo stesso `carry` nel gruppo nuovo. In caso di errore restituire ciò che è già stato firmato.

### TEL-03 [MEDIA] Firme di gruppo fuori dal processo che firma: al riavvio il telefono smette di firmare

**Variante nuova di:** RTC-16, che riguarda liste, inviti e challenge, cioè oggetti di trasporto. Qui si tratta di **eventi del gruppo** con `seq`, che spostano il contatore I9.

**Dove.**
- `riporto.ts:50`: `carryOver` firma con `on.sign`, cioè `Device.sign` diretto.
- `world.ts:101`: `User.rootSign` chiama `on.join(g)` quando le teste sono più di 16 (E6), e quindi `Device.sign` diretto (`world.ts:179`, `:131-153`).
- `client.ts:158-162`: l'unico percorso che passa dal cancello è `admit`.
- `keystore.ts:63-64`, `:70`: il database risulta avanti del contatore senza una transazione che lo spieghi, quindi 'non firmare'.

**Regola.** I9: "**Tutte** le firme del dispositivo passano dal processo che firma, comprese quelle fatte per conto dell'utente da altre funzioni".

```ts
describe('C — firme di gruppo fuori dal processo che firma (I9)', () => {
  test('Join chiesti da una firma della radice con più di 16 teste: al riavvio il telefono non firma più', () => {
    const t = rete();
    const app = new SigningApp(t.pa1); app.enter(t.g);
    app.counters.set(t.g, app.dbSeq(t.g)!); // come se l'app ci fosse stata dall'inizio
    expect(app.restart()[t.g]).toBe('pubblica');
    const auth = t.b1.state(t.g).path.at(-1)!;
    const b0 = t.b1.msg(t.g, 'base'); t.a1.add(b0);
    for (let i = 0; i < 17; i++) t.a1.add(t.b1.msg(t.g, 'f' + i, { prev: b0.id, seq: b0.h.seq! + 1, deps: [], auth }));
    expect(t.a1.state(t.g).heads.length).toBeGreaterThan(16);
    const prima = app.dbSeq(t.g)!;
    t.anna.rootSign(t.a1, t.g, 'members', 'MessageCreated', { nonce: 'r' }, [], { erasable: 'dalla radice', domain: 'chat' });
    expect(app.dbSeq(t.g)!).toBeGreaterThan(prima);
    expect(app.counters.get(t.g)).toBe(prima);
    expect(app.restart()[t.g]).toBe('non firmare');
    expect(t.pa1.noSign.has(t.g)).toBe(true);
  });
  test('controllo: la stessa firma della radice fatta passare da app.sign non lascia il contatore indietro', () => {
    const t = rete();
    const app = new SigningApp(t.pa1); app.enter(t.g);
    app.counters.set(t.g, app.dbSeq(t.g)!);
    app.restart();
    const auth = t.b1.state(t.g).path.at(-1)!;
    const b0 = t.b1.msg(t.g, 'base'); t.a1.add(b0);
    for (let i = 0; i < 17; i++) t.a1.add(t.b1.msg(t.g, 'f' + i, { prev: b0.id, seq: b0.h.seq! + 1, deps: [], auth }));
    app.sign(t.g, () => t.anna.rootSign(t.a1, t.g, 'members', 'MessageCreated', { nonce: 'r' }, [], { erasable: 'dalla radice', domain: 'chat' }));
    expect(app.restart()[t.g]).toBe('pubblica');
  });
  test('carryOver firma direttamente: il telefono che ha creato il gruppo nuovo non firma più dopo il riavvio', () => {
    const t = vecchio();
    const app = new SigningApp(t.pb1);
    const g2 = t.b1.createGroup('n1'); app.enter(g2);
    expect(t.pb1.publishList(g2).ok).toBe(true); t.pb1.sync(g2);
    entra(g2, t.pb1, t.pc1, 'n2', t.w); entra(g2, t.pb1, t.pn, 'n3', t.w); // admit passa dal processo che firma
    giro([t.pb1, t.pc1, t.pn], g2, 3);
    expect(app.restart()[g2]).toBe('pubblica');
    carryOver(t.b1, g2, t.g, t.b1.state(t.g), matchSeats(t.b1.state(t.g), t.b1.state(g2), { mA: 'n3' }).map);
    expect(app.restart()[g2]).toBe('non firmare');
  });
});
```

Esito: passano tutti e tre. Il test di controllo mostra che lo stesso gesto, fatto passare da `app.sign`, lascia il contatore coerente.

**fp-check.**
```
BUG #3 TRUE POSITIVE — firme di gruppo fuori dal cancello I9 (riporto.ts:50, world.ts:101): contatore indietro -> 'non firmare' al riavvio
  Gate 1 PASS · Gate 2 PASS: percorsi onesti di libreria (riporto §13.2; firma della radice con >16 teste, E6)
  Gate 3 PASS: il telefono non firma piu' nel gruppo; via d'uscita = riarruolamento con le 24 parole (I9)
  Gate 4 PASS: test C (2 casi + controllo) e variante di TEL-02
  Gate 5 PASS: dbSeq aumenta di k>=1, counters invariato, pending assente -> ramo L64
  Gate 6 PASS: nessuna protezione; 'non firmare' e' proprio l'esito della tabella
```
**Avvocato del diavolo.**
- *Chi chiama dovrebbe avvolgere tutto in `app.sign`.* L'API non lo impone, e queste funzioni di libreria non lo dicono.
- *Più di 16 teste sono rare.* Vero: per questo il caso dei Join è meno probabile del riporto, che invece capita ogni volta che si usa §13.2 con il processo che firma attivo.
- *Non c'è fork, il risultato è sicuro.* Vero, nessun conto cambia. Ma il telefono va riarruolato, e nel riporto è il telefono del creatore del gruppo nuovo, che è anche l'unico proprietario.

Gravità **Media**.

**Correzione suggerita.** Le funzioni di libreria che firmano eventi di gruppo devono ricevere il cancello, o restituire funzioni `make` da passare a `app.sign`. Nel simulatore, `Device.sign` potrebbe passare da `phone.gate` quando c'è un cancello installato.

### TEL-04 [BASSA] La seconda difesa risulta "fatta" anche quando il relay nega l'accesso

**Dove.**
- `keystore.ts:86`: `if (toCompare.has(g) && ... && phone.relaysOf(g).length) { phone.pull(g); toCompare.delete(g); }`.
- `client.ts:174-178`: `relaysOf` toglie solo i relay irraggiungibili.
- `client.ts:250-257`: con accesso negato, `pull` non legge alcun riepilogo e non segnala a chi chiama che il confronto non è avvenuto.

**Regola.** I9, seconda difesa: "prima della prima firma dopo l'avvio, se il relay è raggiungibile, il processo che firma confronta da sé il database con il proprio ultimo checkpoint".

```ts
describe('D — seconda difesa saltata quando il relay risponde ma nega l\'accesso', () => {
  test('database e contatore tornati indietro insieme; il relay nega l\'accesso al primo tentativo: la firma parte e nasce un fork', () => {
    const t = rete();
    const app = new SigningApp(t.pb1); app.enter(t.g);
    const firma = (x: string) => app.sign(t.g, () => t.b1.msg(t.g, x));
    firma('zero');
    const backup = app.snapshot(), cont = new Map(app.counters);
    firma('uno'); firma('due');
    giro(t.all, t.g, 2);
    app.restore(backup); app.counters = new Map(cont); t.pb1.posted.clear();
    expect(app.restart()[t.g]).toBe('pubblica');
    expect(t.pa1.publishList(t.g, { users: [t.anna.userId, t.carla.userId], confirmRemovals: true }).ok).toBe(true);
    expect(() => firma('tre')).not.toThrow();
    expect(app.toCompare.has(t.g)).toBe(false);
    expect(t.pa1.publishList(t.g).ok).toBe(true);
    giro(t.all, t.g, 2);
    expect(t.a1.state(t.g).forkedDevices).toContain(t.b1.deviceId);
  });
});
```

Esito: passa. Lo stesso scenario con l'accesso concesso è già fissato da `trasporto-crash.test.ts:94-109`, dove la firma viene rifiutata.

**fp-check.**
```
BUG #4 TRUE POSITIVE — toCompare consumato senza confronto (keystore.ts:86): con accesso negato la seconda difesa salta e nasce un fork
  Gate 2 PASS (condizioni rare): ripristino di database E keystore insieme + accesso negato alla prima firma
  Gate 3 PASS (debole): fork; E4 lo rende uguale per tutti, il telefono va riarruolato
  Gate 4 PASS: test D · Gate 5 PASS · Gate 6 PASS (attenuato da "Cosa non si promette" di I9 per il caso offline)
```
**Avvocato del diavolo.** I9 ammette già che "il dispositivo può firmare offline prima di poter confrontare". Qui però il relay è raggiungibile e la regola chiede il confronto; il codice lo dà per fatto senza averlo fatto, e non riprova alla firma successiva. Gravità **Bassa**: serve una combinazione rara, il fork è rilevabile e i conti restano uguali per tutti.

**Correzione suggerita.** `pull` restituisce se ha letto almeno un proprio riepilogo, oppure se il relay non ne ha nessuno, e `toCompare` si consuma solo in quel caso. Altrimenti la firma resta "da confrontare", come quando il telefono è offline.

### TEL-05 [BASSA] `admit` non dice che la nuova lista non è partita

**Dove.**
- `client.ts:571`: il risultato di `publishList` viene ignorato.
- `client.ts:435`: con una rimozione in sospeso, ogni nuova lista toglierebbe un utente e quindi chiede `confirmRemovals`.

**Regola.** S8.2: il proprietario "firma AddMember **e** pubblica la nuova lista". S1: una lista che toglie utenti può partire dal dispositivo su cui il proprietario ha appena firmato la rimozione; il codice è più severo della regola.

```ts
describe('E — admit con una rimozione non ancora confermata', () => {
  test('l\'AddMember parte, la lista no, e admit non lo dice: il nuovo membro resta fuori dal relay', () => {
    const t = rete();
    t.a1.removeMember(t.g, 'mC');
    const dario = nuovo(t, 'dario');
    expect(() => entra(t.g, t.pa1, dario.p, 'mD', t.w)).not.toThrow();
    expect(t.a1.state(t.g).currentMembers).toContain(dario.u.userId);
    expect(t.r1.list(t.g)!.users).not.toContain(dario.u.userId);
    dario.p.sync(t.g);
    expect(dario.p.st(t.g).exists).toBe(false);
    expect(dario.p.alerts.some((a) => a.startsWith('accesso negato'))).toBe(true);
  });
});
```

Esito: passa.

**fp-check.**
```
BUG #5 TRUE POSITIVE — admit ignora il rifiuto di publishList (client.ts:571): membro nel registro ma fuori dal relay
  Gate 2 PASS: percorso onesto (rimozione non ancora confermata + ammissione)
  Gate 3 PASS (debole): nuovo membro bloccato fuori finche' il proprietario non conferma; nessun conto toccato
  Gate 4 PASS: test E · Gate 6 PASS (attenuato): il proprietario riceve un avviso generico ("serve la conferma"), che non nomina il nuovo membro
```
Gravità **Bassa**.

**Correzione suggerita.** `admit` restituisce l'esito della lista. Oppure pubblica una lista che **aggiunge** il nuovo membro e lascia per ora chi è in uscita: una lista che non toglie nessuno non richiede conferma.

### TEL-06 [BASSA] `requestEntry` restituisce solo l'esito dell'ultimo relay

**Dove.** `client.ts:557-563`: `out` viene sovrascritto per ogni relay raggiungibile.

```ts
describe('F — requestEntry con due relay: conta solo l\'ultimo', () => {
  test('il relay 1 accetta, il relay 2 ha perso i dati: il telefono dice "rifiutata", il proprietario vede la richiesta', () => {
    const t = rete();
    const r2 = t.net.addRelay('relay-2');
    const g3 = t.a1.createGroup('mA', { relays: ['relay-1', 'relay-2'] });
    expect(t.pa1.publishList(g3).ok).toBe(true); t.pa1.sync(g3);
    r2.wipe();
    const dario = nuovo(t, 'dario');
    const res = dario.p.requestEntry(t.pa1.invite(g3));
    expect(res.ok).toBe(false);
    expect(t.pa1.pendingRequests(g3).map((q) => q.userId)).toContain(dario.u.userId);
  });
});
```

Esito: passa.

**fp-check.**
```
BUG #6 TRUE POSITIVE — esito di requestEntry = ultimo relay (client.ts:557-563)
  Gate 3 PASS (minimo): messaggio sbagliato all'utente; la richiesta e' comunque sul relay 1. Nessun conto, nessun accesso indebito.
```
Gravità **Bassa**. Correzione: `ok` se almeno un relay ha accettato, con l'esito per ciascun relay.

### TEL-07 [BASSA] Il processo che firma non applica S8.5 né E9

**Dove.** `keystore.ts:81` (`SigningApp.canSign`) e `client.ts:575` (`Phone.canSign`, mai chiamato da un percorso di firma).

**Regole.** S8.5: "non firma né pubblica eventi del gruppo finché non ha valutato il proprio AddMember efficace". E9: con "needs update" non si firmano eventi nuovi in quel dominio.

```ts
describe('G — il processo che firma non guarda S8.5 / E9', () => {
  test('un telefono che non è membro firma un evento del gruppo attraverso SigningApp', () => {
    const t = rete();
    const dario = nuovo(t, 'dario');
    const app = new SigningApp(dario.p); app.enter(t.g);
    expect(dario.p.canSign(t.g)).toBe(false);
    expect(app.canSign(t.g)).toBe(true);
    const e = app.sign(t.g, () => dario.d.msg(t.g, 'non sono membro'));
    expect(e.h.groupId).toBe(t.g);
  });
});
```

Esito: passa.

**fp-check.**
```
BUG #7 TRUE POSITIVE — il cancello I9 non controlla S8.5/E9 (keystore.ts:81 vs client.ts:575)
  Gate 3 PASS (minimo): l'evento viene scartato allo stesso modo da tutti (validita' di livello 2), nessuna divergenza;
  per E9 un client vecchio puo' scrivere in un dominio che non capisce piu'
```
Gravità **Bassa**. Correzione: il cancello chiama anche `Phone.canSign` (con l'eccezione del creatore prima del primo `AddMember`), oppure un nome diverso per i due controlli.

---

## 6. Falsi positivi (verificati)

| ID | Sospetto | Verdetto | Prova |
|---|---|---|---|
| FP-1 | La seconda difesa cancella la propria prova: dopo essere scattata, `publishCheckpoint` (`client.ts:299-327`) ripubblica il riepilogo con la testa del database vecchio, e `noSign` vive solo in memoria. Un riavvio del processo farebbe firmare di nuovo | **FALSE POSITIVE**, Gate 6: altri canali fanno scattare di nuovo la difesa. Le buste ancora sul relay si rileggono (`client.ts:218-221`), e gli altri membri rimandano in casella gli eventi che il riepilogo vecchio non copre (`help`) | test qui sotto |
| FP-2 | `signTogether(inFila=false)` salta `canSign` e la seconda difesa e scrive un contatore incoerente | **FALSE POSITIVE**, Gate 2: simula di proposito un client guasto (commento L100-L104, test T33); nessun percorso onesto lo usa | lettura |
| FP-3 | `carryOver` con `maxAmount <= 0n` non termina | **FALSE POSITIVE**, Gate 2: parametro solo per i test, predefinito `MAX_AMOUNT`; nessun chiamante passa valori non positivi | lettura (`part = 0n`, `left` non scende) |
| FP-4 | `enter()` non è legato a `createGroup`/`admit`: si firma in un gruppo senza contatore | **FALSE POSITIVE**, Gate 3: il risultato è sicuro, cioè senza `status` non si firma e `admit` lancia. Resta lo sharp edge SE-05 | test qui sotto |
| FP-5 | Spegnimento "tra 1 e 2" seguito da un'altra firma prima del riavvio: contatore incoerente | **FALSE POSITIVE**, Gate 5: la firma successiva scrive `counters = after = dbSeq` (L93), quindi la tabella torna coerente | lettura |
| FP-6 | Due riporti dello stesso debito (doppio tocco, due membri) passano inosservati | **FALSE POSITIVE**, Gate 6: `checkCarry` somma per posto e segnala la differenza (vedi l'ultima riga del test B) | test B |
| FP-7 | `restore()` non riporta indietro `cpCounter`: il riepilogo dopo il ripristino verrebbe rifiutato | **FALSE POSITIVE**, Gate 6: il contatore si riprende dal proprio riepilogo sul relay (`client.ts:272`), già fissato da `controlli-telefono.test.ts:38-56`. Per il manifest c'è RTC-40, già noto | test esistente |

```ts
describe('H — verifiche di falsi positivi', () => {
  test('la seconda difesa riscrive il proprio riepilogo con la testa vecchia, ma dopo un riavvio se ne riaccorge dalle buste', () => {
    const t = rete();
    const app = new SigningApp(t.pb1); app.enter(t.g);
    const firma = (x: string) => app.sign(t.g, () => t.b1.msg(t.g, x));
    firma('zero');
    const backup = app.snapshot(), cont = new Map(app.counters);
    firma('uno'); firma('due');
    giro(t.all, t.g, 2);
    app.restore(backup); app.counters = new Map(cont); t.pb1.posted.clear();
    app.restart();
    t.net.clock.advance(1000); t.pb1.sync(t.g); // si accorge e poi ripubblica il riepilogo con la testa del database
    expect(t.pb1.noSign.has(t.g)).toBe(true);
    const mio = t.r1.checkpoints(sess(t.a1, t.r1), t.g).find((c) => c.device === t.b1.deviceId)!;
    expect(mio.body.heads[t.b1.deviceId].every((h) => t.b1.store.has(h))).toBe(true); // la prova sul relay è sparita
    // processo nuovo: la memoria (noSign) è persa, keystore e database restano
    const p2 = new Phone(t.b1, t.net); const app2 = new SigningApp(p2);
    app2.counters = new Map(app.counters); app2.groups = new Set(app.groups); app2.pending = new Map(app.pending);
    app2.restart();
    expect(() => app2.sign(t.g, () => t.b1.msg(t.g, 'tre'))).toThrow('questo telefono non firma in questo gruppo');
  });
  test('senza enter() il processo che firma rifiuta: admit su un gruppo appena creato lancia (sicuro, ma va ricordato)', () => {
    const t = rete();
    const app = new SigningApp(t.pb1);
    const g2 = t.b1.createGroup('n1');
    expect(t.pb1.publishList(g2).ok).toBe(true); t.pb1.sync(g2);
    expect(() => entra(g2, t.pb1, t.pc1, 'n2', t.w)).toThrow('questo telefono non firma in questo gruppo');
    expect(app.status.has(g2)).toBe(false);
  });
});
```

Esito: passano. Nota su FP-1: nel test il telefono rilegge le buste perché il `Phone` nuovo non ha cursori; in un telefono vero il cursore starebbe nel database ripristinato e tornerebbe indietro, quindi rileggerebbe le stesse buste. Se le buste fossero scadute, resterebbe l'aiuto in casella degli altri membri.

---

## 7. Rilievi esclusi perché già noti

Riletti prima dell'audit: `reviews/2026-12-04-protocol-v0.7-post-pr10-review-grok-build.md` e `reviews/2026-12-04-protocol-v0.7-post-pr10-red-team-review-grok-build.md` (su `main`), e `audit/audit-context.md` (versione del ramo e versione più recente su `main`).

| Già noto | Riguarda | Qui |
|---|---|---|
| P-03 | `farewell` senza catene d'identità | escluso |
| P-04, RTC-23, V7-11 | `historyStatus`: radici oltre 128, identità, data | esclusi |
| P-07 | `Replica.add` conserva copie che non dovrebbe | **TEL-01** ne è una variante nuova (conseguenza sull'ingresso) |
| P-09 | `noErasableFrom` e limite dei 64 KB | escluso |
| C7-04 | reset contati senza finestra | escluso |
| RTC-12 | codice breve con hash veloce | escluso |
| RTC-16 | liste, inviti e challenge fuori dal cancello; firme non tipizzate | **TEL-03** ne è una variante nuova (eventi di gruppo e contatore I9) |
| RTC-33 | `checkCarry` con posti `constructor`/`__proto__` | escluso |
| RTC-35 | `posted` non azzerato dopo un reset | escluso |
| RTC-36 | avviso sbagliato al dispositivo in eccesso | escluso (vale anche per lo slot di `recoverWithWords`) |
| RTC-40 | contatori di manifest e checkpoint dopo un ripristino | escluso |
| `audit-context.md`, domande aperte | `dbSeq` e `undecided`; riapertura di `closed`; fork e `noErasableFrom`; `codeOf` | esclusi |
| Già corretti in `4e8231b` | K-01, K-02, K-03, T-01, T-02, T-03, T-04, T-05 | non riportati |
