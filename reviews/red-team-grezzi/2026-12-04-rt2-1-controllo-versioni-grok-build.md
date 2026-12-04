# Red Team 2 — Unità 1 "Controllo, Identità e Versioni" — SaggiaDivisione `main` @ `d6494af` (post-PR #10)

*4 dicembre 2026, sera (ora di Roma). Ambito: livelli 0–2 di `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts`, `hash.ts`, `crypto.ts`, `copies.ts`, regole E2/E6/E9, I1–I9, C0–C10, B7-01, separazione `registryGaps`/`knownGaps`.*

Metodo: lettura integrale del nucleo e delle regole, differential review del diff `d9a72e2..d6494af` su `evaluate.ts` (+121/−26), variant analysis sulle correzioni V7-01/R-05, B7-01, R-07, N-01, e fp-check: **ogni rilievo qui sotto ha un PoC Vitest eseguito contro `main`** (14 test, tutti verdi = tutti i difetti riprodotti). Il file dei PoC è in appendice; nel repo è stato rimosso (`git status` pulito, nessun commit).

## Sintesi

| ID | Gravità | Dove | In una riga |
|---|---|---|---|
| **RT2-1-01** | **Alta** | `evaluate.ts:423` · PROTOCOL C3/E6 | Il fix V7-01/R-05 si aggira cambiando un campo: un membro, un ex membro o un telefono rubato e già bloccato crea una **lacuna del registro** permanente (evento `family: registry` con `deps` inesistente, oppure qualunque evento con `auth` inesistente). Il proprietario non firma più decisioni e non ripubblica la lista. |
| **RT2-1-02** | **Alta** | `evaluate.ts:318-319, 360` | Bypass di B7-01: `thiefRegistry` cerca l'`AcceptControl` tra gli eventi **non verificati**. Un'intestazione `AcceptControl` con firma a caso riattiva il tipo sconosciuto del ladro: gruppo "da aggiornare" per sempre, e tutti gli eventi onesti scritti dopo tornano "mancano dati" (saldi azzerati). Nemmeno l'`Annul` vero rimedia. Provato anche sul relay finto. |
| **RT2-1-03** | **Media** | `evaluate.ts:421-423` · `story.ts:147-153` | Effetto opposto dello stesso fix: un anello vero non ancora arrivato, citato solo in `deps` da un membro onesto (succede quando l'anello è trasparente), non è più una lacuna del registro. Il proprietario firma, poi il secondo blocco con frontiera produce un fork e un anello nullo. Prima del fix `knownGaps` lo fermava. |
| **RT2-1-04** | **Media** | `hash.ts:22-24` · `copies.ts:9-12, 32-34` | `H()` unisce le parti con `join`: una parte cancellabile `["ciao"]` ha lo stesso hash di `"ciao"`, supera `cleanCopy` e, se arriva prima, resta. Stesso insieme di copie, ordine diverso → `canonical()` diverso (rompe la proprietà di N-01). |
| **RT2-1-05** | **Media/Bassa** | `evaluate.ts:340, 654-657` | Versioni d'intestazione: (a) con `v:2` ammessa, un oggetto **senza firma** di chiunque mette in pausa il gruppo; (b) con `v:2` non ammessa l'oggetto è "scartato" ma chi lo cita resta in attesa per sempre (variante non coperta di R-05 B). |
| **RT2-1-06** | **Bassa** | `evaluate.ts:505-509, 318` · C2/C5 | Annul: (a) su un anello di un telefono non bloccato non fa nulla, ma scatta retroattivamente al futuro blocco anche se l'anello è **dentro** la frontiera; (b) Annul + AcceptControl su un tipo sconosciuto: C2 dice che Annul prevale, il codice lascia il gruppo in pausa. |
| **RT2-1-07** | **Bassa** | `evaluate.ts:701-712, 775` | Variante di R-07: con `Accept@2` ammesso, la **radice di un ex membro** firma un `Accept@2` e mette in pausa il gruppo (gli eventi radice non hanno mai motivi di sospensione). |

Nessun crash trovato al livello 0 con campi `__proto__`/`constructor`, payload primitivi, frontiere non testuali: le correzioni di V7-06/N-03 reggono (vedi "Verificato e non accolto").

---

## RT2-1-01 [Alta] — La lacuna del registro è ancora alla portata di chiunque abbia una chiave valida

**Codice.** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:417-423`:

```ts
views.set(e.id, { id: e.id, status: 'pending', why: 'mancano dati' });
knownGaps.add('eventi in attesa');
if (e.h.family === 'registry' || (e.h.auth && !complete(e.h.auth))) registryGaps.add('anelli del registro in attesa');
```

Le due condizioni guardano solo campi che **sceglie chi firma**, e si valutano prima di sapere se il firmatario ha titolo (C1), è membro (K1) o è bloccato (I7). La specifica dice la stessa cosa (`/agent/repos/SaggiaDivisione/docs/PROTOCOL.md` C3: "un evento del registro in attesa; un evento qualunque in attesa perché gli manca qualcosa sotto il suo `auth`"), quindi il difetto è di regola, non solo di codice.

**Attacco.** Bruno (membro qualunque) vuole impedire ad Anna di rimuoverlo. Non usa più `deps` in un messaggio (corretto da V7-01): firma
- (a) un evento `family: 'registry'`, `type: 'AddMember'`, con `deps: ['000…0']`, oppure
- (b) un messaggio normale con `auth: 'fff…f'`.

L'evento passa il livello 0, resta "mancano dati" per sempre, e `registryGaps` non si svuota più. Conseguenze: `story.ts:150` (niente anelli), `client.ts:515` e `client.ts:532` (il proprietario non ripubblica più lista e scheda dopo un relay che perde tutto). Funziona allo stesso modo per (c) un ex membro già rimosso, (d) il telefono rubato di un membro **già bloccato** con frontiera = CreateGroup, (e) un estraneo con un proprio AddDevice (solo a livello di calcolo: sul relay finto un estraneo non pubblica). Non c'è rimedio nel protocollo: rimuovere l'autore è proprio ciò che la lacuna impedisce, e comunque non la chiuderebbe.

**PoC (output reale).**

```
[POC] F1a { status: 'pending', why: 'mancano dati' } [ 'anelli del registro in attesa' ]
[POC] F1b { status: 'pending', why: 'mancano dati' } [ 'anelli del registro in attesa' ]
[POC] F1c ex membro 2 [ 'anelli del registro in attesa' ]
[POC] F1d bloccato [ 'anelli del registro in attesa' ]
[POC] F1e estraneo [ 'anelli del registro in attesa' ]
[POC] F1f registryGaps di a1 [ 'anelli del registro in attesa' ]
[POC] F1f lista dopo wipe undefined
```

`F1f` è il test del repo `review-v07.test.ts` "rete: con un evento avvelenato…" con il veleno spostato da `deps` ad `auth`: lì la lista torna, qui no (`undefined`).

**Rimedio proposto.** Distinguere per *chi* porta la prova, non per *quale campo*:
1. `family === 'registry'` conta come lacuna del registro solo se il firmatario ha titolo (`entitled(e)`), cioè proprietario: è l'unico che può aver scritto un anello. Chiude (a) senza costi.
2. Per `auth` mancante firmato da un non proprietario la prova non è distinguibile da un'invenzione. Serve una scelta esplicita: lacuna "morbida", con cui il proprietario può firmare dopo un avviso che nomina l'autore (l'alternativa scartata al punto 6.2 delle decisioni), oppure una regola che lasci sempre firmabile un `RemoveMember` dell'autore della lacuna. Senza una delle due, l'obiettivo dichiarato di V7-01 non è raggiunto.
3. Mai lacuna del registro da eventi di dispositivi bloccati fuori frontiera o di utenti senza alcun intervallo nel registro.

---

## RT2-1-02 [Alta] — B7-01 si annulla con un `AcceptControl` falso

**Codice.** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:318-319`:

```ts
const taken = members.some((x) => x.h.type === 'AcceptControl' && x.h.family === 'registry' && x.h.signer.kind === 'root'
  && x.h.signer.userId === owner && x.h.refs?.[0] === e.id);
if (taken) return false;
```

`members` è l'elenco grezzo degli oggetti con quel `groupId`: nessun controllo di firma, di forma, di completezza. L'`AcceptControl` vero invece (righe 496-501) richiede evento in `V`, radice del proprietario e `refs.length === 1`. Inoltre `taken` ignora `Annul`, contro C2.

**Attacco.** Scenario esatto di B7-01: il telefono principale `a2` di Anna è rubato, il ladro firma un evento di registro di tipo sconosciuto `X`, Anna blocca con frontiera prima di `X`. Con il fix `X` è un anello senza azione e nessuno è in pausa. Il ladro (o qualunque membro: il relay non guarda dentro le buste) aggiunge un oggetto con intestazione `AcceptControl`, `signer: { kind: 'root', userId: <Anna>, rootPub: 'qualunque' }`, `refs: [X]`, firma a caso. L'oggetto in sé è "scartato: firma o hash errati", ma `taken` diventa vero e `X` torna "in attesa, tipo sconosciuto":
- `toUpdate = ['group']` per tutti, quindi `canSign` falso (`client.ts:572`): nessuno firma più;
- ogni evento onesto scritto dopo il blocco citava `X` come testa (era valutato): tornano tutti "mancano dati". Nel PoC la spesa di Bruno e l'`AddMember` di Anna spariscono, saldi da `{mA:-300, mB:600, mC:-300}` a `{}`, registro da 4 a 3 anelli, `registryGaps` non vuoto;
- l'`Annul(X)` della radice vera non rimedia: resta lui stesso in attesa e `taken` non lo guarda.

In rete: il telefono rubato deposita il falso **prima** del blocco usando il codice onesto (`client.ts:190-193` mette in outbox gli eventi "radice del mio utente"); dopo il blocco l'effetto resta.

**PoC (output reale).**

```
[POC] F2 prima { toUpdate: [], bal: { mA: '-300', mB: '600', mC: '-300' }, path: 4, regGaps: [] }
[POC] F2 dopo {
  falso: { status: 'discarded', why: 'firma o hash errati' },
  boh:   { status: 'pending', why: 'tipo di registro sconosciuto (E9)' },
  spesa: { status: 'pending', why: 'mancano dati' },
  addD:  { status: 'pending', why: 'mancano dati' },
  toUpdate: [ 'group' ], bal: {}, path: 3, regGaps: [ 'anelli del registro in attesa' ], members: 3 }
[POC] F2 dopo Annul vero { an: 'pending', toUpdate: [ 'group' ], bal: {} }
[POC] F2 rete { conFalso: false, boh: 'evaluated', toUpdate: [], brunoPuoFirmare: true, carlaPuoFirmare: true }
[POC] F2 rete { conFalso: true, boh: 'pending', toUpdate: [ 'group' ], brunoPuoFirmare: false, carlaPuoFirmare: false }
```

**Rimedio proposto.** In `thiefRegistry` considerare solo `AcceptControl` autentici: `wellFormed(x.h) && rootAuthentic(x) && x.h.refs.length === 1`, e ignorarli se esiste un `Annul` autentico sullo stesso bersaglio (C2). Meglio ancora: non far dipendere lo stato di livello 0 da annotazioni. Un tipo sconosciuto di un dispositivo bloccato fuori frontiera resta sempre valutato e senza azione; l'`AcceptControl` vero aggiunge solo `toUpdate`, senza riportare l'evento "in attesa". Così nessun evento valutato torna mai indietro e chi lo ha citato non perde nulla.

---

## RT2-1-03 [Media] — Un anello vero nascosto sotto `deps` non ferma più la firma

**Codice.** Stesse righe 421-423. La scelta 6.2 delle decisioni poggia su "un membro onesto aggancia sempre il suo `auth` all'ultima decisione che conosce". È vero solo per gli anelli **sul registro efficace**. Un anello trasparente (dispositivo bloccato senza frontiera) non è mai l'`auth` di nessuno: un membro onesto lo cita solo in `deps`.

**Sequenza.** (1) `a2`, telefono principale di Anna, firma `T = AddMember(mT)`; arriva a Bruno, non ancora ad `a1`. (2) Anna perde `a2` e lo blocca in fretta senza frontiera (lecito, I7): `T` è trasparente. (3) Bruno, onesto, scrive un messaggio `y`: `auth` = testa efficace, `deps = [T]`. (4) Ad `a1` arriva `y` ma non `T`: `knownGaps = ['eventi in attesa']`, **`registryGaps = []`**. (5) `a1` firma `L2 = AddMember(mD, Dario)`. (6) Arriva lo storico; Anna fa il secondo blocco con frontiera `T`, come l'app le propone (C5). `T` e `L2` sono rivali: fork, uno dei due nullo "da rifare" (nel PoC `T`; con gli hash invertiti sarebbe l'ingresso di Dario, con i suoi contenuti in quarantena K2c).

