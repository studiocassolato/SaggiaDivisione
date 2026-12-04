# Verifica delle correzioni `11832b1..main` (4–5 dicembre 2026)

**Repository:** `studiocassolato/SaggiaDivisione` · **Base confrontata:** `11832b1` (e tappa intermedia `4e8231b`) → `main` (`59e2f8a`, dopo il merge della PR 11)
**Regole di riferimento:** `docs/PROTOCOL.md` (v0.7), `docs/REGOLE_CONSOLIDATE.md`, `reviews/2026-12-04-protocol-v0.7-review-decisioni.md` (§8, §9, §10)
**Metodo:** verifica di sola lettura sul codice di `main` con le skill Trail of Bits (`differential-review`, `post-patch-validation`, `spec-to-code-compliance` con doppia refutazione indipendente su codice e specifica, `fp-check`, `variant-analysis`). Nessun file sorgente né di test del repository è stato modificato; i file di prova temporanei usati per eseguire i PoC su `11832b1`, `4e8231b` e `main` sono stati rimossi prima del commit.
**Baseline finale su `main` (dopo pulizia):** `npm run typecheck` verde (0 errori); `npm test` **26 file, 338 test, tutti verdi** (91,75 s).

---

## Riassunto in italiano semplice (senza gergo)

Le correzioni fatte oggi hanno chiuso quasi tutti i problemi gravi trovati nei giorni scorsi, compresi tutti i 7 difetti dell'audit sul telefono (`TEL-01…TEL-07`), i problemi sui pagamenti a posti vuoti o lasciati in ritardo (`RTC-04`, `RTC-05`), i blocchi falsi sul registro (`RTC-02`, `RTC-03` per membri ed estranei) e le scadenze rifiutate per un millisecondo di anticipo dell'orologio (`RTC-06`).

**Restano però 2 problemi nuovi di gravità alta** (una regressione vera e propria e un aggiramento di una correzione appena fatta), **3 problemi nuovi di gravità media**, **4 di gravità bassa**, più **alcuni vecchi rilievi** non ancora risolti o lasciati alla fase di formato dei byte e dell'app.

### Problemi nuovi più seri trovati in questa verifica

| N. | Gravità | Cosa succede in parole povere | Conseguenza concreta |
|---|---|---|---|
| **NUOVO-01** *(regressione di `T-05`)* | **Alta** | Per aiutare il server a ricordare gli ex membri dopo una perdita dati (`P-05`), la nuova lista d'accesso permette a chiunque crei un **suo** gruppo di scrivere il nome di una vittima tra gli "ex membri" (`former`), senza che la vittima abbia mai accettato né aperto quel gruppo. Il server si fida e la considera "entrata davvero". | **Accesso indebito** *(e porta aperta a blocco casella)*: un estraneo sullo stesso server legge la lista dei dispositivi della vittima e può prenotare o inviare buste nelle sue caselle personali come se fossero nello stesso gruppo. |
| **NUOVO-02** *(variante di `V7-07` / `T-01` / `RTC-01`)* | **Alta** | La regola dice che chi si prenota per mandare lo storico a un telefono nuovo perde il turno dopo 60 secondi se smette di mandare buste. Nel codice però basta richiamare la prenotazione ogni 30 secondi **senza mandare nessuna busta**, usando un numero gonfiato (`contatore + 1`): chi vuole aiutare davvero viene scartato prima ancora che il server annoti che è in coda. | **Gruppo bloccato per quel telefono**: un co-membro malintenzionato (o anche un estraneo passando da `NUOVO-01`) può impedire per sempre a un telefono nuovo o rientrante di ricevere lo storico del gruppo. |
| **NUOVO-03** | **Media** | Quando un membro attuale manda un invito che indica un server estraneo e un partecipante (anche il proprietario) lo usa per aggiornarsi, il telefono fonde quel server estraneo nella lista permanente dei server del gruppo. Alla sincronizzazione successiva ci pubblica sopra la scheda del gruppo, la lista in chiaro dei membri e la propria catena d'identità (e accetta anche inviti con scadenza di 10 anni). | **Accesso indebito ai metadati**: scheda del gruppo, elenco dei membri e dispositivi finiscono su un server non approvato dal proprietario. |
| **NUOVO-04** *(variante di `RTC-03`)* | **Media** | Se il ladro ruba un telefono principale del proprietario e il proprietario lo blocca in tempo, quel telefono bloccato può comunque firmare un finto atto di aggiunta membro citando qualcosa che non esiste. Questa lacuna non si chiude più, nemmeno se il proprietario la annulla con le 24 parole. | **Gruppo bloccato**: dopo una perdita dati del server, il telefono del proprietario non rimette più la lista d'accesso e smette di poter firmare nuove decisioni sui membri. *(Richiede il furto di un telefono principale del proprietario.)* |
| **NUOVO-05** *(difetto della regola `S7`)* | **Media** *(regola)* | Quando un telefono confronta il proprio archivio con gli altri, la regola controlla se gli altri hanno un numero **uguale o maggiore** di decisioni delle 24 parole (oltre le 128) o una catena d'identità più lunga. Se un altro ha meno eventi in totale ma **contiene un blocco di un telefono rubato che a te manca**, il confronto non se ne accorge. | **Conti diversi e fiducia sbagliata**: il telefono mostra `"allineato a 2 fonti"` mentre gli manca ancora il blocco di un ladro o una firma importante delle 24 parole. |

### Altri problemi nuovi minori e vecchi punti ancora aperti

