// DIFETTO NUOVO trovato dal modello TLA+ (configurazione S4_ladro_proprietario, proprietà P4 e P5).
//
// In parole semplici. Rubano ad Anna (proprietaria) uno dei suoi telefoni principali. Il ladro firma con quel
// telefono una decisione del registro qualunque ("aggiungo il posto mD") che cita un evento che non esiste.
// Quella decisione resta "in attesa" per sempre su tutti i telefoni: nessuno potrà mai completarla.
// Per il protocollo (§6, C3) un evento del registro in attesa firmato da un telefono principale del proprietario
// è una "lacuna del registro", e con una lacuna del registro un client onesto non firma più decisioni (E6).
// La regola non guarda se quel telefono è bloccato. Risultato: Anna blocca il telefono rubato, ma la lacuna
// resta. Annul e AcceptControl non la tolgono: dovrebbero citare l'evento avvelenato, cosa che un client onesto
// non fa (E6: si citano solo eventi valutati), e anche forzando la mano restano in attesa pure loro.
// Anna non può più rimuovere né aggiungere nessuno, per sempre: cadono sia "nessuno può impedire per sempre
// al proprietario di rimuoverlo" sia "il gruppo non resta bloccato per sempre".
// Il blocco sta nella regola che i client devono seguire, non nel calcolo dello stato: una rimozione firmata
// lo stesso da un client che ignora la regola verrebbe accettata da tutti (sesto test).
//
// Il ladro non ha bisogno di fare altro, e può farlo anche DOPO essere stato bloccato: in rete il relay non
// ammette più il telefono bloccato, ma basta un membro che consegni l'evento in una busta sua (quinto test).
// Così un membro che ha avuto in mano, anche tempo prima, un telefono principale del proprietario può
// impedire per sempre la propria rimozione.
//
// Conseguenza in rete: il telefono del proprietario rimette la lista d'accesso sul relay solo da una replica
// senza lacune del registro. Se dopo il veleno il relay perde i dati, la lista non torna più e gli eventi
// smettono di passare (quarto test).
//
// Correzione proposta (vedi formal/README.md): un evento del registro in attesa non è una lacuna del registro
// se viene da un telefono bloccato con una frontiera posseduta e sta fuori dal suo insieme accettato (un evento
// in attesa non può mai stare dentro l'insieme accettato: la frontiera è completa, lui no). È la stessa
// eccezione che la regola fa già per i contenuti.
import { bal, trio } from '../../simulator/test/helpers.js';
import { giro, rete } from '../../simulator/test/rete.js';
import { DAY } from '../../simulator/src/sim/relay.js';

const NOHASH = 'f'.repeat(32);
const LACUNA = ['anelli del registro in attesa'];

/** Anna, Bruno, Carla; il ladro ha in mano a2 e firma la decisione avvelenata. */
function furtoEVeleno(veleno: 'auth' | 'deps' = 'auth') {
  const t = trio();
  const { w, g, a1, a2 } = t;
  const creaGruppo = a1.state(g).path[0];
  const avvelenato = veleno === 'auth'
    ? a2.addMember(g, 'mD', undefined, { auth: NOHASH, deps: [] })   // cita in auth un evento che non esiste
    : a2.addMember(g, 'mD', undefined, { deps: [NOHASH] });           // oppure lo cita tra le dipendenze
  w.syncAll();
  return { ...t, creaGruppo, avvelenato };
}

/** Lo stesso furto nel mondo "in rete" del simulatore, dove tutto passa dal relay finto. Il ladro avvelena (oppure
 *  no, per controllo); Anna blocca a2; poi il relay perde tutti i dati; poi Bruno scrive una spesa. */
function inRete(veleno: boolean) {
  const t = rete();
  const { g } = t;
  const rimasti = [t.pa1, t.pb1, t.pb2, t.pc1];                       // i telefoni rimasti ai loro proprietari
  if (veleno) t.a2.addMember(g, 'mD', undefined, { auth: NOHASH, deps: [] });
  giro(t.all, g);                                                     // il telefono rubato pubblica, tutti ricevono
  t.anna.block(t.a2, { [g]: t.a1.state(g).path[0] }, t.a1);            // Anna blocca a2: "non accetto nulla"
  giro(rimasti, g);
  const lacuneDopoIlBlocco = t.a1.state(g).registryGaps;
  t.r1.wipe();                                                        // il relay perde tutto: guasto previsto (§17)
  giro(rimasti, g, 6);
  const listaRimessa = t.r1.list(g) !== undefined;
  const spesa = t.b1.expense(g, 'mB', 10, { mC: 10 });
  giro(rimasti, g, 6);
  return { lacuneDopoIlBlocco, listaRimessa, arrivaACarla: t.c1.store.has(spesa.id), arrivaAdAnna: t.a1.store.has(spesa.id) };
}

