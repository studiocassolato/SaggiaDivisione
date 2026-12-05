# Simulatore del protocollo

Un programma che finge un gruppo intero (persone, telefoni, le 24 parole, un ladro, e un relay che può anche comportarsi male) e mette alla prova le regole di [docs/PROTOCOL.md](../docs/PROTOCOL.md) 0.7. Niente rete vera, niente grafica: tutto gira in memoria.

Cosa ha trovato, e cosa è cambiato nel protocollo di conseguenza: [docs/SIMULATORE_RISULTATI.md](../docs/SIMULATORE_RISULTATI.md).

## Come si usa

Serve Node 22 o più recente.

```
cd simulator
npm install
npm test          # scenari fissi + 300 partite a caso per tipo + 40 partite sulla rete (circa due minuti, 363 test)
npm run fuzz      # 20.000 partite a caso per tipo, più 20.000 con eventi malformati (circa 20 minuti)
npm run fuzz:rete # 2.000 partite sulla rete: membri che cambiano, due relay, relay che si comporta male (circa un'ora e dieci nel cloud). NO_SHRINK=1 per fermarsi subito al primo errore senza ridurlo
                  # per rigiocare una partita fallita: FUZZ_SEED e FUZZ_PATH con i valori stampati (es. FUZZ_PATH=148 TRASPORTO_RUNS=2000 NO_SHRINK=1)
npm run piccole   # tutte le storie piccole fino a 4 mosse, quattro temi (circa 11 minuti nel cloud con 4 processori). PICCOLE_EVENTI=5 per andare più a fondo
npm run typecheck
```

Per ripetere una partita precisa: `FUZZ_SEED=<numero> npm test`. Per rivedere il difetto R1 con lo spareggio che lo causava: `FUZZ_C3=spec npm run fuzz`. Quando una partita rompe una regola, il programma stampa la partita più corta che la rompe ancora, mossa per mossa.

## Com'è fatto

| Cartella | Cosa contiene |
|---|---|
| `src/core/` | **Le regole**, scritte come programma. `evaluate.ts` prende un mucchio di eventi firmati e calcola da zero lo stato del gruppo: dispositivi, registro del proprietario, membri, voci in sospeso, spese, pagamenti, chat, saldi. Non sa nulla di rete, schermo o database. È il "calcolo di riferimento" del §17: lento e ingenuo apposta |
| `src/sim/world.ts` | Il gruppo finto: utenti con le 24 parole, telefoni che firmano, e la "rete", che è solo copiare eventi da un telefono all'altro, anche in parte o in disordine |
| `src/sim/story.ts` | Le partite a caso: spese, modifiche, pagamenti, messaggi, uscite, mosse del proprietario, furti, mosse del ladro (voci nascoste, vecchi riferimenti, catene biforcate, anelli nel registro), blocchi con e senza frontiera |
| `src/core/copies.ts` | Come si uniscono due copie dello stesso evento (una col testo e una senza, una con la firma buona e una no) |
| `src/sim/invariants.ts` | Le regole d'oro controllate alla fine di ogni partita, compreso il ricalcolo indipendente dei conti |
| `test/catalogo-*.test.ts` | Gli scenari del catalogo §17.1 come test fissi |
| `test/trovati.test.ts` | Il difetto R1 del registro: lo scenario, con lo spareggio che lo causava e con la regola in vigore |
| `test/attacco-regola.test.ts` | Giro di attacco sulla regola nuova del registro ("chi sapeva viene dopo") |
| `test/attacco-conseguenze.test.ts` | Giro di attacco sulle conseguenze: soldi e membri dopo il blocco di un telefono rubato |
| `test/review-06.test.ts` | I controesempi delle due review esterne della 0.6, uno per rilievo |
| `test/conti.test.ts` | Prova del nove del controllo dei conti: si truccano apposta i saldi e il controllo deve accorgersene |
| `test/malformati.test.ts` | Eventi storti (campi sbagliati, schemi sconosciuti, copie alterate) firmati da membri, estranei e telefoni senza poteri |
| `src/sim/relay.ts` | **Il relay finto** con il tempo simulato: identità, lista d'accesso, buste con scadenza, riepiloghi, caselle, sala d'attesa, elenco dei gruppi. Si può farlo comportare male: trattenere buste, svuotare caselle, tornare a uno stato vecchio, perdere tutto |
| `src/sim/client.ts` | **Il telefono in rete**: cosa fa un'app onesta con il relay (pubblica, legge, tiene gli stati di consegna, aiuta chi è indietro, controlla la lista, invita, recupera con le 24 parole) |
| `src/sim/keystore.ts` | Il telefono che si spegne a metà di una firma o a cui viene ripristinato un database vecchio (I9) |
| `src/sim/riporto.ts` | Proprietario perso: riporto dei saldi in un gruppo nuovo e controllo incrociato (§13.2) |
| `src/sim/piccole.ts` | Storie piccole esaustive (§17): il gruppo minuscolo, le mosse per tema, tutte le storie fino a N mosse e i controlli su ogni stato e su ogni sottoinsieme di eventi |
| `test/trasporto-consegne.test.ts` | Buste scadute, riepiloghi, "replicato" e "consegnato a tutti", caselle |
| `test/trasporto-accesso.test.ts` | Inviti e sala d'attesa, lista d'accesso (anche con un telefono rubato o un relay tornato indietro), cambio di relay |
| `test/trasporto-recupero.test.ts` | Recupero con le 24 parole, storico per un telefono nuovo, recupero quando mancano informazioni, proprietario perso |
| `test/trasporto-crash.test.ts` | Spegnimenti tra i tre passi della firma, database ripristinato, due firme insieme |
| `test/trasporto-random.test.ts` | Partite a caso sulla rete con un relay che trattiene, torna indietro e perde tutto |
| `test/review-interna.test.ts` | I rilievi della review interna del relay finto, uno per test |
| `test/attacco-opus.test.ts`, `test/attacco-opus-trasporto.test.ts` | Giro di attacco della sera del 4 dicembre: registro e pagamenti (K-01…K-03) e trasporto (T-01…T-05) |
| `test/review-post-pr10.test.ts` | Le due review esterne della sera del 4 dicembre (RTC-xx, P-xx), un test per rilievo |
| `test/audit-telefono.test.ts` | Audit del telefono, del processo che firma e del riporto (TEL-01…TEL-07), un test per rilievo |
| `test/verifica-correzioni.test.ts` | Audit di verifica delle correzioni (NUOVO-01…NUOVO-10), un test per rilievo |
| `test/modelli-formali.test.ts` | Risultati dei modelli TLA+ e Tamarin (rami `formal/`) rifatti nel simulatore |
| `test/piccole.ts`, `test/piccole-*.test.ts` | Le corse delle storie piccole, un file per tema (così sul PC girano in parallelo). Di norma fino a 2 mosse; `PICCOLE_EVENTI` per di più |
| `test/rete.ts` | Il gruppo standard messo in rete: tutti entrano con un invito, niente copie "magiche" tra telefoni |

