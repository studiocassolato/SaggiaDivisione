# Red Team 4 — Crittografia reale, formato wire e conformità specifica/codice (SaggiaDivisione 0.7, `main` @ `d6494af`, dopo la PR #10)

*4 dicembre 2026. Report correlati (non modificati): `/cursor/stores/bc-01a23e15-dacc-7fc7-bb87-c702875e6cce/internal/rt1-core-registry.md`, `rt2-quarantine-domain.md`, `rt3-transport-fuzzing.md` nella stessa cartella.*

Abbreviazioni dei percorsi:

- **P** = `/agent/repos/SaggiaDivisione/docs/PROTOCOL.md`
- **RC** = `/agent/repos/SaggiaDivisione/docs/REGOLE_CONSOLIDATE.md`
- **DEC** = `/agent/repos/SaggiaDivisione/reviews/2026-12-04-protocol-v0.7-review-decisioni.md`
- **SIM** = `/agent/repos/SaggiaDivisione/simulator/src`

## 1. Esito

Ho trovato 22 rilievi: 5 alti, 10 medi, 7 bassi. Sei sono riprodotti con un test Vitest sul simulatore (tutti verdi, codice in appendice); gli altri sono difetti della specifica, che il simulatore non può eseguire perché non ha crittografia vera né formato dei byte.

I tre più gravi per chi scriverà l'app:

1. **Il codice breve di S8 non è legato all'invito e l'hash lento non ha parametri** (C-01). Chi conosce lo `userId` della vittima può cercare un'identità con lo stesso codice senza limiti di tempo, e una tabella calcolata una volta vale per tutte le vittime. Il codice breve della strada B (§12), che protegge l'aggiunta di un dispositivo, non ha proprio una lunghezza (C-02).
2. **La parte fissa del payload che non corrisponde a `payloadHash` non ha una regola** (W-01). Se un'implementazione la tratta come "evento scartato", un membro fa scartare a catena eventi buoni e le repliche divergono. Il simulatore non lo può provare: tiene il payload dentro l'intestazione.
3. **Gli orologi** (S-02). Scadenze assolute con valore predefinito uguale al massimo: basta un millisecondo di anticipo dell'orologio del telefono e buste, riepiloghi e inviti predefiniti sono rifiutati. Il simulatore usa un orologio unico per tutti.

Limiti di questo lavoro:

- Non ho eseguito il workflow multi-agente della skill `spec-to-code-compliance`: il confronto è fatto a mano, regola per regola, in un solo contesto.
- L'analizzatore di `constant-time-analysis` non gira su questo progetto (errore `TS5042` con il `tsconfig`), e `uv` non è installato. La valutazione dei canali temporali in §6 è manuale.
- Le affermazioni sul comportamento di libsodium (C-03, C-04, T-03) vengono dalla documentazione che ricordo, non da una prova: vanno confermate con un test su libsodium vero.
- `git status` su `main` è pulito; i file temporanei (`simulator/test/zz-rt4.test.ts`, `simulator/node_modules`) sono stati rimossi. La suite esistente passa: 292 test.

## 2. Tabella dei rilievi

