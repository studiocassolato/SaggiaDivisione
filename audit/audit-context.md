---
cursor:
  subagentId: "bc-6441294b-f25d-5637-8baa-4e47bb8e9792"
---

# Audit Context Dossier — SaggiaDivisione (v0.7 + PR #9)

**Repository:** `/agent/repos/SaggiaDivisione` (`origin/main`, commit `d9a72e295f4ee405b920c6d8a6dfbbc783426876`)
**Metodologia:** Trail of Bits `audit-context-building` (orientamento architetturale, confini di fiducia, invarianti cross-funzione, analisi micro block-by-block delle funzioni con tracciamento dei callee, assunzioni `nothing found` e questioni aperte; nessun verdetto di vulnerabilità o rating di severità).
**Specifica di riferimento:** `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md` (v0.7) e `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md`.

---

## Parte 1 — Orientamento di Sistema, Modello di Dominio, Confini di Fiducia e Invarianti Globali

### 1.1. Mappa dei Moduli (`simulator/src/`)

| Modulo | Percorso assoluto | Ruolo architetturale |
|---|---|---|
| `types.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/types.ts` | Definizioni strutturali dei tipi base del nucleo (`Hash`, `Signer`, `Family`, `Domain`, `Header`, `Ev`). |
| `hash.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/hash.ts` | Serializzazione JSON canonica deterministica (`canon`) e funzione di hash con separazione di dominio a 128 bit (`H`). |
| `crypto.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/crypto.ts` | Primitiva crittografica simulata deterministica (`keypair`, `sign`, `verify`, `userIdOf`, `eventIdOf`, `groupIdOf`, `makeEvent`) basata su registro in-memory `secrets`. |
| `copies.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts` | Normalizzazione della parte cancellabile (`cleanCopy`) e fusione commutativa/idempotente di copie multiple dello stesso evento (`mergeCopies`, regola E2). |
| `evaluate.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts` | Motore di valutazione di riferimento "da zero" (§17): implementa i livelli 0 (forma/autenticità/completezza), 1 (`evalIdentity`), 2 (registro di controllo C0–C10), 3 (membership e `Leave` M1–M2), 4 (validità di base K1, quarantena K2, rilasci K3–K4) e regole di dominio (§9 versioni V1, spese P1–P2, pagamenti P3–P4, chat). |
| `world.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts` | Contenitore di repliche in-memory (`Replica`, `User`, `Device`, `World`), generazione di eventi firmati da dispositivi o radice (inclusa la catena automatica di `Join` per >16 teste, E6) e sincronizzazione diretta tra store. |
| `relay.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/relay.ts` | Simulatore del relay di trasporto (`VirtualRelay`, `Clock`, regole S0–S9): catene d'identità e rate-limit, challenge/sessioni, scheda del gruppo e liste d'accesso (`AccessList`), registro append-only delle buste (`Envelope`) con epoch/offset, checkpoint (`Checkpoint`), caselle di posta (`mailboxes`) con prenotazioni (`reserve`), sala d'attesa (`requestEntry`), manifest personali (`Manifest`) e iniezione di guasti/malafede (`hiddenIdentity`, `withhold`, `dropMailbox`, `rollback`, `wipe`). |
| `client.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts` | Logica del client onesto lato rete (`Phone`, `Net`, `checkpointBody`, `covers`, `recoverWithWords`, `readManifestsWithWords`): sincronizzazione identità, `push`/`pull` buste, pubblicazione e verifica checkpoint, calcolo stati di consegna (`delivery`, S6), risposta alle richieste di storico in casella (`help`, S7), gestione liste d'accesso con avviso di rimozione (`publishList`, `farewell`, `checkList`, S1), inviti (`invite`, `requestEntry`, `admit`, S8) e manifest (`writeManifest`, S9). |
| `keystore.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/keystore.ts` | Macchina a stati del processo di firma locale e recupero da crash/ripristino (`SigningApp`, regola I9): separazione tra database (`groups`, `store`, `pending`) e keystore (`counters`), protocollo di firma in 3 passi, tabella di avvio (`startup`) e seconda difesa contro database arretrato. |
| `riporto.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/riporto.ts` | Procedura "proprietario perso" (§13.2): decomposizione dei saldi in debiti minimi (`debtsOf`), abbinamento vecchi/nuovi posti (`matchSeats`), generazione di spese di riporto (`carryOver`) e verifica incrociata indipendente (`checkCarry`). |
| `story.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/story.ts` | Generatore deterministico di storie guidato da vettori di mosse (`runStory`, `settle`, `remedy`) per property-based testing con avversario (dispositivi rubati, omissione `deps`, fork `prev`, eventi nascosti). |
| `invariants.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts` | Oracolo di verifica indipendente ("regole d'oro"): `zeroSum`, `financeCheck` (ricalcolo saldi indipendente da `evaluate`) e `checkStory` (convergenza, niente sparisce, identità, chi cita non paga, neutralizzazione ladro, conservazione decisioni oneste, rilasciabilità). |

---

### 1.2. Attori, Livelli di Fiducia ed Entrypoint

| Attore | Fiducia (`trust`) | Capacità nel protocollo e nel simulatore | Entrypoint principali raggiunti |
|---|---|---|---|
| **Eventi in ingresso (`all: Iterable<Ev>`)** | `untrusted` | Qualsiasi sequenza di oggetti `Ev` ricevuti dalla rete, da peer o da backup; possono avere hash non corrispondenti, firme invalide, campi mancanti o tipi ostili (`__proto__`), `deps` omesse, `auth` obsoleti o fork `prev`. | `cleanCopy`, `mergeCopies`, `wellFormed`, `evalIdentity`, `evaluate`, `Replica.add`, `Phone.incoming`. |
| **Dispositivo rubato / Membro avversario** | `untrusted` (con chiavi valide fino al blocco) | Possiede una chiave `secret` registrata in `secrets` (valida fino a `BlockDevice` con frontiera); può firmare eventi autentici, biforcare `prev`, ancorarsi a `auth` vecchi, omettere `deps`, pubblicare liste o inviti (se `principal` del proprietario prima del blocco). | `Device.sign`, `VirtualRelay.post`, `VirtualRelay.publishList`, `VirtualRelay.putCheckpoint`, `VirtualRelay.reserve`, `VirtualRelay.postMailbox`. |
| **Esterno in sala d'attesa (Newcomer)** | `untrusted` | Possiede un `Invite` intercettato o ricevuto e una propria catena d'identità; non è in `AccessList`. | `VirtualRelay.challenge`, `VirtualRelay.requestEntry`. |
| **Relay (`VirtualRelay`)** | `semi-trusted` (onesto ma curioso / bizantino sulla disponibilità) | Non possiede chiavi di firma di utenti o dispositivi; può omettere buste (`withhold`), scartare dalla casella (`dropMailbox`), nascondere blocchi (`hiddenIdentity`), tornare a uno snapshot vecchio (`rollback`) o azzerarsi (`wipe`). | Interagisce con `Phone` tramite le risposte di `read`, `readIdentity`, `readList`, `checkpoints`, `takeMailbox`, `manifests`. |
| **Dispositivo onesto (`Device` / `Phone` / `SigningApp`)** | `trusted` (ma soggetto a crash e ripristino DB) | Segue le regole di composizione di `world.ts`, `client.ts` e `keystore.ts`; può subire spegnimenti tra i passi 1-2-3 o ripristini di snapshot DB vecchi. | `Phone.sync`, `Phone.publishList`, `Phone.admit`, `SigningApp.sign`, `SigningApp.startup`, `carryOver`. |
| **Radice dell'utente (`User` — 24 parole)** | `trusted` | Custodisce `root.secret`; unica autorità per `AddDevice`, `BlockDevice`, `AcceptControl`, `Annul`, `SetRelays` riduttivi e salto del contatore in `AccessList`. | `User.addDevice`, `User.block`, `User.rootSign`, `Phone.publishList({ root })`, `recoverWithWords`. |

---

### 1.3. Stato Persistente e Flussi tra Moduli

1. **Registro crittografico globale (`secrets` in `crypto.ts:L9`):**
   - `Map<string, string>` globale al processo che associa `pub -> seed`.
   - Scritto esclusivamente da `keypair` (`crypto.ts:L13`); letto da `verify` (`crypto.ts:L18`).
