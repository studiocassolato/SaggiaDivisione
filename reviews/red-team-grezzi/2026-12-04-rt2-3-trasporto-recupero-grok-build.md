# Red Team Unità 3 — Trasporto, Relay, Caselle e Keystore

**Target:** SaggiaDivisione, `origin/main` post-PR #10 (`d6494af`).
**Ambito:** `simulator/src/sim/relay.ts`, `client.ts`, `keystore.ts` (S0–S9, I9, §10–§13, §19).
**Metodo:** rilettura completa (`PROTOCOL.md`, `REGOLE_CONSOLIDATE.md`, decisioni review v0.7, `SIMULATORE_RISULTATI.md`, `audit-context.md`, test di trasporto) + skill Trail of Bits `differential-review`, `sharp-edges`, `fp-check`.
**Baseline:** 270 test deterministici verdi su `main` (4 file *random* falliti solo perché manca il pacchetto `fast-check` — non pertinente).

## In breve

Due difetti **nuovi** nel codice di trasporto, ciascuno dimostrato da un PoC Vitest **eseguito e verificato** contro `main` (file temporaneo `simulator/test/_rt23_poc.test.ts`, 3 test verdi, poi rimosso — `git status` pulito a fine lavoro).

| ID | Gravità | File | Difetto |
|---|---|---|---|
| **RT23-A** | **CRITICO** | `relay.ts` `reserve()` | Un solo co-membro malevolo blocca **per sempre** la casella dello storico di un dispositivo bersaglio prenotando con un contatore gonfiato. Nessun rinnovo, nessun silenzio da coprire: aggira interamente la fairness di turno (V7-07/R-14, T88). DoS permanente del recupero S7. |
| **RT23-B** | **MEDIO/ALTO** | `relay.ts` `depositIdentity()` | Il limite "8 AddDevice / 30 giorni" (S0, §19) si aggira **bloccando ogni dispositivo appena aggiunto**: i device bloccati non contano nel limite, quindi `add 8 → block 8 → add 8 …` all'infinito, a orologio fermo. Crescita non limitata della catena d'identità sul relay = DoS di memoria; sfruttabile anche da un **ex-membro** (`everListed`). |

Le altre superfici indicate (keystore/SigningApp I9, outbox S6, farewell/invite, checkpoint >8 `erasable`, catene lunghe/cap 64 KB) sono state attaccate: nessun nuovo difetto riproducibile oltre a quanto già dichiarato nei limiti/review. Dettaglio nella sezione "Falsi allarmi / limiti già dichiarati".

---

## RT23-A [CRITICO] — `reserve()`: contatore gonfiato blocca la casella per sempre

**File:** `simulator/src/sim/relay.ts:324-360` (`reserve`).

### Causa radice
Il primissimo controllo di `reserve` confronta il contatore dichiarato dal chiamante con quello della prenotazione in corso, e **rifiuta prima** di qualunque logica di turno o di scadenza:

```327:328:simulator/src/sim/relay.ts
    const before = this.s.reservations.get(target);
    if (before && counter < before.counter) return no('richiesta più vecchia di quella in corso');
```

Il `counter` è passato dal chiamante (`help()` usa `c.counter`, il contatore del checkpoint del richiedente) e **non è legato crittograficamente né verificato** contro il checkpoint realmente pubblicato dal bersaglio. Un co-membro può dichiarare `counter = 1_000_000_000`.

Conseguenze:
1. Dopo la prenotazione gonfiata, ogni risposta onesta usa il contatore reale (piccolo, cresce di 1 a ogni `publishCheckpoint`) → `counter < before.counter` → rifiuto immediato con `'richiesta più vecchia di quella in corso'`, **senza mai raggiungere** la logica di `lapsed`/turno/10 minuti/60 secondi (righe 331-359).
2. Le prenotazioni **non scadono mai da sole**: `expire()` (righe 256-268) non tocca `this.s.reservations`. Nessun avanzamento di tempo le libera.
3. L'attaccante **non deve inviare nulla** in casella né ricollegarsi: basta la singola chiamata `reserve`.

Questo contraddice direttamente la garanzia dichiarata in S7/§18 e provata da T88: *"chi dichiara 'rispondo io' e poi tace ritarda gli altri di un minuto, non di più"*. Qui il silenzio dura in eterno. È esattamente la classe di difetto che le correzioni V7-07/R-14 dovevano chiudere, ma quelle agiscono sul ramo di turno che qui viene scavalcato.

