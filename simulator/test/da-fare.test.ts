// Scenari del catalogo §17.1 NON ancora coperti: riguardano il trasporto (relay, buste,
// checkpoint, liste d'accesso, inviti, manifest), i crash del dispositivo e i backup su file.
// Il simulatore oggi prova le REGOLE (identità, registro, membri, sospesi, spese, pagamenti,
// chat); la "rete" è solo copia di eventi tra telefoni. Questi restano da fare.
import { test } from 'vitest';

test.todo('T01 sole 24 parole, gruppo su relay fuori elenco (S9)');
test.todo('T02 due dispositivi mai online insieme, buste scadute, inattivo oltre 90 giorni (S6)');
test.todo('T04 due fonti concordi ma incomplete; fonte unica (S7)');
test.todo('T12 ingresso con proprietario e invitato mai online insieme; invito scaduto; sala piena (S8)');
test.todo('T14 crash tra i tre passi di I9; database ripristinato');
test.todo('T17 proprietario perso: gruppo nuovo con riporto e controllo incrociato (§13.2)');
test.todo('T28 nessun checkpoint valido dei destinatari: mai "consegnato a tutti" (S6)');
test.todo('T29 checkpoint di chi ha l\'intestazione ma non il testo (S5)');
test.todo('T30 molti eventi d\'identità: il primo blocco è sempre accettato dal relay (S0)');
test.todo('T31 recupero senza wrap per il dispositivo nuovo: storico giorni dopo (S7)');
test.todo('T32 lista d\'accesso da un ramo nullo o riportata indietro dal relay (S1)');
test.todo('T33 due firme richieste insieme sullo stesso dispositivo (I9)');
test.todo('T35 migrazione di relay con un dispositivo che resta indietro (S7, S8)');
test.todo('T43 autore che non pubblica mai la parte cancellabile (S5)');
test.todo('T44 blocco dell\'unico dispositivo e recupero: il manifest c\'è ancora (S9)');
test.todo('T45 relay che nasconde un BlockDevice: gli altri lo ridepositano (S5)');
test.todo('T46 dispositivo recuperato senza registro: checkpoint cifrato per la lista (S1, S7)');
test.todo('T50 dispositivo principale rubato che salta il contatore della lista (S1)');
test.todo('T51 migliaia di eventi senza contenuto: checkpoint entro i limiti (S5)');
test.todo('T60 radice con più di 16 teste note, con e senza Join preparati (E6)');
test.todo('T62 lista d\'accesso senza il proprietario o con contatore sbagliato (S1)');
test.todo('T63 checkpoint che attribuisce a un altro dispositivo una testa inventata (I9)');