2. **Store locale della replica (`Replica.store` e `Replica.undecided` in `world.ts:L11-L13`):**
   - `store: Map<Hash, Ev>` mantiene una copia normalizzata per `id`; `undecided: Ev[]` accumula le copie con `id` uguale ma firma diversa quando `sigOk` restituisce `undefined` (perché l'`AddDevice` del firmatario non è ancora nello `store`).
   - Alla chiamata `Replica.state(groupId)` (`world.ts:L28-L30`), `store.values()` e `undecided` vengono passati insieme a `evaluate`, dove `evalIdentity` viene eseguita sull'intero insieme prima della deduplicazione tramite `mergeCopies` (`evaluate.ts:L210-L222`).
3. **Stato del cliente di rete (`Phone` in `client.ts:L109-L135`) e Keystore (`SigningApp` in `keystore.ts:L17-L28`):**
   - `Phone` mantiene cursori di lettura per `(relayId, groupId)`, insieme `closed` (outbox chiusa), mappa `posted` (scadenze buste), `cps` (ultimi checkpoint visti per dispositivo), `listSeen` (massimo contatore lista d'accesso visto per relay), `noSign` (gruppi bloccati dalla seconda difesa I9).
   - `SigningApp` separa `counters` (keystore non esportabile) da `groups` e `pending` (inclusi nello snapshot DB ripristinabile).
4. **Stato del Relay (`VirtualRelay.s` in `relay.ts:L62-L77`):**
   - Contiene `identity`, `idTimes` (finestra mobile 30 giorni per rate-limit S0), `lists`, `cards`, `logs` (buste ed epoch), `sent` (quote orarie/giornaliere S2), `checkpoints`, `mailboxes`, `mailboxUsed`, `reservations`, `lapsed`, `requests`, `manifests`, `waitingChains`.

---

### 1.4. Invarianti Cross-Funzione (Derivazione First Principles: 5 Whys & 5 Hows)

#### Invariante Globale 1 — Determinismo e Indipendenza dall'Ordine (`evaluate`)
- **Enunciato:** Per ogni insieme finito di eventi `E` e `groupId`, `evaluate(E, groupId).canonical()` produce la stessa stringa indipendentemente dalla permutazione di `E`.
- **5 Whys (Perché è necessario?):**
  1. *Perché* non esiste un server centrale che imponga un ordine totale di arrivo.
  2. *Perché* buste, caselle di storico (S7) e backup (§13.1) consegnano gli eventi in ordini arbitrari a ciascun dispositivo.
  3. *Perché* se due dispositivi con gli stessi eventi calcolassero stati diversi, i saldi finanziari o il registro di controllo divergerebbero permanentemente.
  4. *Perché* una divergenza sul registro di controllo cambierebbe gli `anchor` (C7) e l'impronta dei posti (`seen`), causando falsi rifiuti o addebiti errati.
  5. *Perché* l'architettura local-first richiede convergenza forte eventuale (SEC) come proprietà di sicurezza primaria (§1).
- **5 Hows (Come è garantito nel codice?):**
  1. *Deduplicazione commutativa:* `mergeCopies` (`copies.ts:L20-L36`) seleziona la firma valida e l'`erasable` valido in modo simmetrico rispetto ad `a` e `b` (quando le chiavi sono note in `ident`).
  2. *Ordinamento canonico prima dei cicli:* `members` è ordinato lessicograficamente per `id` (`evaluate.ts:L241`); i blocchi in `d.blocks` sono ordinati per `id` (`evaluate.ts:L93`).
  3. *Costruzione deterministica del registro (C3):* `minimal` è filtrato per massimalità causale e ordinato per `id` crescente (`evaluate.ts:L470`), scegliendo `minimal[0]`.
  4. *Punto fisso monotono per la quarantena (K4):* il ciclo `while (changed)` (`evaluate.ts:L681-L695`) aggiunge solo elementi a `released` (monotono crescente su reticolo finito), quindi converge all'unico minimo punto fisso indipendentemente dall'ordine di iterazione su `accepts`.
  5. *Risoluzione conflitti versioni (V1) e Unione Pagamenti (P3):* `resolve` ordina `headsV` e `maximal` per hash (`evaluate.ts:L801, L822`); l'union-find su `parent` orienta sempre l'arco dal rappresentante maggiore al minore (`a < b ? b : a -> a < b ? a : b`, `evaluate.ts:L904`).

#### Invariante Globale 2 — "Chi cita non paga" e Permanenza nel Grafo (G1, I7, K5)
- **Enunciato:** Un evento autentico e completo resta sempre in `V` (`inV`); il blocco successivo del suo autore o la sua messa in quarantena non altera `status`, `baseValid`, `rawReasons` o `registry` degli eventi di *altri* utenti che lo citano in `deps`.
- **Come è garantito nel codice:**
  - `complete` (`evaluate.ts:L329-L348`) dipende solo da `selfState.get(id) === 'evaluated'` (livello 0: forma, firma, appartenenza al gruppo e sequenza `prev`), mai da `blockedOut` o `inQ`.
  - Di conseguenza, `V` e la chiusura transitiva `past(id)` (`evaluate.ts:L360-L380`) sono invarianti rispetto all'aggiunta di `BlockDevice` (salvo il caso di frontiera mancante in `knownGaps`).
  - Nel livello 2 (C3/C7), un anello bloccato fuori frontiera diventa trasparente (`!hasAction(l)`), ma `effParent` (`evaluate.ts:L440-L448`) risale lungo `auth` fino al primo antenato con azione, preservando i figli onesti, e `anchorOf` (`evaluate.ts:L504-L512`) usa `past(e.id)` per ancorare gli eventi non-registro all'ultimo anello efficace noto.

#### Invariante Globale 3 — Conservazione della Somma Zero e Isolamento dei Saldi (P1–P3)
- **Enunciato:** In ogni `GroupState` restituito da `evaluate`, per ogni valuta `cur`, la somma di `balances[cur][seat]` su tutti i posti è esattamente `0n`, e nessun evento escluso, in quarantena o annullato contribuisce ai saldi.
- **Come è garantito nel codice:**
  - Per le spese (`evaluate.ts:L833-L844`), `expenseSchema` (`evaluate.ts:L741-L758`) impone che `sum === total` prima che la versione possa entrare in `live` (`resolve`, `evaluate.ts:L797`); quando applicata, aggiunge `+total` a `p.payer` e `-s.amount` a ciascun `s.member`.
  - Per i pagamenti (`evaluate.ts:L915-L923`), ogni gruppo union-find `rs` con `counts === true` applica esattamente una volta `+BigInt(p.amount)` a `p.from` e `-BigInt(p.amount)` a `p.to`, dove tutte le registrazioni collegate da `sameAs` sono state verificate avere identici `from`, `to`, `amount`, `currency` e `seen` (`sameFields`, `evaluate.ts:L874`).

---

## Parte 2 — Analisi Micro dei Moduli Core (`hash.ts`, `crypto.ts`, `copies.ts`, `evaluate.ts`)

### 2.1. `canon` e `H` in `/agent/repos/SaggiaDivisione/simulator/src/core/hash.ts` (L5-L24)

**Purpose:** Fornisce la rappresentazione canonica testuale (`canon`) sostitutiva del CBOR ristretto (E8) e la funzione di hash con separazione di dominio a 128 bit (`H`) su cui poggiano tutti gli identificatori (`eventId`, `userId`, `groupId`, `erasableHash`, `listHash`, `envHash`, `inviteMsg`) e il confronto di uguaglianza strutturale (`canonical()`, `seen`).

**Inputs & Assumptions:**
- `x` (`unknown` in `canon`, `L5`): valore arbitrario da serializzare, inclusi `payload` e `Header` provenienti da eventi non fidati. Trust: **untrusted**.
- `parts` (`string[]` in `H`, `L22`): stringhe concatenate con separatore `\u0000`. Trust: **untrusted** per gli argomenti variabili (es. `erasable`, `nonce`, `rootPub`), **trusted** per il prefisso di dominio costante (primo argomento).
- Precondizione: `x` in `canon` non deve contenere riferimenti circolari (altrimenti ricorsione infinita). Stabilita da: i chiamanti passano oggetti derivati da JSON/strutture ad albero o tuple.
- Assunzione sul separatore in `H`: nessun componente `parts[i]` di lunghezza variabile può collidere con una tupla di arità diversa attraverso l'iniezione di `\u0000`. **Established by: `nothing found`** — né `wellFormed` (`evaluate.ts:L54-L63`) né `H` (`hash.ts:L22-L24`) vietano il carattere `\u0000` all'interno delle stringhe passate a `H(...parts)`.

**Outputs & Effects:**
- `canon(x)` restituisce una `string` deterministica con chiavi di oggetti ordinate lessicograficamente (`L15`) e campi con valore `undefined` omessi (`L14`).
- `H(...parts)` restituisce i primi 32 caratteri esadecimali (128 bit / 16 byte) di `SHA-256(parts.join('\u0000'))` (`L23`). Nessuna mutazione di stato.

**Block-by-Block:**

```typescript
// L5-L9
export function canon(x: unknown): string {
  if (x === null || x === undefined) return 'null';
  if (typeof x === 'bigint') return JSON.stringify(x.toString());
  if (typeof x !== 'object') return JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
```
- **What:** Gestisce i casi base (`null`, `undefined`, `bigint`, primitivi) e gli array ricorsivamente.
- **Why here:** Esclude `null` e array prima del cast di `x` a `Record<string, unknown>` a `L10`.
- **Assumes:** `typeof x !== 'object'` cattura stringhe, numeri, booleani, simboli e funzioni; per `number` non finiti (`NaN`, `Infinity`), `JSON.stringify` restituisce `'null'`, e per `bigint` restituisce la stringa tra virgolette (indistinguibile da una `string` con le stesse cifre).
- **Establishes:** Ogni elemento di un array (incluso `undefined`) viene trasformato in `'null'`.
- **Depended on by:** `eventIdOf` (`crypto.ts:L22`), `seatsCheck` (`evaluate.ts:L719`), `sameFields` (`evaluate.ts:L874`), `canonical` (`evaluate.ts:L948`).

```typescript
// L10-L20
  const o = x as Record<string, unknown>;
  return (
    '{' +
    Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + canon(o[k]))
      .join(',') +
    '}'
  );
}
```
- **What:** Serializza un oggetto iterando sulle sole proprietà proprie enumerabili (`Object.keys`), scartando quelle con valore `undefined` e ordinando le chiavi con `.sort()` UTF-16.
- **Why here:** Garantisce che `{ a: 1, b: undefined }` e `{ a: 1 }` producano lo stesso output canonico (usato ad es. in `listHash` a `relay.ts:L30` con `{ ...l, sig: undefined }`).
- **Assumes:** Gli oggetti passati sono plain object (se venisse passato un `Set` o una `Map`, `Object.keys` restituirebbe `[]` producendo `'{}'`).
- **Establishes:** Ordine canonico delle chiavi indipendente dall'ordine di inserimento in JS.
- **Depended on by:** Tutti gli hash di strutture (`eventIdOf`, `listHash`, `envHash`, `inviteMsg`).

---

### 2.2. `keypair`, `sign`, `verify`, `userIdOf`, `eventIdOf`, `groupIdOf`, `makeEvent` in `/agent/repos/SaggiaDivisione/simulator/src/core/crypto.ts` (L9-L32)

**Purpose:** Simula in modo deterministico le firme Ed25519 e il calcolo degli identificatori crittografici del protocollo (E1, E2, I1, C0).

**Inputs & Assumptions:**
- `secrets` (`Map<string, string>`, `L9`): stato globale modulo-locale che mappa `pub -> secret`.
- `verify(pub, msg, sig)` (`L17-L20`): riceve `pub`, `msg`, `sig` potenzialmente non fidati. Trust: **untrusted**.
- Assunzione di `verify`: una chiave pubblica `pub` è verificabile solo se è stata generata nello stesso processo tramite `keypair(seed)` (`L11-L15`). Se un evento firmato da una `rootPub` non registrata in `secrets` viene passato a `verify`, `secrets.get(pub)` restituisce `undefined` e `verify` restituisce `false` (`L19`).

**Block-by-Block:**

```typescript
// L26-L32
export function makeEvent(h: Header, secret: string, erasable?: string): Ev {
  const hh = erasable !== undefined ? { ...h, erasableHash: H('erasable', erasable) } : h;
  const id = eventIdOf(hh);
  const ev: Ev = { id, h: hh, sig: sign(secret, id) };
  if (erasable !== undefined) ev.erasable = erasable;
  return ev;
}
```
- **What:** Costruisce un evento calcolando `erasableHash` (se `erasable` è fornito), `id = eventIdOf(hh)` e la firma `sig` sull'`id`.
- **Why here:** Centralizza la costruzione conforme a E1/E2 per `User` e `Device`.
- **Assumes:** `secret` è il seed segreto corrispondente alla chiave pubblica del firmatario dichiarato in `h.signer`.
- **Establishes:** `ev.id === eventIdOf(ev.h)` e, se `erasable !== undefined`, `ev.h.erasableHash === H('erasable', ev.erasable)`.
- **Depended on by:** `cleanCopy` e `mergeCopies` in `copies.ts`.

---

### 2.3. `cleanCopy` e `mergeCopies` in `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts` (L9-L36)

**Purpose:** Implementa la regola E2 sulle copie multiple dello stesso evento (`id` identico ma firma `sig` o parte cancellabile `erasable` potenzialmente diverse o manomesse), garantendo che l'unione sia commutativa, associativa e monotona ("una copia peggiore non rovina mai una copia migliore").

**Inputs & Assumptions:**
- `a` (`Ev | undefined`): copia già posseduta (se presente). Trust: **semi-trusted** (in `evaluate.ts:L221` è già passata per `cleanCopy` o `mergeCopies`; in `Replica.add` a `world.ts:L24` proviene da `this.store.get(e.id)`).
- `b` (`Ev`): nuova copia in arrivo. Trust: **untrusted**.
- `sigOk` (`(e: Ev) => boolean | undefined`): callback che verifica la firma di `e`, oppure restituisce `undefined` se la chiave pubblica del dispositivo firmatario non è ancora nota.
- Precondizione su `a`: `a` è già stata normalizzata tramite `cleanCopy`. Stabilita da: `evaluate.ts:L221` (`old === undefined ? cleanCopy(e) : ...`) e `world.ts:L24` (che passa `undefined` al primo inserimento di `e.id`, per cui `mergeCopies` esegue `b = cleanCopy(b)` a `L21` e lo salva nello `store`).
- Assunzione su `a.id === b.id`: `mergeCopies` non controlla esplicitamente `a.id === b.id` prima di confrontare `idA` e `idB` (`L23-L25`). Stabilita dai chiamanti: `evaluate.ts:L220` (`const old = byId.get(e.id)`) e `world.ts:L24` (`this.store.get(e.id)`).

**Outputs & Effects:**
- `cleanCopy(e)` restituisce `e` se `e.erasable === undefined` o se `e.h.erasableHash === H('erasable', e.erasable)` (`L10`); altrimenti restituisce un nuovo oggetto `{ id: e.id, h: e.h, sig: e.sig }` privo della proprietà `erasable` (`L11`).
- `mergeCopies(a, b, sigOk)` restituisce l'`Ev` fuso oppure `null` quando `a.sig !== b.sig` e `sigOk(a) === undefined` (`L30`).

**Block-by-Block:**

```typescript
// L20-L26
export function mergeCopies(a: Ev | undefined, b: Ev, sigOk: (e: Ev) => boolean | undefined): Ev | null {
  b = cleanCopy(b);
  if (!a) return b;
  const idA = a.id === eventIdOf(a.h), idB = b.id === eventIdOf(b.h);
  if (!idB) return a;
  if (!idA) return b;
```
- **What:** Pulisce `b`, gestisce il caso base `!a`, e scarta la copia il cui `id` non corrisponde all'hash della propria intestazione `eventIdOf(h)`.
- **Why here:** Garantisce che, se si prosegue oltre `L25` (e sotto la precondizione dei chiamanti `a.id === b.id`), `eventIdOf(a.h) === eventIdOf(b.h)`, quindi per resistenza alle collisioni di `H` le intestazioni `a.h` e `b.h` (incluso `signer` ed `erasableHash`) sono identiche.
- **Assumes:** `a.id === b.id` (stabilito dai chiamanti `evaluate.ts:L220` e `world.ts:L24`) e che `a` sia già passato per `cleanCopy`.
- **Establishes:** `a.h` e `b.h` hanno lo stesso hash canonico (o entrambe hanno `id` falso, nel qual caso `!idB` restituisce `a` a `L24`).
- **Depended on by:** `L28-L35`.

```typescript
// L27-L35
  let base = a;
  if (a.sig !== b.sig) {
    const okA = sigOk(a);
    if (okA === undefined) return null;
    if (!okA && sigOk(b)) base = b;
  }
  const erasable = a.erasable ?? b.erasable;
  if (erasable === base.erasable) return base;
  return { id: base.id, h: base.h, sig: base.sig, erasable };
}
```
- **What:** Se le firme differiscono, interroga `sigOk`: se il firmatario è sconosciuto (`undefined`) restituisce `null`; se `a` ha firma invalida e `b` valida, sceglie `b` come `base`; infine unisce `erasable` (che in entrambe le copie, se presente, è già verificato contro lo stesso `h.erasableHash`).
- **Why here:** Separa la scelta della firma valida dalla conservazione della parte cancellabile verificata.
- **Assumes:** Poiché `a.h` e `b.h` hanno lo stesso `signer`, `sigOk(a) === undefined` implica `sigOk(b) === undefined`; e poiché hanno lo stesso `erasableHash`, qualsiasi `erasable` sopravvissuto a `cleanCopy` su `a` o `b` è autentico e identico.
- **Establishes:** Indipendenza dall'ordine tra una copia con firma valida senza `erasable` e una copia con firma falsa ma `erasable` valido (scenario T75).

**Cross-Function Dependencies:**
- **Callee `sigOk` in `evaluate.ts:L212-L217` (`copySigOk`):** usa `ident` già calcolato su tutto `input` (`evaluate.ts:L210`). Se `mergeCopies` restituisce `null` (perché il dispositivo non ha un `AddDevice` in `input`), `evaluate.ts:L221` fa fallback su `?? old` (mantenendo la prima copia vista, che comunque finirà `pending` a `L296` perché `sigOk(e) === 'unknown-device'`).
- **Callee `sigOk` in `Replica.add` (`world.ts:L14-L20`):** cerca `this.store.get(s.deviceId)` ma **non** verifica se l'`AddDevice` trovato nello store sia autentico sotto la radice dell'utente né se la pop sia valida (controlla solo `d && d.id === eventIdOf(d.h)`). Vedi analisi di `Replica.add` nella Parte 3.

---

### 2.4. `wellFormed`, `rootAuthentic`, `evalIdentity` in `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts` (L53-L105)

**Purpose:** Implementa il filtro strutturale di livello 0 (`wellFormed`, E2) e l'intera valutazione del livello 1 (`evalIdentity`, regole I1, I2, I3, I5, E9), determinando per ogni `deviceId` se esiste, a chi appartiene, che ruolo ha (`principal` | `simple`), quali blocchi lo colpiscono e il suo stato di accesso (`active` | `excess` | `blocked` | `unknown`).

**Inputs & Assumptions:**
- `h` (`Header` in `wellFormed`, `L54`): intestazione da validare. Trust: **untrusted**.
- `all` (`Iterable<Ev>` in `evalIdentity`, `L70`): collezione di eventi in ordine arbitrario. Trust: **untrusted**.

**Block-by-Block (`wellFormed` e `rootAuthentic`, L53-L68):**

```typescript
// L53-L63
const isStr = (x: unknown): x is string => typeof x === 'string';
const isPosInt = (x: unknown) => Number.isInteger(x) && (x as number) >= 1;
export function wellFormed(h: Header): boolean {
  if (h === null || typeof h !== 'object') return false;
  const s = h.signer as any;
  if (s === null || typeof s !== 'object') return false;
  if (s.kind === 'device' ? !isStr(s.deviceId) : s.kind === 'root' ? !isStr(s.userId) || !isStr(s.rootPub) : true) return false;
  return isPosInt(h.v) && isPosInt(h.schemaVersion) && isStr(h.family) && isStr(h.type) && (h.groupId === null || isStr(h.groupId))
    && (h.auth === null || isStr(h.auth)) && Array.isArray(h.deps) && h.deps.every(isStr) && Array.isArray(h.refs) && Array.isArray(h.refs.every(isStr) ? h.refs : []) && h.refs.every(isStr)
    && (h.prev === undefined || h.prev === null || isStr(h.prev)) && (h.domain === undefined || isStr(h.domain))
    && (h.erasableHash === undefined || isStr(h.erasableHash));
}
```
- **What:** Verifica i tipi runtime di tutti i campi strutturali di `Header` (escluso `seq`, verificato separatamente in `evaluate` a `L268, L300-L306`).
- **Why here:** Impedisce eccezioni runtime (`TypeError`) nei livelli successivi e garantisce che un'intestazione malformata venga scartata prima del controllo `knownVersions` (E2 vs E9, scenario T83).
- **Assumes:** `e` stesso (`Ev`) è un oggetto non nullo con `e.h`, `e.id`, `e.sig` (nei punti di chiamata `e.h` è acceduto direttamente). **Established by: `nothing found`** se un chiamante esterno passasse `e` nullo o con `e.sig` non stringa; all'interno del simulatore tutti gli oggetti `Ev` hanno `{ id, h, sig }`.
- **Establishes:** Tipi sicuri per `v`, `schemaVersion`, `family`, `type`, `groupId`, `auth`, `deps`, `refs`, `prev`, `domain`, `erasableHash`, `signer`.

**Block-by-Block (`evalIdentity`, L70-L105):**

```typescript
// L70-L88
export function evalIdentity(all: Iterable<Ev>): Identity {
  const devices = new Map<Hash, DeviceInfo>();
  const blocks = new Map<Hash, Ev>();
  for (const e of all) {
    if (!wellFormed(e.h) || e.h.family !== 'identity') continue;
    if (e.h.schemaVersion !== 1) continue; // schema sconosciuto: opaco, non aggiunge e non blocca nulla (E9)
    if (!rootAuthentic(e)) continue;
    const s = e.h.signer as { kind: 'root'; userId: string };
    if (e.h.groupId !== s.userId) continue;
    if (e.h.type === 'AddDevice') {
      const p = e.h.payload ?? {};
      if (![1, 2, 3, 4].includes(p.slot)) continue;
      if (p.role !== 'principal' && p.role !== 'simple') continue;
      if (typeof p.signPub !== 'string' || !verify(p.signPub, H('enroll', p.signPub), p.pop)) continue;
      devices.set(e.id, { deviceId: e.id, userId: s.userId, signPub: p.signPub, slot: p.slot, role: p.role, blocks: [] });
    } else if (e.h.type === 'BlockDevice') {
      blocks.set(e.id, e);
    } // tipi d'identità sconosciuti: opachi, non bloccano nulla (E9)
  }
```
- **What:** Raccoglie tutti gli `AddDevice` e `BlockDevice` autentici firmati dalla radice (`rootAuthentic(e)`) con `groupId === s.userId` e `schemaVersion === 1`.
- **Why here:** Separare la raccolta di `devices` e `blocks` in due mappe permette a `BlockDevice` di essere applicato anche se appare prima del corrispondente `AddDevice` nell'iterabile `all` (indipendenza dall'ordine del livello 1, §5).
- **Assumes:** La radice non firma eventi d'identità con `seq`, `prev`, `deps` o `auth` non nulli? Nota strutturale: `evalIdentity` **non** controlla `e.h.auth === null`, `e.h.deps.length === 0`, `e.h.seq === undefined`, `e.h.prev === undefined` sugli eventi `AddDevice` o `BlockDevice`, né controlla `e.h.refs.length === 1` su `BlockDevice` (usa `b.h.refs[0]` a `L90`). **Established by: `nothing found`** in `evalIdentity` per questi vincoli di forma specifici di I1/I2/I3 (mentre in `evaluate` sono controllati solo per `members`, che esclude `family === 'identity'` a `L240`).
- **Establishes:** `devices` contiene solo dispositivi con firma radice valida e prova di possesso `pop` valida su `H('enroll', p.signPub)`.

```typescript
// L89-L105
  for (const b of blocks.values()) {
    const d = devices.get(b.h.refs[0]);
    if (d && d.userId === (b.h.signer as any).userId) d.blocks.push(b);
  }
  for (const d of devices.values()) d.blocks.sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    devices,
    access(id) {
      const d = devices.get(id);
      if (!d) return 'unknown';
      if (d.blocks.length) return 'blocked';
      let n = 0;
      for (const o of devices.values()) if (o.userId === d.userId && o.slot === d.slot && !o.blocks.length) n++;
      return n > 1 ? 'excess' : 'active';
    },
  };
}
```
- **What:** Associa ogni `BlockDevice` al dispositivo `b.h.refs[0]` se appartiene allo stesso `userId`, ordina `d.blocks` per `id` e costruisce il metodo `access(id)` (regola I5).
- **Why here:** Garantisce che un utente non possa bloccare il dispositivo di un altro utente (`d.userId === b.h.signer.userId`, `L91`) e che la collisione di slot (`n > 1`) degradi tutti i dispositivi non bloccati di quello slot a `'excess'`.
- **Establishes:** Ordine deterministico di `d.blocks` e classificazione I5 (`active` | `excess` | `blocked` | `unknown`).
- **Depended on by:** `evaluate` (`L210`), `VirtualRelay.ident` (`relay.ts:L110`), `Phone.ident` (`client.ts:L140`).

---

### 2.5. `evaluate` in `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts` (L205-L958)

**Purpose:** Funzione pura di riferimento (§17) che, dato un iterabile di eventi `all` e un `groupId`, ricalcola da zero l'intero `GroupState` attraverso i livelli 0 (autenticità, forma, sequenze, completezza causale), 1 (identità e frontiere di blocco I7), 2 (registro di controllo lineare C0–C10), 3 (intervalli di membership e `Leave` M1–M2), 4 (validità di base K1, quarantena K2, rilasci per testimone e `Accept` al punto fisso K3–K4) e le proiezioni di dominio (§9.1–§9.3: versioni V1, spese P2, messaggi, pagamenti logici P3–P4 e saldi per posto/valuta).

**Inputs & Assumptions:**
- `all` (`Iterable<Ev>`, `L205`): insieme di eventi (di identità, di questo gruppo o di altri gruppi). Trust: **untrusted**.
- `groupId` (`string`, `L205`): identificativo del gruppo da valutare. Trust: **trusted** (scelto dal chiamante).
- `opts` (`EvalOptions`, `L205`): opzioni per simulare client con insieme ridotto di `knownMemberTypes`, `knownRegistryTypes`, `knownHeaderVersions` (regola E9). Trust: **trusted**.
- Stato globale letto: `experiments.c3` (`L27, L459, L483, L505`), che vale `'knowledge'` per impostazione predefinita.

**Outputs & Effects:**
- Restituisce un oggetto `GroupState` (`L171-L202`) senza mutare gli eventi di input (`cleanCopy` e `mergeCopies` creano nuovi oggetti `Ev` quando necessario).

**Block-by-Block:**

#### Blocco A — Deduplicazione, Ricerca di `CreateGroup` e Livello 0 (`L206-L316`)

```typescript
// L218-L245
  const byId = new Map<Hash, Ev>();
  for (const e of input) {
    const old = byId.get(e.id);
    byId.set(e.id, old === undefined ? cleanCopy(e) : mergeCopies(old, e, copySigOk) ?? old);
  }
  ...
  let cg: Ev | undefined;
  for (const e of byId.values()) {
    if (e.h.family === 'registry' && e.h.type === 'CreateGroup' && e.h.groupId === null) {
      const u = userOf(e);
      if (u !== undefined && groupIdOf(u, e.id) === groupId) cg = e;
    }
  }
```
- **What:** Unisce le copie con lo stesso `e.id` in `byId`, individua l'unico `CreateGroup` il cui `groupIdOf(u, e.id) === groupId`, e raccoglie in `members` (ordinato per `id`) tutti gli eventi con `e.h.family !== 'identity' && e.h.groupId === groupId`.
- **Why here:** `cg` è l'unico evento del gruppo con `h.groupId === null` (C0); trovarlo prima permette di definire `inGroup(id)` (`L242-L245`) e verificare `cgOk` (`L263-L271`).
- **Assumes:** Se `cg` è firmato da un dispositivo il cui `AddDevice` non è ancora in `input`, `userOf(e)` è `undefined` (`L228`), quindi `cg` non viene riconosciuto e la funzione esce a `L272-L275` restituendo `empty()` con tutti i `members` in stato `'pending'` (`'gruppo non ancora noto'`).
- **Establishes:** Se si supera `L275`, `cg` esiste, è `wellFormed`, ha firma valida (`sigOk(cg) === true`), ha `auth === null`, `deps/refs` vuoti, `prev/seq === undefined`, è firmato dalla radice di `owner` o da un dispositivo `principal` di `owner`, e `schemaVersion` di `cg`?
  - **Osservazione strutturale (`cg` schema/version):** In `cgOk` (`L263-L271`), **non** viene controllato `knownVersions.has(cg.h.v)` né `knownRegistry.has(tk(cg))` (cioè `cg.h.schemaVersion === 1`). **Established by: `nothing found`** in `cgOk` (a differenza degli altri eventi in `members` controllati a `L293, L313`).

```typescript
// L286-L316
  for (const e of members) {
    ...
    if (!wellFormed(h)) { set('discarded', 'intestazione malformata (E2)'); continue; }
    if (!knownVersions.has(h.v)) { laterVersion.push(e); set('pending', 'versione intestazione sconosciuta'); continue; }
    if (h.family !== 'registry' && h.family !== 'members') { set('discarded', 'famiglia sconosciuta (E2)'); continue; }
    const s = sigOk(e);
    if (s === 'unknown-device') { set('pending', 'AddDevice non posseduto'); continue; }
    if (!s) { set('discarded', 'firma o hash errati'); continue; }
    if (h.auth === null) { set('discarded', 'auth nullo (C0)'); continue; }
    if (h.deps.length > 16 || h.refs.length > 16) { set('discarded', 'troppi deps/refs'); continue; }
    if (h.signer.kind === 'device') {
      if (!Number.isInteger(h.seq) || h.seq! < 0 || (h.seq === 0) !== (h.prev === null) || h.prev === undefined) { set('discarded', 'seq/prev malformati'); continue; }
      if (h.prev) {
        const p = byId.get(h.prev);
        if (p && !(p !== cg && p.h.signer.kind === 'device' && p.h.signer.deviceId === h.signer.deviceId && p.h.groupId === groupId && p.h.seq === h.seq! - 1)) { set('discarded', 'seq diverso da prev.seq+1 (E6)'); continue; }
      }
    } else if (h.seq !== undefined || h.prev !== undefined) { set('discarded', 'evento radice con seq/prev'); continue; }
    let bad = false;
    for (const c of [h.prev, h.auth, ...h.deps, ...h.refs]) if (c && byId.has(c) && !inGroup(c)) bad = true;
    if (bad) { set('discarded', 'cita un evento di un altro gruppo (C0)'); continue; }
    const a = byId.get(h.auth);
    if (a && a.h.family !== 'registry') { set('discarded', 'auth non punta al registro'); continue; }
    if (h.family === 'registry' && h.type === 'CreateGroup') { set('discarded', 'secondo CreateGroup (C0)'); continue; }
    if (h.family === 'registry' && !knownRegistry.has(tk(e)) && entitled(e)) { toUpdate.add('group'); set('pending', 'tipo di registro sconosciuto (E9)'); continue; }
    set('evaluated');
  }
```
- **What:** Classifica ogni evento `e` in `members` in `selfState` come `'discarded'`, `'pending'` o `'evaluated'`.
- **Why here:** Costituisce il prerequisito per la chiusura transitiva di completezza (`complete`, E7).
- **Assumes & Establishes:**
  - Nota che i controlli su `h.prev` (`L302-L305`), `inGroup(c)` (`L308`) e `a.h.family !== 'registry'` (`L311`) vengono effettuati *solo se l'evento citato è già presente in `byId`*. Se l'evento citato non è in `byId`, `e` passa a `selfState = 'evaluated'` qui, ma verrà subito fermato da `complete(e.id)` (`L335`) perché per il citato mancante `!byId.get(id)` restituisce `false`, rendendo `e` `'pending'` (`'mancano dati'`, `L353`). Non appena l'evento citato arriva, se è di un altro gruppo o ha `seq` errato, `e` passerà a `'discarded'`.
  - Se un evento citato `p = byId.get(h.prev)` è presente in `byId` ma è esso stesso malformato (`!wellFormed(p.h)`), `L304` accede a `p.h.signer.kind` prima di sapere se `p` è `wellFormed`! Se `p.h` o `p.h.signer` fosse `null`, `p.h.signer.kind` a `L304` o `a.h.family` a `L311` lancerebbe `TypeError`. Stabilito da: se `p` è in `byId` e ha `groupId === groupId`, è in `members`; ma se `p` è in `byId` con un altro `groupId` e `p.h` è `null`, `byId.set` a `L221` avrebbe già chiamato `cleanCopy(p)` / `eventIdOf(p.h)`.

#### Blocco B — Completezza Causale (`complete`), Passato Causale (`past`) e Frontiere di Blocco (`acceptedSet`, `blockedOut`, `L318-L418`)

```typescript
// L388-L418
  const acceptedSet = (dev: Hash): Set<Hash> => {
    let acc = acceptedMemo.get(dev);
    if (acc) return acc;
    const d = ident.devices.get(dev)!;
    let result: Set<Hash> | null = null;
    for (const b of d.blocks) {
      const f = b.h.payload?.frontiers?.[groupId];
      if (f === undefined) continue;
      const s = new Set<Hash>();
      const fe = byId.get(f);
      if (!fe || !inV.has(f)) knownGaps.add('frontiera di blocco mancante');
      else if (fe !== cg && deviceOf(fe) === dev) {
        let cur: Ev | undefined = fe;
        while (cur) { s.add(cur.id); cur = cur.h.prev ? byId.get(cur.h.prev) : undefined; }
      }
      result = result === null ? s : new Set([...(result as Set<Hash>)].filter((x) => s.has(x)));
    }
    acc = result ?? new Set();
    acceptedMemo.set(dev, acc);
    return acc;
  };
```
- **What:** Calcola l'insieme accettato (regola I7) per un dispositivo bloccato `dev` intersecando, per tutti i `BlockDevice` in `d.blocks` che menzionano `frontiers[groupId]`, gli antenati lungo `prev` dell'evento di frontiera `f`.
- **Why here:** Serve sia al livello 2 (`hasAction`, `L434`) sia al livello 3 (`Leave`, `L598`) sia al livello 4 (motivo `'a'`, `L641`, e fork E4, `L729`).
- **Assumes:** `cur` non contiene cicli lungo `prev` (garantito dal controllo `p.h.seq === h.seq! - 1` su tutti gli elementi di `V`, poiché `fe` è in `V` e quindi ogni suo antenato `prev` è in `V`).
- **Establishes:**
  - Se nessun blocco di `dev` menziona `groupId`, `result` resta `null` e `acceptedSet` restituisce `new Set()` (insieme vuoto, senza aggiungere `knownGaps`).
  - Se `f === cg.id`, `fe === cg`: il ramo `if (!fe || !inV.has(f))` è falso (perché `cg` è in `V`), il ramo `else if (fe !== cg ...)` è falso, quindi `s` resta vuoto e non viene aggiunta alcuna `knownGaps` ("di questo dispositivo non accetto nulla", I7 / T86).
  - Inoltre, a `L606-L610` (introdotto nella PR #9), `acceptedSet(d.deviceId)` viene invocato proattivamente per ogni dispositivo bloccato il cui `userId` appartiene a `concerned` (`owner` o chiunque abbia avuto un intervallo nel gruppo), così che una frontiera mancante venga segnalata in `knownGaps` anche se la replica non possiede ancora alcun evento di quel dispositivo nel gruppo.

#### Blocco C — Livello 2: Registro di Controllo Lineare (`C0-C10`, `L419-L586`)

```typescript
// L433-L476
  const signerBlocked = (e: Ev) => { const dev = deviceOf(e); return !!dev && (ident.devices.get(dev)?.blocks.length ?? 0) > 0; };
  const hasAction = (e: Ev) => {
    if (e === cg) return true;
    if (annul.has(e.id) && signerBlocked(e)) return false;
    return !blockedOut(e) || acceptControl.has(e.id);
  };
  const links = V.filter(isLink);
  const effParent = (e: Ev): Ev | null => {
    let p = byId.get(e.h.auth!);
    while (p) {
      if (!isLink(p)) return null;
      if (hasAction(p)) return p;
      p = byId.get(p.h.auth!);
    }
    return null;
  };
  ...
  if (experiments.c3 === 'spec') { ... } else {
    let cand: Ev[] = children.get(cg.id) ?? [];
    while (cand.length) {
      const minimal = cand.filter((c) => !cand.some((o) => o !== c && inPast(o.id, c.id))).sort((a, b) => (a.id < b.id ? -1 : 1));
      if (minimal.length > 1) registryForks.push(path[path.length - 1].id);
      const win = minimal[0];
      path.push(win);
      cand = [...(children.get(win.id) ?? []), ...cand.filter((c) => c !== win && inPast(win.id, c.id))];
    }
  }
```
- **What:** Determina quali anelli hanno azione (`hasAction`), salta gli anelli trasparenti (`!hasAction(p)`) tramite `effParent`, e linearizza il registro efficace `path` secondo la regola C3 ("chi sapeva viene dopo"), accumulando poi i posti (`seats`), i `relays`, i tipi `allowed` e gli `intervals` lungo `path` (`L515-L568`).
- **Why here:** Il registro efficace `path` e gli stati intermedi `states[i]` devono essere completamente fissati prima di calcolare `anchor` / `anchorOf` (C7) per gli eventi di livello 3 e 4.
- **Assumes & Establishes:**
  - `Annul` (`L435`) ha effetto *solo* se `signerBlocked(e)` è vero (conforme a C5: un anello di un dispositivo non bloccato o della radice non può essere annullato da `Annul`).
  - Se un evento del registro ha come `auth` un evento che `!isLink(p)` (es. un evento di tipo registro firmato da un non-proprietario o da un dispositivo `simple`), `effParent` restituisce `null` (`L443`), quindi l'evento e i suoi discendenti non entrano mai in `children` e finiscono classificati come `registry = 'null'` (`L576`).
  - Nello scorrimento di `path` (`L530-L567`), `AddMember` verifica `held() >= MAX_MEMBERS` (`20`) quando assegna un titolare `u !== null`, e `Rebind` verifica `(seat.holder !== null || held() < MAX_MEMBERS)` (`L552`), garantendo l'invariante C10 che in nessun punto `states[i]` ci siano più di 20 posti con `holder !== null` (a meno che `CreateGroup` non conti come 1 e se ne aggiungano altri 19: totale massimo 20).

#### Blocco D — Livello 3 (`Leave`) e Livello 4 (Validità K1, Quarantena K2, Rilasci K3–K4, `L587-L721`)

```typescript
// L640-L695
    if (!why && e.h.signer.kind === 'device') {
      if (blockedOut(e)) r.add('a');
      const idx = anchorOf(e);
      const iv = intervalAt(u, idx);
      ivOf.set(e.id, iv);
      if (iv) { if (iv.closures.some((c) => !inPast(e.id, c))) r.add('b'); }
      else if (intervals.some((x) => x.user === u && x.end !== null && x.end <= idx)) r.add('b');
      else r.add('c');
    }
```
- **What:** Calcola per ogni evento `e` in `K` (famiglia `members` esclusi i `Leave` di servizio) la validità di base `base`, i motivi di quarantena grezzi `raw` (`'a'`, `'b'`, `'c'`), i rilasci per testimone (`L653-L664`) e il punto fisso dei rilasci tramite `Accept` (`L681-L695`).
- **Why here:** Determina `usable(e)` (`L702`) e `roleSeat(e)` (`L705`) usati da tutte le regole di dominio successive.
- **Assumes & Establishes:**
  - Un evento firmato dalla radice (`e.h.signer.kind === 'root'`) è valido di base solo se `isAccept` (`e.h.type === 'Accept' && e.h.domain === 'service'`, `L627`), non riceve mai motivi di quarantena (`L640` controlla `e.h.signer.kind === 'device'`), ma in `L691-L692` un `Accept` firmato dalla radice rilascia *solo* il motivo `'a'` per lo stesso utente (`if (ua === ut) { if (isRoot || ...) add('a'); } else if (!isRoot) { add('b'); add('c'); }`).
  - `roleSeat(e)` (`L705`) restituisce `null` se `hadBC(e)` è vero (anche se `'b'` o `'c'` sono stati rilasciati da un testimone o da un `Accept`), impedendo che un evento che ha avuto motivi `'b'` o `'c'` eserciti ruoli legati al posto in `PaymentConfirmed`, `PaymentVoided` o auto-conferma di `PaymentRecorded` (regola K3).

#### Blocco E — Dominio: Versioni (`buildObjects`, `resolve`), Spese, Messaggi e Pagamenti (`L735-L958`)

```typescript
// L889-L923
  for (const e of K) {
    if (e.h.domain !== 'expenses' || !usable(e)) continue;
    if (e.h.type !== 'PaymentConfirmed' && e.h.type !== 'PaymentVoided') continue;
    const t = e.h.refs[0];
    if (!t || !regIds.has(t) || absent(t)) continue;
    const R = byId.get(t)!;
    const rp = R.h.payload ?? {};
    if (!seatExists(rp.from) || !seatExists(rp.to)) continue;
    const seat = roleSeat(e);
    if (e.h.type === 'PaymentConfirmed') {
      if (seat === null || seat !== rp.to) continue;
      confirmedRegs.add(t);
      const q = e.h.payload?.sameAs;
      if (typeof q === 'string' && e.h.refs.includes(q) && regIds.has(q) && !absent(q) && q !== t && sameFields(R, byId.get(q)!)) {
        const a = find(t), b = find(q);
        if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
      }
    } else {
      const party = seat !== null && (seat === rp.from || seat === rp.to);
      const special = seat !== null && (neverHeldRule(rp.from, e) || neverHeldRule(rp.to, e));
      if (party || special) voided.add(t);
    }
  }
```
- **What:** Valuta conferme, collegamenti `sameAs` e annullamenti sulle registrazioni di pagamento `regs`, raggruppa le registrazioni in pagamenti logici con union-find (`find`) e aggiorna i saldi `balances`.
- **Assumes & Establishes:**
  - `absent(t)` (`L886`) esclude le registrazioni che hanno un motivo di esclusione diverso da `'in sospeso'`: quindi una registrazione in quarantena (`'in sospeso'`) può essere confermata, annullata e collegata tramite `sameAs` (scenario T56/T76), mentre una registrazione non applicabile o fuori schema è ignorata.
  - Nota su `PaymentConfirmed` / `PaymentVoided` e `refs`: per `PaymentVoided` (`L892, L906-L910`) si controlla solo `e.h.refs[0]` (non si richiede `e.h.refs.length === 1`), e per `PaymentConfirmed` senza `sameAs` non si richiede `e.h.refs.length === 1`.
  - In `buildObjects` (`L773`), `const ms = e.h.refs.map((r) => (isV.has(r) ? calc(byId.get(r)!) : null));` usa la ricorsione su `calc` lungo `e.h.refs`. Poiché `e` appartiene a `K` (quindi a `V`), ogni `r` in `e.h.refs` appartiene a `V` ed è nel passato causale di `e`; poiché il grafo causale su `V` è aciclico (`complete` a `L342` rifiuta i cicli), `calc` termina sempre, ma a differenza di `complete`, `past` e `anc` (`L329, L360, L795`) `calc` usa lo stack di chiamate JS.

---

## Parte 3 — Analisi Micro dei Moduli di Trasporto, Keystore, Riporto e Simulazione (PR #9)

### 3.1. `Replica`, `User`, `Device`, `World` in `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts` (L10-L208)

**Purpose:** Modella lo store locale di una replica (`Replica`), le chiavi radice di un utente (`User`), la firma e concatenazione degli eventi di un dispositivo (`Device`) e la sincronizzazione in-memory (`World`).

**Block-by-Block:**

```typescript
// L10-L31
export class Replica {
  store = new Map<Hash, Ev>();
  undecided: Ev[] = [];
  private sigOk = (e: Ev): boolean | undefined => {
    const s = e.h.signer;
    if (s.kind === 'root') return userIdOf(s.rootPub) === s.userId && verify(s.rootPub, e.id, e.sig);
    const d = this.store.get(s.deviceId);
    const pub = d && d.id === eventIdOf(d.h) ? d.h.payload?.signPub : undefined;
    return typeof pub === 'string' ? verify(pub, e.id, e.sig) : undefined;
  };
  add(...evs: Ev[]) {
    for (const e of evs) {
      const m = mergeCopies(this.store.get(e.id), e, this.sigOk);
      if (m === null) this.undecided.push(e); else this.store.set(e.id, m);
    }
  }
  state(groupId: string, opts?: EvalOptions): GroupState {
    return evaluate(this.undecided.length ? [...this.store.values(), ...this.undecided] : this.store.values(), groupId, opts);
  }
}
```
- **What:** `Replica.add` fonde le copie in arrivo nello `store` tramite `mergeCopies`, parcheggiando in `undecided` le copie con firma diversa quando la chiave del dispositivo non è ancora risolvibile.
- **Assumes & Establishes:**
  - Osservazione su `Replica.sigOk` (`L17-L19`): per estrarre `pub` del dispositivo `s.deviceId`, `Replica.sigOk` controlla solo `d && d.id === eventIdOf(d.h)`, **senza** verificare che `d` sia un `AddDevice` autentico firmato dalla radice (`rootAuthentic(d)`) e con prova di possesso valida! Tuttavia, poiché `s.deviceId` è un hash dell'intestazione di `d`, qualsiasi evento `d` con `d.id === s.deviceId` e `d.id === eventIdOf(d.h)` deve avere esattamente la stessa intestazione `d.h` (e quindi lo stesso `d.h.payload?.signPub`) dell'`AddDevice` vero, a meno di collisioni su `H`.
  - Inoltre, quando `undecided` diventa non vuoto (`m === null`), `undecided` non viene mai svuotato da `add`, ma viene sempre concatenato a `this.store.values()` in `state()` (`L29`), dove `evaluate` risolve definitivamente le copie con `evalIdentity(input)`.
  - Attenzione però ai chiamanti in `client.ts` e `keystore.ts` che leggono direttamente `this.d.store` senza passare per `this.undecided`: ad esempio `checkpointBody` (`client.ts:L40`), `Phone.outbox` (`client.ts:L160`), `SigningApp.dbSeq` (`keystore.ts:L39`). Se una copia con firma valida finisse in `undecided` perché prima era arrivata una copia con firma falsa mentre mancava l'`AddDevice`, `this.d.store.get(e.id)` continuerebbe a contenere la copia con firma falsa anche dopo l'arrivo dell'`AddDevice`! **Established by: `nothing found`** (nessun codice in `Replica.add` rivaluta `this.undecided` quando arriva un `AddDevice`).

```typescript
// L85-L99 (User.rootSign) & L120-L142 (Device.sign)
  if (o.deps === undefined && st.heads.length > 16 && on instanceof Device && on.user === this) { on.join(groupId); st = on.state(groupId); }
```
- **What:** In `User.rootSign` (`L90`), se le teste valutate sono più di 16 e non sono forzate da `o.deps`, il dispositivo `on` pubblica prima i `Join` necessari tramite `on.join(groupId)` (che invoca `Device.sign`, dove il ciclo `while (deps.length > 16)` a `L129-L133` emette `Join` a blocchi di 16 teste), e poi ricalcola `st = on.state(groupId)`.
- **Assumes:** `on` è un `Device` appartenente a `this` (`on.user === this`) ed è già membro valido del gruppo `groupId` così che i `Join` emessi da `on` siano `evaluated` e riducano effettivamente `st.heads` a `<= 16`. Se i `Join` emessi da `on` non riducessero `st.heads` o se `on` non fosse un `Device` dell'utente, `L92` tronca comunque con `st.heads.slice(0, 16)` per rispettare il limite sintattico E6.

---

### 3.2. `VirtualRelay` in `/agent/repos/SaggiaDivisione/simulator/src/sim/relay.ts` (L79-L410)

**Purpose:** Simula il relay store-and-forward non fidato sul dominio (§10, regole S0–S9), applicando autenticazione challenge-response monouso, verifica autonoma del livello 1 (`evalIdentity`), controllo d'accesso tramite scheda e `AccessList` (S1), quote e scadenze sulle buste (S2/S3), checkpoint (S5), prenotazione e invio in casella (S7), sala d'attesa su invito (S8) e manifest personali (S9).

**Inputs & Assumptions:**
- Tutte le chiamate pubbliche del relay (`depositIdentity`, `readIdentity`, `readIdentityAsRoot`, `publishList`, `post`, `read`, `putCheckpoint`, `checkpoints`, `reserve`, `postMailbox`, `takeMailbox`, `requestEntry`, `requests`, `rejectRequest`, `putManifest`, `manifests`, `session`) ricevono argomenti da client/avversari sulla rete. Trust: **untrusted**.

**Block-by-Block:**

#### S0 — `depositIdentity` e `readIdentity` (`L116-L159`)
```typescript
// L116-L143
  depositIdentity(e: Ev, creating = false): Ok | Refusal {
    const s = e.h.signer;
    if (e.h.family !== 'identity' || s.kind !== 'root' || userIdOf(s.rootPub) !== s.userId || e.h.groupId !== s.userId || !verify(s.rootPub, e.id, e.sig)) return no('non verifica sotto la radice di quell\'utente');
    if (e.id !== eventIdOf(e.h)) return no('identificativo che non corrisponde al contenuto');
    if (!creating && !this.knowsUser(s.userId)) return no('utente sconosciuto a questo relay');
    ...
```
- **What:** Verifica che `e` sia un evento d'identità autentico firmato dalla radice di `s.userId` con `e.id === eventIdOf(e.h)`, che l'utente sia noto al relay (`knowsUser` o `creating === true`), e applica i limiti di frequenza a finestra mobile di 30 giorni (`LIMITS.addDevicePer30d = 8` per dispositivi non bloccati, `LIMITS.extraBlocksPer30d = 4` per blocchi successivi al primo).
- **Assumes & Establishes:**
  - `depositIdentity` non chiama `wellFormed(e.h)` direttamente prima di accedere a `e.h.family` e `e.h.signer`, ma quando il relay calcola `this.ident()` (`L110`) invoca `evalIdentity(all)` che filtra con `wellFormed(e.h)`.
  - Tuttavia, nel controllo del rate-limit a `L127` e `L134` (`[...chain.values()].some((x) => x.h.type === 'BlockDevice' && x.h.refs[0] === dev)`), il relay guarda direttamente i `BlockDevice` in `chain` senza verificare che `x.h.schemaVersion === 1`! Se l'utente depositava un `BlockDevice` con `schemaVersion: 2` (che `evalIdentity` ignora come opaco a `evaluate.ts:L75`), `depositIdentity` a `L127` considererebbe il dispositivo `blocked` ai fini del rate-limit `addDevicePer30d`, pur lasciandolo attivo in `this.ident()`.
  - Il primo `BlockDevice` per un dato `target` passa sempre (`!already`, `L135`), garantendo S0 (scenario T30).

#### S1 — `session`, `admits`, `publishList` (`L162-L225, L400-L408`)
```typescript
// L186-L225
  publishList(l: AccessList, chain: Ev[] = []): Ok | Refusal {
    if (l.relayId !== this.id) return no('lista firmata per un altro relay');
    const cur = this.s.lists.get(l.groupId);
    const card = this.s.cards.get(l.groupId) ?? l.card;
    if (!card) return no('manca la scheda del gruppo');
    if (groupIdOf(card.creator, card.createGroupId) !== l.groupId) return no('la scheda non corrisponde al gruppo');
    if (!l.users.includes(card.creator)) return no('lista senza il proprietario');
    ...
```
- **What:** Verifica che la lista `l` sia destinata a `this.id`, che la scheda del gruppo (`card`) dimostri `groupIdOf(card.creator, card.createGroupId) === l.groupId`, che `card.creator` sia incluso in `l.users`, che il firmatario sia un dispositivo `principal` valido e non bloccato di `card.creator` (con `counter === cur.counter + 1` e `prevHash === listHash(cur)`) oppure la radice di `card.creator` (con `counter > cur.counter`).
- **Assumes & Establishes:**
  - Se la prima pubblicazione (`!cur && !this.knowsUser(card.creator)`) fallisce in `publishList2`, `L199` ripristina esattamente lo stato precedente di `this.s.identity.get(card.creator)` (ma nota che eventuali record aggiunti a `this.s.idTimes` durante `depositIdentity(e, true)` a `L197` non vengono rimossi da `this.s.idTimes`).
  - Osservazione su `publishList2` (`L211`): controlla `!d || d.userId !== card.creator || d.role !== 'principal' || d.blocks.length`, ma **non** controlla `id.access(l.signer.deviceId) === 'active'` (quindi un dispositivo `principal` in collisione di slot `'excess'` può pubblicare una `AccessList` se `publishList` viene chiamata direttamente, mentre S1 dice che accedono al relay solo i dispositivi attivi).

#### S2/S3/S5/S7/S8/S9 — Buste, Checkpoint, Caselle, Sala d'attesa e Manifest (`L228-L398`)
- **`post` e `read` (`L237-L266`):** `post` impone `sok(session, env.groupId)`, `env.sender === session.deviceId`, scadenza tra 7 e 90 giorni, `wraps.length <= 64`, quote orarie (600/ora per dispositivo) e giornaliere (5000/giorno per utente) e deduplicazione per `envHash(env)`. `read` verifica il cursore `(epoch, offset, hash)`: se non coincide (es. dopo `rollback`, `wipe` o `newEpoch`), restituisce `reset: true` e rilegge da `offset = 0`.
- **`reserve` e `postMailbox` (`L290-L326`):** verificano che mittente e destinatario siano `coMembers(me, tu)` in almeno una lista d'accesso del relay e che la sessione sia `sany(session)`. La prenotazione per `(target, counter)` scade dopo 60s di inattività (`LIMITS.reservationIdle`) o 10 minuti totali (`LIMITS.reservationWait`), e un utente la cui prenotazione è decaduta (`lapsed`) non può riprenotare lo stesso `(target, counter)`.
- **`takeMailbox` (`L328-L334`):** richiede solo `sknown(session)` (dispositivo attivo conosciuto dal relay, *anche se non è più in alcuna `AccessList`*), permettendo a un membro appena rimosso di ritirare l'avviso di rimozione (`farewell`, T91) e liberando la quota `mailboxUsed`.

---

### 3.3. `Phone`, `checkpointBody`, `covers`, `recoverWithWords` in `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts` (L28-L586)

**Purpose:** Implementa il comportamento del client onesto che orchestra il nucleo `evaluate` con il trasporto `VirtualRelay`: calcolo e verifica dei checkpoint (S5), stati di consegna dell'outbox (S6), richiesta e invio dello storico (S7), gestione della lista d'accesso con avviso di rimozione (S1), inviti (S8) e manifest (S9).

**Block-by-Block:**

#### `checkpointBody` e `covers` (`L40-L105`)
```typescript
// L53-L67
  for (const [dev, evs] of byDev) {
    evs.sort((a, b) => (a.h.seq! - b.h.seq!) || (a.id < b.id ? -1 : 1));
    const missing = evs.filter((e) => e.h.erasableHash !== undefined && e.erasable === undefined);
    let kept = evs;
    if (missing.length > 8) {
      const ninth = missing[8];
      kept = evs.filter((e) => e.h.seq! < ninth.h.seq!);
    }
    const keptIds = new Set(kept.map((e) => e.id));
    const replaced = new Set(kept.map((e) => e.h.prev).filter((p): p is Hash => !!p));
    body.heads[dev] = kept.filter((e) => !replaced.has(e.id)).map((e) => e.id).sort();
    const m = missing.slice(0, 8).filter((e) => keptIds.has(e.id)).map((e) => e.id);
    if (m.length) body.noErasable[dev] = m;
  }
```
- **What:** Costruisce per ogni dispositivo autore `dev` l'elenco delle teste degli eventi `evaluated`, troncando la catena prima del 9° evento privo di parte cancellabile (`missing.length > 8`) e rimuovendo le teste del dispositivo con più fork se il checkpoint supera i 64 KB (`L76-L80`).
- **Assumes & Establishes:**
  - `covers(body, e, store, myRoots)` (`L94-L104`) verifica se `e` è coperto da `body`: per `CreateGroup` controlla `body.hasCreateGroup`; per eventi radice controlla `body.roots.ids.includes(e.id)` (o l'uguaglianza di `count` e `hash` con `myRoots` oltre i 128); per eventi di dispositivo verifica che `e.id` non sia in `body.noErasable[dev]` e che `e.id` sia raggiungibile risalendo `prev` nello `store` del chiamante a partire da una delle teste in `body.heads[dev]`.
  - Assunzione implicita in `covers` (`L100`): per verificare se il checkpoint di un *altro* dispositivo copre `e`, il chiamante risale `cur = store.get(h)` nel *proprio* `store` (`this.d.store`). Se l'altro dispositivo è più avanti nella catena `prev` di `dev` e dichiara una testa `h` che il chiamante **non** possiede ancora in `this.d.store`, `store.get(h)` restituisce `undefined`! Di conseguenza, finché il chiamante non scarica `h`, `covers` restituisce `false` per gli eventi precedenti di `dev` anche se l'altro dispositivo li possiede (comportamento conservativo fail-closed: può ritardare `replicated` finché non si fa `pull`, mai dichiarare `replicated` a torto).

#### `Phone.pull`, `Phone.push`, `Phone.help`, `Phone.publishList` e `Phone.farewell` (`L185-L494`)
- **Seconda difesa I9 in `incoming` (`L185-L193`) e `pull` (`L238-L243`):** se `incoming` riceve un evento autentico firmato da `this.me` che non è in `this.d.store`, oppure se `pull` legge dal relay un checkpoint di `this.me` le cui teste `c.body.heads[this.me]` non sono in `this.d.store`, aggiunge il gruppo a `this.noSign` e registra l'alert, bloccando ogni futura firma in quel gruppo (`signed`, `L130`, e `canSign`, `L528`).
- **`help` (`L310-L358`):** invia nella casella di `c.device` (solo se attivo e di un `currentMember` secondo il *proprio* registro `st`, `L329`) gli eventi valutati non coperti da `c.body`, ma solo se `c.at > (this.avail.get(e.id) ?? 0)` (`L339`), evitando reinvii inutili verso chi non si è ancora collegato dopo la pubblicazione dell'evento.
- **`publishList` e `farewell` (`L382-L435`):** se la nuova lista rimuove utenti rispetto a `cur.users` e `!o.confirmRemovals`, rifiuta di pubblicare e avvisa il proprietario (`L389`). Quando confermata, prima di aggiornare la lista sul relay chiama `farewell` (`L397`), che deposita nella casella dei dispositivi attivi dell'utente uscente gli eventi in `[...st.past(exit), exit]` più `cg` (`L423-L424`), purché l'utente abbia avuto un intervallo chiuso nel registro e nessun intervallo ancora aperto (`L419-L420`).

---

### 3.4. `SigningApp` in `/agent/repos/SaggiaDivisione/simulator/src/sim/keystore.ts` (L17-L114)

**Purpose:** Modella il protocollo di firma atomico in 3 passi e la tabella di avvio di I9 per proteggere il dispositivo da crash a metà firma e da ripristini di backup del database locale.

**Block-by-Block:**

```typescript
// L55-L72 (startup) & L83-L98 (sign)
  startup(g: string): Startup {
    const c = this.counters.get(g), db = this.dbSeq(g), tx = this.pending.get(g);
    let out: Startup;
    if (c === undefined) out = db === undefined ? 'niente' : 'non firmare';
    else if (db === undefined) out = c === -1 ? 'riprendi ingresso' : 'non firmare';
    else if (db === c) out = 'pubblica';
    else if (db > c && tx && tx.from === c + 1 && tx.to === db) out = 'completa il passo 2';
    else out = 'non firmare';
    ...
```
- **What:** All'avvio (`startup`), confronta il contatore nel keystore `c` con il massimo `seq` autentico firmato dal dispositivo nel DB (`dbSeq(g)`, `L39-L45`) e con il record di transazione pendente `tx = this.pending.get(g)`.
- **Why here:** Se il crash è avvenuto `'tra 1 e 2'` (`L92`), il DB contiene gli eventi della transazione (`from: before + 1, to: after`, che può coprire più numeri di sequenza se sono stati generati `Join` automatici da E6) mentre il contatore è rimasto a `before`: `startup` riconosce `tx.from === c + 1 && tx.to === db`, avanza `counters.set(g, db)` e pubblica. Se invece il DB è indietro rispetto a `c` (backup vecchio ripristinato) o avanti senza `tx`, entra in `'non firmare'` (`this.phone.noSign.add(g)`).
- **Assumes & Establishes:**
  - Prima della prima firma dopo il riavvio (`this.toCompare.has(g)` a `L85`), se almeno un relay del gruppo è raggiungibile, `sign` esegue `this.phone.pull(g)` che attiva la seconda difesa di I9 (confronto con il proprio checkpoint e le buste sul relay) *prima* di verificare `if (!this.canSign(g))`.

---

### 3.5. `debtsOf`, `matchSeats`, `carryOver`, `checkCarry` in `/agent/repos/SaggiaDivisione/simulator/src/sim/riporto.ts` (L11-L91)

**Purpose:** Implementa il recupero da "proprietario perso" (§13.2): trasforma i saldi del vecchio gruppo in spese ordinarie `ExpenseCreated` con metadato `carry: { groupId, creditor, debtor }` nella parte fissa del payload, spezzando i debiti che superano `MAX_AMOUNT` (`10^12`) e permettendo a ogni membro di verificare autonomamente la corrispondenza con `checkCarry`.

**Assumes & Establishes:**
- `debtsOf` (`L11-L26`) assume che la somma dei saldi per ogni valuta sia zero (`zeroSum`): accoppia iterativamente i saldi positivi (`pos`) e negativi (`neg`). Se per un bug esterno la somma non fosse zero, il residuo rimasto quando uno dei due indici `i` o `j` termina non verrebbe emesso in `out`, e `checkCarry` (`L82-L89`) rileverebbe immediatamente la differenza confrontando `oldSt.balances` con i riporti effettivi.
- `checkCarry` (`L66-L90`) usa `Object.create(null)` e `Object.hasOwn` per prevenire collisioni con proprietà del prototipo (`__proto__`, `constructor`) sui nomi dei posti e verifica sia l'esattezza strutturale di ciascuna spesa di riporto (`p.payer === at(map, creditor)`, una sola quota `p.shares[0].member === at(map, debtor)` con `amount === total`) sia l'uguaglianza dei saldi totali riportati per ogni vecchio posto e valuta.

---

### 3.6. `runStory`, `settle`, `remedy` (`story.ts`) e `zeroSum`, `financeCheck`, `checkStory` (`invariants.ts`)

**Purpose:** Generatore di partite avversarie per property-based testing (`story.ts`) e oracolo di verifica delle 9 regole d'oro (`invariants.ts`).

**Invarianti verificati da `checkStory` (`invariants.ts:L73-L186`):**
0. **Vista parziale su ogni dispositivo (`L78-L83`):** prima della sincronizzazione finale, su ogni dispositivo `d`, `zeroSum(st)` e `financeCheck(st, d.store.values())` devono passare e nessun evento del gruppo nello store deve mancare da `st.events`.
1. **Convergenza (`L90`):** due permutazioni pseudocasuali di `evs` devono dare lo stesso `canonical()`.
2. **Niente sparisce (`L94-L102`):** a rete ferma (`settle`), ogni evento onesto ha `status === 'evaluated'`.
3. **Identità (`L105-L108`):** `evalIdentity(evs).devices` coincide esattamente con i dispositivi creati tramite le 24 parole (`s.devices`).
4. **Controllo indipendente dei conti (`L111`):** `financeCheck` ricalcola i saldi dagli eventi grezzi e verifica che coincidano posto per posto e che ogni saldo appartenga a un posto esistente in `st.seats`.
5. **Chi cita non paga (`L115-L126`):** bloccare senza frontiera un dispositivo di un non-proprietario non cambia `status`, `baseValid`, `rawReasons` o `registry` degli eventi di alcun altro utente.
6. **Neutralizzazione del ladro dopo `remedy` (`L135-L145`):** dopo il blocco con la frontiera esatta del furto, nessun evento in `s.thiefEvents` è un `'link'` o `'null'` nel registro, nessun `Leave` del ladro è efficace e ogni contenuto valido di base del ladro ha `'a'` in `activeReasons`.
7. **Conservazione delle decisioni oneste (`L149-L154`):** nessun anello onesto confrontabile con tutti gli altri anelli onesti finisce in `registry === 'null'`.
8. **Rilasciabilità (`L165-L183`):** dopo al più 3 round di `rootAccept` (per `'a'`) e `ownerDev.accept` (per `'b'` e `'c'`), nessun evento onesto ha `activeReasons` non vuoto.
9. **Membri ammessi da decisioni valide (`L158-L162`):** nessun evento onesto il cui `grant` è ancora un `'link'` con `effect === true` riceve il motivo `'c'`.

---

## Parte 4 — Sintesi: Cluster di Fragilità, Assunzioni Non Forzate (`nothing found`) e Questioni Aperte

### 4.1. Assunzioni Registrate come `nothing found` (Unenforced Assumptions)

In conformità alla metodologia `audit-context-building`, si riportano senza giudizi di severità tutte le assunzioni strutturali su cui il codice fa affidamento senza che una funzione nel percorso di chiamata le imponga esplicitamente:

1. **`Replica.add` / `Replica.undecided` vs letture dirette di `this.d.store` (`world.ts:L13-L26`, `client.ts:L40, L160`, `keystore.ts:L39`):**
   - *Assunzione:* `this.d.store` contiene sempre la copia con firma valida una volta che l'`AddDevice` del firmatario è arrivato nello store.
   - *Stabilita da:* `nothing found`. Quando `mergeCopies` restituisce `null` (perché nello store c'è una copia `a` con firma invalida, arriva `b` con firma valida, ma l'`AddDevice` del dispositivo non è ancora nello store), `Replica.add` inserisce `b` in `this.undecided` (`world.ts:L25`). Quando in seguito arriva l'`AddDevice`, `this.undecided` non viene riconsolidato dentro `this.store`. Mentre `Replica.state()` passa `[...this.store.values(), ...this.undecided]` a `evaluate` (`world.ts:L29`), i metodi di trasporto in `client.ts` (`checkpointBody`, `outbox`, `help`, `farewell`) e `keystore.ts` (`dbSeq`) leggono solo `this.d.store`.
2. **`CreateGroup` versione d'intestazione e `schemaVersion` in `cgOk` (`evaluate.ts:L263-L271`):**
   - *Assunzione:* il `CreateGroup` (`cg`) rispetta `knownVersions.has(cg.h.v)` e `knownRegistry.has(tk(cg))` (`schemaVersion === 1`).
   - *Stabilita da:* `nothing found` in `cgOk`. I controlli `knownVersions.has(h.v)` (`L293`) e `knownRegistry.has(tk(e))` (`L313`) sono eseguiti nel ciclo su `members`, dal quale `cg` è escluso perché `cg.h.groupId === null` (`L240`).
3. **Vincoli di forma specifici degli eventi `identity` in `evalIdentity` (`evaluate.ts:L70-L92`):**
   - *Assunzione:* gli eventi `AddDevice` e `BlockDevice` non portano `seq`, `prev`, `deps` o `auth` non nulli (I1) e `BlockDevice` ha esattamente `refs.length === 1` (I3).
   - *Stabilita da:* `nothing found` in `evalIdentity` (che verifica solo `wellFormed(e.h)`, `family === 'identity'`, `schemaVersion === 1`, `rootAuthentic(e)` e `groupId === s.userId`, leggendo poi `b.h.refs[0]` a `L90`).
4. **Controllo di `schemaVersion === 1` sui `BlockDevice` nel calcolo del rate-limit in `VirtualRelay.depositIdentity` (`relay.ts:L127, L134`):**
   - *Assunzione:* un evento `x` in `chain` con `x.h.type === 'BlockDevice'` e `x.h.refs[0] === dev` blocca effettivamente `dev` anche per `evalIdentity`.
   - *Stabilita da:* `nothing found` in `depositIdentity` prima di `L127`: `depositIdentity` non verifica `x.h.schemaVersion === 1` né `wellFormed(x.h)` quando controlla `blocked(e.id)` per esentare gli `AddDevice` di dispositivi bloccati dal tetto `addDevicePer30d`.
5. **Controllo dello stato `'active'` vs `'excess'` (I5) in `VirtualRelay.publishList2` e `VirtualRelay.putManifest` (`relay.ts:L211, L378`):**
   - *Assunzione:* solo i dispositivi `active` (non in collisione di slot `excess`) possono pubblicare una nuova `AccessList` o un `Manifest` sul relay (S1, S9).
   - *Stabilita da:* `nothing found` in `publishList2` (`L211`) e `putManifest` (`L378`), che controllano `!d.blocks.length` ma non `id.access(deviceId) === 'active'` (a differenza di `admits`, `knownDevice`, `manifests` e `requestEntry` che controllano `id.access(...) === 'active'`).
6. **Separatore di dominio in `H(...parts)` (`hash.ts:L22-L24`):**
   - *Assunzione:* le stringhe variabili passate a `H` non contengono il byte nullo `\u0000` (nel simulatore JSON; nella specifica wire E8 i prefissi sono invece a lunghezza fissa di 16 byte).
   - *Stabilita da:* `nothing found` in `H` o `wellFormed`.
7. **Validazione di `e` (contenitore `Ev`) prima di `wellFormed(e.h)` (`evaluate.ts:L74, L213, L292`):**
   - *Assunzione:* ogni elemento di `all` passato a `evaluate` o `evalIdentity` è un oggetto `Ev` non nullo dotato di proprietà `id` (`string`), `sig` (`string`) e `h` (`Header`), e per ogni evento citato `p = byId.get(h.prev)` o `a = byId.get(h.auth)` ispezionato a `L304, L311` prima del filtro su `V`, `p.h` e `p.h.signer` sono oggetti non nulli.
   - *Stabilita da:* `nothing found` all'ingresso di `evaluate` (se un chiamante passasse un `Ev` con `h: null` e `id` citato da un altro evento in `prev` o `auth`, `L304` o `L311` dereferenzierebbe `p.h.signer` o `a.h.family` anche se `p` o `a` è stato marcato `'discarded'` a `L292`).

---

### 4.2. Cluster di Fragilità (Fragility Clusters)

| Area / Sottosistema | File e Linee | Perché si concentra la complessità |
|---|---|---|
| **Linearizzazione C3 e Rianchoring C7 dopo blocchi con frontiera** | `evaluate.ts:L388-L512` | L'interazione tra `acceptedSet` (intersezione di frontiere su più `BlockDevice`), `hasAction` (`Annul` permanente vs `AcceptControl` vs secondo blocco con frontiera), `effParent` (compressione degli anelli trasparenti) e il filtro di minimalità causale `inPast(o.id, c.id)` determina contemporaneamente il registro efficace `path` e il punto di ancoraggio `anchorOf(e)` di tutti i contenuti. |
| **Punto fisso di quarantena K2–K4 e perdita dei ruoli di posto (`hadBC` / `roleSeat`)** | `evaluate.ts:L614-L706` | La distinzione tra motivi grezzi `raw` (`a`, `b`, `c`) e motivi attivi (`!released`), il vincolo che un testimone `w` abbia `raw.get(w.id).size === 0` (mai avuto alcun motivo, nemmeno rilasciato), la risalita `upTo` lungo `prev` che attraversa eventi del registro e `Leave` (`L678`), e la regola che `hadBC(e)` inibisce per sempre `roleSeat(e)` nei pagamenti anche dopo il rilascio. |
| **Grafo dei pagamenti logici (`sameAs`), `absent` vs `'in sospeso'` e `neverHeldRule` (M3/P3/P4)** | `evaluate.ts:L854-L934` | L'union-find su `parent` mantiene i legami transitivi `sameAs` attraverso registrazioni annullate (`voided`) o in quarantena (`'in sospeso'`), ma deve ignorare quelle `absent` (mai state valide o non applicabili per `seen`); inoltre la regola dei posti mai assegnati (`neverHeldRule`, `L876-L880`) dipende da `inPast(act.id, s.firstAssign)` calcolato sullo stato finale `finalState.seats` del registro efficace. |
| **Sincronizzazione Checkpoint / Mailbox (`covers`, `help`, `farewell`) e Seconda Difesa I9** | `client.ts:L40-L104, L185-L358, L408-L435`, `keystore.ts:L55-L98` | Accoppiamento tra lo stato valutato dal nucleo (`evaluate`), il troncamento del checkpoint a 8 eventi senza `erasable` (`checkpointBody`), il confronto temporale `c.at <= avail.get(e.id)` in `help`, la consegna dell'avviso di rimozione `farewell` prima dell'aggiornamento della `AccessList` e l'arresto delle firme (`noSign`) quando il relay mostra firme o teste proprie assenti dal DB locale. |

---

### 4.3. Questioni Aperte (Open Questions per la Fase di Vulnerability Hunting)

- `unclear; need to inspect` se in `evaluate.ts:L303-L311` un evento malformato (`!wellFormed(p.h)`, ad es. con `p.h === null` o `p.h.signer === null`) inserito in `byId` con lo stesso `id` citato in `h.prev` o `h.auth` da un evento ben formato possa causare un `TypeError` a `L304` (`p.h.signer.kind`) o `L311` (`a.h.family`) prima che `complete()` escluda i citati non valutati.
- `unclear; need to inspect` se in `world.ts:L22-L26` (`Replica.add`) l'accumulo in `this.undecided` senza mai ripromuovere la copia valida in `this.store` dopo l'arrivo dell'`AddDevice` possa far sì che `Phone.push` / `Phone.help` (`client.ts:L202, L352`) trasmettano sul relay la copia con firma invalida rimasta in `this.d.store` o che `SigningApp.dbSeq` (`keystore.ts:L43`) ignori un evento proprio la cui prima copia vista nello store aveva firma corrotta.
- `unclear; need to inspect` se in `evaluate.ts:L920` (`const p = (liveRegs[0] ?? rs[0]).h.payload ?? {}`), quando un pagamento logico ha `counts === false` e contiene registrazioni con importi o posti diversi (es. collegate prima di un cambio o con `rs` ordinate per apparizione in `K`), i campi esposti nella vista `LogicalPaymentView` (`from`, `to`, `amount`, `currency`) dipendano dall'ordine in `rs` (sebbene `sameFields` imponga l'uguaglianza di `from`, `to`, `amount`, `currency` e `seen` per ogni unione in `parent` a `L902`).
- `unclear; need to inspect` se in `client.ts:L60` (`kept = evs.filter((e) => e.h.seq! < ninth.h.seq!)`), in presenza di un fork di dispositivo (E4) in cui due rami hanno numeri `seq` sovrapposti e più di 8 eventi totali senza `erasable`, il taglio basato su `e.h.seq! < ninth.h.seq!` invece che sulla struttura d'albero `prev` possa lasciare in `kept` un evento orfano del proprio `prev` (che risulterebbe così una falsa "testa" in `body.heads[dev]` a `L64`).
- `unclear; need to inspect` se in `evaluate.ts:L557-L561` (`SetRelays`), quando `p.relays` contiene elementi non stringa o duplicati (es. `['relay-1', 'relay-1']` o `[123, 'relay-1']`), l'assenza di un controllo `nw.every(isStr)` e di deduplicazione permetta di salvare valori non stringa o duplicati in `st.relays`.