## Le regole d'oro

Dopo ogni partita:

1. **Convergenza.** Lo stesso mucchio di eventi, mescolato in ordini diversi, dà lo stesso identico stato.
2. **I conti tornano.** La somma dei saldi è zero in ogni valuta, e un secondo calcolo, indipendente, rifà ogni saldo posto per posto e deve dare lo stesso numero. Vale anche sulla vista parziale di ogni singolo telefono.
3. **Niente sparisce.** Ogni evento ha uno stato; a rete calma nessun evento onesto resta "in attesa".
4. **Identità.** I dispositivi validi sono esattamente quelli aggiunti con le 24 parole.
5. **Chi cita non paga.** Bloccare un telefono non cambia lo stato di base delle voci degli altri utenti.
6. **Il ladro è neutralizzato.** Dopo il blocco con la frontiera giusta nessuna voce scritta dal ladro produce effetti: né nei conti né nel registro.
7. **Le decisioni restano.** Dopo il blocco, una decisione onesta del proprietario non diventa "da rifare" per colpa del ladro.
8. **Tutto è rilasciabile.** Con le conferme giuste, nessuna voce onesta resta in sospeso per sempre.
9. **I membri restano membri.** Chi è stato ammesso con una decisione ancora valida non finisce in sospeso come "non membro".

Le regole d'oro non controllano che i soldi vadano alla persona giusta: quello lo provano gli scenari fissi di `attacco-conseguenze.test.ts`.

Nelle partite sulla rete (`trasporto-random.test.ts`) si controlla altro. In ogni momento: nessun telefono dichiara "consegnato a tutti" o "replicato" se non è vero, e nessuno smette di ripubblicare un evento che ha solo lui. A rete calma, dopo qualunque guasto del relay: tutti hanno gli stessi eventi e lo stesso stato, nessun testo manca, nessuno ha smesso di firmare per un falso allarme, e la lista d'accesso è quella del registro. Questi controlli sono stati provati rompendo apposta il programma in tre punti: se ne accorgono.

## Cosa NON è (ancora)

- **La crittografia è finta.** Firme e hash sono sostituiti da una versione semplificata e ripetibile (`src/core/crypto.ts`). Il simulatore prova le regole, non la matematica: libsodium si innesta in quel file.
- **Il formato dei dati è provvisorio.** JSON ordinato al posto del CBOR; la specifica dei byte è un lavoro a parte.
- **Il relay è finto.** Sta in memoria, con un orologio che si sposta a comando. Le buste non sono cifrate davvero: "aprire una busta" riesce solo a chi è nell'elenco dei destinatari, e basta. I ritardi casuali di pochi secondi tra chi risponde a una richiesta di storico non sono simulati. Un relay vero e la cifratura vera sono il passo successivo.
- **Niente elenco esaustivo delle storie piccole** (§17): c'è una storia di 7 eventi provata in tutti i 5040 ordini di arrivo, non tutte le storie possibili.
