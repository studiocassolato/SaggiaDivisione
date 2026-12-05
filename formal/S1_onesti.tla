---------------------------- MODULE S1_onesti ----------------------------
(* Scenario 1: tutti onesti. Anna (due telefoni), Bruno e Carla scrivono spese, pagamenti,
   conferme, annullamenti; Anna rimuove e riammette Bruno; Bruno e Carla possono uscire. *)
EXTENDS SaggiaDivisione
c_HonLinks == {<<"Rem", "mB", "-">>, <<"Add", "mB", "B">>}
c_Pairs == {<<"mB", "mA">>, <<"mC", "mB">>}
c_AdvLinks == {}
=============================================================================