La guardia di `story.ts:147-153` ("niente anelli finché un principale è bloccato senza frontiera") non scatta: richiede che `a1` possieda almeno un evento di `a2` nel gruppo, e qui l'unico è quello mancante. Non è nella specifica né in `client.ts`.

**PoC (output reale).**

```
[POC] F3 a1 { y: { status: 'pending', why: 'mancano dati' }, knownGaps: [ 'eventi in attesa' ], registryGaps: [] }
[POC] F3 fine { T: { registry: 'null', effect: false }, L2: { registry: 'link', effect: true }, nullLinks: 1, forks: 1 }
```

**Rimedio proposto.** Rendere normativa in C3, senza la condizione sugli eventi posseduti: dopo il blocco **senza frontiera** di un proprio dispositivo principale, il proprietario non firma anelli finché non ha indicato la frontiera (anche "CreateGroup = non accetto nulla"). In alternativa, finché esiste un tale blocco, tornare alla regola prudente (`knownGaps`). RT2-1-01 e RT2-1-03 sono i due lati della stessa scelta: la separazione automatica per campo non è né viva né sicura.

---

## RT2-1-04 [Media] — Parte cancellabile non testuale: collisione in `H()` e stato dipendente dall'ordine

**Codice.** `/agent/repos/SaggiaDivisione/simulator/src/core/hash.ts:22-24` (`parts.join('\u0000')`), `/agent/repos/SaggiaDivisione/simulator/src/core/copies.ts:9-12` (`cleanCopy` confronta `H('erasable', e.erasable)` senza controllare che sia testo) e `copies.ts:32` (`a.erasable ?? b.erasable`: vince la prima). `Array.prototype.join` converte `["ciao"]` in `"ciao"` (e `["a","b"]` in `"a,b"`, `5` in `"5"`).

