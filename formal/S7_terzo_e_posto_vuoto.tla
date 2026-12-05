---------------------------- MODULE S7_terzo_e_posto_vuoto ----------------------------
(* Scenario 7: il terzo e il posto vuoto. Anna, Bruno (malevolo, sul suo posto mB) e un posto mD creato
   senza persona, che Anna puo' assegnare a Carla (onesta) e poi toglierle. I pagamenti sono tra Anna e mD:
   Bruno non c'entra, ma prova a registrarli, confermarli e annullarli. *)
EXTENDS SaggiaDivisione
c_HonLinks == {<<"Add", "mD", "C">>, <<"Rem", "mD", "-">>}
c_Pairs == {<<"mA", "mD">>, <<"mD", "mA">>}
c_AdvLinks == {}
=============================================================================
