# Report Red Team — Agente Avversario 3 (Trasporto, Relay, Crittografia, Recupero e Fuzzing Avversario)

**Data:** 4 dicembre 2026, 11:52 CET (`Europe/Rome`, UTC+1)  
**Target:** SaggiaDivisione v0.7 (`8122dee` / `4462029` su `main`)  
**Ambito:**
- **(A)** Attacco alla specifica di trasporto, relay, cifratura, onboarding e recupero (`§10`–`§13`, `S0`–`S9`, `§19` in `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md` e `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md`).
- **(B)** Campagne di fuzzing avversario mirate ed esecuzione di PoC sul simulatore (`/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts`, `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts`, `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts`, `/agent/repos/SaggiaDivisione/simulator/src/sim/story.ts`, `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts`).

*Nota di esclusione:* Sono stati esclusi tutti i 6 rilievi già documentati in `/agent/repos/SaggiaDivisione/reviews/2026-12-04-protocol-v0.7-review-grok-build.md` (`N-01`..`N-06`).

---

## Riepilogo Esecutivo dei Rilievi

| ID | Gravità | Categoria | Titolo sintetico | File / Sezioni colpite |
|---|---|---|---|---|
| **RT3-01** | **CRITICO** | Simulatore / Dominio (`§9.2`, `C10`, `K3`) | `PaymentConfirmed` e `PaymentVoided` non verificano l'identità (`seen`) del titolare del posto: un nuovo titolare dopo `Rebind` conferma/annulla pagamenti del vecchio titolare, e una conferma inefficace nel mondo del ladro si attiva da sola dopo il blocco | `simulator/src/core/evaluate.ts:889-902`, `docs/PROTOCOL.md:297-315` |
| **RT3-02** | **CRITICO** | Simulatore / Quarantena e Pagamenti (`§9.2`, `K2`–`K4`) | L'ordine dei controlli in `regExcl` e `buildObjects` fa sì che una voce in quarantena (`inQ`) nasconda l'invalidità di schema o di `seen` ("non applicabile"), permettendo a `PaymentConfirmed(..., sameAs)` di far contare un pagamento non confermato e rendendo `Accept` **non-monotono** (rilasciare un evento con `Accept` azzera un saldo!) | `simulator/src/core/evaluate.ts:762, 855-878` |
| **RT3-03** | **CRITICO** | Protocollo (`E6`, `E7`, `C3`, `S5`) | DoS amministrativo permanente ("Poisoned Pending Event"): qualsiasi membro o dispositivo compromesso blocca per sempre il registro del proprietario pubblicando un evento con una dipendenza `deps` inesistente | `docs/PROTOCOL.md:103, 105, 181`, `simulator/src/core/evaluate.ts:352-355`, `simulator/src/sim/story.ts:148` |
| **RT3-04** | **ALTO** | Simulatore (`evaluate.ts`, `copies.ts`) | Crash immediato (`TypeError` / `RangeError`) in `evaluate()` prima di `wellFormed()` e violazione del determinismo/convergenza (`E2`) su eventi con `id` contraffatto o payload circolare | `simulator/src/core/copies.ts:9-35`, `simulator/src/core/evaluate.ts:219-236, 303-305` |
| **RT3-05** | **ALTO** | Fuzzing / Simulatore (`story.ts`, `invariants.ts`, `I7`) | Il blocco con frontiera `CreateGroup` ("non accetto nulla", `m.k = 15` in `story.ts`) avvelena per sempre l'intersezione `I7`, rendendo `remedy()` incapace di ripristinare gli anelli e contenuti onesti pre-furto; inoltre l'invariante `MEMBRI` in `invariants.ts:161` è una tautologia vacua | `simulator/src/sim/story.ts:96-99, 193-199`, `simulator/src/sim/invariants.ts:157-162`, `simulator/src/core/evaluate.ts:394-406` |
| **RT3-06** | **ALTO** | Fuzzing / Simulatore (`world.ts`, `story.ts`, `invariants.ts`) | Fughe di stato in `Device.sign` quando `deps.length > 16`: i `Join` intermedi di un ladro vengono salvati anche con `detached: true` e non sono tracciati in `s.thiefEvents`; inoltre `CHI CITA NON PAGA` (`invariants.ts:114-125`) ignora `activeReasons` (testimoni persi dopo blocco) e salta i dispositivi del proprietario | `simulator/src/sim/world.ts:122-135`, `simulator/src/sim/story.ts:106-124`, `simulator/src/sim/invariants.ts:114-125` |
| **RT3-07** | **ALTO** | Trasporto / Sincronizzazione (`S5`, `S6`, `S7`) | Menzogna sul checkpoint (`S5`) da parte di un dispositivo compromesso e DoS/monopolizzazione della casella dello storico (`S7`): soppressione del reinvio `S6`, keep-alive malevolo ogni 59s con spazzatura, esaurimento quota 200 MB senza regole di garbage collection | `docs/PROTOCOL.md:364-400, 687`, `docs/REGOLE_CONSOLIDATE.md:146-153` |
| **RT3-08** | **ALTO** | Trasporto / Identità e Liste d'Accesso (`S0`, `S1`, `I7`) | Blackout delle revoche (`BlockDevice`) di ex-membri (non più in `S1`) e deadlock dei 4 blocchi/30gg in `S0` quando un utente recupera i gruppi a tappe o subisce blocchi parziali da un attacco con le 24 parole | `docs/PROTOCOL.md:132, 346-356, 685`, `docs/REGOLE_CONSOLIDATE.md:53, 141-142` |
| **RT3-09** | **MEDIO** | Trasporto / Checkpoint (`S5`, `S6`) | Stallo permanente dell'outbox (`S6`) con ≥9 parti cancellabili (`erasable`) mancanti e amputazione silenziosa oltre 64 KB in `S5` | `docs/PROTOCOL.md:367, 373, 383, 692`, `docs/REGOLE_CONSOLIDATE.md:148, 151` |
| **RT3-10** | **MEDIO** | Crittografia, Onboarding e Recupero (`§11`–`§13`, `S3`, `S8`, `S9`, `I2`) | Assenza di binding crittografico di `groupId` e `recipientDeviceId` nei `wrap` (`crypto_box_seal` in `S3`/`S9`), PoP incompleta in `evaluate.ts:83`, vulnerabilità del codice breve `S8`/`§12` e avvelenamento del manifest `S9` da dispositivo bloccato per 36 mesi | `docs/PROTOCOL.md:124, 360, 404, 418-425, 436`, `simulator/src/core/evaluate.ts:80-84` |
| **RT3-11** | **MEDIO** | Simulatore (`evaluate.ts`, `E9`, `C0`, `C8`) | Bypass dei controlli di versione/struttura su `CreateGroup`, `AddDevice`, `BlockDevice` e `SetRelays` in `evaluate.ts` + esplosione quadratica e stack overflow residuo in `buildObjects -> calc()` | `simulator/src/core/evaluate.ts:73-88, 262-271, 535-561, 757-776` |

---

## Parte 1 — Rilievi nel Simulatore e nel Dominio (con PoC eseguiti in Vitest)

### RT3-01 [CRITICO] — `PaymentConfirmed` e `PaymentVoided` non verificano l'identità (`seen`) del titolare del posto: un nuovo titolare conferma/annulla pagamenti altrui e una conferma inefficace nel mondo del ladro si attiva dopo il blocco
- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:889-902`
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:297-315`
  - `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md:130-134`
- **Analisi:**
  Nella v0.7, la correzione di `F-05` ha aggiunto a `sameFields(a, b)` (`evaluate.ts:866`) il confronto `canon(a.h.payload?.seen) === canon(b.h.payload?.seen)` per impedire che dopo un `Rebind(mB -> dario)` il nuovo titolare Dario colleghi tramite `sameAs` un pagamento proprio a uno di Bruno.
  Tuttavia, alle righe 889–902 di `evaluate.ts`:
  ```ts
  const seat = roleSeat(e);
  if (e.h.type === 'PaymentConfirmed') {
    if (seat === null || seat !== rp.to) continue;
    confirmedRegs.add(t);
    ...
  } else {
    const party = seat !== null && (seat === rp.from || seat === rp.to);
    const special = seat !== null && (neverHeldRule(rp.from, e) || neverHeldRule(rp.to, e));
    if (party || special) voided.add(t);
  }
  ```
  `PaymentConfirmed` e `PaymentVoided` verificano **solo** che nel punto del registro `anchorOf(e)` il firmatario `e` occupi il posto `rp.to` (o `rp.from`), **senza verificare**:
  1. che l'utente `userOf(e)` che firma la conferma o l'annullamento coincida con l'utente che occupava quel posto nell'impronta `R.h.payload.seen` della registrazione `R` (oppure che il titolare del posto non sia cambiato);
  2. quale posto il firmatario `e` vedeva nel proprio stato locale `e.h.auth` prima di un eventuale ri-ancoraggio `C7` post-blocco (rilievo ipotizzato come `V7-04` e qui **dimostrato sperimentalmente con PoC eseguibile**).
  Questo apre **due attacchi distinti**:
  - **Attacco 1A (Conferma/annullamento da parte di un nuovo titolare dopo `Rebind` o riassegnazione del posto):** Carla (`mC`) registra un pagamento falso `regBruno` da `mC` a `mB` (500 EUR, con `seen: [['mB', bruno], ['mC', carla]]`). Bruno non lo conferma mai. In seguito Bruno lascia il posto o subisce un `Rebind(mB -> dario)`. Dario, ora titolare di `mB`, firma `d1.confirm(g, regBruno.id)` (senza `sameAs`). Poiché al punto `anchorOf(confirm)` Dario occupa `mB === rp.to`, `evaluate.ts` conferma `regBruno` (che dichiara `seen: mB = Bruno`!) e accredita 500 EUR a Carla! Analogamente, Dario può firmare `d1.void(g, ...)` e annullare pagamenti storici già confermati tra Anna e Bruno.
  - **Attacco 1B (Attivazione silenziosa post-blocco di una conferma che nel mondo del ladro era priva di effetto):** Prima del furto di `a2`, Carla registra `regToB` (`from: mC, to: mB, 900 EUR`, `seen: mB=Bruno, mC=Carla`). Il ladro su `a2` scambia i posti `mB` e `mC` (mettendo Carla su `mB` e Bruno su `mC`). Mentre si trova nel mondo del ladro (dove Bruno occupa `mC` e non `mB`), Bruno firma `conf = b1.confirm(g, regToB.id)`: nel mondo del ladro `conf` è **senza effetto** (`roleSeat(conf) = mC !== mB`, `counts: false`). Quando Anna blocca `a2` con la frontiera esatta del furto, gli anelli del ladro diventano trasparenti, `anchorOf(conf)` scivola indietro via `C7` al mondo vero dove Bruno occupava `mB`, e `conf` **si attiva da sola dopo il blocco**, addebitando 900 EUR a Bruno!