**Attacco.** Chiunque inoltri una copia di un messaggio altrui (un membro, il relay) sostituisce `erasable: "ciao"` con `erasable: ["ciao"]`. Stesso `eventId`, stessa firma, hash che corrisponde. Chi riceve prima la copia strana la tiene per sempre; chi riceve prima la buona tiene quella. Due repliche con le stesse copie hanno `messages[].text` e `canonical()` diversi, contro "Il risultato non dipende dall'ordine in cui le copie arrivano" (E2) e contro la prova di convergenza.

**PoC (output reale).**

```
[POC] F4 evaluate "ciao" ["ciao"] false      // testo nei due ordini, canonical uguale? false
[POC] F4 repliche "ciao" ["ciao"]
```

**Rimedio proposto.** In `cleanCopy`: `typeof e.erasable !== 'string'` → come se mancasse. In `H()` rifiutare parti non testuali (o codificare lunghezza+contenuto). Nota per l'implementazione vera: lo stesso controllo di tipo va fatto prima dell'hash dei byte. A-4.1.6 era stato chiuso come "solo l'hash finto": vale per il separatore `\u0000`, non per questa confusione di tipo, che ha un effetto osservabile nel simulatore.

---

## RT2-1-05 [Media/Bassa] — Versione d'intestazione sconosciuta: pausa senza firma e attesa eterna

