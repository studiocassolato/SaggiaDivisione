# Red Team Report — Agente Avversario 1 (Core, Identità, Registro di controllo) — SaggiaDivisione v0.7 (`4462029`)

**Data:** 4 dicembre 2026, 12:10 CET (`Europe/Rome`, UTC+1)  
**Target analizzato:** `/agent/repos/SaggiaDivisione` su `origin/main` (`4462029`)  
**Ambito:** Livelli 0–1 (`E1`–`E9`, `copies.ts`, `hash.ts`, `crypto.ts`, `evaluate.ts`), Livello 2 — Identità e Blocchi (`I1`–`I8`, `evalIdentity`, `acceptedSet`), Livello 3 — Registro di controllo (`C0`–`C10`, `C3`, `C5`, `C6`, `C7`, `C8`, `C10`).

---

## Sintesi Esecutiva

L'analisi avversaria e l'esecuzione di PoC sul simulatore v0.7 hanno portato alla luce **8 vulnerabilità nuove** (o escalation critiche con PoC riproducibili), suddivise in **2 Critiche**, **4 Alte** e **2 Medie**:

| ID | Gravità | Livello / Regola | File e righe | Titolo sintetico |
|---|---|---|---|---|
| **RT1-01** | **CRITICO** | Livello 0 (`E2`, `C0`, `E6`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:218-245, 302-311`, `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts:9-12` | Avvelenamento di `byId` tramite singolo evento con `id !== eventIdOf(h)` o `h` malformato: **scarto definitivo di eventi onesti (`discarded`)** e **crash `TypeError`** |
| **RT1-02** | **CRITICO** | Livelli 0–2 (`E9`, `C6`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:208, 280, 293, 582-585` | **Rottura totale della convergenza** tra client vecchi e nuovi su versioni d'intestazione (`v: 2`) non ammesse dal registro |
| **RT1-03** | **ALTO** | Livelli 1–2 (`C3`, `C5`, `I7`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:467-476` | **Paradosso non-monotono in `C3` ("chi sapeva viene dopo")**: approvare un anello `T` con `AcceptControl(T)` (o secondo blocco con frontiera) annulla sia `T` sia l'anello onesto `A1` che prima vinceva, ribaltando il registro a favore di un ramo concorrente `A2` |
| **RT1-04** | **ALTO** | Livelli 0–2 (`E6`, `E7`, `I7`, `C3`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:286-315, 350-356, 389-409`, `/agent/repos/SaggiaDivisione/simulator/src/sim/story.ts:148` | **Denial-of-Service permanente sul Registro di Controllo (`knownGaps`)**: qualsiasi estraneo, ex-membro o dispositivo bloccato può paralizzare per sempre le decisioni del proprietario |
| **RT1-05** | **ALTO** | Livelli 2–3 (`E9`, `M2`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:591-601` | **Bypass di `E9` su `Leave` futuro (`Leave@2`)**: un estraneo, un ex-membro o un dispositivo già bloccato può mettere in pausa l'intero gruppo (`toUpdate = ['group']`) |
| **RT1-06** | **ALTO** | Livelli 0–2 (`E9`, `C0`, `C6`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:74-75, 232-238, 263-271, 535-538, 561-564` | Assenza di controllo versione su `CreateGroup` (`v`, `schemaVersion`) e `evalIdentity` (`v`), sostituzione distruttiva di `DEFAULT_ALLOWED` con stringhe iterabili in `CreateGroup.payload.allowed`, e crash su `Object.create(null)` in `SetAllowedTypes` |
| **RT1-07** | **MEDIO** | Livello 0 (`E6`, `Join`) | `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts:86-98, 122-127`, `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:613, 646` | Troncatura silenziosa a 16 teste (`st.heads.slice(0, 16)`) in `rootSign` quando invocato su una `Replica` o dispositivo con catena interrotta, e assenza di validazione strutturale sugli eventi `Join` |
| **RT1-08** | **MEDIO** | Livello 2 (`C8`, `C10`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:535-560` | Corruzione dello stato di `relays` in `SetRelays` / `CreateGroup` (elementi non-stringa, duplicati `['r1', 'r1']`, blocco irreversibile su `relays: []`) e stringhe vuote / primitive in `memberId` e `userId` |

---

## Dettaglio Tecnico, PoC Riproducibili e Fix Consigliati

---

### RT1-01 [CRITICO] — Avvelenamento di `byId` tramite singolo evento con `id !== eventIdOf(h)` o `h` malformato: scarto definitivo di eventi onesti (`discarded`) e crash `TypeError`

- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:218-245`
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:302-311`
  - `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts:9-12`
- **Descrizione della vulnerabilità:**
  In `evaluate.ts:218-222`:
  ```ts
  const byId = new Map<Hash, Ev>();
  for (const e of input) {
    const old = byId.get(e.id);
    byId.set(e.id, old === undefined ? cleanCopy(e) : mergeCopies(old, e, copySigOk) ?? old);
  }
  ```
  Quando in `input` compare una **singola** copia per un dato `e.id` (`old === undefined`), `cleanCopy(e)` viene inserito in `byId` **senza verificare né `wellFormed(e.h)` né `e.id === eventIdOf(e.h)`**.
  Inoltre, alla riga 240, solo gli eventi con `e.h.family !== 'identity' && e.h.groupId === groupId` entrano in `members` e vengono controllati da `wellFormed(h)` e `sigOk(e)` (righe 292–297). Gli altri elementi restano però in `byId`!
  Questo apre **due attacchi critici**:
  1. **Avvelenamento di dipendenza mancante e scarto definitivo (`status: 'discarded'`) di eventi onesti:**
     Supponiamo che un evento onesto `m2` citi in `prev`, `auth`, `deps` o `refs` l'hash `m1.id` di un evento onesto che la replica non ha ancora ricevuto.
     Un attaccante invia un evento contraffatto `fake` con `fake.id = m1.id` (senza ovviamente conoscere una preimmagine SHA-256, semplicemente mettendo `id: m1.id` nell'involucro o in memoria prima della verifica) e `fake.h` con `groupId: 'altro'` (o `seq: 99`, o `family: 'members'` se `m1` era un anello `auth`).
     - Alla riga 303: `const p = byId.get(h.prev)` trova `fake`! E poiché `fake.h.groupId !== groupId` (o `fake.h.seq !== m2.h.seq - 1`), **scarta `m2` (`status: 'discarded'`, `'seq diverso da prev.seq+1 (E6)'` / `'cita un evento di un altro gruppo (C0)'`)** anziché metterlo in attesa (`status: 'pending'`, `'mancano dati'`)!
     - Anche quando `m1` e `m2` sono entrambi nel gruppo, se un evento onesto `m2` cita in `prev` o `auth` un evento `m1` dello stesso gruppo il cui header in `byId` ha campi corrotti, `m2` viene scartato o manda in crash il valutatore.
  2. **Crash `TypeError` non gestito durante la valutazione di `prev`, `auth` o `CreateGroup`:**
     - Se `badPrev = { id: m1.id, h: { v: 1, groupId: 'altro', signer: null }, sig: 'x' }` (o anche con `groupId: g` se `m1.id > m2.id`, così `m2` viene valutato nel ciclo `for (const e of members)` prima di `m1`!), alla riga 304 `p.h.signer.kind` lancia **`TypeError: Cannot read properties of null (reading 'kind')`**.
     - Se un qualsiasi elemento in `input` ha `h: null` e `erasable: 'x'`, `cleanCopy(e)` (`copies.ts:10`) lancia `TypeError: Cannot read properties of null (reading 'erasableHash')`; se ha `h: null` e `erasable: undefined`, `evaluate.ts:234` (`e.h.family`) lancia `TypeError: Cannot read properties of null (reading 'family')`.

- **PoC riproducibile (verificato con Vitest):**
  ```ts
  const w = new World();
  const anna = w.user('anna'), bruno = w.user('bruno');
  const a1 = anna.addDevice({ slot: 1 }), b1 = bruno.addDevice({ slot: 1 });
  const g = a1.createGroup('mA');
  a1.addMember(g, 'mB', bruno);
  w.syncAll();
  const m1 = b1.msg(g, 'primo');
  const m2 = b1.msg(g, 'secondo'); // m2.h.prev === m1.id

  // 1. Scarto indebito di m2 (invece di pending 'mancano dati'):
  const fake: any = { id: m1.id, h: { v: 1, groupId: 'altro', signer: { kind: 'device', deviceId: b1.deviceId }, deps: [], auth: null, refs: [], family: 'members', type: 'MessageCreated', schemaVersion: 1, payload: {} }, sig: 'x' };
  const st = evaluate([...a1.store.values(), fake, m2], g);
  // Output: st.events.get(m2.id) === { id: '...', status: 'discarded', why: 'seq diverso da prev.seq+1 (E6)' }

  // 2. Crash TypeError su p.h.signer.kind:
  const badPrev: any = { id: m1.id, h: { v: 1, groupId: 'altro', signer: null }, sig: 'x' };
  evaluate([...a1.store.values(), badPrev, m2], g);
  // Lancia: TypeError: Cannot read properties of null (reading 'kind')
  ```

- **Fix consigliato:**
  1. In `cleanCopy(e)` (`copies.ts:9`), proteggere l'accesso a `e.h`: `if (!e || !e.h || typeof e.h !== 'object') return e;`.
  2. In `evaluate.ts:302-311`, considerare un evento citato `p = byId.get(h.prev)` o `a = byId.get(h.auth)` o `c` in `[h.prev, h.auth, ...h.deps, ...h.refs]` come "presente" per i controlli strutturali `E6`/`C0` **solo se `p` stesso è ben formato e autentico (`wellFormed(p.h) && sigOk(p) === true`)** (altrimenti `p` non è un vero evento e chi lo cita deve semplicemente restare `'pending'` in `complete()`).

---

### RT1-02 [CRITICO] — Rottura totale della convergenza tra client vecchi e nuovi su versioni d'intestazione (`v: 2`) non ammesse dal registro (`E9` / `C6`)

- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:208, 280, 293, 582-585`
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:111`
  - `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md:41`
- **Descrizione della vulnerabilità:**
  La regola normativa `E9` (`PROTOCOL.md:111`) stabilisce:
  > *"Versione d'intestazione (`version`, `suite`) che il registro non ammette: i byte non sono un evento del gruppo e si scartano, **per i client vecchi come per quelli nuovi**."*
  Tuttavia, in `evaluate.ts`:
  - Alla riga 293:
    ```ts
    if (!knownVersions.has(h.v)) { laterVersion.push(e); set('pending', 'versione intestazione sconosciuta'); continue; }
    ```
  - E alle righe 582–585:
    ```ts
    for (const e of laterVersion) {
      if (allowed.has('v:' + e.h.v)) { toUpdate.add('group'); views.set(e.id, { id: e.id, status: 'pending', why: 'versione ammessa ma sconosciuta: aggiornare' }); }
      else views.set(e.id, { id: e.id, status: 'discarded', why: 'versione intestazione non ammessa' });
    }
    ```
  Il controllo `allowed.has('v:' + e.h.v)` viene eseguito **solo** per gli eventi in `laterVersion` (cioè quelli la cui versione `h.v` è *sconosciuta* al client!).
  Se un membro firma un evento con `v: 2` in un gruppo in cui il proprietario **non ha mai ammesso `'v:2'`** nel registro:
  - Un client con `knownHeaderVersions: [1]` lo **scarta** (`status: 'discarded'`, saldo `0`).
  - Un client aggiornato con `knownHeaderVersions: [1, 2]` **non controlla mai `allowed.has('v:2')`**, lo **valuta come valido (`status: 'evaluated'`)** e lo applica ai saldi!
  Questo rompe completamente il determinismo e la convergenza dei saldi tra repliche del gruppo.

- **PoC riproducibile (verificato con Vitest):**
  ```ts
  const w = new World();
  const anna = w.user('anna'), bruno = w.user('bruno');
  const a1 = anna.addDevice({ slot: 1 }), b1 = bruno.addDevice({ slot: 1 });
  const g = a1.createGroup('mA');
  a1.addMember(g, 'mB', bruno);
  w.syncAll();
  // Il proprietario NON ha ammesso 'v:2' nel registro!
  const expV2 = b1.expense(g, 'mB', 500, { mA: 500 }, 'EUR', { v: 2 });
  const evs = [...a1.store.values(), expV2];

  const stOld = evaluate(evs, g, { knownHeaderVersions: [1] });
  const stNew = evaluate(evs, g, { knownHeaderVersions: [1, 2] });
  // stOld: status = 'discarded', balances = {}
  // stNew: status = 'evaluated', balances = { EUR: { mA: '-500', mB: '500' } }  <-- DIVERGENZA TOTALE DEI SALDI!
  ```

- **Fix consigliato:**
  Dopo la costruzione del registro efficace e del `Set` `allowed` (riga 569), verificare per **ogni** evento che `allowed.has('v:' + e.h.v)` sia vero (anche quando `knownVersions.has(e.h.v)` è `true`!). Poiché un anello `SetAllowedTypes` con `v: 2` potrebbe essere quello che ammette `'v:2'`, solo una versione `v` già ammessa dagli anelli precedenti sul registro efficace (o `v: 1` di default) può essere usata.

---

### RT1-03 [ALTO] — Paradosso non-monotono in `C3` ("chi sapeva viene dopo"): approvare un anello `T` con `AcceptControl(T)` annulla sia `T` sia l'anello onesto `A1` che prima vinceva, facendo vincere un ramo concorrente `A2`

- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:467-476`
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:168-175, 195`
- **Descrizione della vulnerabilità:**
  In `evaluate.ts:467-476`, l'algoritmo `C3` (`experiments.c3 === 'knowledge'`) seleziona il prossimo anello del registro così:
  ```ts
  let cand: Ev[] = children.get(cg.id) ?? [];
  while (cand.length) {
    // concorrenti veri = candidati che non hanno nessun altro candidato nel proprio passato
    const minimal = cand.filter((c) => !cand.some((o) => o !== c && inPast(o.id, c.id))).sort((a, b) => (a.id < b.id ? -1 : 1));
    if (minimal.length > 1) registryForks.push(path[path.length - 1].id);
    const win = minimal[0];
    path.push(win);
    // chi conosceva il vincitore viene dopo di lui; chi non lo conosceva resta su un ramo nullo
    cand = [...(children.get(win.id) ?? []), ...cand.filter((c) => c !== win && inPast(win.id, c.id))];
  }
  ```
  Consideriamo la seguente situazione reale con tre anelli candidati `T`, `A1`, `A2` aventi lo stesso predecessore efficace `cg` e con gli `eventId` ordinati come **`A1.id < A2.id < T.id`**:
  1. Il dispositivo `a2` della proprietaria firma un anello onesto `T` (`auth: cg`), poi `a2` viene bloccato senza frontiera (`block(a2, {})`). Di conseguenza `T` diventa **senza azione (`transparent`)**, ma resta nel grafo valutato `V` ed è una testa in `st.heads`.
  2. Il dispositivo `a1` della proprietaria vede `T` (che è senza azione, quindi la testa del registro efficace su `a1` è ancora `cg`) e firma un nuovo anello `A1`. Per la regola `E6`, `A1` ha `auth = cg` e include `T.id` in `deps` (`inPast(T.id, A1.id) === true`).
  3. Nel frattempo, un altro dispositivo `a3` della proprietaria (offline rispetto a `a1` e `a2`) aveva firmato un anello concorrente `A2` (`auth: cg`, `deps: []`), con `A1.id < A2.id < T.id`.
  4. **Prima di `AcceptControl(T)`:** `T` è trasparente; i candidati figli di `cg` sono `[A1, A2]`. Nessuno dei due conosce l'altro, quindi `minimal = [A1, A2]`. Poiché `A1.id < A2.id`, **vince `A1`**, il registro efficace è `[cg, A1]` e `A2` è nullo.
  5. **La proprietaria approva `T` con le 24 parole (`AcceptControl(T)`)** (o pubblica un secondo `BlockDevice` con frontiera `T`) per dare effetto anche a `T`:
     - Ora `T` ha azione (`hasAction(T) === true`), quindi i candidati figli di `cg` sono **`[T, A1, A2]`**.
     - Nel calcolo di `minimal`: `A1` viene **escluso da `minimal`** perché conosce `T` (`inPast(T.id, A1.id) === true`)!
     - Restano in `minimal` solo **`[T, A2]`**!
     - Nello spareggio tra `T` e `A2`, poiché `A2.id < T.id`, **vince `A2`**!
     - Al passo 3, poiché né `T` né `A1` conoscono `A2`, **sia `T` sia `A1` vengono scartati come `nullLinks`!**
  - **Paradosso:** Approvare `T` (che precedeva causalmente `A1`) distrugge sia `T` sia `A1` (che aveva l'hash più basso di tutti, `A1.id < A2.id`) e fa vincere il ramo rivale `A2`!
  - **Variante offensiva per il ladro (controesempio alla risposta su `F-02`):** Se un ladro su `a2` (non ancora bloccato) pubblica un anello `T` con `T.id` alto su un ramo o prima che `a1` firmi `A1` (in modo che `T ∈ past(A1)` e `effParent(A1) = effParent(T)`), il ladro **impedisce ad `A1` di entrare in `minimal`** e fa vincere `A2` anche se `A1.id < A2.id`!

- **PoC riproducibile (verificato con Vitest):**
  ```ts
  const w = new World();
  const anna = w.user('anna');
  const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 }), a3 = anna.addDevice({ slot: 3 });
  const g = a1.createGroup('mA');
  w.syncAll();
  const cg = a1.state(g).path[0];
  let T: any, A2: any, A1: any;
  for (let i = 0; i < 200; i++) {
    const cand = a2.addMember(g, 'mT_' + i, undefined, { auth: cg, prev: null, seq: 0, deps: [], detached: true });
    if (cand.id > 'c0000000000000000000000000000000') { T = cand; break; }
  }
  for (let i = 0; i < 200; i++) {
    const cand = a3.addMember(g, 'mA2_' + i, undefined, { auth: cg, prev: null, seq: 0, deps: [], detached: true });
    if (cand.id > '60000000000000000000000000000000' && cand.id < '90000000000000000000000000000000') { A2 = cand; break; }
  }
  for (let i = 0; i < 200; i++) {
    const cand = a1.addMember(g, 'mA1_' + i, undefined, { auth: cg, prev: null, seq: 0, deps: [T.id], detached: true });
    if (cand.id < '40000000000000000000000000000000') { A1 = cand; break; }
  }
  const blk = anna.block(a2, {});
  const baseEvs = [...a1.store.values(), blk, T, A1, A2];
  const stBefore = evaluate(baseEvs, g);
  const ac = anna.acceptControl(a1, g, T.id);
  const stAfter = evaluate([...baseEvs, ac], g);
  // Ids: A1 = 04d4dd < A2 = 75d3b0 < T = f77b51
  // stBefore.path: ['cg', 'A1'], nullLinks: ['A2']
  // stAfter.path:  ['cg', 'A2'], nullLinks: ['A1', 'T']  <-- AcceptControl(T) ha annullato sia T sia A1!
  ```

- **Fix consigliato:**
  In `C3`, ogni componente causale (o catena di candidati `T -> A1`) compete contro i candidati ad essa incomparabili (`A2`) usando il **minimo `eventId` raggiungibile nella propria componente** (qui `min(T.id, A1.id) = A1.id < A2.id`), oppure ordinando prima per componente minimale in cui il rappresentante di spareggio di un minimale `m` è `min { x.id | x ∈ cand, x === m || inPast(m.id, x.id) }`. In tal modo l'aggiunta di un predecessore `T` davanti ad `A1` non indebolisce mai il peso di spareggio di `A1` rispetto a un ramo concorrente disgiunto `A2`.

---

### RT1-04 [ALTO] — Denial-of-Service permanente sul Registro di Controllo (`knownGaps`): qualsiasi estraneo, ex-membro o dispositivo bloccato può paralizzare per sempre le decisioni del proprietario (`E6`, `E7`, `I7`, `C3`)

- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:286-315, 350-356, 389-409`
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/story.ts:148`
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:104, 168, 182`
- **Descrizione della vulnerabilità:**
  La regola `C3` / `E6` (`PROTOCOL.md:104, 182`) vieta al proprietario di firmare nuovi anelli del registro finché la replica ha lacune note (`st.knownGaps.length > 0`) o frontiere di blocco mancanti (`story.ts:148`).
  In `evaluate.ts`, `knownGaps` viene popolato in tre modi che **chiunque** (anche un estraneo mai stato nel gruppo, un ex-membro rimosso o un dispositivo già bloccato) può attivare **in modo permanente e irrecuperabile**:
  1. **Vettore A — Evento firmato da un estraneo o da un dispositivo bloccato con `deps` inesistente (`evaluate.ts:350-356`):**
     Poiché `K1` (appartenenza al gruppo) e `I7` (blocco dispositivo) vengono valutati solo dopo il livello 0–1, un dispositivo valido di un utente **estraneo** (o un dispositivo già bloccato con frontiera = `CreateGroup`) può firmare un evento con `groupId`, `auth: cg.id`, `deps: ['00000000000000000000000000000000']`. Al livello 0 `selfState` diventa `'evaluated'`, `complete()` restituisce `false`, e `knownGaps.add('eventi in attesa')` resta attivo per sempre!
  2. **Vettore B — Catena `prev` che cita un evento `discarded` dello stesso dispositivo (`evaluate.ts:302-305, 350-356`):**
     Anche se **nessun evento manca** (la replica possiede il 100% degli eventi!), un attaccante firma `evBad` (`seq: 0, prev: null`, ma con 17 `deps`, quindi `status: 'discarded', why: 'troppi deps/refs'`), e poi firma `evNext` (`seq: 1, prev: evBad.id`, formalmente valido).
     Alla riga 304, `evNext` controlla solo `p.h.seq === h.seq - 1` senza verificare che `p` (`evBad`) non sia `discarded`! Quindi `evNext` ottiene `selfState = 'evaluated'`, ma `complete(evNext.id)` è `false` (perché `evBad` è `discarded`), lasciando `evNext` in `status: 'pending', why: 'mancano dati'` e `knownGaps = ['eventi in attesa']` per sempre, pur non mancando alcun evento! *(Nota: nel PoC 3B, se `evBad` aveva 17 `deps` verso id inesistenti, è `evBad` a essere scartato e `evNext` a restare `pending` se `evNext.id > evBad.id`)*.
  3. **Vettore C — `BlockDevice` di un qualsiasi membro con frontiera fittizia (`evaluate.ts:394-399`):**
     Quando un membro (non il proprietario!) blocca un proprio dispositivo indicando `frontiers: { [groupId]: 'hash_inesistente' }`, `acceptedSet(dev)` esegue `if (!fe || !inV.has(f)) knownGaps.add('frontiera di blocco mancante')`. Un membro malevolo può così bloccare per sempre il registro del proprietario senza che il proprietario possa mai recuperare quell'hash inesistente né rimuovere il membro!

- **PoC riproducibile (verificato con Vitest):**
  ```ts
  const w = new World();
  const anna = w.user('anna'), estraneo = w.user('estraneo');
  const a1 = anna.addDevice({ slot: 1 }), e1 = estraneo.addDevice({ slot: 1 });
  const g = a1.createGroup('mA');
  w.syncAll();
  const mOut = e1.msg(g, 'attacco', { deps: ['00000000000000000000000000000000'] });
  const st = evaluate([...a1.store.values(), e1.addDeviceEvent, mOut], g);
  // Output: st.knownGaps === ['eventi in attesa']
  ```

- **Fix consigliato:**
  1. Separare `knownGaps` del **registro di controllo** (anelli del proprietario in attesa o frontiere mancanti di dispositivi *principali del proprietario*) dalle lacune dei contenuti dei membri: solo una lacuna sul registro o su una frontiera di un dispositivo principale del proprietario deve impedire al proprietario di firmare nuovi anelli (`C3`).
  2. Se un evento cita nel proprio passato causale un evento già posseduto e `discarded`, anch'esso non potrà mai diventare completo e non deve generare `'eventi in attesa'`.
  3. Non segnare `'eventi in attesa'` per eventi firmati da dispositivi bloccati fuori frontiera o da utenti che non hanno alcun `AddMember`/`Rebind` nel registro.

---

### RT1-05 [ALTO] — Bypass di `E9` su `Leave` futuro (`Leave@2`): un estraneo, un ex-membro o un dispositivo già bloccato può mettere in pausa l'intero gruppo (`toUpdate = ['group']`)

- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:591-601`
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:114-116`
- **Descrizione della vulnerabilità:**
  Secondo `E9` (`PROTOCOL.md:114-116`), un evento di tipo/schema sconosciuto della famiglia `members` mette "da aggiornare" il gruppo o il dominio **solo se è ammesso dal registro ed è efficace (valido di base e non in sospeso)**, così che *"un ex membro o un dispositivo rubato non possono"* mettere in pausa i client.
  Per gli eventi in `K` (riga 692), `evaluate.ts` controlla `if (b.ok && b.opaque && !inQ(e.id) ...)`.
  Invece per `Leave` (`evaluate.ts:591-601`):
  ```ts
  for (const e of memberEvents) {
    if (e.h.type !== 'Leave' || e.h.domain !== 'service') continue;
    const u = userOf(e)!;
    const known = knownMember.has(tk(e));
    if (!known && allowed.has(tk(e))) toUpdate.add('group');
    const iv = known && e.h.signer.kind === 'device' && u !== owner && !blockedOut(e) ? intervalAt(u, anchorOf(e)) : undefined;
  ```
  La riga 597 (`if (!known && allowed.has(tk(e))) toUpdate.add('group');`) viene eseguita **incondizionatamente** prima di verificare `e.h.signer.kind === 'device'`, `u !== owner`, `!blockedOut(e)` e `intervalAt(u, anchorOf(e)) !== undefined`!
  Pertanto, se nel gruppo è ammesso `Leave@2`:
  - un **estraneo totale** (mai stato membro del gruppo),
  - un **ex-membro** già rimosso, oppure
  - un **dispositivo rubato e già bloccato con frontiera = `CreateGroup`**
  può firmare un `Leave@2` e forzare `toUpdate = ['group']` su tutti i client v1, bloccando l'operatività dell'intero gruppo anche dopo il blocco del dispositivo rubato!

- **PoC riproducibile (verificato con Vitest):**
  ```ts
  const w = new World();
  const anna = w.user('anna'), estraneo = w.user('estraneo');
  const a1 = anna.addDevice({ slot: 1 }), e1 = estraneo.addDevice({ slot: 1 });
  const g = a1.createGroup('mA');
  a1.setAllowed(g, ['Leave@2']);
  w.syncAll();
  const lv = e1.leave(g, { schemaVersion: 2 });
  const st = evaluate([...a1.store.values(), e1.addDeviceEvent, lv], g);
  // Output: st.toUpdate === ['group'] (causato da un estraneo mai ammesso nel gruppo!)
  ```

- **Fix consigliato:**
  In `evaluate.ts:596-600`, verificare prima le condizioni di efficacia del firmatario (`const eligible = e.h.signer.kind === 'device' && u !== owner && !blockedOut(e) && intervalAt(u, anchorOf(e)) !== undefined;`) e aggiungere `toUpdate.add('group')` solo se `eligible && !known && allowed.has(tk(e))`.

---

### RT1-06 [ALTO] — Assenza di controllo versione su `CreateGroup` (`v`, `schemaVersion`) e `evalIdentity` (`v`), sostituzione distruttiva di `DEFAULT_ALLOWED` con stringhe iterabili in `CreateGroup.payload.allowed`, e crash su `Object.create(null)` in `SetAllowedTypes`

- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:74-75, 232-238, 263-271, 535-538, 561-564`
- **Descrizione della vulnerabilità:**
  1. **`CreateGroup` non controlla `v === 1` né `schemaVersion === 1` (`evaluate.ts:232-238, 263-271`):**
     `cgOk` verifica `wellFormed(cg.h)` (che accetta qualsiasi intero positivo `v >= 1` e `schemaVersion >= 1`), ma non controlla né `knownVersions.has(cg.h.v)` né `knownRegistry.has(tk(cg))`. Un `CreateGroup` con `v: 99, schemaVersion: 99` viene interpretato con le regole della versione 1 in violazione di `E9`.
  2. **`evalIdentity` non controlla `e.h.v === 1` (`evaluate.ts:74-75`):**
     `evalIdentity` controlla `e.h.schemaVersion !== 1`, ma non controlla `e.h.v !== 1`. Un `AddDevice` o `BlockDevice` con versione d'intestazione sconosciuta `v: 99` viene applicato invece di essere scartato (`E9`).
  3. **Sostituzione distruttiva di `DEFAULT_ALLOWED` e crash in `CreateGroup` / `SetAllowedTypes` (`evaluate.ts:537, 561-563`):**
     - Alla riga 537: `for (const t of p.allowed ?? DEFAULT_ALLOWED) allowed.add(t);`.
       - Se `p.allowed` è un numero o un oggetto `{}`: lancia **`TypeError: (p.allowed ?? DEFAULT_ALLOWED) is not iterable`**.
       - Se `p.allowed` è una stringa (es. `"abc"`): in JavaScript le stringhe sono iterabili, quindi `allowed` viene popolato con `'a'`, `'b'`, `'c'` e **perde tutti i `DEFAULT_ALLOWED`**, invalidando ogni spesa, messaggio e pagamento del gruppo!
       - Se `p.allowed` è un array con elementi non-stringa (es. `[123, null]`), inserisce valori non-stringa in `st.allowed`.
     - Alla riga 562 (`SetAllowedTypes`): `for (const t of p.add) allowed.add(String(t));`. Se `p.add` contiene un oggetto senza prototipo (`Object.create(null)`) o con `{ toString: null }`, `String(t)` lancia **`TypeError: Cannot convert object to primitive value`**.

- **Fix consigliato:**
  - In `evalIdentity`: aggiungere `if (e.h.v !== 1) continue;`.
  - In `cgOk`: aggiungere `if (!knownVersions.has(cg.h.v) || !knownRegistry.has(tk(cg))) return false;`.
  - In `CreateGroup` (riga 537) e `SetAllowedTypes` (riga 562): partire sempre con `DEFAULT_ALLOWED` in `allowed`, e iterare su `p.allowed` / `p.add` solo se `Array.isArray(...)`, aggiungendo solo elementi `typeof t === 'string'`.

---

### RT1-07 [MEDIO] — Troncatura silenziosa a 16 teste (`st.heads.slice(0, 16)`) in `rootSign` e assenza di validazione strutturale sugli eventi `Join` (`E6`)

- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts:86-98, 122-127`
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:613, 646`
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:104`
- **Descrizione della vulnerabilità:**
  1. In `world.ts:90-92`:
     ```ts
     if (o.deps === undefined && st.heads.length > 16 && on instanceof Device && on.user === this) { on.join(groupId); st = on.state(groupId); }
     const h: Header = {
       v: o.v ?? 1, groupId, signer: this.rootSigner(), deps: o.deps ?? st.heads.slice(0, 16),
     ```
     Quando `rootSign` viene chiamato passando come `on` una `Replica` che non è un `Device` di `this` (es. `const heal = new Replica()` in `invariants.ts:165-176`, oppure un dispositivo di `this` il cui ultimo evento `prev` è in attesa o scartato per cui i `Join` generati da `on.join(groupId)` restano `pending` e non riducono `st.heads`), `rootSign` **tronca silenziosamente `deps` alle prime 16 teste (`st.heads.slice(0, 16)`)**!
     Se la radice del proprietario firma in quel modo un anello del registro quando ci sono >16 teste, l'anello omette le teste oltre la sedicesima, violando `E6` (*"Gli anelli del registro ... coprono sempre tutte le teste, anche quando li firma la radice"*) e rischiando di diventare rivale (e quindi nullo o di rendere nulli anelli onesti) in `C3`.
  2. In `evaluate.ts:613-646`, gli eventi `Join` (`domain: 'service', type: 'Join'`) non subiscono alcuna validazione di schema (possono avere `refs` non vuoti, `erasableHash`, `payload` arbitrario) e vengono inclusi in `clean` (riga 646) agendo da **testimoni `K3`** per rilasciare il motivo `b` di altri utenti.

- **Fix consigliato:**
  - In `world.ts:90`, impedire a `rootSign` di firmare anelli del registro se `st.heads.length > 16` non è stato ridotto a `<= 16` da un dispositivo valido e attivo dello stesso utente.
  - In `evaluate.ts`, richiedere che un `Join` abbia `e.h.refs.length === 0` e `e.h.erasableHash === undefined`.

---

### RT1-08 [MEDIO] — Corruzione dello stato di `relays` in `SetRelays` / `CreateGroup` (`C8`) e mancanza di validazione sui tipi degli elementi (`C10`)

- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:535-560`
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:202, 206-211`
- **Descrizione della vulnerabilità:**
  Alle righe 535–560 di `evaluate.ts`:
  ```ts
  if (l === cg) {
    seats.set(String(p.memberId), { memberId: String(p.memberId), holder: owner, createdWithoutUser: false, firstAssign: cg.id });
    relays = Array.isArray(p.relays) ? p.relays.slice(0, 2) : [];
  ...
  } else if (l.h.type === 'SetRelays' && Array.isArray(p.relays)) {
    const nw: string[] = p.relays;
    const shares = nw.some((r) => relays.includes(r));
    const removes = relays.some((r) => !nw.includes(r));
    if (nw.length >= 1 && nw.length <= 2 && shares && (!removes || l.h.signer.kind === 'root')) { relays = nw.slice(); eff = true; }
  }
  ```
  1. **Elementi non-stringa e duplicati in `relays`:** Né `CreateGroup` né `SetRelays` verificano `nw.every(r => typeof r === 'string' && r.length > 0)` né l'assenza di duplicati (`new Set(nw).size === nw.length`). Un `SetRelays` con `relays: ['relay-1', 'relay-1']` o `relays: ['relay-1', 12345 as any]` o `relays: ['relay-1', null as any]` viene accettato come efficace (`eff = true`) e corrompe `st.relays`.
  2. **Blocco permanente dei relay se `CreateGroup` ha `relays: []`:** Se `CreateGroup` viene creato con `p.relays = []` (o non-array), `relays` parte vuoto (`[]`). Da quel momento `shares = nw.some(r => relays.includes(r))` è sempre `false`, rendendo **impossibile per sempre** (anche con la radice del proprietario!) impostare un relay con `SetRelays`.
  3. **`CreateGroup.payload.memberId` non verificato come stringa:** Se `p.memberId` in `CreateGroup` è `Object.create(null)`, `String(p.memberId)` lancia `TypeError: Cannot convert object to primitive value`; se è `undefined`, crea un posto `"undefined"`.

- **Fix consigliato:**
  - In `cgOk` (`evaluate.ts:263`), verificare che `typeof cg.h.payload?.memberId === 'string' && cg.h.payload.memberId.length > 0` e che `Array.isArray(cg.h.payload?.relays)` contenga 1 o 2 stringhe distinte non vuote.
  - In `SetRelays` (`evaluate.ts:556`), verificare `nw.every(r => typeof r === 'string' && r.length > 0) && new Set(nw).size === nw.length`.