- **PoC riproducibile (verificato in Vitest):**
  ```ts
  test('PoC RT3-01 (1A + 1B): conferma da nuovo titolare dopo Rebind e attivazione silenziosa post-blocco', () => {
    // --- 1A: Dario (nuovo titolare di mB) conferma un pagamento registrato verso Bruno (con seen: mB = Bruno)
    const { w: w1, g: g1, a1: a1_1, c1: c1_1 } = trio();
    const dario = w1.user('dario'); const d1 = dario.addDevice();
    const regBruno = c1_1.pay(g1, 'mC', 'mB', 500); // seen: mB = bruno, mC = carla
    w1.syncAll();
    expect(bal(a1_1, g1)).toEqual({});
    a1_1.rebind(g1, 'mB', dario); w1.syncAll();
    d1.confirm(g1, regBruno.id); w1.syncAll();
    // BUG: il pagamento verso Bruno viene confermato da Dario!
    expect(bal(a1_1, g1)).toEqual({ mB: '-500', mC: '500' });

    // --- 1B: conferma inefficace nel mondo del ladro si attiva da sola dopo il blocco con frontiera!
    const w = new World();
    const anna = w.user('anna'), bruno = w.user('bruno'), carla = w.user('carla');
    const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 });
    const b1 = bruno.addDevice({ slot: 1 }), c1 = carla.addDevice({ slot: 1 });
    const g = a1.createGroup('mA'); w.syncAll();
    const frontier = a2.msg(g, 'ultimo evento vero di a2'); w.syncAll();
    a1.addMember(g, 'mB', bruno);
    const addC = a1.addMember(g, 'mC', carla); w.syncAll();
    const regToB = c1.pay(g, 'mC', 'mB', 900, 'EUR', { auth: addC.id, seen: [['mB', bruno.userId], ['mC', carla.userId]] });
    w.syncAll();
    // Il ladro su a2 scambia i posti mB e mC: ora Bruno è su mC e Carla è su mB
    a2.removeMember(g, 'mB'); a2.removeMember(g, 'mC');
    a2.addMember(g, 'mB', carla); a2.addMember(g, 'mC', bruno); w.syncAll();
    // Nel mondo del ladro, Bruno è su mC: una sua conferma su regToB (to: mB) non ha effetto
    const conf = b1.confirm(g, regToB.id); w.syncAll();
    expect(a1.state(g).payments.find((p) => p.registrations.includes(regToB.id))!.counts).toBe(false);
    // Anna blocca a2 con la frontiera esatta: conf si ri-ancora con C7 a addC e SI ATTIVA DA SOLA!
    anna.block(a2, { [g]: frontier.id }, a1); w.syncAll();
    expect(a1.state(g).payments.find((p) => p.registrations.includes(regToB.id))!.counts).toBe(true);
  });
  ```
- **Fix consigliato:**
  1. Includere anche in `PaymentConfirmed` e `PaymentVoided` l'impronta `seen` (o almeno `[seat, userId]` del posto con cui chi firma dichiara di agire nel proprio `auth`), oppure verificare in `evaluate.ts:889-902` che la coppia `[seat, base.get(e.id)!.user]` coincida con quanto registrato in `R.h.payload.seen` per `rp.to` (in `PaymentConfirmed`) o per `rp.from`/`rp.to` (in `PaymentVoided`).
  2. Se si vuole consentire al nuovo titolare di un posto riallacciato con `Rebind` (che rappresenta la stessa persona fisica che ha perso le 24 parole) di confermare/annullare i pagamenti pendenti del posto, richiedere comunque che `PaymentConfirmed` / `PaymentVoided` dichiari nel payload il `seat` con cui l'autore sta agendo (`payload.asSeat === seat`), così uno scambio di posti del ladro non può mai cambiare a posteriori il ruolo esercitato dall'evento dopo il blocco.

---

### RT3-02 [CRITICO] — Quarantena (`inQ`) valutata prima di schema e `seatsCheck` in `regExcl` e `buildObjects`: bypass di `V6-03` e **non-monotonicità di `Accept`** (confermare un evento con `Accept` fa sparire un saldo valido!)
- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:762, 855-878`
- **Analisi:**
  In `evaluate.ts:855-862`, la mappa `regExcl` calcola un'unica stringa di esclusione con una catena `if / else if` in cui `else if (inQ(r.id)) ex = 'in sospeso'` viene **prima** dei controlli strutturali di schema (`amt`, `isCurrency`, `p.from === p.to`, `r.h.refs.length`) e di applicabilità dei posti (`seatsCheck(r, [p.from, p.to])`).
  Subito dopo, alla riga 878:
  ```ts
  const absent = (id: Hash) => { const x = regExcl.get(id); return x !== undefined && x !== 'in sospeso'; };
  ```
  Qualsiasi registrazione `r` che sia **in quarantena** (`inQ(r.id) === true`) riceve `regExcl.get(r.id) === 'in sospeso'`, e quindi per lei **`absent(r.id)` vale `false`**, anche se `r` è strutturalmente invalida o **non applicabile** (`seatsCheck` fallito nel punto del registro a cui `r` si aggancia)!
  Conseguenze critiche:
  1. **Bypass della protezione `V6-03`:** Se Carla (dopo essere stata sostituita su `mC` da Dario con un `Rebind`, quindi i suoi eventi successivi sono in quarantena con motivo `'b'`) firma una registrazione `r` ancorata **dopo** il `Rebind` ma falsificando `seen` uguale a una vecchia registrazione non confermata `q` (quindi `r` è **non applicabile** nel suo punto di ancoraggio perché su `mC` c'è Dario, e può persino avere `r.h.refs` illegali!), `inQ(r.id)` nasconde l'inapplicabilità di `r` dietro `'in sospeso'`. Quando Bruno conferma `r` con `sameAs: q.id`, `absent(r.id)` è `false` e `sameFields(r, q)` è `true`, facendo **contare `q` nei saldi**!
  2. **Violazione della monotonicità di `Accept` (un `Accept` cancella un saldo!):** Nello stesso scenario, finché `r` è in quarantena, il pagamento `q` conta nei saldi (`{ mB: '-100', mC: '100' }`). Non appena un membro firma `Accept(r.id)` per rilasciare `r` dalla quarantena, `inQ(r.id)` diventa `false`, `regExcl.get(r.id)` passa da `'in sospeso'` a `'non applicabile: i posti sono cambiati'`, `absent(r.id)` diventa `true`, il collegamento `sameAs` si spezza e **il saldo di `q` viene azzerato (`{}`)**!
  3. **In `buildObjects` (`evaluate.ts:762`):** Lo stesso ordine (`inQ(e.id) ? 'in sospeso' : schema(e)`) mostra una modifica di spesa in quarantena ma con schema invalido (es. quote che non sommano al totale) o con madri di oggetti diversi come `'in sospeso'` anziché come strutturalmente esclusa; se l'utente la conferma con `Accept`, la voce diventa `'le quote non sommano al totale'` dopo la firma dell'`Accept`.
- **PoC riproducibile (verificato in Vitest):**
  ```ts
  test('PoC RT3-02: registrazione in quarantena ma non applicabile fa contare q, e un Accept(r) AZZERA il saldo!', () => {
    const { w, g, a1, b1, c1, bruno, carla } = trio();
    const dario = w.user('dario'); dario.addDevice();
    const q = c1.pay(g, 'mC', 'mB', 100); // valida, da confermare
    w.syncAll();
    a1.rebind(g, 'mC', dario); w.syncAll();
    // Carla (ex-membro -> in quarantena 'b') firma r ancorata DOPO il Rebind ma con la vecchia seen (non applicabile!)
    const r = c1.pay(g, 'mC', 'mB', 100, 'EUR', { seen: [['mB', bruno.userId], ['mC', carla.userId]] });
    w.syncAll();
    b1.confirm(g, r.id, q.id); w.syncAll();
    // Finché r è in quarantena, nasconde di essere non applicabile e fa contare q!
    expect(a1.state(g).registrations.find((x) => x.id === r.id)!.excluded).toBe('in sospeso');
    expect(bal(a1, g)).toEqual({ mB: '-100', mC: '100' });
    // Quando Anna rilascia r con Accept, r rivela di essere non applicabile e il saldo di q SPARISCE!
    a1.accept(g, r.id); w.syncAll();
    expect(a1.state(g).registrations.find((x) => x.id === r.id)!.excluded).toBe('non applicabile: i posti sono cambiati');
    expect(bal(a1, g)).toEqual({});
  });
  ```
- **Fix consigliato:**
  In `evaluate.ts:762` e `evaluate.ts:855-862`, controllare **prima** tutti i requisiti intrinseci e permanenti dell'evento (`!b.ok`, `b.opaque`, validità dello schema, `p.from === p.to`, `r.h.refs.length`, `seatsCheck`), e **solo per ultimo** `inQ(...) ? 'in sospeso' : undefined`. Una voce che non rispetta lo schema o `seatsCheck` non è mai stata valida e non può diventare valida con un `Accept`.

---

### RT3-03 [CRITICO] — DoS amministrativo permanente ("Poisoned Pending Event"): qualsiasi membro blocca per sempre il registro del proprietario pubblicando un evento con una `deps` inesistente (`E6`, `E7`, `C3`)
- **File e righe:**
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:103, 105, 181`
  - `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md:36, 37, 63`
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:352-355`
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/story.ts:148`
- **Analisi:**
  1. In `evaluate.ts:352-355`:
     ```ts
     else if (selfState.get(e.id) === 'evaluated') {
       views.set(e.id, { id: e.id, status: 'pending', why: 'mancano dati' });
       knownGaps.add('eventi in attesa');
     }
     ```
  2. La regola `C3` (`PROTOCOL.md:181`, `REGOLE_CONSOLIDATE.md:63`, eseguita in `story.ts:148` con `if (d.user !== owner || st.knownGaps.length) break;`) stabilisce che **un client firma anelli del registro solo da una replica senza lacune note (`knownGaps` vuoto)**.
  3. Basta che un qualsiasi membro (o un dispositivo rubato di un membro prima di essere rimosso) pubblichi **un singolo messaggio o spesa formalmente ben formato e autentico**, inserendo in `deps` un hash casuale `0xdeadbeef...` che non esiste e non verrà mai pubblicato.
  4. L'evento supera tutti i controlli del livello 0 (`selfState = 'evaluated'`), ma in `complete()` (`evaluate.ts:330-347`) resta per sempre `pending` (`why: 'mancano dati'`), aggiungendo `'eventi in attesa'` a `st.knownGaps` su tutte le repliche del gruppo!
  5. Poiché `st.knownGaps` non è più vuoto, **il proprietario non può più firmare alcun evento del registro di controllo (`RemoveMember`, `AddMember`, `Rebind`, `SetRelays`)** — nemmeno il `RemoveMember` necessario per espellere l'attaccante che ha pubblicato l'evento avvelenato! E poiché il proprietario non possiede le 24 parole del membro malevolo, non può nemmeno bloccare il suo dispositivo.