**Codice.** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:340` mette da parte l'evento (`selfState = 'pending'`) **prima** di famiglia, firma e `auth`; `654-657` decide solo la vista.

- **(a) `v:2` ammessa.** Qualunque oggetto ben formato con `v: 2` e quel `groupId`, firmatario inesistente e firma a caso, dà `toUpdate = ['group']` a tutti i client che non conoscono la 2. Contro E9 ("solo il proprietario… un membro qualunque, un ex membro o un dispositivo rubato non possono"): il proprietario ha ammesso la versione, ma a far scattare la pausa è un estraneo, quando vuole. Una firma di una suite sconosciuta non si può verificare: è un limite da dichiarare o da risolvere fissando che l'involucro esterno (firmatario + firma) resti verificabile tra versioni.
- **(b) `v:2` non ammessa.** La vista dice "scartato: versione non ammessa", ma `selfState` resta `pending`, quindi la cascata di R-05 B (`evaluate.ts:375-390`) non scatta: un evento valido che lo cita resta "mancano dati" per sempre con `knownGaps = ['eventi in attesa']` anche se non manca nulla. Se chi cita è di famiglia registro è anche lacuna del registro (RT2-1-01).

**PoC (output reale).**

```
[POC] F5a { status: 'pending', why: 'versione ammessa ma sconosciuta: aggiornare' } [ 'group' ]
[POC] F5b { status: 'discarded', why: 'versione intestazione non ammessa' } { status: 'pending', why: 'mancano dati' } [ 'eventi in attesa' ] []
```

**Rimedio proposto.** (b): dopo aver calcolato `allowed`, trattare gli eventi di versione non ammessa come scartati anche per la cascata (attenzione alla circolarità: l'insieme ammesso dipende dal registro; basta un secondo passaggio, perché chi cita una versione sconosciuta non è mai completo). (a): almeno richiedere che il firmatario dichiarato esista e, per una radice, che `userId` corrisponda a `rootPub`; va insieme al controllo R-04 rimandato.

---

## RT2-1-06 [Bassa] — Annul: bomba a orologeria e precedenza su AcceptControl

**Codice.** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:505-509` (`annul.has(e.id) && signerBlocked(e)`), e riga 318 per (b).

- **(a)** C5 dice che Annul vale solo per anelli di dispositivi bloccati fuori dall'insieme accettato. Il codice lo conserva: un `Annul` su un anello di `a2` **non** bloccato oggi non fa nulla; quando un giorno `a2` viene bloccato con una frontiera che **comprende** quell'anello, l'anello perde l'azione. Nel PoC il posto `mD` sparisce dopo un blocco "pulito". Solo la radice del proprietario può farlo (errore, non attacco), ma l'esito è sorprendente e la specifica non lo dice.
- **(b)** `Annul` + `AcceptControl` veri su un tipo sconosciuto: per C2 Annul prevale sempre, ma `taken` guarda solo AcceptControl e il gruppo resta "da aggiornare". Il test del repo B7-01 fa proprio Annul poi AcceptControl e si aspetta la pausa: va deciso quale delle due è la regola.

**PoC (output reale).**