| # | Gravità | Rilievo | Prova |
|---|---|---|---|
| C-01 | Alto | Codice breve S8: non salato, hash lento senza parametri, precalcolabile | Analisi + codice |
| C-02 | Alto | Codice breve della strada B (§12): lunghezza e derivazione non definite | Analisi |
| C-03 | Alto | `encKey` senza prova di possesso né validazione: una chiave di ordine basso fa fallire i wrap di tutti | Analisi (da confermare su libsodium) |
| W-01 | Alto | Parte fissa che non corrisponde a `payloadHash`: nessuna regola, rischio di scarto a catena | Analisi |
| S-02 | Alto | Scadenze assolute e predefinito uguale al massimo: un millisecondo di anticipo e tutto è rifiutato | PoC P4 |
| S-01 | Medio (critico se copiato nell'app) | Il telefono firma un messaggio opaco scelto dal relay: il relay ottiene la firma di un evento | PoC P1 |
| C-04 | Medio | Criteri di accettazione Ed25519 non fissati: implementazioni diverse giudicano "autentico" in modo diverso | Analisi |
| C-05 | Medio | Derivazione dalle 24 parole non definita: stesse parole, identità diverse | Analisi |
| C-06 | Medio | Identità del relay non definita; nel registro è un testo libero | Analisi + codice |
| C-07 | Medio | Dopo una perdita dati del relay, un ex membro rimette una vecchia lista con contatore 0 | PoC P2 |
| C-08 | Medio | Richiesta d'ingresso non firmata, invito non revocabile, `controlHead` senza uso | PoC P6 + codice |
| C-09 | Medio | Campi firmati degli oggetti non-evento non elencati; prova di possesso non legata all'utente | Analisi |
| W-02 | Medio | Profilo CBOR incompleto: ordine delle chiavi, tag, UTF-8, `null` contro assente | Analisi |
| W-04 | Medio | Dimensioni senza tetto: busta, catena d'identità (coppie blocco+aggiunta illimitate), limiti E8 assenti nel codice | PoC P3 |
| S-03 | Medio | Regole dichiarate "eseguite" ma assenti dal simulatore e non elencate in §18 | Codice |
| C-10 | Basso | Busta: nessun impegno sulla chiave, tipo di oggetto fuori dal dato associato, verifica della firma esterna non definita | Analisi |
| C-11 | Basso | Backup non autenticato; troncamento; elenco relay fuori dalla regola sugli indirizzi | Analisi |
| C-12 | Basso | Chiavi delle frontiere `H(groupId‖nonce)`: non nascondono nulla al relay; §11 sottostima ciò che il relay vede | Analisi |
| W-03 | Basso | `canon`: `900n` e `"900"` danno lo stesso `eventId` e la stessa firma, due repliche divergono | PoC P5 |
| W-05 | Basso | Contatori e interi senza intervallo definito | Analisi |
| S-04 | Basso | Contraddizioni tra documenti (RC contro P, numeri dei test) | Citazioni |
| T-01…T-06 | Basso | Trappole d'implementazione (keystore, memoria JS, build di libsodium.js, confronto di date tra orologi diversi) | Analisi |

## 3. Crittografia e primitive

### C-01 [Alto] Codice breve di S8: 40 bit bastano solo se il codice è legato all'invito e l'hash è definito

- **Dove.** P:411 ("un codice breve che il client del proprietario ricava da sé dallo userId della richiesta… almeno 40 bit… ricavato con un hash lento"), RC:155, DEC:86 (R-18.3). Codice: `SIM/sim/client.ts:549`, `static codeOf(userId) { return H('code', userId).slice(0, 10); }`.
- **Cosa non va.**
  1. Il codice dipende **solo** dallo `userId`. Lo `userId` di una persona è noto in anticipo a ogni suo co-membro e a ogni relay che conserva la sua catena (S0, P:351). L'attaccante non deve aspettare la richiesta della vittima: la finestra di 7 giorni dell'invito non limita la ricerca.
  2. Senza un sale per invito la ricerca si fa **una volta per tutti**: una tabella da 2^40 identità indicizzata per codice (circa 17–35 TB) dà un'identità con lo stesso codice di chiunque, per sempre. Una tabella parziale da 2^30 costa mille volte meno e riesce una volta su 1024.
  3. "Hash lento" non ha algoritmo né parametri. Ordini di grandezza per 2^40 tentativi: con Argon2id da 64 MiB (circa 75 ms a tentativo) servono circa 2.600 anni-core, cioè alcune centinaia di migliaia di dollari di calcolo a noleggio; con PBKDF2 o un hash iterato senza memoria, le GPU riducono il costo di due o tre ordini di grandezza. Sono stime mie, non misure.
  4. Nel simulatore il codice è SHA-256 troncato: veloce e non salato. La regola "hash lento" non è eseguita.
- **Scenario.** Mallory è co-membro di Bruno in un altro gruppo, quindi conosce `userId_B`. Calcola con calma un'identità `M'` con `code(M') = code(B)`. Quando Anna invita Bruno e Mallory intercetta l'invito (P:411 lo ammette), Mallory presenta la richiesta con `M'`. Anna legge a voce il codice con Bruno: coincide. Se il relay è complice, la richiesta vera di Bruno non compare nemmeno.
- **Perché le difese esistenti non bastano.** Il passaggio da 24 a 40 bit alza il costo di un fattore 65.536, ma lascia tempo illimitato e riuso della tabella. Il QR con l'impronta intera (P:411) è sicuro, ma è un'alternativa, non l'obbligo.
- **Correzione.** `code = troncamento(Argon2id(sale = inviteId ‖ groupId, input = userId ‖ deviceId della richiesta))` con parametri scritti nella specifica e vettori di test. Così la ricerca parte solo quando l'invito è noto e dura al massimo quanto l'invito. Valutare 50–60 bit (10–12 caratteri), che costano poco a chi legge a voce.

### C-02 [Alto] Strada B (§12): il codice breve che protegge l'aggiunta di un dispositivo non è definito

- **Dove.** P:443 ("confronta il codice breve mostrato dai due schermi"); `/agent/repos/SaggiaDivisione/docs/GUIDA_AUTENTICAZIONE.md:54-57`. DEC:86 ha corretto solo S8.
- **Cosa non va.** Né lunghezza né derivazione. Qui un tentativo costa una coppia di chiavi (decine di microsecondi), non un hash lento. La richiesta di arruolamento può viaggiare come **testo** (P:443 "come QR o testo"): se passa da una chat o dagli appunti, chi la intercetta la sostituisce.
- **Scenario.** L'utente copia la richiesta dal computer al telefono con un messaggio. L'attaccante la sostituisce con le proprie chiavi, scelte perché il codice breve coincida (con 24 bit: pochi secondi). L'utente vede codici uguali, digita le 24 parole, la radice firma l'`AddDevice` dell'attaccante. L'attaccante ha un dispositivo valido dell'utente: legge tutti i gruppi, e se il ruolo è "principale" scrive il registro dei gruppi di cui la vittima è proprietaria.
- **Impatto.** Più grave di C-01: non entra un estraneo in un gruppo, si aggiunge un dispositivo all'identità.
- **Correzione.** Stesso schema di C-01 con un sale scelto dal telefono fidato e mostrato nel QR di ritorno, oppure confronto dell'impronta intera via QR nei due sensi e nessun percorso "testo" senza codice lungo.

### C-03 [Alto] `encKey` senza prova di possesso e senza validazione

- **Dove.** P:126 (I2: "La prova di possesso è la firma del dispositivo… sulle proprie due chiavi pubbliche"), P:364 (S3: wrap "sempre a tutti"). Codice: `SIM/core/evaluate.ts:95` verifica solo `H('enroll', signPub)`; `encKey` e chiave di recupero non esistono nel simulatore. Già segnalato in parte come R-18.2 (DEC:86: "opinione senza danno concreto"). Qui c'è il danno concreto.
- **Cosa non va.** La firma Ed25519 su `(signKey ‖ encKey)` dimostra il possesso della chiave di firma, non dello scalare X25519. La specifica non dice che `encKey` debba essere un punto valido. Con libsodium, `crypto_box_seal` verso una chiave di ordine basso (per esempio 32 byte a zero) fallisce, perché il segreto condiviso risulta nullo.
- **Scenario.** Mallory, membro qualunque, firma con la propria radice un `AddDevice` con `encKey = 0…0`. Il dispositivo è valido e attivo (I5). Da quel momento ogni mittente del gruppo deve produrre un wrap per quella chiave: in libsodium.js la chiamata lancia un'eccezione. Se il client non la isola wrap per wrap, **nessuno riesce più a pubblicare** in quel gruppo, e nemmeno a scrivere checkpoint (S5, cifrati per tutti i dispositivi attivi).
- **Rischio di divergenza.** Se un'implementazione decide da sé di rifiutare l'`AddDevice` con `encKey` non valida e un'altra no, le due non concordano su quali dispositivi esistono, quindi su slot, "in eccesso" e accesso (I5).
- **Correzione.** Rendere regola di validità di I2, uguale per tutti: `encKey` e chiave di recupero di 32 byte, non di ordine basso (elenco esplicito dei punti rifiutati). Il mittente salta e segnala un wrap che fallisce. Legare la prova di possesso anche a `userId`, `slot` e ruolo (vedi C-09).

### C-04 [Medio] Criteri di accettazione delle firme Ed25519 non fissati

- **Dove.** P:91 (E2), P:688 (§18: "Verifica Ed25519 rigorosa in libsodium" tra le verifiche da fare), P:479 ("Il linguaggio del relay non è fissato").
- **Cosa non va.** Le librerie Ed25519 non accettano le stesse firme nei casi limite: chiave pubblica di ordine basso, `R` non canonico, equazione con o senza cofattore. Qui "autentico" è una regola di consenso: decide se un evento esiste.
- **Scenario.** Un membro registra un dispositivo con `signPub` di ordine basso. Per una libreria permissiva qualunque messaggio verifica con una firma banale; libsodium la rifiuta. Un relay scritto in un altro linguaggio ammette quel dispositivo e conta le sue buste; i client non lo vedono. Oppure il contrario su eventi di gruppo: un client permissivo valuta un evento che gli altri scartano, e lo stato diverge senza che i checkpoint lo mostrino come lacuna risolvibile.
- **Correzione.** Scrivere in E2 i criteri esatti (codifica canonica di `A` e `R`, rifiuto dei punti di ordine basso, `S < L`, equazione senza cofattore, cioè il comportamento predefinito di libsodium) e includere nei vettori di test della specifica i casi limite noti (Wycheproof, "ed25519-speccheck").

### C-05 [Medio] Derivazione dalle 24 parole non definita

- **Dove.** P:36 ("frase mnemonica di 24 parole in stile BIP39"), P:124 (I1: "con contesti distinti"), P:688.
- **Cosa non va.** Non sono fissati: lista di parole e lingua, normalizzazione Unicode, uso del checksum, se si parte dall'entropia o dal seme BIP39 (che richiede PBKDF2-HMAC-SHA512, assente da libsodium), funzione di derivazione e contesti per la chiave radice e per la chiave di recupero X25519. Il simulatore usa `keypair('root/' + nome)` (`SIM/sim/world.ts:62`).
- **Conseguenza.** Due versioni dell'app, o app e strumento di recupero, che scelgono diversamente danno **un'altra identità dalle stesse parole**. Per l'utente è una perdita totale e definitiva (§13). Non è un attacco, è la trappola più costosa del documento.
- **Correzione.** Fissare: 256 bit di entropia dalle parole (lista inglese, checksum verificato), poi una derivazione di libsodium con due contesti scritti per esteso, e vettori di test parole → `userId` → chiave pubblica di recupero.

### C-06 [Medio] Identità del relay non definita

- **Dove.** P:353 (challenge "legata all'identità del relay"), P:356 (la lista firma "identità del relay"), P:163 e P:206 (nel registro i relay sono "testi"), P:425 (manifest: "indirizzo e chiave pubblica"), P:444 (elenco iniziale: "hostname e chiave pubblica"). Codice: `relayId` è una stringa (`SIM/sim/relay.ts:25`, `:209`); `SetRelays` confronta le stringhe con `includes` (`SIM/core/evaluate.ts:628-632`).
- **Cosa non va.**
  1. Se l'identità è il solo indirizzo, chi controlla il DNS o ottiene un certificato per quel nome diventa "il relay": riceve autenticazioni e metadati, e accetta le vecchie liste firmate per quel nome (vedi C-07). Un gruppo vive anni; un dominio scade.
  2. Se l'identità comprende una chiave, il registro non la contiene: `SetRelays` non può cambiarla né fissarla.
  3. C8 è una regola di consenso basata sull'uguaglianza di testi. Senza forma canonica, `https://relay.example`, `https://relay.example/`, `HTTPS://RELAY.example:443` e la forma con punto finale sono relay diversi per chi confronta byte e lo stesso relay per chi normalizza. "Condivide almeno un relay" e "toglie un relay" (solo radice) danno allora esiti diversi su implementazioni diverse: registro divergente.
- **Correzione.** Definire l'identità del relay come (forma canonica dell'indirizzo, chiave pubblica), scriverla così nel registro, confrontare byte per byte e rifiutare al livello 0 le forme non canoniche. La challenge e la lista firmano quella coppia.

### C-07 [Medio] Riuso di una vecchia "prima lista" dopo una perdita dati del relay — PoC P2

- **Dove.** P:355 ("La prima lista ha contatore 0 e nessuna lista precedente"), P:360 ("se il relay non ha più alcuna lista… rimette scheda e lista da zero"; "Non pubblica mai da solo… una lista che toglie utenti"), P:456 ("Relay perso"). Codice: `SIM/sim/relay.ts:209-252` (`publishList` non richiede sessione; la prima lista è accettata se ha contatore 0 e firma di un dispositivo principale attivo).
- **Scenario riprodotto.**
  1. Il relay perde i dati. Anna rimette scheda e lista da zero: contatore 0, utenti Anna, Bruno, Carla. Carla, membro, la legge.
  2. Anna rimuove Carla e pubblica la lista 1 senza di lei. Carla non accede più.
  3. Il relay perde di nuovo i dati. Carla arriva per prima e ripresenta la lista del passo 1, con la catena d'identità di Anna. Il relay la accetta: è una prima lista valida.
  4. Anna si ricollega. Il suo client vede che la lista giusta toglierebbe un utente e, per regola, non la pubblica da solo. Carla resta ammessa finché Anna non conferma a mano.
- **Impatto.** Carla non apre le buste nuove (i wrap seguono il registro), ma legge il registro delle buste e i metadati, scrive buste e caselle, deposita identità. Ogni lista con contatore 0 mai firmata resta riusabile per sempre finché il dispositivo che l'ha firmata è attivo.
- **Perché le difese non bastano.** Il contatore protegge solo finché il relay ricorda. L'hash dell'anello del registro nella lista è opaco per il relay.
- **Correzione.** Una lista "da zero" su un relay che non ha stato deve essere firmata dalla radice, oppure portare una scadenza breve; in alternativa il client del proprietario tratta "lista con contatore più basso dell'ultimo visto da me" come ripubblicazione automatica anche quando toglie utenti, dato che quegli utenti li aveva già tolti lui.

### C-08 [Medio] Richiesta d'ingresso non firmata, invito non revocabile, `controlHead` senza uso — PoC P6

- **Dove.** P:409-411 (S8), P:91 (i prefissi di firma elencano la "richiesta di arruolamento" ma non la richiesta d'ingresso). Codice: `SIM/sim/relay.ts:54` (`EntryRequest` è costruita dal relay), `:395-423`, `:425`; `SIM/sim/client.ts:563` (il client del proprietario si fida di `inviter` e `inviteId` forniti dal relay); `controlHead` è scritto in `client.ts:542` e mai letto.
- **Cosa non va.**
  1. **Attribuzione.** "Quale invito ha usato, chi l'aveva emesso" (P:411) è una dichiarazione del relay. Un relay disonesto presenta la richiesta di un estraneo come arrivata con l'invito che Anna ha appena mandato a Bruno. Resta solo il codice breve (C-01).
  2. **Nessuna revoca.** Il rifiuto toglie la richiesta ma l'invito resta valido. Nel PoC chi ha intercettato l'invito occupa i 5 posti con 5 identità; Anna li rifiuta; l'attaccante li rioccupa subito con altre 5. Bruno non riesce a presentarsi fino alla scadenza dell'invito. Ogni identità lascia una catena sul relay per 30 giorni oltre la scadenza (P:351).
  3. **`controlHead`.** L'invito firma "l'hash della testa di controllo" ma nessuna regola dice cosa farne. Chi implementa può ignorarlo o inventare un controllo incompatibile.
  4. **Chi entra non può verificare l'invito**: non conosce le chiavi di chi lo firma. Un invito falso lo porta in un altro gruppo e gli fa depositare la propria catena su un relay scelto dall'attaccante.
- **Correzione.** Richiesta d'ingresso come oggetto firmato dal dispositivo di chi chiede (hash dell'invito, `groupId`, `userId`, identità del relay, scadenza) con l'invito allegato, verificato dal client del proprietario. Rifiuto che invalida l'invito sul relay. Per `controlHead`: o regola ("chi entra controlla che il registro ricevuto contenga quell'anello") o rimozione.

### C-09 [Medio] Campi firmati degli oggetti non-evento non elencati; prova di possesso riusabile

- **Dove.** P:91 e P:107 (prefissi e schema di firma), P:353 (challenge), P:364 (busta: "tag del gruppo"), P:368 (checkpoint), P:409 (invito), P:425 (manifest), P:126 (prova di possesso).
- **Cosa non va.**
  - **Challenge.** Non è detto cosa contiene oltre al valore casuale. Se il client firma i byte ricevuti senza costruirli o controllarli (identità del relay a cui è connesso, scopo, `deviceId`), un relay malevolo inoltra la challenge di un altro relay e si autentica al posto del dispositivo. Un'unica forma di challenge serve cinque scopi diversi (sessione, sala d'attesa, scrittura e lettura del manifest, lettura come radice): `SIM/sim/relay.ts:176, 189, 418, 432, 446`.
  - **Checkpoint, manifest, invito.** Non è scritto che i byte firmati comprendano `groupId`, `deviceId` del firmatario e identità del relay. Senza `groupId`, un checkpoint di un gruppo può essere servito in un altro a chi sta in entrambi.
  - **Busta.** "Tag del gruppo" non è definito: se non è il `groupId` intero, l'intestazione non lega la busta al gruppo.
  - **Prova di possesso.** Firma solo le due chiavi pubbliche: non l'utente, lo slot, il ruolo. Chiunque copia chiavi e prova di un dispositivo altrui nel proprio `AddDevice` (P:126 lo ammette, dicendo che il `deviceId` è diverso). Finché tutti gli oggetti firmati contengono il `deviceId` non c'è danno; se uno solo non lo contiene, la sua firma vale anche per il dispositivo "clone".