- **PoC riproducibile:**
  ```ts
  test('PoC RT3-03: Bruno pubblica un messaggio con deps inesistente e congela knownGaps del proprietario', () => {
    const { w, g, a1, b1 } = trio();
    b1.msg(g, 'veleno', { deps: ['hash-che-non-esiste-mai'] });
    w.syncAll();
    const st = a1.state(g);
    expect(st.knownGaps).toContain('eventi in attesa');
    // Il client onesto del proprietario (C3, story.ts:148) si rifiuta di firmare RemoveMember!
  });
  ```
- **Fix consigliato:**
  Separare in `PROTOCOL.md` (`C3`, `E7`, `S7`) e in `evaluate.ts` le **lacune del registro di controllo / frontiere del proprietario** (`controlGaps`) dalle **lacune di eventi di membri** (`contentGaps`). Il blocco alla firma di nuovi anelli del registro da parte del proprietario (`C3`) deve scattare **solo** se:
  - manca il `CreateGroup`, oppure
  - c'è un anello del registro (firmato da un dispositivo principale del proprietario o dalla radice del proprietario) il cui passato causale nel registro (`auth`) è incompleto, oppure
  - un dispositivo principale del proprietario è bloccato con una frontiera non ancora posseduta (o senza frontiera avendone firmato anelli).
  Un evento `members` in attesa o un evento che cita in `deps` un evento `members` mancante non deve mai impedire al proprietario di amministrare il registro; il proprietario firma il nuovo anello citando in `deps` solo le teste **valutate** (`st.heads`).

---

### RT3-04 [ALTO] — Crash (`TypeError` / `RangeError`) in `evaluate()` prima di `wellFormed()` e violazione della convergenza (`E2`) su eventi con `id` contraffatto
- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts:9-35`
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:219-236, 303-305`
  - `/agent/repos/SaggiaDivisione/simulator/src/core/hash.ts:5-20`
- **Analisi:**
  L'ispezione e il fuzzing avversario del livello 0 hanno individuato **4 vettori in cui input malformati mandano in crash `evaluate()` o rompono la convergenza (`canonical()` dipendente dall'ordine)**:
  1. **Crash alla riga 235 di `evaluate.ts` prima che `wellFormed()` venga eseguito:**
     Il ciclo che cerca il `CreateGroup` (righe 233–237) scorre `byId.values()` **prima** di filtrare con `wellFormed(e.h)` (che viene chiamato solo alle righe 263 e 292!). Se nell'input c'è un oggetto `{ id: 'x', h: { family: 'registry', type: 'CreateGroup', groupId: null, signer: null }, sig: 's' }`, la riga 235 chiama `userOf(e)` che esegue `e.h.signer.kind` lanciando `TypeError: Cannot read properties of null (reading 'kind')`.
  2. **Crash alla riga 304 di `evaluate.ts` quando `h.prev` punta a un evento malformato nello store:**
     Gli eventi scartati da `wellFormed(h)` alla riga 292 restano comunque in `byId`. Se un secondo evento ha `h.prev = badPrev.id` dove `badPrev.h.signer` è `null`, la riga 304 esegue `p.h.signer.kind` senza verificare che `p` abbia superato `wellFormed(p.h)`, lanciando `TypeError: Cannot read properties of null (reading 'kind')`.
  3. **Crash alla riga 10 di `copies.ts` e in `canon()` (`hash.ts:5`):**
     Se un elemento `e` ha `e.h === null` ed `e.erasable !== undefined`, `cleanCopy(e)` accede a `e.h.erasableHash` lanciando `TypeError`. Se `e.h.payload` ha un riferimento circolare in memoria, `canon()` va in `RangeError: Maximum call stack size exceeded`.
  4. **Violazione della convergenza (`E2`) in `mergeCopies` (`copies.ts:23-25`) quando arrivano due oggetti con lo stesso `id` ma entrambi con hash non corrispondente (`idA === false && idB === false`):**
     In `copies.ts:24`: `if (!idB) return a;`. Se arrivano due eventi falsi con lo stesso `id: 'id-forgiato'`, uno con `groupId: 'altro'` (`e1`) e uno con `groupId: g` (`e2`), `evaluate([..., e1, e2], g)` tiene `e1` (che non appartiene al gruppo `g` e non compare in `st.events`), mentre `evaluate([..., e2, e1], g)` tiene `e2` (che appartiene a `g` e compare in `st.events` come `discarded`)! Anche se entrambi hanno `groupId: g`, se `e1` ha intestazione malformata (`why: 'intestazione malformata (E2)'`) ed `e2` ha intestazione ben formata (`why: 'firma o hash errati'`), `st.canonical()` cambia a seconda dell'ordine di arrivo!