### Impatto
Un singolo co-membro malevolo (o un dispositivo compromesso di un membro) nega **permanentemente** lo storico (S7) a un dispositivo nuovo/rientrante preso di mira: il recupero resta bloccato ("non verificabile, nessuna fonte") finché esiste quella prenotazione, cioè per sempre. Attacco a costo nullo, non rilevabile dal relay (il contatore è un numero lecito).

### PoC (eseguito, verde su `main`)
Due test, entrambi verdi:
- l'attaccante (Carla) prenota `b2` con `counter = 1e9`; Anna onesta con `counter = 1/50/99` è sempre rifiutata; dopo `advance(365 giorni)` ancora rifiutata; `mailboxSize(target) === 0`.
- impatto reale: un dispositivo recuperato `b3` (depositato sul relay) ha la casella bloccata allo stesso modo; `help()` onesto non consegna mai.

```ts
const target = t.b2.deviceId;
expect(t.r1.reserve(sess(t.c1, t.r1), target, 1_000_000_000).ok).toBe(true);
expect(t.r1.reserve(sess(t.a1, t.r1), target, 1)).toMatchObject({ ok: false, why: 'richiesta più vecchia di quella in corso' });
t.net.clock.advance(365 * DAY);
expect(t.r1.reserve(sess(t.a1, t.r1), target, 99)).toMatchObject({ ok: false, why: 'richiesta più vecchia di quella in corso' });
expect(t.r1.mailboxSize(target)).toBe(0);
```

### fp-check
TRUE POSITIVE. Non è un limite dichiarato: §18/§19 non prevedono questo vettore; la specifica promette l'opposto (ritardo ≤ 1 minuto). Non richiede relay disonesto: l'attaccante è un normale co-membro autenticato. Nessuna scadenza lo risolve.

### Fix consigliato
- Legare la prenotazione al checkpoint realmente pubblicato dal bersaglio: il relay conosce `checkpoints.get(target)` → accettare `reserve` solo con `counter <= contatore del checkpoint corrente del richiedente` (o ignorare del tutto il `counter` dichiarato e usare quello letto dal relay).
- In alternativa/aggiunta: far scadere le prenotazioni in `expire()` (es. decadono dopo `reservationWait` di inattività a prescindere dal confronto di contatore), così il ramo di turno non è mai scavalcato in modo permanente.

---

## RT23-B [MEDIO/ALTO] — `depositIdentity()`: bypass del limite 8 AddDevice/30gg via blocco immediato

**File:** `simulator/src/sim/relay.ts:141-149` (ramo `AddDevice`).

### Causa radice
Il conteggio del limite esclude gli AddDevice il cui dispositivo è *attualmente bloccato*:

```143:149:simulator/src/sim/relay.ts
      const after = evalIdentity([...chain.values(), e]);
      if (!after.devices.get(e.id)!.blocks.length) {
        if (this.s.idTimes.filter((t) => t.user === s.userId && t.kind === 'add' && t.at > since && !blocked(t.target)).length >= LIMITS.addDevicePer30d) return no('troppi AddDevice in 30 giorni');
        this.s.idTimes.push({ user: s.userId, kind: 'add', target: e.id, at: this.clock.now });
      }
```

L'intento (S0) è legittimo: *"l'AddDevice di un dispositivo già bloccato passa sempre"*, così chi ridiposita una catena lunga (sala d'attesa, relay che ha perso i dati) non resta fuori. Ma `blocked(t.target)` è valutato **sullo stato corrente della catena**: appena un `add` precedente viene "coperto" da un `BlockDevice`, smette di contare. Poiché **il primo blocco di un dispositivo è sempre accettato** (righe 155-159), l'attaccante alterna `AddDevice` e `BlockDevice` dello stesso device e ripristina la quota a ogni giro.

Ciclo: `add 8 → block quegli 8 → add altri 8 → block → …`, **a orologio fermo**. Nessun limite effettivo sul numero di AddDevice depositabili in 30 giorni.

### Impatto
S0 dichiara esplicitamente *"Non esiste un tetto a vita"* allo storage d'identità e si affida ai limiti di frequenza (trasporto, §19) per limitarne la crescita. Il relay conserva ogni `AddDevice`+`BlockDevice` valido senza rimuoverlo (unica eccezione: catena di sala d'attesa mai entrata in lista). Il bypass rende la crescita **non limitata** → DoS di memoria sul relay. Sfruttabile da qualsiasi membro, e — grazie a `everListed`/`wasListed` (righe 121-122) — anche da un **ex-membro** che il relay continua a "conoscere" per sempre.

