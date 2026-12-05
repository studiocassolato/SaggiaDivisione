---------------------------- MODULE SaggiaDivisione ----------------------------
(***************************************************************************)
(* Modello del nucleo del protocollo SaggiaDivisione v0.7.                 *)
(*                                                                         *)
(* Riferimenti: docs/PROTOCOL.md, docs/REGOLE_CONSOLIDATE.md e             *)
(* l'implementazione di riferimento simulator/src/core/evaluate.ts.        *)
(*                                                                         *)
(* Idea di fondo, la stessa del protocollo: lo stato di un gruppo e' una   *)
(* funzione dell'INSIEME di eventi che un telefono possiede. Qui quella    *)
(* funzione si chiama Reg (registro e membership, livelli 0-3) piu' Fin    *)
(* (quarantena, spese e pagamenti, livello 4 e regole di dominio).         *)
(*                                                                         *)
(* Astrazioni:                                                             *)
(*  - firme e cifratura non ci sono: un attore puo' solo creare eventi con *)
(*    le chiavi che ha (i propri telefoni, la propria radice, un telefono  *)
(*    rubato);                                                             *)
(*  - l'identificativo di un evento e' la sua posizione nella sequenza ev; *)
(*    l'ordine degli hash, che serve solo allo spareggio tra anelli        *)
(*    concorrenti (C3), e' la relazione lo, scelta in tutti i modi;        *)
(*  - di ogni evento si tiene il passato causale gia' chiuso (campo past): *)
(*    e' cio' che il protocollo ricava da prev, auth, deps e refs;         *)
(*  - "cita un hash che non esiste" e' il campo ph (in deps) oppure        *)
(*    auth = PH: l'evento resta in attesa per sempre.                      *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
  BaseKind,     \* storia iniziale: "trio", "vuoto", "quattro" oppure "solo" (vedi BaseEvents)
  MaxEv,        \* numero massimo di eventi di gruppo, storia iniziale compresa
  MaxAdv,       \* numero massimo di eventi firmati dall'avversario
  MaxBlk,       \* numero massimo di blocchi di telefoni
  Malicious,    \* utenti malevoli (hanno i propri telefoni e la propria radice)
  MalDevs,      \* telefoni che l'utente malevolo usa per firmare
  Stealable,    \* telefoni di utenti onesti che possono essere rubati (uno per partita)
  ActiveDevs,   \* telefoni onesti che agiscono
  HonLinks,     \* decisioni che il proprietario onesto puo' firmare: <<tipo, posto, utente>>
  HonKinds,     \* tipi di eventi onesti: "Exp","Pay","Conf","Void","Leave","Acc","Note"
  Pairs,        \* coppie <<posto, posto>> usate per spese (chi paga, chi deve) e pagamenti (da, a)
  AdvKinds,     \* tipi di eventi che l'avversario puo' firmare
  AdvLinks,     \* decisioni che l'avversario puo' firmare: <<tipo, posto, utente>>
  Phantom,      \* TRUE: l'avversario puo' citare hash che non esistono
  AdvPast,      \* "minmax": passato dichiarato minimo o completo; "tutti": anche tutti i casi intermedi
  ViewMode,     \* "minmax": un onesto firma sapendo solo il suo o tutto; "tutte": anche le viste intermedie
  BlockNothing, \* TRUE: la vittima puo' anche bloccare con "non accetto nulla"
  FixGap,       \* TRUE: prova la correzione proposta alla regola delle lacune del registro
  Checks,       \* proprieta' da controllare: sottoinsieme di {"P1","P2","P3","P3s","M3","LV","P4","P5"}
  Exempt,       \* limiti dichiarati da non segnalare: sottoinsieme di {"ownblock","neverheld"}
  Guasto,       \* controprova: una regola tolta apposta ("consenso","annullo","blocco","rimosso","uscita");
                \* "nessuno" = le regole vere del protocollo
  Riduzione,    \* TRUE: tra ordini equivalenti di firme oneste se ne esplora uno solo (vedi POR); FALSE: tutti
  SampleRate    \* per il confronto con il simulatore: stampa uno stato ogni SampleRate (0 = mai)

VARIABLES
  ev,      \* sequenza di tutti gli eventi di gruppo mai firmati
  blk,     \* sequenza dei blocchi di telefoni (livello identita')
  lo,      \* ordine degli hash tra gli anelli di chi puo' scriverli: <<a, b>> = l'hash di a e' piu' basso di b
  stolen,  \* telefoni rubati
  fr0,     \* per ogni telefono rubato: l'ultimo evento onesto (la frontiera giusta), 0 se non c'e'
  lastH,   \* se l'ultimo passo e' stato una firma onesta, il suo evento; altrimenti 0 (serve alla riduzione)
  flag     \* esito dei controlli fatti sul passo appena compiuto
vars == <<ev, blk, lo, stolen, fr0, lastH, flag>>

----------------------------------------------------------------------------
(* Persone, telefoni, posti *)
Owner == "A"
Users == {"A", "B", "C"}
Devices == {"a1", "a2", "b1", "b2", "c1", "c2"}
Roots == {"rA", "rB", "rC"}
DevUser == [d \in Devices |-> IF d \in {"a1", "a2"} THEN "A" ELSE IF d \in {"b1", "b2"} THEN "B" ELSE "C"]
RootUser == [r \in Roots |-> IF r = "rA" THEN "A" ELSE IF r = "rB" THEN "B" ELSE "C"]
DevIdx == [d \in Devices |-> CASE d = "a1" -> 1 [] d = "a2" -> 2 [] d = "b1" -> 3 [] d = "b2" -> 4 [] d = "c1" -> 5 [] d = "c2" -> 6]
OwnerPrincipal == {"a1", "a2"}   \* i due telefoni del proprietario sono entrambi principali
OwnerRoot == "rA"
Seats == {"mA", "mB", "mC", "mD", "mZ"}
NoU == "-"    \* nessun utente
NoS == "-"    \* nessun posto
PH == -1      \* hash che non esiste
UserOf(x) == IF x \in Devices THEN DevUser[x] ELSE RootUser[x]

RegTypes == {"CG", "Add", "Rem", "Ann", "AcC"}          \* famiglia registro (anelli e note)
ContentTypes == {"Acc", "Exp", "Pay", "Conf", "Void"}   \* famiglia membri, tranne Leave

Max(S) == CHOOSE x \in S : \A y \in S : y <= x
Min(S) == CHOOSE x \in S : \A y \in S : x <= y

(* Un evento. t = tipo; by = telefono o radice che firma; prev = evento precedente dello stesso telefono;
   auth = punto del registro indicato; past = passato causale; ph = cita un hash inesistente;
   ref = bersaglio (Ann, AcC, Acc, Conf, Void); s1, s2 = posti; u = utente (Add) o titolare atteso (Rem);
   x1, x2 = chi l'autore ha visto sui posti s1, s2 (impronta);
   campi "fantasma", che il protocollo non vede: th = "h" onesto, "t" ladro, "m" utente malevolo;
   late = firmato da chi in quel momento non aveva piu' un posto; kb = blocchi noti a chi firmava;
   pc = catena prev fino all'evento stesso. *)
E(t, by, prev, auth, past, ph, ref, s1, s2, u, x1, x2, th, late, kb, id, evs) ==
  [t |-> t, by |-> by, prev |-> prev, auth |-> auth, past |-> past, ph |-> ph, ref |-> ref,
   s1 |-> s1, s2 |-> s2, u |-> u, x1 |-> x1, x2 |-> x2, th |-> th, late |-> late, kb |-> kb,
   pc |-> IF by \in Devices /\ t # "CG" THEN (IF prev = 0 THEN {} ELSE evs[prev].pc) \cup {id} ELSE {}]

(* Storia iniziale. "trio": Anna crea il gruppo (posto mA) e aggiunge Bruno (mB) e Carla (mC).
   "vuoto": al posto di Carla c'e' un posto mD creato senza persona. "quattro": trio piu' il posto vuoto mD.
   "solo": Anna e il posto vuoto mD; Bruno e Carla sono ancora fuori. *)
BaseEvents ==
  LET e1 == E("CG", "a1", 0, 0, {}, FALSE, 0, "mA", NoS, NoU, NoU, NoU, "h", FALSE, {}, 1, <<>>)
      e2 == [e1 EXCEPT !.t = "Add", !.auth = 1, !.past = {1}, !.s1 = "mB", !.u = "B", !.pc = {2}]
      e3 == [e2 EXCEPT !.prev = 2, !.auth = 2, !.past = {1, 2}, !.s1 = "mC", !.u = "C", !.pc = {2, 3}]
      e3v == [e3 EXCEPT !.s1 = "mD", !.u = NoU]
      e4 == [e3 EXCEPT !.prev = 3, !.auth = 3, !.past = {1, 2, 3}, !.s1 = "mD", !.u = NoU, !.pc = {2, 3, 4}]
  IN CASE BaseKind = "trio" -> <<e1, e2, e3>>
       [] BaseKind = "vuoto" -> <<e1, e2, e3v>>
       [] BaseKind = "quattro" -> <<e1, e2, e3, e4>>
       [] BaseKind = "solo" -> <<e1, [e2 EXCEPT !.s1 = "mD", !.u = NoU]>>
BaseK == 1..Len(BaseEvents)   \* la storia iniziale la conoscono tutti

----------------------------------------------------------------------------
(* LIVELLI 0-3: completezza, blocchi, registro di controllo, membership.
   evs = eventi, blks = blocchi, ord = ordine degli hash degli anelli (insieme di coppie),
   K = eventi posseduti dal telefono, KB = blocchi posseduti. *)

Poison(evs, i) == evs[i].ph \/ evs[i].auth = PH
NoIv == [u |-> NoU, seat |-> NoS, st |-> 0, en |-> 0, cl |-> 0]
SeatInit == [s \in Seats |-> [ex |-> FALSE, h |-> NoU, cwu |-> FALSE, fa |-> 0]]
(* M1: il soggiorno dell'utente u che copre il punto idx del registro efficace *)
IvAt(ivs, u, idx) ==
  LET c == {iv \in ivs : iv.u = u /\ iv.st <= idx /\ (iv.en = 0 \/ idx < iv.en)}
  IN IF c = {} THEN NoIv ELSE CHOOSE iv \in c : TRUE
SeatOf(fin, u) == IF \E s \in Seats : fin[s].ex /\ fin[s].h = u THEN CHOOSE s \in Seats : fin[s].ex /\ fin[s].h = u ELSE NoS

Reg(evs, blks, ord, K, KB) ==
  LET \* E5, E7: valutabili sono gli eventi completi (possiedo tutto cio' che citano, a catena)
      V == {i \in K : ~Poison(evs, i) /\ evs[i].past \subseteq K /\ \A j \in evs[i].past : ~Poison(evs, j)}
      pend == K \ V
      \* I7: insieme accettato dei telefoni bloccati
      hasB == {d \in Devices : \E b \in KB : blks[b].dev = d}
      accOf == TLCEval([d \in hasB |->
                 LET M == {b \in KB : blks[b].dev = d /\ blks[b].fr # 0}
                 IN IF M = {} THEN {}
                    ELSE {i \in K : \A b \in M : LET f == blks[b].fr IN f \in V /\ f # 1 /\ evs[f].by = d /\ i \in evs[f].pc}])
      bo == {i \in K : i # 1 /\ evs[i].by \in hasB /\ i \notin accOf[evs[i].by]}
      frMissOwner == \E b \in KB : blks[b].fr # 0 /\ blks[b].fr \notin V /\ DevUser[blks[b].dev] = Owner
      \* C1, C2: anelli e note
      annul == {evs[i].ref : i \in {j \in V : evs[j].t = "Ann" /\ evs[j].by = OwnerRoot}}
      accc == {evs[i].ref : i \in {j \in V : evs[j].t = "AcC" /\ evs[j].by = OwnerRoot}}
      IsLink(i) == i = 1 \/ (evs[i].t \in {"Add", "Rem"} /\ evs[i].by \in OwnerPrincipal \cup {OwnerRoot})
      HasAct(i) == i = 1 \/ (~(i \in annul /\ evs[i].by \in hasB) /\ (i \notin bo \/ i \in accc))
      act == {i \in V : IsLink(i) /\ HasAct(i)}
      RECURSIVE EffUp(_)
      EffUp(p) == IF p \notin V THEN 0 ELSE IF ~IsLink(p) THEN 0 ELSE IF HasAct(p) THEN p ELSE EffUp(evs[p].auth)
      par == TLCEval([l \in act \ {1} |-> EffUp(evs[l].auth)])
      Kids(p) == {l \in act \ {1} : par[l] = p}
      \* C3, "chi sapeva viene dopo": tra i candidati vince il piu' basso tra quelli che non ne conoscono altri
      RECURSIVE Build(_, _)
      Build(p, cand) ==
        IF cand = {} THEN p
        ELSE LET minimal == {c \in cand : \A o \in cand \ {c} : o \notin evs[c].past}
                 win == CHOOSE c \in minimal : \A o \in minimal \ {c} : <<c, o>> \in ord
             IN Build(Append(p, win), Kids(win) \cup {c \in cand \ {win} : win \in evs[c].past})
      path == Build(<<1>>, Kids(1))
      pset == {path[k] : k \in 1..Len(path)}
      pidx == TLCEval([l \in pset |-> CHOOSE k \in 1..Len(path) : path[k] = l])
      \* C10: effetto di ogni anello sui posti, lungo il registro efficace
      RECURSIVE Fold(_, _, _, _)
      Fold(i, st, ivs, acc) ==
        IF i > Len(path) THEN [states |-> acc, ivs |-> ivs]
        ELSE LET l == path[i]
                 e == evs[l]
                 open(u) == ivs \cup {[u |-> u, seat |-> e.s1, st |-> i, en |-> 0, cl |-> 0]}
                 r == IF e.t = "CG"
                        THEN [st |-> [st EXCEPT ![e.s1] = [ex |-> TRUE, h |-> Owner, cwu |-> FALSE, fa |-> l]], ivs |-> open(Owner)]
                      ELSE IF e.t = "Add"
                        THEN IF e.u # NoU /\ SeatOf(st, e.u) # NoS THEN [st |-> st, ivs |-> ivs]
                             ELSE IF ~st[e.s1].ex
                               THEN [st |-> [st EXCEPT ![e.s1] = [ex |-> TRUE, h |-> e.u, cwu |-> (e.u = NoU), fa |-> IF e.u = NoU THEN 0 ELSE l]],
                                     ivs |-> IF e.u = NoU THEN ivs ELSE open(e.u)]
                             ELSE IF st[e.s1].h = NoU /\ e.u # NoU
                               THEN [st |-> [st EXCEPT ![e.s1].h = e.u, ![e.s1].fa = IF @ = 0 THEN l ELSE @], ivs |-> open(e.u)]
                             ELSE [st |-> st, ivs |-> ivs]
                      ELSE \* "Rem": vale solo se sul posto c'e' proprio chi la decisione si aspettava
                        LET h == st[e.s1].h
                        IN IF st[e.s1].ex /\ h # NoU /\ h # Owner /\ e.u = h
                             THEN [st |-> [st EXCEPT ![e.s1].h = NoU],
                                   ivs |-> {IF iv.u = h /\ iv.en = 0 THEN [iv EXCEPT !.en = i, !.cl = l] ELSE iv : iv \in ivs}]
                             ELSE [st |-> st, ivs |-> ivs]
             IN Fold(i + 1, r.st, r.ivs, Append(acc, r.st))
      fold == Fold(1, SeatInit, {}, <<>>)
      states == fold.states
      ivs == fold.ivs
      final == states[Len(path)]
      \* C7: punto del registro a cui un evento si aggancia
      anc == TLCEval([i \in V |->
               IF evs[i].auth \in pset THEN pidx[evs[i].auth]
               ELSE LET c == evs[i].past \cap pset IN IF c = {} THEN 1 ELSE Max({pidx[x] : x \in c})])
      \* M2: Leave. Chiude un soggiorno ancora aperto, o uno chiuso da un anello che conosceva l'uscita
      leaves == {i \in V : evs[i].t = "Leave"}
      lvIv == TLCEval([i \in leaves |->
                IF evs[i].by \in Devices /\ UserOf(evs[i].by) # Owner /\ i \notin bo
                THEN IvAt(ivs, UserOf(evs[i].by), anc[i]) ELSE NoIv])
      leff == {i \in leaves : lvIv[i] # NoIv /\ (lvIv[i].en = 0 \/ i \in evs[path[lvIv[i].en]].past)}
      left == {iv.u : iv \in {x \in ivs : x.en = 0 /\ \E i \in leff : lvIv[i] = x}}
      cur == {final[s].h : s \in {x \in Seats : final[x].ex /\ final[x].h # NoU}} \ left
      \* C3: lacune del registro e autori di lacune
      gapC == {i \in pend : evs[i].t \in RegTypes \/ evs[i].auth \notin V}
      rgaps == \/ \E i \in gapC : /\ evs[i].t \in RegTypes
                                  /\ evs[i].by \in OwnerPrincipal \cup {OwnerRoot}
                                  /\ ~(FixGap /\ i \in bo /\ i \notin accc)
               \/ \E i \in gapC : evs[i].t \notin RegTypes /\ UserOf(evs[i].by) = Owner /\ i \notin bo
               \/ frMissOwner
      gauth == {UserOf(evs[i].by) : i \in {j \in gapC : /\ evs[j].t \notin RegTypes /\ j \notin bo
                                                         /\ UserOf(evs[j].by) # Owner
                                                         /\ SeatOf(final, UserOf(evs[j].by)) # NoS}}
  IN [V |-> V, pend |-> pend, bo |-> bo, hasB |-> hasB, accc |-> accc, path |-> path, pset |-> pset, pidx |-> pidx,
      states |-> states, ivs |-> ivs, final |-> final, anc |-> anc, leff |-> leff, lvIv |-> lvIv,
      cur |-> cur, rgaps |-> rgaps, gauth |-> gauth]

FullR(evs, blks, ord) == Reg(evs, blks, ord, 1..Len(evs), 1..Len(blks))

----------------------------------------------------------------------------
(* LIVELLO 4 e regole di dominio: validita' di base (K1), quarantena (K2), rilasci (K3, K4),
   spese e pagamenti (9.2). R e' il risultato di Reg sugli stessi eventi. *)

Closures(R, iv) == (IF iv.en # 0 THEN {iv.cl} ELSE {}) \cup {i \in R.leff : R.lvIv[i] = iv}

(* "Persona" a un capo del pagamento: quella dell'impronta; se allora il posto era vuoto, il primo
   titolare assegnato dopo il punto del registro della registrazione *)
PersonOf(evs, R, r, m) ==
  LET x == IF m = evs[r].s1 THEN evs[r].x1 ELSE evs[r].x2
  IN IF x # NoU THEN x
     ELSE LET js == {j \in (R.anc[r] + 1)..Len(R.path) : R.states[j][m].ex /\ R.states[j][m].h # NoU}
          IN IF js = {} THEN NoU ELSE R.states[Min(js)][m].h

(* Regola dei posti mai assegnati: l'atto vale se il posto non ha mai avuto un titolare,
   o se l'atto sta nel passato della prima assegnazione *)
NeverHeld(evs, R, seat, act) ==
  /\ R.final[seat].ex /\ R.final[seat].cwu
  /\ (R.final[seat].fa = 0 \/ act \in evs[R.final[seat].fa].past)

Fin(evs, R) ==
  LET KK == {i \in R.V : evs[i].t \in ContentTypes}
      U(i) == UserOf(evs[i].by)
      dev(i) == evs[i].by \in Devices
      \* K1
      baseOK == {i \in KK : /\ (evs[i].by \in Roots => evs[i].t = "Acc")
                            /\ (U(i) = Owner \/ \E x \in evs[i].past : evs[x].t = "Add" /\ evs[x].u = U(i))}
      ivOf == TLCEval([i \in KK |-> IvAt(R.ivs, U(i), R.anc[i])])
      endedBefore(i) == \E x \in R.ivs : x.u = U(i) /\ x.en # 0 /\ x.en <= R.anc[i]
      \* K2: a = telefono bloccato fuori dall'insieme accettato; b = soggiorno chiuso; c = mai membro in quel punto
      RA == IF Guasto = "blocco" THEN {} ELSE {i \in baseOK : dev(i) /\ i \in R.bo}
      RB == IF Guasto = "rimosso" THEN {} ELSE
            {i \in baseOK : dev(i) /\
               IF ivOf[i] # NoIv
               THEN \E c \in Closures(R, ivOf[i]) :
                      IF c \in R.leff THEN c # i /\ (c \in evs[i].past \/ Guasto = "uscita") ELSE i \notin evs[c].past
               ELSE endedBefore(i)}
      RC == {i \in baseOK : dev(i) /\ ivOf[i] = NoIv /\ ~endedBefore(i)}
      \* K3: testimoni
      clean == {i \in baseOK : dev(i) /\ i \notin RA /\ i \notin RB /\ i \notin RC}
      wit == {x \in RB : ivOf[x] # NoIv /\
                \E w \in clean : U(w) # U(x) /\ x \in evs[w].past /\ \A c \in Closures(R, ivOf[x]) : c \notin evs[w].past}
      \* K3, K4: Accept, minimo punto fisso
      accepts == {a \in baseOK : evs[a].t = "Acc" /\ evs[a].ref \in KK}
      RECURSIVE FixRel(_)
      FixRel(rel) ==
        LET q(i) == (i \in RA /\ i \notin rel.a) \/ (i \in RB /\ i \notin rel.b) \/ (i \in RC /\ i \notin rel.c)
            acting == {a \in accepts : evs[a].by \in Roots \/ ~q(a)}
            same == {evs[a].ref : a \in {x \in acting : U(x) = U(evs[x].ref) /\ (evs[x].by \in Roots \/ evs[x].by # evs[evs[x].ref].by)}}
            other == {evs[a].ref : a \in {x \in acting : U(x) # U(evs[x].ref) /\ evs[x].by \in Devices}}
            n == [a |-> rel.a \cup (same \cap RA), b |-> rel.b \cup (other \cap RB), c |-> rel.c \cup (other \cap RC)]
        IN IF n = rel THEN rel ELSE FixRel(n)
      rel == FixRel([a |-> {}, b |-> wit, c |-> {}])
      inQ == {i \in KK : (i \in RA /\ i \notin rel.a) \/ (i \in RB /\ i \notin rel.b) \/ (i \in RC /\ i \notin rel.c)}
      usable == baseOK \ inQ
      \* K3: chi ha avuto b o c non esercita un ruolo legato al posto
      role == TLCEval([i \in KK |-> IF i \in RB \/ i \in RC \/ ~dev(i) THEN NoS ELSE ivOf[i].seat])
      \* 9.2, impronta dei posti
      SeatsOK(i) == LET cs == R.states[R.anc[i]]
                    IN cs[evs[i].s1].ex /\ cs[evs[i].s2].ex /\ evs[i].x1 = cs[evs[i].s1].h /\ evs[i].x2 = cs[evs[i].s2].h
      applied == {i \in usable : evs[i].t = "Exp" /\ SeatsOK(i)}
      regs == {i \in KK : evs[i].t = "Pay"}
      rx == TLCEval([r \in regs |-> IF r \notin baseOK THEN "inv" ELSE IF evs[r].s1 = evs[r].s2 THEN "same"
                                    ELSE IF ~SeatsOK(r) THEN "na" ELSE IF r \in inQ THEN "susp" ELSE "ok"])
      absent == {r \in regs : rx[r] \notin {"ok", "susp"}}
      cv == {e \in usable : /\ evs[e].t \in {"Conf", "Void"} /\ evs[e].ref \in regs /\ evs[e].ref \notin absent
                            /\ R.final[evs[evs[e].ref].s1].ex /\ R.final[evs[evs[e].ref].s2].ex}
      confirmedRegs == {evs[e].ref : e \in {x \in cv : evs[x].t = "Conf" /\ role[x] # NoS /\ role[x] = evs[evs[x].ref].s2}}
      VoidOK(x) == LET r == evs[x].ref
                   IN role[x] # NoS /\
                      \/ (role[x] = evs[r].s1 /\ PersonOf(evs, R, r, evs[r].s1) = U(x))
                      \/ (role[x] = evs[r].s2 /\ PersonOf(evs, R, r, evs[r].s2) = U(x))
                      \/ NeverHeld(evs, R, evs[r].s1, x) \/ NeverHeld(evs, R, evs[r].s2, x)
                      \/ (Guasto = "annullo" /\ role[x] \in {evs[r].s1, evs[r].s2})
      voided == {evs[e].ref : e \in {x \in cv : evs[x].t = "Void" /\ VoidOK(x)}}
      counted == {r \in regs : /\ rx[r] = "ok" /\ r \notin voided
                               /\ (r \in confirmedRegs \/ role[r] = evs[r].s2 \/ NeverHeld(evs, R, evs[r].s2, r)
                                   \/ Guasto = "consenso")}
      bal == [s \in Seats |-> Cardinality({i \in applied : evs[i].s1 = s}) - Cardinality({i \in applied : evs[i].s2 = s})
                              + Cardinality({r \in counted : evs[r].s1 = s}) - Cardinality({r \in counted : evs[r].s2 = s})]
  IN [KK |-> KK, baseOK |-> baseOK, RA |-> RA, RB |-> RB, RC |-> RC, inQ |-> inQ, usable |-> usable, role |-> role,
      applied |-> applied, regs |-> regs, rx |-> rx, cv |-> cv, confirmedRegs |-> confirmedRegs, voided |-> voided,
      counted |-> counted, bal |-> bal]

Summ(evs, blks, ord) == LET R == FullR(evs, blks, ord) IN [R |-> R, F |-> Fin(evs, R)]

----------------------------------------------------------------------------
(* STATO E PASSI *)

N == Len(ev)
AllIds == 1..N
AllB == 1..Len(blk)
Down(i) == ev[i].past \cup {i}
CompleteAll == {i \in AllIds : ~Poison(ev, i) /\ \A j \in ev[i].past : ~Poison(ev, j)}
LastOf(d) == LET s == {i \in AllIds \ {1} : ev[i].by = d} IN IF s = {} THEN 0 ELSE Max(s)
Known(d) == BaseK \cup (IF LastOf(d) = 0 THEN {} ELSE Down(LastOf(d)))
KBof(d) == IF LastOf(d) = 0 THEN {} ELSE ev[LastOf(d)].kb
AdvCount == Cardinality({i \in AllIds : ev[i].th # "h"})
Blocked(d) == \E b \in AllB : blk[b].dev = d
HonBlocked(d) == \E b \in AllB : blk[b].dev = d /\ blk[b].hon
Exact(d) == IF fr0[d] = 0 THEN 1 ELSE fr0[d]   \* frontiera giusta; se il telefono non aveva scritto nulla: "non accetto nulla"

HonestDevs == {d \in ActiveDevs : d \notin stolen /\ DevUser[d] \notin Malicious}
Views(d) == IF ViewMode = "tutte"
            THEN {Known(d), CompleteAll} \cup {Known(d) \cup Down(e) : e \in CompleteAll}
            ELSE {Known(d), CompleteAll}
KBs(d) == {KBof(d), AllB}
ViewPairs == UNION {Views(d) \X KBs(d) : d \in HonestDevs}

(* L'ordine degli hash. Un hash e' un numero qualunque: l'unica cosa che conta, per lo spareggio C3, e' chi sta
   sotto chi tra due anelli che non si conoscono. lo e' un ordine parziale stretto (chiuso per transitivita')
   sugli anelli completi di chi puo' scriverli, e ordina almeno tutte le coppie di anelli che non si conoscono.
   Un anello nuovo n sceglie, tra gli anelli U che non conosce, quali stanno sotto di lui (B) e quali sopra;
   la scelta e' libera purche' non contraddica l'ordine gia' fissato (nessuno di quelli sopra sta gia' sotto
   uno di quelli sotto). Cosi' si ottengono tutti e soli gli ordini che degli hash veri potrebbero avere. *)
IsEntLink(e) == e.t \in {"Add", "Rem"} /\ e.by \in OwnerPrincipal \cup {OwnerRoot}
EntLinks == {i \in CompleteAll : IsEntLink(ev[i])}
LoNext(e) ==
  IF ~IsEntLink(e) \/ e.ph \/ e.auth = PH \/ (\E j \in e.past : Poison(ev, j)) THEN {lo}   \* non sara' mai un anello
  ELSE LET n == N + 1
           U == {x \in EntLinks : x \notin e.past}
           ok(B) == \A x \in B : \A y \in U \ B : <<y, x>> \notin lo
           below(B) == B \cup {z \in EntLinks : \E x \in B : <<z, x>> \in lo}
           above(B) == (U \ B) \cup {w \in EntLinks : \E y \in U \ B : <<y, w>> \in lo}
       IN {lo \cup {<<z, n>> : z \in below(B)} \cup {<<n, w>> : w \in above(B)} \cup (below(B) \X above(B)) :
             B \in {S \in SUBSET U : ok(S)}}

(* Riduzione. Due firme oneste consecutive di telefoni diversi, la seconda ignara della prima, portano allo
   stesso insieme di eventi in qualunque ordine: si esplora solo l'ordine con il telefono di indice minore
   per primo. Lo scambio pero' deve restare un percorso del modello: la prima firma, spostata dopo la seconda,
   deve poter guardare lo stesso insieme di eventi (Swappable). POR(d, K) = TRUE vuol dire "nessun taglio".
   Le uscite (Leave) non si tagliano mai: il loro controllo guarda lo stato esatto in cui avvengono. *)
Swappable ==
  LET e1 == ev[lastH]
      kold == BaseK \cup (IF e1.prev = 0 THEN {} ELSE Down(e1.prev))   \* cio' che quel telefono sapeva prima
  IN IF e1.past = kold THEN TRUE
     ELSE IF ViewMode = "tutte" THEN \E x \in CompleteAll \ {lastH} : e1.past = kold \cup Down(x)
     ELSE FALSE
POR(d, K) == IF ~Riduzione THEN TRUE
             ELSE IF lastH = 0 THEN TRUE
             ELSE IF lastH \in K THEN TRUE
             ELSE IF ev[lastH].by \notin Devices THEN TRUE
             ELSE IF ev[lastH].by = d THEN TRUE
             ELSE IF DevIdx[ev[lastH].by] < DevIdx[d] THEN TRUE
             ELSE ~Swappable

(* Eventi che il telefono onesto d puo' firmare vedendo K (stato R, quarantena F) *)
HonEvents(d, K, KB, R, F) ==
  LET u == DevUser[d]
      head == R.path[Len(R.path)]
      fin == R.final
      my == SeatOf(fin, u)
      H(t, ref, s1, s2, uu, x1, x2) == E(t, d, LastOf(d), head, K, FALSE, ref, s1, s2, uu, x1, x2, "h", FALSE, KB, N + 1, ev)
      member == u \in R.cur
      \* il proprietario firma anelli solo senza lacune del registro; con autori di lacune, solo la loro rimozione
      rems == IF u = Owner /\ ~R.rgaps
              THEN {H("Rem", 0, l[2], NoS, fin[l[2]].h, NoU, NoU) :
                      l \in {x \in HonLinks : /\ x[1] = "Rem" /\ fin[x[2]].ex /\ fin[x[2]].h \notin {NoU, Owner}
                                              /\ (R.gauth = {} \/ fin[x[2]].h \in R.gauth)}}
              ELSE {}
      adds == IF u = Owner /\ ~R.rgaps /\ R.gauth = {}
              THEN {H("Add", 0, l[2], NoS, l[3], NoU, NoU) :
                      l \in {x \in HonLinks : /\ x[1] = "Add"
                                              /\ IF x[3] = NoU THEN ~fin[x[2]].ex
                                                 ELSE SeatOf(fin, x[3]) = NoS /\ (~fin[x[2]].ex \/ fin[x[2]].h = NoU)}}
              ELSE {}
      exps == IF member /\ "Exp" \in HonKinds
              THEN {H("Exp", 0, p[1], p[2], NoU, fin[p[1]].h, fin[p[2]].h) : p \in {q \in Pairs : q[1] = my /\ fin[q[2]].ex}}
              ELSE {}
      pays == IF member /\ "Pay" \in HonKinds
              THEN {H("Pay", 0, p[1], p[2], NoU, fin[p[1]].h, fin[p[2]].h) :
                      p \in {q \in Pairs : (q[1] = my \/ q[2] = my) /\ fin[q[1]].ex /\ fin[q[2]].ex}}
              ELSE {}
      confs == IF member /\ "Conf" \in HonKinds
               THEN {H("Conf", r, NoS, NoS, NoU, NoU, NoU) :
                       r \in {x \in K : /\ ev[x].t = "Pay" /\ ev[x].s2 = my /\ UserOf(ev[x].by) # u
                                        /\ ~\E c \in K : ev[c].t = "Conf" /\ ev[c].ref = x /\ UserOf(ev[c].by) = u}}
               ELSE {}
      voids == IF member /\ "Void" \in HonKinds
               THEN {H("Void", r, NoS, NoS, NoU, NoU, NoU) :
                       r \in {x \in K : /\ ev[x].t = "Pay" /\ (ev[x].s1 = my \/ ev[x].s2 = my)
                                        /\ ~\E c \in K : ev[c].t = "Void" /\ ev[c].ref = x /\ UserOf(ev[c].by) = u}}
               ELSE {}
      leave == IF member /\ u # Owner /\ "Leave" \in HonKinds /\ ~\E c \in K : ev[c].t = "Leave" /\ UserOf(ev[c].by) = u
               THEN {H("Leave", 0, NoS, NoS, NoU, NoU, NoU)} ELSE {}
      \* un onesto accetta solo voci in sospeso scritte davvero da una persona onesta (anche da un altro suo telefono)
      accs == IF member /\ "Acc" \in HonKinds
              THEN {H("Acc", x, NoS, NoS, NoU, NoU, NoU) :
                      x \in {y \in F.inQ : /\ ev[y].th = "h" /\ ev[y].by # d
                                           /\ ~\E c \in K : ev[c].t = "Acc" /\ ev[c].ref = y /\ ev[c].by = d}}
              ELSE {}
  IN rems \cup adds \cup exps \cup pays \cup confs \cup voids \cup leave \cup accs

(* Note della radice del proprietario, digitate su un suo telefono onesto che conosce il blocco:
   riprende i propri anelli finiti fuori frontiera, annulla quelli del ladro *)
HonNotes(d, K, KB, R) ==
  LET head == R.path[Len(R.path)]
      Nt(t, ref) == E(t, OwnerRoot, 0, head, K, FALSE, ref, NoS, NoS, NoU, NoU, NoU, "h", FALSE, KB, N + 1, ev)
      mine(x) == ev[x].t \in {"Add", "Rem"} /\ ev[x].by \in OwnerPrincipal /\ ev[x].by \in R.hasB
  IN IF DevUser[d] = Owner /\ "Note" \in HonKinds
     THEN {Nt("AcC", l) : l \in {x \in K : mine(x) /\ ev[x].th = "h" /\ x \in R.bo /\ ~\E c \in K : ev[c].t = "AcC" /\ ev[c].ref = x}}
          \cup {Nt("Ann", l) : l \in {x \in K : mine(x) /\ ev[x].th = "t" /\ ~\E c \in K : ev[c].t = "Ann" /\ ev[c].ref = x}}
     ELSE {}

FinSame(S0, S1) == S1.F.applied = S0.F.applied /\ S1.F.counted = S0.F.counted /\ S1.F.voided = S0.F.voided

HonestSign(S0) ==
  /\ N < MaxEv
  /\ \E v \in ViewPairs :
       LET K == v[1]
           KB == v[2]
           R == Reg(ev, blk, lo, K, KB)
           F == Fin(ev, R)
       IN \E d \in HonestDevs :
            /\ K \in Views(d) /\ KB \in KBs(d)
            /\ (IF POR(d, K) THEN TRUE ELSE "Leave" \in HonKinds) = TRUE
            /\ \E e \in HonEvents(d, K, KB, R, F) :
                 /\ (IF POR(d, K) THEN TRUE ELSE e.t = "Leave") = TRUE
                 /\ ev' = Append(ev, e)
                 /\ lo' \in LoNext(e)
                 /\ lastH' = N + 1
                 \* "Leave chiude solo da quel momento": l'uscita non cambia nessuna voce gia' scritta
                 /\ flag' = IF "LV" \in Checks /\ e.t = "Leave" /\ ~FinSame(S0, Summ(Append(ev, e), blk, lo))
                            THEN "LV: un Leave ha cambiato voci gia' scritte" ELSE "ok"
  /\ UNCHANGED <<blk, stolen, fr0>>

HonestNote ==
  /\ N < MaxEv
  /\ \E v \in ViewPairs :
       LET K == v[1]
           KB == v[2]
           R == Reg(ev, blk, lo, K, KB)
       IN \E d \in HonestDevs :
            /\ K \in Views(d) /\ KB \in KBs(d)
            /\ \E e \in HonNotes(d, K, KB, R) : ev' = Append(ev, e)
  /\ lastH' = 0 /\ flag' = "ok"
  /\ UNCHANGED <<blk, lo, stolen, fr0>>

(* Il furto: da qui in poi il telefono firma cio' che vuole il ladro (solo con la chiave del telefono) *)
Steal ==
  /\ stolen = {}
  /\ \E d \in Stealable :
       /\ DevUser[d] \notin Malicious
       /\ stolen' = {d}
       /\ fr0' = [fr0 EXCEPT ![d] = LastOf(d)]
  /\ lastH' = 0 /\ flag' = "ok"
  /\ UNCHANGED <<ev, blk, lo>>

(* La vittima blocca il telefono rubato con le 24 parole: frontiera giusta, oppure "non accetto nulla" *)
HonBlock ==
  /\ Len(blk) < MaxBlk
  /\ \E d \in stolen :
       /\ ~Blocked(d)
       /\ \E f \in {Exact(d)} \cup (IF BlockNothing THEN {1} ELSE {}) :
            blk' = Append(blk, [dev |-> d, fr |-> f, hon |-> TRUE])
  /\ lastH' = 0 /\ flag' = "ok"
  /\ UNCHANGED <<ev, lo, stolen, fr0>>

AdvDevs == stolen \cup {d \in MalDevs : DevUser[d] \in Malicious}
PhSet == IF Phantom THEN {FALSE, TRUE} ELSE {FALSE}
Cl(i) == IF i \in AllIds THEN Down(i) ELSE {}

(* Controlli sul passo dell'avversario. S0 = stato prima, S1 = stato dopo (viste complete). *)
AdvFlag(d, e, S0, S1) ==
  LET M == DevUser[d]
      out == e.late \/ Blocked(d)
      relch == (S1.F.inQ \cap AllIds) # S0.F.inQ
      ownerThief == d \in OwnerPrincipal /\ e.t \in {"Add", "Rem"}
      nev == Append(ev, e)
      chReg == {r \in S0.F.regs : (r \in S0.F.counted) # (r \in S1.F.counted) \/ (r \in S0.F.voided) # (r \in S1.F.voided)}
      Parties(r) == {PersonOf(nev, S1.R, r, nev[r].s1), PersonOf(nev, S1.R, r, nev[r].s2)}
                    \cup {S1.R.states[j][s].h : j \in S1.R.anc[r]..Len(S1.R.path), s \in {nev[r].s1, nev[r].s2}}
      special(r) == /\ "neverheld" \in Exempt /\ e.t = "Void" /\ e.ref = r
                    /\ (NeverHeld(nev, S1.R, nev[r].s1, N + 1) \/ NeverHeld(nev, S1.R, nev[r].s2, N + 1))
      third == \E r \in chReg : M \notin Parties(r) /\ ~special(r)
      chExp == (S1.F.applied \cap AllIds) # S0.F.applied
  IN IF "P3" \in Checks /\ out /\ ~FinSame(S0, S1)
       THEN "P3: chi e' stato rimosso o bloccato ha cambiato i conti"
     ELSE IF "M3" \in Checks /\ ~out /\ ~ownerThief /\ ~relch /\ (third \/ chExp)
       THEN "P2: un atto firmato da un terzo ha cambiato un pagamento altrui"
     ELSE "ok"

AdvBodies(k) ==
  CASE k \in {"Exp", "Pay"} -> {[ref |-> 0, s1 |-> p[1], s2 |-> p[2], u |-> NoU] : p \in Pairs}
    [] k \in {"Conf", "Void"} -> {[ref |-> r, s1 |-> NoS, s2 |-> NoS, u |-> NoU] : r \in {i \in AllIds : ev[i].t = "Pay"}}
    [] k = "Leave" -> {[ref |-> 0, s1 |-> NoS, s2 |-> NoS, u |-> NoU]}
    [] k = "Acc" -> {[ref |-> x, s1 |-> NoS, s2 |-> NoS, u |-> NoU] : x \in {i \in AllIds : ev[i].t \in ContentTypes}}
    [] k \in {"Add", "Rem"} -> {[ref |-> 0, s1 |-> l[2], s2 |-> NoS, u |-> l[3]] : l \in {x \in AdvLinks : x[1] = k}}

(* L'avversario firma con un telefono che controlla: sceglie tipo, contenuto, punto del registro (auth),
   passato che dichiara di conoscere, e se citare un hash inesistente. L'impronta dei posti e' quella
   vera nel punto del registro scelto (un'impronta falsa rende solo la voce "non applicabile"). *)
AdvSign(S0) ==
  /\ N < MaxEv /\ AdvCount < MaxAdv
  /\ \E d \in AdvDevs : \E k \in AdvKinds : \E body \in AdvBodies(k) :
     \E auth \in {i \in AllIds : ev[i].t \in RegTypes} \cup (IF Phantom THEN {PH} ELSE {}) : \E ph \in PhSet :
       LET base == Cl(auth) \cup Cl(LastOf(d)) \cup Cl(body.ref)
           pasts == IF AdvPast = "tutti" THEN {base, AllIds} \cup {base \cup Down(x) : x \in AllIds}
                    ELSE {base, base \cup CompleteAll}
       IN \E past \in pasts :
            LET RF == S0.R
                a == IF auth \in RF.pset THEN RF.pidx[auth]
                     ELSE LET c == past \cap RF.pset IN IF c = {} THEN 1 ELSE Max({RF.pidx[x] : x \in c})
                cs == RF.states[a]
                seatsOk == k \notin {"Exp", "Pay"} \/ (cs[body.s1].ex /\ cs[body.s2].ex)
                x1 == IF k \in {"Exp", "Pay"} THEN cs[body.s1].h ELSE NoU
                x2 == IF k \in {"Exp", "Pay"} THEN cs[body.s2].h ELSE NoU
                late == DevUser[d] # Owner /\ SeatOf(RF.final, DevUser[d]) = NoS
                e == E(k, d, LastOf(d), auth, past, ph, body.ref, body.s1, body.s2, body.u, x1, x2,
                       IF d \in stolen THEN "t" ELSE "m", late, {}, N + 1, ev)
            IN /\ seatsOk = TRUE   \* "= TRUE": cosi' TLC lo valuta come valore e non come alternativa di passo
               /\ ev' = Append(ev, e)
               /\ lo' \in LoNext(e)
               /\ flag' = IF Checks \cap {"P3", "M3"} = {} THEN "ok" ELSE AdvFlag(d, e, S0, Summ(Append(ev, e), blk, lo'))
  /\ lastH' = 0
  /\ UNCHANGED <<blk, stolen, fr0>>

(* L'utente malevolo blocca un proprio telefono con le sue 24 parole, scegliendo la frontiera *)
AdvBlock(S0) ==
  /\ Len(blk) < MaxBlk
  /\ \E d \in {x \in MalDevs : DevUser[x] \in Malicious} :
     \E f \in {1} \cup {i \in AllIds \ {1} : ev[i].by = d} :
       LET nb == Append(blk, [dev |-> d, fr |-> f, hon |-> FALSE])
           gone == SeatOf(S0.R.final, DevUser[d]) = NoS
       IN /\ blk' = nb
          /\ flag' = IF "P3" \in Checks /\ "ownblock" \notin Exempt /\ gone /\ ~FinSame(S0, Summ(ev, nb, lo))
                     THEN "P3: un ex membro ha ritirato i propri atti bloccando il proprio telefono" ELSE "ok"
  /\ lastH' = 0
  /\ UNCHANGED <<ev, lo, stolen, fr0>>

Init ==
  /\ ev = BaseEvents
  /\ blk = <<>>
  /\ lo = {}   \* gli anelli della storia iniziale si conoscono tutti a catena: nessuno spareggio
  /\ stolen = {}
  /\ fr0 = [d \in Devices |-> 0]
  /\ lastH = 0
  /\ flag = "ok"

Next ==
  LET S0 == Summ(ev, blk, lo)
  IN \/ HonestSign(S0) \/ HonestNote \/ Steal \/ HonBlock \/ AdvSign(S0) \/ AdvBlock(S0)

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* PROPRIETA' sullo stato (vista completa: tutti gli eventi, tutti i blocchi) *)

(* P1, parte che si puo' controllare qui: la funzione di stato e' ben definita. Un utente occupa al piu'
   un posto, i soggiorni di una persona non si accavallano, ogni anello del registro efficace conosce
   tutti quelli che lo precedono (e' cio' che rende univoco l'aggancio C7). *)
WellDef(R) ==
  /\ \A k \in 1..Len(R.path) : \A u \in Users : Cardinality({s \in Seats : R.states[k][s].ex /\ R.states[k][s].h = u}) <= 1
  /\ \A x, y \in R.ivs : x # y /\ x.u = y.u => (x.en # 0 /\ x.en <= y.st) \/ (y.en # 0 /\ y.en <= x.st)
  /\ \A i, j \in 1..Len(R.path) : i < j => R.path[i] \in ev[R.path[j]].past
  /\ Cardinality(R.pset) = Len(R.path)

(* P2a: i conti tornano a zero *)
ZeroSum(F) == F.bal["mA"] + F.bal["mB"] + F.bal["mC"] + F.bal["mD"] + F.bal["mZ"] = 0

(* Un atto del ladro non e' "genuino" da quando la vittima ha bloccato il telefono *)
Genuine(i) == ev[i].th # "t" \/ ~HonBlocked(ev[i].by)

(* P2b: un pagamento conta solo se chi lo riceve ha acconsentito. Il consenso deve venire da una persona
   che ha occupato il posto che riceve dal punto del pagamento in poi, e non da un ladro gia' bloccato.
   Eccezione dichiarata dal protocollo: il posto mai assegnato. *)
Consent(R, F) ==
  \A r \in F.counted :
    LET to == ev[r].s2
        after == {R.states[j][to].h : j \in R.anc[r]..Len(R.path)} \ {NoU}
        good(e) == Genuine(e) /\ UserOf(ev[e].by) \in after
    IN \/ NeverHeld(ev, R, to, r)
       \/ (F.role[r] = to /\ good(r))
       \/ \E e \in F.cv : ev[e].t = "Conf" /\ ev[e].ref = r /\ F.role[e] = to /\ good(e)

(* P2b: un pagamento si annulla solo per mano di una delle due persone di quel pagamento
   (quella dell'impronta o, se il posto era vuoto, il primo titolare dopo il pagamento) *)
VoidRight(R, F) ==
  \A r \in F.voided :
    \E e \in F.cv :
      /\ ev[e].t = "Void" /\ ev[e].ref = r /\ F.role[e] # NoS /\ Genuine(e)
      /\ \/ UserOf(ev[e].by) \in {PersonOf(ev, R, r, ev[r].s1), PersonOf(ev, R, r, ev[r].s2)}
         \/ NeverHeld(ev, R, ev[r].s1, e) \/ NeverHeld(ev, R, ev[r].s2, e)

(* P3: dopo il blocco fatto dalla vittima, nulla di cio' che ha firmato il ladro ha effetto *)
ThiefNeutral(R, F) ==
  \A d \in stolen : HonBlocked(d) =>
    \A i \in AllIds : ev[i].by = d /\ ev[i].th = "t" => i \notin F.usable /\ i \notin R.leff /\ i \notin R.pset

(* P3 in forma stretta (ci si aspetta che cada per il limite dichiarato del testimone):
   una voce firmata da chi non aveva piu' un posto non vale mai *)
LateNeverCounts(F) == \A i \in AllIds : ev[i].late => i \notin F.usable

(* P4 e P5 guardano avanti: che cosa puo' ancora fare il proprietario onesto, a rete tranquilla.
   Primo rimedio: la vittima blocca il telefono rubato con la frontiera giusta. *)
RemedyBlk ==
  LET ds == {d \in stolen : ~Blocked(d)}
  IN IF ds = {} THEN blk ELSE LET d == CHOOSE x \in ds : TRUE IN Append(blk, [dev |-> d, fr |-> Exact(d), hon |-> TRUE])

RootRem(evs, R, who) ==
  E("Rem", OwnerRoot, 0, R.path[Len(R.path)], R.V, FALSE, 0, SeatOf(R.final, who), NoS, who, NoU, NoU, "h", FALSE, {}, Len(evs) + 1, evs)

(* Il proprietario prova a rimuovere X. Regola del client: con lacune del registro non firma anelli;
   con autori di lacune firma solo la loro rimozione (quindi li toglie per primi). Gli anelli di prova
   conoscono tutti gli eventi completi, quindi non spareggiano con nessuno: l'ordine degli hash non cambia. *)
RECURSIVE Plan(_, _, _, _, _)
Plan(evs, blks, ord, X, fuel) ==
  LET R == FullR(evs, blks, ord)
  IN IF SeatOf(R.final, X) = NoS THEN TRUE
     ELSE IF fuel = 0 \/ R.rgaps THEN FALSE
     ELSE LET tgt == IF R.gauth = {} \/ X \in R.gauth THEN X ELSE CHOOSE y \in R.gauth : TRUE
          IN Plan(Append(evs, RootRem(evs, R, tgt)), blks, ord, X, fuel - 1)

(* P4: nessuno puo' impedire per sempre al proprietario di rimuoverlo *)
CanRemoveAll == \A X \in Users \ {Owner} : Plan(ev, RemedyBlk, lo, X, 3)

RECURSIVE Clear(_, _, _, _)
Clear(evs, blks, ord, fuel) ==
  LET R == FullR(evs, blks, ord)
  IN IF R.rgaps \/ (R.gauth # {} /\ fuel = 0) THEN [ok |-> FALSE, evs |-> evs, ord |-> ord]
     ELSE IF R.gauth = {} THEN [ok |-> TRUE, evs |-> evs, ord |-> ord]
     ELSE Clear(Append(evs, RootRem(evs, R, CHOOSE y \in R.gauth : TRUE)), blks, ord, fuel - 1)

(* P5: il gruppo non resta bloccato. Dopo i rimedi il proprietario puo' ancora decidere (crea un posto
   nuovo e la decisione ha effetto) e ogni membro onesto puo' ancora scrivere una spesa che vale. *)
NotStuck ==
  LET bl == RemedyBlk
      c == Clear(ev, bl, lo, 3)
  IN c.ok /\
     LET R == FullR(c.evs, bl, c.ord)
         n == Len(c.evs)
         head == R.path[Len(R.path)]
         add == E("Add", OwnerRoot, 0, head, R.V, FALSE, 0, "mZ", NoS, NoU, NoU, NoU, "h", FALSE, {}, n + 1, c.evs)
         canDecide == FullR(Append(c.evs, add), bl, c.ord).final["mZ"].ex
         writers == {d \in Devices : d \notin stolen /\ DevUser[d] \notin Malicious /\ DevUser[d] \in R.cur}
         canWrite(d) ==
           LET my == SeatOf(R.final, DevUser[d])
               x == E("Exp", d, LastOf(d), head, R.V, FALSE, 0, my, "mA", NoU, R.final[my].h, R.final["mA"].h, "h", FALSE, {}, n + 1, c.evs)
               nev == Append(c.evs, x)
           IN (n + 1) \in Fin(nev, FullR(nev, bl, c.ord)).applied
     IN canDecide /\ \A d \in writers : canWrite(d)

Verdict ==
  LET S == Summ(ev, blk, lo)
      R == S.R
      F == S.F
  IN IF "P1" \in Checks /\ ~WellDef(R) THEN "P1: stato non ben definito"
     ELSE IF "P2" \in Checks /\ ~ZeroSum(F) THEN "P2: i conti non tornano a zero"
     ELSE IF "P2" \in Checks /\ ~Consent(R, F) THEN "P2: un pagamento conta senza il consenso di chi lo riceve"
     ELSE IF "P2" \in Checks /\ ~VoidRight(R, F) THEN "P2: un pagamento e' annullato da chi non c'entra"
     ELSE IF "P3" \in Checks /\ ~ThiefNeutral(R, F) THEN "P3: un atto del ladro ha effetto dopo il blocco"
     ELSE IF "P3s" \in Checks /\ ~LateNeverCounts(F) THEN "P3 stretta: vale una voce firmata da chi era gia' stato rimosso"
     ELSE IF "P4" \in Checks /\ ~CanRemoveAll THEN "P4: il proprietario non riesce piu' a rimuovere qualcuno"
     ELSE IF "P5" \in Checks /\ ~NotStuck THEN "P5: il gruppo resta bloccato"
     ELSE "ok"

Ok == flag = "ok" /\ Verdict = "ok"

(* Per il confronto con l'implementazione di riferimento (formal/scenari/conformita.test.ts):
   stampa, per un campione di stati, gli eventi e lo stato calcolato dal modello. *)
Digest ==
  LET S == Summ(ev, blk, lo)
  IN [path |-> S.R.path,
      holders |-> [s \in Seats |-> IF S.R.final[s].ex THEN S.R.final[s].h ELSE "?"],
      cur |-> S.R.cur, pend |-> S.R.pend, rgaps |-> S.R.rgaps, gauth |-> S.R.gauth, leff |-> S.R.leff,
      inQ |-> S.F.inQ, applied |-> S.F.applied, counted |-> S.F.counted, voided |-> S.F.voided, bal |-> S.F.bal]
Esporta == IF SampleRate > 0 /\ RandomElement(1..SampleRate) = 1
           THEN PrintT(<<"CONF", ev, blk, lo, Digest, [stolen |-> stolen, fr0 |-> fr0]>>) ELSE TRUE

(* Per leggere le tracce: gli eventi in forma breve e lo stato calcolato dal modello *)
Vista ==
  LET S == Summ(ev, blk, lo)
  IN [eventi |-> [i \in AllIds |-> <<i, ev[i].t, ev[i].by, ev[i].s1, ev[i].s2, ev[i].u, ev[i].ref,
                                     [auth |-> ev[i].auth, past |-> ev[i].past, ph |-> ev[i].ph, chi |-> ev[i].th]>>],
      blocchi |-> blk, ordineHash |-> lo, rubati |-> stolen,
      registro |-> S.R.path, titolari |-> [s \in {x \in Seats : S.R.final[x].ex} |-> S.R.final[s].h],
      inAttesa |-> S.R.pend, lacunaRegistro |-> S.R.rgaps, autoriLacune |-> S.R.gauth,
      inSospeso |-> S.F.inQ, speseValide |-> S.F.applied, pagamentiContati |-> S.F.counted, annullati |-> S.F.voided,
      saldi |-> [s \in {x \in Seats : S.R.final[x].ex} |-> S.F.bal[s]],
      esito |-> <<flag, Verdict>>]
=============================================================================
