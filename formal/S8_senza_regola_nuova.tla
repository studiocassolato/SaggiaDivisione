---------------------------- MODULE S8_senza_regola_nuova ----------------------------
(* Controprova della regola nuova "la rimozione di chi crea una lacuna del registro si firma sempre".
   Lo scenario e' quello di S6 (Bruno malevolo cita hash che non esistono), ma la proprieta' e' scritta come
   se la regola nuova non ci fosse: con una lacuna aperta da un membro il proprietario non firma nulla,
   nemmeno la rimozione di quel membro. Ci si aspetta una violazione: a Bruno basta un evento per non farsi
   piu' rimuovere. Con la regola nuova (S6_lacune) le stesse storie non violano nulla. *)
EXTENDS SaggiaDivisione
c_HonLinks == {<<"Rem", "mB", "-">>, <<"Rem", "mC", "-">>, <<"Add", "mB", "B">>}
c_Pairs == {<<"mB", "mC">>, <<"mC", "mB">>}
c_AdvLinks == {<<"Add", "mD", "-">>}

(* Come Plan nel modello, ma senza l'eccezione: con autori di lacune non si firma nessuna rimozione *)
RECURSIVE PianoSenzaRegola(_, _, _, _, _)
PianoSenzaRegola(evs, blks, ord, X, fuel) ==
  LET R == FullR(evs, blks, ord)
  IN IF SeatOf(R.final, X) = NoS THEN TRUE
     ELSE IF fuel = 0 \/ R.rgaps \/ R.gauth # {} THEN FALSE
     ELSE PianoSenzaRegola(Append(evs, RootRem(evs, R, X)), blks, ord, X, fuel - 1)

RimozioneSenzaRegolaNuova == \A X \in Users \ {Owner} : PianoSenzaRegola(ev, RemedyBlk, lo, X, 3)
=============================================================================