- **PoC riproducibile (verificato in Vitest):**
  ```ts
  test('PoC RT3-04: 3 crash TypeError e 1 violazione di convergenza E2 in evaluate()', () => {
    const { g, a1, b1 } = trio();
    // 1. Crash riga 235 (userOf chiamato prima di wellFormed su falso CreateGroup)
    const crashCg: Ev = { id: 'x', h: { v: 1, groupId: null, signer: null as any, deps: [], auth: null, refs: [], family: 'registry', type: 'CreateGroup', schemaVersion: 1, payload: {} }, sig: 's' };
    expect(() => evaluate([...a1.store.values(), crashCg], g)).toThrow(TypeError);

    // 2. Crash riga 304 (h.prev punta a un evento con signer nullo)
    const badPrev: Ev = { id: 'bad-prev', h: { v: 1, groupId: g, signer: null as any, deps: [], auth: 'x', refs: [], family: 'members', type: 'MessageCreated', schemaVersion: 1, payload: {} }, sig: 's' };
    const nextEv = b1.msg(g, 'ciao', { prev: badPrev.id, seq: 1, detached: true });
    expect(() => evaluate([...a1.store.values(), badPrev, nextEv], g)).toThrow(TypeError);

    // 3. Crash riga 10 di copies.ts (e.h nullo con erasable presente)
    const nullH: Ev = { id: 'null-h', h: null as any, sig: 's', erasable: 'testo' };
    expect(() => evaluate([...a1.store.values(), nullH], g)).toThrow(TypeError);

    // 4. Violazione della convergenza (stesso insieme, ordine diverso -> canonical() diverso!)
    const baseEv = b1.msg(g, 'ciao', { detached: true });
    const e1: Ev = { id: 'id-forgiato', h: { ...baseEv.h, groupId: 'altro' }, sig: 's1' };
    const e2: Ev = { id: 'id-forgiato', h: { ...baseEv.h, groupId: g }, sig: 's2' };
    expect(evaluate([...a1.store.values(), e1, e2], g).canonical())
      .not.toBe(evaluate([...a1.store.values(), e2, e1], g).canonical());
  });
  ```
- **Fix consigliato:**
  1. All'ingresso di `cleanCopy` e `evaluate`, scartare o normalizzare subito gli oggetti privi di `wellFormed(e?.h)` o con `e.id !== eventIdOf(e.h)` prima di inserirli in `byId` (o prima di usarli in `cg` e nel controllo `h.prev` alla riga 304: verificare `selfState.get(h.prev)` o `wellFormed(p.h)`).
  2. In `copies.ts:23-25`, se `!idA && !idB`, scegliere in modo deterministico indipendente dall'ordine di arrivo (es. confrontando `canon(a.h) < canon(b.h)`), oppure non unire nello stesso slot `byId` due eventi il cui `e.id !== eventIdOf(e.h)`.

---

### RT3-05 [ALTO] — `story.ts` e `invariants.ts`: la mossa 15 con `nothing` (frontiera = `CreateGroup`) avvelena l'intersezione `I7` rendendo `remedy()` inefficace, e l'invariante `MEMBRI` (`invariants.ts:161`) è una tautologia vacua
- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/story.ts:96-100, 193-199`
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts:157-162`
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:394-406`
- **Analisi:**
  1. **Avvelenamento di `remedy()` tramite l'intersezione `I7`:**
     Nella v0.7, la mossa `15` di `story.ts` (righe 96–99) è stata modificata per testare `R2` ("di questo telefono non accetto nulla", frontiera = `CreateGroup`):
     ```ts
     const withF = m.b % 2 === 0 && info.frontier !== null;
     const nothing = !withF && m.b % 5 === 1 && on !== undefined && on.state(g).exists;
     d.user.block(d, withF ? { [g]: info.frontier! } : nothing ? { [g]: on!.state(g).path[0] } : {}, on);
     if (withF) info.blockedWithFrontier = true;
     ```
     Quando `nothing` è vero (`m.b % 5 === 1`), il dispositivo rubato `d` (che **prima** del furto aveva già firmato eventi onesti fino a `info.frontier !== null`!) viene bloccato con `frontiers: { [g]: CreateGroup }`, e `info.blockedWithFrontier` resta `false`.
     A fine partita, `remedy(s, all)` (`story.ts:193-199`) vede `info.blockedWithFrontier === false` e pubblica un **secondo** `BlockDevice` con `frontiers: { [s.g]: info.frontier }`.
     **Ma la regola `I7` (`evaluate.ts:394-405`) calcola l'INTERSEZIONE di tutti i blocchi che citano il gruppo `g`!**
     Poiché il blocco `nothing` cita il gruppo `g` con frontiera `CreateGroup` (il cui insieme accettato `s` è **vuoto**, `∅`), l'intersezione `∅ ∩ {eventi fino a info.frontier}` resta **per sempre `∅`**!
     Di conseguenza:
     - **A livello di protocollo (`I7`):** Un blocco con frontiera `CreateGroup` ("non accetto nulla") è **irreversibile**: a differenza di un blocco senza frontiera `{}` (che non entra nell'intersezione `I7` e può essere sanato da un secondo blocco con frontiera), un blocco che indica `CreateGroup` impedisce per sempre a qualunque blocco successivo di ripristinare l'insieme accettato! (Questo fatto cruciale non è menzionato in `I7`, `docs/PROTOCOL.md:132`).
     - **A livello di simulatore (`story.ts`):** `remedy(s, all)` fallisce silenziosamente nel ripristinare gli anelli del registro e i contenuti onesti scritti da `d` prima del furto!
  2. **Perché `checkStory` non se n'è accorto? Perché l'invariante 9 (`MEMBRI`, `invariants.ts:157-162`) è una tautologia matematicamente impossibile da falsificare!**
     Guardiamo `invariants.ts:158-162`:
     ```ts
     for (const [id, grant] of s.grant) {
       const view = fin.events.get(id);
       const gv = fin.events.get(grant);
       if (view?.rawReasons?.includes('c') && gv?.registry === 'link' && gv.effect) v.push(...);
     }
     ```
     In `story.ts:179`, `grant` è l'anello del registro che aveva aperto l'intervallo di `u` quando `u` ha firmato la voce onesta `id`. Quindi `grant` è nel passato causale di `id` (`inPast(grant, id) === true`), e per definizione di `anchorOf(id)` (`C7`), se `gv.registry === 'link'` allora `anchorOf(id) >= pathIdx.get(grant)`.
     Se inoltre `gv.effect === true`, allora al passo `start = pathIdx.get(grant)` `evaluate.ts` ha chiamato `open(u, seat, start)` creando un intervallo per `u` con `start <= anchorOf(id)`.
     Ma in `evaluate.ts:637-639`:
     ```ts
     if (iv) { if (iv.closures.some((c) => !inPast(e.id, c))) r.add('b'); }
     else if (intervals.some((x) => x.user === u && x.end !== null && x.end <= idx)) r.add('b');
     else r.add('c');
     ```
     Se esiste un intervallo per `u` con `start <= idx`, allora o `end === null || idx < end` (quindi `iv` esiste → al più `'b'`), oppure `end <= idx` (quindi entra nell'`else if` → `'b'`). **Non può MAI entrare nell'`else r.add('c')`!**
     Viceversa, quando l'anello onesto `grant` di `u02` viene reso `transparent` dal bug di `nothing` + `remedy()`, `gv.registry` diventa `'transparent'` e `gv.effect` diventa `false`, quindi l'`if` di `invariants.ts:161` è falso e non segnala che l'ammissione onesta e le spese di quel membro sono state distrutte!
- **PoC riproducibile (verificato in Vitest):**
  ```ts
  test('PoC RT3-05: mossa 15 con nothing rende remedy() inefficace e cancella un AddMember onesto pre-furto', () => {
    const moves: Move[] = [
      { k: 12, a: 1, b: 3, c: 2, d: 2 }, // u02 (onesto) assegna il posto mX a s0
      { k: 11, a: 1, b: 6, c: 0, d: 0 }, // u02 sincronizza con s01
      { k: 0,  a: 6, b: 0, c: 0, d: 0 }, // s01 scrive una spesa onesta
      { k: 13, a: 1, b: 1, c: 0, d: 0 }, // u02 viene rubato DOPO aver ammesso s0 (frontier = AddMember)
      { k: 15, a: 0, b: 1, c: 0, d: 0 }, // u01 blocca u02 con nothing (frontiera = CreateGroup)
    ];
    const s = runStory(moves, { users: 3, thieves: true });
    const all = settle(s);
    remedy(s, all);
    const fin = evaluate(all.store.values(), s.g);
    const u02 = s.owner.devices[1];
    const honestLinkId = s.stolen.get(u02)!.frontier!;
    // Anche dopo remedy(), l'AddMember onesto pre-furto di u02 è rimasto 'transparent' e i saldi sono spariti!
    expect(fin.events.get(honestLinkId)!.registry).toBe('transparent');
    expect(fin.seats.get('mX')!.holder).toBeNull();
    expect(fin.balances).toEqual({});
  });
  ```
- **Fix consigliato:**
  1. In `story.ts:97`, usare `nothing` (`frontiers: { [g]: CreateGroup }`) **solo** quando `info.frontier === null` (cioè quando il dispositivo rubato non aveva davvero scritto nulla di onesto in quel gruppo prima del furto), esattamente come previsto dalla semantica di `R2` ("di questo dispositivo, in questo gruppo, non c'è niente da accettare").
  2. In `PROTOCOL.md` (`I7`, riga 132), avvertire esplicitamente che indicare `CreateGroup` come frontiera è una scelta **definitiva** per l'intersezione `I7` (un secondo blocco non può più allargare l'insieme accettato; nel dubbio va usato un blocco senza frontiera per quel gruppo).
  3. In `invariants.ts:148-162`, verificare anche che ogni anello del registro scritto da un dispositivo del proprietario **prima** del furto (`!s.thiefEvents.has(l.id)`) abbia `fin.events.get(l.id)!.registry !== 'transparent'` dopo `remedy()`.

---

### RT3-06 [ALTO] — Fughe di stato in `Device.sign` (`world.ts:122-135`) con `deps.length > 16` (`Join` del ladro non in `thiefEvents` e salvati nonostante `detached: true`) e punti ciechi di `CHI CITA NON PAGA` (`invariants.ts:114-125`)
- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts:122-135`
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/story.ts:106-124`
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts:114-125`
- **Analisi:**
  1. **Bug in `Device.sign` (`world.ts:122-135`) quando `deps.length > 16`:**
     ```ts
     while (deps.length > 16) {
       const j = makeEvent({ ... type: 'Join', ... }, this.secret);
       this.add(j); this.last.set(groupId, j);
       deps = deps.slice(16); prev = j.id; seq += 1;
     }
     ...
     if (!o.detached) { this.add(ev); if (o.prev === undefined) this.last.set(groupId, ev); }
     ```
     - Se un chiamante passa `o.detached = true` (usato in `story.ts:107` per gli eventi nascosti del ladro `hide = true`) oppure `o.prev !== undefined` (usato per fare fork dal punto del furto `frontier`), il ciclo `while (deps.length > 16)` **ignora entrambi i flag**: aggiunge comunque `j` a `this.store` e **sovrascrive `this.last.set(groupId, j)`**!
     - Inoltre, in `story.ts:123`, `mark(e)` aggiunge a `s.thiefEvents` solo l'evento finale `e`, **non i `Join` intermedi `j` firmati dal ladro**! Di conseguenza i `Join` firmati dal ladro dopo il furto vengono trattati da `checkStory` (`invariants.ts`) come eventi **onesti** (`!s.thiefEvents.has(j.id)`), sfuggendo al controllo 6 (`LADRO: un suo Join non è in sospeso dopo il blocco`) e venendo addirittura confermati dalla radice nel controllo 8 (`RILASCIABILE`)!
  2. **Punto cieco in `CHI CITA NON PAGA` (`invariants.ts:114-125`):**
     - Alla riga 115: `if (d.user === s.owner) continue;` salta tutti i dispositivi del proprietario (anche quando non hanno scritto anelli del registro o sono dispositivi `simple`).
     - Alla riga 123: confronta solo `rawReasons` e non `activeReasons`. Ma come dimostrato dal nostro test, se il dispositivo `d` di Bruno aveva firmato l'unico evento testimone `wMsg` (`K3`) che rilasciava una spesa `x` di Carla scritta poco prima della rimozione di Carla, bloccare `d` senza frontiera fa prendere a `wMsg` `rawReasons = ['a']`. Per la regola `K3` ("non abbia alcun motivo di quarantena, **nemmeno uno già rilasciato**"), **nemmeno dopo che Bruno conferma `wMsg` con la propria radice (`rootAccept`) `wMsg` torna a fare da testimone**: la spesa `x` di Carla torna in quarantena (`activeReasons = ['b']`) e sparisce dai saldi per colpa del blocco del telefono di Bruno!