- **Correzione.** Una tabella normativa: per ogni oggetto firmato, i campi coperti dalla firma, sempre con tipo di oggetto, `deviceId` o `userId` del firmatario, `groupId` e identità del relay dove hanno senso. Prova di possesso su `(userId, slot, ruolo, signKey, encKey)`.

### C-10 [Basso] Busta S3: impegno sulla chiave, tipo di oggetto, verifica della firma esterna

- **Dove.** P:364, P:426 (il manifest è "una busta come in S3").
- **Osservazioni.**
  - XChaCha20-Poly1305 non impegna la chiave: un mittente può costruire un testo cifrato che si apre con due chiavi e dare wrap diversi a destinatari diversi. **Verdetto fp-check: reale ma senza guadagno**: lo stesso mittente può già omettere wrap o scrivere caselle diverse, e ogni evento è firmato; due eventi diversi con lo stesso `prev` sono un fork rilevabile (E4).
  - Il tipo di oggetto (evento, checkpoint, manifest) non è nel dato associato. Un relay può servire un oggetto di un tipo al posto di un altro; fallisce l'interpretazione, non la decifratura. Costa un campo.
  - Non è detto se **chi riceve** verifica la firma esterna della busta. Un dispositivo nuovo che riceve lo storico in casella non ha ancora la catena di chi glielo manda: o non verifica, o deve prima leggere quella catena dal relay. Va scritto.
  - Costo della decifratura a tentativi (fino a 64 aperture per busta): già R-18.1. Aggiungo che le caselle non hanno un limite al **numero** di buste, solo ai byte (P:709; `SIM/sim/relay.ts:361-378` non applica le quote di S2): 200 MB di buste minime per ciascun membro sono decine di migliaia di buste da 64 tentativi l'una, ripetibili a ogni svuotamento.

