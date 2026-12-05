# Verifica formale dei passaggi con chiavi e firme

Questa cartella contiene quattro modelli scritti per [Tamarin](https://tamarin-prover.com), un programma che controlla i protocolli di sicurezza. Gli si descrivono le regole (chi manda che cosa, chi firma, chi verifica) e le proprietà che si vogliono ("solo chi ha un invito entra"). Tamarin prova tutte le mosse possibili di chi attacca, con un numero qualunque di persone, telefoni e tentativi, e risponde in uno di due modi:

- **dimostrato** (✓): nessuna mossa rompe la proprietà, dentro i limiti del modello;
- **attacco trovato** (✗): ecco la sequenza di mosse che la rompe.

I modelli seguono `docs/PROTOCOL.md` (bozza 0.7) al commit `59e2f8a`. Il simulatore non è stato toccato.

Tutti i risultati qui sotto si riproducono con `./verifica.sh` (qualche minuto): lo script rilancia ogni modello in ogni variante, 38 combinazioni in tutto, e confronta gli esiti con quelli scritti in `attesi.txt`.

Si è usato solo Tamarin. ProVerif ha una verifica apposta per i "segreti deboli", ma il codice breve non è un segreto: nasce da dati pubblici. Il problema è un altro (trovare un'identità diversa con lo stesso codice) e si descrive meglio qui.

## In breve

**Solo chi ha un invito valido entra.** Con le regole di oggi e un relay ostile, no: l'invito lo controlla solo il relay, quindi se il relay mente nessun telefono se ne accorge. Quello che regge è una cosa più debole: entra solo la persona con cui il proprietario ha confrontato il codice. Regge però solo finché nessuno può prepararsi un'identità con lo stesso codice (vedi sotto). Con la richiesta d'ingresso firmata e controllata dal telefono del proprietario (rimedio già deciso, RTC-20) la proprietà è dimostrata: il telefono del proprietario rifiuta anche l'invito firmato da un ex membro con le sue vecchie chiavi.

**Un ex membro o un telefono bloccato non legge le buste nuove.** Per l'ex membro è dimostrato, per ogni evento scritto da chi sapeva già della rimozione (chi non lo sa ancora continua, inevitabilmente, a cifrare anche per lui). Per il telefono bloccato no: basta che un solo telefono del gruppo non abbia ancora ricevuto il blocco (il relay può nasconderglielo quanto vuole) perché quel telefono, facendo da "aiuto" per lo storico, rispedisca al telefono bloccato anche gli eventi nuovi, compresi quelli scritti da chi del blocco sapeva già. È il limite dichiarato in §18, ma più largo di come è scritto. Un rimedio semplice, provato nel modello, lo chiude.

**Una firma fatta per uno scopo non vale per un altro.** Dimostrato, a due condizioni che il protocollo già prevede: il telefono compone da sé i byte che firma (non firma byte ricevuti dal relay), e ogni tipo di oggetto ha il suo prefisso. Togliendo l'una o l'altra condizione Tamarin trova subito l'attacco.

**Il codice breve non si indovina a tavolino.** Il codice non è un segreto (nasce da dati pubblici), quindi la domanda giusta è: chi attacca può prepararsi a tavolino un'identità con lo stesso codice della vittima? Con le regole di oggi sì, con una tabella calcolata una volta sola (già noto, RTC-12). Il rimedio previsto, legare il codice all'invito, toglie la tabella (se abbinato alla richiesta firmata) ma **apre una strada più corta**: se chi attacca può far arrivare alla vittima un invito scelto da lui, gli bastano circa due milioni di tentativi invece di mille miliardi. Questo è il risultato nuovo più importante di questo lavoro.

**Aggiunta di un telefono con le 24 parole.** Le parole restano segrete e solo le parole aggiungono un telefono: dimostrato. Nella strada B c'è però un buco nel viaggio di ritorno: se l'AddDevice torna al dispositivo nuovo "come testo", chi attacca può sostituirlo e il dispositivo nuovo finisce dentro l'identità di chi attacca, senza alcun calcolo e qualunque sia la lunghezza del codice.

## Che cosa c'è nella cartella

| File | Che cosa descrive | Regole |
|---|---|---|
| `01_accesso_e_scopi.spthy` | accesso al relay con la challenge; firme legate allo scopo | S1, E2, E8 |
| `02_invito_e_ingresso.spthy` | invito, richiesta d'ingresso, codice breve, ammissione | S8 |
| `03_buste.spthy` | a quali telefoni arriva la chiave per leggere un evento; ex membri e telefoni bloccati | S3, S7, E7 |
| `04_nuovo_telefono.spthy` | aggiunta di un telefono, strada A e strada B | §12, I2 |
| `verifica.sh` | rilancia tutto e confronta con gli esiti attesi | |
| `attesi.txt` | gli esiti attesi, uno per riga | |
| `risultati/riepilogo.txt` | l'ultimo esito completo | |

Ogni modello ha delle **varianti**, che si accendono con l'opzione `-D`. Senza opzioni il modello segue le regole come sono scritte. Le varianti servono a tre cose: togliere una difesa per vedere se serve davvero, provare un rimedio, dare a chi attacca una capacità in più. Sono spiegate in testa a ogni file.

## Come si rilancia

Serve Tamarin 1.12.0 (con Maude 3.5.1). Con Nix: `nix-env -iA nixpkgs.tamarin-prover`. Poi:

```sh
./verifica.sh          # tutto
./verifica.sh 02       # solo il modello 02
```

Per una sola variante, e per vedere la traccia di un attacco:

```sh
export LANG=C.UTF-8 LC_ALL=C.UTF-8        # necessario: senza, Tamarin si ferma
tamarin-prover --prove -DFIX_CODICE -DCOMPLEANNO 02_invito_e_ingresso.spthy
tamarin-prover interactive .               # poi aprire http://127.0.0.1:3001: mostra i disegni
```

## Chi attacca

In tutti i modelli chi attacca controlla la rete e il relay: legge tutto, blocca, ritarda, cambia e inventa messaggi; decide che cosa mostrare a chi. Può crearsi identità, telefoni e gruppi propri. Può essere un membro, o un ex membro che conserva le sue vecchie chiavi. Può avere in mano un telefono rubato. Non può rompere la crittografia (firme, cifratura, hash) e non può cambiare ciò che due persone si dicono a voce o ciò che una persona legge su due schermi che ha davanti.

## Risultati

### 1. Accesso al relay e scopi delle firme

| Variante | il relay ammette solo chi ha firmato la **sua** challenge | challenge usata una volta sola | una firma vale solo per il suo scopo |
|---|---|---|---|
| regole come scritte | ✓ | ✓ | ✓ |
| `SENZA_LEGAME_RELAY` (la challenge non nomina il relay) | ✗ | ✓ | ✓ |
| `FIRMA_OPACA` (il telefono firma i byte che riceve) | non si può nemmeno enunciare | ✓ | ✗ |
| `SENZA_PREFISSI` | ✓ | ✓ | ✗ |

Le regole E2, E8 e S1 fanno quello che promettono. Le tre varianti mostrano che ciascuna difesa è necessaria. Senza il nome del relay nella challenge, un relay di chi attacca si fa firmare la challenge di un relay onesto ed entra al posto della vittima. Se il telefono firma byte scelti dal relay, o se mancano i prefissi, il relay si fa firmare come "challenge" quello che in realtà è un evento, una lista d'accesso o un invito.

### 2. Invito, richiesta d'ingresso e codice breve

Le persone: Anna è la proprietaria, Bruno vuole entrare. Tre proprietà:

- **persona giusta**: chi viene ammesso è la persona che ha letto il codice ad Anna;
- **gruppo giusto**: Bruno finisce nel gruppo di Anna, non in un altro;
- **invito valido**: chi viene ammesso aveva un invito firmato da un membro attuale, non scaduto.

Due capacità in più per chi attacca, che il modello non può scoprire da solo perché non sa contare i bit:

- `PRECALCOLO`: una **tabella** di identità proprie preparata prima, in cui trovare un'identità con lo stesso codice di chiunque. Funziona solo se nel calcolo del codice non entra nulla di nuovo che chi attacca non possa scegliere.
- `COMPLEANNO`: una **ricerca a coppie**. Chi attacca fa variare sia i propri dati sia quelli che finiscono sullo schermo della vittima, e cerca una coppia con lo stesso codice. Costa la radice quadrata dei tentativi.

| Variante | persona giusta | gruppo giusto | invito valido |
|---|---|---|---|
| **bozza 0.7, relay ostile** | ✓ | ✗ | ✗ |
| bozza 0.7 + `PRECALCOLO` | ✗ | ✗ | ✗ |
| bozza 0.7 + `COMPLEANNO` | ✓ | ✗ | ✗ |
| bozza 0.7, nessun furto di chiavi (`SENZA_FURTI`) | ✓ | ✗ | ✗ |
| `INVITO_AUTENTICO` (invito consegnato di persona) | ✓ | ✓ | ✗ |
| `RELAY_ONESTO` | ✓ | ✓ | ✓ |
| `RELAY_ONESTO` + `PRECALCOLO` | ✗ | ✗ | ✓ |
| `FIX_DUE_SENSI` (anche Bruno confronta il codice di Anna) | ✓ | ✓ | ✗ |
| `FIX_CODICE` (codice legato a gruppo e invito, RTC-12) | ✓ | ✓ | ✗ |
| `FIX_CODICE` + `PRECALCOLO` | ✗ | ✗ | ✗ |
| `FIX_CODICE` + `COMPLEANNO` | ✗ | ✗ | ✗ |
| `FIX_CODICE` + `COMPLEANNO` + `INVITO_AUTENTICO` | ✓ | ✓ | ✓ |
| `FIX_RICHIESTA` (richiesta firmata, RTC-20) | ✓ | ✓ | ✓ |
| `FIX_RICHIESTA` + `PRECALCOLO` | ✗ | ✗ | ✓ |
| `FIX_RICHIESTA` + `COMPLEANNO` | ✓ | ✓ | ✓ |
| `FIX_RICHIESTA` + `FIX_DUE_SENSI` | ✓ | ✓ | ✓ |
| `FIX_RICHIESTA` + `FIX_CODICE` | ✓ | ✓ | ✓ |
| `FIX_RICHIESTA` + `FIX_CODICE` + `PRECALCOLO` | ✗ (solo con un complice dentro) | ✗ | ✓ |
| `FIX_RICHIESTA` + `FIX_CODICE` + `COMPLEANNO` | ✗ | ✗ | ✓ |
| `FIX_RICHIESTA` + `FIX_CODICE` + `COMPLEANNO` + `SENZA_FURTI` | ✗ | ✗ | ✓ |
| `FIX_RICHIESTA` + `FIX_CODICE` + `COMPLEANNO` + `INVITO_AUTENTICO` | ✓ | ✓ | ✓ |

Come leggere la tabella:

- Le prime righe confermano ciò che le review avevano già visto leggendo (RTC-20): con un relay ostile l'invito non protegge, e Bruno può finire in un gruppo sbagliato.
- La richiesta firmata (`FIX_RICHIESTA`) sistema l'invito e il gruppo. Non sistema la tabella.
- Il codice legato all'invito (`FIX_CODICE`) da solo non ferma nemmeno la tabella: se il telefono di Anna non controlla l'invito, l'identificativo dell'invito lo sceglie chi attacca. I due rimedi servono insieme; e anche insieme, un membro complice che firma un invito con un identificativo scelto prima può ancora usare la tabella.
- Con il codice legato all'invito compare la ricerca a coppie, anche con la richiesta firmata. Sparisce solo se l'invito arriva a Bruno senza poter essere sostituito.
- Nessuna riga regge sia alla tabella sia alla ricerca a coppie senza chiedere qualcosa in più (invito consegnato di persona, nessun complice fra i membri). Con un codice corto calcolato da dati pubblici non c'è una combinazione che vada bene da sola: bisogna allungare il codice o cambiare tipo di confronto (vedi "Rimedi").

### 3. Buste

Due proprietà, per un evento scritto da chi sapeva già della rimozione (o del blocco): nessuno imbusta quell'evento per l'ex membro (o per il telefono bloccato), e quindi il suo contenuto non esce da lì.

| Variante | ex membro | telefono bloccato |
|---|---|---|
| regole come scritte | ✓ | ✗ |
| `AIUTO_ANCHE_IN_ATTESA` (chi aiuta rispedisce anche eventi non ancora valutati) | ✗ | ✗ |
| `BLOCCHI_CON_GLI_EVENTI` (rimedio) | ✓ | ✓ |

In tutte le varianti sono dimostrate anche due proprietà di base: le buste vanno solo a telefoni autorizzati dalla radice di una persona ammessa nel gruppo, e il contenuto di un evento esce solo se qualcuno lo ha imbustato per un telefono le cui chiavi sono in mano a chi attacca. Rete e relay da soli non leggono nulla.

Perché l'ex membro è protetto e il telefono bloccato no: ogni evento cita, con `auth`, la testa del registro che il suo autore conosceva. Per valutarlo bisogna avere quel pezzo di registro, quindi anche la rimozione (E7). Chi ha valutato l'evento sa della rimozione e non lo rispedisce all'ex membro. Per i blocchi questa catena non c'è, perché gli eventi del gruppo non citano gli eventi d'identità.

### 4. Aggiunta di un telefono

In tutte le varianti sono dimostrate: le 24 parole non escono (né dalla rete né da un telefono rubato); solo le 24 parole aggiungono un telefono (un telefono rubato non ne aggiunge altri).

Per la strada B:

- **dispositivo giusto** (andata): il telefono aggiunto all'identità è quello che la persona ha fra le mani, non uno di chi attacca;
- **identità giusta** (ritorno): il dispositivo nuovo finisce nell'identità della persona, non in quella di chi attacca;
- **prova di possesso riusabile**: la chiave di un dispositivo può essere registrata sotto un'altra identità senza alcun furto.

| Variante | dispositivo giusto | identità giusta | prova riusabile altrove |
|---|---|---|---|
| **bozza 0.7, andata e ritorno come testo** | ✓ | ✗ | sì |
| bozza 0.7, nessun furto (`SENZA_FURTI`) | ✓ | ✗ | sì |
| + `PRECALCOLO` | ✗ | ✗ | sì |
| `QR_ANDATA` + `PRECALCOLO` | ✓ | ✗ | sì |
| `QR_RITORNO` | ✓ | ✓ | sì |
| QR nei due sensi + `PRECALCOLO` | ✓ | ✓ | sì |
| `FIX_CODICE_DOPO` (secondo confronto dopo il ritorno) | ✓ | ✓ | sì |
| `FIX_CODICE_DOPO` + `PRECALCOLO` | ✗ | ✓ | sì |
| `FIX_POP` (la prova di possesso nomina l'identità) | ✓ | ✓ | no |
| `FIX_POP` + `PRECALCOLO` | ✗ | ✓ | no |

## Attacchi trovati

Per ognuno è indicato se era già noto dalle review nel repository o se è nuovo. "Nuovo" vuol dire: non l'ho trovato nelle review presenti in `reviews/`.

### Nuovi

**N1. Il codice legato all'invito apre la ricerca a coppie.** *(modello 2, `FIX_CODICE` + `COMPLEANNO`)*
Il rimedio previsto per RTC-12 ("codici brevi legati all'invito", decisioni del 4 dicembre, §9) calcola il codice da userId, gruppo e identificativo dell'invito. Il telefono di Bruno prende gruppo e identificativo dall'invito che ha ricevuto, e non ha modo di controllarlo: non conosce ancora i telefoni dei membri. Chi attacca prepara circa un milione di inviti falsi e circa un milione di identità proprie, e cerca un invito falso e un'identità propria che diano lo stesso codice (i conti si fanno con lo userId di Bruno, che è pubblico). Fa arrivare a Bruno quell'invito falso, e presenta ad Anna la richiesta con quell'identità e con un invito vero qualunque, per esempio uno intercettato. Bruno legge il suo codice, Anna vede lo stesso codice e ammette chi attacca credendo che sia Bruno. La richiesta firmata non aiuta: quella di chi attacca è in regola. Riesce senza alcun furto di chiavi (variante `SENZA_FURTI`).
Condizioni: chi attacca deve poter sostituire l'invito prima che arrivi a Bruno (un invito inoltrato in una chat, una mail), e deve conoscere lo userId di Bruno, cosa normale se Bruno usa già l'app.
Peso: con 40 bit il lavoro scende da circa 2^40 a circa 2^21 calcoli. Il modello dimostra la conseguenza logica (chi trova una coppia entra al posto di Bruno), non il numero: quello è aritmetica, vedi "Stime".

**N2. Strada B: il dispositivo nuovo finisce nell'identità di chi attacca.** *(modello 4, variante base)*
Il confronto del codice protegge solo l'andata (dal dispositivo nuovo al telefono fidato). Al ritorno il dispositivo nuovo accetta qualunque AddDevice che contenga le sue chiavi e sia firmato da una radice: non sa quale sia la radice giusta. Se il ritorno viaggia "come testo", chi attacca copia la richiesta (è pubblica), firma un AddDevice con una radice sua e lo consegna al dispositivo nuovo. Da quel momento tutto ciò che la persona fa su quel dispositivo avviene nell'identità di chi attacca, che lo legge dai propri telefoni. Non serve alcun calcolo, non serve alcun furto (variante `SENZA_FURTI`) e la lunghezza del codice non conta.
Peso: i gruppi che la persona ha già non sono toccati, e chi ne ha probabilmente si accorge che sul dispositivo nuovo non compaiono. Il rischio vero è per chi comincia da quel dispositivo, o non ci fa caso e ci crea un gruppo nuovo.
È collegato a RTC-13 (che guarda l'andata) e a RTC-21 (la prova di possesso non nomina l'identità), ma il verso del ritorno non l'ho trovato scritto.

**N3. Telefono bloccato: basta un telefono rimasto indietro.** *(modello 3, variante base)*
§18 dice che un dispositivo che non ha ricevuto il blocco continua a cifrare per il telefono rubato. Il modello mostra che questo vale anche per gli eventi **degli altri**: Anna sa del blocco e scrive un evento senza imbustarlo per il telefono rubato; il telefono di Carla, a cui il relay non ha mai consegnato il blocco, riceve l'evento, lo valuta, e quando il telefono rubato chiede lo storico (S7) glielo rispedisce. Finché un solo telefono del gruppo è all'oscuro, il telefono rubato legge tutto il nuovo. Con un relay ostile "finché" può voler dire per sempre.
È un allargamento di un limite dichiarato, non una regola violata.

**N4. S7 non dice in modo esplicito che si rispediscono solo eventi valutati.** *(modello 3, `AIUTO_ANCHE_IN_ATTESA`)*
Se un telefono rispedisse anche gli eventi che possiede ma non ha ancora valutato, un ex membro leggerebbe le buste nuove: il telefono che aiuta non ha ancora visto la rimozione. La regola dell'ordine causale in S7 lo lascia intendere e il simulatore fa la cosa giusta, ma conviene scriverlo, perché la protezione dell'ex membro dipende tutta da lì.

**N5. I due rimedi sul codice breve servono insieme, e non bastano.** *(modello 2)*
`FIX_CODICE` senza `FIX_RICHIESTA` non ferma la tabella; `FIX_RICHIESTA` senza `FIX_CODICE` nemmeno; insieme la fermano, salvo un membro complice. È una precisazione sull'ordine dei lavori più che un attacco.

### Già noti, confermati dal modello

**C1. Con un relay ostile l'invito non protegge (RTC-20).** Il relay mostra ad Anna una richiesta di Bruno anche se Bruno non ha un invito valido per quel gruppo: invito inventato, scaduto, firmato da un ex membro, oppure valido per un **altro gruppo di Anna** (questo caso resta anche se l'invito è consegnato di persona). Il danno è limitato, perché entra comunque una persona che Anna ha riconosciuto a voce; ma scadenza e revoca dell'invito, contro un relay ostile, non contano.

**C2. Gruppo sbagliato (RTC-20).** Bruno riceve un invito sostituito, che porta a un gruppo creato da chi attacca. Legge il codice ad Anna. Il relay mostra ad Anna la richiesta di Bruno come se fosse per il gruppo vero; Anna ammette e dice "fatto". Il telefono di Bruno entra nel gruppo falso, che Bruno crede di Anna, e lì Bruno scrive le sue spese. Riesce senza alcun furto di chiavi. Lo chiudono, ciascuno da solo: la richiesta firmata, il codice legato al gruppo, il confronto nei due sensi.

**C3. Tabella sul codice breve (RTC-12).** Il codice dipende solo dallo userId: chi ha una tabella di identità proprie ne trova una con lo stesso codice di Bruno e viene ammesso al suo posto. La tabella si calcola una volta e vale per tutti.

**C4. Strada B, andata (RTC-13).** Con una tabella di richieste proprie, chi attacca sostituisce la richiesta che viaggia come testo e fa aggiungere un proprio telefono all'identità della vittima. È il caso più grave: quel telefono legge tutti i gruppi. Con il QR all'andata non riesce.

**C5. Prova di possesso riusabile (RTC-21).** Confermato: la chiave e la prova di un dispositivo altrui si possono mettere in un AddDevice firmato da un'altra radice. I2 dice che è innocuo perché il `deviceId` cambia; N2 mostra un caso in cui non lo è.

**C6. Firme su byte scelti dal relay (RTC-16).** Se il telefono firma la challenge così come la riceve, il relay si fa firmare un evento, una lista o un invito.

**C7. La challenge deve nominare il relay (S1, RTC-19).** Senza, un relay di chi attacca entra su un relay onesto al posto della vittima. La difesa funziona solo se "identità del relay" è definita in modo che il telefono la conosca prima di firmare.

## Rimedi

Rimedi provati nel modello (le varianti corrispondenti sono dimostrate):

1. **Richiesta d'ingresso firmata**, con l'invito allegato, controllata dal telefono del proprietario (RTC-20, `FIX_RICHIESTA`). Dà "invito valido" e "gruppo giusto" anche con un relay ostile.
2. **Blocchi che viaggiano con gli eventi** (`BLOCCHI_CON_GLI_EVENTI`): l'autore allega alla busta, o cita, i BlockDevice che conosce per i telefoni dei membri; chi riceve li applica prima di valutare e prima di rispondere a richieste di storico. Con questa regola il telefono bloccato è trattato come l'ex membro. Nel modello la regola è scritta come ipotesi (chi valuta un evento conosce i blocchi che conosceva il suo autore): come farla rispettare nei byte resta da progettare.
3. **Strada B, ritorno**: o un QR anche al ritorno (`QR_RITORNO`), o un secondo confronto dopo il ritorno su un codice che copre richiesta e identità (`FIX_CODICE_DOPO`), o una prova di possesso che nomina l'identità, letta con un QR dal telefono fidato prima di cominciare (`FIX_POP`, che chiude anche C5). Il secondo confronto si aggiunge al primo, non lo sostituisce. Il percorso "testo" all'andata resta esposto alla tabella (C4) in tutti i casi; con `FIX_POP` la tabella va però preparata contro una persona precisa.
4. **S7**: scrivere che si rispediscono solo eventi valutati.

Sul codice breve di S8 il modello non indica un rimedio, indica un vincolo: tutto ciò che il telefono di Bruno prende da un invito che non può controllare, chi attacca lo può far variare. Tre strade possibili, non provate nel modello:

- lasciare il codice sul solo userId (così la ricerca a coppie non ha appigli: riga `FIX_RICHIESTA` + `COMPLEANNO`) e **allungarlo**, per esempio a 60 bit, in modo che la tabella diventi impraticabile;
- legarlo all'invito ma portarlo ad almeno 80 bit, perché con la ricerca a coppie la resistenza vera è la metà dei bit;
- sostituire il codice calcolato con un **confronto a impegno**: il telefono di Bruno si impegna su un numero casuale, quello di Anna risponde con il suo, Bruno rivela il proprio, e il codice nasce da entrambi. Nessuna ricerca a tavolino aiuta e 40 bit bastano. Richiede due messaggi in più mentre i due sono al telefono.

Lo stesso avvertimento vale per il "sale scelto dal telefono fidato" proposto per la strada B (RTC-13): se il sale arriva al dispositivo nuovo come testo, chi attacca lo può far variare.

## Stime

Queste cifre non vengono da Tamarin: sono conti, fatti supponendo un hash lento da 0,1 secondi (la bozza non ne fissa i parametri, RTC-12).

| Che cosa | Tentativi | Tempo |
|---|---|---|
| Tabella sul codice di oggi (40 bit, solo userId), una volta per tutte | 2^40 | circa 3.500 anni di un processore (in affitto: qualche centinaio di migliaia di euro); circa un anno di un processore se l'hash fosse veloce |
| Ricerca a coppie con il codice legato all'invito (40 bit), per ogni vittima | circa 2^21 | circa 60 ore di un processore, pochi minuti in affitto |
| Stessa ricerca con 80 bit | circa 2^41 | circa 7.000 anni di un processore |
| Tabella con il codice a 60 bit | 2^60 | miliardi di anni di un processore |

## Che cosa il modello non dice

- È un modello **simbolico**: firme, cifratura e hash sono perfetti. Non vede errori di implementazione, chiavi deboli (RTC-14), formati dei byte, tempi, quote.
- Non sa contare i bit. La tabella e la ricerca a coppie sono capacità date a chi attacca per ipotesi, scritte come regole in chiaro nei file; il modello ne dimostra le conseguenze, non il costo.
- **TLS non c'è.** Il modello 1 dice chi ha firmato che cosa, non a chi appartiene la connessione dopo la firma.
- Nel modello 2 ogni persona ha una sola richiesta d'ingresso aperta, e chi viene ammesso non invita a sua volta (un complice può però essere già fra i membri). Relay, testa del registro e data di scadenza dentro l'invito sono ridotti all'essenziale.
- Nel modello 3 le firme non ci sono: AddMember, RemoveMember, AddDevice e BlockDevice sono trattati come autentici (le firme sono nei modelli 1 e 4) e chi attacca decide solo se e quando consegnarli. La riammissione di un ex membro non è modellata. La busta è ridotta a "contenuto cifrato per la chiave di un telefono".
- Nel modello 4 ogni dispositivo ha una sola chiave invece di due, e la bozza non dice da che cosa nasce il codice della strada B: si è supposto il caso migliore, cioè che copra tutta la richiesta.
- Restano fuori: le regole del registro (chi può decidere che cosa), il manifest (S9), i checkpoint (S5), le quote, la cancellazione, il recupero (§13) oltre a ciò che ha in comune con la strada A.
- Un "dimostrato" vale per il modello. Se una regola del protocollo cambia, il modello va aggiornato e rilanciato.
