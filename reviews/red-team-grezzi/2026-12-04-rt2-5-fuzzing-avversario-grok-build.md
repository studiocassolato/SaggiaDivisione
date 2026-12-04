# Unità Red Team 5 — Adversarial Fuzzing & Property-Based Testing (`SaggiaDivisione`)

- **Target:** `/agent/repos/SaggiaDivisione` (`origin/main` @ `d6494af`, post-PR #10, v0.7)
- **Data esecuzione:** 4 dicembre 2026 (Europe/Rome, UTC+1)
- **Baseline verificata prima del fuzzing:** `npm test` verde (`22` file, `292` test passati)
- **Pulizia finale repo:** tutti i file temporanei di test rimossi; `git status` pulito, nessun commit su `main`.

---

## 1. Statistiche reali delle campagne eseguite (Seed base: `20261205`)

Tutte le campagne sono state eseguite in Vitest + `fast-check` con generatori personalizzati e oracoli indipendenti (`strongDomainCheck`), applicando `property-based-testing`, `mutation-testing` concettuale e `fp-check` (shrink & verify deterministico).

| Campagna | Target | Partite (`numRuns`) | Tempo | Copertura chiave registrata | Esito / Violazioni |
|---|---|---:|---:|---|---|
| **C1** | Multi-dispositivo su stesso slot (`§7`/`I5`), ladro multi-dispositivo, blocchi parziali/progressivi (`I7`), riammissioni (`RemoveMember` -> `AddMember`/`Rebind`), `carryOver` | `240` | `4.18 s` | `slotCollisions=240`, `multiThiefRuns=91`, `carryChecked=133` | `240/240` passate dopo eliminazione di 1 artefatto del test (`bClean` `simple` su `carryOver` ridotto a 19 ops) |
| **C2** | Eventi malformati firmati da proprietario (`principal` & `root`), `B7-01`, `Join` >16 teste, `v: 2`, copie ostili, arrivo permutato su `VirtualRelay` | `240` | `19.55 s` | `ownerMalformed=1059`, `b701Triggered=3`, `relayDeliveries=1395`, `joinOver16=115` | `240/240` passate sul profilo generale; per la bassa probabilità di combinazioni esatte `B7-01` (`3/240`), esposta **Deep 1** mirata |
| **C3** | Trasporto ad alta entropia: `SigningApp` crash/restore DB, multi-relay + `SetRelays` con `migration()`, rientri, `BlockDevice`, >8 `noErasable`, collisioni slot, `withhold`/`dropMailbox`/`rollback`/`wipe` | `120` | `61.08 s` | `crashes12=24`, `crashes23=25`, `dbRestores=6`, `reEnrols=5`, `rejoins=51`, `relayMigrations=61`, `noErasableOver8=18`, `slotCollisions=44` | `120/120` passate su `migration()` ordinata (dopo aver distinto 2 artefatti di test: `has(q)` con `blockedDevs` e `SetRelays` distruttivo senza `migration()`) |
| **C4** | Audit oracoli (`invariants.ts` vs `strongDomainCheck` con 3 mutanti) + non-regressione `Accept` su spese disgiunte | `200` + `3` mutanti | `0.84 s` | `acceptProps=200`, `3/3` mutanti iniettati | `acceptProps`: `200/200` passate; **lacuna critica in `financeCheck`: `0/3` mutanti rilevati** (`strongDomainCheck`: `3/3`) |
| **Deep 1** (`fuzz` + `1A..1D`) | `B7-01` × `AcceptControl` falsi/annullati × `TipoFuturo` × `v: 2` non ammesso (`E6`/`E9`) | `3` (stop al 1° fail) + `4` PoC | `53 ms` (`6` shrink) | Esaurisce tutte le combinazioni `B7-01` / `v:2` / `AcceptControl` / `Annul` | **4 bug reali isolati** (**RT5-01 .. RT5-04**) |
| **Deep 2** (`fuzz` + `2A..2F`) | `Phone.posted` su `wipe`/`rollback`, `listSeen`, `noSign` + `publishList`, `reserve`/`lapsed`, `>128` radici + `dropMailbox`, alert su `excess` | `1` (stop al 1° fail) + `6` PoC | `99 ms` (`2` shrink) | Copre tutti i 6 edge-case di trasporto/keystore | **6 bug reali isolati** (**RT5-05 .. RT5-10**) |
| **Deep 3** | Pagamenti `P3`/`P4`: `sameAs` + `PaymentVoided` + `Rebind` + `neverHeldRule` + `Accept` a catena | `400` | `3.75 s` | `logicalMerged=38`, `rebinds=475` | `400/400` passate (`0` violazioni su `zeroSum`, `financeCheck`, convergenza e pagamenti logici) |
| **Deep 4** | `evalIdentity` & `CreateGroup` con `slot`/`role`/`v`/`pop`/`frontiers` ostili | `400` | `0.16 s` | `400` storie con identità ostili | `400/400` passate (emerge tolleranza permissiva di `BlockDevice.payload.frontiers` non oggetto in `evalIdentity`, senza crash né divergenza) |
| **Suite PoC finale** | Verifica deterministica minima di tutti i rilievi su `origin/main` | `11` PoC | `8.03 s` | `10` bug + `3` mutanti `invariants.ts` | **`11/11` riprodotti deterministicamente su `main`** |

---

## 2. Rilievi verificati (Shrink & Verify / `fp-check`)

Classificazione adottata:
- **Simulatore**: bug nell'implementazione TypeScript in `/agent/repos/SaggiaDivisione/simulator/src/`.
- **Protocollo + Simulatore**: il comportamento emerge da un punto scoperto/ambiguo delle regole in `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md` / `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md` oltre che dal simulatore.
- **Oracolo (`invariants.ts`)**: cecità di `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts` verso bug reali.

### Tabella riassuntiva

| ID | Classe | Severità | Target su `main` | Sintesi |
|---|---|---|---|---|
| **RT5-01** | Simulatore | **CRITICO** | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:318` | `thiefRegistry` accetta un `AcceptControl` falso senza firma root né completezza -> DoS permanente `toUpdate: ['group']` |
| **RT5-02** | Simulatore | **ALTO** | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:318` | `AcceptControl` autentico seguito da `Annul` (`C2`) su `TipoFuturo` bloccato lascia comunque `toUpdate: ['group']` per sempre |
| **RT5-03** | Protocollo + Simulatore | **ALTO** | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:514`, `E9`+`C3` | `TipoFuturo` reso trasparente da `B7-01` spezza `effParent` degli anelli onesti sopra di esso (`nullLinks`) -> perdita silenziosa membri su v0.7 vs v0.8 |
| **RT5-04** | Simulatore | **CRITICO** | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:340,381,656` | Evento `v: 2` non ammesso citato in `auth`/`deps` da un membro resta `'pending'` invece di scartarsi (`E6`) -> DoS permanente su `registryGaps` |
| **RT5-05** | Simulatore | **ALTO** | `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:235,260,514` | `Phone.posted` non azzerato su `reset`/`wipe()` -> eventi mai più ripubblicati sul log del relay per 89 giorni |
| **RT5-06** | Protocollo + Simulatore | **MEDIO** | `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:442,521`, `S1` | `Phone.listSeen` sovrascritto al ribasso dopo rollback -> loop perpetuo di alert `"lista vecchia"` su tutti gli altri client |
| **RT5-07** | Simulatore | **ALTO** | `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:439,514,533` | Telefono in stato `noSign` (`I9`) firma e pubblica comunque liste d'accesso (`AccessList`) via `checkList`/`publishList` |
| **RT5-08** | Protocollo + Simulatore | **MEDIO** | `/agent/repos/SaggiaDivisione/simulator/src/sim/relay.ts:346`, `S7` | `lapsed` condiviso per `userId` blocca il 2° dispositivo onesto dello stesso utente su un `counter` fermo dopo 60s |
| **RT5-09** | Protocollo + Simulatore | **ALTO** | `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:375,414`, `S5`/`S7` | Oltre 128 eventi radice (`roots.ids` assente): `helped` senza `counter` causa perdita permanente su busta persa e `historyStatus()` dichiara falsamente `"allineato"` |
| **RT5-10** | Simulatore | **BASSO/UX** | `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:255` | Dispositivo in collisione di slot (`excess`, `I5`) mostra falso avviso `"potresti essere stato spostato o rimosso"` |
| **RT5-11** | Oracolo (`invariants.ts`) | **ALTO (QA)** | `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts:35-198` | `financeCheck` cieco a `3/3` classi di bug sui pagamenti; `checkStory` cieco a `toUpdate`/`registryGaps`, divergenze `not-a-link` e blocco del proprietario |

---

### Dettaglio dei bug con PoC minimi deterministici

#### RT5-01 [CRITICO · Simulatore] — `thiefRegistry` si fida di un `AcceptControl` non autenticato (`evaluate.ts:318`)
- **Causa:** in `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:318`:
  ```ts
  const taken = members.some((x) => x.h.type === 'AcceptControl' && x.h.family === 'registry' && x.h.signer.kind === 'root' && x.h.signer.userId === owner && x.h.refs?.[0] === e.id);
  ```
  `members` è letto prima di `wellFormed`, `sigOk` e `complete`. Qualsiasi attaccante privo della chiave root di Anna può fabbricare un finto `AcceptControl` con `sig: 'firma-fasulla'` puntato a un `TipoFuturo` firmato da un dispositivo bloccato del proprietario (`B7-01`). `fakeAC` viene poi scartato a riga 344, ma `taken` è già risultato `true`, attivando `toUpdate.add('group')` a riga 360 e bloccando le firme dell'intero gruppo.
- **PoC minimo (riprodotto in `7 ms`):** `a2` (`principal`) firma `TipoFuturo`; Anna blocca `a2` con frontiera prima di `TipoFuturo`; si inietta `fakeAC` con `id = eventIdOf(fakeH)` e `sig = 'firma-fasulla'`. Risultato: `st.events.get(fakeAC.id).status === 'discarded'`, ma `st.toUpdate` vale `['group']`.

#### RT5-02 [ALTO · Simulatore] — `AcceptControl` + `Annul` su `TipoFuturo` bloccato lascia `toUpdate: ['group']` (`evaluate.ts:318`)
- **Causa:** per `C2`, `Annul` batte sempre `AcceptControl` (*"Annul always beats AcceptControl, and is forever"*). Tuttavia `thiefRegistry` (`evaluate.ts:318`) verifica solo la presenza di `AcceptControl` senza escludere gli eventi in `Annul` autentici della radice.
- **PoC minimo (riprodotto in `4 ms`):** `a2` firma `TipoFuturo`, Anna blocca `a2` prima di `TipoFuturo`, poi firma `anna.acceptControl(a1, g, future.id)` e successivamente `anna.annul(a1, g, future.id)`. Risultato: `st.toUpdate` resta `['group']` e `future.status === 'pending'`.

#### RT5-03 [ALTO · Protocollo + Simulatore] — `TipoFuturo` trasparente per `B7-01` spezza `effParent` degli anelli onesti (`evaluate.ts:514`, `E9` + `C3`)
- **Causa:** `REGOLE_CONSOLIDATE.md` (`E9`) definisce un tipo di registro sconosciuto firmato da un dispositivo principale bloccato fuori frontiera come *"a link without action: evaluated, citable, annullable, never 'needs update'"*. Per `C3`, un anello senza azione è **trasparente** (`effParent` risale al padre). In `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:514`, però, `effParent` verifica `if (!isLink(p)) return null;` dove `isLink` richiede `REGISTRY_LINK_TYPES.includes(p.h.type) && knownRegistry.has(tk(p))`. Un anello onesto `AddMember(carla)` scritto da `a1` (o client v0.8) con `auth = future.id` diventa `'null'` (`nullLinks`) su v0.7 mentre resterebbe `'link'` su v0.8, senza nemmeno segnalare `toUpdate`.
- **PoC minimo (riprodotto in `5 ms`):** confronto tra Caso A (`a2` scrive `TipoFuturo`, `a1` scrive `AddMember('mC', carla)` con `auth: fut.id, deps: [fut.id]`, Anna blocca `a2` prima di `fut`) e Caso B (identico ma con `RemoveMember('mInesistente')` al posto di `TipoFuturo`). Nel Caso B `AddMember(carla)` è `'link'` e Carla entra (`currentMembers` la contiene); nel Caso A `AddMember(carla)` diventa `'null'` e Carla sparisce dal gruppo.

#### RT5-04 [CRITICO · Simulatore] — Evento `v: 2` non ammesso citato da `v: 1` lascia `registryGaps` bloccato per sempre (`evaluate.ts:340, 381, 656`)
- **Causa:** in `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:340`, gli eventi con `v` sconosciuto vanno in `laterVersion` con `selfState = 'pending'` e vengono marcati `'discarded'` solo alla riga 656, **dopo** la chiusura transitiva E6 (righe 375–391) e la costruzione di `registryGaps` (riga 423). Un membro qualunque (`bruno`) può inviare `v2Ev` (`v: 2`, non ammesso) e `citeV2` (`v: 1`, `auth: v2Ev.id`): `v2Ev` risulta `'discarded'`, ma `citeV2` resta per sempre `'pending'` (`'mancano dati'`) generando `registryGaps = ['anelli del registro in attesa']`, paralizzando ogni futura decisione del proprietario (`E6`/`E9`).
- **PoC minimo (riprodotto in `3 ms`):** `b1` (membro) firma `v2Ev` (`v: 2`, `SetAllowedTypes`) e `citeV2` (`v: 1`, `MessageCreated`, `auth: v2Ev.id`). Risultato: `st.events.get(v2Ev.id).status === 'discarded'`, `st.events.get(citeV2.id).status === 'pending'`, `st.registryGaps === ['anelli del registro in attesa']`.

#### RT5-05 [ALTO · Simulatore] — `Phone.posted` non azzerato dopo `reset` / `wipe()` (`client.ts:235, 260, 514`)
- **Causa:** `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:235-239` evita di ripubblicare un evento in `push()` se `this.posted.get(r.id + '|' + e.id) - now > DAY`. Quando `pull()` riceve `res.reset === true` (riga 260, dopo `rollback()` o nuova epoch) o `checkList()` rileva `!l` dopo `wipe()` (riga 514), `this.posted` non viene ripulito per quel relay: l'evento resta assente dal log per 89 giorni.
- **PoC minimo (riprodotto in `25 ms`):** `a1` pubblica lista ed evento `m1` (`pa1.push(g)`), `r1.wipe()`, avanza 1 giorno, `pa1.sync(g)`: `r1.read` dal log per `b1` non contiene `m1`.

#### RT5-06 [MEDIO · Protocollo + Simulatore] — `Phone.listSeen` sovrascritto al ribasso dopo rollback (`client.ts:442, 521`, `S1`)
- **Causa:** dopo rollback del relay da `counter = 2` a `counter = 0`, `a1` (`principal`) ripubblica la lista con `counter = cur.counter + 1 = 1` (regola S1: solo la radice può saltare) e in `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:442` sovrascrive `this.listSeen.set(k, 1)`. Gli altri client (`b1`) conservano `listSeen = 2`, entrando in loop infinito di alert `"il relay relay-1 è tornato a una lista vecchia"` a ogni `sync()`, mentre `a1` perde traccia del rollback.
- **PoC minimo (riprodotto in `44 ms`):** `a1` pubblica liste 0, 1, 2; `b1.sync(g)` vede 2; `r1.rollback(snap0)`; `pa1.sync(g)` porta la lista a 1; `pb1.sync(g)` ai giri successivi a rete calma continua a emettere `pb1.alerts === ['il relay relay-1 è tornato a una lista vecchia']`.

#### RT5-07 [ALTO · Simulatore] — Telefono in stato `noSign` (`I9`) continua a firmare `AccessList` (`client.ts:439, 514`)
- **Causa:** `SigningApp` mette `phone.noSign.add(g)` quando rileva un ripristino di DB vecchio (`I9`: *"sign NOTHING... EVERY device signature goes through the signing process"*). `Phone.invite()` e `Phone.signed()` lo rispettano, ma `Phone.publishList()` (`/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:439`), richiamato anche automaticamente da `checkList()` (`514, 533`), firma liste d'accesso con `this.d.signRaw(listHash(l))` ignorando `this.noSign.has(g)`.
- **PoC minimo (riprodotto in `3 ms`):** snapshot `SigningApp`, `app.sign()` con `m1`, `app.restore(bkp)`, `app.restart()` (`pa1.noSign.has(g) === true`); dopo `r1.wipe()`, `pa1.sync(g)` ripubblica una `AccessList` firmata da `a1`.

#### RT5-08 [MEDIO · Protocollo + Simulatore] — `lapsed` su `(userId, target, counter)` blocca un 2° device onesto dello stesso utente (`relay.ts:346`, `S7`)
- **Causa:** in `/agent/repos/SaggiaDivisione/simulator/src/sim/relay.ts:346` (come da regola `S7`: *"60 s without progress ⇒ it lapses and the same user cannot reserve the same counter again"*), la chiave in `lapsed` è `${me}|${target}|${counter}` per utente (`userId`), non per dispositivo. Se `a1` inizia o prenota una risposta per `b1` su `counter = K`, si ferma/disconnette per >60s prima che `b1` pubblichi un `counter` maggiore, e `a2` (secondo dispositivo onesto di Anna) prova a subentrare, `reserve` rifiuta anche `a2`.
- **PoC minimo (riprodotto in `25 ms`):** `a1` prenota la casella di `b1` su `cpB.counter`, avanzano `61 * SEC`, `pa2.pull(g); pa2.help(g)` ritorna `0`.

#### RT5-09 [ALTO · Protocollo + Simulatore] — Oltre 128 radici: perdita permanente e falso `historyStatus()` (`client.ts:375, 414`, `S5`/`S7`)
- **Causa:** quando gli eventi radice superano 128, `checkpointBody` omette `roots.ids`.
  1. `Phone.help()` (`/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:375`) traccia la consegna radice in `helped` come `${c.device}|radici|${e.id}` **senza `${c.counter}`**. Se la busta in casella fallisce (`dropMailbox`, quota, scadenza), `a1` non rimanderà mai più quell'evento nemmeno a fronte di nuovi checkpoint di `b1` con `roots.count` ancora inferiore.
  2. `Phone.historyStatus()` (`client.ts:414`) controlla `(c.body.roots.ids ?? []).some(...)` ignorando `c.body.roots.count` e `c.body.roots.hash`, dichiarando falsamente `'allineato a una sola fonte'` invece di `'con lacune note'`.
- **PoC minimo (riprodotto in `7.91 s`):** 129 eventi radice sincronizzati; 130° evento radice `rLast` nascosto sul log (`withhold`), primo `help` perso con `dropMailbox = true`; nei `sync()` successivi senza guasti `b1.store.has(rLast.id) === false`, ma `pb1.historyStatus(g) === 'allineato a una sola fonte'`.

#### RT5-10 [BASSO/UX · Simulatore] — Dispositivo in `excess` riceve falso avviso `"rimosso"` (`client.ts:255`)
- **Causa:** quando un utente crea un dispositivo sullo stesso slot di uno già attivo (`evalIdentity.access === 'excess'`), `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts:255` non verifica `this.ident().access(this.me) === 'excess'` e mostra l'alert `"accesso negato da relay-1: potresti essere stato spostato o rimosso, chiedi un nuovo invito a un membro"`.
- **PoC minimo (riprodotto in `8 ms`):** `b2` aggiunto su slot 1 (collisione con `b1`) fa `pb2.sync(g)`. Risultato: `access === 'excess'`, alert contiene `'potresti essere stato spostato o rimosso'`.

---

## 3. Audit dell'oracolo `invariants.ts` (Mutation Testing concettuale)

In Campagna 4 e `ORACLE-01/02/03` abbiamo verificato **3 difetti reali iniettati** nel dominio pagamenti contro `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts`:

1. **Mutante A — Posto ex-occupato rimasto vuoto (`RemoveMember`):** pagamento registrato verso `mC` svuotato (`createdWithoutUser === false`, `holder === null`), forzato a contare senza conferma del futuro occupante. `financeCheck` (`L78`: `if (holder === null) return true;`) ritorna `[]` (**sfuggito**); `strongDomainCheck` lo cattura.
2. **Mutante B — `PaymentVoided` valido ignorato:** pagamento confermato `pOk`, seguito da `PaymentVoided` valido di `b1`, ma forzando `rv.voided = false` e `counts = true`. `financeCheck` (`L63`) si fida di `rv.voided` e ritorna `[]` (**sfuggito**); `strongDomainCheck` verifica i `PaymentVoided` dai dati grezzi e lo cattura.
3. **Mutante C — `PaymentConfirmed` con `rawReasons: ['b']` rilasciata da `Accept` (`K3`/`roleSeat`):** `c1` fa `Leave`, poi `confirm` con vecchio `auth`, poi `a1` rilascia `cConf` con `Accept`; si forza `counts = true` sul pagamento. `financeCheck` (`L80`) guarda solo i dati grezzi senza `rawReasons`/`hadBC` e ritorna `[]` (**sfuggito**); `strongDomainCheck` lo cattura.

Inoltre, l'analisi di `checkStory` (`/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts:95-198`) evidenzia tre lacune aggiuntive:
- Non controlla `fin.toUpdate.length === 0` né `fin.registryGaps.length === 0` dopo il blocco (cieco a **RT5-01**, **RT5-02**, **RT5-04**).
- `honestLinks` (`L170`) esclude `not-a-link`, rendendo `checkStory` cieco a **RT5-03**.
- `"Chi cita non paga"` (`L136`) esclude il proprietario (`d.user === s.owner`) e non verifica blocchi su dispositivi `simple` del proprietario né attribuzione per `userId` o irreversibilità di `MessageDeleted`.

---

## 4. Falsi positivi scartati via `fp-check` durante la campagna

Durante il ciclo di shrink e verifica sono stati isolati e scartati **3 falsi positivi di test/generatore** (non bug del codice):
1. **Campagna 1 (`carryOver`):** `bClean` poteva cadere su un dispositivo `simple` di Bruno (`b2`) per chiamare `addMember` su `gNew`, che `evaluate()` scarta correttamente per `C1`. Risolto filtrando `bClean` tra i soli `principal`.
2. **Campagna 3 (`deliveredToAll`):** `has(q)` escludeva erroneamente `blockedDevs.has(q.d)`, facendo risultare non consegnato un evento ricevuto da `b1` *prima* del blocco. Allineato a `/agent/repos/SaggiaDivisione/simulator/test/trasporto-random.test.ts:70`.
3. **Campagna 3 (migrazione relay senza `migration()`):** chiamare `SetRelays(['relay-1','relay-2'])` e subito `rootSign(..., SetRelays(['relay-2']))` senza `push()` né `migration()` viola `S8`, isolando `pa1` su `relay-2` mentre gli altri restano su `relay-1`. Risolto subordinando la rimozione di `relay-1` a `pa1.migration(g, 'relay-1', 'relay-2')`.
4. **Campagna 3 / P4 (`neverHeldRule` in `PaymentVoided`):** verificato su `REGOLE_CONSOLIDATE.md` (`P4`, riga 135) che il `PaymentVoided` di un terzo prima di `F` su un posto mai assegnato è voluto dalla specifica (*"any member may void a payment involving it"*).
