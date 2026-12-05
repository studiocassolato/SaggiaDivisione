---------------------------- MODULE S2_membro_malevolo ----------------------------
(* Scenario 2: Bruno e' malevolo. Ha i suoi due telefoni e le sue 24 parole: firma voci con il passato
   e il punto del registro che preferisce, esce, accetta, blocca i propri telefoni. Anna puo' rimuoverlo e
   riammetterlo; Carla scrive spese e pagamenti con lui. *)
EXTENDS SaggiaDivisione
c_HonLinks == {<<"Rem", "mB", "-">>, <<"Add", "mB", "B">>}
c_Pairs == {<<"mB", "mC">>, <<"mC", "mB">>}
c_AdvLinks == {}
=============================================================================
