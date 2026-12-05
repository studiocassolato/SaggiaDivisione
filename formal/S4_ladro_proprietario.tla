---------------------------- MODULE S4_ladro_proprietario ----------------------------
(* Scenario 4: rubano un telefono principale di Anna (a2). Il ladro puo' scrivere decisioni del registro
   (rimuovere Bruno o Carla, creare un posto) e citare hash che non esistono.
   Anna continua con a1, blocca a2, riprende i propri anelli e annulla quelli del ladro. *)
EXTENDS SaggiaDivisione
c_HonLinks == {<<"Rem", "mB", "-">>, <<"Add", "mB", "B">>}
c_Pairs == {<<"mB", "mC">>, <<"mC", "mB">>}
c_AdvLinks == {<<"Rem", "mB", "B">>, <<"Rem", "mC", "C">>, <<"Add", "mD", "-">>}
=============================================================================
