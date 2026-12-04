# Red Team 2, secondo giro — Quarantena, Membership e Saldi dopo la PR #10

**Data:** 4 dicembre 2026, 20:40 CET (Europe/Rome)
**Bersaglio:** `origin/main` a `d6494af` (post-PR #10), protocollo 0.7
**Esito:** 7 rilievi confermati con PoC (2 alti, 2 medi, 3 bassi), 1 catena informativa. Le correzioni `R-01` e `R-02` reggono sui casi per cui erano state scritte.
**Repository:** lasciato pulito, nessun commit né push. I PoC (29 test Vitest, tutti eseguiti e verdi su `main`) e il fuzz sono in appendice.

Rapporto precedente dello stesso filone (non modificato): `/cursor/stores/bc-01a23e15-dacc-7fc7-bb87-c702875e6cce/internal/rt2-quarantine-domain.md`.

## Sintesi

| ID | Gravità | Dove | Cosa succede | Verdetto fp-check |
|---|---|---|---|---|
| **RT2B-01** | **ALTO** | `M1`, `M2`, `K2(b)`, `K3` · `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:664-676, 719-721, 780` | Un `Leave` che omette le dipendenze, agganciato a un soggiorno anche già chiuso, mette in (b) gli atti passati del suo autore. I testimoni rilasciano il contenuto, ma `K3` toglie il ruolo per sempre: le conferme smettono di valere e gli annullamenti "definitivi" si disfano. Succede anche in un flusso onesto | Vero positivo. Il codice segue la specifica: il difetto è nella regola |
| **RT2B-02** | **ALTO** | `§9.2` (R-02) · `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:992-1004` | La clausola "oppure quel posto allora era vuoto" vale per chiunque occupi il posto in futuro. Il secondo titolare annulla, o fonde, pagamenti fatti prima del primo titolare: è il danno di `R-02` | Vero positivo. Conforme alla lettera della specifica, contrario al suo scopo dichiarato |
| **RT2B-03** | **MEDIO** | `I7`, `K2(a)`, `K3` | Un ex membro blocca il proprio telefono con frontiera "non accetto nulla" e poi rilascia con la radice solo gli atti che gli convengono: riscrive i saldi da solo, e nessun altro può rilasciare il motivo (a) | Conseguenza di `I7` non dichiarata |
| **RT2B-04** | **MEDIO** | `§17` · `/agent/repos/SaggiaDivisione/simulator/src/sim/invariants.ts:36-92` | `financeCheck` non vede: versione corrente sbagliata di una spesa, annullamenti illegittimi (non avrebbe scoperto `R-02`), pagamenti verso posti rimasti vuoti mai confermati, conferme firmate solo da un telefono bloccato | Vero positivo (oracolo debole, non regola) |
| **RT2B-05** | **BASSO** | `G1`, `§9.2` · `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:976-1005` | Conferme e annullamenti senza effetto non hanno stato né motivo: sono indistinguibili da quelli efficaci e non compaiono tra gli orfani | Vero positivo |
| **RT2B-06** | **BASSO** | `§13.2` · `/agent/repos/SaggiaDivisione/simulator/src/sim/riporto.ts:84` | `checkCarry` cade, o dà un falso allarme permanente, se un posto vecchio si chiama `constructor`, `__proto__` o `toString` | Vero positivo |
| **RT2B-07** | **BASSO** | `E9` · `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:703-704, 775, 837, 943` | Il dominio è un campo scelto da chi firma, non deriva dal tipo: una spesa con dominio sbagliato è valida ma non compare in nessun elenco; un tipo nuovo ammesso ferma tutto il gruppo invece della sola chat | Divergenza simulatore/specifica |
| Info | — | `K3` + `K1` | Catena `A7-04` + `R-09`: ex membro, estraneo e un testimone inconsapevole fanno entrare nei conti la spesa dell'estraneo | Stesso potere di `A7-04` (non accolto): solo documentata |

## Metodo

- **spec-to-code-compliance:** ho estratto i requisiti di `K1`-`K5`, `M1`-`M3`, `§9.1`, `§9.2`, `§13.2` e li ho confrontati riga per riga con `evaluate.ts` (livelli 3-4 e dominio), `riporto.ts`, `invariants.ts`. Nei livelli 3-4 e nelle regole di spese e pagamenti non ho trovato punti in cui il codice contraddice il testo; fa eccezione il dominio dichiarato (RT2B-07). I rilievi alti sono difetti della regola scritta, che il codice applica fedelmente.
- **differential-review:** ho riletto le modifiche della PR #10 a `buildObjects`, `regExcl`, `absent()`, `heldBy`, `financeCheck` cercando regressioni e casi non coperti dai test nuovi (`review-v07.test.ts`, `conti.test.ts`).
- **fp-check:** per ogni sospetto ho riformulato l'affermazione, cercato nella specifica e nelle decisioni se è voluto o dichiarato, e scritto un PoC. Ho scartato ciò che le decisioni danno già per "non accolto" (`R-08`, `R-09`, `R-10`, `A7-04`, `R-13`) quando non c'era potere in più.
- **Fuzz:** 3000 partite con ladri e 2526 `Accept` verificati con un oracolo di località (un `Accept` di motivo b/c cambia solo ciò che dipende dal suo bersaglio): nessuna violazione.

## Rilievi

### RT2B-01 [ALTO] — Un `Leave` che omette le dipendenze toglie il ruolo agli atti passati del suo autore

**Regola.** `M1` conta tra le chiusure di un intervallo "ogni Leave efficace il cui `auth` cade nell'intervallo"; `M2` chiede solo che l'autore sia membro nel proprio punto del registro; `K2(b)` mette in sospeso ogni evento che non è nel passato causale di tutte le chiusure; `K3` dice che un evento che ha avuto (b), comunque rilasciato, non esercita ruoli legati a un posto.

**Meccanismo** (`/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:664-676`, `719-721`, `780`). Il `Leave` non è mai in quarantena e non è bersaglio di `Accept`. Se è firmato con `auth` dentro un soggiorno (anche già chiuso da una rimozione o da un `Rebind`) e con `deps` vuote o scelte, diventa una chiusura in più. Tutti gli atti dell'autore che non stanno nel suo passato prendono (b). I testimoni li rilasciano quasi sempre, perché altri li avevano già citati, quindi non si vede nulla "in sospeso". Ma `roleSeat` è nullo: le sue conferme non confermano più e i suoi annullamenti non annullano più.

**Scenari provati.**

1. **F0a, ex membro.** Carla paga Bruno 500, Bruno conferma. Anna rimuove Bruno. Bruno firma da un altro telefono `Leave(auth = il suo AddMember, deps = [])`. Saldo prima: `mB −200, mC +500`. Dopo: `mB +300`, Carla a zero. `Accept` sul `Leave` o sulla conferma non cambia nulla; nessun altro può confermare, nemmeno un nuovo titolare del posto (`R-02`).
2. **F0b, annullamento disfatto.** Bruno aveva annullato il proprio doppione. Con `deps` che citano tutto tranne l'annullamento, il doppione torna a contare: da `mB +100` a `mB +200`. La specifica dice che `PaymentVoided` "è definitiva".
3. **F0c, identità sostituita.** Dopo `Rebind(mB → nuovo Bruno)`, chi ha le vecchie 24 parole aggiunge un telefono e firma il `Leave` tardivo: il nuovo Bruno si ritrova i 500 di credito e non può riconfermare. Rimedia solo un blocco firmato con la radice vecchia.
4. **F0e, flusso onesto, nessun attaccante.** Bruno conferma dal telefono 1 e subito dopo esce dal telefono 2, che non ha ancora la conferma. La conferma è testimoniata, ma il pagamento non conta più, in silenzio, e nessun `Accept` lo ripara.

**Perché non è voluto.** `T58` prevede il "Leave con auth vecchio" e dice che "i testimoni rilasciano ciò che gli altri avevano già visto": vale per il contenuto, non per i ruoli. `E5` vieta le regole che premiano l'omissione: qui chi dichiara di sapere meno ottiene di più. La risposta ad `A7-04` ("il rimosso ha lo stesso potere di prima, solo per poco tempo") non regge: questo potere non scade.

**Precondizione di consegna.** Un ex membro non scrive più sul relay del gruppo. Gli basta però pubblicare il `Leave` omissivo mentre esce (è ancora in lista), oppure che un membro o il relay lo inoltrino; un evento autentico e completo vale comunque sia arrivato (`§19`).

**Correzione proposta.**
- Un `Leave` conta come chiusura per `K2(b)` solo se l'intervallo è ancora aperto, oppure se sta nel passato causale dell'anello che lo chiude. Elimina F0a, F0b, F0c.
- Per l'intervallo aperto (F0e) serve una scelta di progetto: per esempio non togliere il ruolo agli atti in (b) per sola chiusura `Leave` quando sono rilasciati da un testimone, oppure permettere alla controparte di ridare il ruolo con un `Accept`.

### RT2B-02 [ALTO] — Residuo di `R-02`: la clausola "posto allora vuoto" vale per ogni titolare futuro

**Regola.** `§9.2`: conferma e annullamento valgono se chi firma "è proprio la persona che l'impronta della registrazione indica su quel posto, oppure quel posto allora era vuoto". Il codice (`heldBy`, `/agent/repos/SaggiaDivisione/simulator/src/core/evaluate.ts:992`) accetta `seen[posto] === null` per chiunque occupi il posto nel proprio punto del registro.

**Scenari provati.**

1. **F1a.** Posto senza app `mZ`. Carla registra `mC → mZ 500`, che conta subito (`M3`). Il posto va a Zed, poi Anna lo libera e lo dà a Dario. Dario annulla: Carla perde 500, il posto di Dario li guadagna. Zed, che c'era in mezzo, non c'entra.
2. **F1b, flusso onesto.** Carla registra mentre la sua replica vede ancora il posto vuoto; Zed conferma; dopo un `Rebind` Dario annulla. È l'esempio di `R-02`, con la sola differenza dell'impronta "nessuno".
3. **F1d.** Due pagamenti veri e distinti verso il posto senza app, entrambi contati (200). Dario li collega con `sameAs`: ne conta uno (100).
4. **F1c, controllo.** Con impronta "zed" il successore non annulla: `R-02` regge.

**Perché conta.** Tutti i pagamenti verso un partecipante senza app hanno impronta "nessuno": restano annullabili e fondibili da chiunque occuperà mai quel posto. La decisione motiva l'eccezione con la conferma da parte di chi arriva su un posto rimasto vuoto, non con l'annullamento da parte di successori lontani.

**Correzione proposta.** Per un posto con impronta "nessuno", legare il ruolo al primo titolare assegnato dopo il punto del registro della registrazione (la F di `M3`, o la prima assegnazione successiva), non a qualunque titolare.

### RT2B-03 [MEDIO] — Un ex membro riscrive i saldi bloccando il proprio telefono

**Scenario provato (F5).** Saldo `mB −400, mC +400`. Bruno, rimosso, firma `BlockDevice` del proprio telefono con frontiera sull'atto di nascita: conferme sparite, annullamenti disfatti, saldo `mB +100`. Poi con la radice fa `Accept` della sola registrazione che gli conviene: `mB +200`. Gli `Accept` di Anna e Carla sulla conferma non hanno effetto, perché il motivo (a) si rilascia solo tra i dispositivi dello stesso utente.

**Valutazione.** È `I7` applicata alla lettera, e la PR #10 (`V7-08`) ha reso consegnabile da solo il blocco di un ex membro, giustamente per il furto. Ma il protocollo non distingue furto e convenienza: un ex membro sceglie, per sempre e atto per atto, quali suoi atti passati contano. Non è tra i limiti dichiarati. Non vedo una correzione semplice; va almeno scritto nei limiti e mostrato dall'app ("Bruno ha ritirato N atti dopo essere uscito").

### RT2B-04 [MEDIO] — Punti ciechi di `financeCheck`

La decisione su `R-16` e `V7-12` dà il controllo indipendente per fatto. Con la stessa "prova del nove" di `conti.test.ts` (si trucca lo stato, i numeri tornano) il controllo tace in quattro casi:

| PoC | Stato truccato | Cosa non viene ricontrollato |
|---|---|---|
| F2a | `current` riportata alla versione prima di un `ExpenseEdited`; spesa eliminata data per viva | Teste e versione comune (`§9.1`): si fida di `x.current` e `x.deleted` |
| F2b | Registrazione segnata annullata senza un annullamento valido: è lo stato che produceva il difetto `R-02` | Chi ha firmato l'annullamento: si fida di `voided` |
| F2c | Pagamento verso un posto rimasto vuoto, mai confermato, dato per contato | Con impronta "nessuno" il sì è dato per buono senza cercare conferma né regola `M3` |
| F2d | Conferma firmata solo da un telefono bloccato, in sospeso (a), data per contata | Qualunque `PaymentConfirmed` del titolare vale, anche in sospeso o scartata |

**Conseguenza.** Le partite a caso non avrebbero scoperto `R-02`, e non scoprirebbero una regressione su versioni, annullamenti o blocchi. **Correzione:** nel modello indipendente ricalcolare teste e versione comune dai `refs`, e verificare per ogni annullamento e conferma firmatario, impronta e stato di quarantena.

### RT2B-05 [BASSO] — Conferme e annullamenti senza effetto non lasciano un motivo

**Provato (D4, F0e).** La conferma di Dario respinta da `R-02`, il suo annullamento respinto e la conferma di Bruno che ha perso il ruolo hanno in `events` la stessa vista di una conferma efficace (`evaluated`, nessun motivo) e non sono in `orphans`. Per le versioni la specifica chiede il motivo visibile; per conferme e annullamenti lo stato non offre nulla, e con `R-02` i casi sono più frequenti. **Correzione:** un elenco di atti senza effetto con il motivo ("non sei la persona dell'impronta", "ruolo perso (K3)", "riferimenti in più").

### RT2B-06 [BASSO] — `checkCarry` e i nomi di posto ereditati da `Object.prototype`

**Meccanismo** (`riporto.ts:84`): `oldSt.balances[cur] ?? {}` e `carried[cur] ?? {}` usano oggetti con prototipo.

- Un riporto in una valuta assente nel gruppo vecchio, scritto sui posti giusti, con creditore `constructor`: `BigInt(funzione)` lancia un'eccezione e il controllo incrociato cade invece di segnalare la differenza.
- Posto `constructor` a saldo zero in una valuta senza riporti: falso allarme permanente, per esempio `constructor JPY: nel gruppo vecchio 0, riportato function Object() { [native code] }`.

Provato con `constructor`, `__proto__`, `toString`; con un nome normale non succede. Altrove il progetto difende già questi nomi (`review-06.test.ts:187`). **Correzione:** `?? Object.create(null)` in entrambi i punti.

### RT2B-07 [BASSO] — Il dominio è dichiarato a mano

`E9` dice che il codice del tipo dichiara famiglia e dominio. Nel simulatore `domain` è un campo libero dell'intestazione e l'elenco dei tipi ammessi non lo comprende.

- **F4a.** `ExpenseCreated` con dominio `chat`, `PaymentRecorded` senza dominio, `ExpenseEdited` con dominio `service`: valide di base, senza motivi, ma assenti da spese, messaggi, registrazioni e orfani.
- **F4b.** Anna ammette `Sondaggio@1`. Firmato con dominio `chat` mette "da aggiornare" la chat; lo stesso tipo firmato da Bruno con dominio `service`, o senza dominio, mette "da aggiornare" tutto il gruppo. `E9` promette che solo il proprietario decide l'ampiezza della pausa.

**Correzione:** ricavare il dominio dal tipo (tabella fissa per i tipi noti, coppia tipo+dominio nell'elenco degli ammessi per quelli nuovi) e scartare o elencare come orfano un evento che dichiara un dominio diverso.

### Informativo — Catena `A7-04` + `R-09`

Provato: Bruno rimosso (Carla non lo sa ancora), un estraneo si firma da sé un `AddMember` e una spesa da 900, Bruno firma un `Accept` con `auth` vecchio, Carla scrive un messaggio qualunque. L'`Accept` è rilasciato dal testimone e rilascia la spesa dell'estraneo: `mA −900, mB +900` senza che un membro attuale abbia accettato consapevolmente. Bruno poteva ottenere lo stesso scrivendo lui la spesa (`A7-04`, non accolto), quindi non è potere in più.

## Superficie attaccata senza rilievi

| Bersaglio | Cosa ho provato | Esito |
|---|---|---|
| `R-01`, `Accept` non monotono | Fuzz di località su 2526 `Accept` (b/c) in 3000 partite con ladri, prima e dopo il rimedio; lettura di `calc1`, `regExcl`, `absent()` | Nessun caso in cui un `Accept` cambia un'altra spesa, un altro pagamento logico o fa passare un pagamento da contato a non contato. Unica eccezione attesa: `R-10` (`M3`) |
| `R-02`, riammissione | N1: stessa identità sullo stesso posto conferma; identità nuova no; stessa identità su altro posto no; `auth` vecchio non aiuta | Regge. Identità nuova e altro posto lasciano il pagamento "da confermare" (limite dichiarato) |
| `R-02`, attacco 2B (`V7-04`, `B7-03`) | N2: ladro sul telefono della proprietaria fa `Rebind`, il complice conferma una registrazione vecchia e una nuova; poi blocco con frontiera | Nulla del complice vale, né prima né dopo. Dopo il blocco torna valida solo la conferma firmata da Bruno, che è la sua |
| `R-02`, ex titolare | N3: annullamento con `auth` vecchio dopo la rimozione, rilasciato da testimone inconsapevole | Nessun ruolo (`K3`) |
| `sameAs` incrociati | Impronte diverse o parziali, ponte assente o in sospeso (lettura + test esistenti `R-01`) | Nessun collegamento indebito, salvo impronta "nessuno" (RT2B-02) |
| Limiti numerici | NUM: `10^12` e `10^12+1`, zeri iniziali, `"5\n"`, numeri non testo, `-0`, totale 0, quote duplicate, quote negative, decimali, 65 quote, `1e3`, 5000 cifre, valute `eur` e `toString` | Tutte escluse correttamente; saldi e `financeCheck` coerenti |
| `§9.1` | Madri di oggetti diversi, madre non versione, madre in sospeso, creazione con madri, eliminazione seguita da modifica (lettura) | Conforme. Solo un'etichetta imprecisa: la figlia di un'orfana risulta "madri di oggetti diversi" |
| `matchSeats`, `carryOver`, `debtsOf` | Riporti doppi, modificati, eliminati, in conflitto, etichetta alterata, titolare cambiato dopo il riporto (lettura + test esistenti) | Segnalati da `checkCarry`. Resta fuori dal controllo, per costruzione, una spesa ordinaria senza etichetta che compensa un riporto |

## Limiti di copertura

- Non ho eseguito l'intera suite né la campagna `fuzz` lunga del repository: solo i miei PoC e il mio fuzz.
- Il fuzz di località usa le mosse di `story.ts`: non genera voci malformate in quarantena, coperte solo dai test fissi di `R-01`.
- RT2B-01 e RT2B-03 sono provati sul valutatore (`World`, consegna diretta), non sul relay finto: la precondizione di consegna è descritta, non simulata.
- Fuori ambito e non toccati: registro (`C3`), trasporto, client `Phone`.

## Appendice A — PoC Vitest (29 test, verdi su `d6494af`, file rimosso)

Eseguito come `simulator/test/zz-rt2-tmp.test.ts` con `npx vitest run`.

```ts
// FILE TEMPORANEO RT2-2: da rimuovere
import { describe, expect, test } from 'vitest';
import { evaluate } from '../src/core/evaluate.js';
import { financeCheck, zeroSum } from '../src/sim/invariants.js';
import { carryOver, checkCarry, debtsOf, matchSeats } from '../src/sim/riporto.js';
import { World } from '../src/sim/world.js';
import { bal, suspended, trio, view } from './helpers.js';

const reg = (d: any, g: string, id: string) => d.state(g).registrations.find((r: any) => r.id === id)!;
const payOf = (d: any, g: string, id: string) => d.state(g).payments.find((p: any) => p.registrations.includes(id))!;

describe('F1: clausola "posto allora vuoto" di R-02', () => {
  test('F1a: il SECONDO titolare annulla un pagamento M3 fatto prima del PRIMO titolare', () => {
    const { w, g, a1, c1 } = trio();
    a1.addMember(g, 'mZ'); w.syncAll();
    const R = c1.pay(g, 'mC', 'mZ', 500); w.syncAll();
    expect(bal(a1, g)).toEqual({ mC: '500', mZ: '-500' }); // M3: conta appena registrato
    const zed = w.user('zed'), z1 = zed.addDevice();
    a1.addMember(g, 'mZ', zed); w.syncAll();
    expect(bal(a1, g)).toEqual({ mC: '500', mZ: '-500' });
    z1.msg(g, 'ciao'); w.syncAll();
    a1.removeMember(g, 'mZ'); w.syncAll();
    const dario = w.user('dario'), d1 = dario.addDevice();
    a1.addMember(g, 'mZ', dario); w.syncAll();
    const V = d1.void(g, R.id); w.syncAll();
    expect(suspended(a1, g, V.id)).toBe('');
    expect(reg(a1, g, R.id).voided).toBe(true);
    expect(bal(a1, g)).toEqual({});
    const st = a1.state(g);
    expect([...zeroSum(st), ...financeCheck(st, a1.store.values())]).toEqual([]);
  });
  test('F1b: flusso onesto: Carla registra mentre il posto è ancora vuoto (replica in ritardo), Bruno conferma, poi Dario subentra e annulla', () => {
    const { w, g, a1, b1, c1, bruno } = trio();
    // mB nasce con Bruno in trio(): uso un posto nuovo mZ creato vuoto e poi dato a zed
    a1.addMember(g, 'mZ'); w.syncAll();
    const zed = w.user('zed'), z1 = zed.addDevice();
    const R = c1.pay(g, 'mC', 'mZ', 500); // Carla non ha ancora visto l'assegnazione
    a1.addMember(g, 'mZ', zed); // F non conosce R
    w.syncAll();
    expect(payOf(a1, g, R.id).counts).toBe(false); // regole normali: serve la conferma
    z1.confirm(g, R.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mC: '500', mZ: '-500' });
    const dario = w.user('dario'), d1 = dario.addDevice();
    a1.rebind(g, 'mZ', dario); w.syncAll();
    d1.void(g, R.id); w.syncAll();
    expect(reg(a1, g, R.id).voided).toBe(true);
    expect(bal(a1, g)).toEqual({}); // Carla perde 500: è il danno di R-02
    void b1; void bruno;
  });
  test('F1c controllo: con impronta "zed" il successore NON annulla (R-02 regge)', () => {
    const { w, g, a1, c1 } = trio();
    a1.addMember(g, 'mZ'); w.syncAll();
    const zed = w.user('zed'), z1 = zed.addDevice();
    a1.addMember(g, 'mZ', zed); w.syncAll();
    const R = c1.pay(g, 'mC', 'mZ', 500); w.syncAll();
    z1.confirm(g, R.id); w.syncAll();
    const dario = w.user('dario'), d1 = dario.addDevice();
    a1.rebind(g, 'mZ', dario); w.syncAll();
    d1.void(g, R.id); w.syncAll();
    expect(reg(a1, g, R.id).voided).toBe(false);
    expect(bal(a1, g)).toEqual({ mC: '500', mZ: '-500' });
  });
});

describe('NEG: tentativi di bypass R-02 che NON riescono', () => {
  test('N1: riammissione stessa identità stesso posto conferma; identità nuova no; altro posto no', () => {
    for (const mode of ['same', 'newid', 'otherseat'] as const) {
      const { w, g, a1, b1, c1, bruno } = trio();
      const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
      a1.removeMember(g, 'mB'); w.syncAll();
      let dev = b1;
      if (mode === 'same') a1.addMember(g, 'mB', bruno);
      else if (mode === 'newid') { const b2u = w.user('bruno2'); dev = b2u.addDevice(); a1.addMember(g, 'mB', b2u); }
      else a1.addMember(g, 'mB2', bruno);
      w.syncAll();
      const C = dev.confirm(g, R.id); w.syncAll();
      expect(suspended(a1, g, C.id)).toBe('');
      expect(payOf(a1, g, R.id).counts).toBe(mode === 'same');
      // e con auth vecchio (dentro il primo soggiorno)?
      const C2 = dev.confirm(g, R.id, undefined, { auth: a1.state(g).path[1] }); w.syncAll();
      void C2;
      expect(payOf(a1, g, R.id).counts).toBe(mode === 'same');
    }
  });
  test('N2 (attacco 2B): ladro sul telefono della proprietaria fa Rebind, il complice conferma/annulla; dopo il blocco nulla vale; la conferma di Bruno scritta nel mondo del ladro vale dopo il blocco', () => {
    const { w, g, a1, a2, b1, c1, anna } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const front = a2.last.get(g)?.id;
    const dario = w.user('dario'), d1 = dario.addDevice();
    const rb = a2.rebind(g, 'mB', dario); w.syncAll();
    const C = d1.confirm(g, R.id);
    const R2 = c1.pay(g, 'mC', 'mB', 70); w.syncAll(); // impronta: dario
    const C2 = d1.confirm(g, R2.id);
    const Cb = b1.confirm(g, R.id, undefined, { auth: a1.state(g).path.at(-2)! }); // Bruno, col registro di prima
    w.syncAll();
    expect(payOf(a1, g, R.id).counts).toBe(false); // R-02: dario non è la persona dell'impronta
    expect(payOf(a1, g, R2.id).counts).toBe(true);
    anna.block(a2, front ? { [g]: front } : { [g]: a1.state(g).path[0] }, a1); w.syncAll();
    expect(view(a1, g, rb.id).registry).toBe('transparent');
    expect(reg(a1, g, R2.id).excluded).toMatch(/non applicabile/);
    expect(payOf(a1, g, R2.id).counts).toBe(false);
    expect(payOf(a1, g, R.id).counts).toBe(true); // la conferma di Bruno ora vale: è la sua
    expect(suspended(a1, g, Cb.id)).toBe('');
    void C; void C2;
    expect(bal(a1, g)).toEqual({ mB: '-500', mC: '500' });
  });
  test('N3: ex titolare con auth vecchio, anche con testimone inconsapevole, non conferma né annulla', () => {
    const { w, g, a1, b1, c1 } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const C0 = b1.confirm(g, R.id); w.syncAll();
    expect(payOf(a1, g, R.id).counts).toBe(true);
    const old = a1.state(g).path.at(-1)!;
    a1.removeMember(g, 'mB'); // Carla non lo sa ancora
    const V = b1.void(g, R.id, { auth: old });
    w.sync(b1, c1);
    c1.msg(g, 'testimone inconsapevole'); w.syncAll();
    expect(view(a1, g, V.id).rawReasons).toEqual(['b']);
    expect(suspended(a1, g, V.id)).toBe(''); // rilasciato dal testimone
    expect(reg(a1, g, R.id).voided).toBe(false);
    void C0;
  });
});

describe('F1d: il successore fonde due pagamenti M3 distinti', () => {
  test('due pagamenti veri verso il posto senza app, contati entrambi; il secondo titolare li collega: ne conta uno', () => {
    const { w, g, a1, c1 } = trio();
    a1.addMember(g, 'mZ'); w.syncAll();
    const R1 = c1.pay(g, 'mC', 'mZ', 100), R2 = c1.pay(g, 'mC', 'mZ', 100); w.syncAll();
    expect(bal(a1, g)).toEqual({ mC: '200', mZ: '-200' });
    const zed = w.user('zed'); zed.addDevice();
    a1.addMember(g, 'mZ', zed); w.syncAll();
    a1.rebind(g, 'mZ', w.user('dario')); const d1 = w.users.at(-1)!.addDevice(); w.syncAll();
    d1.confirm(g, R1.id, R2.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mC: '100', mZ: '-100' });
  });
});

describe('F2: punti ciechi di financeCheck (prova del nove)', () => {
  test('F2a: versione corrente sbagliata di una spesa (ExpenseEdited ignorata): nessun allarme', () => {
    const { w, g, a1, b1 } = trio();
    const v1 = b1.expense(g, 'mB', 300, { mA: 300 });
    b1.editExpense(g, [v1.id], 'mB', 200, { mA: 200 }); w.syncAll();
    const st = a1.state(g);
    expect(st.balances.EUR).toEqual({ mA: '-200', mB: '200' });
    st.expenses[0].current = v1.id; // il valutatore "dimentica" la modifica
    st.balances.EUR = { mA: '-300', mB: '300' };
    expect([...zeroSum(st), ...financeCheck(st, a1.store.values())]).toEqual([]);
    // e anche: spesa eliminata data per viva
    const t = trio();
    const x = t.b1.expense(t.g, 'mB', 300, { mA: 300 }); t.b1.deleteExpense(t.g, [x.id]); t.w.syncAll();
    const s2 = t.a1.state(t.g);
    expect(s2.balances.EUR).toBeUndefined();
    s2.expenses[0].current = x.id; s2.expenses[0].deleted = false; (s2.balances as any).EUR = { mA: '-300', mB: '300' };
    expect(financeCheck(s2, t.a1.store.values())).toEqual([]);
  });
  test('F2b: annullamento inesistente/illegittimo (il difetto R-02 di prima): nessun allarme', () => {
    const { w, g, a1, b1, c1 } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); b1.confirm(g, R.id); w.syncAll();
    const dario = w.user('dario'), d1 = dario.addDevice();
    a1.rebind(g, 'mB', dario); w.syncAll();
    d1.void(g, R.id); w.syncAll();
    const st = a1.state(g);
    expect(st.balances.EUR).toEqual({ mB: '-500', mC: '500' }); // R-02 corretto: l'annullamento di Dario non vale
    // stato che avrebbe prodotto il valutatore PRIMA della correzione R-02
    st.registrations.find((r) => r.id === R.id)!.voided = true;
    st.payments[0].counts = false;
    delete (st.balances as any).EUR;
    expect([...zeroSum(st), ...financeCheck(st, a1.store.values())]).toEqual([]);
  });
  test('F2c: pagamento verso un posto rimasto vuoto, mai confermato, dato per contato: nessun allarme', () => {
    const { w, g, a1, c1 } = trio();
    a1.removeMember(g, 'mB'); w.syncAll();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const st = a1.state(g);
    expect(st.payments[0].counts).toBe(false);
    expect(st.registrations[0].excluded).toBeUndefined();
    st.payments[0].counts = true; (st.balances as any).EUR = { mB: '-500', mC: '500' };
    expect(financeCheck(st, a1.store.values())).toEqual([]);
    void R;
  });
  test('F2d: conferma firmata solo dal ladro (telefono bloccato, in sospeso): dato per contato, nessun allarme', () => {
    const { w, g, a1, b1, b2, c1, bruno } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const C = b2.confirm(g, R.id); w.syncAll(); // b2 è rubato
    bruno.block(b2, { [g]: a1.state(g).path[0] }, b1); w.syncAll();
    const st = a1.state(g);
    expect(suspended(a1, g, C.id)).toBe('a');
    expect(st.payments[0].counts).toBe(false);
    st.payments[0].counts = true; (st.balances as any).EUR = { mB: '-500', mC: '500' };
    expect(financeCheck(st, a1.store.values())).toEqual([]);
  });
});

describe('F3: checkCarry con posti dal nome "constructor"/"__proto__"', () => {
  function due(seat: string) {
    const w = new World();
    const anna = w.user('anna'), bruno = w.user('bruno'), carla = w.user('carla');
    const a1 = anna.addDevice(), b1 = bruno.addDevice(), c1 = carla.addDevice();
    const g = a1.createGroup('mA'); a1.addMember(g, seat, bruno); a1.addMember(g, 'mC', carla); w.syncAll();
    const g2 = b1.createGroup('n1'); b1.addMember(g2, 'n2', carla); b1.addMember(g2, 'n3', anna); w.syncAll();
    return { w, a1, b1, c1, g, g2 };
  }
  for (const seat of ['constructor', '__proto__', 'toString']) {
    test(`posto vecchio "${seat}": riporto in una valuta assente nel gruppo vecchio -> il controllo cade`, () => {
      const t = due(seat);
      t.c1.expense(t.g, 'mC', 90, { [seat]: 90 } as any, 'EUR', { seen: t.c1.state(t.g).holdersAt(t.c1.state(t.g).path.at(-1)!, ['mC', seat]) }); t.w.syncAll();
      const oldSt = t.c1.state(t.g);
      const { map, unmatched } = matchSeats(oldSt, t.c1.state(t.g2));
      expect(unmatched).toEqual([]);
      carryOver(t.b1, t.g2, t.g, oldSt, map); t.w.syncAll();
      expect(checkCarry(t.g, t.c1.state(t.g), t.c1.state(t.g2), t.c1.store.values(), map)).toEqual([]);
      // Bruno aggiunge un riporto finto in USD, scritto sui posti giusti
      t.b1.sign(t.g2, 'members', 'ExpenseCreated', { payer: 'n1', total: '5', currency: 'USD', shares: [{ member: 'n2', amount: '5' }],
        seen: t.b1.state(t.g2).holdersAt(t.b1.state(t.g2).path.at(-1)!, ['n1', 'n2']), carry: { groupId: t.g, creditor: seat, debtor: 'mC' } }, [], { domain: 'expenses' });
      t.w.syncAll();
      expect(() => checkCarry(t.g, t.c1.state(t.g), t.c1.state(t.g2), t.c1.store.values(), map)).toThrow();
    });
    test(`posto vecchio "${seat}" a saldo zero in una valuta senza riporti -> falso allarme permanente`, () => {
      const t = due(seat);
      const x = t.c1.expense(t.g, 'mC', 90, { [seat]: 90 } as any, 'JPY', { seen: t.c1.state(t.g).holdersAt(t.c1.state(t.g).path.at(-1)!, ['mC', seat]) });
      t.c1.deleteExpense(t.g, [x.id]);
      t.c1.sign(t.g, 'members', 'ExpenseCreated', { payer: 'mC', total: '90', currency: 'JPY', shares: [{ member: 'mC', amount: '90' }, { member: seat, amount: '0' }], seen: t.c1.state(t.g).holdersAt(t.c1.state(t.g).path.at(-1)!, ['mC', seat]) }, [], { domain: 'expenses' });
      t.w.syncAll();
      const oldSt = t.c1.state(t.g);
      expect(debtsOf(oldSt.balances)).toEqual([]); // niente da riportare
      const { map } = matchSeats(oldSt, t.c1.state(t.g2));
      const diff = checkCarry(t.g, oldSt, t.c1.state(t.g2), t.c1.store.values(), map);
      console.log(seat, diff);
      expect(diff.length).toBeGreaterThan(0);
    });
  }
  test('controllo: con un nome normale non succede', () => {
    const t = due('mB');
    t.c1.sign(t.g, 'members', 'ExpenseCreated', { payer: 'mC', total: '90', currency: 'JPY', shares: [{ member: 'mC', amount: '90' }, { member: 'mB', amount: '0' }], seen: t.c1.state(t.g).holdersAt(t.c1.state(t.g).path.at(-1)!, ['mC', 'mB']) }, [], { domain: 'expenses' });
    t.w.syncAll();
    const oldSt = t.c1.state(t.g);
    expect(checkCarry(t.g, oldSt, t.c1.state(t.g2), t.c1.store.values(), matchSeats(oldSt, t.c1.state(t.g2)).map)).toEqual([]);
  });
});

describe('F4: dominio dichiarato a mano', () => {
  test('F4a: ExpenseCreated/PaymentRecorded con dominio sbagliato o assente: valide di base, in nessun elenco, e fanno da testimone', () => {
    const { w, g, a1, b1, c1 } = trio();
    const seen = a1.state(g).holdersAt(a1.state(g).path.at(-1)!, ['mA', 'mB']);
    const e1 = b1.sign(g, 'members', 'ExpenseCreated', { payer: 'mB', total: '300', currency: 'EUR', shares: [{ member: 'mA', amount: '300' }], seen }, [], { domain: 'chat' });
    const e2 = b1.sign(g, 'members', 'PaymentRecorded', { from: 'mA', to: 'mB', amount: '300', currency: 'EUR', seen }, [], {});
    const e3 = b1.sign(g, 'members', 'ExpenseEdited', { payer: 'mB', total: '300', currency: 'EUR', shares: [{ member: 'mA', amount: '300' }], seen }, [e1.id], { domain: 'service' });
    w.syncAll();
    const st = a1.state(g);
    for (const e of [e1, e2, e3]) {
      expect(st.events.get(e.id)).toMatchObject({ status: 'evaluated', baseValid: true, opaque: false, activeReasons: [] });
      expect(st.expenses.some((x) => x.versions.some((v) => v.id === e.id))).toBe(false);
      expect(st.messages.some((x) => x.versions.some((v) => v.id === e.id))).toBe(false);
      expect(st.registrations.some((x) => x.id === e.id)).toBe(false);
      expect(st.orphans.some((x) => x.id === e.id)).toBe(false);
    }
    expect(st.toUpdate).toEqual([]);
    void c1;
  });
  test('F4b: tipo nuovo ammesso dalla proprietaria; un membro lo firma con dominio "service" (o senza): si ferma TUTTO il gruppo invece della sola chat', () => {
    const { w, g, a1, b1 } = trio();
    a1.setAllowed(g, ['Sondaggio@1']); w.syncAll();
    b1.sign(g, 'members', 'Sondaggio', {}, [], { domain: 'chat' }); w.syncAll();
    expect(a1.state(g).toUpdate).toEqual(['chat']);
    const t = trio();
    t.a1.setAllowed(t.g, ['Sondaggio@1']); t.w.syncAll();
    t.b1.sign(t.g, 'members', 'Sondaggio', {}, [], { domain: 'service' }); t.w.syncAll();
    expect(t.a1.state(t.g).toUpdate).toEqual(['group']);
    const u = trio();
    u.a1.setAllowed(u.g, ['Sondaggio@1']); u.w.syncAll();
    u.b1.sign(u.g, 'members', 'Sondaggio', {}, [], {}); u.w.syncAll();
    expect(u.a1.state(u.g).toUpdate).toEqual(['group']);
  });
});

describe('D4: conferme/annullamenti senza effetto non lasciano traccia del motivo', () => {
  test('la conferma respinta da R-02 ha la stessa "vista" di una conferma efficace e non è tra gli orfani', () => {
    const { w, g, a1, b1, c1 } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const ok = b1.confirm(g, R.id); w.syncAll();
    const dario = w.user('dario'), d1 = dario.addDevice();
    a1.rebind(g, 'mB', dario); w.syncAll();
    const R2 = c1.pay(g, 'mC', 'mB', 70, 'EUR', { seen: R.h.payload.seen, auth: R.h.auth! }); w.syncAll(); // registrata "ai tempi di Bruno"
    const no = d1.confirm(g, R2.id); const noV = d1.void(g, R.id); w.syncAll();
    const st = a1.state(g);
    expect(payOf(a1, g, R2.id).counts).toBe(false);
    const strip = (v: any) => ({ ...v, id: 0, user: 0 });
    expect(strip(st.events.get(no.id))).toEqual(strip(st.events.get(ok.id)));
    expect(strip(st.events.get(noV.id))).toEqual(strip(st.events.get(ok.id)));
    expect(st.orphans).toEqual([]);
  });
});

describe('NUM: limiti numerici', () => {
  test('importi, quote, valute ai bordi', () => {
    const { w, g, a1, b1 } = trio();
    const seen = a1.state(g).holdersAt(a1.state(g).path.at(-1)!, ['mA', 'mB']);
    const mk = (total: any, shares: any, currency: any = 'EUR') => b1.sign(g, 'members', 'ExpenseCreated', { payer: 'mB', total, currency, shares, seen }, [], { domain: 'expenses' });
    const good = [mk('1000000000000', [{ member: 'mA', amount: '1000000000000' }]), mk('5', [{ member: 'mA', amount: '5' }, { member: 'mB', amount: '0' }])];
    const bad = [
      mk('1000000000001', [{ member: 'mA', amount: '1000000000001' }]), mk('05', [{ member: 'mA', amount: '5' }]), mk('5', [{ member: 'mA', amount: '05' }]),
      mk('5\n', [{ member: 'mA', amount: '5' }]), mk(5, [{ member: 'mA', amount: '5' }]), mk('5', [{ member: 'mA', amount: 5 }]), mk('-0', [{ member: 'mA', amount: '0' }]),
      mk('0', [{ member: 'mA', amount: '0' }]), mk('5', [{ member: 'mA', amount: '3' }, { member: 'mA', amount: '2' }]), mk('5', [{ member: 'mA', amount: '6' }, { member: 'mB', amount: '-1' }]),
      mk('5', [{ member: 'mA', amount: '5' }], 'eur'), mk('5', [{ member: 'mA', amount: '5' }], 'toString'), mk('5', [{ member: 'mA', amount: '2.5' }, { member: 'mB', amount: '2.5' }]),
      mk('5', [{ member: 'mA', amount: '5' }, ...Array.from({ length: 64 }, () => ({ member: 'mB', amount: '0' }))]), mk('1e3', [{ member: 'mA', amount: '1000' }]),
      mk('9'.repeat(5000), [{ member: 'mA', amount: '9'.repeat(5000) }]),
    ];
    w.syncAll();
    const st = a1.state(g);
    for (const e of good) expect(st.expenses.find((x) => x.id === e.id)!.current).toBe(e.id);
    for (const e of bad) expect(st.expenses.find((x) => x.id === e.id)!.current).toBe(null);
    expect(st.balances.EUR).toEqual({ mA: '-1000000000005', mB: '1000000000005' });
    expect([...zeroSum(st), ...financeCheck(st, a1.store.values())]).toEqual([]);
  });
});

describe('F0: Leave tardivo con auth vecchio = chiusura retroattiva', () => {
  test('F0a: Bruno, RIMOSSO, firma un Leave agganciato al suo vecchio soggiorno: le sue conferme perdono il ruolo, i pagamenti ricevuti non contano più; nessun rimedio', () => {
    const { w, g, a1, b1, b2, c1, addB, bruno } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const C = b1.confirm(g, R.id); w.syncAll();
    const x = b1.expense(g, 'mB', 300, { mA: 300 }); w.syncAll();
    c1.msg(g, 'ho visto tutto'); w.syncAll();
    a1.removeMember(g, 'mB'); w.syncAll();
    expect(bal(a1, g)).toEqual({ mA: '-300', mB: '-200', mC: '500' });
    expect(view(a1, g, C.id).rawReasons).toEqual([]);
    // dopo la rimozione: Leave da un altro telefono, auth = il suo AddMember, nessuna dipendenza dichiarata
    const L = b2.leave(g, { auth: addB.id, deps: [] }); w.syncAll();
    const st = a1.state(g);
    expect(view(a1, g, L.id).leaveEffective).toBe(true);
    expect(st.intervals.find((i) => i.user === bruno.userId)!.closures).toContain(L.id);
    expect(view(a1, g, C.id).rawReasons).toEqual(['b']);
    expect(view(a1, g, C.id).activeReasons).toEqual([]); // il testimone rilascia il contenuto...
    expect(payOf(a1, g, R.id).counts).toBe(false); // ...ma il ruolo no (K3): il pagamento non conta più
    expect(suspended(a1, g, x.id)).toBe(''); // la spesa in cui Bruno è creditore resta
    expect(bal(a1, g)).toEqual({ mA: '-300', mB: '300' }); // Carla ha perso 500, il posto di Bruno li ha riguadagnati
    expect([...zeroSum(st), ...financeCheck(st, a1.store.values())]).toEqual([]);
    // rimedi: Accept sul Leave non esiste; Accept sulla conferma non ridà il ruolo; nessun altro può confermare (R-02)
    a1.accept(g, L.id); a1.accept(g, C.id); const C2 = a1.confirm(g, R.id); w.syncAll();
    expect(payOf(a1, g, R.id).counts).toBe(false);
    // nemmeno riammettendo qualcun altro sul posto
    const dario = w.user('dario'), d1 = dario.addDevice();
    a1.addMember(g, 'mB', dario); w.syncAll(); d1.confirm(g, R.id); w.syncAll();
    expect(payOf(a1, g, R.id).counts).toBe(false);
    void C2;
  });
  test('F0b: annullamento "dis-annullato": il doppione che Bruno aveva annullato torna a contare (saldo raddoppiato a suo favore)', () => {
    const { w, g, a1, b1, b2, c1, addB } = trio();
    // Bruno paga Carla 100; lo registrano tutti e due; Carla (chi riceve) non collega; Bruno annulla il suo doppione
    const Rb = b1.pay(g, 'mB', 'mC', 100); w.syncAll();
    c1.confirm(g, Rb.id);
    const Rc = c1.pay(g, 'mB', 'mC', 100); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '200', mC: '-200' });
    const V = b1.void(g, Rb.id); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '100', mC: '-100' });
    a1.removeMember(g, 'mB'); w.syncAll();
    // Leave tardivo che "conosce" tutto tranne l'annullamento: cita come dipendenza l'evento prima dell'annullamento
    b2.leave(g, { auth: addB.id, deps: [Rb.id] }); w.syncAll();
    expect(view(a1, g, V.id).rawReasons).toEqual(['b']);
    expect(view(a1, g, Rb.id).rawReasons).toEqual([]);
    expect(reg(a1, g, Rb.id).voided).toBe(false);
    expect(bal(a1, g)).toEqual({ mB: '200', mC: '-200' });
    void Rc;
  });
  test('F0c: identità vecchia sostituita con Rebind (24 parole perse o rubate): chi ha le vecchie parole aggiunge un telefono e firma il Leave tardivo', () => {
    const { w, g, a1, b1, c1, addB, bruno } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    b1.confirm(g, R.id); w.syncAll();
    c1.msg(g, 'visto'); w.syncAll();
    const bruno2 = w.user('bruno-nuovo'), n1 = bruno2.addDevice();
    a1.rebind(g, 'mB', bruno2); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-500', mC: '500' });
    const ladro = bruno.addDevice({ slot: 3, name: 'ladro' }); // con le 24 parole vecchie
    w.sync(a1, ladro);
    const L = ladro.leave(g, { auth: addB.id, deps: [] }); w.syncAll();
    expect(view(a1, g, L.id).leaveEffective).toBe(true);
    expect(bal(a1, g)).toEqual({}); // il nuovo Bruno si ritrova i 500 di credito, Carla li perde
    n1.confirm(g, R.id); w.syncAll();
    expect(payOf(a1, g, R.id).counts).toBe(false); // e il nuovo Bruno non può riconfermare (R-02)
    // bloccare il telefono "ladro" rimedia, ma serve la radice vecchia: chi ha perso le 24 parole non può
    bruno.block(ladro, {}, a1); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-500', mC: '500' });
  });
  test('F0d controllo: senza Leave tardivo la rimozione non tocca nulla; un Leave che cita tutto non tocca nulla', () => {
    const { w, g, a1, b1, b2, c1, addB } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    b1.confirm(g, R.id); w.syncAll();
    a1.removeMember(g, 'mB'); w.syncAll();
    b2.leave(g, { auth: addB.id }); w.syncAll(); // deps = tutte le teste
    expect(bal(a1, g)).toEqual({ mB: '-500', mC: '500' });
  });
});

describe('F0e: caso onesto', () => {
  test('Bruno conferma dal telefono 1 e subito dopo esce dal telefono 2 (non ancora sincronizzato): la conferma è testimoniata ma il pagamento non conta più', () => {
    const { w, g, a1, b1, b2, c1 } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();
    const C = b1.confirm(g, R.id);
    const L = b2.leave(g); // b2 non ha ancora la conferma
    w.syncAll();
    c1.msg(g, 'ok'); w.syncAll();
    expect(view(a1, g, L.id).leaveEffective).toBe(true);
    expect(view(a1, g, C.id).rawReasons).toEqual(['b']);
    expect(payOf(a1, g, R.id).counts).toBe(false);
    a1.accept(g, C.id); w.syncAll();
    expect(suspended(a1, g, C.id)).toBe('');
    expect(payOf(a1, g, R.id).counts).toBe(false);
    expect(a1.state(g).orphans).toEqual([]);
  });
});

describe('F5: ritiro retroattivo dei propri atti con un blocco del proprio telefono (I7)', () => {
  test('ex membro: blocco "non accetto nulla" -> conferme sparite, annullamenti disfatti; poi Accept con la radice solo su ciò che gli conviene', () => {
    const { w, g, a1, b1, c1, bruno } = trio();
    const R = c1.pay(g, 'mC', 'mB', 500); w.syncAll();           // Carla paga Bruno
    const C = b1.confirm(g, R.id);                                 // Bruno conferma
    const Rb = b1.pay(g, 'mB', 'mC', 100); w.syncAll();           // Bruno paga Carla, registrato da tutti e due
    c1.confirm(g, Rb.id); const Rc = c1.pay(g, 'mB', 'mC', 100); w.syncAll();
    const V = b1.void(g, Rb.id); w.syncAll();                     // Bruno annulla il suo doppione
    expect(bal(a1, g)).toEqual({ mB: '-400', mC: '400' });
    a1.removeMember(g, 'mB'); w.syncAll();
    const cg = a1.state(g).path[0];
    bruno.block(b1, { [g]: cg }, a1); w.syncAll();                // l'ex membro blocca il proprio telefono
    expect(suspended(a1, g, C.id)).toBe('a');
    expect(bal(a1, g)).toEqual({ mB: '100', mC: '-100' });        // resta solo Rc: +100 a Bruno
    bruno.rootAccept(a1, g, Rb.id); w.syncAll();                   // riattiva solo la sua registrazione (non l'annullamento, non la conferma)
    expect(suspended(a1, g, Rb.id)).toBe('');
    expect(suspended(a1, g, V.id)).toBe('a');
    expect(bal(a1, g)).toEqual({ mB: '200', mC: '-200' });        // da -400 a +200
    // nessun altro può rilasciare il motivo (a)
    a1.accept(g, C.id); c1.accept(g, C.id); w.syncAll();
    expect(suspended(a1, g, C.id)).toBe('a');
    const st = a1.state(g);
    expect([...zeroSum(st), ...financeCheck(st, a1.store.values())]).toEqual([]);
    void Rc;
  });
});

describe('CATENA: A7-04 + R-09 (valutata, stesso potere di A7-04)', () => {
  test('ex membro + estraneo + testimone inconsapevole: la spesa dell\'estraneo entra nei conti', () => {
    const { w, g, a1, b1, c1 } = trio();
    const old = a1.state(g).path.at(-1)!;
    const seen = a1.state(g).holdersAt(old, ['mA', 'mB']);
    a1.removeMember(g, 'mB'); // Carla non lo sa ancora
    const zed = w.user('zed'), z1 = zed.addDevice();
    w.sync(b1, z1);
    z1.addMember(g, 'mQ', zed, { auth: old });
    const fake = z1.expense(g, 'mB', 900, { mA: 900 }, 'EUR', { seen, auth: old });
    w.sync(z1, b1);
    const acc = b1.accept(g, fake.id, false, { auth: old });
    w.sync(b1, c1);
    c1.msg(g, 'ciao'); w.syncAll();
    expect(view(a1, g, acc.id).rawReasons).toEqual(['b']);
    expect(suspended(a1, g, acc.id)).toBe('');
    console.log('catena:', view(a1, g, fake.id), bal(a1, g));
  });
});
```

## Appendice B — Fuzz di località degli `Accept` (verde con `RT2_RUNS=3000`, file rimosso)

```ts
// FILE TEMPORANEO RT2-2: da rimuovere
import fc from 'fast-check';
import { test } from 'vitest';
import { evaluate, type GroupState } from '../src/core/evaluate.js';
import { financeCheck, zeroSum } from '../src/sim/invariants.js';
import { remedy, runStory, settle, type Move } from '../src/sim/story.js';
import type { Ev } from '../src/core/types.js';

const runs = Number(process.env.RT2_RUNS ?? 300);
const n = fc.nat(40);
const kind = (weight: number, ...ks: number[]) => ({ weight, arbitrary: fc.constantFrom(...ks) });
const k = fc.oneof(kind(30, 0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 6, 7, 9, 16, 16, 16), kind(12, 12), kind(2, 17), kind(22, 11), kind(10, 10), kind(3, 13), kind(14, 20, 21, 21, 22, 23, 24, 25), kind(3, 15));
const move = fc.record({ k, a: n, b: n, c: n, d: n });
const story = (maxLength: number) => fc.array(move, { minLength: 10, maxLength, size: 'max' });

const J = (x: unknown) => JSON.stringify(x);
function snap(st: GroupState) {
  return { bal: J(st.balances), exp: new Map(st.expenses.map((x) => [x.id, J(x)])), reg: new Map(st.registrations.map((x) => [x.id, J(x)])), pay: st.payments };
}
let checked = 0;
function locality(evs: Ev[], g: string, s: ReturnType<typeof runStory>, ownerDev: any): string[] {
  const out: string[] = [];
  const st = evaluate(evs, g);
  const A = snap(st);
  const byId = new Map(evs.map((e) => [e.id, e]));
  const cands = [...st.events.values()].filter((v) => v.activeReasons?.length && !v.activeReasons.includes('a') && v.user !== s.owner.userId);
  for (const v of cands.slice(0, 8)) {
    const t = byId.get(v.id)!;
    if (t.h.type === 'Accept') continue;
    const acc = ownerDev.accept(g, v.id, false, { detached: true });
    const st2 = evaluate([...evs, acc], g);
    if (st2.events.get(acc.id)?.activeReasons?.length || st2.events.get(acc.id)?.status !== 'evaluated') continue;
    checked++;
    const B = snap(st2);
    const fin = [...zeroSum(st2), ...financeCheck(st2, [...evs, acc])];
    if (fin.length) out.push('FIN dopo Accept: ' + fin.join('; '));
    const sameMap = (a: Map<string, string>, b: Map<string, string>, except?: string) => { for (const [k2, x] of a) if (k2 !== except && b.get(k2) !== x) return false; return a.size === b.size; };
    const ty = t.h.type;
    const dom = t.h.domain;
    if (dom === 'expenses' && ['ExpenseCreated', 'ExpenseEdited', 'ExpenseDeleted'].includes(ty)) {
      const obj = st.expenses.find((x) => x.versions.some((y) => y.id === t.id))?.id;
      if (!sameMap(A.reg, B.reg) || J(A.pay) !== J(B.pay)) out.push(`Accept di ${ty} cambia i pagamenti`);
      if (!sameMap(A.exp, B.exp, obj)) out.push(`Accept di ${ty} cambia un'altra spesa`);
      if (!obj && A.bal !== B.bal) out.push(`Accept di ${ty} orfana cambia i saldi`);
    } else if (dom === 'expenses' && ty === 'PaymentRecorded') {
      if (!sameMap(A.exp, B.exp)) out.push('Accept di registrazione cambia le spese');
      if (!sameMap(A.reg, B.reg, t.id)) out.push('Accept di registrazione cambia un\'altra registrazione');
      const pa = A.pay.filter((p) => !p.registrations.includes(t.id)), pb = B.pay.filter((p) => !p.registrations.includes(t.id));
      if (J(pa) !== J(pb)) out.push('Accept di registrazione cambia un altro pagamento logico');
      const ra = A.pay.find((p) => p.registrations.includes(t.id))!, rb = B.pay.find((p) => p.registrations.includes(t.id))!;
      const m3 = !!st.seats.get(String(t.h.payload?.to))?.createdWithoutUser;
      if (J(ra.registrations) !== J(rb.registrations) || (ra.confirmed !== rb.confirmed && !(m3 && !ra.confirmed)) || (ra.counts && !rb.counts)) out.push('Accept di registrazione: gruppo/conferma cambiati o conta->non conta');
      const before = st.registrations.find((r) => r.id === t.id)!.excluded;
      if (before !== 'in sospeso' && A.bal !== B.bal) out.push(`Accept di registrazione "${before}" cambia i saldi`);
    } else {
      if (A.bal !== B.bal || !sameMap(A.exp, B.exp) || !sameMap(A.reg, B.reg) || J(A.pay) !== J(B.pay)) out.push(`Accept(b/c) di ${ty} [${v.rawReasons}] cambia conti/pagamenti`);
    }
  }
  return out;
}

async function play(moves: Move[], users: number) {
  await new Promise((r) => setImmediate(r));
  const s = runStory(moves, { users, thieves: true });
  const all = settle(s);
  const ownerDev = s.owner.addDevice({ slot: 4, name: 'owner-heal' });
  all.add(ownerDev.addDeviceEvent);
  ownerDev.add(...all.store.values());
  let v = locality([...all.store.values()], s.g, s, ownerDev);
  remedy(s, all);
  ownerDev.add(...all.store.values());
  v = v.concat(locality([...all.store.values()], s.g, s, ownerDev));
  if (v.length) throw new Error([...new Set(v)].join('\n') + '\n--- partita ---\n' + s.log.join('\n'));
}

test('RT2 fuzz: località di Accept(b/c)', async () => {
  await fc.assert(fc.asyncProperty(story(70), fc.integer({ min: 3, max: 5 }), (m, u) => play(m, u)), { numRuns: runs, seed: 424242 });
  console.log('Accept verificati:', checked);
}, 3_600_000);
```