- **PoC riproducibile (verificato in Vitest):**
  ```ts
  test('PoC RT3-06: Join del ladro non tracciati in thiefEvents e perdita irreversibile del testimone K3 dopo blocco + rootAccept', () => {
    // 1. Join del ladro non tracciati in s.thiefEvents
    const moves: Move[] = [
      { k: 13, a: 2, b: 1, c: 0, d: 0 }, // u11 rubato
      ...Array.from({ length: 18 }, (_, i) => ({ k: 25, a: 0, b: 1, c: 7, d: 1 + (i % 3) })),
      { k: 25, a: 0, b: 1, c: 2, d: 0 }, // >16 teste con hide=true e o.prev=frontier
    ];
    const s = runStory(moves, { users: 3, thieves: true });
    const joins = [...s.devices[2].store.values()].filter((e) => e.h.type === 'Join');
    expect(joins.filter((j) => !s.thiefEvents.has(j.id)).length).toBeGreaterThan(0);

    // 2. Perdita del testimone K3 di un altro utente anche dopo rootAccept
    const { w, g, bruno, a1, b1, c1 } = trio();
    const x = c1.expense(g, 'mC', 300, { mA: 100, mB: 100, mC: 100 });
    w.sync(c1, b1);
    const wMsg = b1.msg(g, 'testimone'); // Bruno testimonia x prima della rimozione di Carla
    a1.removeMember(g, 'mC'); w.syncAll();
    expect(bal(a1, g)).toEqual({ mA: '-100', mB: '-100', mC: '200' });
    // Bruno blocca b1 senza frontiera e poi conferma wMsg con le 24 parole (rootAccept):
    bruno.block(b1, {}, a1);
    bruno.rootAccept(a1, g, wMsg.id);
    // wMsg di Bruno è rilasciato, ma x di Carla è tornata in quarantena ('b') e il saldo è sparito!
    expect(a1.state(g).events.get(wMsg.id)!.activeReasons).toEqual([]);
    expect(a1.state(g).events.get(x.id)!.activeReasons).toEqual(['b']);
    expect(bal(a1, g)).toEqual({});
  });
  ```
- **Fix consigliato:**
  1. In `world.ts:122-127`, rispettare `o.detached` e `o.prev === undefined` anche per i `Join` generati nel ciclo `while (deps.length > 16)`, e in `story.ts` marcare in `s.thiefEvents` (e `s.hidden` se `hide`) tutti gli eventi emessi dal dispositivo rubato durante la mossa.
  2. In `K3` (`PROTOCOL.md:240`), chiarire se un evento il cui unico motivo di quarantena era `(a)` (dispositivo bloccato dello stesso utente), una volta rilasciato dalla radice o da un altro dispositivo dello stesso utente, possa mantenere il ruolo di testimone per `(b)`, oppure documentare in `§18` che un blocco senza frontiera annulla anche le testimonianze `K3` prestate da quel dispositivo (richiedendo un secondo blocco con frontiera anziché `Accept(a)`).

---

## Parte 2 — Attacco alla Specifica di Trasporto, Relay e Sincronizzazione (`S0`–`S9`, `§10`, `§19`)

