# SaggiaDivisione

SaggiaDivisione è un progetto per **dividere le spese con gli amici senza un server centrale**: ogni telefono tiene la propria copia dei conti, funziona anche senza rete, e le copie si allineano tra loro quando si ricollegano. Sì, serve anche per lo spritz.

> **A che punto siamo.** In questa repo ci sono la progettazione e un **simulatore** che mette alla prova le regole; l'app non esiste ancora. Il protocollo è alla bozza 0.7: le regole su identità, gruppi, spese e chat sono eseguite e provate su decine di migliaia di storie casuali. La parte sulla consegna dei messaggi è provata contro un relay finto, non ancora contro uno vero, e nulla è stato verificato da un controllo indipendente. Non usarlo per soldi veri.

## L'idea in tre righe

- Ogni operazione (un messaggio, una spesa, un pagamento) è una riga firmata che non si modifica più: per correggere si aggiunge una riga nuova.
- Un piccolo server di recapito, il **relay**, passa le righe cifrate da un dispositivo all'altro. Non può leggerle e non decide nulla. Gira in Docker e chiunque può ospitarne uno.
- La tua identità è una frase di 24 parole scritta su carta. Niente account, niente password.

## Da dove cominciare

| Se vuoi… | Leggi |
|---|---|
| Capire il progetto in cinque minuti | [Il protocollo in breve](docs/PROTOCOL_OVERVIEW.md) |
| Capire come ci si riconosce senza password | [Guida: autenticazione](docs/GUIDA_AUTENTICAZIONE.md) |
| Capire come viaggia e si conserva un messaggio | [Guida: chatboard](docs/GUIDA_CHATBOARD.md) |
| Capire come si calcolano saldi e pagamenti | [Guida: divisione delle spese](docs/GUIDA_SPESE.md) |
| Leggere tutte le regole | [Specifica del protocollo](docs/PROTOCOL.md) |
| Sapere cosa ha trovato il simulatore | [Risultati del simulatore](docs/SIMULATORE_RISULTATI.md) |
| Capire perché non un normale server con un database | [Pro e contro rispetto a un database centrale](docs/PRO_E_CONTRO.md) |
| Vedere la proposta sui canali con cui gli altri possono pagarti | [Proposta: canali di pagamento](docs/PROPOSTA_CANALI_PAGAMENTO.md) |
| Far girare il simulatore | [simulator/](simulator/README.md) |

Le tre guide sono scritte senza gergo e si leggono in quest'ordine. Non serve conoscere la crittografia.

## Cosa c'è nella repo

```
docs/
  PROTOCOL_OVERVIEW.md      sintesi del protocollo
  PROTOCOL.md               specifica completa (bozza 0.7): è il documento che fa fede
  REGOLE_CONSOLIDATE.md     le stesse regole in forma compatta, in inglese
  GUIDA_AUTENTICAZIONE.md   guida semplice: identità, dispositivi, 24 parole
  GUIDA_CHATBOARD.md        guida semplice: messaggi, consegna, cancellazione
  GUIDA_SPESE.md            guida semplice: spese, saldi, pagamenti, conflitti
  SIMULATORE_RISULTATI.md   cosa ha trovato il simulatore, senza gergo
  PRO_E_CONTRO.md           pro e contro rispetto a un'app con database centrale
  PROPOSTA_CANALI_PAGAMENTO.md  proposta, non in vigore: i canali di pagamento nel profilo
simulator/
  src/core/                 le regole scritte come programma (TypeScript)
  src/sim/                  il gruppo finto, le partite a caso, le regole d'oro
  test/                     scenari del catalogo, difetti trovati e attacchi, come test
reviews/
  2026-12-03-protocol-v0.3-review.md            review indipendente della bozza 0.3
  2026-12-03-protocol-v0.3-review-decisioni.md  cosa è stato deciso su ogni punto, e perché
  2026-12-04-protocol-v0.4-adversarial-review.md  review avversaria della bozza 0.4
  2026-12-04-protocol-v0.4-review-decisioni.md  cosa è stato deciso su ogni punto, e perché
  2026-12-04-protocol-v0.4-red-team-review.md  seconda review della bozza 0.4 (red team)
  2026-12-04-protocol-v0.4-red-team-review-decisioni.md  cosa è stato deciso su ogni punto, e perché
  2026-12-04-protocol-v0.6-review.md            prima review della bozza 0.6 e del simulatore
  2026-12-04-protocol-v0.6-review-grok-build.md  seconda review della bozza 0.6 e del simulatore
  2026-12-04-protocol-v0.6-review-decisioni.md  cosa è stato deciso su ogni punto delle due, e perché
```

- **[PROTOCOL.md](docs/PROTOCOL.md)** è la fonte delle regole. Se un altro documento dice una cosa diversa, ha ragione questo.
- **[REGOLE_CONSOLIDATE.md](docs/REGOLE_CONSOLIDATE.md)** è un elenco di lavoro, una regola per riga: serve a chi deve cercare difetti e a chi scriverà i test. Per ogni gruppo di regole dice se è eseguito dal simulatore o ancora solo su carta.
- **[reviews/](reviews/)** e **[SIMULATORE_RISULTATI.md](docs/SIMULATORE_RISULTATI.md)** sono la storia del progetto: le revisioni esterne con le decisioni prese, e ciò che il simulatore ha trovato. Gli altri documenti descrivono solo le regole in vigore, tranne le proposte, che lo dichiarano in apertura.

## Le scelte di fondo

- **Semplice prima di tutto.** Poche regole, e solo componenti maturi: libsodium per la crittografia, SQLite per i dati, Docker per il relay.
- **Nel dubbio si chiude.** Se una regola non sa decidere, non lascia passare.
- **Niente sparisce da solo.** Una voce dubbia resta visibile, "in sospeso" e fuori dai saldi, finché una persona non la conferma.
- **Prima versione volutamente ridotta:** un solo proprietario per gruppo, un solo relay, gruppi fino a 20 persone, al massimo 4 dispositivi a testa.

## Cosa viene dopo

1. ~~Scrivere le regole come programma (TypeScript), senza interfaccia.~~ Fatto.
2. ~~Un **simulatore** che le mette alla prova su migliaia di storie casuali, con un avversario che imbroglia.~~ Fatto per identità, gruppi, spese, chat e, con un relay finto e il tempo simulato, anche per consegne, inviti, recupero e telefoni che si spengono a metà.
3. Il relay in Docker.
4. Una chatboard come primo prototipo.
5. L'app delle spese.

Il simulatore viene prima di tutto il resto: è l'unico modo serio di sapere se le regole reggono. Prima di gestire soldi veri servirà anche un controllo indipendente della parte crittografica.

## Licenza

[MIT](LICENSE).