### C-11 [Basso] Backup §13.1

- **Dove.** P:463-465.
- **Osservazioni.**
  - La chiave pubblica di recupero è in ogni `AddDevice`, quindi pubblica per co-membri e relay: **chiunque può fabbricare un backup che le 24 parole aprono**. La specifica regge perché ogni evento si valida da capo (P:465). Resta scoperto "l'elenco dei gruppi con i relay": la regola sugli indirizzi (P:431) nomina manifest, inviti ed elenco iniziale, non il backup.
  - `crypto_secretstream` segnala la fine del flusso solo se chi legge pretende il tag finale. Non è scritto: un backup troncato passerebbe per completo.
  - Nessun limite di dimensione all'importazione.
- **Correzione.** Aggiungere il backup alla regola sugli indirizzi; pretendere il tag finale; firmare il file con il dispositivo che lo scrive, come indizio di provenienza.

### C-12 [Basso] Frontiere e ciò che il relay vede

- **Dove.** P:128 (chiavi della mappa `H(groupId ‖ nonce del blocco)`, "così la catena non rivela l'elenco dei gruppi"), P:437 (§11), `/agent/repos/SaggiaDivisione/docs/PRO_E_CONTRO.md:40`.
- **Cosa non va.** Il relay conosce i `groupId` che ospita e legge il nonce in chiaro: ricalcola le chiavi e sa quali gruppi il blocco cita. Il **numero** di voci rivela a ogni co-membro in quanti gruppi sta l'utente. Nel simulatore le chiavi sono i `groupId` in chiaro (`SIM/sim/world.ts:88`).
- **§11 sottostima.** Il relay vede anche: quale dispositivo ha scritto ogni busta (S2 lo impone), quando ogni dispositivo si collega (checkpoint a ogni connessione), chi aiuta chi (caselle), chi ha invitato chi, quali dispositivi sono stati bloccati e quando, ruoli e slot. `PRO_E_CONTRO.md:40` dice "qualcuno ha spedito una busta": il relay sa chi.

## 4. Formato dei byte e canonizzazione

### W-01 [Alto] Parte fissa del payload che non corrisponde a `payloadHash`

- **Dove.** P:86 (`payloadHash`), P:95 ("Più copie dello stesso evento" parla solo di firma e parte cancellabile), P:105 (E7: posseduto = intestazione e parte fissa), P:103 (E6: chi cita un evento scartato si scarta). Codice: `SIM/core/types.ts:24`, `payload: any; // parte fissa (nel protocollo vero c'è solo il suo hash)`: nel simulatore il payload **è dentro** l'intestazione, quindi il caso non esiste.
- **Cosa non va.** Nel protocollo vero intestazione firmata e parte fissa viaggiano separate. Una copia con intestazione e firma buone e parte fissa sbagliata o assente è possibile per chiunque inoltri (casella, busta). La specifica non dice se quella copia è "evento non posseduto" o "evento scartato".
- **Scenario.** Mallory manda a un telefono nuovo, in casella, l'`AddMember` di Bruno con la parte fissa alterata. Se il client registra "scartato" sotto quell'`eventId`, per E6 scarta poi tutto ciò che lo cita: mezzo gruppo. Un altro telefono, che ha ricevuto prima la copia buona, tiene tutto. Stesso insieme di eventi autentici, stati diversi, e i checkpoint non lo mostrano come lacuna.
- **Perché le difese non bastano.** La regola "il falso con l'identificativo di un vero non ne occupa il posto" (P:93) copre solo l'intestazione.
- **Correzione.** Scrivere in E2: una parte fissa che non corrisponde a `payloadHash` si ignora come se mancasse, l'evento resta "in attesa di dati" e non è mai "scartato"; le copie si uniscono come per la parte cancellabile. Aggiungere al simulatore la separazione intestazione/payload e un test di permutazione.