describe('lacuna del registro permanente: il ladro di un telefono del proprietario ferma il registro per sempre', () => {
  test('oggi: dopo il blocco con la frontiera giusta la lacuna resta, e nessun rimedio la toglie', () => {
    const { w, g, anna, a1, a2, b1, c1, creaGruppo, avvelenato } = furtoEVeleno();

    // la decisione del ladro è in attesa ovunque, e per tutti è una lacuna del registro
    for (const d of [a1, b1, c1]) {
      expect(d.state(g).events.get(avvelenato.id)!.status).toBe('pending');
      expect(d.state(g).registryGaps).toEqual(LACUNA);
    }

    // rimedio 1: Anna blocca a2 con le 24 parole. a2 non aveva scritto nulla di buono nel gruppo:
    // la frontiera giusta è "non accetto nulla" (si indica l'evento che crea il gruppo)
    anna.block(a2, { [g]: creaGruppo }, a1); w.syncAll();
    for (const d of [a1, b1, c1]) expect(d.state(g).registryGaps).toEqual(LACUNA);

    // rimedio 2: annullare la decisione del ladro (Annul, firmato con le 24 parole). Un client onesto non
    // potrebbe nemmeno firmarlo, perché si citano solo eventi valutati (E6). Forzando la mano, l'annullamento
    // cita la decisione avvelenata e resta in attesa anche lui.
    const annul = anna.annul(a1, g, avvelenato.id); w.syncAll();
    expect(a1.state(g).events.get(annul.id)!.status).toBe('pending');
    expect(a1.state(g).registryGaps).toEqual(LACUNA);

    // rimedio 3: un secondo blocco, con un'altra frontiera
    anna.block(a2, { [g]: a1.state(g).path[a1.state(g).path.length - 1] }, a1); w.syncAll();
    expect(a1.state(g).registryGaps).toEqual(LACUNA);

    // lo stato è lo stesso su tutti i telefoni (non è un problema di consegna)
    expect(b1.state(g).canonical()).toBe(a1.state(g).canonical());
    expect(c1.state(g).canonical()).toBe(a1.state(g).canonical());

    // conseguenza: per la regola E6 ("gli anelli del registro si firmano solo da una replica senza lacune del
    // registro") Anna non firma più alcuna decisione. Bruno e Carla restano membri, il registro è fermo.
    const st = a1.state(g);
    expect(st.registryGaps.length).toBeGreaterThan(0);
    expect(st.currentMembers.length).toBe(3);
    expect(st.path.length).toBe(3); // crea gruppo, aggiungi Bruno, aggiungi Carla: nient'altro potrà aggiungersi

    // le spese invece continuano a funzionare: è il registro a essere fermo
    b1.expense(g, 'mB', 10, { mC: 10 }); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '10', mC: '-10' });
  });

  test('oggi: basta anche una dipendenza inesistente, e il ladro può farlo anche dopo essere stato bloccato', () => {
    const t = trio();
    const { w, g, anna, a1, a2 } = t;
    anna.block(a2, { [g]: a1.state(g).path[0] }, a1); w.syncAll();      // a2 è già bloccato da tempo
    expect(a1.state(g).registryGaps).toEqual([]);
    a2.addMember(g, 'mD', undefined, { deps: [NOHASH] }); w.syncAll();   // il ladro firma ora
    expect(a1.state(g).registryGaps).toEqual(LACUNA);
  });

  test('confronto: lo stesso veleno firmato dal telefono rubato di un MEMBRO non ferma nulla (la regola qui è giusta)', () => {
    const { w, g, bruno, a1, b1 } = trio();
    b1.addMember(g, 'mD', undefined, { auth: NOHASH, deps: [] }); w.syncAll();
    expect(a1.state(g).registryGaps).toEqual([]);                        // Bruno non può scrivere anelli: non conta
    b1.msg(g, 'veleno', { auth: NOHASH, deps: [] }); w.syncAll();
    expect(a1.state(g).registryGapAuthors).toEqual([bruno.userId]);      // conta come "autore di lacune"...
    bruno.block(b1, { [g]: a1.state(g).path[0] }); w.syncAll();
    expect(a1.state(g).registryGapAuthors).toEqual([]);                  // ...ma il blocco lo toglie di mezzo
    expect(a1.state(g).registryGaps).toEqual([]);
  });

  test('oggi, in rete: se poi il relay perde i dati, la lista d\'accesso non torna e gli eventi non passano più', () => {
    // controllo: senza il veleno il telefono di Anna rimette la lista e la spesa di Bruno arriva a tutti
    expect(inRete(false)).toEqual({ lacuneDopoIlBlocco: [], listaRimessa: true, arrivaACarla: true, arrivaAdAnna: true });
    // con il veleno la lacuna resta anche dopo il blocco, il telefono di Anna non rimette la lista
    // (lo fa solo senza lacune del registro) e la spesa di Bruno non arriva più a nessuno
    expect(inRete(true)).toEqual({ lacuneDopoIlBlocco: LACUNA, listaRimessa: false, arrivaACarla: false, arrivaAdAnna: false });
  });

  test('oggi, in rete: a telefono già bloccato basta un membro che consegni la busta', () => {
    const t = rete();
    const { g } = t;
    const rimasti = [t.pa1, t.pb1, t.pb2, t.pc1];
    t.anna.block(t.a2, { [g]: t.a1.state(g).path[0] }, t.a1);            // a2 è bloccato e tutti lo sanno
    giro(rimasti, g);
    expect(t.a1.state(g).registryGaps).toEqual([]);
    const avvelenato = t.a2.addMember(g, 'mD', undefined, { deps: [NOHASH] }); // firmato DOPO il blocco
    giro(t.all, g, 6);                                                   // il relay non ammette più a2:
    expect(t.a1.store.has(avvelenato.id)).toBe(false);                   // da solo non riesce a consegnarlo
    // Bruno, con un client modificato, mette quell'evento in una busta sua: è un membro, il relay la accetta
    const sessione = t.r1.session(t.b1.deviceId, (m: string) => t.b1.signRaw(m));
    const busta = { groupId: g, sender: t.b1.deviceId, ttl: 90 * DAY, wraps: t.pb1.recipients(g), event: avvelenato, nonce: t.net.nonce() };
    expect(t.r1.post(sessione, busta).ok).toBe(true);
    giro(rimasti, g, 6);
    expect(t.a1.state(g).registryGaps).toEqual(LACUNA);                  // il registro è fermo, per sempre,
    expect(t.c1.state(g).registryGaps).toEqual(LACUNA);                  // e Anna non può più rimuovere Bruno
  });

  test('precisazione: il blocco sta nella regola dei client, non nel calcolo dello stato', () => {
    // Se Anna firmasse lo stesso la rimozione (qui lo fa l'aiutante dei test, che non applica la regola E6),
    // tutti la accetterebbero: cita solo eventi valutati, quindi è completa ed efficace. Un client che rispetta
    // il protocollo però non la firma, ed è per questo che il registro resta fermo. Dice anche che la
    // correzione proposta non rischia nulla: l'evento avvelenato non entra mai nel registro.
    const { w, g, anna, bruno, a1, a2, c1, creaGruppo, avvelenato } = furtoEVeleno();
    anna.block(a2, { [g]: creaGruppo }, a1); w.syncAll();
    const rimozione = a1.removeMember(g, 'mB'); w.syncAll();
    expect(rimozione.h.deps).not.toContain(avvelenato.id);               // non cita l'evento in attesa
    for (const d of [a1, c1]) {
      expect(d.state(g).events.get(rimozione.id)!.status).toBe('evaluated');
      expect(d.state(g).currentMembers.includes(bruno.userId)).toBe(false);
      expect(d.state(g).events.get(avvelenato.id)!.status).toBe('pending');
    }
  });

  // Che cosa ci si aspetta dopo la correzione. Oggi questi due controlli NON passano: per questo sono segnati
  // "fails" (Vitest li dà per buoni finché falliscono). Quando la regola sarà corretta cominceranno a passare,
  // Vitest lo segnalerà, e basterà togliere ".fails".
  test.fails('atteso dopo la correzione: bloccato il telefono rubato, la lacuna sparisce e Anna può rimuovere Bruno', () => {
    const { w, g, anna, bruno, a1, a2, creaGruppo } = furtoEVeleno();
    anna.block(a2, { [g]: creaGruppo }, a1); w.syncAll();
    expect(a1.state(g).registryGaps).toEqual([]);
    a1.removeMember(g, 'mB'); w.syncAll();
    expect(a1.state(g).currentMembers.includes(bruno.userId)).toBe(false);
  });

  test.fails('atteso dopo la correzione, in rete: dopo il blocco il gruppo si riprende anche se il relay perde i dati', () => {
    expect(inRete(true)).toEqual({ lacuneDopoIlBlocco: [], listaRimessa: true, arrivaACarla: true, arrivaAdAnna: true });
  });
});