- **Nuovi bassi (4):** `NUOVO-06` (`admit` firma ingressi anche con lacune sul registro, su 2 server divergenti esclude il nuovo arrivato dal secondo server, e dice `"ok"` anche quando il tetto dei 20 membri impedisce l'ingresso); `NUOVO-07` (una frontiera di blocco su un evento scartato combinata con un tipo sconosciuto blocca il gruppo anche dopo `Annul`, finché non si fa un secondo blocco più corto); `NUOVO-08` (il guardiano delle firme accetta di firmare dentro un gruppo creato male che per le regole non esiste); `NUOVO-09` (le buste in casella accettano una durata di 1 millisecondo invece del minimo di 7 giorni, e una richiesta d'ingresso accettata nei 5 minuti di tolleranza sparisce subito prima che il proprietario la veda).
- **Nota sui limiti di dimensione (`NUOVO-10`):** portando i messaggi senza testo nel riepilogo da 8 a 64 per telefono, bastano 28 telefoni con 64 testi mancanti (`66.243` byte) per superare il tetto dei `64.000` byte e far rifiutare il riepilogo al server; la tabella del §19 contraddice ancora §18 dicendo che possono crescere solo le teste di un fork.
- **Vecchi rilievi ancora aperti con impatto diretto nel simulatore:** `RTC-16` (il simulatore permette ancora a un server cattivo di far firmare un atto al posto di una challenge, e liste/inviti non passano dal guardiano `I9`), `RTC-20` (un estraneo con un invito può tenere occupata la sala d'attesa), `RTC-11` (il controllo automatico indipendente dei conti non scopre un annullamento valido ignorato dal valutatore), `RTC-32` (conferme e annullamenti di pagamenti senza effetto non sono segnalati), `RTC-34` (doppia perdita dati del server permette a un ex membro di riusare la lista a contatore 0), `RTC-25` e `RTC-28` (casi limite su blocchi senza frontiera / annullamenti preventivi), `RTC-08` e `RTC-43` (accettati e documentati nei limiti §18), più 16 rilievi di specifica crittografica/CBOR/documentazione (`RTC-12…15, 17…19, 21…22, 24, 37…42`) e i 3 residui parziali su `RTC-23`, `RTC-31`, `TEL-01/05/07`.

---

## 1. Differential Review (`11832b1..main`)

### 1.1 Cronologia dei commit e superficie modificata

Tra `11832b1` (prima delle correzioni del 4 dicembre) e `main` (`59e2f8a`) sono entrati tre blocchi di modifiche al codice sorgente (`+1.041 / -135` righe complessive su 23 file in `simulator/`, di cui 9 file in `simulator/src/`):

1. **`4e8231b` (Giro di attacco della sera):** `K-01`, `K-02`, `K-03`, `T-01…T-05`.
2. **`ab16473` (Correzioni dalle review post-PR #10 + decisioni §9):** `RTC-03`, `RTC-04`, `RTC-05`, `RTC-06`, `RTC-09`, `RTC-10`, `RTC-11`, `RTC-23/P-04`, `RTC-26`, `RTC-31/P-08.1`, `RTC-33`, `RTC-35`, `RTC-36`, `P-03`, `P-05`, `P-08.2`, correzione `B7-01` su `Annul`.
3. **`052bcf0` (Audit del telefono):** `TEL-01…TEL-07` (`client.ts`, `keystore.ts`, `riporto.ts`, `world.ts`, `evaluate.ts`, `relay.ts`).

| File sorgente | Righe ± | Chiamanti (`src` / `test`) | Funzioni principali modificate |
|---|---|---|---|
| `simulator/src/core/evaluate.ts` | `+129` | `evaluate` (`13/35`), `identityKind` (`5/0`), `personOf` (`4/0`), `gapCands` (`3/0`) | `identityKind`, `evaluate`/`evaluateOnce` (`refused`), `thiefRegistry` (`rootNote`), `isLinkType`, `Leave` `inPast`, `registryGapAuthors`, `wantDomain`, `personOf`/`sameFields`/`heldBy`, `canonical()` |
| `simulator/src/core/copies.ts` | `+2 / -1` | `cleanCopy` (`6/0`) | Controllo `typeof e.erasable === 'string'` (`RTC-26`) |
| `simulator/src/core/hash.ts` | `+2 / -1` | `canon` (`22/10`) | Suffisso `n` per `bigint` (`RTC-26`) |
| `simulator/src/sim/client.ts` | `+103` | `publishList` (`7/83`), `requestEntry` (`3/39`), `historyStatus` (`1/25`), `pull` (`3/17`), `covers` (`4/12`), `admit` (`1/9`), `chainOf` (`9/0`), `farewell` (`2/0`), `mayStartSigning` (`2/2`) | `chainOf`, `noErasable` 8→64, `skew`/`now()`, `incoming`, `pull` reset `posted` + ritorno `boolean` + alert `excess`, `help` `beyond`/`radici`, `historyStatus` `ahead`, `publishList` `former`, `farewell` catene, `followInvite` `clockSkew`, `requestEntry` `perRelay`, `admit` fallback + ritorno, `mayStartSigning` |
| `simulator/src/sim/relay.ts` | `+78` | `post` (`2/35`), `postMailbox` (`3/28`), `reserve` (`2/26`), `putCheckpoint` (`2/10`), `readIdentity` (`3/7`), `publishList2` (`3/0`) | `joined` in `sok`/`exMate`/`coMembers`/`publishList2` (`former`), `addDevicePer30d` contato al deposito (`T-02`), `ttl` su buste e checkpoint (`RTC-06`), `reserve` `expired` (`T-01`), `requestEntry` `clockSkew` e deposito per singolo evento (`TEL-01`) |
| `simulator/src/sim/invariants.ts` | `+48` | `financeCheck` (`2/16`), `checkStory` (`1/4`) | `pathFrom`, `holdersFrom`, `personAt`, `withRole`, verifica M3 e `PaymentVoided`, `toUpdate`/`registryGaps` in `checkStory` |
| `simulator/src/sim/riporto.ts` | `+31` | `carryOver` (`1/26`), `checkCarry` (`1/15`) | Pre-check abbinamenti e idempotenza su debiti già riportati (`TEL-02`), `Object.create(null)` (`RTC-33`) |
| `simulator/src/sim/keystore.ts` | `+14` | `SigningApp` (`1/24`), `sign` (`3/6`) | `phone.d.gate`, controllo `pull(g)` prima di cancellare `toCompare`, `mayStartSigning`, `insideGate` |
| `simulator/src/sim/world.ts` | `+8` | `Device.sign` (`10+`) | `gate` / `insideGate` (`TEL-03`) |
| `simulator/src/sim/story.ts` | `+6` | `random.test.ts` | Ramo `registryGapAuthors` (rimozione autore della lacuna) |

### 1.2 Verifica di regressione sulle 4 correzioni precedenti richieste + `T-05`

| Correzione precedente | Stato dopo `11832b1..main` | Verdetto e spiegazione tecnica |
|---|---|---|
| **`T-05`** *(introdotta in `4e8231b`, toccata in `ab16473`)* | **RIAPERTA (Regressione ALTA — `NUOVO-01`)** | In `4e8231b`, `T-05` impediva a chiunque creasse un proprio gruppo di leggere identità altrui o scrivere/prenotare nelle sue caselle richiedendo che entrambi fossero in `joined` (`sok`). In `ab16473` (`P-05`), `relay.ts:266-270` ha aggiunto `for (const u of l.former ?? []) { ever.add(u); j.add(u); }` dentro `publishList2`. Poiché `l.former` non è controllato né rispetto alla storia né rispetto al consenso di `u`, qualsiasi estraneo sul relay può inserire Anna in `former` (e in `users`) sul proprio gruppo `g2` e riaprire tutti e tre gli attacchi di `T-05`. Verificato empiricamente: su `4e8231b` l'exploit di `N1` fallisce (`idLeakedLen: 0, reserve: false, postMailbox: false`), su `main` riesce (`idOnlyFormerLen: 2, idLeakedLen: 2, reserve: true, postMailbox: true`). |
| **`V7-07` / `T-01`** *(toccata in `4e8231b`)* | **AGGIRABILE COME VARIANTE ALTA (`NUOVO-02`)** | Il caso silenzioso originale (`reserve(b2, 1e12)` seguito da silenzio) è chiuso dalla verifica `&& !expired` a `relay.ts:352`. Tuttavia `T-01` ha lasciato il rifiuto `if (before && counter < before.counter && !expired)` **prima** della registrazione di `turn.wanted[me]` (`relay.ts:364`), e ha mantenuto `cur.last = this.clock.now` anche dentro `reserve` (`relay.ts:375`) senza inviare buste. Usando `cp.counter + 1` e un rinnovo `reserve` periodico (es. ogni 30s) l'attaccante monopolizza la casella per 6 ore senza inviare nessuna busta (`annaOk: 0`, `turn.wanted: {}`). |
| **`V7-01 / R-05`** *(estesa in `ab16473` con `RTC-03`)* | **CHIUSA PER MEMBRI/ESTRANEO; VARIANTE MEDIA DA PRINCIPALE BLOCCATO (`NUOVO-04`)** | Gli scenari con membro normale (`deps` o `auth`), ex membro, dispositivo bloccato di un membro ed estraneo sono tutti chiusi da `registryGapAuthors` (`evaluate.ts:727-734`). Resta aperta la variante `NUOVO-04`: `evaluate.ts:729` non controlla `!blockedOut(e)` per eventi `family: 'registry'` firmati da un dispositivo principale già **bloccato** del proprietario (`deps: [NOHASH]`), congelando `registryGaps` per sempre anche dopo `Annul`. |
| **`B7-01`** *(toccata in `4e8231b` `K-03` e `ab16473` `RTC-09` / `Annul`)* | **CHIUSA NEL CASO BASE; VARIANTE BASSA SU FRONTIERA SCARTATA (`NUOVO-07`)** | `K-03` blocca `AcceptControl` falsi verificando `rootAuthentic(x)` e `refs.length === 1`; `ab16473` corregge `Annul` prevalente e `isLinkType` (`RTC-09`). Resta la variante bassa `NUOVO-07`: `thiefRegistry` (`evaluate.ts:346-361`) cammina `prev` sulla frontiera usando `byId.get(f)` senza `inV.has(f)` e senza guardare `Annul` in assenza di `AcceptControl`. Una frontiera su evento scartato lascia `toUpdate: ['group']` anche dopo `Annul`, sbloccabile solo con un secondo `BlockDevice` a frontiera più corta. |
| **`R-02`** *(toccata in `4e8231b` `K-01`/`K-02` e `ab16473` `RTC-05`)* | **CHIUSA E NON RIAPERTA** | Le modifiche `K-01` (conferma aperta al titolare attuale di `to`), `K-02` (annullamento legato a `personOf`), e `RTC-05` (primo titolare dopo un posto vuoto per annullamento e `sameAs`, non qualsiasi successore) sono coerenti tra loro e non riaprono `R-02`. |

### 1.3 Codice modificato in `11832b1..main` privo di copertura di test

Dall'ispezione incrociata dell'intero diff `11832b1..main` contro i 26 file di test di `simulator/test/`:

| Posizione nel diff | Codice cambiato | Copertura di test esistente nel repo | Esito / Rischio |
|---|---|---|---|
| `client.ts:395` | `beyond(e)` (`noErasableFrom` su `help`, invio unico oltre il 65° testo mancante) | `T-04` (`attacco-opus-trasporto.test.ts:80`) crea **9** testi mancanti (vecchia soglia 8), non 65; `T51` (`trasporto-consegne.test.ts:190`) verifica solo `covers()`, non `help()` | **Ramo `beyond(e)` non esercitato da nessun test** dopo il cambio 8→64 |
| `client.ts:438-445` | `historyStatus` `ahead` su `roots` (`>128`) e su `identity` | Nessun test in `simulator/test/` esercita `historyStatus` con `>128` radici o catena d'identità divergente | **Non testato**; nasconde `NUOVO-05` (conteggio locale ≥ fonte divergente) |
| `client.ts:535-539` | `followInvite` modificato con `LIMITS.clockSkew` e `this.now()` | `controlli-relay.test.ts:194-205` e `trasporto-accesso.test.ts:311-313` non testano né lo skew positivo/negativo né `expiresAt > 7g` né i relay iniettati in `hints` | **Coperto solo per il caso base**; nasconde `NUOVO-03` |
| `client.ts:604-616` | `admit` fallback su `cur` (`if (!res.ok)`) e valore di ritorno | `audit-telefono.test.ts` (`TEL-05`) copre solo il caso 1 relay; nessun test per 2 relay divergenti né per `AddMember` senza effetto (es. 20 membri) | **Non testato sui casi multi-relay / fallimento** (`NUOVO-06a`) |
| `client.ts:618-623` | `mayStartSigning`: secondo ramo del creatore prima del primo `AddMember` | `audit-telefono.test.ts:197-201` crea un gruppo valido dove `st.exists && currentMembers.includes` è già vero (entra nel ramo 1); nessun test colpisce il ramo 2 né `!st.exists` | **Ramo morto sui gruppi validi**, scoperto su `CreateGroup` malformato (`NUOVO-08`) |
| `evaluate.ts:79-82` | `identityKind`: controllo `v !== 1 || schemaVersion !== 1` e `slot`/`role`/`pop` dentro `chainOf`/`incoming` | `TEL-01` testa solo `AddDevice` con firma falsa o tipo futuro `TipoFuturo@1`; nessun test esercita `v: 2` o `schemaVersion: 2` d'identità in `chainOf`/`incoming` | **Non testato direttamente** |
| `evaluate.ts:346-358` | `thiefRegistry` (`rootNote` e cammino `prev` su `d.blocks`) | Nessun test per `AcceptControl`/`Annul` con `refs.length !== 1`, né frontiera di blocco su evento `pending`/`discarded` | **Non testato**; nasconde `NUOVO-07` |
| `evaluate.ts:708-710` | `Leave` con `could.end !== null && inPast(e.id, path[could.end].id)` | `review-post-pr10.test.ts:60` testa solo il caso negativo (`!inPast`), non il ramo positivo di `Leave` conosciuto dalla rimozione | **Ramo positivo senza test esplicito** |
| `evaluate.ts:729` | `gapCands` ramo `family === 'registry'` per dispositivo principale bloccato del proprietario | `review-post-pr10.test.ts:20-48` testa solo membro normale, bloccato non proprietario, ex membro ed estraneo | **Non testato**; nasconde `NUOVO-04` |
| `evaluate.ts:1115` | `canonical()` include `rgaps` e `rauth` | Nessun test del repo asserisce `canonical()` con `registryGaps` / `registryGapAuthors` non vuoti | **Non testato nel repo** (verificato dal nostro test `P-08.2`) |
| `relay.ts:266-270` | `l.former` aggiunto a `everListed` e `joined` (`typeof u === 'string'`) | `review-post-pr10.test.ts:280` (`P-05`) copre solo l'ex membro onesto; nessun test con `former` arbitrario o non stringa | **Non testato sul caso avversario**; ha introdotto `NUOVO-01` |
| `relay.ts:352` | `reserve`: combinazione `!expired` + rinnovo `cur.last` | `T-01` copre il silenzio dopo 1 giorno, non rinnovi periodici solo via `reserve` | **Non testato su keep-alive**; lascia `NUOVO-02` |
| `invariants.ts:47-117` | `financeCheck` (`personAt`, `holdersFrom`, `PaymentVoided`, `withRole`) | Nessun test unitario in `conti.test.ts` prova i mutanti negativi sul controllo `PaymentVoided` (es. mutante B) o `holdersFrom` | **Oracolo testato solo parzialmente** (`RTC-11`) |
| `story.ts:157-162` | Ramo `st.registryGapAuthors.length` nel generatore di storie | Nessun test unitario; raggiunto solo se le partite casuali generano lacune su `auth` | **Copertura solo probabilistica** |

---

## 2. Post-Patch Validation (`RTC-01…RTC-43`, `P-03`, `TEL-01…TEL-07`)

Su un totale di **51** rilievi oggetto di verifica (`43 RTC` + `P-03` + `7 TEL`), rieseguendo i 40 PoC eseguibili su `11832b1`, `4e8231b` e `main` (e verificando i 16 per lettura sul codice e sulla specifica di `main`):

- **Chiusi:** **17** (`12 RTC` + `P-03` + `4 TEL`)
- **Chiusi in parte:** **8** (`5 RTC` + `3 TEL`)
- **Ancora aperti:** **26** (`10 RTC` eseguibili + `16 RTC` per lettura / latenti / documentali)
- **Non più applicabili:** **0**

*(Tra le altre voci di `reviews/2026-12-04-protocol-v0.7-review-decisioni.md` §§8–9 toccate nel diff: `K-01`, `K-02`, `K-03`, `T-02`, `T-03`, `T-04`, `P-08.2` sono chiuse; `T-01` è chiusa in parte da `NUOVO-02`; `T-05` è riaperta da `NUOVO-01`; `P-05` ha chiuso il caso onesto introducendo però `NUOVO-01`.)*

### 2.1 Tabella completa di validazione (`RTC-01…RTC-43`, `P-03`, `TEL-01…TEL-07`)

| ID | Gravità originale | Stato su `main` | Prova osservata (PoC su base `11832b1`/`4e8231b` → `main`, o verifica statica) |
|---|---|---|---|
| **RTC-01** | Alta | **chiuso in parte** | Il PoC originale (`reserve(b2, counter + 1e12)` + 1 giorno di silenzio) su `11832b1` falliva (`res.ok: false`), su `main` passa (`res.ok: true`, `hasEv: true`). **Ma** la causa radice resta aggirabile con rinnovo solo via `reserve` a `counter + 1` ogni 30s senza mandare buste (**`NUOVO-02`**). |
| **RTC-02** | Alta | **chiuso** | PoC `AcceptControl` falso: su `11832b1` lasciava `toUpdate: ['group']` e spesa `pending`; su `main` `toUpdate: []`, `spesaStatus: 'evaluated'`. |
| **RTC-03** | Alta | **chiuso in parte** | I 3 PoC originali (`a` membro `family:registry` + `deps`, `b` membro `auth` mancante + `wipe`, `c` ex membro/bloccato membro/estraneo) su `11832b1` fallivano (`rgaps: ['anelli del registro in attesa']`, `listExists: false`), su `main` passano (`rgaps: []`, `listExists: true`, `c1+c2+c3 = 0`). **Restano** la variante da dispositivo principale bloccato del proprietario (**`NUOVO-04`**), `AddDevice` mancante su evento del registro (`C3-22`), e la mancata guardia in `admit` (**`NUOVO-06b`**). |
| **RTC-04** | Alta | **chiuso** | PoC `a` (`Leave` tardivo post-rimozione) e `b` (concorrente onesto): su `11832b1` `pay.counts: false`, `leaveEffective: true`; su `main` `pay.counts: true`, `leaveEffective: false` (su `a`) / `rawC: []` (su `b`). |
| **RTC-05** | Alta | **chiuso** | PoC posto vuoto: su `11832b1` il secondo titolare Dario annullava `R1` (`voided: true`, `bal.mC: '100'`); su `main` Dario non annulla né fonde (`voided: false`, `bal.mC: '200'`). |
| **RTC-06** | Alta | **chiuso** | PoC `+1 ms` su `post`, `putCheckpoint` e `requestEntry`: su `11832b1` tutti rifiutati (`ok: false`); su `main` tutti accettati (`ok: true`). *(Nota: i due casi distinti scoperti in `postMailbox` ttl=1ms e purge `expire()` su skew sono tracciati come **`NUOVO-09`** e `followInvite >7g` in **`NUOVO-03`**).* |
| **RTC-07** | Media | **chiuso** | PoC `8 AddDevice + blocco`: su `11832b1` accettava `40` dispositivi; su `main` si ferma a `8`. |
| **RTC-08** | Media | **ancora aperto** *(accettato §18)* | PoC su `main`: `payOf.counts: false`, `suspC: 'a'`. Accettato e documentato nei limiti (`PROTOCOL.md:666`). |
| **RTC-09** | Media | **chiuso** | PoC tipo sconosciuto del ladro: su `11832b1` `fut.registry: 'not-a-link'`, `add.registry: 'null'`; su `main` `fut.registry: 'transparent'`, `add.registry: 'link'`. |
| **RTC-10** | Media | **chiuso** | PoC `v:2` non ammessa in `auth`/`deps`: su `11832b1` `inAuth: 'pending'`, `inDeps: 'pending'`, `gaps: ['eventi in attesa']`; su `main` entrambi `'discarded'`, `gaps: []`. |
| **RTC-11** | Media | **chiuso in parte** | PoC mutanti su `financeCheck`: su `11832b1` `f2b`, `f2c`, `mutB` tutti `true` (non rilevati); su `main` `f2b: false` e `f2c: false` (rilevati!), ma **`mutB: true` (`PaymentVoided` valido ignorato) resta aperto**, insieme ai controlli one-way su `sameAs` e fallback `pathFrom` (`invariants.ts:47, 80, 105-117`). |
| **RTC-12** | Media | **ancora aperto** | Per lettura: `Phone.codeOf` (`client.ts:584`) usa ancora `H('code', userId).slice(0, 10)` (hash veloce, non legato a invito/dispositivo). Documentato aperto in `decisioni.md §8/§9`. |
| **RTC-13** | Media | **ancora aperto** | Per lettura: nessuna specifica aggiunta per il codice breve strada B (§12) tra `11832b1..main`. |
| **RTC-14** | Media | **ancora aperto** | Per lettura: `evaluate.ts:95` verifica solo la firma su `signPub`, non valida `encKey` contro ordine basso. |
| **RTC-15** | Media | **ancora aperto** | Per lettura: nessun cambio in `PROTOCOL.md` E2 né separazione header/payload su parte fissa non corrispondente. |
| **RTC-16** | Media | **ancora aperto** | PoC su `main`: `p1: true` (il relay finto fa firmare l'`eventId` di `AddMember` al posto della challenge via `signRaw`), `rt507: true` (`checkList` pubblica lista firmata anche sotto `noSign`); `invite` e `publishList` restano fuori dal `gate`. |
| **RTC-17** | Media | **ancora aperto** | Per lettura: criteri Ed25519 non fissati in `PROTOCOL.md`. |
| **RTC-18** | Media | **ancora aperto** | Per lettura: derivazione dalle 24 parole non ancora specificata in byte/parametri. |
| **RTC-19** | Media | **ancora aperto** | Per lettura: identità del relay resta stringa libera, nessuna coppia `(url canonico, pk)`. |
| **RTC-20** | Media | **ancora aperto** | PoC `P6` su `main`: 10 richieste con due gruppi da 5 occupano i posti dell'invito e impediscono a Bruno di presentarsi (`brunoRes.ok: false`); `controlHead` ancora inutilizzato. |
| **RTC-21** | Media | **ancora aperto** | Per lettura: nessuna tabella normativa dei campi firmati degli oggetti non evento; PoP riusabile. |
| **RTC-22** | Media | **ancora aperto** | Per lettura: profilo CBOR deterministico incompleto e nessun vettore di test. |
| **RTC-23** | Media | **chiuso in parte** | PoC originale (`>128` radici mancanti e `BlockDevice` nascosto dal relay): su `11832b1` `statusRoots: 'allineato a 2 fonti'`, `statusId: 'allineato a 2 fonti'`; su `main` entrambi danno `'con lacune note'`. **Restano** due limiti: (i) con 1 solo aiutante e `dropMailbox`, l'invio singolo per `count|hash` non ritenta (`N11`, accettato in `decisioni §9`); (ii) `historyStatus` (`ahead`) resta cieco se il locale ha `count >=` fonte ma insiemi diversi (**`NUOVO-05`**). |
| **RTC-24** | Media | **ancora aperto** | Per lettura: nessun tetto in byte per singola busta in `post`, nessun controllo E8 `8 KB`/`64 KB` in `evaluate.ts`, nessun limite sul numero di buste in `postMailbox`. |
| **RTC-25** | Bassa | **ancora aperto** | PoC su `main`: con anello vero bloccato senza frontiera citato solo in `deps`, `rgaps: []` permette la firma di `L2` che al 2° blocco diventa `'null'` generando `forks: 1`. |
| **RTC-26** | Bassa | **chiuso** | PoC `erasable: ["ciao"]` e `BigInt`: su `11832b1` `erasableDiv: true`, `bigintSame: true`; su `main` entrambi `false`. |
| **RTC-27** | Bassa | **chiuso** | PoC `Annul` + `AcceptControl` in entrambi gli ordini: su `11832b1` `u1: ['group']` / `u2: ['group']`; su `main` `u1: []`, `u2: []`. |
| **RTC-28** | Bassa | **ancora aperto** | PoC `Annul` preventivo su evento di dispositivo ancora non bloccato: su `main` `seats.has('mD')` diventa `false` e `regAfter: 'transparent'` dopo il blocco successivo. |
| **RTC-29** | Bassa *(latente)* | **ancora aperto** | PoC `v:2` ammessa e oggetto senza firma: su `main` `toUpdate: ['group']`. Latente finché non esiste `v:2`. |
| **RTC-30** | Bassa *(latente)* | **ancora aperto** | PoC `Accept@2` ammessa da radice ex membro: su `main` `toUpdate: ['group']`. Latente finché non esiste schema 2. |
| **RTC-31** | Bassa | **chiuso in parte** | PoC su `main`: `knownVuln: false` (spesa con dominio `chat` ora scartata per `wantDomain`), **ma** `unknownPausesGroup: true` (tipo sconosciuto ammesso firmato con `domain: 'service'` mette in pausa `'group'`). |
| **RTC-32** | Bassa | **ancora aperto** | PoC conferma/annullamento senza effetto su `main`: vista identica a quella dell'atto efficace (`orphans: []`), né segnalazione né tracciamento in `decisioni.md`. |
| **RTC-33** | Bassa | **chiuso** | PoC `checkCarry` con posto chiamato `constructor`: su `11832b1` `threw: true`; su `main` `threw: false`, `diff: []`. |
| **RTC-34** | Bassa | **ancora aperto** | PoC doppia `wipe` + vecchia lista contatore 0: su `main` `sC().ok(g) === true` (ex membro riammesso al trasporto fino al nuovo `publishList` del proprietario). |
| **RTC-35** | Bassa | **chiuso** | PoC `wipe` sul relay: su `11832b1` `sulLog: false`; su `main` `sulLog: true` (`posted` azzerato al reset, messaggio ripubblicato). |
| **RTC-36** | Bassa | **chiuso** | PoC dispositivo in eccesso: su `11832b1` `hasWrong: true, hasRight: false`; su `main` `hasWrong: false, hasRight: true`. |
| **RTC-37** | Bassa | **ancora aperto** | Per lettura: S3 tipo oggetto fuori AAD e verifica firma esterna non definiti. |
| **RTC-38** | Bassa | **ancora aperto** | Per lettura: backup senza tag finale esplicito in S9 e limiti elenco relay. |
| **RTC-39** | Bassa | **ancora aperto** | Per lettura: §11 e `PRO_E_CONTRO.md` sottostimano ciò che il relay vede (nessuna modifica a §11). |
| **RTC-40** | Bassa | **ancora aperto** | Per lettura: contatori senza tetto massimo e nessuna regola su ritorno indietro di manifest/checkpoint. |
| **RTC-41** | Bassa | **ancora aperto** | Per lettura: oltre ai disallineamenti noti (`SIMULATORE_RISULTATI.md` ecc.), permangono 4 contraddizioni in `REGOLE_CONSOLIDATE.md` (vedi §3.2). |
| **RTC-42** | Info | **ancora aperto** | Per lettura: note implementative `T-01…T-06` non ancora convertite in guida/vettori. |
| **RTC-43** | Info | **ancora aperto** *(accettato §9/§18)* | PoC su `main` riproduce `bal.mB: '900'`. Stesso potere di `A7-04`, già dichiarato. |
| **P-03** | Alta | **chiuso** | PoC sia con nuovo dispositivo `a3` sia con nuovo membro `dora` (con orologio avanzato di 100 giorni per avere checkpoint scaduto): su `11832b1` `c1` / `c2` fallivano (`gruppo attuale`); su `main` entrambi passano (`gruppo passato`, `canSign: false`). *(Verificato anche a 31 giorni).* |
| **TEL-01** | Alta | **chiuso in parte** | Tutti i 3 test PoC dell'audit (catena sporca in casella, deposito singolo in `requestEntry`, tipo futuro d'identità) fallivano su `11832b1` e `4e8231b` e passano su `main`. **Residuo minore:** `admit` (`client.ts:605`) e `recoverWithWords` (`client.ts:666`) fanno `d.add(e)` senza filtrare con `identityKind` (attenuato perché `chainOf` e `VirtualRelay` filtrano). |
| **TEL-02** | Media | **chiuso** | PoC abbinamento incompleto + riporto interrotto: su `11832b1` e `4e8231b` firmava parzialmente (`partialSigned: true`) e raddoppiava al rilancio (`second: 2`); su `main` `partialSigned: false`, `second: 0`. |
| **TEL-03** | Media | **chiuso** | PoC `Join` pre-radice e `carryOver` con `SigningApp`: su `11832b1` e `4e8231b` portavano a `afterStatus: 'non firmare'`; su `main` `afterStatus: 'pubblica'`. |
| **TEL-04** | Bassa | **chiuso** | PoC accesso negato al `pull` della seconda difesa: su `11832b1` e `4e8231b` `stillToCompare: false, threwOnFour: false`; su `main` `stillToCompare: true, threwOnFour: true`. |
| **TEL-05** | Bassa | **chiuso in parte** | PoC `admit` con rimozione non confermata su 1 relay: su `11832b1` e `4e8231b` Dario restava fuori (`users` senza Dario); su `main` entra. **Residuo (`NUOVO-06a`):** il fallback legge la lista solo dal primo relay e fallisce sul secondo in caso di liste divergenti, e ritorna `{ ok: true }` oltre il tetto di 20 membri. |
| **TEL-06** | Bassa | **chiuso** | PoC `requestEntry` su 2 relay con il secondo ripulito: su `11832b1` e `4e8231b` `res.ok: false`; su `main` `res.ok: true` con `perRelay`. |
| **TEL-07** | Bassa | **chiuso in parte** | PoC `SigningApp` per non membro su gruppo esistente: su `11832b1` e `4e8231b` non lanciava eccezione (`threw: false`); su `main` lancia (`threw: true`). **Residuo (`NUOVO-08`):** `mayStartSigning` ritorna `true` su `CreateGroup` malformato (`!st.exists`), `false` se `CreateGroup` è firmato dalla radice, e il ramo del creatore è morto su gruppi validi. |

---

## 3. Spec-to-Code Compliance (`C3`, `M1/K2/K3`, `§9.2`, `S2/S5/S7/S8`, `I9`)

Ogni area è stata scomposta in requisiti atomici direttamente dai testi normativi di `docs/PROTOCOL.md` e `docs/REGOLE_CONSOLIDATE.md` e dalle decisioni di `reviews/2026-12-04-protocol-v0.7-review-decisioni.md`, con controllo bidirezionale (specifica → codice + reverse sweep codice → specifica) e **doppia refutazione indipendente** (una lente focalizzata sull'eseguibilità reale nel codice e l'altra scettica sulla lettera della specifica) per distinguere i veri difetti dai falsi positivi o dai limiti già dichiarati.

### 3.1 Sintesi dei verdetti per area

| Area | Requisiti atomici | `implemented` | `partial` | `contradicted` | `stronger-than-spec` | `absent` | `undecidable` | Divergenze / note principali confermate |
|---|---|---|---|---|---|---|---|---|
| **C3** *(registro, anelli, lacune)* | 30 | 22 | 5 *(C3-18,22,23,27,28)* | 0 | 1 *(C3-25)* | 1 *(C3-26 `Accolto (testo)`)* | 1 *(con C3-22)* | `registryGaps` non controllato in `admit`/firma (`NUOVO-06b`); `blockedOut` assente su `family:registry` (`NUOVO-04`); `thiefRegistry` vs `inV`/`Annul` (`NUOVO-07`); `AddDevice` mancante su anello pendente indecidibile (`C3-22`); UI `R-06` (`Accolto (testo)`) e `story.ts:waiting`. |
| **M1 / K2 / K3 + §8.1** | 59 + 5 extra | 59 *(tutti i 59)* | 0 | 0 | 1 *(X1 + RS-1)* | 0 | 2 *(U-1, U-2)* | Conformità piena sulle regole di `main` (chiusure `Leave` di `RTC-04`, testimoni, ruoli `hadBC`); restano solo 2 punti latenti (`X2` testimone opaco `Foo@2`, `X3`=`RTC-30`) e 2 silenzi minori della spec (`U-1` ordine log su "era stato membro prima", `U-2` `Accept` su target `pending`). |
| **§9.2 / K6** *(spese e pagamenti)* | 47 | 38 | 5 *(A3, B3, D2, D4, J1/J2)* | 0 | 3 *(A5, C4, R3)* | 2 *(F7, G4 UI + RTC-32)* | 2 *(A8, C5)* | `RTC-32` aperto e non tracciato in `decisioni.md`; `financeCheck` one-way su `mutB` (`RTC-11`); `sameFields` usa `personOf` invece dell'impronta letterale (ambiguità su posto vuoto con primi titolari diversi); `PaymentConfirmed` con `sameAs` fuori `refs` accettato come conferma semplice; `ExpenseDeleted` non controlla payload vuoto. |
| **S2 / S5 / S7 / S8** *(trasporto)* | 66 | 42 | 16 | 2 *(T-05/`NUOVO-01`; `followInvite`/`NUOVO-03`)* | 0 | 3 *(`C7-04` resets, `V7-11` data fonte, delay 0-30s)* | 3 *(URL/SSRF `C7-05`, N giorni, root header-only)* | **Regressione `T-05` (`NUOVO-01`)**; **aggiramento `T-01`/`V7-07` (`NUOVO-02`)**; **`followInvite` leak relay + no cap 7g (`NUOVO-03`)**; `admit` multi-relay/20 membri (`NUOVO-06a`); `postMailbox` ttl=1ms & purge skew (`NUOVO-09`); `ahead` su `<` ma diverso (`NUOVO-05`); cap 64 KB con 28×64 `noErasable` (`NUOVO-10`). |
| **I9** *(keystore, crash, ripristino)* | 36 | 25 | 4 *(R3, R11, R14d, R14e)* | 1 *(R14g = `RTC-16`)* | 1 *(R17: `TEL-07` blocco tutto gruppo)* | 3 *(R9c DB illeggibile, R14f CreateGroup, R23 UI uscita `noSign`)* | 2 *(R14h challenge, R25)* | `publishList`/`checkList` ignorano `noSign` e `gate`, `invite` bypassa `gate` (`RTC-16`); `mayStartSigning` su `CreateGroup` malformato (`NUOVO-08`); `CreateGroup` inverte ordine `-1` prima del DB rispetto a `enter()` (limite strutturale per `groupIdOf`); `I9` (blocca tutto il gruppo) vs `E9` (blocca dominio o gruppo) — scelta `TEL-07` non allineata nel testo di `E9`. |

### 3.2 Esito delle decisioni (§8–§10) e contraddizioni documentali trovate

1. **Decisioni §8–§10 verificate contro il codice:** tutte le modifiche deliberate risultano implementate come deciso, **con tre eccezioni e un disallineamento testuale**:
   - `T-05` (§8) è stata **rotta** da `P-05` (§9) inserendo `l.former` dentro `joined`;
   - `T-01` (§8) è **aggirabile** senza buste tramite `NUOVO-02`;
   - `C7-04` (`Accolto (testo)`, >3 reset al giorno → avviso `"relay anomalo"` e rallentamento) e `V7-11` (`Accolto (testo)`, data della fonte più recente accanto a `historyStatus`), `R-06` (`Accolto (testo)`, anteprima prima di `AcceptControl`/2° blocco) e `C7-05` (`Accolto (testo)`, filtri URL) restano intenzionalmente solo nel testo della specifica;
   - `TEL-05` (§10) ha lasciato il fallback mono-relay e `{ ok: true }` cieco (`NUOVO-06a`); `RTC-03` (§9) manca del blocco di firma in `admit`/client (`NUOVO-06b`) e del `!blockedOut` su `family: 'registry'` (`NUOVO-04`).
2. **Contraddizioni interne nei documenti trovate nello sweep:**
   - **`docs/REGOLE_CONSOLIDATE.md` (4 contraddizioni rispetto a `PROTOCOL.md`):**
     1. Riga 37 (`E6`): convive la vecchia regola *"with no known gaps and no missing block frontier"* insieme alla nuova *"with no REGISTRY GAPS (see C3)"* in coda al paragrafo.
     2. Riga 146 vs Riga 148 (`S5`): il testo dice `64` testi mancanti e `65th`, ma il secondo punto elenco sotto mantiene ancora *"up to 8 eventIds ... preceding the 9th missing one"*.
     3. Riga 163: cita `"T01–T73"` invece di `"T01–T95"`.
     4. Riga 183: dichiara *"All transport rules ... never executed"*, smentito da `SIMULATORE_RISULTATI.md` e dalla riga 9 dello stesso file.
   - **`docs/PROTOCOL.md` (3 tensioni minori):**
     1. `§19` riga 720 (*"L'unica parte che può crescere sono le teste di un dispositivo che produce fork"*) contraddice `S5` riga 382 e `§18` riga 663 (autori storici e `noErasable` × 64 crescono senza tetto).
     2. `I9` riga 154 (*"né mentre c'è un aggiornamento in sospeso"*, applicato a tutto il gruppo per scelta `TEL-07`) vs `E9` riga 116 (*"in quel dominio o in quel gruppo"*).
     3. `S7` riga 406 (*"più eventi radice, o una catena d'identità più lunga (o lunga uguale ma diversa)"*) esclude il caso di fonte con conteggio inferiore ma contenuto mancante (`NUOVO-05`).
   - **`reviews/2026-12-04-protocol-v0.7-review-decisioni.md`:** alle righe 10, 69 e 106 descrive ancora `R-02` come *"conferma e annullamento"* legati alla persona, superato da `K-01` (riga 125); inoltre `RTC-32` non è tracciato in nessuna tabella.

---

## 4. Rilievi nuovi, `fp-check` e test Vitest dimostrativi

### 4.1 Valutazione `fp-check` sui rilievi nuovi confermati (`NUOVO-01…NUOVO-09` + nota `NUOVO-10`)

Per ogni rilievo nuovo emerso dalle varianti o dalla verifica di conformità sono state applicate le **6 porte di `fp-check`** (1. ipotesi falsificabile, 2. raggiungibilità da attaccante/condizione realistica, 3. impatto reale — *soldi persi/spostati, gruppo bloccato, conti diversi, accesso indebito*, 4. esecuzione Vitest su `main`, 5. ricerca varianti, 6. nessuna difesa a valle che neutralizzi) insieme alle due lenti scettiche.

| ID | Gravità | Porta 2 (raggiungibilità) | Porta 3 (impatto reale) | Porta 6 (nessuna difesa a valle) | Note delle lenti (refutazione) |
|---|---|---|---|---|---|
| **`NUOVO-01`** | **Alta** | Qualsiasi utente che possa aprire un proprio gruppo sullo stesso relay | **Accesso indebito**: lettura catena d'identità della vittima (`exMate`) + `reserve` + `postMailbox` sulle sue caselle (`coMembers`) | Nessun controllo su `l.former` in `relay.ts:266-270`; anche `users` è controllato solo dall'autore del gruppo fittizio | **Sopravvive a entrambe le lenti.** Specifica S0 dice *"una lista da sola non basta"*; `P-05` doveva alimentare solo `everListed` (deposito), non `joined`. |
| **`NUOVO-02`** | **Alta** | Qualsiasi co-membro del gruppo (o estraneo via `NUOVO-01`) | **Gruppo/telefono bloccato**: impedisce per sempre a un dispositivo nuovo/rientrante di ricevere lo storico | In `relay.ts:352,364,375`, l'onesto con `cp.counter` non entra in `turn.wanted` e `reserve` rinnova `cur.last` senza buste | **Sopravvive a entrambe.** Se la cadenza non copre lo scadere dei 10m l'onesto può vincere la corsa; con polling regolare (es. 30s) il blocco è totale (0 su 6h). |
| **`NUOVO-03`** | **Media** | Membro attuale (che può firmare un `Invite` con un proprio relay) + vittima (spec. proprietario) che chiama `followInvite` | **Accesso indebito (metadati)**: scheda del gruppo, lista `users`/`former` e catena d'identità pubblicate al `sync()` sul relay estraneo; inviti accettati senza tetto 7g | `relaysOf` (`client.ts:182-186`) fonde `hints` e `st.relays` senza distinzione; `checkList` pubblica su tutti i `relaysOf` | **Sopravvive sul perimetro relay.** Sul solo tetto 7g `followInvite` vs relay: attenuato dal fatto che il relay applica 7g in `requestEntry`. |
| **`NUOVO-04`** | **Media** | Furto di un dispositivo principale del proprietario già bloccato con frontiera | **Gruppo bloccato**: `registryGaps` permanente non sbloccato da `Annul`; impedisce `checkList` dopo `wipe` e firma di decisioni nel pilota | `evaluate.ts:729` non applica `!blockedOut(e)` su `family: 'registry'` | **Attenuata da Lens 2:** C3 punto 1 nomina solo *"chi può scrivere anelli"*, senza ripetere l'eccezione *"bloccato"* scritta in `auth` e in C1/I7; l'impatto empirico resta confermato. |
| **`NUOVO-05`** | **Media** *(regola)* | Situazione naturale (>128 radici con 1 mancante ma locale >130, oppure `BlockDevice` mancante su catena con meno eventi) | **Conti diversi / fiducia sbagliata**: `historyStatus` dichiara `"allineato a 2 fonti"` con una radice o un `BlockDevice` critico mancante | Nessun controllo insiemistico né su `blocks` mancanti quando `mine.count >= his.count` | **Difetto di specifica, non bug del codice rispetto a S7:** `client.ts:440` implementa letteralmente `PROTOCOL.md:406`. |
| **`NUOVO-06`** | **Bassa** | (a) 2 relay divergenti o 20 membri; (b) `admit` con `registryGaps` non vuoto | (a) Esclusione dal 2° relay o falso `{ ok: true }` a 20 membri; (b) violazione regola E6/C3 | Nessun controllo in `admit`/`addMember`; fallback legge solo il 1° relay | **Ridimensionata da Lens 2:** su 2 relay S1 cura il trasporto al prossimo `checkList` del proprietario; resta reale la divergenza di `admit` a 20 membri e la violazione E6/C3 in `N6b`. |
| **`NUOVO-07`** | **Bassa** | Furto dispositivo principale proprietario + evento `seq` errato come frontiera + `TipoFuturo` + `Annul` | **Gruppo bloccato** (`toUpdate: ['group']` dopo `Annul`), però rimediabile con un 2° `BlockDevice` a frontiera precedente | `thiefRegistry` (`evaluate.ts:346-358`) legge `byId.get(f)` e `AC && !Annul` invece di consultare `Annul` su evento dentro frontiera | **Narrowed da Lens 2:** per frontiera `pending` I7 parla di *"posseduto"*; per `Annul` dentro frontiera c'è incoerenza interna con `hasAction` e `C2`. |
| **`NUOVO-08`** | **Bassa** | `CreateGroup` malformato (`relays: []`) o firmato dalla radice | Solo anomalia locale del `SigningApp` (gli eventi su gruppo inesistente vengono scartati da tutti) | `mayStartSigning` (`client.ts:622`) usa `!st.currentMembers.length` | Confermato eseguibile su `main` (`N7`). |
| **`NUOVO-09`** | **Bassa** | Co-membro chiama `postMailbox` con `ttl: 1`, oppure richiedente usa invito entro `clockSkew` 5m | Buste in casella che spariscono in 1 ms; richieste in sala d'attesa che spariscono al primo `expire()` prima che il proprietario le veda | `relay.ts:390` usa `ttl > 0` invece di `>= 7 * DAY`; `relay.ts:449` non estende la scadenza di `requests` | Confermato su `main` (`N13`); la parte `postMailbox` viola direttamente S7 (`"stesse verifiche di S2"`). |
| **`NUOVO-10`** *(nota spec)* | **Bassa** *(dichiarata §18)* | Gruppo con 28+ dispositivi storici ciascuno con 64 testi mancanti | Rifiuto di `putCheckpoint` (`'checkpoint troppo grande'`, `66.243 B > 64.000 B`) | `checkpointBody` taglia solo `heads`, mai `noErasable` | Già riconosciuto come limite aperto in `§18:663`; dimostra però che la riga `720` di `§19` è obsoleta dopo `T-04`. |

### 4.2 Falsi positivi / sospetti scartati dopo `fp-check` e doppia refutazione

| Sospetto esaminato | Motivo dello scarto (`fp-check` / refutazione) |
|---|---|
| **`N9`: `carryOver` con riporto precedente in quarantena ne crea un secondo se rilasciato poi** | **Falso positivo (Gate 2/6 + regola §13.2).** I riporti validi si firmano da dispositivi attivi e non bloccati; la regola §13.2 (`052bcf0`) controlla volutamente solo le spese `current` (un riporto in quarantena è escluso dai saldi; altrimenti un dispositivo bloccato del creatore impedirebbe per sempre il riporto dei debiti). Verificato in Vitest. |
| **`N11`: `help` >128 radici con 1 aiutante + `dropMailbox` non rispedisce** | **Non è un difetto nuovo (scelta esplicita in `decisioni.md §9 RTC-23`).** `historyStatus` continua a segnalare `'con lacune note'` e le radici si rimandano solo al cambio di `count|hash` per evitare cicli infiniti. |
| **`N14`: `requestEntry` accetta un dispositivo bloccato o in eccesso in sala d'attesa (`relay.ts:442`)** | **Falso positivo.** `PROTOCOL.md:356` (`S0`) stabilisce espressamente: *"in sala d'attesa decide solo se il dispositivo che chiede risulta, dalla parte accettata, di quell'utente"*. Il dispositivo bloccato non ottiene comunque accesso al relay (`S1`) né wrap. |
| **`N15`: contatore `resets` senza finestra giornaliera né alert `"relay anomalo"` (`client.ts:276`)** | **Già tracciato come `Accolto (testo)` (`C7-04`)** in `decisioni.md §2`: componente non ancora modellato nel simulatore. |
| **`N16`: `mayStartSigning` blocca tutto il gruppo su `toUpdate`; `invite`/`publishList` senza `gate`** | Il blocco su tutto il gruppo è scelta esplicita (`TEL-07`, `decisioni.md §10`, allineato a `I9:154`); `invite` e `publishList` fuori dal gate rientrano in **`RTC-16`** già classificato aperto. |
| **`N17`: `Accept(upTo)` con bersaglio `Leave`/registro, `personOf` in `sameFields`, `sameAs` assente da `refs`** | **Falsi positivi.** Tutte e tre le condotte sono conformi a `K3` (`review-06.test.ts:298`), `§9.2` (*"le stesse persone ai due capi"*) ed `E5` (*"hash assente da refs rende quel riferimento nullo"*). |
| **`N18`: `financeCheck` one-way su conferme/annullamenti (`invariants.ts`)** | Già interamente coperto da **`RTC-11`** (`ancora aperto` in parte per `mutB`, come ammesso in `decisioni.md §7 e §9`). |
| **`N8`: `registryGapAuthors` include chi ha fatto `Leave` finché occupa il posto (`evaluate.ts:733`)** | **Ambiguità documentale minore, impatto nullo.** Comportamento prudente (*fail-closed*): finché il posto non è liberato, `RemoveMember` di quel posto resta esattamente l'azione prevista da `C10`. Verificato in Vitest. |
| **`C3-22`: evento `family: 'registry'` pendente per `AddDevice non posseduto` non crea `registryGaps`** | **Indecidibile di specifica.** `C3` lega la lacuna a *"chi l'ha firmato"*, non verificabile senza la chiave del dispositivo; `C5` descrive l'attesa ma tace su `registryGaps`. |
| **Assenze UI/client** (`R-06` anteprima, lista atti cambiati post-blocco, alert fork, prompt doppioni/rimozione integrale §9.2, data fonte `V7-11`, ritardo 0-30s, filtri SSRF `C7-05`, hash lento S8, procedura uscita da `noSign`) | **Tutte scartate come bug nuovi:** marcate `Accolto (testo)` / `Aperto` (solo simulatore) o astrazioni UI/rete dichiarate in `§17`/`§18` e `decisioni.md`. |

### 4.3 Test Vitest completi che dimostrano tutti i rilievi nuovi (`NUOVO-01…NUOVO-10`)

I 12 test seguenti sono stati eseguiti con Vitest sul codice di `main` (`59e2f8a`) in un file temporaneo (poi rimosso) e sono passati 12 su 12 come dimostrazione empirica dei rilievi nuovi (oltre ai 4 test separati eseguiti per i falsi positivi `N8`–`N11` del §4.2).

```ts
import { describe, expect, test } from 'vitest';
import { H, canon } from '../src/core/hash.js';
import { checkpointBody, Phone } from '../src/sim/client.js';
import { SigningApp } from '../src/sim/keystore.js';
import { DAY, inviteMsg, LIMITS, MIN, SEC, listHash, type AccessList, type VirtualRelay } from '../src/sim/relay.js';
import type { Device } from '../src/sim/world.js';
import { entra, giro, ownChain, rete } from './rete.js';
import { trio } from './helpers.js';

const NOHASH = 'f'.repeat(32);
const sess = (d: Device, r: VirtualRelay) => r.session(d.deviceId, (m) => d.signRaw(m));
const cpDi = (r: VirtualRelay, auth: Device, target: Device, g: string) =>
  r.checkpoints(sess(auth, r), g).find((c) => c.device === target.deviceId);

describe('Rilievi nuovi verificati su main (59e2f8a)', () => {
  // NUOVO-01 [ALTA - Regressione T-05]
  // Output su main: {"idOnlyFormerLen":2,"pub":{"ok":true},"idLeakedLen":2,"res":{"ok":true},"box":{"ok":true}}
  // Output su 4e8231b: idLeakedLen: 0, res.ok: false, box.ok: false
  test('NUOVO-01: estraneo usa former in AccessList sul proprio gruppo e accede a identità, prenotazioni e casella di Anna', () => {
    const t = rete();
    const zed = t.w.user('zed');
    const z1 = zed.addDevice();
    ownChain(t.w, z1);
    const pz = new Phone(z1, t.net);
    const g2 = z1.createGroup('mZ');
    expect(pz.publishList(g2).ok).toBe(true);
    const cur = t.r1.readList(sess(z1, t.r1), g2)!;

    // Caso A: solo former (senza Anna in users) -> legge già tutta la catena d'identità di Anna via exMate
    const lOnlyFormer: AccessList = {
      groupId: g2, relayId: t.r1.id, users: [zed.userId],
      counter: cur.counter + 1, prevHash: listHash(cur), fromLink: cur.fromLink,
      former: [t.anna.userId], signer: { kind: 'device', deviceId: z1.deviceId }, sig: '',
    };
    lOnlyFormer.sig = z1.signRaw(listHash(lOnlyFormer));
    expect(t.r1.publishList(lOnlyFormer).ok).toBe(true);
    const idOnlyFormer = t.r1.readIdentity(sess(z1, t.r1), t.anna.userId);

    // Caso B: users + former -> accede anche a reserve e postMailbox sulle caselle di Anna
    const cur2 = t.r1.readList(sess(z1, t.r1), g2)!;
    const l: AccessList = {
      groupId: g2, relayId: t.r1.id, users: [zed.userId, t.anna.userId],
      counter: cur2.counter + 1, prevHash: listHash(cur2), fromLink: cur2.fromLink,
      former: [t.anna.userId], signer: { kind: 'device', deviceId: z1.deviceId }, sig: '',
    };
    l.sig = z1.signRaw(listHash(l));
    expect(t.r1.publishList(l).ok).toBe(true);

    const idLeaked = t.r1.readIdentity(sess(z1, t.r1), t.anna.userId);
    const res = t.r1.reserve(sess(z1, t.r1), t.a2.deviceId, 1e12);
    const box = t.r1.postMailbox(sess(z1, t.r1), t.a1.deviceId, {
      groupId: t.g, sender: z1.deviceId, ttl: 30 * DAY, wraps: [t.a1.deviceId], event: z1.addDeviceEvent, nonce: 'n-t05-reg',
    });
    expect(idOnlyFormer.length).toBeGreaterThan(0);
    expect(idLeaked.length).toBeGreaterThan(0);
    expect(res.ok).toBe(true);
    expect(box.ok).toBe(true);
  });

  // NUOVO-02 [ALTA - Variante V7-07 / T-01 / RTC-01]
  // Output su main: {"annaOk":0,"turnWantedKeys":[],"hasE":false}
  test('NUOVO-02: disturbatore con counter+1 rinnova solo con reserve ogni 30s senza mandare buste e blocca gli onesti', () => {
    const t = rete();
    t.r1.withhold = (_env, reader) => reader === t.b2.deviceId;
    const e = t.a1.msg(t.g, 'messaggio nascosto');
    t.net.clock.advance(SEC); t.pa1.sync(t.g);
    t.net.clock.advance(SEC); t.pb2.sync(t.g);
    t.net.clock.advance(SEC); t.pa1.pull(t.g);
    expect(t.b2.store.has(e.id)).toBe(false);

    const cp = cpDi(t.r1, t.a1, t.b2, t.g)!;
    expect(t.r1.reserve(sess(t.c1, t.r1), t.b2.deviceId, cp.counter + 1).ok).toBe(true);
    let annaOk = 0;
    for (let s = 1; s <= 180 * 6; s++) {
      t.net.clock.advance(10 * SEC);
      if (s % 3 === 0) t.r1.reserve(sess(t.c1, t.r1), t.b2.deviceId, cp.counter + 1);
      if (s % 6 === 2) {
        const r = t.r1.reserve(sess(t.a1, t.r1), t.b2.deviceId, cp.counter);
        if (r.ok) annaOk++;
      }
    }
    const turn = (t.r1 as any).s.turns.get(t.b2.deviceId);
    expect(annaOk).toBe(0);
    expect(Object.keys(turn?.wanted ?? {})).toEqual([]);
  });

  // NUOVO-03 [MEDIA - S8 followInvite]
  // Output su main: {"hasCard":true,"rogueUsers":["...anna","...bruno","...carla"],"rogueIdLen":2}
  test('NUOVO-03: followInvite su invito con relay estraneo pubblica scheda e lista sul relay estraneo e accetta scadenza >7g', () => {
    const t = rete();
    const rogue = t.net.addRelay('relay-rogue');
    const inv = t.pb1.invite(t.g, 3650);
    inv.relays = ['relay-1', 'relay-rogue'];
    inv.sig = t.b1.signRaw(inviteMsg(inv));

    expect(t.pa1.followInvite(inv)).toBe(true);
    expect(t.a1.state(t.g).relays).toEqual(['relay-1']);
    t.pa1.sync(t.g);
    expect(rogue.card(t.g)?.creator).toBe(t.anna.userId);
    expect(rogue.list(t.g)?.users).toEqual([t.anna.userId, t.bruno.userId, t.carla.userId].sort());
    expect(rogue.readIdentity(sess(t.a1, rogue), t.anna.userId).length).toBeGreaterThan(0);
  });

  // NUOVO-04 [MEDIA - Variante RTC-03 / C3]
  // Output su main: {"rgapsPrima":["anelli del registro in attesa"],"rgapsDopo":["anelli del registro in attesa"],"listExistsAfterWipe":false}
  test('NUOVO-04: dispositivo principale bloccato del proprietario + family:registry + deps mancante congela registryGaps per sempre', () => {
    const t = rete();
    const buono = t.a2.msg(t.g, 'ultimo ok');
    giro(t.all, t.g, 2);
    t.anna.block(t.a2, { [t.g]: buono.id }, t.a1);
    giro(t.all, t.g, 2);

    const veleno = t.a2.addMember(t.g, 'mFantasma', undefined, { deps: [NOHASH] });
    t.b1.add(veleno); t.a1.add(veleno); t.c1.add(veleno);
    t.anna.annul(t.a1, t.g, veleno.id);
    t.r1.wipe();
    giro([t.pa1, t.pb1, t.pc1], t.g, 2);
    expect(t.a1.state(t.g).registryGaps).toContain('anelli del registro in attesa');
    expect(t.r1.list(t.g)).toBeUndefined();
  });

  // NUOVO-05 [MEDIA di specifica - S7 historyStatus]
  // Output su main: statusRoots="allineato a 2 fonti", statusId="allineato a 2 fonti" (con cIdA.count=3 < cIdC=4)
  test('NUOVO-05: historyStatus dichiara "allineato" con < radici diverse (>128) o catena d\'identità più corta con BlockDevice mancante', () => {
    const t = rete();
    for (let i = 0; i < 129; i++) {
      const a = t.anna.rootAccept(t.a1, t.g, t.a1.state(t.g).path[0]);
      t.a1.add(a); t.b1.add(a); t.c1.add(a);
    }
    const soloAnna = t.anna.rootAccept(t.a1, t.g, t.a1.state(t.g).path[0]);
    const soloCarla1 = t.carla.rootAccept(t.c1, t.g, t.c1.state(t.g).path[0]);
    const soloCarla2 = t.carla.rootAccept(t.c1, t.g, t.c1.state(t.g).path[0]);
    t.a1.add(soloAnna); t.c1.add(soloCarla1, soloCarla2);
    t.pa1.publishCheckpoint(t.g); t.pc1.pull(t.g);
    expect(t.c1.store.has(soloAnna.id)).toBe(false);
    expect(t.pc1.historyStatus(t.g)).toBe('allineato a 2 fonti');

    const t2 = rete();
    const b3 = t2.bruno.addDevice({ slot: 3 });
    const b4 = t2.bruno.addDevice({ slot: 4 });
    t2.c1.add(b3.addDeviceEvent, b4.addDeviceEvent);
    const blkB2 = t2.bruno.block(t2.b2, {});
    t2.a1.add(blkB2); t2.b1.add(blkB2);
    t2.r1.hiddenIdentity.add(blkB2.id);
    t2.pa1.publishCheckpoint(t2.g); t2.pc1.pull(t2.g);
    const cpA = [...(t2.pc1.cps.get(t2.g)?.values() ?? [])].find((c) => c.device === t2.a1.deviceId)!;
    const cIdC = [...t2.c1.store.values()].filter((e) => e.h.family === 'identity' && e.h.groupId === t2.bruno.userId).length;
    expect(t2.c1.store.has(blkB2.id)).toBe(false);
    expect(cpA.body.identity[t2.bruno.userId].count).toBeLessThan(cIdC);
    expect(t2.pc1.historyStatus(t2.g)).toBe('allineato a 2 fonti');
  });

  // NUOVO-06 [BASSA - admit su 2 relay, tetto 20 membri, registryGaps]
  test('NUOVO-06a: admit su 2 relay con liste divergenti esclude Dario su relay-2', () => {
    const t = rete();
    const r2 = t.net.addRelay('relay-2');
    const g2 = t.a1.createGroup('mA', { relays: ['relay-1', 'relay-2'] });
    t.pa1.publishList(g2); t.pa1.sync(g2);
    entra(g2, t.pa1, t.pb1, 'mB', t.w);
    entra(g2, t.pa1, t.pc1, 'mC', t.w);
    giro([t.pa1, t.pb1, t.pc1], g2, 2);
    t.a1.removeMember(g2, 'mC');
    t.r1.wipe();
    const dario = t.w.user('dario'); const d1 = dario.addDevice(); ownChain(t.w, d1);
    const pd = new Phone(d1, t.net);
    expect(pd.requestEntry(t.pa1.invite(g2)).ok).toBe(true);
    const req = t.pa1.pendingRequests(g2).find((r) => r.userId === dario.userId)!;
    t.pa1.admit(g2, req, 'mD');
    expect(t.r1.list(g2)?.users ?? []).toContain(dario.userId);
    expect(r2.list(g2)?.users ?? []).not.toContain(dario.userId);
  });

  test('NUOVO-06a-bis: admit oltre il tetto di 20 membri restituisce ok:true senza ammettere', () => {
    const t = rete();
    for (let i = 4; i <= 20; i++) {
      const u = t.w.user('u' + i); const d = u.addDevice(); ownChain(t.w, d);
      entra(t.g, t.pa1, new Phone(d, t.net), 'm' + i, t.w);
    }
    expect(t.a1.state(t.g).currentMembers.length).toBe(20);
    const u21 = t.w.user('u21'); const d21 = u21.addDevice(); ownChain(t.w, d21);
    expect(new Phone(d21, t.net).requestEntry(t.pa1.invite(t.g)).ok).toBe(true);
    const req = t.pa1.pendingRequests(t.g).find((r) => r.userId === u21.userId)!;
    const res = t.pa1.admit(t.g, req, 'm21');
    expect(res.ok).toBe(true);
    expect(t.a1.state(t.g).currentMembers).not.toContain(u21.userId);
    expect(t.r1.list(t.g)!.users).not.toContain(u21.userId);
  });

  test('NUOVO-06b: admit firma AddMember anche con registryGaps non vuoto', () => {
    const t = rete();
    const dario = t.w.user('dario'); const d1 = dario.addDevice(); ownChain(t.w, d1);
    expect(new Phone(d1, t.net).requestEntry(t.pa1.invite(t.g)).ok).toBe(true);
    const req = t.pa1.pendingRequests(t.g).find((r) => r.userId === dario.userId)!;
    t.a1.add(t.a2.addMember(t.g, 'mX', undefined, { deps: [NOHASH] }));
    expect(t.pa1.st(t.g).registryGaps.length).toBeGreaterThan(0);
    t.pa1.admit(t.g, req, 'mD');
    expect(t.a1.state(t.g).seats.has('mD')).toBe(true);
  });

  // NUOVO-07 [BASSA - Variante P-01.3 / B7-01]
  // Output su main: {"toUpdate":["group"],"rgaps":["anelli del registro in attesa","frontiera di blocco mancante"],"bohStatus":"pending","toUpdateDopo2oBlock":[],"rgapsDopo2oBlock":["frontiera di blocco mancante"]}
  test('NUOVO-07: frontiera di blocco su evento scartato + TipoFuturo + Annul lascia toUpdate=["group"], sbloccato solo dal 2o BlockDevice', () => {
    const { w, g, anna, a1, a2, b1 } = trio();
    const buono = a2.msg(g, 'buono'); w.syncAll();
    const boh = a2.sign(g, 'registry', 'TipoFuturo', {}, []);
    const invalido = a2.msg(g, 'seq-sbagliato', { seq: (boh.h.seq ?? 0) + 99, prev: boh.id });
    w.syncAll();
    expect(b1.state(g).events.get(invalido.id)?.status).toBe('discarded');
    anna.block(a2, { [g]: invalido.id }, a1);
    anna.annul(a1, g, boh.id);
    w.syncAll();
    expect(b1.state(g).toUpdate).toEqual(['group']);
    expect(b1.state(g).registryGaps).toContain('frontiera di blocco mancante');

    anna.block(a2, { [g]: buono.id }, a1);
    w.syncAll();
    expect(b1.state(g).toUpdate).toEqual([]);
    expect(b1.state(g).registryGaps).toContain('frontiera di blocco mancante');
  });

  // NUOVO-08 [BASSA - Variante TEL-07 / E9]
  test('NUOVO-08: mayStartSigning restituisce true su CreateGroup malformato (!st.exists)', () => {
    const t = rete();
    const gBad = t.a1.createGroup('mA', { relays: [] });
    expect(t.a1.state(gBad).exists).toBe(false);
    const app = new SigningApp(t.pa1);
    app.enter(gBad);
    expect(t.pa1.mayStartSigning(gBad)).toBe(true);
    const ev = app.sign(gBad, () => t.a1.msg(gBad, 'firmato su gruppo inesistente'));
    expect(t.a1.store.has(ev.id)).toBe(true);
  });

  // NUOVO-09 [BASSA - postMailbox ttl=1ms & clockSkew purge in requestEntry]
  test('NUOVO-09: postMailbox accetta ttl=1ms e requestEntry nello skew di 5m viene subito rimosso da expire()', () => {
    const t = rete();
    const rShort = t.r1.postMailbox(sess(t.c1, t.r1), t.b1.deviceId, {
      groupId: t.g, sender: t.c1.deviceId, ttl: 1, wraps: [t.b1.deviceId], event: t.c1.addDeviceEvent, nonce: 'ttl1ms',
    });
    expect(rShort.ok).toBe(true);
    t.net.clock.advance(2);
    expect(t.r1.takeMailbox(sess(t.b1, t.r1)).length).toBe(0);

    const inv = t.pa1.invite(t.g, 7);
    const dario = t.w.user('dario'); const d1 = dario.addDevice({ slot: 1 }); ownChain(t.w, d1);
    t.net.clock.advance(7 * DAY + 2 * MIN);
    const reqRes = new Phone(d1, t.net).requestEntry(inv);
    expect(reqRes.ok).toBe(true);
    expect((t.r1 as any).s.requests.filter((r: any) => r.userId === dario.userId).length).toBe(1);
    expect(t.pa1.pendingRequests(t.g).filter((r) => r.userId === dario.userId).length).toBe(0);
  });

  // NUOVO-10 [NOTA SPEC - Cap 64KB checkpoint con 28 dispositivi x 64 noErasable]
  // Output su main: {"bytes":66243,"limit":64000,"put":{"ok":false,"why":"checkpoint troppo grande"}}
  test('NUOVO-10: 28 dispositivi x 64 noErasable superano 64KB e il relay rifiuta putCheckpoint', () => {
    const t = rete();
    const body = checkpointBody(t.a1.store, t.g, t.a1.state(t.g));
    for (let i = 0; i < 28; i++) {
      const devId = H('dev-x', i);
      body.heads[devId] = [H('head-x', i)];
      body.noErasable[devId] = Array.from({ length: 64 }, (_, k) => H('ne', i, k));
    }
    expect(canon(body).length).toBeGreaterThan(LIMITS.checkpointBytes);
    const mio = t.r1.checkpoints(sess(t.a1, t.r1), t.g).find((c) => c.device === t.a1.deviceId)!;
    const put = t.r1.putCheckpoint(sess(t.a1, t.r1), {
      groupId: t.g, device: t.a1.deviceId, counter: mio.counter + 1, at: t.net.clock.now, ttl: 90 * DAY, wraps: t.pa1.recipients(t.g), body,
    });
    expect(put).toMatchObject({ ok: false, why: 'checkpoint troppo grande' });
  });
});
```