### RT3-07 [ALTO] — Menzogna sul checkpoint (`S5`) da parte di un dispositivo compromesso per sopprimere il reinvio `S6`, e DoS sulla casella dello storico (`S7`) tramite keep-alive ogni 59s e saturazione della quota 200 MB
- **Sezioni e righe:**
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:364-400, 687`
  - `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md:146-153`
- **Analisi di 3 vettori d'attacco combinati su `S5`–`S7`:**
  1. **Attacco A — Soppressione della consegna e chiusura prematura dell'outbox (`S5` + `S6`):**
     La v0.7 dichiara in `S5` (`PROTOCOL.md:377`) che il checkpoint è un'*attestazione* e non una prova di storage. Tuttavia, le regole operative di `S5`, `S6` e `S7` continuano a usare il checkpoint di un dispositivo come **oracolo di verità** per due decisioni critiche:
     - **Chiusura dell'outbox (`S6`, `PROTOCOL.md:383`):** *"Replicato: lo copre il checkpoint di almeno un dispositivo attivo di un altro membro attuale... Da qui esiste almeno un'altra copia, e l'outbox si chiude; prima, l'evento viene ripubblicato prima della scadenza."*
       Se un singolo dispositivo attivo di un altro membro è compromesso (o appartiene a un membro malevolo), gli basta copiare nei propri checkpoint gli `eventId` delle teste appena viste nelle buste (anche senza scaricare o conservare la parte cancellabile, dichiarando falsamente di possederla!) per far passare istantaneamente lo stato a **"Replicato"** e **chiudere l'outbox del mittente**, disattivando la ripubblicazione automatica prima della scadenza! Se il relay (complice o dopo un reset/scadenza) perde la busta prima che i membri onesti offline rientrino, e il dispositivo dell'autore va perso o offline, l'evento è perduto per sempre nonostante l'interfaccia avesse garantito "Replicato".
     - **Soppressione del soccorso agli altri dispositivi dello stesso utente (`S5` + `S6`):** Ancora più grave: se il telefono `b1` di Bruno è stato rubato (ma Bruno non se n'è ancora accorto) e Bruno ha un secondo dispositivo onesto `b2` (es. tablet a casa), `b1` e `b2` hanno identità di dispositivo distinte (`deviceId` diversi), quindi ciascuno ha il proprio checkpoint. Ma cosa succede quando `b2` rientra dopo la scadenza delle buste (`S7`)? In `S7` (`PROTOCOL.md:392`), chi risponde aspetta 0–30 s e **il relay mostra chi sta già rispondendo**. Il telefono rubato `b1` (che è un co-membro valido!) prenota per primo la casella di `b2` al tempo `t = 0s`!
  2. **Attacco B — Monopolizzazione infinita della prenotazione di 10 minuti in `S7` tramite "buste spazzatura" ogni 59 secondi:**
     Nella v0.7 (`PROTOCOL.md:392`), per rispondere a `F-09` è stata aggiunta la regola:
     *"La prenotazione vale solo finché arrivano buste: se per 60 secondi nella casella non arriva nulla da chi ha prenotato, decade, e lo stesso utente non può prenotare di nuovo lo stesso contatore."*
     **Come la buca l'attaccante:** Le buste inviate nella casella sono **cifrate end-to-end per il richiedente (`S3`/`S7`)**: il relay **non può decifrarle** né sapere se contengano gli eventi mancanti al richiedente o un singolo vecchio evento già posseduto ripetuto all'infinito (o un evento valido ma irrilevante)!
     - Il dispositivo malevolo (o `b1` rubato) prenota la casella del richiedente al secondo `0`, e invia **1 busta cifrata da pochi byte ogni 55 secondi** per tutti i **10 minuti** (11 buste in totale = ~2 KB!).
     - Poiché non passano mai 60 secondi di silenzio, la prenotazione **non decade mai** per 10 minuti!
     - E se nell'app ci sono 2 dispositivi rubati o 2 utenti complici, si alternano (o il primo aspetta che il richiedente incrementi il contatore del checkpoint appena riceve 1 solo evento col contagocce!), perché la regola dice *"lo stesso utente non può prenotare di nuovo **lo stesso contatore**"*: basta che l'attaccante mandi 1 evento vero dopo 9 minuti e 50 secondi; il richiedente, seguendo `S7` (*"Man mano che riceve, il richiedente ripubblica il checkpoint aggiornato"*), incrementa il contatore del proprio checkpoint da `c` a `c + 1`, **azzerando il divieto di riprenotazione** e permettendo allo stesso attaccante di riprenotare subito il contatore `c + 1` per altri 10 minuti! Con una storia di 100 eventi, l'attaccante blocca la sincronizzazione per **16 ore consecutive**!
  3. **Attacco C — Saturazione della quota della casella (`S7`, 200 MB) e assenza di ciclo di vita/cancellazione:**
     `§19` (`PROTOCOL.md:687`) fissa la quota della casella dello storico a `200 MB per (utente scrivente, casella)`.
     - La specifica **non definisce mai quando le buste nella casella vengono cancellate** (dopo ACK firmato dal destinatario? dopo scadenza? FIFO?). Se non c'è un comando autenticato di svuotamento/ACK da parte del proprietario della casella, una volta trasferiti 200 MB cumulativi nella vita del gruppo quel mittente non potrà mai più inviare storico a quel dispositivo.
     - Inoltre, se un dispositivo compromesso riempie la propria quota di 200 MB verso la casella di `b2` con buste cifrate valide ma contenenti payload spazzatura (o copie ridondanti con nonce diversi, che producono ciphertext diversi e quindi non sono deduplicate dal relay!), `b2` è costretto a scaricare e decifrare 200 MB di spazzatura.
- **Fix consigliato:**
  1. **Prenotazione `S7` (`PROTOCOL.md:392`):** Imporre un **tempo massimo assoluto non rinnovabile** per ogni prenotazione (es. **massimo 90 secondi totali**, indipendentemente dal traffico inviato), dopodiché qualunque altro membro può inviare ciò che manca secondo l'ultimo checkpoint pubblicato dal richiedente. Inoltre, non permettere allo stesso `userId` di ottenere una nuova prenotazione per quella casella per i successivi **10 minuti** anche se il contatore del checkpoint del richiedente avanza, a meno che nessun altro risponda entro 30s.
  2. **Ciclo di vita della casella `S7`:** Specificare che il dispositivo destinatario, man mano che scarica e verifica le buste dalla propria casella, invia al relay un `MailboxAck(fino_a_offset)` autenticato che elimina le buste lette e libera immediatamente la quota dei mittenti; più una scadenza automatica (es. 7 giorni) per le buste non lette.
  3. **Soglia di "Replicato" in `S6`:** In gruppi con $\ge 3$ membri, chiudere definitivamente l'outbox (smettendo di ripubblicare prima della scadenza) solo quando l'evento è coperto dai checkpoint di **almeno 2 membri distinti** (o quando tutti gli altri membri attuali lo coprono).

---

### RT3-08 [ALTO] — Blackout delle revoche (`BlockDevice`) di ex-membri (`S0` + `S1` + `I7`) e deadlock della finestra mobile 4 blocchi/30gg (`S0`) durante il recupero multi-gruppo
- **Sezioni e righe:**
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:132, 346-356, 377, 685`
  - `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md:53, 141-142, 151`
- **Analisi di 2 difetti strutturali tra `S0`, `S1` e `I7`:**
  1. **Difetto A — Un ex-membro rimosso non può né depositare né far leggere ai membri del gruppo il `BlockDevice` di un suo dispositivo rubato (`S0` + `S1` + `I7`):**
     - Supponiamo che Bruno sia stato membro del gruppo `G`, abbia partecipato a spese e pagamenti, e poi sia uscito (`Leave` + `RemoveMember`) e sia stato tolto dalla lista d'accesso `S1` del relay.
     - Una settimana dopo, a Bruno rubano il vecchio telefono `b1` (o Bruno scopre che prima della rimozione `b1` era stato usato da un ladro per firmare conferme/annullamenti di pagamento nel gruppo `G`).
     - Il ladro con `b1` può ancora firmare eventi con `auth` vecchio (che finiscono in quarantena `b`, ma se erano già stati testimoniati prima della rimozione contano!). Bruno usa le 24 parole per firmare un `BlockDevice(b1)` con la frontiera per `G`.
     - **Ma `S0` (`PROTOCOL.md:346`) stabilisce:**
       *"Possono depositarli il titolare, un co-membro o chi è in sala d'attesa (S8). La catena è leggibile dagli utenti che condividono una lista d'accesso con il titolare e dalla radice del titolare."*
     - Poiché Bruno **non è più nella lista d'accesso `S1` del gruppo `G`**:
       1. Se Bruno non ha altri gruppi su quel relay, il relay non lo riconosce nemmeno come utente ammesso per depositare!
       2. Anche se Bruno deposita il `BlockDevice` sul relay, **i membri attuali di `G` non condividono più alcuna lista d'accesso `S1` con Bruno**, quindi il relay **nega loro la lettura della catena d'identità di Bruno (`S0`)**!
       3. Inoltre, in `S5` (`PROTOCOL.md:369`), il checkpoint riassume le catene d'identità *"per ogni membro"*: se intende "membro attuale", nemmeno lo scambio peer-to-peer via `S5` propaga i nuovi `BlockDevice` degli ex-membri!
       Di conseguenza, il dispositivo rubato `b1` dell'ex-membro **non risulta mai bloccato** per il gruppo `G`, e tutti gli eventi fraudolenti firmati da `b1` prima della rimozione restano validi nei saldi di `G`!
  2. **Difetto B — Esaurimento e deadlock della quota "4 blocchi ulteriori ogni 30 giorni per dispositivo" (`S0` + `I7`):**
     - Nella v0.7 (`PROTOCOL.md:346, 685`), il primo `BlockDevice` di un dispositivo `d` è sempre accettato, e i blocchi successivi di `d` sono limitati a **4 ogni 30 giorni** (*"Il client mette in ogni blocco le frontiere di tutti i gruppi che conosce in quel momento, così di norma ne bastano uno o due"*).
     - **Scenario 1 (Recupero da zero su installazione nuova, `§13`):** Anna perde il telefono `a1` (con cui amministrava 8 gruppi su relay diversi) e installa l'app da zero con le 24 parole:
       1. Subito (1° blocco, sempre accettato): blocca `a1` senza frontiere (`frontiers = {}`) perché non ha ancora lo storico.
       2. Dal manifest (`S9`), il nuovo dispositivo `a2` scopre gli 8 gruppi e si collega ai rispettivi relay per scaricare lo storico dalla casella (`S7`).
       3. **Ma lo storico dei vari gruppi arriva in momenti diversi** (alcuni co-membri rispondono dopo 1 minuto, altri dopo 2 ore, altri il giorno dopo, altri dopo 3 giorni!).
       4. Ogni volta che lo storico di un gruppo `G_i` è completo, `C5` (`PROTOCOL.md:195`) dice: *"Quando il proprietario ha bloccato senza frontiera il dispositivo con cui amministrava, l'app gli propone, **appena lo storico è arrivato**, un secondo blocco con la frontiera giusta."*
       5. Dopo che sono arrivati i primi 4 gruppi ($G_1, G_2, G_3, G_4$) e Anna ha confermato i 4 blocchi con frontiera, **la quota di 4 blocchi ulteriori in 30 giorni su `S0` è esaurita!** Quando il giorno dopo arriva lo storico dei gruppi $G_5, G_6, G_7, G_8$, **i relay rifiutano per 30 giorni il `BlockDevice` con le frontiere di $G_5..G_8$**, lasciando quei 4 gruppi paralizzati in quarantena (e non amministrabili per `C3`!) per un mese intero!
     - **Scenario 2 (Intersezione distruttiva `I7` se un blocco intermedio aveva una frontiera errata o `CreateGroup`):** Come dimostrato in **RT3-05**, poiché `I7` fa l'**intersezione** di tutti i blocchi che citano un gruppo, se l'utente (o il client) per errore include un gruppo di cui non ha ancora lo storico completo in un blocco con frontiera parziale (o `CreateGroup`), **nessun blocco successivo potrà mai più allargare la frontiera**, nemmeno aspettando 30 giorni!