### PoC (eseguito, verde su `main`)
Partendo da `rete()`, Carla deposita a raffica finché il relay rifiuta per il limite, blocca i device accettati, e ricomincia — tre raffiche consecutive senza avanzare l'orologio depositano ≥21 AddDevice (≥22 in catena), contro il tetto dichiarato di 8/30gg.

```ts
const burst = () => { const acc=[]; for(;;){ const {d,r}=addDev(); if(r.ok){acc.push(d);continue;} expect(r).toMatchObject({ok:false,why:'troppi AddDevice in 30 giorni'}); break; } return acc; };
const primi = burst(); for (const d of primi) expect(t.r1.depositIdentity(carla.block(d,{})).ok).toBe(true);
const secondi = burst(); for (const d of secondi) expect(t.r1.depositIdentity(carla.block(d,{})).ok).toBe(true);
const terzi = burst();
expect(primi.length+secondi.length+terzi.length).toBeGreaterThanOrEqual(21);
```

### fp-check
TRUE POSITIVE come *bypass di un limite di trasporto*, non come problema di validità (gli eventi restano autentici). Il limite 8/30gg esiste proprio per bloccare questa crescita (§19, "trasporto"); il codice lo rende inefficace. Gravità MEDIO/ALTO: richiede essere (stato) membro e produce storage lineare nell'impegno dell'attaccante, ma a costo di tempo nullo e senza tetto, su una struttura dichiaratamente senza tetto a vita.

### Fix consigliato
Contare nel limite 30gg **ogni** `AddDevice` depositato, indipendentemente dal fatto che il device risulti poi bloccato (o contare gli AddDevice *distinti per target* a prescindere dallo stato di blocco). Mantenere l'eccezione legittima solo per la ri-deposizione di una catena **già esistente** (id già noto: ramo `chain.has(e.id)` alle righe 136-137, che infatti esce subito e non consuma quota), non per device nuovi mai visti.

---

## Falsi allarmi / limiti già dichiarati (fp-check)

- **Keystore/SigningApp (I9):** la tabella `startup()` è robusta. Dopo un ripristino DB vecchio, `restore()` mantiene i `counters` (keystore): a `startup`, `db < c` → `'non firmare'`; `db > c` senza transazione che lo spieghi → `'non firmare'`; crash tra passo 1 e 2 → `'completa il passo 2'`. La seconda difesa (`incoming()`/checkpoint proprio) è best-effort ma il contatore keystore chiude il caso. Niente fork né falsa paralisi riproducibili. Nessun difetto nuovo.
- **`reserve` keep-alive ogni <60s + rinnovo turno:** monopolizzazione temporanea già coperta a livello di protocollo (RT3-07) e mitigata da V7-07; distinta e meno grave di RT23-A (che è *permanente e senza upkeep*). Non ri-sollevata come nuova.
- **`postMailbox` + `dropMailbox`:** se il relay finto *scarta* una busta la quota resta contata (`mailboxUsed` incrementato, busta non in box → mai liberata). È comportamento di un relay **disonesto simulato** (guasto iniettato nei test), non un abuso lato client: FALSO ALLARME come difetto di protocollo.
- **Checkpoint >8 `erasable` mancanti / cap 64 KB / catene lunghe:** comportamento conforme a V7-09 e ai limiti §18 ("Checkpoint in gruppi longevi", "Buste vecchie dopo rimozione"). `checkpointBody` tronca le teste del dispositivo che biforca e lo segnala; `covers` gestisce `noErasableFrom`. Nessuna nuova desincronizzazione riproducibile oltre il già dichiarato.
- **Outbox riaperta al cambio membri / farewell / invite dopo Rebind:** `pull()` riapre gli eventi non più replicati (C7-03) e `farewell()` deduplica via `farewelled`; gli inviti sono verificati per firma di membro attuale non scaduto (test esistenti). Nessun riuso riproducibile nuovo.

## Verifica finale
- PoC eseguiti: 3/3 verdi contro `main` (file temporaneo, poi rimosso).
- `git status` **pulito** a fine lavoro; nessuna modifica lasciata, nessun push su `main`.