```
[POC] F6a dopo Annul link [ 'mA', 'mB', 'mC', 'mD' ]
[POC] F6a dopo blocco con frontiera che lo comprende transparent [ 'mA', 'mB', 'mC' ]
[POC] F6b [ 'group' ] { status: 'pending', why: 'tipo di registro sconosciuto (E9)' }
```

**Rimedio proposto.** (a) Scrivere in C2 quale delle due vale; se Annul è "solo ultima riga di C5", un Annul il cui bersaglio in quel momento ha azione va dichiarato senza effetto per sempre, oppure il client non deve lasciarlo firmare. (b) Segue dal rimedio di RT2-1-02.

---

## RT2-1-07 [Bassa] — `Accept@2` dalla radice di un ex membro mette in pausa il gruppo

**Codice.** `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:701-712` (K1 per un evento radice chiede solo un `AddMember`/`Rebind` qualunque nel passato), `714-724` (i motivi a/b/c si calcolano solo per i dispositivi), `775` (`toUpdate`). Un `Accept` firmato dalla radice non è mai "in sospeso": con `Accept@2` ammesso dal proprietario, la radice di Bruno **dopo la rimozione** firma un `Accept@2` e `toUpdate = ['group']`. È la variante non corretta di R-07 (lì il Leave). Per la consegna serve un membro che lo inoltri (un ex membro non pubblica sul relay): per questo Bassa.

**PoC (output reale).**

```
[POC] F7 { status: 'evaluated', baseValid: true, opaque: true, rawReasons: [], activeReasons: [] } [ 'group' ]
```

**Rimedio proposto.** Per un tipo di servizio opaco firmato da una radice, "da aggiornare" solo se quell'utente ha un intervallo aperto nel punto del registro dell'evento (come per il Leave).

---

## Verificato e non accolto (per non farlo rifare)

- **`\u0000` in `H(...parts)`**: tutti i chiamanti passano hash o costanti, tranne `erasable` (RT2-1-04) e `signPub` (che deve essere una chiave nota al registro finto). Nessuna collisione sfruttabile oltre RT2-1-04.
- **`canon()`**: `NaN`/`Infinity`/`undefined`/buchi d'array collassano su `null`, ma non sono trasportabili in JSON; `-0` ha lo stesso hash di `0` e lo stesso comportamento. Chiavi `__proto__`/`constructor`/`toString` nel payload: nessun effetto (mappe, `Object.hasOwn`, saldi senza prototipo).
- **Payload primitivi o array, `frontiers` non oggetto, frontiera non testuale**: nessun crash; la frontiera non testuale di un membro è solo `knownGaps`, del proprietario è `registryGaps` (serve la sua radice).
- **`byId`/copie**: un falso non può occupare l'id di un evento vero (filtro `id === eventIdOf(h)`); due copie con firme entrambe false danno lo stesso stato.
- **`evalIdentity`**: AddDevice con chiavi copiate da un altro utente ottiene un `deviceId` inutilizzabile; BlockDevice prima dell'AddDevice, verso dispositivi altrui, con `v`/schema ≠ 1: senza effetto. Nessuna dipendenza dall'ordine.
- **I7 con più frontiere + B7-01**: `thiefRegistry` e `acceptedSet` intersecano allo stesso modo; l'unica differenza sfruttabile è `taken` (RT2-1-02).
- **C10/C8/C6**: tetto dei 20, Rebind su posto del proprietario, `expect`, SetRelays, SetAllowedTypes con voci non testuali: conformi.
- **C3 con AcceptControl (R-06)**: già dichiarato; nessuna variante nuova oltre RT2-1-03.

## Stato del repo

`/agent/repos/SaggiaDivisione`: nessun commit, nessun push, file dei PoC rimosso, `git status` pulito.

## Appendice — PoC completo

Salvare come `/agent/repos/SaggiaDivisione/simulator/test/zz-rt21-poc.test.ts` ed eseguire `npx vitest run test/zz-rt21-poc.test.ts` in `/agent/repos/SaggiaDivisione/simulator` (risultato: `Tests 14 passed (14)`).

