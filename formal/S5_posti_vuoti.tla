---------------------------- MODULE S5_posti_vuoti ----------------------------
(* Scenario 5: posti vuoti. All'inizio ci sono solo Anna e un posto mD creato senza persona. Anna registra
   pagamenti verso mD, poi assegna il posto a Bruno, lo rimuove e lo assegna a Carla. Bruno e Carla sono
   malevoli: provano a confermare e annullare i pagamenti dell'altro. *)
EXTENDS SaggiaDivisione
c_HonLinks == {<<"Add", "mD", "B">>, <<"Rem", "mD", "-">>, <<"Add", "mD", "C">>}
c_Pairs == {<<"mA", "mD">>, <<"mD", "mA">>}
c_AdvLinks == {}
=============================================================================
