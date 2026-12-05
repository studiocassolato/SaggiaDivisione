---------------------------- MODULE S3_ladro_membro ----------------------------
(* Scenario 3: rubano un telefono di Bruno (b1). Bruno continua con b2 e blocca b1 con le 24 parole,
   con la frontiera giusta oppure con "non accetto nulla"; dopo puo' riaccettare le proprie voci buone. *)
EXTENDS SaggiaDivisione
c_HonLinks == {<<"Rem", "mB", "-">>, <<"Add", "mB", "B">>}
c_Pairs == {<<"mB", "mC">>, <<"mC", "mB">>}
c_AdvLinks == {}
=============================================================================