```ts
import { describe, expect, test } from 'vitest';
import { eventIdOf, makeEvent } from '../src/core/crypto.js';
import { evaluate } from '../src/core/evaluate.js';
import type { Ev, Header } from '../src/core/types.js';
import { Replica, World } from '../src/sim/world.js';
import { bal, trio } from './helpers.js';
import { giro, rete } from './rete.js';

const log = (...a: unknown[]) => console.log('[POC]', ...a);
const forge = (h: any): Ev => ({ id: eventIdOf(h), h, sig: 'nessuna-firma' });

describe('F1 registryGaps: bypass del fix V7-01/R-05', () => {
  test('a) membro: evento family=registry con deps inesistente', () => {
    const { w, g, a1, b1 } = trio();
    const x = b1.sign(g, 'registry', 'AddMember', { memberId: 'boh' }, [], { deps: ['0'.repeat(32)] }); w.syncAll();
    const st = a1.state(g);
    log('F1a', st.events.get(x.id), st.registryGaps);
    expect(st.registryGaps).toEqual(['anelli del registro in attesa']);
  });
  test('b) membro: messaggio con auth inesistente', () => {
    const { w, g, a1, b1 } = trio();
    const x = b1.msg(g, 'x', { auth: 'f'.repeat(32), deps: [] }); w.syncAll();
    const st = a1.state(g);
    log('F1b', st.events.get(x.id), st.registryGaps);
    expect(st.registryGaps).toEqual(['anelli del registro in attesa']);
  });
  test('c) ex membro rimosso, d) telefono di un membro rubato e bloccato, e) estraneo', () => {
    { const { w, g, a1, b1 } = trio();
      a1.removeMember(g, 'mB'); w.syncAll();
      b1.msg(g, 'x', { auth: 'f'.repeat(32), deps: [] }); w.syncAll();
      log('F1c ex membro', a1.state(g).currentMembers.length, a1.state(g).registryGaps);
      expect(a1.state(g).registryGaps.length).toBe(1); }
    { const { w, g, a1, b1, bruno } = trio();
      bruno.block(b1, { [g]: a1.state(g).path[0] }); w.syncAll();
      b1.msg(g, 'x', { auth: 'f'.repeat(32), deps: [] }); w.syncAll();
      log('F1d bloccato', a1.state(g).registryGaps);
      expect(a1.state(g).registryGaps.length).toBe(1); }
    { const { w, g, a1 } = trio();
      const out = w.user('estraneo').addDevice(); w.syncAll();
      out.msg(g, 'x', { auth: 'f'.repeat(32), deps: [] }); w.syncAll();
      log('F1e estraneo', a1.state(g).registryGaps);
      expect(a1.state(g).registryGaps.length).toBe(1); }
  });
  test('f) rete: stesso test del repo ("evento avvelenato"), ma col veleno in auth: la lista NON torna', () => {
    const t = rete();
    t.b1.msg(t.g, 'veleno', { deps: [], auth: 'hash-che-non-esiste' });
    giro(t.all, t.g);
    log('F1f registryGaps di a1', t.a1.state(t.g).registryGaps);
    t.r1.wipe();
    giro([t.pa1, t.pa2, t.pc1], t.g);
    log('F1f lista dopo wipe', t.r1.list(t.g));
    expect(t.r1.list(t.g)).toBeUndefined();
  });
});

describe('F2 B7-01: AcceptControl falso (senza firma) riattiva il tipo sconosciuto del ladro', () => {
  test('pausa permanente + eventi onesti successivi tornano "mancano dati"', () => {
    const { w, g, anna, a1, a2, b1, c1 } = trio();
    const buono = a2.msg(g, 'ultimo buono'); w.syncAll();
    const boh = a2.sign(g, 'registry', 'TipoFuturo', { x: 1 }, []); w.syncAll();
    anna.block(a2, { [g]: buono.id }); w.syncAll();
    expect(b1.state(g).toUpdate).toEqual([]);
    // vita normale dopo il blocco
    const spesa = b1.expense(g, 'mB', 900, { mA: 300, mB: 300, mC: 300 }); w.syncAll();
    const addD = a1.addMember(g, 'mD'); w.syncAll();
    const prima = b1.state(g);
    log('F2 prima', { toUpdate: prima.toUpdate, bal: bal(b1, g), path: prima.path.length, regGaps: prima.registryGaps });
    expect(bal(b1, g)).toEqual({ mA: '-300', mB: '600', mC: '-300' });
    // chiunque (il ladro, un membro, un estraneo): intestazione AcceptControl "della radice di Anna", firma a caso
    const cgId = prima.path[0];
    const falso = forge({ v: 1, groupId: g, signer: { kind: 'root', userId: anna.userId, rootPub: 'qualunque' }, deps: [], auth: cgId, refs: [boh.id], family: 'registry', type: 'AcceptControl', schemaVersion: 1, payload: {} });
    c1.add(falso); w.syncAll();
    const dopo = b1.state(g);
    log('F2 dopo', { falso: dopo.events.get(falso.id), boh: dopo.events.get(boh.id), spesa: dopo.events.get(spesa.id), addD: dopo.events.get(addD.id), toUpdate: dopo.toUpdate, bal: bal(b1, g), path: dopo.path.length, regGaps: dopo.registryGaps, members: dopo.currentMembers.length });
    expect(dopo.events.get(falso.id)!.status).toBe('discarded');
    expect(dopo.toUpdate).toEqual(['group']);
    expect(dopo.events.get(spesa.id)!.status).toBe('pending');
    expect(dopo.events.get(addD.id)!.status).toBe('pending');
    expect(dopo.registryGaps.length).toBeGreaterThan(0);
    // nemmeno l'Annul della radice vera rimedia
    const an = anna.annul(a1, g, boh.id, ); w.syncAll();
    const fine = b1.state(g);
    log('F2 dopo Annul vero', { an: fine.events.get(an.id)?.status, toUpdate: fine.toUpdate, bal: bal(b1, g) });
    expect(fine.toUpdate).toEqual(['group']);
  });
});

describe('F3 lacuna del registro nascosta sotto deps: il proprietario firma e nasce un fork', () => {
  test('anello T non ancora arrivato ad a1, citato solo in deps da un membro onesto', () => {
    const w = new World();
    const anna = w.user('anna'), bruno = w.user('bruno'), dario = w.user('dario');
    const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 }), b1 = bruno.addDevice({ slot: 1 });
    dario.addDevice({ slot: 1 });
    const g = a1.createGroup('mA');
    a1.addMember(g, 'mB', bruno); w.syncAll();
    // a2 (telefono principale di Anna) firma una decisione, che arriva a Bruno ma non ancora ad a1
    const T = a2.addMember(g, 'mT');
    w.sync(a2, b1);
    // Anna perde a2 e lo blocca in fretta, senza frontiera (lecito, I7): T diventa trasparente
    const blk = anna.block(a2, {}); a1.add(blk); b1.add(blk);
    // Bruno, onesto, scrive: auth = testa del registro efficace (non T, che è senza azione), deps = teste (T)
    const y = b1.msg(g, 'ciao');
    expect(y.h.auth).not.toBe(T.id); expect(y.h.deps).toContain(T.id);
    a1.add(y); // ad a1 arriva y ma non T
    const st = a1.state(g);
    log('F3 a1', { y: st.events.get(y.id), knownGaps: st.knownGaps, registryGaps: st.registryGaps });
    expect(st.knownGaps).toEqual(['eventi in attesa']);
    expect(st.registryGaps).toEqual([]); // via libera alla firma di anelli
    const L2 = a1.addMember(g, 'mD', dario);
    // lo storico arriva; Anna, come propone l'app (C5), fa il secondo blocco con la frontiera giusta
    w.syncAll();
    const blk2 = anna.block(a2, { [g]: T.id }); a1.add(blk2); w.syncAll();
    const fin = a1.state(g);
    log('F3 fine', { T: fin.events.get(T.id), L2: fin.events.get(L2.id), nullLinks: fin.nullLinks.length, forks: fin.registryForks.length, Tid: T.id.slice(0, 6), L2id: L2.id.slice(0, 6) });
    expect(fin.registryForks.length).toBe(1);
    expect(fin.nullLinks.length).toBe(1);
  });
});

describe('F4 parte cancellabile non testuale: stesso hash, stato diverso secondo l\'ordine', () => {
  test('erasable ["ciao"] passa il controllo di erasableHash e vince se arriva prima', () => {
    const { w, g, a1, b1 } = trio();
    const m = b1.msg(g, 'ciao'); w.syncAll();
    const strana: any = { id: m.id, h: m.h, sig: m.sig, erasable: ['ciao'] };
    const base = [...a1.store.values()].filter((e) => e.id !== m.id);
    const s1 = evaluate([...base, m, strana], g), s2 = evaluate([...base, strana, m], g);
    log('F4 evaluate', JSON.stringify(s1.messages[0].text), JSON.stringify(s2.messages[0].text), s1.canonical() === s2.canonical());
    expect(s1.canonical()).not.toBe(s2.canonical());
    const r1 = new Replica(), r2 = new Replica();
    r1.add(...base, m, strana); r2.add(...base, strana, m);
    log('F4 repliche', JSON.stringify(r1.store.get(m.id)!.erasable), JSON.stringify(r2.store.get(m.id)!.erasable));
    expect(r1.state(g).canonical()).not.toBe(r2.state(g).canonical());
    const num: any = { id: m.id, h: m.h, sig: m.sig, erasable: { toString: () => 'ciao' } };
    void num;
  });
});

describe('F5 versione d\'intestazione sconosciuta', () => {
  test('a) v:2 ammessa: un oggetto senza firma di chiunque mette in pausa il gruppo', () => {
    const { w, g, a1, b1 } = trio();
    a1.setAllowed(g, ['v:2']); w.syncAll();
    expect(b1.state(g).toUpdate).toEqual([]);
    const junk = forge({ v: 2, groupId: g, signer: { kind: 'device', deviceId: 'nessuno' }, seq: 0, prev: null, deps: [], auth: 'x', refs: [], family: 'members', type: 'Boh', schemaVersion: 1, payload: {} });
    b1.add(junk);
    log('F5a', b1.state(g).events.get(junk.id), b1.state(g).toUpdate);
    expect(b1.state(g).toUpdate).toEqual(['group']);
  });
  test('b) v:2 NON ammessa: l\'evento è "scartato" ma chi lo cita resta in attesa per sempre (variante di R-05 B)', () => {
    const { w, g, a1, b1 } = trio();
    const junk = forge({ v: 2, groupId: g, signer: { kind: 'device', deviceId: 'nessuno' }, seq: 0, prev: null, deps: [], auth: 'x', refs: [], family: 'members', type: 'Boh', schemaVersion: 1, payload: {} });
    b1.add(junk);
    const m = b1.msg(g, 'cito lo scartato', { deps: [junk.id] }); w.syncAll();
    const st = a1.state(g);
    log('F5b', st.events.get(junk.id), st.events.get(m.id), st.knownGaps, st.registryGaps);
    expect(st.events.get(junk.id)!.status).toBe('discarded');
    expect(st.events.get(m.id)!.status).toBe('pending');
    expect(st.knownGaps).toEqual(['eventi in attesa']);
  });
});

describe('F6 Annul', () => {
  test('a) Annul su un anello di un telefono NON bloccato: nessun effetto ora, ma scatta al futuro blocco anche se l\'anello è dentro la frontiera', () => {
    const { w, g, anna, a1, a2, c1 } = trio();
    const addD = a2.addMember(g, 'mD'); w.syncAll();
    anna.annul(a1, g, addD.id); w.syncAll();
    log('F6a dopo Annul', c1.state(g).events.get(addD.id)!.registry, [...c1.state(g).seats.keys()]);
    expect(c1.state(g).seats.has('mD')).toBe(true);
    const ultimo = a2.msg(g, 'ultimo'); w.syncAll();
    anna.block(a2, { [g]: ultimo.id }); w.syncAll(); // frontiera che COMPRENDE addD
    log('F6a dopo blocco con frontiera che lo comprende', c1.state(g).events.get(addD.id)!.registry, [...c1.state(g).seats.keys()]);
    expect(c1.state(g).seats.has('mD')).toBe(false);
  });
  test('b) Annul + AcceptControl veri su tipo sconosciuto: C2 dice che Annul prevale, ma il gruppo resta in pausa', () => {
    const { w, g, anna, a1, a2, b1 } = trio();
    const buono = a2.msg(g, 'ok'); w.syncAll();
    const boh = a2.sign(g, 'registry', 'TipoFuturo', {}, []); w.syncAll();
    anna.block(a2, { [g]: buono.id }); w.syncAll();
    anna.acceptControl(a1, g, boh.id); w.syncAll();
    anna.annul(a1, g, boh.id); w.syncAll();
    log('F6b', b1.state(g).toUpdate, b1.state(g).events.get(boh.id));
    expect(b1.state(g).toUpdate).toEqual(['group']);
  });
});

describe('F2 in rete', () => {
  for (const conFalso of [false, true]) test(`relay finto, ${conFalso ? 'CON' : 'senza'} AcceptControl falso depositato dal telefono rubato prima del blocco`, () => {
    const t = rete();
    const buono = t.a2.msg(t.g, 'ultimo buono'); giro(t.all, t.g);
    const boh = t.a2.sign(t.g, 'registry', 'TipoFuturo', { x: 1 }, []);
    if (conFalso) t.a2.add(forge({ v: 1, groupId: t.g, signer: { kind: 'root', userId: t.anna.userId, rootPub: 'qualunque' }, deps: [], auth: t.a1.state(t.g).path[0], refs: [boh.id], family: 'registry', type: 'AcceptControl', schemaVersion: 1, payload: {} }));
    giro(t.all, t.g);
    t.anna.block(t.a2, { [t.g]: buono.id }, t.a1);
    giro([t.pa1, t.pb1, t.pb2, t.pc1], t.g);
    const st = t.b1.state(t.g);
    log('F2 rete', { conFalso, boh: st.events.get(boh.id)?.status, toUpdate: st.toUpdate, brunoPuoFirmare: t.pb1.canSign(t.g), carlaPuoFirmare: t.pc1.canSign(t.g) });
    expect(st.toUpdate).toEqual(conFalso ? ['group'] : []);
    expect(t.pb1.canSign(t.g)).toBe(!conFalso);
  });
});

describe('F7 Accept@2 firmato dalla radice di un ex membro', () => {
  test('con Accept@2 ammesso, un ex membro rimosso mette in pausa il gruppo', () => {
    const { w, g, a1, b1, c1, bruno } = trio();
    a1.setAllowed(g, ['Accept@2']); a1.removeMember(g, 'mB'); w.syncAll();
    expect(c1.state(g).currentMembers.includes(bruno.userId)).toBe(false);
    expect(c1.state(g).toUpdate).toEqual([]);
    const acc = bruno.rootSign(b1, g, 'members', 'Accept', {}, [a1.state(g).path[1]], { domain: 'service', schemaVersion: 2 }); w.syncAll();
    log('F7', c1.state(g).events.get(acc.id), c1.state(g).toUpdate);
    expect(c1.state(g).toUpdate).toEqual(['group']);
  });
});
```