- **Fix consigliato:**
  1. **Per `S0` / `S1` (ex-membri):** Consentire ai membri attuali di un gruppo `G` di leggere sul relay le catene d'identità (`S0`) non solo di chi è nella lista d'accesso corrente `S1`, ma anche di una lista di **`pastUserIds` (ex-membri storici)** allegata alla lista d'accesso `S1` (o consentire la lettura di `S0` per qualunque `userId` conosciuto, dato che `userId` è un hash pseudonimo di 32 byte e gli eventi `S0` non contengono l'elenco dei gruppi perché le chiavi di `frontiers` sono offuscate con `H(groupId || nonce)`!). Inoltre, in `S5`, includere il riepilogo `S0` per tutti gli utenti che hanno mai avuto un posto nel registro (`seats`), non solo per i `currentMembers`.
  2. **Per `S0` / `I7` (blocchi con frontiera):**
     - Sul relay (`S0`), invece di contare "4 blocchi in 30 giorni", permettere a un nuovo `BlockDevice` con un contatore/timestamp superiore di **sostituire** sul relay i `BlockDevice` precedenti dello stesso dispositivo (mantenendo in `S0` al massimo gli ultimi 2 `BlockDevice` per dispositivo), oppure alzare il limite a 32/mese.
     - In `I7`, valutare se un `BlockDevice` con un `seq` esplicito della radice possa **aggiornare** la frontiera anziché solo intersecarla (oppure vietare al client di inserire `CreateGroup` come frontiera automatica finché lo storico non è allineato).

---

### RT3-09 [MEDIO] — Stallo permanente dell'outbox (`S6`) quando mancano ≥9 parti cancellabili (`erasable`) in `S5`, e amputazione delle teste oltre 64 KB
- **Sezioni e righe:**
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:367, 373, 383, 692`
  - `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md:148, 151`
- **Analisi:**
  1. **Troncamento della testa in `S5` oltre 8 parti cancellabili mancanti (`PROTOCOL.md:367`):**
     *"per ogni dispositivo autore, fino a 8 eventId che la replica possiede senza la parte cancellabile, pur avendone una dichiarata (`erasableHash` presente, byte assenti). **Se a un autore ne mancano più di 8, la replica dichiara come testa di quell'autore l'evento che precede il nono mancante: si ferma lì**, senza allungare l'elenco."*
     **Contraddizione diretta con la riga 375 dello stesso `S5`:**
     Alla riga 375, la specifica afferma: *"e un autore che non pubblica mai il contenuto di un suo evento non blocca la sincronizzazione di nessuno: quell'evento resta 'contenuto mancante' per tutti, e nessuno ha nulla da rispedire."*
     Questo è **vero per $\le 8$ eventi senza contenuto, ma FALSO per $\ge 9$ eventi senza contenuto!**
     **Controesempio esatto:**
     - Il dispositivo `b1` di Bruno (o un dispositivo poi andato perso il cui testo cancellabile non è mai arrivato agli altri) pubblica 9 messaggi $m_1, \dots, m_9$ di cui ha trasmesso solo l'intestazione e la parte fissa, senza mai trasmettere i byte di `erasable` (oppure in futuro, quando `Redact` §9.4 sarà attivo, 9 messaggi vengono cancellati fisicamente).
     - Successivamente, `b1` pubblica 500 spese e messaggi normali e completi $e_{10}, \dots, e_{509}$.
     - Tutte le repliche del gruppo ($a_1, c_1, \dots$) ricevono e valutano regolarmente $e_{10}, \dots, e_{509}$ (perché `E7` non richiede la parte cancellabile per valutare un evento!).
     - Tuttavia, quando $a_1$ e $c_1$ devono costruire il proprio checkpoint `S5`, per `b1` mancano **9** parti cancellabili ($m_1 \dots m_9$). Per la regola di `S5` (riga 367), $a_1$ e $c_1$ **devono dichiarare come testa di `b1` l'evento che precede $m_9$ (cioè $m_8$)**!
     - Di conseguenza, **nessun checkpoint nel gruppo coprirà mai $e_{10}, \dots, e_{509}$!**
     - Per `S6` (`PROTOCOL.md:383`), tutti gli eventi $e_{10}, \dots, e_{509}$ di `b1` restano **per sempre "NON REPLICATI" e "IN ATTESA"**, l'outbox di `b1` **non si chiude mai**, `b1` continua a ripubblicare in loop $e_{10}, \dots, e_{509}$ sul relay a ogni scadenza e a inondare le caselle `S7` di tutti i membri con eventi che in realtà tutti possiedono già!
  2. **Omissione delle teste sopra 64 KB (`PROTOCOL.md:692`):**
     Se un dispositivo onesto `b1` ha subito anche un solo fork accidentale (o se la dimensione complessiva del checkpoint supera 64 KB per l'accumularsi di dispositivi storici, `§18`), la replica omette tutte le teste di `b1` (*"dichiara di non coprire nulla di suo"*), scatenando una tempesta di ritrasmissioni dall'outbox di `b1` e dalle repliche che cercano di colmare la lacuna apparente in `S7`.
- **Fix consigliato:**
  In `S5` (`PROTOCOL.md:367`), **non arretrare mai la testa strutturale dichiarata (`prev`)** quando mancano più di 8 parti cancellabili! Dichiarare sempre la vera testa strutturale valutata (così la copertura strutturale del grafo avanza sempre), e se per un autore mancano $> 8$ parti cancellabili, elencare le prime 8 (o una finestra scorrevole di 8) più un flag booleano `moreMissingContent: true`. In `S6`, considerare un evento $e$ coperto (con contenuto) se $e \le \text{head}$ e ($e$ non ha `erasableHash`, oppure `moreMissingContent === false` ed $e$ non è tra gli 8 mancanti, oppure $e$ precede il primo dei mancanti).

---

## Parte 3 — Attacco a Crittografia, Onboarding e Recupero (`§11`–`§13`, `S3`, `S8`, `S9`, `I2`)

### RT3-10 [MEDIO] — Crittografia delle buste (`S3`/`S9`), prova di possesso (`I2`), inviti (`S8`), Strada B (`§12`) e avvelenamento del manifest (`S9`)
- **Sezioni e righe:**
  - `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md:124, 360, 404, 418-425, 436, 452-466`
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:80-84`
  - `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts:61-64`