### W-02 [Medio] Profilo CBOR incompleto

- **Dove.** P:78, P:107 (E8).
- **Mancano.**
  1. **Ordine delle chiavi.** "Ricodifica canonica" presuppone un ordine: la regola di RFC 8949 e quella di RFC 7049 differiscono. Va scelto e scritto.
  2. **Tag e valori semplici.** Non è vietato il tag dei numeri grandi, né `undefined`. Va detto: nessun tag, solo interi, testi, byte, liste, mappe, `null`.
  3. **Testi.** Non è richiesto UTF-8 valido né una forma Unicode. Un decodificatore che conserva i byte accetta ciò che un altro (JavaScript) sostituisce e quindi rifiuta: "autentico" diverge. `memberId`, relay e tipi si confrontano come testi: due forme Unicode dello stesso nome sono posti diversi ma uguali a schermo.
  4. **`null` contro assente.** "`auth = null`", "nessun `prev`", "`groupId` assente" (P:80, P:163): va detto per ogni campo se manca la chiave o se vale `null`, e che l'altra forma si scarta.
  5. **Interi.** CBOR arriva a 2^64. Va fissato un intervallo per campo e il rifiuto fuori intervallo, altrimenti una libreria che legge in virgola mobile e una che legge `BigInt` divergono.
  6. **`suite`.** E9 parla di `version` e `suite` per gli eventi di gruppo; per gli eventi d'identità e il `CreateGroup` è fissata solo la versione (P:124, P:163).
- **Vettori di test.** P:107 dice che "fanno parte della specifica"; non esistono ancora.

### W-03 [Basso, solo simulatore] `canon`: stesso `eventId`, contenuti diversi — PoC P5

- **Dove.** `SIM/core/hash.ts:7` (`bigint` → stringa di cifre), `:6` e `:8` (`undefined`, `NaN`, `Infinity` → `null`); `SIM/core/copies.ts:24-27` ("da qui le due intestazioni sono identiche"); `SIM/core/evaluate.ts:811-814` (un importo vale solo se è una stringa).
- **Scenario riprodotto.** Bruno firma una spesa con `total: "900"`. La copia con `total: 900n` ha lo stesso `eventId` e quindi la stessa firma valida. La replica X riceve prima la copia con la stringa e conta la spesa (`mB: 600`); la replica Y riceve prima l'altra e la esclude (saldi vuoti). Le copie successive non cambiano nulla: divergenza permanente con lo stesso insieme di identificativi.
- **Stato.** DEC:100 (A-4.1.6) lo respinge: "vero solo per l'hash finto". Concordo che non tocca il protocollo. Lo riporto perché è una violazione dell'invariante di convergenza che le partite con eventi malformati non possono trovare, e perché è la stessa classe di W-01: nel codice vero l'identificativo deve coprire i byte ricevuti, mai un oggetto già interpretato.
- **Correzione.** In `canon` distinguere i tipi (prefisso per `bigint`, errore su `NaN`, `undefined` in lista), oppure rifiutare in `wellFormed` i payload con valori non JSON.

### W-04 [Medio] Dimensioni senza tetto — PoC P3

- **Busta.** §19 (P:696-712) non ha un limite alla dimensione di una busta; le quote di S2 contano buste, non byte (`SIM/sim/relay.ts:270-285`). Il relay non vede dentro: un membro pubblica 600 buste l'ora di dimensione arbitraria, che il relay conserva 90 giorni e tutti scaricano.
- **Limiti di E8.** "Intestazione 8 KB, payload 64 KB" sono dichiarati di **validità** (P:698) ma `SIM/core/evaluate.ts` non li controlla. Non è detto se i 64 KB comprendono la parte cancellabile, né quanto può essere grande quella (allegati, P:683).
- **Catena d'identità (riprodotto).** P:351 esenta dal limite l'`AddDevice` di un dispositivo già bloccato e accetta sempre il primo blocco. Insieme: un membro o ex membro deposita coppie (blocco, aggiunta) **senza alcun limite**. Nel PoC 300 coppie nello stesso istante, tutte accettate (`SIM/sim/relay.ts:143-149, 150-159`). Ogni co-membro scarica e verifica l'intera catena a ogni sincronizzazione; il relay la rivaluta a ogni deposito (nel simulatore il costo cresce col quadrato). L'esenzione è nata dalle correzioni A-3.2 e A-4.1.4 (DEC:95-96).
- **Sala d'attesa.** Chi ha un invito fa verificare al relay una catena di lunghezza arbitraria a ogni tentativo; ripetere la richiesta non consuma posti (P:411).
- **Correzione.** Tetto di byte per busta e quota di byte per utente; limite di frequenza anche sulle coppie già bloccate (per esempio 32 ogni 30 giorni, con il primo blocco di un dispositivo **non ancora depositato come bloccato** sempre accettato); lunghezza massima della catena in sala d'attesa.

### W-05 [Basso] Contatori

- La radice può pubblicare una lista "con un contatore più alto" senza limite (P:360). Un contatore al massimo rappresentabile blocca per sempre le liste successive; in JavaScript, oltre 2^53, `contatore + 1` non cambia il valore e il controllo "esattamente precedente + 1" perde senso (`SIM/sim/relay.ts:244`). Serve un tetto, per esempio 2^32.
- Contatore del manifest (`SIM/sim/client.ts:153, 585`) e del checkpoint stanno nel database: dopo un ripristino tornano indietro e il relay rifiuta in silenzio. I9 protegge solo il contatore delle firme di gruppo.

## 5. Conformità specifica/codice e contraddizioni

### S-01 [Medio nel simulatore, critico se portato nell'app] Il telefono firma ciò che il relay gli passa — PoC P1

- **Dove.** P:91 ("Prefissi distinti per: evento, challenge del relay, busta…"). Codice: `SIM/core/crypto.ts:16` (`sign(secret, msg)` senza prefisso), `SIM/sim/world.ts:128` (`signRaw`), `SIM/sim/client.ts:171` (`r.session(this.me, (m) => this.d.signRaw(m))`), `SIM/sim/relay.ts:454-462` (è il relay a comporre il messaggio da firmare).
- **Scenario riprodotto.** Un relay malevolo prepara l'intestazione di un `AddMember` a nome del telefono principale di Anna, ne calcola l'`eventId` e, quando Anna si collega, lo passa come "challenge". Ottiene la firma. L'evento falso, consegnato a Bruno, è valutato: Mallory occupa un posto ed è tra i membri attuali.
- **Verdetto fp-check.** Nel protocollo scritto l'attacco non riesce, perché E2 impone i prefissi. È quindi una **divergenza del simulatore**, ma con due conseguenze reali: i test "challenge riusata", "sessione senza challenge" (T95) non provano la separazione dei contesti; e la forma dell'interfaccia (una funzione che firma una stringa opaca) è quella che verrebbe copiata nel client. §18 (P:652) dichiara solo che buste, checkpoint e manifest non sono firmati nel simulatore.
- **Divergenza collegata.** I9 (P:153) dice che **tutte** le firme passano dal processo che firma, inviti compresi. `invite()` e `publishList()` firmano con `signRaw` senza passare da `gate` (`SIM/sim/client.ts:439, 544`).
- **Correzione.** Nel nucleo, una funzione di firma per tipo di oggetto (`signEvent`, `signChallenge(relay, nonce)`, `signList`…) che compone da sé prefisso e contenuto; nessuna `signRaw` esportata. Aggiungere il test P1 come regressione.

