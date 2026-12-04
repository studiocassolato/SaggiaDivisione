---
cursor:
  subagentId: "bc-31624f9c-ecd2-5aa1-b668-2a8544b05ed4"
---

# Audit Context Dossier — SaggiaDivisione (v0.7, post PR #9 + PR #10)

**Repository:** `/agent/repos/SaggiaDivisione` (`origin/main`, commit `d6494af9ec205137bd37febacd7d97016d08c0df` — merge PR #10 `Review interna e review esterne della 0.7 (#10)`)
**Storico di riferimento:** aggiorna integralmente il dossier precedente relativo a `d9a72e295f4ee405b920c6d8a6dfbbc783426876` (PR #9), integrando le modifiche introdotte tra `d9a72e2..HEAD` (`a807e4d`, `e984daa`, `0cff5c9`, `62394ea`, `ad8124f`, `d6494af` — PR #10).
**Metodologia:** Trail of Bits `audit-context-building` (orientamento architetturale, confini di fiducia, invarianti cross-funzione, analisi micro block-by-block delle funzioni con tracciamento dei callee, assunzioni `nothing found`, disallineamenti documentati e questioni aperte; nessun verdetto di vulnerabilità, nessun rating di severità, nessuna proposta di fix o PoC).
**Specifica e decisioni di riferimento:** `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md` (v0.7, 4 dicembre 2026), `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md`, `/agent/repos/SaggiaDivisione/reviews/2026-12-04-protocol-v0.7-review-decisioni.md`.

---

## Parte 1 — Orientamento di Sistema, Modello di Dominio, Confini di Fiducia e Invarianti Globali

### 1.1. Mappa dei Moduli (`simulator/src/`)

| Modulo | Percorso assoluto | Righe (`HEAD`) | Ruolo architetturale | Stato PR #10 |
|---|---|---|---|---|
| `types.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/types.ts` | 33 | Definizioni strutturali dei tipi base del nucleo (`Hash`, `Signer`, `Family`, `Domain`, `Header`, `Ev`). | Invariato |
| `hash.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/hash.ts` | 24 | Serializzazione JSON canonica deterministica (`canon`) e funzione di hash con separazione di dominio a 128 bit (`H`). | Invariato |
| `crypto.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/crypto.ts` | 32 | Primitiva crittografica simulata deterministica (`keypair`, `sign`, `verify`, `userIdOf`, `eventIdOf`, `groupIdOf`, `makeEvent`) basata su registro in-memory `secrets`. | Invariato |
| `copies.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts` | 36 | Normalizzazione della parte cancellabile (`cleanCopy`) e fusione commutativa/idempotente di copie multiple dello stesso evento (`mergeCopies`, regola E2). | Invariato |
| `evaluate.ts` | `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts` | 1053 | Motore di valutazione di riferimento "da zero" (§17): filtro strutturale (`shaped`, `wellFormed`), livello 1 (`evalIdentity`), livello 0/completezza/frontiere I7, livello 2 (`path`, `registryGaps`), livello 3 (`Leave` e `could`), livello 4 (K1–K4) e dominio (§9 versioni V1 con `calc` iterativo, spese P1–P2, pagamenti P3–P4 con controllo `heldBy` e `refsOk`, chat). | Modificato |
| `world.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts` | 219 | Contenitore di repliche in-memory (`Replica`, `User`, `Device`, `World`): gestione copie non ancora verificabili (`undecided` + unione immediata di `erasable` + riconciliazione all'arrivo della chiave), firma eventi e concatenazione automatica di `Join` (>16 teste, E6). | Modificato |
| `relay.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/relay.ts` | 464 | Simulatore del relay di trasporto (`VirtualRelay`, `Clock`, regole S0–S9): identità e rate-limit S0 con memoria storica membri (`everListed`), liste d'accesso solo da dispositivi `active` (S1), registro buste con epoch/offset (S2–S3), checkpoint con `noErasableFrom` (S5), caselle con turno per casella (`turns`) e scadenza buste (S7), sala d'attesa (S8), manifest (S9) e guasti simulati. | Modificato |
| `client.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts` | 631 | Logica del client onesto lato rete (`Phone`, `Net`, `identityUsers`, `checkpointBody`, `causalOrder`, `covers`, `recoverWithWords`, `readManifestsWithWords`): sync identità ex membri, `push`/`pull` con riapertura outbox (C7-03), checkpoint con `noErasableFrom`, `help` in ordine causale, `checkList` basato su `registryGaps`, `followInvite` con verifica firma, codice breve a 40 bit (`codeOf`) e manifest. | Modificato |
| `keystore.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/keystore.ts` | 114 | Macchina a stati del processo di firma locale e recupero da crash/ripristino (`SigningApp`, regola I9): separazione DB (`groups`, `store`, `pending`) / keystore (`counters`), protocollo a 3 passi, tabella `startup` e seconda difesa al primo `sign`. | Invariato |
| `riporto.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/riporto.ts` | 91 | Procedura "proprietario perso" (§13.2): decomposizione debiti (`debtsOf`), abbinamento (`matchSeats`), generazione spese di riporto (`carryOver`) e verifica incrociata indipendente (`checkCarry`). | Invariato |
| `story.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/story.ts` | 201 | Generatore deterministico di storie guidato da vettori di mosse (`runStory`, `settle`, `remedy`) per property-based testing con avversario; mossa 12 usa `registryGaps`, mossa 15 limita blocco `CreateGroup` al caso `frontier === null`. | Modificato |
| `invariants.ts` | `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts` | 207 | Oracolo di verifica indipendente ("regole d'oro"): `zeroSum`, `financeCheck` (filtro `id === eventIdOf(h)`, verifica indipendente consenso ricevente su eventi grezzi) e `checkStory` (9 regole d'oro). | Modificato |

---

### 1.2. Attori, Livelli di Fiducia ed Entrypoint

| Attore | Fiducia (`trust`) | Capacità nel protocollo e nel simulatore | Entrypoint principali raggiunti |
|---|---|---|---|
| **Oggetti / Eventi in ingresso (`all: Iterable<Ev>`, `chain: Ev[]`)** | `untrusted` | Qualsiasi valore (anche `null`, primitivo, senza `h` o `signer`, con `id !== eventIdOf(h)`, firme invalide, `deps` omesse o duplicate, `refs` duplicati, `auth` obsoleti, fork `prev`, tipi/versioni sconosciuti o payload ostili). | `shaped`, `wellFormed`, `cleanCopy`, `mergeCopies`, `evalIdentity`, `evaluate`, `Replica.add`, `Phone.incoming`, `VirtualRelay.depositIdentity`, `VirtualRelay.requestEntry`, `VirtualRelay.publishList`. |
| **Dispositivo rubato / Membro avversario** | `untrusted` (chiavi valide fino al blocco) | Possiede una chiave `secret` registrata in `secrets` (valida fino a `BlockDevice` con frontiera); può firmare eventi autentici, biforcare `prev`, ancorarsi a `auth` vecchi, omettere `deps`, creare versioni/pagamenti malformati o con `seen` falso, inviare tipi `registry` sconosciuti (se `principal` del proprietario), o tentare monopolio sulla casella `reserve`. | `Device.sign`, `VirtualRelay.post`, `VirtualRelay.publishList`, `VirtualRelay.putCheckpoint`, `VirtualRelay.reserve`, `VirtualRelay.postMailbox`. |
| **Esterno in sala d'attesa (Newcomer) / Ex membro** | `untrusted` | Il newcomer possiede un `Invite` e una propria catena d'identità (`chain`); l'ex membro resta in `everListed` sul relay per depositare eventuali `BlockDevice` tardivi sul proprio dispositivo rubato e può svuotare la propria casella (`takeMailbox`). | `VirtualRelay.challenge`, `VirtualRelay.requestEntry`, `VirtualRelay.depositIdentity`, `VirtualRelay.takeMailbox`. |
| **Relay (`VirtualRelay`)** | `semi-trusted` (onesto ma curioso / bizantino su disponibilità e ordine) | Non possiede chiavi di firma di utenti o dispositivi; può nascondere eventi d'identità (`hiddenIdentity`, `loseIdentity`), trattenere buste (`withhold`), scartare buste in casella (`dropMailbox`), tornare a uno snapshot vecchio (`rollback`) o azzerarsi (`wipe`). | Risposte di `read`, `readIdentity`, `readList`, `checkpoints`, `takeMailbox`, `manifests`. |
| **Dispositivo onesto (`Device` / `Phone` / `SigningApp`)** | `trusted` (soggetto a crash e ripristino DB) | Segue le regole di composizione di `world.ts`, `client.ts` e `keystore.ts`; verifica firme degli inviti (`followInvite`), ordina causalmente gli aiuti (`causalOrder`), gestisce `registryGaps`, e applica le due difese I9. | `Phone.sync`, `Phone.publishList`, `Phone.admit`, `SigningApp.sign`, `SigningApp.startup`, `carryOver`. |
| **Radice dell'utente (`User` — 24 parole)** | `trusted` | Custodisce `root.secret`; unica autorità per `AddDevice`, `BlockDevice`, `AcceptControl`, `Annul`, `SetRelays` riduttivi e salto del contatore in `AccessList`. | `User.addDevice`, `User.block`, `User.rootSign`, `Phone.publishList({ root })`, `recoverWithWords`. |

---

### 1.3. Stato Persistente e Flussi tra Moduli

1. **Registro crittografico globale (`secrets` in `crypto.ts:L9`):**
   - `Map<string, string>` globale al processo che associa `pub -> seed`.
   - Scritto esclusivamente da `keypair` (`crypto.ts:L12`); letto da `verify` (`crypto.ts:L18`).
2. **Store locale della replica (`Replica.store` e `Replica.undecided` in `world.ts:L11-L13`):**
   - `store: Map<Hash, Ev>` mantiene una copia normalizzata (filtrata da `shaped` in `Replica.add`, `world.ts:L24`); `undecided: Ev[]` accumula copie con firma distinta quando `sigOk` restituisce `undefined`.
   - In PR #10 (`world.ts:L30-L37`), `Replica.add` unisce subito la parte cancellabile verificata (`cleanCopy`) nella copia in `store` anche mentre `m === null`, e alla fine di ogni chiamata `add` riprova a fondere gli elementi in `undecided` così che, appena arriva l'`AddDevice`, la copia valida venga promossa in `store` e rimossa da `undecided`.
   - `Replica.state(groupId)` (`world.ts:L39-L41`) passa `[...this.store.values(), ...this.undecided]` a `evaluate`, dove `input` viene ulteriormente filtrato da `shaped(e) && e.id === eventIdOf(e.h)` (`evaluate.ts:L226`).
3. **Stato del cliente di rete (`Phone` in `client.ts:L138-L165`) e Keystore (`SigningApp` in `keystore.ts:L17-L28`):**
   - `Phone` mantiene `cursors`, `closed` (outbox chiusa), `membersSeen` (ultimo elenco `currentMembers` visto per gruppo, per riaprire `closed` alla modifica dei membri), `posted`, `mailboxed`, `cps`, `cpCounter`, `cpLast`, `cpAt`, `asked`, `hints`, `alerts`, `noSign`, `listSeen`, `manifestCounter`, `helped`, `farewelled`, `avail`, `resets`.
   - `SigningApp` separa `counters` (keystore non esportabile) da `groups`, `pending`, `d.store`, `d.last`, `phone.closed`, `phone.posted` (inclusi in `DbSnapshot`, `keystore.ts:L15`).
4. **Stato del Relay (`VirtualRelay.s` in `relay.ts:L63-L85`):**
   - Contiene `identity`, `idTimes`, `lists`, `cards`, `logs`, `sent`, `checkpoints`, `mailboxes`, `mailboxUsed`, `reservations`, `turns` (turno per casella e mappa `wanted` dei richiedenti recenti), `lapsed`, `requests`, `manifests`, `waitingChains`, `everListed` (insieme degli utenti mai apparsi in una lista del gruppo).

---

### 1.4. Invarianti Cross-Funzione (Derivazione First Principles: 5 Whys & 5 Hows)

#### Invariante Globale 1 — Determinismo e Indipendenza dall'Ordine (`evaluate`)
- **Enunciato:** Per ogni insieme finito di eventi `E` e `groupId`, `evaluate(E, groupId).canonical()` produce la stessa stringa indipendentemente dalla permutazione di `E`, anche in presenza di copie con `id` falso, oggetti malformati o copie multiple prima dell'`AddDevice`.
- **5 Whys (Perché è necessario?):**
  1. *Perché* non esiste un server centrale che imponga un ordine totale di arrivo.
  2. *Perché* buste, caselle di storico (S7), ridepositi e backup (§13.1) consegnano gli eventi e le loro copie in ordini arbitrari.
  3. *Perché* copie false con lo stesso `id` di un evento non ancora arrivato non devono poter occupare il posto dell'originale né causare risultati dipendenti dall'ordine.
  4. *Perché* qualsiasi divergenza sul registro di controllo altererebbe gli `anchor` (C7) e l'impronta dei posti (`seen`), generando saldi o conferme divergenti.
  5. *Perché* l'architettura local-first pone la convergenza forte eventuale su stesso insieme di eventi come proprietà primaria (§1).
- **5 Hows (Come è garantito nel codice?):**
  1. *Ingresso purificato da falsi id e oggetti malformati:* `evaluate.ts:L226` filtra `input` con `shaped(e) && e.id === eventIdOf(e.h)` prima di `evalIdentity` e di `byId`.
  2. *Deduplicazione commutativa:* `mergeCopies` (`copies.ts:L20-L36`) combina firma valida e parte cancellabile verificata in modo indipendente dall'ordine di arrivo, e `Replica.add` (`world.ts:L30-L37`) mantiene coerente `this.store` appena arriva l'`AddDevice`.
  3. *Ordinamento canonico prima dei cicli:* `members` (`evaluate.ts:L259`), `d.blocks` (`evaluate.ts:L105`), `heads` (`evaluate.ts:L453`), `intervals[i].closures` (`evaluate.ts:L677`), `allowed`, `toUpdate`, `knownGaps`, `registryGaps`, `forkedDevices`, `expenses`, `messages`, `registrations`, `payments` e `balOut` (`evaluate.ts:L1030-L1041`) sono ordinati prima della serializzazione `canonical()`.
  4. *Linearizzazione deterministica C3:* `minimal` è filtrato per massimalità causale su `past` e ordinato per `id` crescente (`evaluate.ts:L542`), selezionando `minimal[0]`.
  5. *Punto fisso monotono K4 e dominio V1/P3:* il ciclo `while (changed)` (`evaluate.ts:L758-L770`) può solo aggiungere elementi a `released`; `resolve` ordina `headsV` e `maximal` per hash (`evaluate.ts:L889, L910`); union-find su `parent` orienta sempre dal rappresentante maggiore al minore (`evaluate.ts:L999`).

#### Invariante Globale 2 — "Chi cita non paga", Permanenza nel Grafo e Separazione delle Lacune (G1, E6, I7, K5)
- **Enunciato:** Un evento autentico e completo resta sempre in `V` (`inV`); il blocco successivo di un altro utente, la messa in quarantena, o un evento malformato/scartato/incompleto di un membro non alterano la capacità del proprietario di scrivere anelli del registro né lo stato degli eventi di altri autori che lo citano in `deps`.
- **Come è garantito nel codice:**
  - La propagazione iniziale degli eventi `'discarded'` (`evaluate.ts:L373-L391`) scarta chi cita un evento già posseduto e scartato, ma lascia `'evaluated'` o `'pending'` gli eventi che citano eventi mancanti.
  - `complete` (`evaluate.ts:L395-L414`) dipende solo dal livello 0 (`selfState`), mai da `blockedOut` o `inQ`.
  - `registryGaps` (`evaluate.ts:L423, L470`) isola le sole lacune che possono nascondere decisioni del registro (`e.h.family === 'registry'`, `!complete(e.h.auth)`, o frontiera mancante di un blocco di `owner`) dalle altre `knownGaps`, così un membro che cita un hash inesistente non blocca le decisioni del proprietario (`client.ts:L515, L532`; `story.ts:L150`).
  - `effParent` (`evaluate.ts:L512-L520`) e `anchorOf` (`evaluate.ts:L577-L584`) gestiscono rispettivamente gli anelli trasparenti e il riaggancio tramite `past(e.id)` per gli eventi di livello 3–4.

#### Invariante Globale 3 — Somma Zero, Esclusioni Permanenti prima della Quarantena e Ruoli Legati alla Persona (P1–P4, R-01, R-02)
- **Enunciato:** In ogni `GroupState`, `balances[cur]` somma a `0n` su tutti i posti; nessun evento permanentemente invalido/non applicabile può essere mascherato come `'in sospeso'` o contribuire tramite `sameAs`; conferme e annullamenti di pagamenti operano solo per il titolare indicato nell'impronta `seen` (o per chi occupa un posto allora vuoto / mai assegnato).
- **Come è garantito nel codice:**
  - Sia in `calc1` (`evaluate.ts:L855-L868`) sia in `regs` (`evaluate.ts:L950-L957`), i controlli permanenti (baseValid, opaco, schema, madri, `authorOnly`, `seatsCheck`) precedono `inQ(e.id)` (`'in sospeso'`), e `absent(id)` (`evaluate.ts:L973`) esclude da conferme, annullamenti e `sameAs` tutto ciò che ha un motivo diverso da `'in sospeso'`.
  - Nel ciclo pagamenti (`evaluate.ts:L982-L1005`), `refsOk` impone la cardinalità esatta di `refs`; `heldBy(m)` impone che in `rp.seen` il posto `m` fosse occupato da `ue` o fosse `null`, combinato con `roleSeat(e)` (`!hadBC(e)` e titolarità al proprio `anchorOf(e)`) o `neverHeldRule`.
  - `financeCheck` (`invariants.ts:L36-L93`) ricostruisce i saldi da zero sugli eventi grezzi con `e.id === eventIdOf(e.h)` e verifica autonomamente il consenso del ricevente (`L72-L82`).

---

## Parte 2 — Analisi Micro dei Moduli Core (`types.ts`, `hash.ts`, `crypto.ts`, `copies.ts`, `evaluate.ts`)

### 2.1. Tipi Base in `/agent/repos/SaggiaDivisione/simulator/src/core/types.ts` (L1-L33)

**Purpose:** Definisce i tipi TypeScript condivisi da tutti i moduli (`Hash`, `Signer`, `Family`, `Domain`, `Header`, `Ev`).

**Note strutturali e di allineamento alla specifica:**
- `Signer` (`L4-L6`): unione discriminata `{ kind: 'device'; deviceId: Hash } | { kind: 'root'; userId: string; rootPub: string }`. Rispetto a `PROTOCOL.md` §4 E1 (`version`, `suite`, `signerType`, `payloadHash`, `createdAt`), `Header` (`L11-L26`) usa `v: number`, omette `suite` e `createdAt`, e trasporta `payload: any` inline invece del solo `payloadHash` (mentre `erasableHash?: Hash` separa la parte cancellabile su `Ev.erasable?: string` a `L25, L32`).
- Nessuna logica eseguibile; invariato in PR #10.

---

### 2.2. `canon` e `H` in `/agent/repos/SaggiaDivisione/simulator/src/core/hash.ts` (L5-L24)

**Purpose:** Fornisce la serializzazione canonica testuale (`canon`) sostitutiva del CBOR ristretto (E8) e la funzione di hash con separazione di dominio a 128 bit (`H`) usata per tutti gli identificatori (`eventId`, `userId`, `groupId`, `erasableHash`, `listHash`, `envHash`, `inviteMsg`, `codeOf`) e il confronto di uguaglianza strutturale (`canonical()`, `seen`, `sameFields`).

**Inputs & Assumptions:**
- `x` (`unknown` in `canon`, `L5`): valore arbitrario da serializzare, inclusi `Header` e `payload` da eventi non fidati. Trust: **untrusted**.
- `parts` (`string[]` in `H`, `L22`): stringhe concatenate con `\u0000`. Trust: **untrusted** per gli argomenti variabili, **trusted** per il prefisso di dominio costante `parts[0]`.
- Precondizione su `canon`: `x` non contiene cicli di oggetti (altrimenti ricorsione infinita). Stabilita da: i chiamanti passano strutture ad albero JSON o oggetti `GroupState` finiti.
- Assunzione sul separatore in `H`: nessun componente variabile `parts[i]` contiene `\u0000` in modo da produrre collisioni tra tuple di arità/confini diversi. **Established by: `nothing found`** — né `H` (`hash.ts:L22-L24`) né `shaped`/`wellFormed` (`evaluate.ts:L57-L72`) vietano `\u0000` nelle stringhe in ingresso (mentre in `PROTOCOL.md` §4 E8 il formato wire usa prefissi fissi ASCII di 16 byte e BLAKE2b-256).

**Outputs & Effects:**
- `canon(x)` (`L5-L20`): restituisce una stringa canonica con chiavi proprie enumerabili ordinate lessicograficamente (`L15`) e proprietà `undefined` filtrate (`L14`). Nessun effetto collaterale.
- `H(...parts)` (`L22-L24`): restituisce i primi 32 caratteri esadecimali (128 bit) di `SHA-256(parts.join('\u0000'))`. Nessun effetto collaterale.

**Block-by-Block:**

```typescript
// L5-L9
export function canon(x: unknown): string {
  if (x === null || x === undefined) return 'null';
  if (typeof x === 'bigint') return JSON.stringify(x.toString());
  if (typeof x !== 'object') return JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
```
- **What:** Gestisce `null`/`undefined`, `bigint`, primitivi e array.
- **Why here:** Esclude `null` e array prima dell'accesso come record a `L10`.
- **Assumes:** `typeof x !== 'object'` gestisce `string`, `number`, `boolean`, `symbol`, `function`; per `NaN`/`Infinity`, `JSON.stringify` restituisce `'null'`; per `bigint`, produce una stringa JSON identica a una `string` con le stesse cifre.
- **Establishes:** Serializzazione uniforme per i casi base e gli array.
- **Depended on by:** `eventIdOf` (`crypto.ts:L21`), `seatsCheck` (`evaluate.ts:L794`), `sameFields` (`evaluate.ts:L961`), `canonical` (`evaluate.ts:L270, L1043`).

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
- **What:** Serializza oggetti tramite `Object.keys`, escludendo chiavi con valore `undefined` e ordinando per chiave.
- **Why here:** Rende equivalente `{ a: 1, b: undefined }` e `{ a: 1 }` (usato ad es. in `listHash` con `{ ...l, sig: undefined }` a `relay.ts:L30`).
- **Assumes:** `x` non è `Set`/`Map`/`Date` (per i quali `Object.keys` restituirebbe `[]`, producendo `'{}'`).
- **Establishes:** Indipendenza dall'ordine di inserimento delle proprietà.
- **Depended on by:** Tutti gli hash di strutture (`eventIdOf`, `listHash`, `envHash`, `inviteMsg`) e `checkpointBody` (`client.ts:L80`).

**Cross-Function Dependencies:**
- **Callees:** `node:crypto` (`createHash`, external-black-box), `JSON.stringify`, `Object.keys`.
- **Callers:** `crypto.ts`, `evaluate.ts`, `relay.ts`, `client.ts`.
- **Open Questions:** nessuna ulteriore oltre a `\u0000` in `H` (`nothing found`).

---

### 2.3. Primitive Crittografiche in `/agent/repos/SaggiaDivisione/simulator/src/core/crypto.ts` (L9-L31)

**Purpose:** Simula in modo deterministico coppie di chiavi, firme Ed25519 (`sign`/`verify`) e derivazione degli identificatori (`userIdOf`, `eventIdOf`, `groupIdOf`, `makeEvent`).

**Inputs & Assumptions:**
- Stato implicito: `secrets` (`Map<string, string>`, `L9`), registro globale di processo che mappa `pub -> secret`.
- `verify(pub, msg, sig)` (`L16-L19`): accetta input `untrusted`; restituisce `true` sse `pub` esiste in `secrets` e `sig === H('sig', s, msg)`.
- Precondizione su `verify`: tutte le chiavi pubbliche verificabili devono essere state generate tramite `keypair(seed)` (`L10-L14`) nello stesso processo. Un evento firmato con una `rootPub` o `signPub` esterna non presente in `secrets` fallisce `verify` (`false`).

**Outputs & Effects:**
- `keypair(seed)` (`L10-L14`) muta `secrets` (`secrets.set(pub, seed)`).
- `makeEvent(h, secret, erasable)` (`L25-L31`) costruisce `{ id: eventIdOf(hh), h: hh, sig: sign(secret, id) }` impostando `hh.erasableHash = H('erasable', erasable)` e `ev.erasable = erasable` quando `erasable !== undefined`.

**Cross-Function Dependencies:**
- **Callees:** `canon`, `H` (`hash.ts`).
- **Callers:** `copies.ts`, `evaluate.ts`, `world.ts`, `relay.ts`, `client.ts`, `keystore.ts`, `invariants.ts`.
- **Open Questions:** nessuna (modello dichiarato simulato per test deterministici).

---

### 2.4. `cleanCopy` e `mergeCopies` in `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts` (L9-L36)

**Purpose:** Implementa la regola E2 sulle copie multiple dello stesso evento (`id` comune, `sig` ed `erasable` potenzialmente distinti), assicurando associazione/commutatività e che una copia priva di firma valida o di testo corrispondente non degradi una copia migliore.

**Inputs & Assumptions:**
- `a` (`Ev | undefined`): copia già detenuta. Trust: **semi-trusted** (normalizzata da `cleanCopy` in `evaluate.ts:L238` o `Replica.add` in `world.ts:L26`).
- `b` (`Ev`): copia entrante. Trust: **untrusted**.
- `sigOk` (`(e: Ev) => boolean | undefined`): callback per verificare la firma, oppure `undefined` se l'`AddDevice` del firmatario non è noto.
- Precondizione: i chiamanti confrontano copie aventi `a.id === b.id` (stabilito da `byId.get(e.id)` in `evaluate.ts:L237` e `this.store.get(e.id)` in `world.ts:L25`). Inoltre in `cleanCopy(e)` (`L9-L12`), si assume `e.erasable` sia `undefined` o `string` (se non stringa, `H('erasable', e.erasable)` a `L10` lo converte in stringa via `Array.prototype.join`).

**Outputs & Effects:**
- `cleanCopy(e)` (`L9-L12`): rimuove `erasable` se non corrisponde a `e.h.erasableHash`.
- `mergeCopies(a, b, sigOk)` (`L20-L36`): restituisce il nuovo `Ev` fuso oppure `null` se `a.sig !== b.sig` e `sigOk(a) === undefined`.

**Block-by-Block:**

```typescript
// L20-L25
export function mergeCopies(a: Ev | undefined, b: Ev, sigOk: (e: Ev) => boolean | undefined): Ev | null {
  b = cleanCopy(b);
  if (!a) return b;
  const idA = a.id === eventIdOf(a.h), idB = b.id === eventIdOf(b.h);
  if (!idB) return a;
  if (!idA) return b;
```
- **What:** Normalizza `b`, gestisce `!a`, e scarta la copia il cui `id` non eguaglia `eventIdOf(h)`.
- **Why here:** Impedisce a copie con `id` falso di sovrascrivere o influenzare una copia con `id` autentico prima del confronto delle firme.
- **Assumes:** `a.id === b.id` (stabilito dai chiamanti) e `a` già passato per `cleanCopy`.
- **Establishes:** Se entrambi `idA` e `idB` sono veri, `eventIdOf(a.h) === eventIdOf(b.h)`, quindi le intestazioni e `erasableHash` coincidono (a meno di collisione su `H`).
- **Depended on by:** `L27-L35`.

```typescript
// L27-L36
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
- **What:** Quando le firme differiscono, interroga `sigOk`: se la chiave manca restituisce `null`; se `a` non è valida e `b` sì sceglie `b`; unisce poi `erasable` verificato.
- **Why here:** Consente a una copia valida senza `erasable` e a una copia con firma falsa ma `erasable` corrispondente all'hash di fondersi indipendentemente dall'ordine (T75).
- **Assumes:** Stesso `signer` tra `a` e `b`, per cui `sigOk(a) === undefined` implica `sigOk(b) === undefined`. Nota: se sia `a` che `b` hanno `sig` invalida e diversa tra loro, `base` resta `a` (rilevante solo in `Replica.store`, non per `evaluate().canonical()`).
- **Establishes:** Monotonicità rispetto alla presenza di firma valida ed `erasable` valido.

**Cross-Function Dependencies:**
- **Callee `sigOk`:** in `evaluate.ts:L229-L234` (`copySigOk`) usa `ident` già costruito su tutto `input`; se `mergeCopies` restituisce `null`, `evaluate.ts:L238` usa `?? old` (il dispositivo è comunque assente in `ident`, quindi l'evento finisce `pending` al livello 0 a `L343`). In `world.ts:L14-L20` (`Replica.sigOk`) interroga `this.store.get(s.deviceId)` e `world.ts:L28-L37` gestisce il caso `null` mantenendo `erasable` e rivalutando `undecided`.
- **Callers:** `evaluate.ts:L238`, `world.ts:L26, L36`.
- **Open Questions:** Nessuna ulteriore.

---

### 2.5. `shaped`, `wellFormed`, `rootAuthentic` e `evalIdentity` in `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts` (L52-L117)

**Purpose:** Fornisce la guardia strutturale minima (`shaped`, aggiunta in PR #10) contro input non-evento, la validazione di forma dell'intestazione (`wellFormed`, estesa in PR #10 per vietare hash ripetuti in `deps`/`refs`), la verifica firme radice (`rootAuthentic`), e l'intero valutatore di livello 1 (`evalIdentity`, regole I1–I5, E9).

**Inputs & Assumptions:**
- `e` (`unknown` in `shaped`, `L57`): qualsiasi valore in ingresso dalla rete/peer/test. Trust: **untrusted**.
- `h` (`Header` in `wellFormed`, `L62`): intestazione proveniente da un oggetto già controllato o da `evalIdentity`/`evaluate`. Trust: **untrusted**.
- `all` (`Iterable<Ev>` in `evalIdentity`, `L79`): collezione non ordinata di eventi. Trust: **untrusted**.

**Outputs & Effects:**
- `shaped(e)`: booleano (type guard `e is Ev`). Nessuna mutazione.
- `wellFormed(h)`: booleano. Nessuna mutazione.
- `evalIdentity(all)`: restituisce `Identity` (`devices` e `access(id)`). Nessuna mutazione sugli input.

**Block-by-Block:**

```typescript
// L52-L72
const isStr = (x: unknown): x is string => typeof x === 'string';
const isName = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const isPosInt = (x: unknown) => Number.isInteger(x) && (x as number) >= 1;
export function shaped(e: unknown): e is Ev {
  const x = e as any;
  return x !== null && typeof x === 'object' && typeof x.id === 'string' && x.h !== null && typeof x.h === 'object' && x.h.signer !== null && typeof x.h.signer === 'object';
}

export function wellFormed(h: Header): boolean {
  if (h === null || typeof h !== 'object') return false;
  const s = h.signer as any;
  if (s === null || typeof s !== 'object') return false;
  if (s.kind === 'device' ? !isStr(s.deviceId) : s.kind === 'root' ? !isStr(s.userId) || !isStr(s.rootPub) : true) return false;
  return isPosInt(h.v) && isPosInt(h.schemaVersion) && isStr(h.family) && isStr(h.type) && (h.groupId === null || isStr(h.groupId))
    && (h.auth === null || isStr(h.auth)) && Array.isArray(h.deps) && h.deps.every(isStr) && Array.isArray(h.refs) && h.refs.every(isStr)
    && new Set(h.deps).size === h.deps.length && new Set(h.refs).size === h.refs.length // nessun hash ripetuto (E2)
    && (h.prev === undefined || h.prev === null || isStr(h.prev)) && (h.domain === undefined || isStr(h.domain))
    && (h.erasableHash === undefined || isStr(h.erasableHash));
}
```
- **What:** `shaped` garantisce la presenza di `id` (`string`), `h` (oggetto) e `h.signer` (oggetto); `wellFormed` verifica i tipi di tutti i campi d'intestazione e l'assenza di duplicati in `deps` e `refs` (`L69`, aggiunto in PR #10 per E2 / N-04).
- **Why here:** Impedisce `TypeError` in tutte le dereferenziazioni di `e.h` ed `e.h.signer` prima della classificazione di livello 0.
- **Assumes:** `shaped` **non** verifica `typeof e.sig === 'string'`, `e.erasable === undefined || typeof e.erasable === 'string'`, né che `e.h` o `e.h.signer` non siano `Array` (**established by: `nothing found`**). `wellFormed` **non** verifica `h.seq` (verificato separatamente a `L86` e `L348, L353`), né limita `h.domain` ai tre valori di `Domain` (gestito a `L703, L775`), né vieta stringhe vuote negli elementi di `deps`/`refs`/`type`/`family`.
- **Establishes:** Sicurezza di tipo su `v`, `schemaVersion`, `family`, `type`, `groupId`, `auth`, `deps` (senza duplicati), `refs` (senza duplicati), `prev`, `domain`, `erasableHash`, `signer`.
- **Depended on by:** `evalIdentity` (`L83`), `evaluate` (`L226, L282, L339`), `Replica.add` (`world.ts:L24`), `Phone.incoming` (`client.ts:L216`), `VirtualRelay.depositIdentity` (`relay.ts:L129`).

```typescript
// L79-L117
export function evalIdentity(all: Iterable<Ev>): Identity {
  const devices = new Map<Hash, DeviceInfo>();
  const blocks = new Map<Hash, Ev>();
  for (const e of all) {
    if (!shaped(e) || !wellFormed(e.h) || e.h.family !== 'identity') continue;
    if (e.h.schemaVersion !== 1 || e.h.v !== 1) continue; // schema o intestazione sconosciuti: opachi, non aggiungono e non bloccano nulla (E9)
    // forma di un evento d'identità (I1): niente deps, auth, prev, seq, dominio; un AddDevice non cita nulla, un BlockDevice cita un solo dispositivo
    if (e.h.deps.length || e.h.auth !== null || e.h.prev !== undefined || e.h.seq !== undefined || e.h.domain !== undefined) continue;
    if (e.h.refs.length !== (e.h.type === 'BlockDevice' ? 1 : 0)) continue;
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
    }
  }
  for (const b of blocks.values()) {
    const d = devices.get(b.h.refs[0]);
    if (d && d.userId === (b.h.signer as any).userId) d.blocks.push(b);
  }
  for (const d of devices.values()) d.blocks.sort((a, b) => (a.id < b.id ? -1 : 1));
  ...
```
- **What:** Filtra gli eventi d'identità con `shaped`, `wellFormed`, `v === 1 && schemaVersion === 1`, i vincoli di forma I1/I3 (`L86-L87`, aggiunti in PR #10) e `rootAuthentic` (`L88`); raccoglie separatamente `AddDevice` (verificando `slot`, `role` e prova `pop`) e `BlockDevice`, quindi associa i blocchi per stesso `userId` e ordina `d.blocks` per `id`.
- **Why here:** La raccolta in due passaggi garantisce l'indipendenza dall'ordine del livello 1 anche quando un `BlockDevice` precede il suo `AddDevice`.
- **Assumes:** `AddDevice` non trasporta chiave di cifratura/recupero separata (`encPub` in `PROTOCOL.md` §5 I2 è astratta dal simulatore, che usa `deviceId` direttamente nei wrap); inoltre `evalIdentity` non controlla `e.h.erasableHash === undefined` (**established by: `nothing found`** rispetto a `PROTOCOL.md` §9.4 che vieta la parte cancellabile su eventi d'identità).
- **Establishes:** Mappa `devices` con soli dispositivi dotati di firma radice valida e `pop` valida su `H('enroll', p.signPub)`, vincoli di forma I1/I3 rispettati (`L84-L87`), e stato `access(id)` (`'active' | 'excess' | 'blocked' | 'unknown'`, I5).
- **Depended on by:** `evaluate` (`L227`), `VirtualRelay.ident` / `depositIdentity` (`relay.ts:L115, L139, L142, L145, L153`), `Phone.ident` (`client.ts:L170`), `checkStory` (`invariants.ts:L126`).

---

### 2.6. `evaluate` in `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts` (L219-L1053)

**Purpose:** Motore puro di valutazione di riferimento (§17): dato un iterabile di eventi `all` e un `groupId`, ricalcola da zero l'intero `GroupState` attraverso i livelli 0 (filtro strutturale, deduplicazione copie E2, sequenze/prev E6, propagazione scartati e completezza causale E5–E7), 1 (identità e frontiere di blocco I7), 2 (registro di controllo lineare C0–C10 e `registryGaps`), 3 (`Leave` e intervalli M1–M2), 4 (validità di base K1, quarantena K2, testimoni e punto fisso `Accept` K3–K4, fork E4) e dominio (§9 versioni V1 con `calc` iterativo, spese P1–P2, chat, pagamenti logici P3–P4 con controllo `heldBy` e `refsOk`, e `balances`).

**Inputs & Assumptions:**
- `all` (`Iterable<Ev>`, `L219`): collezione eterogenea di eventi (identità, gruppo corrente, altri gruppi, oggetti malformati o copie falsificate). Trust: **untrusted**.
- `groupId` (`string`, `L219`): identificativo del gruppo da valutare. Trust: **trusted**.
- `opts` (`EvalOptions`, `L219`): sottoinsiemi `knownMemberTypes`, `knownRegistryTypes`, `knownHeaderVersions` per testare client vecchi (E9). Trust: **trusted**.
- Stato implicito letto: `experiments.c3` (`L27`, default `'knowledge'`).

**Outputs & Effects:**
- Restituisce `GroupState` (`L183-L216`, incluso `registryGaps` introdotto in PR #10) senza mutare gli eventi di ingresso.

**Block-by-Block:**

#### Blocco A1 — Filtro d'ingresso, Deduplicazione, `CreateGroup` e `cgOk` (`L220-L301`)

```typescript
// L226-L239
  const input = [...all].filter((e) => shaped(e) && e.id === eventIdOf(e.h));
  const ident = evalIdentity(input);
  const copySigOk = (e: Ev): boolean | undefined => {
    const s = e.h.signer;
    if (s.kind === 'root') return userIdOf(s.rootPub) === s.userId && verify(s.rootPub, e.id, e.sig);
    const d = ident.devices.get(s.deviceId);
    return d ? verify(d.signPub, e.id, e.sig) : undefined;
  };
  const byId = new Map<Hash, Ev>();
  for (const e of input) {
    const old = byId.get(e.id);
    byId.set(e.id, old === undefined ? cleanCopy(e) : mergeCopies(old, e, copySigOk) ?? old);
  }
```
- **What:** Scarta all'ingresso ogni elemento non `shaped(e)` o con `e.id !== eventIdOf(e.h)` (`L226`, introdotto in PR #10 per A-4.1.7 / R-03), calcola `ident` su `input`, e unisce le copie con `id` coincidente in `byId`.
- **Why here:** Garantisce che una copia con `id` falsificato non entri mai in `byId`, non occupi il posto di un evento mancante e non alteri il risultato al variare dell'ordine di arrivo (E2).
- **Assumes:** `shaped(e)` non controlla `typeof e.sig === 'string'` né `typeof e.erasable === 'string' | undefined`; se `e.erasable` non è `string` (ma diverso da `undefined`), `cleanCopy` calcola `H('erasable', e.erasable)` tramite coercizione a stringa in `Array.prototype.join`.
- **Establishes:** Ogni `e` in `byId` soddisfa `shaped(e) && e.id === eventIdOf(e.h)` e ha parte cancellabile verificata contro `erasableHash`.
- **Depended on by:** Tutta la funzione `evaluate` (`L250-L1052`).

```typescript
// L281-L299
  const cgOk = (() => {
    if (!cg || !wellFormed(cg.h)) return false;
    const s = sigOk(cg);
    if (s !== true) return false;
    const h = cg.h;
    if (h.auth !== null || h.deps.length || h.refs.length || h.prev !== undefined || h.seq !== undefined) return false;
    if (h.signer.kind === 'device' && ident.devices.get(h.signer.deviceId)!.role !== 'principal') return false;
    const p = h.payload;
    const strList = (x: unknown) => Array.isArray(x) && x.every(isStr) && new Set(x).size === x.length;
    if (h.v !== 1 || h.schemaVersion !== 1 || h.domain !== undefined) return false;
    if (p === null || typeof p !== 'object' || !isName(p.memberId) || !strList(p.relays) || p.relays.length < 1 || p.relays.length > 2 || (p.allowed !== undefined && !strList(p.allowed))) return false;
    return true;
  })();
  if (!cg || !cgOk) {
    for (const e of members) views.set(e.id, { id: e.id, status: 'pending', why: 'gruppo non ancora noto' });
    return empty();
  }
```
- **What:** Valida l'unico `CreateGroup` del gruppo (`cg`), controllando in PR #10 anche `h.v === 1 && h.schemaVersion === 1 && h.domain === undefined` (`L291`), `isName(p.memberId)`, `strList(p.relays)` di lunghezza 1–2 senza duplicati, ed eventuale `strList(p.allowed)` senza duplicati (`L293`, fix V7-05a / V7-13 / N-03 / A-4.1.3 / R-11).
- **Why here:** Se il `CreateGroup` manca, ha firma sconosciuta/invalida o ha una forma/versione non valida, `empty()` restituisce `exists: false` e imposta sia `knownGaps` sia `registryGaps` a `['gruppo non ancora noto']` (quando `members.length > 0`, `L267`).
- **Assumes:** `cgOk` verifica staticamente `h.v !== 1 || h.schemaVersion !== 1` anziché consultare `knownVersions` o `knownRegistry` (**established by: `nothing found`** se `opts` rimuovesse la versione 1 o `CreateGroup@1`); inoltre `strList` usa `isStr` (che ammette stringhe vuote `""` nei nomi dei relay e in `allowed`, a differenza di `isName` su `p.memberId`), e non vieta `h.erasableHash !== undefined` su `CreateGroup`.
- **Establishes:** Se `cgOk` è vero, `owner = userOf(cg)!` è definito e `cg` ha forma valida C0.

#### Blocco A2 — `entitled`, `thiefRegistry` e Filtro Livello 0 su `members` (`L305-L364`)

```typescript
// L313-L332
  const thiefRegistry = (e: Ev): boolean => {
    if (e.h.signer.kind !== 'device') return false;
    const dev = e.h.signer.deviceId;
    const d = ident.devices.get(dev);
    if (!d || !d.blocks.length) return false;
    const taken = members.some((x) => x.h.type === 'AcceptControl' && x.h.family === 'registry' && x.h.signer.kind === 'root' && x.h.signer.userId === owner && x.h.refs?.[0] === e.id);
    if (taken) return false;
    let inside: boolean | null = null;
    for (const b of d.blocks) {
      const f = b.h.payload?.frontiers?.[groupId];
      if (f === undefined) continue;
      let ok = false;
      let cur = typeof f === 'string' ? byId.get(f) : undefined;
      if (cur && cur !== cg && cur.h.signer?.kind === 'device' && cur.h.signer.deviceId === dev) {
        for (let n = 0; cur && n < 1_000_000; n++) { if (cur.id === e.id) { ok = true; break; } cur = typeof cur.h.prev === 'string' ? byId.get(cur.h.prev) : undefined; }
      }
      inside = inside === null ? ok : inside && ok;
    }
    return !inside;
  };
```
- **What:** Helper introdotto in PR #10 (review B7-01): stabilisce se un evento di registro di tipo sconosciuto firmato da un dispositivo principale del proprietario appartiene a un dispositivo bloccato, è privo di `AcceptControl` della radice ed è fuori dalle frontiere di blocco per `groupId`.
- **Why here:** Viene interrogato a `L360` (`if (h.family === 'registry' && !knownRegistry.has(tk(e)) && entitled(e) && !thiefRegistry(e))`) per evitare che un dispositivo principale rubato e poi bloccato metta l'intero gruppo in `toUpdate` (`'tipo di registro sconosciuto (E9)'`). Quando `thiefRegistry(e)` è vero, `e` prosegue a `L361` come `'evaluated'`, entra in `V` e al livello 2 (`L645`) riceve `registry: 'not-a-link', effect: false` senza impostare `toUpdate`.
- **Assumes (punti `nothing found`):**
  1. `taken` (`L318`) esamina tutto `members` cercando un `AcceptControl` con `signer.kind === 'root'`, `signer.userId === owner`, `refs?.[0] === e.id`, **senza** verificare `wellFormed(x.h)`, `rootAuthentic(x)` (firma valida della radice), `x.h.schemaVersion === 1`, `x.h.refs.length === 1`, `x.h.auth !== null` o completezza (`inV`), e senza verificare un eventuale `Annul` sullo stesso `e.id` (**established by: `nothing found`** a `L318`).
  2. La risalita di frontiera (`L324-L328`) legge `byId.get(f)` e percorre `prev` su `byId` (con limite `n < 1_000_000`) prima che `selfState` e `inV` siano completati (`L415`), quindi senza verificare che `f` e i nodi intermedi siano in `V` o abbiano `seq` coerenti (a differenza di `acceptedSet` a `L468-L474`).
- **Disaccordo / Differenza terminologica con `PROTOCOL.md`:** `PROTOCOL.md` §4 E9 (`L113`) descrive tale evento come "un anello senza azione: si valuta, si può citare e annullare, e non mette in pausa nessuno", mentre in `evaluate.ts:L492, L645` `!knownRegistry.has(tk(e))` implica `!isLinkType(e)` e quindi `registry: 'not-a-link'` (`effParent` a `L515` restituisce `null` per eventuali figli `auth` di `e` anziché attraversarlo come `'transparent'`, ma `e` resta valutato e citabile e diventa `'pending'` + `toUpdate` se un `AcceptControl` lo riprende).

```typescript
// L333-L363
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
    if (h.family === 'registry' && !knownRegistry.has(tk(e)) && entitled(e) && !thiefRegistry(e)) { toUpdate.add('group'); set('pending', 'tipo di registro sconosciuto (E9)'); continue; }
    set('evaluated');
  }
```
- **What:** Classifica ogni evento in `members` a livello 0 (`'discarded'`, `'pending'` o `'evaluated'`).
- **Why here:** `laterVersion` è spostato a `'pending'` prima di `sigOk` (`L340`); gli eventi di registro sconosciuti dell'owner non `thiefRegistry` vengono fermati a `L360`.
- **Assumes & Establishes:** Grazie a `shaped` in `L226`, `p.h.signer` (`L351`) e `a.h.family` (`L358`) non possono più lanciare `TypeError` anche se `p` o `a` in `byId` falliscono `wellFormed(p.h)`. Resta implicito che un `e` in `laterVersion` (`L340`) o `'AddDevice non posseduto'` (`L343`) o `'tipo di registro sconosciuto'` (`L360`) termina con `selfState === 'pending'` (non `'evaluated'`).

#### Blocco B1 — Propagazione `discarded`, `complete`, `V`, `registryGaps` e `past` (`L366-L454`)

```typescript
// L373-L391
  // chi cita un evento posseduto e scartato si scarta a sua volta (E6: si citano solo eventi valutati). Altrimenti
  // resterebbe "in attesa" per sempre, e una lacuna che non si chiude mai ferma la firma degli anelli (red team R-05).
  {
    const citers = new Map<Hash, Hash[]>();
    for (const e of members) if (selfState.get(e.id) === 'evaluated') for (const c of cites(e)) {
      if (!citers.has(c)) citers.set(c, []);
      citers.get(c)!.push(e.id);
    }
    const work = members.filter((e) => selfState.get(e.id) === 'discarded').map((e) => e.id);
    while (work.length) {
      const d = work.pop()!;
      for (const x of citers.get(d) ?? []) {
        if (selfState.get(x) !== 'evaluated') continue;
        selfState.set(x, 'discarded');
        views.set(x, { id: x, status: 'discarded', why: 'cita un evento scartato (E6)' });
        work.push(x);
      }
    }
  }
```
- **What:** Propaga in chiusura transitiva inversa lo stato `'discarded'` a qualsiasi evento in `members` avente `selfState === 'evaluated'` che citi (in `prev`, `auth`, `deps` o `refs`) un evento posseduto e già scartato.
- **Why here:** Impedisce che eventi che citano un evento scartato restino per sempre `'pending'` in `complete()` e contaminino `knownGaps` / `registryGaps` (red team R-05).
- **Assumes & Establishes:** Poiché costruisce `citers` solo sugli eventi con `selfState === 'evaluated'` (`L377`), eventuali eventi già messi in `'pending'` dal livello 0 (`laterVersion`, `'AddDevice non posseduto'`, `'tipo di registro sconosciuto'`) non vengono marcati `'discarded'` se citano un evento scartato. Inoltre, se un evento in `laterVersion` risulterà `'discarded'` solo al livello 2 (`L656`, `'versione intestazione non ammessa'`), un evento `evaluated` che lo cita resta in `views` come `'pending'` (`'mancano dati'`, `L419`) perché questa propagazione è già terminata.

```typescript
// L416-L425
  const V: Ev[] = [];
  for (const e of [cg, ...members]) {
    if (complete(e.id)) V.push(e);
    else if (selfState.get(e.id) === 'evaluated') {
      views.set(e.id, { id: e.id, status: 'pending', why: 'mancano dati' });
      knownGaps.add('eventi in attesa');
      if (e.h.family === 'registry' || (e.h.auth && !complete(e.h.auth))) registryGaps.add('anelli del registro in attesa');
    }
  }
```
- **What:** Costruisce l'insieme `V` degli eventi completi (iterativamente senza ricorsione, `L395-L414`) e distingue in `registryGaps` (`L423`, introdotto in PR #10 per V7-01 / R-05) le sole lacune che possono nascondere decisioni del registro.
- **Why here:** Un evento `members` che cita un hash inesistente in `deps` o `refs` aggiunge `'eventi in attesa'` a `knownGaps`, ma aggiunge `'anelli del registro in attesa'` a `registryGaps` solo se è esso stesso un evento `registry` oppure se ciò che manca risiede sotto `e.h.auth`.
- **Assumes:** Poiché `else if` filtra `selfState.get(e.id) === 'evaluated'` (`L419`), un evento `registry` rimasto `pending` al livello 0 (ad es. per `AddDevice` mancante a `L343`) senza altri eventi `'evaluated'` che lo citino non popola `registryGaps` (**established by: `nothing found`** per la segnalazione in `registryGaps` di un evento di registro solitario privo di `AddDevice`).

#### Blocco B2 — Frontiere di Blocco `acceptedSet` e `blockedOut` (`L456-L489`)

```typescript
// L463-L479
    for (const b of d.blocks) {
      const f = b.h.payload?.frontiers?.[groupId];
      if (f === undefined) continue;
      const s = new Set<Hash>();
      const fe = byId.get(f);
      if (!fe || !inV.has(f)) {
        knownGaps.add('frontiera di blocco mancante');
        if (d.userId === owner) registryGaps.add('frontiera di blocco mancante'); // solo i telefoni del proprietario firmano anelli
      }
      else if (fe !== cg && deviceOf(fe) === dev) {
        let cur: Ev | undefined = fe;
        while (cur) { s.add(cur.id); cur = cur.h.prev ? byId.get(cur.h.prev) : undefined; }
      }
      result = result === null ? s : new Set([...(result as Set<Hash>)].filter((x) => s.has(x)));
    }
```
- **What:** Calcola per intersezione l'insieme accettato lungo `prev` delle frontiere dei blocchi che menzionano `groupId`; se manca `fe` o `!inV.has(f)`, popola `knownGaps` e — se `d.userId === owner` — anche `registryGaps` (`L470`, aggiunto in PR #10).
- **Why here:** Impedisce che una frontiera inesistente apposta sul blocco del telefono di un membro qualunque generi una lacuna del registro (V7-01 / N-05 / R-05), riservando il blocco delle firme del registro alle sole frontiere mancanti dei dispositivi del proprietario.
- **Assumes:** `d.userId === owner` verifica la proprietà sul dispositivo senza filtrare per `d.role === 'principal'` (in linea con `PROTOCOL.md` §6 C3: "di un dispositivo del proprietario"); inoltre, a `L681-L685`, `acceptedSet` viene invocato proattivamente per ogni dispositivo bloccato degli utenti in `concerned` (`intervals` + `owner`).

#### Blocco C — Livello 2: Registro di Controllo Lineare (`L491-L657`)

```typescript
// L605-L640
      if (l === cg) {
        seats.set(String(p.memberId), { memberId: String(p.memberId), holder: owner, createdWithoutUser: false, firstAssign: cg.id });
        relays = Array.isArray(p.relays) ? p.relays.slice(0, 2) : [];
        for (const t of p.allowed ?? DEFAULT_ALLOWED) allowed.add(t);
        open(owner, String(p.memberId), 0);
        eff = true;
      } else if (l.h.type === 'AddMember' && isName(p.memberId) && (p.userId === undefined || p.userId === null || isName(p.userId))) {
        ...
      } else if (l.h.type === 'RemoveMember' && typeof p.memberId === 'string') {
        ...
      } else if (l.h.type === 'Rebind' && isName(p.memberId) && isName(p.userId)) {
        ...
      } else if (l.h.type === 'SetRelays' && Array.isArray(p.relays) && p.relays.every(isStr) && new Set(p.relays).size === p.relays.length) {
        const nw: string[] = p.relays;
        const shares = nw.some((r) => relays.includes(r));
        const removes = relays.some((r) => !nw.includes(r));
        if (nw.length >= 1 && nw.length <= 2 && shares && (!removes || l.h.signer.kind === 'root')) { relays = nw.slice(); eff = true; }
      } else if (l.h.type === 'SetAllowedTypes' && Array.isArray(p.add) && p.add.every(isStr)) {
        for (const t of p.add) allowed.add(t);
        eff = true;
      }
```
- **What:** Linearizza gli anelli con azione (`hasAction`, `effParent`, `path` in `L506-L548`) e ne accumula gli effetti su `seats`, `relays`, `allowed`, `intervals` e `states`. In PR #10 sono stati stretti i controlli di payload: `isName` (stringa non vuota) su `AddMember` (`L612`) e `Rebind` (`L622`), `every(isStr)` + unicità su `SetRelays` (`L628`) e `every(isStr)` su `SetAllowedTypes` (`L633`).
- **Why here:** Assicura che anelli di registro firmati con `memberId` / `userId` vuoti (`""`) o con array di relay/tipi malformati (`[123]`, duplicati) risultino `eff = false` (`'senza effetto'`, C1/C6/C8).
- **Assumes:** `SetRelays` e `SetAllowedTypes` usano `isStr` (consentendo `""`), e `SetAllowedTypes` accetta duplicati in `p.add` (idempotenti in `Set`). `RemoveMember` usa `typeof p.memberId === 'string'` (`L618`, ma nessun posto `""` esiste in `seats`). A `L653-L657`, gli eventi in `laterVersion` sono marcati `'pending'` (`toUpdate.add('group')`) se `allowed.has('v:' + e.h.v)` oppure `'discarded'`.

#### Blocco D — Livello 3 (`Leave`) e Livello 4 (`K1–K4`, `roleSeat`, `seatsCheck`, `forked`, `L659-L808`)

```typescript
// L664-L676
  for (const e of memberEvents) {
    if (e.h.type !== 'Leave' || e.h.domain !== 'service') continue;
    const u = userOf(e)!;
    const known = knownMember.has(tk(e));
    const could = e.h.signer.kind === 'device' && u !== owner && !blockedOut(e) ? intervalAt(u, anchorOf(e)) : undefined;
    if (!known && allowed.has(tk(e)) && could) toUpdate.add('group');
    const iv = known ? could : undefined;
    if (iv) { iv.closures.push(e.id); leaveEffective.add(e.id); }
    views.set(e.id, { id: e.id, status: 'evaluated', user: u, leaveEffective: !!iv });
  }
```
- **What:** Valuta `Leave` (M2), separando `could` (condizione strutturale di uscita effettiva: dispositivo non bloccato fuori frontiera, `u !== owner`, e intervallo aperto al proprio `anchorOf(e)`) da `known` (`knownMember.has(tk(e))`).
- **Why here:** Modificato in PR #10 (V7-05c / R-07): un `Leave` con `schemaVersion` sconosciuto e ammesso mette il gruppo in `toUpdate` **solo** se `could` è definito, impedendo a estranei, ex membri, proprietario o dispositivi bloccati di mettere in pausa i client vecchi con un `Leave@2`.
- **Assumes & Establishes:** Nel livello 4 (`L690-L797`), ogni `e` in `K` riceve `base` (solo intestazione, K1), `raw` (`'a' | 'b' | 'c'`, K2), eventuali rilasci da testimoni (`clean`, aventi `raw.get(w.id)!.size === 0`, `L729-L740`) e rilasci al punto fisso da `accepts` (`L742-L770`). `roleSeat(e)` (`L780`) restituisce `null` se `hadBC(e)` o `e.h.signer.kind !== 'device'`. `seatsCheck(e, ids)` (`L789-L797`) confronta `payload.seen` contro i titolari in `states[anchorOf(e)]`. `forked` (`L799-L808`) ignora gli eventi con `blockedOut(e) === true` (I7).

#### Blocco E1 — Dominio: Versioni, Spese e Chat (`L811-L940`)

```typescript
// L837-L873
  const buildObjects = (types: string[], domain: string, schema: (e: Ev) => string | undefined, authorOnly: boolean) => {
    const evs = K.filter((e) => e.h.domain === domain && types.includes(e.h.type));
    const isV = new Set(evs.map((e) => e.id));
    const info = new Map<Hash, { root: Hash | null; excl?: string }>();
    const calc = (start: Ev): { root: Hash | null; excl?: string } => {
      const stack: Ev[] = [start];
      while (stack.length) {
        const x = stack[stack.length - 1];
        if (info.has(x.id)) { stack.pop(); continue; }
        const todo = x.h.type === types[0] ? [] : x.h.refs.filter((r) => isV.has(r) && !info.has(r));
        if (todo.length) { for (const r of todo) stack.push(byId.get(r)!); continue; }
        calc1(x); stack.pop();
      }
      return info.get(start.id)!;
    };
    const calc1 = (e: Ev): { root: Hash | null; excl?: string } => {
      let res: { root: Hash | null; excl?: string };
      const b = base.get(e.id)!;
      const own = !b.ok ? 'non valida: ' + b.why : b.opaque ? 'opaca' : schema(e);
      if (e.h.type === types[0]) res = { root: e.id, excl: own ?? (e.h.refs.length ? 'una creazione non ha madri' : inQ(e.id) ? 'in sospeso' : undefined) };
      else {
        const ms = e.h.refs.map((r) => (isV.has(r) ? info.get(r)! : null));
        const roots = new Set(ms.map((x) => x?.root ?? null));
        const root = roots.size === 1 ? [...roots][0] : null;
        let excl = own;
        if (!excl && (!ms.length || ms.some((x) => x === null))) excl = 'nessuna madre valida';
        if (!excl && root === null) excl = 'madri di oggetti diversi';
        if (!excl && ms.some((x) => x!.excl)) excl = 'orfana: madre esclusa';
        if (!excl && authorOnly && base.get(root!)!.user !== b.user) excl = "non firmata dall'autore";
        if (!excl && inQ(e.id)) excl = 'in sospeso';
        res = { root, excl };
      }
      info.set(e.id, res);
      return res;
    };
```
- **What:** Calcola in modo iterativo (`calc`, audit A-2.5E / V7-14) l'appartenenza all'oggetto e il motivo di esclusione di ogni versione, valutando in `calc1` tutti i controlli permanenti (`!b.ok`, `b.opaque`, `schema(e)`, madri, `authorOnly`) **prima** di `inQ(e.id)` (`'in sospeso'`, red team R-01).
- **Why here:** Evita overflow dello stack su catene di migliaia di modifiche e impedisce che un evento permanentemente non valido/non applicabile appaia rilasciabile come `'in sospeso'` e si sblocchi dopo un `Accept` (o renda `'in sospeso'` anziché permanente una versione orfana/non autorizzata).
- **Assumes:** `calc` termina senza cicli perché `evs ⊆ V` e `complete()` (`L408`) esclude ogni ciclo su `refs`. `expenseSchema` (`L817`) restituisce subito `undefined` per `ExpenseDeleted`, senza richiedere che `payload` sia vuoto (a differenza di `REGOLE_CONSOLIDATE.md` che qualifica `ExpenseDeleted` come vuoto). `parseAmount` (`L811-L814`) richiede stringhe decimali canoniche non negative (`bigint`), rifiutando JS `number`.
- **Establishes:** Ogni versione permanente difettosa mantiene motivo permanente in `o.excl` indipendentemente dai rilasci di quarantena; `resolve` (`L883-L913`) calcola le teste e la versione comune senza ricorsione.

#### Blocco E2 — Dominio: Pagamenti Logici, `absent`, `refsOk`, `heldBy` e Saldi (`L942-L1053`)

```typescript
// L950-L1005
    if (!b.ok) ex = 'non valida: ' + b.why;
    else if (b.opaque) ex = 'opaca';
    else if (amt === null || amt <= 0n || amt > MAX_AMOUNT || !isCurrency(p.currency) || typeof p.from !== 'string' || typeof p.to !== 'string') ex = 'schema';
    else if (p.from === p.to) ex = 'da e a coincidono';
    else if (r.h.refs.length) ex = 'una registrazione non ha bersagli';
    else ex = seatsCheck(r, [p.from, p.to]) ?? (inQ(r.id) ? 'in sospeso' : undefined);
    regExcl.set(r.id, ex);
  ...
  for (const e of K) {
    if (e.h.domain !== 'expenses' || !usable(e)) continue;
    if (e.h.type !== 'PaymentConfirmed' && e.h.type !== 'PaymentVoided') continue;
    const t = e.h.refs[0];
    const sa = e.h.payload?.sameAs;
    const refsOk = e.h.type === 'PaymentVoided' ? e.h.refs.length === 1 : e.h.refs.length === 1 || (e.h.refs.length === 2 && e.h.refs[1] === sa);
    if (!t || !refsOk || !regIds.has(t) || absent(t)) continue;
    const R = byId.get(t)!;
    const rp = R.h.payload ?? {};
    if (!seatExists(rp.from) || !seatExists(rp.to)) continue;
    const seat = roleSeat(e);
    const ue = base.get(e.id)!.user;
    const heldBy = (m: string) => Array.isArray(rp.seen) && rp.seen.some((x: unknown) => Array.isArray(x) && x[0] === m && (x[1] === ue || x[1] === null));
    if (e.h.type === 'PaymentConfirmed') {
      if (seat === null || seat !== rp.to || !heldBy(rp.to)) continue;
      confirmedRegs.add(t);
      const q = e.h.payload?.sameAs;
      if (typeof q === 'string' && e.h.refs.includes(q) && regIds.has(q) && !absent(q) && q !== t && sameFields(R, byId.get(q)!)) {
        const a = find(t), b = find(q);
        if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
      }
    } else {
      const party = seat !== null && ((seat === rp.from && heldBy(rp.from)) || (seat === rp.to && heldBy(rp.to)));
      const special = seat !== null && (neverHeldRule(rp.from, e) || neverHeldRule(rp.to, e));
      if (party || special) voided.add(t);
    }
  }
```
- **What:** Posticipa `inQ(r.id)` dopo `seatsCheck` (`L956`, R-01); impone `refsOk` su conferme e annullamenti (`L982`, N-04); e verifica con `heldBy(m)` (`L992`, R-02) che chi conferma (`rp.to`) o annulla (`rp.from` / `rp.to`) coincida con l'utente indicato in `R.h.payload.seen` per quel posto (o che il posto fosse `null`, cioè vuoto al punto di `R`), salvo la regola speciale `neverHeldRule` (`L1003`).
- **Why here:** Impedisce che un utente subentrato su un posto tramite `Rebind` confermi o annulli pagamenti appartenenti al precedente titolare di quel posto (R-02), e impedisce che registrazioni permanentemente invalide risultino `'in sospeso'` (R-01) o che conferme/annullamenti portino riferimenti estranei in `refs` (N-04).
- **Assumes & Disallineamenti con `PROTOCOL.md`:**
  - `PROTOCOL.md` §9.2 (`L303`) stabilisce che una conferma cita la registrazione più `stessoDi` come secondo e ultimo elemento se c'è, e che altri riferimenti la escludono; in `L982` (`refs.length === 1`) una `PaymentConfirmed` con `payload.sameAs` definito ma `refs.length === 1` (che omette `sameAs` da `refs`) resta comunque valida per la sola conferma di `t` mentre `L997` ignora `sameAs` (coerente con E5). Inoltre, `PaymentConfirmed` / `PaymentVoided` scartate a `L983, L994, L1004` non hanno un campo di stato/motivo su `EventView`.
  - A `L1015`, `(liveRegs[0] ?? rs[0]).h.payload` è deterministico anche quando `liveRegs` è vuoto e `rs.length > 1`, perché `sameFields` (`L961`) impone `from`, `to`, `amount`, `currency` e `seen` identici in tutte le unioni di `parent`.
  - A `L1030-L1034`, `balOut` usa `Object.create(null)` per proteggere da chiavi come `'__proto__'` o `'constructor'` (T80).
  - A `L1042-L1051`, `canonical()` serializza `knownGaps` ma non `registryGaps` (comunque funzione deterministica dell'insieme di eventi).

**Cross-Function Dependencies:**
- **Callees:** `shaped`, `wellFormed`, `rootAuthentic`, `evalIdentity` (`evaluate.ts`); `eventIdOf`, `groupIdOf`, `userIdOf`, `verify` (`crypto.ts`); `cleanCopy`, `mergeCopies` (`copies.ts`); `canon` (`hash.ts`).
- **Callers:** `Replica.state` (`world.ts:L40`), `checkStory` (`invariants.ts:L108, L111, L140, L152`).
- **Shared state:** `experiments.c3` (modulo), `secrets` (`crypto.ts`).
- **Open Questions:**
  - `unclear; need to inspect` se un evento `AcceptControl` non autentico o incompleto possa interferire con `thiefRegistry` tramite `members.some(...)` a `evaluate.ts:L318`, facendo segnalare `toUpdate.add('group')` su un anello sconosciuto di un dispositivo bloccato.
  - `unclear; need to inspect` l'effetto combinato di `laterVersion` (`L340, L653-L657`) e della propagazione `discarded` (`L373-L391`) quando un evento `'evaluated'` cita un evento la cui versione d'intestazione risulta poi non ammessa a `L656`.

---

## Parte 3 — Analisi Micro dei Moduli di Trasporto, Keystore, Riporto e Simulazione (PR #10)

### 3.1. `Replica`, `User`, `Device`, `World` in `/agent/repos/SaggiaDivisione/simulator/src/sim/world.ts` (L10-L219)

**Purpose:** Modella lo store locale di una replica (`Replica`), le chiavi radice di un utente (`User`), la firma e concatenazione degli eventi di un dispositivo (`Device`) e la sincronizzazione in-memory (`World`).

**Block-by-Block:**

```typescript
// L10-L42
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
      if (!shaped(e)) continue;
      const kept = this.store.get(e.id);
      const m = mergeCopies(kept, e, this.sigOk);
      if (m !== null) { this.store.set(e.id, m); continue; }
      this.undecided.push(e);
      const c = cleanCopy(e);
      if (kept && kept.erasable === undefined && c.erasable !== undefined) this.store.set(e.id, { ...kept, erasable: c.erasable });
    }
    if (this.undecided.length) {
      const wait = this.undecided; this.undecided = [];
      for (const u of wait) { const m = mergeCopies(this.store.get(u.id), u, this.sigOk); if (m === null) this.undecided.push(u); else this.store.set(u.id, m); }
    }
  }
  state(groupId: string, opts?: EvalOptions): GroupState {
    return evaluate(this.undecided.length ? [...this.store.values(), ...this.undecided] : this.store.values(), groupId, opts);
  }
}
```
- **What:** `Replica.add` (`L22-L38`, aggiornato in PR #10 per V7-02 / N-01) scarta input non `shaped(e)` (`L24`), fonde le copie tramite `mergeCopies`, se `m === null` (manca `AddDevice`) fonde comunque subito `c.erasable` verificato in `this.store.get(e.id)` (`L30-L31`), e al termine di `add` ritenta la fusione di tutti gli elementi in `this.undecided` (`L34-L37`).
- **Why here:** Risolve le due asimmetrie segnalate in PR #9: un `erasable` valido arrivato su copia ambigua è subito disponibile ai lettori di `store`, e l'arrivo successivo dell'`AddDevice` promuove la copia valida da `undecided` in `this.store`.
- **Assumes:**
  - `Replica.sigOk` (`L14-L20`) per estrarre `pub` controlla `d && d.id === eventIdOf(d.h)` senza verificare `rootAuthentic(d)` o `d.h.type === 'AddDevice'`; l'autenticità della chiave è comunque verificata in `evaluate` (`L227-L234`).
  - `Replica.add` non filtra `e.id === eventIdOf(e.h)` prima di inserire il *primo* esemplare in `this.store` (`mergeCopies(undefined, e)` restituisce `cleanCopy(e)`). Se arriva prima un oggetto con `e.id !== eventIdOf(e.h)`, resta in `this.store` finché non arriva una copia autentica (`mergeCopies` a `copies.ts:L24-L26` la sostituisce), mentre `evaluate` (`L226`) lo esclude in ogni caso.
  - Se `this.d.store` riceve un evento firmato da un dispositivo senza `AddDevice`, poi un `AddDevice` arriva prima di ulteriori chiamate, il ciclo `L34-L37` riconcilia `undecided` alla fine della stessa o successiva chiamata `add`; eventuali copie di un evento di *altro* gruppo o non valutate non sono toccate finché `add` non viene invocato di nuovo.
- **Establishes:** Allineamento tra `this.store` e `this.undecided` dopo la ricezione dell'`AddDevice`, e disponibilità immediata del testo cancellabile autentico in `store`.

```typescript
// L97-L110 (User.rootSign) & L131-L153 (Device.sign)
  if (o.deps === undefined && st.heads.length > 16 && on instanceof Device && on.user === this) { on.join(groupId); st = on.state(groupId); }
```
- **What:** `User.rootSign` (`L97-L110`) e `Device.sign` (`L131-L153`) generano eventi `Join` concatenati quando le teste superano 16 (`L101` e `L140-L144`), calcolando `seen` e `expect` (`L163-L171`) al punto di aggancio `o?.auth ?? st.path[st.path.length - 1] ?? null`.
- **Assumes:** `on` è un `Device` di `this` ed è membro valido del gruppo perché i suoi `Join` entrino in `st.heads`; se così non fosse, `L104` tronca comunque `st.heads.slice(0, 16)`.

---

### 3.2. `VirtualRelay` in `/agent/repos/SaggiaDivisione/simulator/src/sim/relay.ts` (L42-L464)

**Purpose:** Simula il relay store-and-forward non fidato sul dominio (§10, regole S0–S9), aggiornato in PR #10 con memoria storica dei membri per gruppo (`everListed`), verifica `access === 'active'` in `publishList2` e `putManifest`, ripristino completo dei contatori `idTimes` sui fallimenti atomici, scadenza delle buste nelle caselle (`mailboxes`/`mailboxUsed`), `noErasableFrom` nei checkpoint e turni per casella (`turns`) in `reserve`.

**Inputs & Assumptions:**
- Tutti i metodi pubblici ricevono dati da client/avversari sulla rete (`untrusted`), inclusi `batch` in `depositIdentity`, `chain` in `publishList` / `requestEntry`, `Checkpoint`, `AccessList`, `Envelope`, `Invite`, `Manifest`.

**Block-by-Block:**

#### S0 — `wasListed`, `knowsUser`, `depositIdentity` e `readIdentity` (`L115-L178`)
```typescript
// L121-L164
  private wasListed(u: string): boolean { return [...this.s.everListed.values()].some((x) => x.has(u)); }
  private knowsUser(u: string): boolean { return this.open || [...this.s.lists.values()].some((l) => l.users.includes(u)) || this.wasListed(u) || (this.s.waitingChains.get(u) ?? -1) >= this.clock.now; }

  depositIdentity(e: Ev, creating = false, batch: Ev[] = []): Ok | Refusal {
    if (!shaped(e) || !wellFormed(e.h)) return no('evento scritto male');
    const s = e.h.signer;
    if (e.h.family !== 'identity' || s.kind !== 'root' || userIdOf(s.rootPub) !== s.userId || e.h.groupId !== s.userId || !verify(s.rootPub, e.id, e.sig)) return no('non verifica sotto la radice di quell\'utente');
    if (e.id !== eventIdOf(e.h)) return no('identificativo che non corrisponde al contenuto');
    if (!creating && !this.knowsUser(s.userId)) return no('utente sconosciuto a questo relay');
    const chain = this.s.identity.get(s.userId) ?? new Map<Hash, Ev>();
    if (chain.has(e.id) || this.hiddenIdentity.has(e.id)) return { ok: true };
    const since = this.clock.now - 30 * DAY;
    if (e.h.type !== 'AddDevice' && e.h.type !== 'BlockDevice') return no('tipo d\'identità sconosciuto a questo relay');
    const now = evalIdentity([...chain.values()]);
    const blocked = (dev?: Hash) => !!dev && (now.devices.get(dev)?.blocks.length ?? 0) > 0;
    if (e.h.type === 'AddDevice') {
      if (!evalIdentity([e]).devices.has(e.id)) return no('AddDevice non valido');
      const after = evalIdentity([...chain.values(), e]);
      if (!after.devices.get(e.id)!.blocks.length) {
        if (this.s.idTimes.filter((t) => t.user === s.userId && t.kind === 'add' && t.at > since && !blocked(t.target)).length >= LIMITS.addDevicePer30d) return no('troppi AddDevice in 30 giorni');
        this.s.idTimes.push({ user: s.userId, kind: 'add', target: e.id, at: this.clock.now });
      }
    } else {
      const target = e.h.refs[0];
      const add = chain.get(target) ?? batch.find((x) => x.id === target);
      if (!add || !evalIdentity([add, e]).devices.get(target)?.blocks.length) return no('blocco di un dispositivo sconosciuto');
      if (blocked(target) || [...chain.values()].some((x) => x.h.type === 'BlockDevice' && x.h.refs[0] === target)) {
        if (this.s.idTimes.filter((t) => t.kind === 'block+' && t.target === target && t.at > since).length >= LIMITS.extraBlocksPer30d) return no('troppi blocchi ulteriori in 30 giorni');
        this.s.idTimes.push({ user: s.userId, kind: 'block+', target, at: this.clock.now });
      }
    }
    chain.set(e.id, e);
    this.s.identity.set(s.userId, chain);
    return { ok: true };
  }
```
- **What:** Controlla `shaped(e) && wellFormed(e.h)` (`L129`), firma radice e `eventIdOf`, conoscenza dell'utente (incluso `wasListed`, V7-08 / R-15), e ammette solo `'AddDevice' | 'BlockDevice'` validati tramite `evalIdentity` (`L142, L145, L153`). Per `BlockDevice`, accetta anche un `AddDevice` presente in `batch` nello stesso deposito (`L152`), così i blocchi possono essere depositati per primi evitando che gli `AddDevice` di dispositivi bloccati consumino quota `addDevicePer30d`.
- **Why here:** Risolve le lacune di PR #9: un ex membro rimosso mantiene il diritto di depositare un blocco tardivo (`wasListed` e `readIdentity.exMate` a `L171-L172`); qualsiasi `BlockDevice` / `AddDevice` malformato o con `schemaVersion !== 1` è rifiutato da `evalIdentity` prima di entrare in `chain` (`L142, L153`), chiudendo anche il bypass sul rate-limit di `chain`.
- **Assumes:**
  - `batch.find((x) => x.id === target)` (`L152`) sceglie il primo elemento in `batch` con `x.id === target` senza filtrare preventivamente per `shaped(x) && x.id === eventIdOf(x.h)`.
  - I chiamanti `publishList` (`L221`) e `requestEntry` (`L404`) accedono a `e.h.signer` sugli elementi di `chain` prima che `depositIdentity` verifichi `shaped(e)` (**established by: `nothing found`** per la validazione `shaped(e)` sui singoli elementi di `chain` in `publishList` e `requestEntry` prima del loop).
  - `readIdentity` (`L166-L173`) consente ai membri correnti di leggere la catena di qualunque `exMate` (`everListed.get(l.groupId)?.has(user)`), non solo di chi è stato bloccato.

#### S1 — `publishList`, `publishList2` e `expire` (`L209-L269`)
```typescript
// L217-L251
    if (!cur && !this.knowsUser(card.creator)) {
      const before = this.s.identity.get(card.creator);
      const keep = before ? new Map(before) : undefined;
      const times = this.s.idTimes.length;
      const order = [...chain].sort((a, b) => Number(b.h.type === 'BlockDevice') - Number(a.h.type === 'BlockDevice'));
      for (const e of order) if (e.h.signer.kind === 'root' && e.h.signer.userId === card.creator) this.depositIdentity(e, true, chain);
      const r = this.publishList2(l, cur, card);
      if (!r.ok) { if (keep) this.s.identity.set(card.creator, keep); else this.s.identity.delete(card.creator); this.s.idTimes.length = times; }
      return r;
    }
    ...
    // publishList2 L235-L237:
      const d = id.devices.get(l.signer.deviceId);
      if (!d || d.userId !== card.creator || d.role !== 'principal' || id.access(l.signer.deviceId) !== 'active' || !verify(d.signPub, msg, l.sig)) return no(...);
    ...
    // L248-L250:
    const ever = this.s.everListed.get(l.groupId) ?? new Set<string>();
    for (const u of l.users) ever.add(u);
    this.s.everListed.set(l.groupId, ever);
```
- **What & Why:** Salva e ripristina `this.s.idTimes.length = times` in caso di fallimento (`L219, L223`, audit A-3.2), ordina `BlockDevice` prima di `AddDevice` passando `chain` come `batch`, impone `id.access(...) === 'active'` in `publishList2` (`L236`), e aggiorna `everListed` (`L248-L250`). Analogamente `putManifest` (`L432`) impone `id.access(m.device) === 'active'`.
- **`expire` (`L256-L269`):** Fa scadere anche le buste in `mailboxes` liberando `mailboxUsed` (`L261-L265`, V7-10b) ed evita di eliminare `waitingChains`/`identity` finché `this.wasListed(u)` è vero (`L268`).

#### S7 / S8 — `reserve`, `postMailbox`, `takeMailbox` e `requestEntry` (`L324-L423`)
```typescript
// L330-L360
    const cur = this.s.reservations.get(target);
    const turn = this.s.turns.get(target);
    const othersWaiting = !!turn && Object.entries(turn.wanted).some(([u, t]) => u !== me && this.clock.now - t < 2 * LIMITS.reservationIdle);
    if (cur && cur.user !== me) {
      if (this.clock.now - cur.last >= LIMITS.reservationIdle) this.s.lapsed.add(`${cur.user}|${target}|${cur.counter}`);
      else if (this.clock.now - cur.at < LIMITS.reservationWait) {
        if (turn) turn.wanted[me] = this.clock.now;
        return { ok: false, why: 'sta già rispondendo un altro', waitMs: Math.min(cur.at + LIMITS.reservationWait, cur.last + LIMITS.reservationIdle) - this.clock.now };
      }
    }
    if (cur && cur.user === me) {
      const idle = this.clock.now - cur.last >= LIMITS.reservationIdle;
      if (idle) { this.s.lapsed.add(`${me}|${target}|${cur.counter}`); this.s.reservations.delete(target); if (cur.counter === counter) return no('prenotazione decaduta: non si può ripetere per lo stesso contatore'); }
      else if (this.clock.now - cur.at >= LIMITS.reservationWait && othersWaiting) { this.s.reservations.delete(target); return no('turno finito: ora tocca a un altro'); }
      else {
        if (this.clock.now - cur.at >= LIMITS.reservationWait) cur.at = this.clock.now;
        if (counter > cur.counter) cur.counter = counter;
        cur.last = this.clock.now;
        return { ok: true };
      }
    }
    if (this.s.lapsed.has(key)) return no('prenotazione decaduta: non si può ripetere per lo stesso contatore');
    if (turn && turn.last === me && othersWaiting) return no('turno finito: ora tocca a un altro');
    this.s.turns.set(target, { last: me, wanted: {} });
    this.s.reservations.set(target, { user: me, counter, at: this.clock.now, last: this.clock.now });
    return { ok: true };
```
- **What:** Gestisce il turno per casella `turns` (V7-07 / R-14 / commit `62394ea`): un risponditore che ha appena consumato il turno (`turn.last === me`) non può rinnovarlo se `othersWaiting` (almeno un altro utente ha tentato entro gli ultimi `2 * reservationIdle = 120s`, `L336`).
- **Assumes:**
  - `reserve` non chiama `this.expire()` e legge `before`/`cur` su `reservations` e `turns`.
  - Se `cur.user === me` è `idle` (`>= 60s`) ma `counter > cur.counter` (`L346`) e nessuno attende (`!othersWaiting`), `cur` viene cancellato e poi a `L357-L359` il nuovo contatore ottiene la prenotazione (se invece `othersWaiting` è vero e `turn.last === me`, `L356` blocca).
  - Se `cur.user !== me` è `idle` (`L338`) ma `me` è poi respinto a `L355` o `L356`, `cur` scaduto rimane in `this.s.reservations` senza essere eliminato fino al subentro di un altro risponditore.
  - `postMailbox` (`L364`) e `takeMailbox` (`L382`) chiamano entrambe `this.expire()`, garantendo che le buste scadute liberino `mailboxUsed` prima del controllo quota (`L370`).
  - `requestEntry` (`L413-L415`) ripristina anche `idTimes.length = times` in `undo` ed esegue il deposito ordinando `BlockDevice` prima con `batch = chain`.

---

### 3.3. `Phone`, `identityUsers`, `checkpointBody`, `causalOrder`, `covers`, `recoverWithWords` in `/agent/repos/SaggiaDivisione/simulator/src/sim/client.ts` (L28-L631)

**Purpose:** Logica client onesta lato rete (§10, §12, §13). In PR #10 introduce `identityUsers`, `noErasableFrom` in `checkpointBody`/`covers`, `causalOrder` in `help`, guardia `shaped` in `incoming`, riapertura outbox su cambio membri in `pull` (`membersSeen`), passaggio a `st.registryGaps` in `checkList`, verifica firma invito in `followInvite`, codice breve a 40 bit `codeOf`, e deposito `BlockDevice`-first con `batch` in `syncIdentity`/`writeManifest`.

**Block-by-Block:**

#### `identityUsers`, `checkpointBody`, `causalOrder` e `covers` (`L43-L132`)
```typescript
// L43-L45
export function identityUsers(st: GroupState): string[] {
  return [...new Set<string>([st.owner!, ...st.intervals.map((i) => i.user), ...[...st.seats.values()].map((s) => s.holder).filter((u): u is string => !!u)])].sort();
}
```
```typescript
// L62-L72
  for (const [dev, evs] of byDev) {
    evs.sort((a, b) => (a.h.seq! - b.h.seq!) || (a.id < b.id ? -1 : 1));
    const missing = evs.filter((e) => e.h.erasableHash !== undefined && e.erasable === undefined);
    const replaced = new Set(evs.map((e) => e.h.prev).filter((p): p is Hash => !!p));
    body.heads[dev] = evs.filter((e) => !replaced.has(e.id)).map((e) => e.id).sort();
    const m = missing.slice(0, 8).map((e) => e.id);
    if (m.length) body.noErasable[dev] = m;
    if (missing.length > 8) (body.noErasableFrom ??= {})[dev] = missing[8].h.seq!;
  }
```
- **What & Why:**
  - `identityUsers(st)` (`L43-L45`) raccoglie `st.owner!` più chiunque compaia in `st.intervals` o in `st.seats` (includendo ex membri); assume come precondizione `st.exists === true` (verificato dai chiamanti `checkpointBody:L51`, `syncIdentity:L204`, `help:L354`).
  - `checkpointBody` (`L48-L86`, V7-09 / R-17) non tronca più `body.heads[dev]` prima del nono evento privo di `erasable`: dichiara le vere teste di tutto `evs` e annota `noErasableFrom[dev] = missing[8].h.seq!` (`L71`), così gli eventi successivi dotati di parte cancellabile (e le relative attestazioni di consegna) non restano bloccati.
  - `covers` (`L121-L132`) verifica `body.noErasableFrom?.[dev]` a `L126-L127`: se `from !== undefined && e.h.erasableHash !== undefined && (e.h.seq ?? 0) >= from`, restituisce `false`.
  - **Nota sul fork (E4):** Con più rami sullo stesso `dev`, `(e.h.seq ?? 0) >= from` si applica a livello di dispositivo (`dev`) sull'intero intervallo di `seq >= from`, rendendo conservativamente "non coperti" anche eventuali eventi con testo presente su un ramo parallelo con `seq >= from` (fail-closed: al più provoca un invio extra in `help`, mai un falso `replicated`). Inoltre `covers` (`L129-L130`) continua a risalire `prev` nello `store` locale del chiamante (`this.d.store`).
- **`causalOrder(evs)` (`L89-L108`, NEW):** ordinamento topologico di Kahn su `[prev, auth, ...deps, ...refs]` filtrato su `ids` senza self-loop (`c !== e.id`), con spareggio deterministico per `e.id` crescente e append finale per eventuali cicli (`L106`, V7-10a). Usato in `help` (`L361`) prima dell'invio a rate in casella, mentre `todo.unshift(e)` (`L390`) antepone gli eventi d'identità perché vengano consegnati prima.

#### Metodi di `Phone` modificati in PR #10 (`L199-L599`)
- **`syncIdentity` (`L199-L214`) & `writeManifest` (`L581-L599`):** ordinano `BlockDevice` prima di `AddDevice` e passano l'intera catena locale (`mine`) come `batch` a `r.depositIdentity` (`L207-L210, L593-L594`).
- **`incoming` (`L215-L224`):** aggiunge guardia `if (!shaped(e)) return;` (`L216`).
- **`pull` (`L246-L294`):** traccia `this.membersSeen.get(g)` (`this.st(g).currentMembers.join(',')`, `L285-L293`): quando l'elenco dei membri cambia, riesamina `this.closed` e riapre gli eventi del gruppo che non risultano più `replicated` (`!this.delivery(g, id).replicated`, C7-03). *Nota:* controlla la variazione degli utenti in `currentMembers`, non il blocco/aggiunta di un dispositivo di un altro membro a `currentMembers` invariato.
- **`followInvite` (`L499-L505`):** aggiunge `!verify(dv.signPub, inviteMsg(inv), inv.sig)` (`L502`) prima di aggiungere `inv.relays` a `this.hints`.
- **`checkList` (`L507-L537`):** sostituisce `st.knownGaps.length` con `!st.registryGaps.length` (`L515, L532`), così il proprietario ripubblica la lista mancante o divergente anche se membri hanno eventi in sospeso in `knownGaps` purché il registro sia completo (V7-01 / R-05).
- **`codeOf` (`L549`):** `H('code', userId).slice(0, 10)` (40 bit, R-18.3). *Disallineamento con `PROTOCOL.md` §8 (`L263`):* la specifica richiede un codice breve calcolato con un hash deliberatamente lento per limitare gli attacchi offline sull'identità, mentre `client.ts:L549` usa l'hash veloce `H` (`SHA-256`) troncato a 40 bit.

---

### 3.4. `SigningApp` in `/agent/repos/SaggiaDivisione/simulator/src/sim/keystore.ts` (L17-L114)

**Purpose:** Macchina a stati del processo di firma locale e recupero da crash/ripristino (I9), invariata tra PR #9 e PR #10.

**Block-by-Block (riferimenti verificati su `HEAD`):**
- **`dbSeq(g)` (`L39-L45`):** restituisce `undefined` se `!this.groups.has(g)`, altrimenti il massimo `seq` tra gli eventi in `this.d.store` con `groupId === g`, `signer.deviceId === this.d.deviceId`, `e.id === eventIdOf(e.h)` e `this.d.signRaw(e.id) === e.sig`.
- **`startup(g)` (`L56-L72`) e `restart()` (`L74-L79`):** attua la tabella di I9: `'completa il passo 2'` se `db > c && tx && tx.from === c + 1 && tx.to === db`, `'riprendi ingresso'` se `db === undefined && c === -1`, `'non firmare'` in ogni altra anomalia (aggiungendo `g` a `this.phone.noSign` a `L70`), marcando `this.toCompare.add(g)` (`L65`).
- **`sign` (`L84-L98`) e `signTogether` (`L105-L113`):** al primo `sign` dopo l'avvio (`this.toCompare.has(g)` a `L86`), se `this.phone.relaysOf(g).length > 0`, chiama `this.phone.pull(g)` (seconda difesa I9 tramite `incoming` e checkpoint proprio sul relay) prima di controllare `!this.canSign(g)`. Esegue passo 1 (`make()`), passo 2 (`counters.set(g, after)`), passo 3 (`phone.push(g)`).

---

### 3.5. `debtsOf`, `matchSeats`, `carryOver`, `checkCarry` in `/agent/repos/SaggiaDivisione/simulator/src/sim/riporto.ts` (L11-L91)

**Purpose:** Procedura di riporto saldi per "proprietario perso" (§13.2), invariata in PR #10:
- **`debtsOf` (`L11-L26`):** converte `balances` in elenco ordinato di `Debt` assumendo somma zero per valuta.
- **`matchSeats` (`L29-L38`) e `carryOver` (`L41-L57`):** abbina i vecchi posti per `userId` (più `byHand` manuale usando `Object.create(null)` / `Object.hasOwn`) ed emette spese `ExpenseCreated` con `carry: { groupId, creditor, debtor }`, frazionate entro `maxAmount` (`MAX_AMOUNT`).
- **`checkCarry` (`L66-L90`):** verifica indipendentemente ogni spesa non eliminata avente `carry.groupId === oldG` (controllando `payer`, una sola `share` verso `debtor` di importo pari a `total`) e confronta le somme riportate per vecchio posto/valuta con `oldSt.balances`.

---

### 3.6. `runStory`, `settle`, `remedy` (`story.ts`) e `zeroSum`, `financeCheck`, `checkStory` (`invariants.ts`)

**Purpose:** Generatore deterministico di partite avversarie (`story.ts:L26-L201`) e oracolo delle 9 regole d'oro (`invariants.ts:L20-L207`), entrambi aggiornati in PR #10.

**Punti chiave verificati su `HEAD`:**
- **`story.ts`:**
  - Mossa 15 (`L99`, R-12): l'opzione `nothing` (blocco con frontiera `on!.state(g).path[0]`) è consentita solo quando `!withF && info.frontier === null` (il dispositivo rubato non aveva firmato alcun evento nel gruppo prima del furto).
  - Mossa 12 (`L150`, V7-01 / R-05): il proprietario firma anelli del registro finché `!st.registryGaps.length` (e nessun dispositivo del proprietario che abbia firmato nel gruppo risulta bloccato senza frontiera per `g`, `L154-L155`).
- **`invariants.ts`:**
  - `financeCheck` (`L36-L93`): filtra `evs` con `e.id === eventIdOf(e.h) && !byId.has(e.id)` (`L39`, N-06); mappa i firmatari tramite `userOfSigner` (`L40-L45`, che cerca `ad = byId.get(sg.deviceId)` verificando `ad.h.family === 'identity' && ad.h.type === 'AddDevice'` senza verificare `rootAuthentic(ad)` o `pop`, basandosi sul controllo indipendente di `evalIdentity` nella regola 3 a `L126-L129`); e ai righi `L72-L82` (V7-12 / R-16) verifica direttamente sugli eventi grezzi il consenso del ricevente (`§9.2`): se `holder === null` a `L78` accetta il pagamento (demandando a `evaluate` la distinzione `neverHeldRule` tra posto mai assegnato e posto svuotato da rimozione), altrimenti verifica `userOfSigner(R) === holder` oppure una `PaymentConfirmed` in `byId` con `refs?.[0] === rid` e `userOfSigner(c) === holder` (`L80`).
  - `checkStory` (`L95-L207`): esegue le verifiche `0` (vista parziale su ogni dispositivo, `L100-L104`), `1` (convergenza, `L111`), `2` (niente sparisce, `L115-L123`), `3` (identità, `L126-L129`), `4` (`financeCheck` finale, `L132`), `5` (chi cita non paga su blocco non-proprietario, `L136-L147`), `6` (ladro neutralizzato dopo `remedy`, `L155-L166`), `7` (decisioni oneste confrontabili non nulle, `L170-L175`), `9` (membri con `grant` valido non ricevono `'c'`, `L179-L183`), `8` (tutto rilasciabile con al più 3 round di conferme, `L186-L204`).

---

## Parte 4 — Sintesi: Stato delle Assunzioni Precedenti, Nuove Assunzioni (`nothing found`), Cluster di Fragilità e Questioni Aperte

### 4.1. Tracciamento delle Precedenti Assunzioni `nothing found`, `Open Questions` (PR #9) e Rilievi `A-x.y` dopo PR #10

| ID Precedente (PR #9 / `A-x.y`) | Oggetto | Stato dopo PR #10 | Evidenza / Righe esatte su `HEAD` (`main`) |
|---|---|---|---|
| **PR9 NF #1 / OQ #2** (`N-01`, `V7-02`, `A-4.1.1`) | `Replica.undecided` vs letture dirette di `d.store` e mancata fusione immediata di `erasable` | **Risolto** | `world.ts:L30-L37`: unione immediata di `c.erasable` quando `m === null` (`L30-L31`) e riconsolidamento di `this.undecided` alla fine di `Replica.add` (`L34-L37`). |
| **PR9 NF #2** (`V7-05a`) | Versione intestazione / `schemaVersion` e payload di `CreateGroup` in `cgOk` | **Risolto parzialmente** | `evaluate.ts:L291-L293` impone `h.v === 1 && h.schemaVersion === 1 && h.domain === undefined`, `isName(p.memberId)`, `strList(p.relays)` (`1..2`), `strList(p.allowed)`; resta `nothing found` rispetto a `opts.knownHeaderVersions`/`knownRegistryTypes` dinamici e sull'uso di `isStr` (che ammette `""`) in `relays`/`allowed`. |
| **PR9 NF #3** (`A-4.1.2`, `V7-05d`) | Vincoli di forma specifici degli eventi `identity` in `evalIdentity` | **Risolto** | `evaluate.ts:L84-L87` verifica `schemaVersion === 1 && v === 1`, assenza di `deps`/`auth`/`prev`/`seq`/`domain` e `refs.length === (type === 'BlockDevice' ? 1 : 0)`. Resta `nothing found` su `h.erasableHash === undefined` (§9.4). |
| **PR9 NF #4** (`A-4.1.4`) | Controllo di `schemaVersion === 1` / tipi ammessi sui `BlockDevice` e rate-limit in `depositIdentity` | **Risolto** | `relay.ts:L129, L138-L154` rifiuta tipi diversi da `AddDevice`/`BlockDevice` e usa `evalIdentity` (`L139, L142, L145, L153`) prima di inserire in `chain` o valutare `blocked`. |
| **PR9 NF #5** (`A-4.1.5`) | Verifica `access === 'active'` vs `'excess'` in `publishList2` e `putManifest` | **Risolto** | `relay.ts:L236` (`publishList2`) e `relay.ts:L432` (`putManifest`) richiedono `id.access(...) === 'active'`. |
| **PR9 NF #6** (`A-4.1.6`) | Separatore di dominio `\u0000` in `H(...parts)` (`hash.ts:L22-L24`) | **Invariato (`nothing found`)** | Dichiarato in `reviews/2026-12-04-protocol-v0.7-review-decisioni.md:L100` proprio solo dell'hash simulato JSON, non del formato wire CBOR (E8). |
| **PR9 NF #7 / OQ #1** (`V7-06`, `A-4.1.7`, `A-4.3.1`) | Validazione `Ev` prima di accedere a `e.h`, `p.h.signer`, `a.h.family` | **Risolto su `evaluate`/`world`/`client`/`relay.depositIdentity`** | `shaped(e)` (`evaluate.ts:L57-L60`) applicato in `evaluate.ts:L226`, `evalIdentity:L83`, `world.ts:L24`, `client.ts:L216`, `relay.ts:L129`. Resta `nothing found` su `chain` prima di `depositIdentity` in `relay.ts:L221, L404` e su campi non coperti da `shaped` (`sig`, `erasable`, `Array` come `h`). |
| **PR9 OQ #3** | Scelta campi da `(liveRegs[0] ?? rs[0])` in `LogicalPaymentView` con `counts === false` | **Chiarito dal codice** | `sameFields(R, byId.get(q)!)` (`evaluate.ts:L961`) impone `from`, `to`, `amount`, `currency` e `seen` identici in tutte le unioni di `parent` (`L999`), rendendo il payload scelto deterministico. |
| **PR9 OQ #4** (`V7-09`, `R-17`) | Taglio di `checkpointBody` in presenza di fork E4 e >8 `erasable` mancanti | **Risolto (sostituito da `noErasableFrom`)** | `client.ts:L66-L71` e `covers` (`L126-L127`): le teste in `body.heads[dev]` non vengono più troncate. Resta comportamento fail-closed per fork paralleli con `seq >= noErasableFrom[dev]`. |
| **PR9 OQ #5** (`N-03`, `A-4.1.3`, `A-4.3.5`) | `SetRelays` con elementi non stringa o duplicati | **Risolto** | `evaluate.ts:L628` richiede `Array.isArray(p.relays) && p.relays.every(isStr) && new Set(p.relays).size === p.relays.length` (e analogamente `AddMember`/`Rebind` richiedono `isName` a `L612, L622`; `SetAllowedTypes` richiede `every(isStr)` a `L633`). |
| **`A-2.5E`** (`V7-14`) | Ricorsione profonda su `calc` in `buildObjects` | **Risolto** | `evaluate.ts:L841-L853`: `calc` riscritto in forma iterativa con stack esplicito. |
| **`A-3.2`** | Deposito rifiutato in `publishList`/`requestEntry` che consumava quote `idTimes` | **Risolto** | `relay.ts:L219, L223` (`publishList`) e `relay.ts:L413-L414` (`requestEntry`) salvano e ripristinano `this.s.idTimes.length = times`. |
| **`A-3.1, A-3.3, A-4.3.3, A-4.3.4, A-4.2.x`** | Altri rilievi dal dossier precedente | **Verificati invariati / chiusi** | Verificati senza difetto riproducibile (`reviews/2026-12-04-protocol-v0.7-review-decisioni.md:L101-L102`). |

---

### 4.2. Assunzioni Registrate come `nothing found` e Disallineamenti su `HEAD`

In conformità alla metodologia `audit-context-building`, si elencano le assunzioni su cui il codice fa affidamento senza che una guardia le verifichi nel percorso di chiamata, insieme ai disallineamenti osservati rispetto alla specifica:

1. **`thiefRegistry(e)` — controllo `taken` su `members` senza validazione e risalita su `byId` prima di `V` (`evaluate.ts:L318, L324-L328`):**
   - *Assunzione:* a `L318`, qualsiasi evento `x` in `members` con `x.h.type === 'AcceptControl' && x.h.family === 'registry' && x.h.signer.kind === 'root' && x.h.signer.userId === owner && x.h.refs?.[0] === e.id` rappresenta un `AcceptControl` valido, completo e non annullato; a `L324-L328`, la frontiera `f` e i suoi antenati `prev` in `byId` appartengono a una catena integra di eventi in `V`.
   - *Stabilita da:* `nothing found`. `taken` (`L318`) esamina `members` al livello 0 *prima* di verificare `wellFormed(x.h)`, `rootAuthentic(x)` (firma della radice), `x.h.schemaVersion === 1`, `x.h.refs.length === 1`, `x.h.auth !== null`, completezza (`inV`) o presenza di `Annul`; la risalita di frontiera (`L324-L328`) percorre `byId.get(cur.h.prev)` prima della costruzione di `V` e senza verificare `seq`.
2. **Eventi `registry` in `selfState === 'pending'` al livello 0 non popolano `registryGaps` (`evaluate.ts:L340, L343, L419-L423`):**
   - *Assunzione:* ogni evento `registry` incompleto o in attesa che debba trattenere il proprietario dal firmare nuovi anelli viene segnalato in `st.registryGaps`.
   - *Stabilita da:* `nothing found` per eventi di registro posti `'pending'` già nel loop iniziale (es. `'AddDevice non posseduto'` a `L343` o `'versione intestazione sconosciuta'` a `L340`) quando nessun evento con `selfState === 'evaluated'` li cita: il blocco `L419-L423` entra in `else if (selfState.get(e.id) === 'evaluated')` e ignora gli eventi già `'pending'`.
3. **Campi non coperti da `shaped` (`evaluate.ts:L57-L60`), `evalIdentity` (`L82-L100`) e `cgOk` (`L291-L293`):**
   - *Assunzione:* ogni evento passato a `evaluate`/`Replica.add`/`Phone.incoming` possiede `sig: string`, `erasable: string | undefined`, `h` e `h.signer` oggetti non-array; `CreateGroup` non ha `erasableHash` e accetta sempre `v: 1, schemaVersion: 1` indipendentemente da `opts`; i nomi in `SetRelays` / `SetAllowedTypes` / `CreateGroup.relays` / `CreateGroup.allowed` sono stringhe significative; gli eventi `identity` non hanno `erasableHash`.
   - *Stabilita da:* `nothing found`. `shaped` non controlla `typeof x.sig === 'string'`, `erasable` o `!Array.isArray(x.h)`; `evalIdentity` e `cgOk` non controllano `h.erasableHash === undefined`; `strList`, `SetRelays` (`L628`) e `SetAllowedTypes` (`L633`) usano `isStr` anziché `isName` (consentendo `""`); `cgOk` verifica staticamente `1` anziché `knownVersions`/`knownRegistry`.
4. **Accesso a `e.h.signer` su `chain` in `VirtualRelay.publishList` e `requestEntry` prima di `depositIdentity` (`relay.ts:L221, L404`) e `batch.find` (`relay.ts:L152`):**
   - *Assunzione:* ogni elemento dell'argomento `chain: Ev[]` ricevuto da `publishList` o `requestEntry` possiede già `e.h.signer` accessibile senza lanciare eccezioni, e in `batch` non coesiste una copia malformata con lo stesso `id` prima dell'`AddDevice` autentico.
   - *Stabilita da:* `nothing found`. `relay.ts:L221` (`e.h.signer.kind`) e `relay.ts:L404` (`chain.some((e) => e.h.signer.kind !== 'root' ...)`) leggono `e.h.signer` prima che `depositIdentity` (`L129`) invochi `shaped(e)`; `L152` usa `batch.find((x) => x.id === target)` senza filtrare `shaped(x) && x.id === eventIdOf(x.h)`.
5. **`Replica.add` (`world.ts:L18-L26`) sul primo arrivo con `id` falso e su `sigOk`:**
   - *Assunzione:* le chiavi `signPub` in `Replica.store` provengono da `AddDevice` autentici e il primo oggetto inserito in `store` per un dato `id` ha `e.id === eventIdOf(e.h)`.
   - *Stabilita da:* `nothing found` in `Replica`. `Replica.sigOk` (`L18`) verifica `d.id === eventIdOf(d.h)` ma non `rootAuthentic(d)`; `Replica.add` (`L24-L26`) verifica `shaped(e)` ma non `e.id === eventIdOf(e.h)` quando `kept === undefined` (`mergeCopies` a `copies.ts:L22` accetta `cleanCopy(b)` e sostituirà `kept` solo all'arrivo di una copia con `id` corretto).
6. **Separatore `\u0000` in `H(...parts)` (`hash.ts:L22-L24`):**
   - *Assunzione:* nessuna stringa variabile passata a `H` contiene `\u0000`.
   - *Stabilita da:* `nothing found` nel simulatore JSON (non applicabile al formato wire CBOR E8).
7. **`VirtualRelay.reserve` (`relay.ts:L337-L343, L355-L356`) e assenza di `this.expire()`:**
   - *Assunzione:* la pulizia delle prenotazioni scadute avviene anche quando un nuovo richiedente è respinto da `lapsed` o dal turno, e `othersWaiting` si confronta con stato aggiornato.
   - *Stabilita da:* `nothing found`: se `cur.user !== me` è `idle` (`L338`) ma `me` viene poi respinto a `L355` o `L356`, `this.s.reservations.get(target)` mantiene la prenotazione scaduta `cur` finché non subentra un altro utente; `reserve` inoltre non chiama `this.expire()`.
8. **`financeCheck` (`invariants.ts:L40-L45, L78, L80`) vs verifica completa sugli eventi grezzi:**
   - *Assunzione:* ogni `AddDevice` in `byId` ha `rootAuthentic`/`pop` validi, ogni `PaymentConfirmed` trovato in `byId` a `L80` soddisfa i requisiti di dominio/quarantena/blocco, e ogni registrazione con `holder === null` a `L78` rispetta `neverHeldRule`.
   - *Stabilita da:* `nothing found` dentro `financeCheck` stesso (tali proprietà sono coperte dalla regola 3 di `checkStory` via `evalIdentity` e da `evaluate`).
9. **Disallineamenti documentati tra `PROTOCOL.md` / `REGOLE_CONSOLIDATE.md` e il codice del simulatore:**
   - `thiefRegistry` (`evaluate.ts:L360, L492, L645`) rende l'anello sconosciuto `'not-a-link'` (`effParent` restituisce `null` ai discendenti `auth`), mentre `PROTOCOL.md` §4 E9 (`L113`) lo qualifica come "un anello senza azione".
   - `PaymentConfirmed` (`evaluate.ts:L982`) con `payload.sameAs` valorizzato ma `refs.length === 1` conferma comunque `refs[0]` senza collegare `sameAs` (`L997`); `PROTOCOL.md` §9.2 (`L303`) prescrive che `sameAs` stia come secondo e ultimo elemento in `refs` se presente. Inoltre le conferme/annullamenti ignorati a `L983, L994, L1004` non espongono un motivo su `EventView`.
   - `expenseSchema` per `ExpenseDeleted` (`evaluate.ts:L817`) non verifica che `payload` sia vuoto, a differenza di `REGOLE_CONSOLIDATE.md:L174`.
   - `Phone.codeOf` (`client.ts:L549`) usa l'hash veloce `H` (`SHA-256`) troncato a 40 bit invece di un hash deliberatamente lento (`PROTOCOL.md` §8 `L263`).
   - `Phone.pull` (`client.ts:L285-L293`) riapre `this.closed` solo al cambio di `st.currentMembers.join(',')`, non quando cambiano i dispositivi attivi di un membro a `currentMembers` invariato.

---

### 4.3. Cluster di Fragilità (Aggiornati su `HEAD`)

| Area / Sottosistema | File e Linee (`HEAD`) | Perché si concentra la complessità |
|---|---|---|
| **Filtro ingresso, `thiefRegistry`, `laterVersion` e `registryGaps`** | `evaluate.ts:L226, L313-L391, L416-L479, L653-L657` | Interazione tra filtro `shaped`/`eventIdOf`, classificazione anticipata di `laterVersion` e `AddDevice` mancante rispetto a propagazione `discarded` e costruzione di `registryGaps`, e controllo preliminare di `AcceptControl` / frontiere in `thiefRegistry`. |
| **Linearizzazione C3 e Rianchoring C7 dopo blocchi con frontiera** | `evaluate.ts:L456-L652` | Interazione tra `acceptedSet` (intersezione di frontiere su più `BlockDevice`), `hasAction` (`Annul` permanente vs `AcceptControl` vs secondo blocco con frontiera), `effParent` (compressione degli anelli trasparenti) e minimalità causale `inPast(o.id, c.id)` per `path` e `anchorOf(e)`. |
| **Punto fisso di quarantena K2–K4 e perdita dei ruoli (`hadBC` / `roleSeat`)** | `evaluate.ts:L690-L808` | Distinzione tra motivi grezzi `raw` (`a`, `b`, `c`) e attivi (`!released`), vincolo sui testimoni con `raw.get(w.id).size === 0`, risalita `upTo` lungo `prev`, e inibizione permanente di `roleSeat(e)` dopo `hadBC(e)`. |
| **Versioni V1 (`calc` iterativo) e Pagamenti logici (`refsOk`, `heldBy`, `neverHeldRule`)** | `evaluate.ts:L811-L1028` | Priorità dei controlli permanenti su `inQ(e.id)` in `calc1` e `regs`, equivalenza su `parent` attraverso registrazioni annullate o in quarantena (`!absent`), verifica di `heldBy` su `rp.seen` contro `ue`, e finestra causale `neverHeldRule`. |
| **Sincronizzazione, `noErasableFrom`, Caselle `turns` e Seconda Difesa I9** | `client.ts:L48-L132, L199-L401, L507-L537`, `relay.ts:L128-L173, L256-L387`, `keystore.ts:L56-L98` | Accoppiamento tra `noErasableFrom` su possibili fork E4, riapertura selettiva di `closed` in `pull`, consegna in ordine causale (`causalOrder`) sotto quota in `help`, turnazione per casella (`turns`) in `reserve`, memoria `everListed` per ex membri e ripristino I9. |

---

### 4.4. Questioni Aperte (Open Questions per la Fase di Vulnerability Hunting su `HEAD`)

- `unclear; need to inspect` se in `evaluate.ts:L318` un `AcceptControl` non autentico (es. con `sig` invalida), di schema sconosciuto o incompleto inserito in `members` possa far restituire `false` a `thiefRegistry(e)` e riattivare `toUpdate.add('group')` a `L360` su un anello di registro sconosciuto firmato da un dispositivo principale rubato e bloccato fuori frontiera.
- `unclear; need to inspect` se in `evaluate.ts:L340, L373-L391, L419, L653-L657` un evento con `selfState === 'evaluated'` che cita un evento `laterVersion` la cui versione di intestazione viene poi rifiutata al livello 2 (`L656`, `'versione intestazione non ammessa'`) resti bloccato in `views` come `'pending'` (`'mancano dati'`) e in `knownGaps`/`registryGaps` anziché propagare lo scarto.
- `unclear; need to inspect` se in `evaluate.ts:L343, L419-L423` un evento di registro isolato rimasto `'pending'` al livello 0 (ad es. `'AddDevice non posseduto'` a `L343`) senza eventi `'evaluated'` che lo citino lasci `st.registryGaps` vuoto pur avendo un anello di registro in attesa.
- `unclear; need to inspect` se in `relay.ts:L221, L404` un array `chain` non sanitizzato passato a `publishList` o `requestEntry` contenente un elemento privo di `e.h` o `e.h.signer` possa sollevare eccezione prima di raggiungere `shaped(e)` in `depositIdentity` (`relay.ts:L129`), o se in `relay.ts:L152` un duplicato malformato in `batch` prima dell'`AddDevice` valido faccia rifiutare un `BlockDevice` legittimo.
- `unclear; need to inspect` se in `client.ts:L66-L71, L126-L127` in presenza di un fork E4 dello stesso dispositivo `dev`, un evento con `erasable` presente su un ramo parallelo avente `seq >= noErasableFrom[dev]` resti indefinitamente non coperto da `covers` generando invii ripetuti in `help` finché non arriva il testo mancante dell'altro ramo.
- `unclear; need to inspect` se in `client.ts:L285-L293` quando cambia l'insieme dei dispositivi attivi di un membro esistente (es. l'unico dispositivo che aveva attestato viene bloccato o sostituito) senza cambiare `st.currentMembers`, un evento già chiuso in `this.closed` resti escluso dalla ripubblicazione in `push` nonostante `delivery().replicated` sia tornato `false`.
- `unclear; need to inspect` se in `relay.ts:L338, L355-L356` quando `cur.user !== me` è `idle` ma `me` è respinto per `lapsed` o `turn.last === me && othersWaiting`, la permanenza di `cur` scaduto in `this.s.reservations` influenzi il ramo `before && counter < before.counter` (`L328`) per chiamate successive.