- **Analisi di 5 vulnerabilità e lacune crittografiche/di recupero:**
  1. **Assenza di binding nei `wrap` (`crypto_box_seal` in `S3` e `S9`, `PROTOCOL.md:360, 420`):**
     In `S3`, la chiave simmetrica di 32 byte $K$ viene sigillata per ciascun destinatario con `crypto_box_seal(K, pk_dest)`. `crypto_box_seal` cifra **solo** i 32 byte di $K$ con una chiave effimera anonima, senza Associated Data (AAD) e senza legare il `wrap` all'intestazione della busta o al `deviceId` del destinatario.
     - Sebbene la busta intera sia firmata dal dispositivo mittente e l'intestazione sia AAD dell'`XChaCha20-Poly1305`, se il mittente stesso è malevolo (o un dispositivo rubato) può costruire una busta in cui inserisce un `wrap` copiato da una busta precedente (o in `S9` da un manifest precedente), oppure destinare tutti i 64 `wrap` solo a un sottoinsieme di dispositivi e mettere byte casuali negli altri `wrap`.
     - Poiché i `wrap` sono anonimi e mescolati (*"nessun identificativo di destinatario, ordine mescolato"*), un dispositivo onesto a cui il mittente malevolo ha omesso o corrotto il `wrap` deve eseguire fino a **64 operazioni `crypto_box_seal_open` (moltiplicazioni scalari X25519)** per ogni busta prima di scoprire che nessun `wrap` si apre (amplificazione CPU 64x per DoS sui client mobili!), e per `S5` (*"Chi riceve una busta valida in cui nessun wrap si apre non pubblica nulla: rilegge i checkpoint altrui..."*) non può nemmeno dimostrare crittograficamente a terzi che la busta del mittente non conteneva un `wrap` valido per la propria chiave!
  2. **Prova di possesso (`PoP`) in `I2` incompleta nel simulatore e priva di `userId`/contesto nell'enrolment (`PROTOCOL.md:124, 436`, `evaluate.ts:83`):**
     - In `PROTOCOL.md:124` (`I2`), la prova di possesso è definita come *"la firma del dispositivo, con il prefisso della richiesta di arruolamento, sulle proprie due chiavi pubbliche (`signKey` e `encKey`)"*.
     - Nel simulatore (`evaluate.ts:83` e `world.ts:63`), `AddDevice` non contiene affatto `encKey` né `recoveryPub`, e verifica solo `verify(p.signPub, H('enroll', p.signPub), p.pop)`.
     - Anche nella specifica `I2` (`PROTOCOL.md:124`), la `PoP` firma solo `(prefisso || signKey || encKey)` ma **non include alcuna prova di possesso per la chiave privata X25519 (`encKey`)** (una firma Ed25519 con `signKey` su `encKey` dimostra solo che chi possiede `signKey` ha scelto la stringa `encKey`, NON che possiede lo scalare segreto X25519 di `encKey`!). Se un dispositivo o QR malevolo nella Strada B (`§12`) sostituisce `encKey` con la chiave pubblica X25519 di un dispositivo altrui (Rogue Encryption Key Attack) e firma `(signKey || victim_encKey)` con la propria `signKey`, la `PoP` Ed25519 è **valida**!
  3. **Collisione / brute-force sul "codice breve" in `S8` (sala d'attesa) e `§12` (Strada B):**
     In `S8` (`PROTOCOL.md:404`), quando un invitato usa un invito intercettato, il proprietario confronta *"un codice breve ricavato dallo `userId`"* (e in `§12` Strada B *"il codice breve mostrato dai due schermi"*). La specifica non definisce la lunghezza in bit di questo codice breve!
     Poiché `userId = BLAKE2b-256(rootPub)` è generato offline a costo zero dall'attaccante, se il "codice breve" è di 4–6 cifre decimali ($\approx 13\text{–}20\text{ bit}$) o 4 caratteri alfanumerici ($\approx 20\text{–}24\text{ bit}$), un attaccante che intercetta il link d'invito (`S8`) calcola una collisione su `codice_breve(userId)` in **meno di 50 millisecondi** su un normale portatile, presenta la propria richiesta in sala d'attesa con lo stesso identico codice breve della vittima, e viene ammesso dal proprietario nel gruppo!
  4. **Avvelenamento e bloat del Manifest personale (`S9`, `PROTOCOL.md:418-425`) da parte di un dispositivo bloccato per 36 mesi:**
     - `S9` (`PROTOCOL.md:422`) stabilisce che *"Il manifest di un dispositivo bloccato non viene tolto prima [dei 36 mesi]"* e che *"Chi legge fa l'unione dei manifest trovati su tutti i relay e di tutti i dispositivi"*.
     - Un dispositivo rubato `a1` prima di essere bloccato (o verso un relay che non ha ancora ricevuto il `BlockDevice`) può pubblicare un manifest di **16 KB** (`§19`) riempito con **centinaia di gruppi fasulli e centinaia di indirizzi IP/hostname di relay controllati dall'attaccante**.
     - Poiché il manifest di `a1` resta sui relay per **36 mesi** anche dopo il blocco di `a1`, e ogni nuovo dispositivo dell'utente (`§12`, `§13`) fa l'**unione** di tutti i manifest (incluso quello del dispositivo bloccato `a1`) e tenta di collegarsi ai relay elencati per *"validare da zero come in S8"* ogni voce, ogni volta che l'utente arruola o recupera un dispositivo nei 3 anni successivi il suo client si collegherà automaticamente a tutti i server malevoli dell'attaccante (rivelando il proprio indirizzo IP, il momento del recupero e la chiave pubblica del nuovo dispositivo!).
  5. **Recupero "Proprietario perso" (`§13.2`, `PROTOCOL.md:462`) e vulnerabilità al riporto parziale o gonfiato:**
     In `§13.2`, quando il proprietario perde tutto, un membro crea un gruppo nuovo e riporta i saldi come normali spese `ExpenseCreated` citando nella parte fissa il vecchio `groupId` e i vecchi `memberId`. Tuttavia:
     - Nel nuovo gruppo, quelle spese di riporto sono normali `ExpenseCreated` soggette a `§9.1`: **qualunque membro del nuovo gruppo può modificarle (`ExpenseEdited`) o annullarle (`ExpenseDeleted`) in qualsiasi momento successivo**!
     - Inoltre, se un membro nel nuovo gruppo non possiede più lo storico del vecchio gruppo (es. ha fatto recupero sul nuovo gruppo), non può eseguire il controllo incrociato automatico.
- **Fix consigliato:**
  1. **In `S3` e `S9`:** Sigillare nei `wrap` non solo `K`, ma `K || eventId_busta_o_manifest || recipientDeviceId` (verificando dopo `crypto_box_seal_open` che i due campi coincidano), e aggiungere un tag anonimo di 2 byte (calcolato come `BLAKE2b(K || recipientDeviceId)[0..1]`) accanto a ogni `wrap` per ridurre da 64 a ~1 i tentativi di decifratura X25519.
  2. **In `I2`:** Includere nella `PoP` dell'`AddDevice` anche `userId` (per evitare replay cross-user) e un legame crittografico con `encKey` (es. derivando o firmando con XEd25519 / includendo anche `encKey` e `recoveryPub` in `evaluate.ts:80-84`).
  3. **In `S8` e `§12`:** Specificare che il codice di verifica su schermo deve avere **almeno 60–80 bit di entropia** (es. 6 parole da un dizionario o 12–16 caratteri base32) oppure essere derivato tramite una KDF lenta (Argon2id) su `inviteId || userId` per impedire il grinding offline di `userId`.
  4. **In `S9`:** Quando un dispositivo legge i manifest (`S9`), **ignorare i manifest firmati da dispositivi bloccati** non appena esiste almeno un manifest più recente firmato da un dispositivo **attivo non bloccato** (o dalla radice); usare il manifest di un dispositivo bloccato **solo come fallback** quando non esiste alcun manifest di un dispositivo non bloccato.

---

### RT3-11 [MEDIO] — Controlli mancanti in `evaluate.ts` su `CreateGroup`, `evalIdentity` e `SetRelays`, e stack overflow residuo in `buildObjects -> calc()`
- **File e righe:**
  - `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:73-88, 262-271, 535-561, 757-776`
- **Analisi:**
  1. **Bypass dei controlli strutturali in `evalIdentity` (`evaluate.ts:73-88`):**
     `evalIdentity` non verifica:
     - `knownVersions.has(e.h.v)` (`e.h.v === 1`): un `AddDevice` o `BlockDevice` con `v: 99` viene accettato!
     - `e.h.deps.length === 0`, `e.h.auth === null`, `e.h.seq === undefined`, `e.h.prev === undefined` (violando `E1` e `I1`).
     - `e.h.refs.length === 0` per `AddDevice` e `e.h.refs.length === 1` per `BlockDevice`.
  2. **Bypass di `v` e `schemaVersion` su `CreateGroup` (`evaluate.ts:262-271`):**
     `cgOk` non controlla `knownVersions.has(cg.h.v)` né `knownRegistry.has(tk(cg))` (`schemaVersion === 1`), accettando un `CreateGroup` con `v: 99` e `schemaVersion: 99`.
  3. **Validazione lasca in `SetRelays`, `AddMember`, `Rebind` (`evaluate.ts:535-561`):**
     - `SetRelays` (riga 556) non verifica che gli elementi di `p.relays` siano stringhe non vuote e distinte: `a1.setRelays(g, ['relay-1', 12345 as any])` o `['relay-1', 'relay-1']` viene accettato come efficace!
     - `AddMember` e `Rebind` (righe 540, 550) accettano `memberId: ""` e `userId: ""` (stringa vuota).
  4. **Funzione ricorsiva residua `calc()` in `buildObjects` (`evaluate.ts:757-776`):**
     Mentre `complete`, `past` e `anc` sono state rese iterative in v0.7 (`F-11`), `calc(e)` dentro `buildObjects` richiama ancora sé stessa ricorsivamente su `e.h.refs.map(r => calc(byId.get(r)!))`. Su una catena lunga di `MessageEdited` o `ExpenseEdited` valutata a partire dalla foglia, `calc()` manda in stack overflow (`RangeError`) il valutatore; inoltre la costruzione di `ancMemo` (riga 794) ricalcola gli insiemi di antenati a ogni chiamata di `resolve(o)`.
- **PoC riproducibile (verificato in Vitest):**
  ```ts
  test('PoC RT3-11: BlockDevice con v:99/seq/prev/deps viene accettato e SetRelays accetta numeri', () => {
    const { w, g, anna, a1, a2 } = trio();
    const blk = anna.block(a2, {}); w.identity.pop();
    const malformedBlk: Ev = makeEvent({ ...blk.h, v: 99, seq: 42, prev: 'x', auth: 'y', deps: ['z'], refs: [a2.deviceId, 'extra'] }, (anna as any).root.secret);
    expect(evalIdentity([...w.identity, malformedBlk]).devices.get(a2.deviceId)!.blocks).toHaveLength(1);

    const sr = a1.setRelays(g, ['relay-1', 12345 as any]);
    expect(a1.state(g).events.get(sr.id)!.effect).toBe(true);
    expect(a1.state(g).relays).toEqual(['relay-1', 12345]);
  });
  ```
- **Fix consigliato:**
  1. In `evalIdentity` (`evaluate.ts:74-88`), verificare `e.h.v === 1 && e.h.auth === null && e.h.deps.length === 0 && e.h.seq === undefined && e.h.prev === undefined && e.h.domain === undefined`, più `e.h.refs.length === 0` per `AddDevice` e `e.h.refs.length === 1` per `BlockDevice`.
  2. In `cgOk` (`evaluate.ts:262`), verificare `knownVersions.has(cg.h.v) && knownRegistry.has(tk(cg)) && cg.h.domain === undefined`.
  3. In `SetRelays` (`evaluate.ts:556`), verificare `nw.every(r => typeof r === 'string' && r.length > 0) && new Set(nw).size === nw.length`.
  4. Riscrivere `calc()` in `buildObjects` (`evaluate.ts:757-776`) con uno stack esplicito iterativo come già fatto per `complete()`, `past()` e `anc()`.