### S-02 [Alto] Orologi: scadenze assolute e predefinito uguale al massimo — PoC P4

- **Dove.** P:362 (S2: "minimo 7 giorni, massimo 90; predefinita 90"), P:368 (checkpoint con "data di pubblicazione e scadenza di 90 giorni"), P:409 (invito "al massimo 7 giorni"), P:383 (confronto tra data del checkpoint e momento in cui l'evento era disponibile). Codice: `SIM/sim/relay.ts:273-274`, `:306`, `:397-398`; `SIM/sim/client.ts:186-188`, `:319`, `:382`, `:542`. Tutto il simulatore usa un solo `Clock` (`SIM/sim/client.ts:11`).
- **Scenario riprodotto.** Con l'orologio del telefono avanti di un millisecondo rispetto al relay: la busta predefinita (90 giorni) è rifiutata "scadenza fuori dai limiti"; il checkpoint è rifiutato "date fuori dai limiti"; l'invito predefinito (7 giorni) è rifiutato "scadenza troppo lunga".
- **Conseguenze.** Un telefono con l'orologio avanti non pubblica nulla e non riceve storico (la richiesta di storico **è** il checkpoint, S7). Con l'orologio indietro di oltre 83 giorni le buste scadono prima del minimo. In più S5 confronta la data del checkpoint (orologio di chi lo scrive) con il momento in cui l'evento era disponibile (orologio di chi aiuta): con orologi diversi il confronto sbaglia nei due sensi, e un telefono con l'orologio indietro non viene mai aiutato.
- **Perché E3 non basta.** "L'orario fisico non decide nulla" vale per lo stato del gruppo. Il trasporto dipende dagli orologi in almeno sei punti, e il simulatore non ne prova nessuno con orologi diversi.
- **Correzione.** Scadenze come durata, con il momento di ricezione messo dal relay (come già fa per il manifest, `relay.ts:433`); predefinito sotto il massimo; tolleranza dichiarata. Per S5 sostituire il confronto di date con il cursore del registro delle buste (epoch e offset letti) dichiarato nel checkpoint: è un tempo logico, coerente con E3.

### S-03 [Medio] Regole dichiarate "eseguite" ma assenti dal simulatore

P:4 dice che le regole del trasporto (§10, §12, §13) "sono eseguite"; §18 (P:649, P:652) elenca come mancanti solo cifratura vera, relay vero, firme di trasporto e la versione 2 di E9. Non sono eseguite e non sono dichiarate:

| Regola | Dove nella specifica | Stato nel codice |
|---|---|---|
| Indirizzi dei relay: solo https, niente redirect, niente rete locale (C7-05) | P:431 | Assente. DEC:51 dice "Accolto (testo)" |
| Oltre 3 reset al giorno: "relay anomalo" e riletture rallentate (C7-04) | P:362 | Solo un contatore, nessun avviso né rallentamento: `SIM/sim/client.ts:165, 260` |
| Data del checkpoint più recente accanto allo stato dello storico (V7-11) | P:405 | Assente: `historyStatus` restituisce solo lo stato (`client.ts:407-419`) |
| Anteprima degli anelli che cambiano esito prima di `AcceptControl` o di un secondo blocco (R-06) | P:187 | Assente |
| Codice breve con hash lento | P:411 | SHA-256 troncato (`client.ts:549`) |
| Prova di possesso su **due** chiavi; `encKey`; chiave di recupero nell'`AddDevice` | P:126 | Solo `signPub` (`evaluate.ts:95`) |
| Limiti 8 KB / 64 KB, dichiarati di validità | P:107, P:698 | Assenti |
| Chiavi delle frontiere offuscate | P:128 | `groupId` in chiaro (`world.ts:88`) |
| Ritardo casuale 0–30 s prima di rispondere in casella | P:396 | Assente (`client.ts:352-401`) |
| Manifest riempito a multipli di 1 KB; riscrittura ogni 30 giorni | P:425, P:428 | Assenti |
| Challenge "breve" | P:353 | Non scade mai; la prova della sessione si riusa (`relay.ts:93-99, 454-462`) |
| Backup come file cifrato | P:463-465 | Nessun codice in `SIM`; i test importano eventi |
| Invito legato ai suoi relay; uso di `controlHead` | P:409 | Il relay non controlla `inv.relays`; `controlHead` mai letto |
| Tutte le firme dal processo che firma | P:153 | Liste e inviti no (S-01) |

Le voci "Accolto (testo)" di DEC sono oneste, ma P:4 e P:649 vanno allineati, altrimenti un lettore conclude che C7-04, C7-05, V7-11 e R-06 sono provati.

### S-04 [Basso] Contraddizioni tra documenti

1. **RC:37 (E6) si contraddice da sola.** Contiene sia "Log links are signed only from a replica with no known gaps and no missing block frontier" (regola vecchia) sia "…with no REGISTRY GAPS (see C3)" (regola nuova, V7-01). La prima è proprio il difetto corretto: chi implementa da RC può reintrodurre il blocco amministrativo.
2. **RC:183** dice "All transport rules… never executed; 21 catalogue scenarios still to port" e **RC:187** "Recovery with missing information… not exercised; needs the transport simulator". RC:9 e P:4 dicono il contrario.
3. **RC:163** cita il catalogo "T01–T73"; P:540-642 arriva a T95.
4. **DEC:11** dice 290 test; `/agent/repos/SaggiaDivisione/simulator/README.md:14` dice 292, e 292 sono quelli che girano oggi.
5. **`/agent/repos/SaggiaDivisione/docs/SIMULATORE_RISULTATI.md:3`** si presenta come riferito alle bozze 0.5/0.6, ma contiene i risultati della 0.7 (riga 278).
6. **P:107 contro P:322.** E8 vuole i vettori di test come parte della specifica; §9.2 lascia aperto se l'impronta dei posti sia una lista o un hash "dettaglio della specifica dei byte". L'impronta entra nel confronto `stessoDi` (P:302): la scelta cambia i byte firmati e va fatta prima dei vettori.
7. **P:91 contro P:409-411.** L'elenco dei prefissi ha la "richiesta di arruolamento" (§12) ma non la richiesta d'ingresso (S8), che infatti non è firmata (C-08).

## 6. Canali temporali (`constant-time-analysis`)

L'analizzatore non è eseguibile qui (vedi §1). Valutazione manuale:

- Il simulatore non contiene crittografia vera: `verify` confronta stringhe (`SIM/core/crypto.ts:17-20`). Nessun rilievo applicabile al codice.
- Per l'implementazione vera, con libsodium le operazioni su segreti sono a tempo costante. Restano fuori da libsodium, e vanno scritte con attenzione: la decodifica delle 24 parole (ricerca nella lista: usare una ricerca che non dipenda dalla parola, o accettare il rischio locale), la derivazione delle chiavi, e ogni confronto di tag o chiavi fatto a mano (non dovrebbero essercene).
- Confronti di `eventId`, hash, codici brevi: dati pubblici, nessun requisito.
- La decifratura a tentativi dei wrap si ferma al primo che si apre: il tempo rivela la posizione, ma il relay conosce già i membri. Trascurabile.

## 7. Trappole per chi implementa (`sharp-edges`)

- **T-01 Chiavi "non esportabili" (I9, P:136, P:672).** libsodium vuole i byte della chiave in memoria. Gli elementi sicuri di iOS non fanno Ed25519; su Android è disponibile solo sulle versioni recenti. La promessa si riduce a "chiave cifrata da una chiave dell'hardware", che è esportabile da un'app compromessa. Va scritto così.
- **T-02 Contatore nel keystore.** Il portachiavi di iOS sopravvive alla disinstallazione e può finire nei backup se l'attributo non è "solo questo dispositivo"; su Android il contatore sta in uno spazio che il backup automatico ripristina se non è escluso. §18 lo segnala (P:681); mancano le istruzioni per piattaforma.
- **T-03 Build di libsodium.js.** P:688 cita la "build standard". Per quanto ricordo, `crypto_pwhash` (Argon2id) sta solo nella build "sumo", e nel browser la memoria di Argon2id è limitata. Da verificare prima di fissare i parametri di C-01.
- **T-04 Cancellare la radice dalla memoria (P:441-443).** In JavaScript le stringhe non si azzerano; un campo di testo in una WebView passa da tastiera, correzione automatica e appunti. "Viene cancellata" va ridimensionato o implementato in codice nativo.
- **T-05 Selettori di algoritmo.** `suite` e `version` sono dati dell'attaccante che scelgono le primitive. Il client deve accettare solo i valori esatti che implementa; l'elenco ammesso dal registro non deve mai poter indicare qualcosa che il codice interpreta "al meglio".
- **T-06 `auth` contro `deps`.** C7 (P:204) ricalcola il punto del registro solo se `auth` non sta sul registro efficace. Un `auth` efficace ma vecchio, con anelli più recenti nel proprio passato, resta valido e lo decide K2(b). Chi implementa sarà tentato di "normalizzare" sempre all'ultimo anello noto: cambierebbe quarantena e impronta dei posti. Serve un vettore di test dedicato.

## 8. Verificati e scartati

| Ipotesi | Verdetto | Motivo |
|---|---|---|
| Riuso di una firma tra tipi di oggetto nel protocollo scritto | Falso | E2 ed E8 impongono prefissi distinti (resta S-01 per il simulatore) |
| Riuso di una lista d'accesso su un altro relay | Falso | La lista firma l'identità del relay; `relay.ts:210` lo controlla (resta C-06 sulla definizione di identità) |
| Riuso di una lista della radice dopo liste più recenti | Falso | Contatore più alto obbligatorio (`relay.ts:240-241`) |
| `CreateGroup` senza `groupId` riusabile in un altro gruppo | Falso | Il `groupId` è l'hash del suo `eventId` (C0) |
| Evento di gruppo con `groupId` uguale a uno `userId` | Falso | Ogni evento non iniziale ha `auth` verso un evento di registro dello stesso gruppo |
| Busta di un gruppo inserita dal relay nel registro di un altro | Senza effetto | L'evento interno porta il proprio `groupId` firmato e il client smista per quello (`client.ts:215-224`) |
| Manifest vecchio riproposto dal relay | Senza effetto | Si fa l'unione e ogni voce è un indizio (P:429) |
| Due testi cifrati per destinatari diversi nella stessa busta | Reale, senza guadagno | Vedi C-10 |
| Firma duplicabile da terzi (malleabilità) | Falso con libsodium rigorosa | `S < L` è imposto; l'autore può produrre più firme valide, ma la regola delle copie lo regge |
| Sessione valida dopo un blocco | Falso | Già C7-02; il relay ricontrolla a ogni richiesta |

## 9. Priorità consigliate

1. Prima di scrivere una riga di formato: W-01, W-02, C-04, C-05, C-06, C-09. Sono le scelte che finiscono nei vettori di test.
2. Prima del relay vero: S-02 (durate e tempo logico), C-07, C-08, W-04.
3. Prima dell'app: C-01, C-02, C-03, T-01…T-04.
4. Nel simulatore, a costo basso: firma tipizzata (S-01), payload separato dall'intestazione (W-01), orologi distinti per telefono e relay (S-02), `canon` che distingue i tipi (W-03).
5. Documenti: S-03 e S-04.

## Appendice — PoC Vitest

File temporaneo usato: `/agent/repos/SaggiaDivisione/simulator/test/zz-rt4.test.ts` (rimosso). Comando: `cd /agent/repos/SaggiaDivisione/simulator && npm ci && npx vitest run test/zz-rt4.test.ts`. Esito: 6 test passati.

```ts
import { describe, expect, test } from 'vitest';
import { eventIdOf } from '../src/core/crypto.js';
import { Phone } from '../src/sim/client.js';
import { DAY, inviteMsg, type Envelope } from '../src/sim/relay.js';
import type { Ev, Header } from '../src/core/types.js';
import { giro, ownChain, rete } from './rete.js';
import { trio, bal } from './helpers.js';

describe('RT4', () => {
  test('P1 oracolo di firma: il relay fa firmare al telefono un eventId al posto della challenge', () => {
    const t = rete();
    const mallory = t.w.user('mallory');
    const last = t.a1.last.get(t.g)!;
    const st = t.a1.state(t.g);
    const h: Header = {
      v: 1, groupId: t.g, signer: { kind: 'device', deviceId: t.a1.deviceId }, seq: last.h.seq! + 1, prev: last.id,
      deps: [], auth: st.path[st.path.length - 1], refs: [], family: 'registry', type: 'AddMember', schemaVersion: 1,
      payload: { memberId: 'mX', userId: mallory.userId },
    };
    const id = eventIdOf(h);
    let stolen = '';
    const orig = t.r1.session.bind(t.r1);
    (t.r1 as any).session = (deviceId: string, sign: (m: string) => string) => {
      if (deviceId === t.a1.deviceId && !stolen) stolen = sign(id); // "challenge" scelta dal relay
      return orig(deviceId, sign);
    };
    t.pa1.sync(t.g); // Anna si collega normalmente
    expect(stolen).not.toBe('');
    const forged: Ev = { id, h, sig: stolen };
    t.b1.add(forged);
    const sb = t.b1.state(t.g);
    expect(sb.events.get(id)?.status).toBe('evaluated');
    expect(sb.seats.get('mX')?.holder).toBe(mallory.userId);
    expect(sb.currentMembers).toContain(mallory.userId);
  });

  test('P2 dopo una perdita dati del relay un ex membro rimette una vecchia lista con contatore 0', () => {
    const t = rete();
    const sC = () => t.r1.session(t.c1.deviceId, (m) => t.c1.signRaw(m));
    t.r1.wipe();
    t.net.clock.advance(1000); t.pa1.sync(t.g); // Anna rimette scheda e lista da zero: contatore 0, con Bruno e Carla
    t.net.clock.advance(1000); t.pc1.sync(t.g); // Carla si collega e, come ogni membro, legge la lista
    const old = structuredClone(t.r1.readList(sC(), t.g)!);
    expect(old.counter).toBe(0);
    expect(old.users).toContain(t.carla.userId);
    const annaChain = t.r1.readIdentity(sC(), t.anna.userId).map((e) => structuredClone(e));
    const carlaChain = [...t.c1.store.values()].filter((e) => e.h.family === 'identity' && e.h.groupId === t.carla.userId);
    giro(t.all, t.g);
    t.a1.removeMember(t.g, 'mC'); // Anna rimuove Carla e pubblica la lista senza di lei
    expect(t.pa1.publishList(t.g, { confirmRemovals: true }).ok).toBe(true);
    giro(t.all, t.g);
    expect(t.r1.list(t.g)!.users).not.toContain(t.carla.userId);
    expect(sC().ok(t.g)).toBe(false);
    t.r1.wipe(); // il relay perde di nuovo i dati; Carla arriva per prima con la lista vecchia
    expect(t.r1.publishList(old, annaChain)).toEqual({ ok: true });
    for (const e of carlaChain) t.r1.depositIdentity(e, false, carlaChain);
    expect(sC().ok(t.g)).toBe(true); // Carla è di nuovo ammessa al trasporto
    giro([t.pa1, t.pa2, t.pb1], t.g); // Anna si ricollega: il suo client NON toglie utenti da solo
    expect(t.r1.list(t.g)!.users).toContain(t.carla.userId);
    expect(sC().ok(t.g)).toBe(true);
    expect(t.r1.read(sC(), t.g).ok).toBe(true);
  });

  test('P3 S0: coppie (BlockDevice, AddDevice) illimitate nello stesso istante', () => {
    const t = rete();
    const before = t.r1.identityOf(t.bruno.userId).length;
    let ok = 0;
    for (let i = 0; i < 300; i++) {
      const d = t.bruno.addDevice({ slot: 1, name: 'junk' + i });
      const b = t.bruno.block(d);
      if (t.r1.depositIdentity(b, false, [d.addDeviceEvent]).ok && t.r1.depositIdentity(d.addDeviceEvent).ok) ok++;
    }
    expect(ok).toBe(300);
    expect(t.r1.identityOf(t.bruno.userId).length).toBe(before + 600);
  });

  test('P4 orologi: un millisecondo di anticipo e busta, riepilogo e invito predefiniti sono rifiutati', () => {
    const t = rete();
    const s = t.r1.session(t.b1.deviceId, (m) => t.b1.signRaw(m));
    const ev = t.b1.msg(t.g, 'ciao');
    const now = t.net.clock.now;
    const env: Envelope = { groupId: t.g, sender: t.b1.deviceId, expiresAt: now + 90 * DAY + 1, wraps: [], event: ev, nonce: 'x' };
    expect(t.r1.post(s, env)).toEqual({ ok: false, why: 'scadenza fuori dai limiti' });
    const cp = { groupId: t.g, device: t.b1.deviceId, counter: 999, at: now + 1, expiresAt: now + 90 * DAY, wraps: [], body: { hasCreateGroup: false, heads: {}, noErasable: {}, roots: { count: 0, hash: '' }, identity: {} } };
    expect(t.r1.putCheckpoint(s, cp)).toEqual({ ok: false, why: 'date del checkpoint fuori dai limiti' });
    const dario = t.w.user('dario'); const d1 = dario.addDevice({ slot: 1 }); ownChain(t.w, d1);
    const pd = new Phone(d1, t.net);
    const inv = t.pa1.invite(t.g, 7);
    inv.expiresAt += 1; inv.sig = t.a1.signRaw(inviteMsg(inv));
    expect(pd.requestEntry(inv)).toMatchObject({ ok: false, why: 'invito con scadenza troppo lunga' });
  });

  test('P5 canon: stesso eventId e stessa firma, due contenuti diversi; due repliche divergono', () => {
    const t = trio();
    const e1 = t.b1.expense(t.g, 'mB', 900, { mA: 300, mB: 300, mC: 300 });
    const e2: Ev = { id: e1.id, sig: e1.sig, h: { ...e1.h, payload: { ...e1.h.payload, total: 900n } } };
    expect(eventIdOf(e2.h)).toBe(e1.id); // BigInt 900n e stringa "900" hanno la stessa forma canonica
    const x = t.w.user('x').addDevice(), y = t.w.user('y').addDevice();
    for (const e of t.a1.store.values()) { if (e.id !== e1.id) { x.add(e); y.add(e); } }
    x.add(e1); x.add(e2);
    y.add(e2); y.add(e1);
    expect(bal(x, t.g)).not.toEqual(bal(y, t.g)); // x: { mA: '-300', mB: '600', mC: '-300' }   y: {}
  });

  test('P6 un invito intercettato tiene occupata la sala: il rifiuto libera lo slot e chi attacca lo riprende', () => {
    const t = rete({ soloAnna: true });
    const inv = t.pa1.invite(t.g);
    const mk = (n: string) => { const u = t.w.user(n); const d = u.addDevice({ slot: 1 }); ownChain(t.w, d); return new Phone(d, t.net); };
    for (let i = 0; i < 5; i++) expect(mk('sock' + i).requestEntry(inv).ok).toBe(true);
    expect(t.pb1.requestEntry(inv)).toMatchObject({ ok: false, why: 'troppe richieste per questo invito' });
    const s = t.r1.session(t.a1.deviceId, (m) => t.a1.signRaw(m));
    for (const q of t.pa1.pendingRequests(t.g)) t.r1.rejectRequest(s, t.g, q.userId);
    for (let i = 5; i < 10; i++) expect(mk('sock' + i).requestEntry(inv).ok).toBe(true);
    expect(t.pb1.requestEntry(inv).ok).toBe(false);
  });
});
```
