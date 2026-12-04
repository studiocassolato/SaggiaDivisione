# Report Red Team 2 — Quarantena, Versioni, Spese e Pagamenti (SaggiaDivisione v0.7)

**Data:** 4 dicembre 2026, 11:55 CET (`Europe/Rome`, UTC+1)  
**Target:** `origin/main` (`4462029` / codice `8122dee`, Protocollo v0.7)  
**Ambito:**
1. **Livello 4 — Quarantena e Membri (`K1`–`K4`, `M1`–`M3`)**
2. **Oggetti con versioni (`§9.1`, `buildObjects`, `resolve`)**
3. **Spese, Pagamenti e Saldi (`§9.2`, `financeCheck`)**

Tutti i 7 rilievi (`RT2-01`..`RT2-07`, con 8 scenari d'attacco) sono **nuovi** rispetto a `N-01`..`N-06` in `/agent/repos/SaggiaDivisione/reviews/2026-12-04-protocol-v0.7-review-grok-build.md` e sono stati **riprodotti e verificati con test Vitest eseguibili** nel simulatore.

---

## Sintesi Esecutiva

| ID | Gravità | Area | File e righe | Titolo sintetico |
|---|---|---|---|---|
| **RT2-01** | **CRITICO** | `§9.2` Pagamenti / Quarantena | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:855-862, 878, 885, 894` | Cortocircuito `inQ(r.id)` in `regExcl`: una registrazione in quarantena ma fuori schema o con `seen` falso bypassa `absent()`, abilita conferme/fusioni `sameAs` illecite e spacca retroattivamente i pagamenti al rilascio con `Accept` |
| **RT2-02** | **ALTO** | `E9`, `M2` (`Leave`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:592-600` | `Leave` con `schemaVersion` sconosciuto ammesso (`Leave@2`) non verifica `K1`, `I7` (`!blockedOut`) né `M2`: un estraneo, un ex-membro o un dispositivo rubato già bloccato congela l'intero gruppo (`toUpdate: ['group']`) |
| **RT2-03** | **ALTO** | `M1`, `M2`, `I7`, `K2(b)` | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:598, 603, 637, 697` · `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:132, 220-222` | Auto-revoca unilaterale di `Leave` tramite `BlockDevice` del proprio dispositivo: chi è uscito rientra da solo in `currentMembers` e sblocca retroattivamente senza `Accept` spese, conferme e annullamenti post-`Leave` |
| **RT2-04** | **ALTO** | `K1`, `K2(c)`, `K3` | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:622-628, 675-685` · `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:229` | Auto-certificazione `K1`: un estraneo mai aggiunto dal proprietario può auto-firmarsi un `AddMember` (`not-a-link`) per ottenere `baseValid: true` ed entrare nei saldi con un singolo `Accept` |
| **RT2-05** | **ALTO** | `M3`, `P4`, `K3` (`roleSeat` vs `neverHeldRule`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:697, 868-872, 900, 910` · `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:244, 322` | Asimmetria tra `roleSeat` e `neverHeldRule`: una registrazione di pagamento verso un posto senza utente (`M3`) firmata da un ex-membro in quarantena `(b)`/`(c)` e rilasciata con `Accept` si auto-conferma violando `K3` |
| **RT2-06** | **MEDIO** | `§9.1` (`buildObjects`) | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:761-784` | Cortocircuito `inQ(e.id)` in `buildObjects`: versioni in quarantena ma strutturalmente invalide (`ExpenseCreated` con `refs`, `MessageEdited` di non-autore, madri invalide) vengono mostrate come `'in sospeso'` (rilasciabili) anziché col difetto permanente |
| **RT2-07** | **MEDIO** | `§17` (`financeCheck`) | `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts:35-71` | `financeCheck` è un oracolo puramente aritmetico che si fida di `x.current` e `pay.counts` calcolati da `evaluate()`: non rileva pagamenti non confermati ma marcati `counts: true` né selezioni errate di versioni nel DAG |

---

## Dettaglio Tecnico, Riferimenti e PoC

### RT2-01 [CRITICO] — Cortocircuito `inQ(r.id)` in `regExcl`: bypass di `absent()` e manipolazione dei saldi tramite `sameAs`

- **File e righe:** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:850-863, 878, 885, 894`
- **Specifica violata:** `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:301` (`§9.2`) e `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md:173` (*"Una registrazione che invece non è mai stata valida (non valida di base, opaca, fuori schema, non applicabile) è come se non ci fosse: non si conferma, non si annulla e non collega nulla. Confermarla dichiarando stessoDi = Q non conferma Q"*).
- **Meccanismo della vulnerabilità:**
  In `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:855-862`, il motivo di esclusione `ex` di ogni `PaymentRecorded` è calcolato con una catena `if / else if` mutuamente esclusiva in cui la quarantena `inQ(r.id)` precede i controlli di schema e di `seatsCheck`:
  ```ts
  if (!b.ok) ex = 'non valida: ' + b.why;
  else if (b.opaque) ex = 'opaca';
  else if (inQ(r.id)) ex = 'in sospeso';
  else if (amt === null || amt <= 0n || amt > MAX_AMOUNT || !isCurrency(p.currency) || typeof p.from !== 'string' || typeof p.to !== 'string') ex = 'schema';
  else if (p.from === p.to) ex = 'da e a coincidono';
  else if (r.h.refs.length) ex = 'una registrazione non ha bersagli';
  else ex = seatsCheck(r, [p.from, p.to]);
  ```
  Subito dopo, alla riga 878:
  ```ts
  const absent = (id: Hash) => { const x = regExcl.get(id); return x !== undefined && x !== 'in sospeso'; };
  ```
  Poiché `inQ(r.id)` cortocircuita i rami successivi, una registrazione `pBad` che è contemporaneamente **in quarantena** (motivo `a`, `b` o `c`) e **fuori schema** (es. `r.h.refs.length > 0`) oppure **non applicabile** (`seen` falso o posto inesistente al suo punto del registro `anchorOf(r)`) riceve `regExcl.get(pBad.id) === 'in sospeso'`. Di conseguenza `absent(pBad.id)` vale **`false`**!
  Questo abilita **due exploit distinti**:
  1. **Exploit 1A (Attivazione di pagamento tramite registrazione mai valida):** `pHonest` è una registrazione valida ma firmata da chi paga (non confermata). `pBad` è in quarantena ed è fuori schema (`refs` non vuoti). Se il ricevente conferma `pBad` con `sameAs = pHonest`, `absent(pBad.id)` è `false`, la conferma e il collegamento passano, e `pHonest` diventa `counts: true` alterando i saldi.
  2. **Exploit 1B (Spaccatura retroattiva di un pagamento logico e raddoppio del saldo tramite `Accept`):** Due pagamenti confermati `p1` e `p2` da `100 EUR` vengono collegati attraverso una registrazione-ponte `pBridge` in quarantena (motivo `b`) ma fuori schema (`refs: [p1.id]`). Finché `pBridge` è in quarantena, `absent(pBridge.id)` è `false` e il saldo è `100 EUR` (un solo pagamento logico). Non appena un membro firma `Accept(pBridge.id)` per rilasciare la quarantena, `inQ(pBridge.id)` diventa `false`, `regExcl` cade nel ramo `'una registrazione non ha bersagli'`, `absent(pBridge.id)` diventa `true`, il collegamento `sameAs` si spezza retroattivamente e il saldo raddoppia da `100 EUR` a `200 EUR`!
- **Fix consigliato:**
  Verificare validità di base, opacità, schema e `seatsCheck` **prima** di `inQ(r.id)` in `regExcl` (oppure calcolare separatamente `permanentInvalid(r)` e definire `absent(id)` come `permanentInvalid(id)`). Una registrazione strutturalmente invalida o non applicabile non deve mai ricevere `'in sospeso'`.

---

### RT2-02 [ALTO] — `Leave` con `schemaVersion` sconosciuto (`Leave@2`) aggira `K1`, `I7` e `M2` congelando l'intero gruppo (`toUpdate: ['group']`)

- **File e righe:** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:592-600`
- **Specifica violata:** `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:114-115` (`E9`: *"Se è ammessa, e l'evento è efficace (non in sospeso), il client segna 'da aggiornare'... Così solo il proprietario può mettere in pausa i client vecchi; un membro da solo, un ex membro o un dispositivo rubato non possono mai farlo"*).
- **Meccanismo della vulnerabilità:**
  Alle righe 596–598 di `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts`:
  ```ts
  const known = knownMember.has(tk(e));
  if (!known && allowed.has(tk(e))) toUpdate.add('group');
  const iv = known && e.h.signer.kind === 'device' && u !== owner && !blockedOut(e) ? intervalAt(u, anchorOf(e)) : undefined;
  ```
  Quando la proprietaria ammette `Leave@2` con `SetAllowedTypes`, qualsiasi evento con `type === 'Leave'`, `domain === 'service'` e `schemaVersion === 2` attiva `toUpdate.add('group')` **prima** di verificare:
  1. che il firmatario sia un dispositivo (`e.h.signer.kind === 'device'`),
  2. che il dispositivo non sia bloccato fuori frontiera (`!blockedOut(e)`),
  3. che l'autore non sia il proprietario (`u !== owner`),
  4. che l'autore sia effettivamente membro nel punto del registro `anchorOf(e)` (`intervalAt(u, anchorOf(e)) !== undefined`).
  Di conseguenza, un **estraneo totale** (mai stato membro), un **ex-membro rimosso**, o un **dispositivo rubato già bloccato con frontiera al `CreateGroup`** può firmare `Leave@2` e congelare permanentemente l'intero gruppo (`toUpdate: ['group']`), impedendo a tutti i client onesti di firmare nuovi eventi.
- **Fix consigliato:**
  Calcolare prima l'ammissibilità del firmatario (`const canLeave = e.h.signer.kind === 'device' && u !== owner && !blockedOut(e) && intervalAt(u, anchorOf(e)) !== undefined;`) e aggiungere `toUpdate.add('group')` solo se `canLeave && !known && allowed.has(tk(e))`.

---

### RT2-03 [ALTO] — Auto-revoca unilaterale di `Leave` e bypass retroattivo della quarantena `K2(b)` tramite `BlockDevice` del proprio dispositivo

- **File e righe:** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:598, 603, 637, 697` · `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:132, 220-222`
- **Specifica violata:** `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:220` (`M1`: *"L'utente torna membro solo se il proprietario libera il posto e lo riassegna (RemoveMember, poi AddMember)"*).
- **Meccanismo della vulnerabilità:**
  Secondo `I7` e `M2`, un `Leave` firmato da un dispositivo bloccato fuori dall'insieme accettato (`blockedOut(e) === true`) diventa inefficace (`leaveEffective: false`) e non viene inserito in `iv.closures`. Tuttavia, a differenza del registro di controllo (governato dal proprietario), la catena d'identità di un membro `M` è governata **dalle 24 parole di `M` stesso** (`I1`, `I3`).
  Se Bruno:
  1. Firma `preLeave` e poi `Leave` sul proprio dispositivo `b1` (uscendo da `currentMembers` mentre il proprietario non ha ancora emesso `RemoveMember`);
  2. Dal proprio secondo dispositivo `b2` firma spese (`ExpenseCreated`), modifiche (`ExpenseEdited`/`ExpenseDeleted`) o conferme/annullamenti di pagamento (`PaymentConfirmed`/`PaymentVoided`), che finiscono tutti in quarantena con motivo `(b)` e `hadBC === true` (`roleSeat === null`);
  3. Successivamente usa le **proprie** 24 parole per pubblicare `BlockDevice(b1, frontiers: { [g]: preLeave.id })` (escludendo solo il `Leave` e salvando tutti gli eventi di `b1` precedenti a `Leave`);
  allora `blockedOut(Leave)` diventa `true`, il `Leave` scompare da `iv.closures`, **Bruno rientra unilateralmente in `currentMembers` senza intervento del proprietario**, e tutte le spese, conferme e annullamenti firmati da `b2` dopo il `Leave` perdono retroattivamente il motivo `(b)` (`rawReasons = []`, `hadBC = false`), entrando immediatamente nei saldi senza alcun `Accept` o testimone!
- **Fix consigliato:**
  Distinguere nella specifica e nel codice tra `Leave` e contenuti: un `Leave` autentico firmato da un dispositivo valido dell'utente che esce dovrebbe rimanere una chiusura efficace dell'intervallo (oppure essere revocabile solo da una riammissione del proprietario sul registro, mai da un `BlockDevice` unilaterale dell'utente stesso senza riammissione).

---

### RT2-04 [ALTO] — Auto-certificazione `K1`: un estraneo può auto-firmarsi un `AddMember` (`not-a-link`) per ottenere `baseValid: true` ed entrare nei saldi con un singolo `Accept`

- **File e righe:** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:622-628, 675-685` · `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:229, 264-265`
- **Meccanismo della vulnerabilità:**
  In `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:622-628`, il controllo `K1` verifica se nel passato causale `past(e.id)` esiste un `AddMember` o `Rebind` verso l'autore `u`:
  ```ts
  else if (u !== owner) {
    let found = false;
    for (const x of past(e.id)) {
      const xe = byId.get(x)!;
      if (xe.h.family === 'registry' && (xe.h.type === 'AddMember' || xe.h.type === 'Rebind') && xe.h.payload?.userId === u) { found = true; break; }
    }
    if (!found) why = 'da un non membro (K1)';
  }
  ```
  Né il codice né `PROTOCOL.md:229` richiedono che `xe` sia firmato da un firmatario intitolato a scrivere nel registro (`entitled(xe)`, cioè un dispositivo principale del proprietario o la radice del proprietario).
  Di conseguenza, un **estraneo totale** `intruso` (mai nominato dal proprietario) può:
  1. Firmare con il proprio dispositivo `i1` un evento `fakeAdd` con `family: 'registry', type: 'AddMember', payload: { memberId: 'mIntruso', userId: intruso.userId }` (che viene valutato come `registry: 'not-a-link'`);
  2. Firmare subito dopo spese, modifiche/eliminazioni di spese altrui o `Accept`, citando `fakeAdd` in `prev` o `deps`;
  3. Superare `K1` con **`baseValid: true`** ed entrare nella coda delle voci in quarantena (`activeReasons: ['c']`) invece di essere scartato come `'da un non membro (K1)'`;
  4. Se un singolo membro (o un dispositivo compromesso non ancora bloccato) firma `Accept` su quella voce (o se l'estraneo stesso firma `Accept` sulle voci in quarantena `(b)`/`(c)` di un complice, dato che anche l'`Accept` dell'estraneo ha `baseValid: true` e se riceve un `Accept` esce dalla quarantena!), le voci dell'estraneo entrano nei saldi del gruppo!
- **Fix consigliato:**
  In `K1` (`evaluate.ts:625` e `docs/PROTOCOL.md:229`), richiedere che l'`AddMember` o `Rebind` citato nel passato causale sia un anello firmato dal proprietario (`isLink(xe)`, cioè `entitled(xe)`), non un evento arbitrario `not-a-link` firmato da chiunque.

---

### RT2-05 [ALTO] — Asimmetria tra `roleSeat` e `neverHeldRule`: auto-conferma di pagamenti verso posti senza utente (`M3`) da parte di eventi con motivo `(b)` o `(c)`

- **File e righe:** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:696-697, 868-872, 900, 910`
- **Specifica violata:** `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:244` (`K3`: *"Inoltre un evento che ha avuto il motivo (b) o (c), comunque sia stato rilasciato (Accept o testimone), vale come contenuto ma non esercita ruoli legati a un posto... Più in generale, un evento il cui autore non occupa alcun posto nel punto indicato da auth non esercita mai ruoli legati a un posto"*).
- **Meccanismo della vulnerabilità:**
  Per `PaymentVoided` (riga 900), il codice richiede esplicitamente `seat !== null` (cioè `roleSeat(e) !== null`, che esclude chi ha avuto motivo `b` o `c`):
  ```ts
  const special = seat !== null && (neverHeldRule(rp.from, e) || neverHeldRule(rp.to, e));
  ```
  Invece, alla riga 910, per decidere se un `PaymentRecorded` verso un posto senza utente (`mZio`) è confermato tramite `neverHeldRule`:
  ```ts
  const confirmed = rs.some((r) => confirmedRegs.has(r.id) || (!regExcl.get(r.id) && (roleSeat(r) === r.h.payload.to || neverHeldRule(r.h.payload.to, r))));
  ```
  `neverHeldRule(r.h.payload.to, r)` **non controlla `roleSeat(r) !== null`**!
  Pertanto, se un ex-membro rimosso (o un non-membro in quarantena `b` o `c`, il cui `roleSeat(r)` è `null`) registra un pagamento `PaymentRecorded(from: 'mC', to: 'mZio', amount: 400)` e un membro lo rilascia con `Accept`, il pagamento si **auto-conferma** tramite `neverHeldRule('mZio', r)` anche se l'autore di `r` non occupava alcun posto al punto `auth` (`hadBC(r) === true`).
- **Fix consigliato:**
  Alla riga 910 di `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts`, richiedere `roleSeat(r) !== null && (roleSeat(r) === r.h.payload.to || neverHeldRule(r.h.payload.to, r))`.

---

### RT2-06 [MEDIO] — Cortocircuito `inQ(e.id)` in `buildObjects` (`§9.1`): versioni in quarantena nascondono difetti strutturali permanenti

- **File e righe:** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:761-784`
- **Meccanismo della vulnerabilità:**
  In `buildObjects` (`evaluate.ts:762-774`):
  ```ts
  const own = !b.ok ? 'non valida: ' + b.why : b.opaque ? 'opaca' : inQ(e.id) ? 'in sospeso' : schema(e);
  if (e.h.type === types[0]) res = { root: e.id, excl: own ?? (e.h.refs.length ? 'una creazione non ha madri' : undefined) };
  else {
    ...
    let excl = own;
    if (!excl && (!ms.length || ms.some((x) => x === null))) excl = 'nessuna madre valida';
    if (!excl && root === null) excl = 'madri di oggetti diversi';
    if (!excl && ms.some((x) => x!.excl)) excl = 'orfana: madre esclusa';
    if (!excl && authorOnly && base.get(root!)!.user !== b.user) excl = "non firmata dall'autore";
    res = { root, excl };
  }
  ```
  Poiché `inQ(e.id)` viene valutato dentro `own` **prima** di `schema(e)`, di `e.h.refs.length` sulle creazioni, di `authorOnly` sui messaggi e della validità delle madri:
  1. Un `MessageEdited` o `MessageDeleted` firmato da un **non-autore** in quarantena (es. Carla dopo `Leave` che modifica un messaggio di Anna) viene associato al messaggio di Anna con stato `excluded: 'in sospeso'` (mostrandosi nell'interfaccia come voce in attesa di conferma `Accept`) anziché `"non firmata dall'autore"`.
  2. Un `ExpenseCreated` in quarantena ma con `refs` non vuoti o `shares` che non sommano al totale o `seen` errato mostra `excluded: 'in sospeso'` finché non viene confermato con `Accept`, salvo poi diventare invalido dopo la conferma.
  3. Una modifica in quarantena con una madre valida e una madre inesistente (`refs: [m1, 'inesistente']`) finisce in `orphans` con `why: 'in sospeso'` invece di `'nessuna madre valida'`.
- **Fix consigliato:**
  In `buildObjects`, valutare tutti i vincoli strutturali e di dominio (`refs` delle creazioni, validità delle madri, `authorOnly`, `schema(e)` incluso `seatsCheck`) **prima** di `inQ(e.id)`, assegnando `'in sospeso'` solo alle versioni che sarebbero altrimenti pienamente valide e applicabili.

---

### RT2-07 [MEDIO] — `financeCheck` in `invariants.ts` non ricalcola le regole di dominio ma si fida di `x.current` e `pay.counts`

- **File e righe:** `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts:35-71`
- **Meccanismo della vulnerabilità:**
  `financeCheck(st, evs)` non ricostruisce il DAG delle versioni né verifica chi ha firmato le conferme/annullamenti dei pagamenti:
  - Per le spese (righe 41–49), legge `x.current` e `x.deleted` direttamente da `st.expenses`.
  - Per i pagamenti (righe 52–62), salta ogni pagamento con `if (!pay.counts) continue;` e somma tutti quelli con `pay.counts === true` purché abbiano una registrazione non marcata `excluded` o `voided` in `st.registrations`.
  Come dimostrato nel PoC, se `st.payments[0].counts` viene forzato a `true` su un pagamento **mai confermato dal destinatario** e `st.balances` viene aggiornato coerentemente, **sia `zeroSum(st)` sia `financeCheck(st, evs)` restituiscono `[]` (nessun errore)**.
- **Fix consigliato:**
  Rendere `financeCheck` un vero oracolo indipendente del dominio: verificare per ogni pagamento con `pay.counts === true` che esista in `evs` almeno una registrazione utilizzabile firmata dal titolare di `to` (o soggetta a `M3`) oppure un `PaymentConfirmed` utilizzabile firmato dal titolare di `to`, e che nessuna delle registrazioni vive sia bersaglio di un `PaymentVoided` utilizzabile firmato da una delle parti.

---

## PoC Eseguibile Unificato (Vitest)

Il seguente file di test (eseguito con `npx vitest run` in `/agent/repos/SaggiaDivisione/simulator`, tutti gli 8 test verdi in `315 ms`, poi rimosso per lasciare il working tree pulito) dimostra tutti i rilievi `RT2-01`..`RT2-07`:

```ts
import { describe, expect, test } from 'vitest';
import { financeCheck, zeroSum } from '../src/sim/invariants.js';
import { bal, suspended, trio, view } from './helpers.js';

describe('PoC Red Team 2 (v0.7)', () => {
  test('RT2-01A: registrazione in quarantena ma fuori schema (refs non vuoti) aggira absent() e conferma un altro pagamento tramite sameAs', () => {
    const { w, g, a1, b1, c1 } = trio();
    const pHonest = c1.pay(g, 'mC', 'mB', 100);
    c1.leave(g);
    w.syncAll();
    const dummyRef = a1.state(g).path[0];
    const pBad = c1.sign(
      g,
      'members',
      'PaymentRecorded',
      { from: 'mC', to: 'mB', amount: '100', currency: 'EUR', nonce: 'bad', seen: pHonest.h.payload.seen },
      [dummyRef], // VIOLA LO SCHEMA: "una registrazione non ha bersagli"
      { domain: 'expenses' },
    );
    w.syncAll();

    b1.confirm(g, pBad.id, pHonest.id);
    w.syncAll();

    const st = a1.state(g);
    expect(st.registrations.find((r) => r.id === pBad.id)!.excluded).toBe('in sospeso');
    expect(st.payments.find((p) => p.registrations.includes(pHonest.id))!.counts).toBe(true);
    expect(bal(a1, g)).toEqual({ mB: '-100', mC: '100' });
  });

  test('RT2-01B: rilasciare con Accept una registrazione-ponte in quarantena ma fuori schema spacca retroattivamente il pagamento logico e raddoppia il saldo', () => {
    const { w, g, a1, b1, c1 } = trio();
    const p1 = b1.pay(g, 'mC', 'mB', 100);
    const p2 = b1.pay(g, 'mC', 'mB', 100);
    w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-200', mC: '200' });

    c1.leave(g);
    w.syncAll();
    const seen = a1.state(g).holdersAt(a1.state(g).path.at(-1)!, ['mB', 'mC']);
    const pBridge = c1.sign(
      g,
      'members',
      'PaymentRecorded',
      { from: 'mC', to: 'mB', amount: '100', currency: 'EUR', nonce: 'bridge', seen },
      [p1.id],
      { domain: 'expenses' },
    );
    w.syncAll();
    b1.confirm(g, pBridge.id, p1.id);
    b1.confirm(g, pBridge.id, p2.id);
    w.syncAll();

    expect(bal(a1, g)).toEqual({ mB: '-100', mC: '100' });

    a1.accept(g, pBridge.id);
    w.syncAll();
    expect(a1.state(g).registrations.find((r) => r.id === pBridge.id)!.excluded).toBe('una registrazione non ha bersagli');
    expect(bal(a1, g)).toEqual({ mB: '-200', mC: '200' });
  });

  test('RT2-02: Leave@2 firmato da un estraneo o da un dispositivo già bloccato congela l\'intero gruppo (toUpdate = ["group"])', () => {
    const { w, g, a1 } = trio();
    a1.setAllowed(g, ['Leave@2']);
    w.syncAll();

    const outsider = w.user('estraneo').addDevice();
    w.sync(a1, outsider);
    outsider.leave(g, { schemaVersion: 2 });
    w.sync(outsider, a1);
    expect(a1.state(g).toUpdate).toContain('group');

    const { w: w2, g: g2, a1: a1b, b1: b1b, bruno: bruno2 } = trio();
    a1b.setAllowed(g2, ['Leave@2']);
    w2.syncAll();
    const cg2 = a1b.state(g2).path[0];
    b1b.leave(g2, { schemaVersion: 2 });
    w2.syncAll();
    bruno2.block(b1b, { [g2]: cg2 }, a1b);
    w2.syncAll();
    expect(a1b.state(g2).toUpdate).toContain('group');
  });

  test('RT2-03: un membro uscito con Leave può auto-revocare l\'uscita bloccando il proprio dispositivo e riattivare senza Accept spese e conferme post-Leave', () => {
    const { w, g, a1, b1, b2, c1, bruno } = trio();
    const preLeave = b1.msg(g, 'prima di uscire');
    w.syncAll();
    const lv = b1.leave(g);
    w.syncAll();
    expect(a1.state(g).currentMembers).not.toContain(bruno.userId);

    const reg = c1.pay(g, 'mC', 'mB', 500);
    w.syncAll();
    const expAfterLeave = b2.expense(g, 'mB', 300, { mA: 300 });
    const confAfterLeave = b2.confirm(g, reg.id);
    w.syncAll();

    expect(suspended(a1, g, expAfterLeave.id)).toBe('b');
    expect(suspended(a1, g, confAfterLeave.id)).toBe('b');
    expect(bal(a1, g)).toEqual({});

    bruno.block(b1, { [g]: preLeave.id }, a1);
    w.syncAll();

    const st = a1.state(g);
    expect(view(a1, g, lv.id).leaveEffective).toBe(false);
    expect(st.currentMembers).toContain(bruno.userId);
    expect(suspended(a1, g, expAfterLeave.id)).toBe('');
    expect(suspended(a1, g, confAfterLeave.id)).toBe('');
    expect(bal(a1, g)).toEqual({ mA: '-300', mB: '-200', mC: '500' });
  });

  test('RT2-04: un estraneo mai aggiunto dal proprietario può auto-firmarsi un AddMember finto (not-a-link) per superare K1 (baseValid: true) ed entrare nei saldi con un singolo Accept', () => {
    const { w, g, a1, b1 } = trio();
    const intruso = w.user('intruso');
    const i1 = intruso.addDevice();
    w.sync(a1, i1);

    const fakeAdd = i1.addMember(g, 'mIntruso', intruso);
    const seen = a1.state(g).holdersAt(a1.state(g).path.at(-1)!, ['mA', 'mB']);
    const fakeExp = i1.expense(g, 'mB', 999, { mA: 999 }, 'EUR', { seen });
    w.sync(i1, a1);
    w.syncAll();

    const st1 = a1.state(g);
    expect(st1.events.get(fakeAdd.id)!.registry).toBe('not-a-link');
    expect(st1.events.get(fakeExp.id)!.baseValid).toBe(true);
    expect(st1.events.get(fakeExp.id)!.activeReasons).toEqual(['c']);

    b1.accept(g, fakeExp.id);
    w.syncAll();
    expect(bal(a1, g)).toEqual({ mA: '-999', mB: '999' });
  });

  test('RT2-05: pagamento verso un posto senza utente (M3) firmato da un membro rimosso e rilasciato con Accept conta come confermato anche se hadBC è true', () => {
    const { w, g, a1, b1 } = trio();
    a1.addMember(g, 'mZio');
    w.syncAll();
    a1.removeMember(g, 'mB');
    const reg = b1.pay(g, 'mC', 'mZio', 400);
    w.syncAll();
    expect(suspended(a1, g, reg.id)).toBe('b');
    expect(bal(a1, g)).toEqual({});

    a1.accept(g, reg.id);
    w.syncAll();
    expect(bal(a1, g)).toEqual({ mC: '400', mZio: '-400' });
  });

  test('RT2-06: MessageEdited di un non-autore in quarantena ed ExpenseCreated con refs in quarantena nascondono i difetti permanenti sotto "in sospeso"', () => {
    const { w, g, a1, c1 } = trio();
    const m = a1.msg(g, 'messaggio di Anna');
    w.syncAll();
    c1.leave(g);
    w.syncAll();
    const badEdit = c1.editMsg(g, [m.id], 'manomesso da Carla');
    const badCreate = c1.sign(
      g,
      'members',
      'ExpenseCreated',
      { payer: 'mC', total: '100', currency: 'EUR', shares: [{ member: 'mA', amount: '100' }], seen: a1.state(g).holdersAt(a1.state(g).path.at(-1)!, ['mA', 'mC']) },
      [m.id],
      { domain: 'expenses' },
    );
    w.syncAll();

    const st1 = a1.state(g);
    expect(st1.messages.find((x) => x.id === m.id)!.versions.find((v) => v.id === badEdit.id)!.excluded).toBe('in sospeso');
    expect(st1.expenses.find((x) => x.id === badCreate.id)!.versions[0].excluded).toBe('in sospeso');

    a1.accept(g, badEdit.id);
    a1.accept(g, badCreate.id);
    w.syncAll();
    const st2 = a1.state(g);
    expect(st2.messages.find((x) => x.id === m.id)!.versions.find((v) => v.id === badEdit.id)!.excluded).toBe("non firmata dall'autore");
    expect(st2.expenses.find((x) => x.id === badCreate.id)!.versions[0].excluded).toBe('una creazione non ha madri');
  });

  test('RT2-07: financeCheck non ricalcola le regole di dominio ma si fida di x.current e pay.counts di GroupState', () => {
    const { w, g, a1, b1, c1 } = trio();
    b1.expense(g, 'mB', 300, { mA: 300 });
    c1.pay(g, 'mC', 'mB', 100);
    w.syncAll();

    const st = a1.state(g);
    const evs = [...a1.store.values()];
    st.payments[0].counts = true;
    st.balances.EUR = { mA: '-300', mB: '200', mC: '100' };
    expect(zeroSum(st)).toEqual([]);
    expect(financeCheck(st, evs)).toEqual([]);
  });
});
```
