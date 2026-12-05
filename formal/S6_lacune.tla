---------------------------- MODULE S6_lacune ----------------------------
(* Scenario 6: lacune. Bruno e' malevolo e cita hash che non esistono (nei deps o sotto auth) per far
   restare in attesa i propri eventi. Regola nuova: la rimozione di chi crea la lacuna si firma sempre. *)
EXTENDS SaggiaDivisione
c_HonLinks == {<<"Rem", "mB", "-">>, <<"Rem", "mC", "-">>, <<"Add", "mB", "B">>}
c_Pairs == {<<"mB", "mC">>, <<"mC", "mB">>}
c_AdvLinks == {<<"Add", "mD", "-">>}
=============================================================================
