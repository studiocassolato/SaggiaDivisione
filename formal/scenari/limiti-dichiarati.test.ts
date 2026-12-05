// LIMITI GIÀ DICHIARATI dal protocollo, che il modello TLA+ ritrova da solo quando si toglie l'esenzione.
// Non sono difetti nuovi: sono scelte scritte in docs/PROTOCOL.md (§8 e §18). Ogni scenario qui sotto ripete
// nel simulatore la traccia minima trovata da TLC, così si vede con i propri occhi che cosa succede.
import { bal, suspended, trio, view } from '../../simulator/test/helpers.js';

describe('limite dichiarato: chi blocca il proprio telefono ritira ciò che ha scritto da lì (§18)', () => {
  // configurazione S2_membro_malevolo.limite_blocco
  test('traccia minima del modello: Bruno, già rimosso, fa sparire una sua spesa', () => {
    const { w, g, bruno, a1, b1 } = trio();
    const creaGruppo = a1.state(g).path[0];
    const cena = b1.expense(g, 'mB', 10, { mC: 10 }); w.syncAll();       // Bruno ha pagato 10 per Carla
    expect(bal(a1, g)).toEqual({ mB: '10', mC: '-10' });
    a1.removeMember(g, 'mB'); w.syncAll();                               // Anna rimuove Bruno: la spesa resta
    expect(bal(a1, g)).toEqual({ mB: '10', mC: '-10' });
    bruno.block(b1, { [g]: creaGruppo }); w.syncAll();                   // Bruno blocca b1: "non accetto nulla"
    expect(suspended(a1, g, cena.id)).toBe('a');                         // la spesa va in sospeso...
    expect(bal(a1, g)).toEqual({});                                      // ...e i conti cambiano dopo la rimozione
  });

  test('variante che fa male a un altro: Bruno ritira la conferma di un pagamento ricevuto da Carla', () => {
    const { w, g, bruno, a1, b1, c1 } = trio();
    const creaGruppo = a1.state(g).path[0];
    const pagamento = c1.pay(g, 'mC', 'mB', 10); w.syncAll();            // Carla dice: ho dato 10 a Bruno
    const conferma = b1.confirm(g, pagamento.id); w.syncAll();           // Bruno conferma: il pagamento conta
    expect(bal(a1, g)).toEqual({ mB: '-10', mC: '10' });
    a1.removeMember(g, 'mB'); w.syncAll();
    expect(bal(a1, g)).toEqual({ mB: '-10', mC: '10' });
    bruno.block(b1, { [g]: creaGruppo }); w.syncAll();                   // l'ex membro blocca il proprio telefono
    expect(suspended(c1, g, conferma.id)).toBe('a');
    expect(a1.state(g).payments.map((p) => p.counts)).toEqual([false]);  // il pagamento di Carla non conta più
    expect(bal(a1, g)).toEqual({});                                      // Carla ha perso 10 per un atto di Bruno
  });
});

describe('comportamento voluto: il testimone rilascia la voce di chi "non sapeva" di essere stato rimosso (§8, K3)', () => {
  // configurazione S2_membro_malevolo.limite_testimone
  test('traccia minima del modello: Bruno, già rimosso, scrive una spesa che entra nei conti', () => {
    const { w, g, a1, b1, c1 } = trio();
    a1.removeMember(g, 'mB');                                            // Anna rimuove Bruno; a Carla non è ancora arrivato
    // Bruno firma come se non lo sapesse: cita solo ciò che aveva prima. Un Bruno malevolo che lo sa
    // e finge produce esattamente lo stesso evento: nessuno può distinguere i due casi.
    const tardiva = b1.expense(g, 'mB', 10, { mC: 10 });
    w.sync(b1, c1);                                                      // a Carla arriva la spesa, non la rimozione
    c1.expense(g, 'mC', 6, { mA: 6 });                                   // Carla scrive una sua voce: fa da testimone
    w.syncAll();
    expect(view(a1, g, tardiva.id).rawReasons).toEqual(['b']);           // motivo (b): firmata da un rimosso...
    expect(suspended(a1, g, tardiva.id)).toBe('');                       // ...ma rilasciata dal testimone
    expect(bal(a1, g)).toEqual({ mA: '-6', mB: '10', mC: '-4' });        // la spesa di Bruno conta
  });

  test('controllo: se Carla sapeva già della rimozione non fa da testimone, e la voce resta in sospeso', () => {
    const { w, g, a1, b1, c1 } = trio();
    a1.removeMember(g, 'mB');
    const tardiva = b1.expense(g, 'mB', 10, { mC: 10 });
    w.syncAll();                                                         // qui a Carla arriva tutto, rimozione compresa
    c1.expense(g, 'mC', 6, { mA: 6 }); w.syncAll();
    expect(suspended(a1, g, tardiva.id)).toBe('b');
    expect(bal(a1, g)).toEqual({ mA: '-6', mC: '6' });
  });
});

describe('limite dichiarato: posto senza persona, chiunque può annullare un pagamento che lo riguarda (M3: §7 e §9.2; §18)', () => {
  // configurazione S7_terzo_e_posto_vuoto.limite_posto_vuoto
  test('traccia minima del modello: Bruno, che non c\'entra, annulla un pagamento di Anna verso il posto vuoto', () => {
    const { w, g, a1, b1 } = trio();
    a1.addMember(g, 'mD'); w.syncAll();                                  // posto per chi non ha l'app, mai assegnato
    const pagamento = a1.pay(g, 'mA', 'mD', 10); w.syncAll();            // Anna: ho dato 10 a mD
    expect(bal(a1, g)).toEqual({ mA: '10', mD: '-10' });                 // conta subito: nessuno può confermare per mD
    b1.void(g, pagamento.id); w.syncAll();                               // Bruno non è una delle due parti
    expect(a1.state(g).registrations.map((r) => r.voided)).toEqual([true]);
    expect(bal(a1, g)).toEqual({});                                      // eppure il pagamento è annullato
  });

  test('controllo: su un posto che ha un titolare il terzo non annulla nulla', () => {
    const { w, g, a1, b1, c1 } = trio();
    const pagamento = a1.pay(g, 'mA', 'mC', 10); w.syncAll();
    c1.confirm(g, pagamento.id); w.syncAll();
    b1.void(g, pagamento.id); w.syncAll();                               // Bruno ci prova
    expect(a1.state(g).registrations.map((r) => r.voided)).toEqual([false]);
    expect(bal(a1, g)).toEqual({ mA: '10', mC: '-10' });
  });
});

describe('voce del §18 che NON si riproduce: "Leave tardivo di chi è già stato rimosso"', () => {
  // Per il §18 un Leave tardivo "Può rimettere in sospeso le proprie ultime voci, comprese conferme di pagamento,
  // che vanno rifatte". Il modello non trova nessuna storia in cui succede, e nemmeno il simulatore: è ciò che
  // dicono oggi M1 e K2b (un Leave firmato dopo la rimozione non chiude nulla). La voce sembra superata.
  const varianti: [string, (t: ReturnType<typeof trio>, conferma: string) => { id: string }][] = [
    ['stesso telefono, auth vecchio, senza dipendenze', (t) => t.b1.leave(t.g, { auth: t.addB.id, deps: [] })],
    ['stesso telefono, auth vecchio, cita la conferma', (t, c) => t.b1.leave(t.g, { auth: t.addB.id, deps: [c] })],
    ['stesso telefono, sapendo della rimozione', (t) => t.b1.leave(t.g)],
    ['altro telefono, auth vecchio, senza dipendenze', (t) => t.b2.leave(t.g, { auth: t.addB.id, deps: [] })],
    ['altro telefono, auth vecchio, cita la conferma', (t, c) => t.b2.leave(t.g, { auth: t.addB.id, deps: [c] })],
    ['altro telefono, sapendo della rimozione', (t) => t.b2.leave(t.g)],
  ];
  test.each(varianti)('Bruno, rimosso, firma un Leave (%s): conferma e spesa restano valide', (_nome, leave) => {
    const t = trio();
    const { w, g, a1, b1, c1 } = t;
    const pagamento = c1.pay(g, 'mC', 'mB', 10); w.syncAll();            // Carla ha dato 10 a Bruno
    const conferma = b1.confirm(g, pagamento.id); w.syncAll();           // Bruno conferma
    const spesa = b1.expense(g, 'mB', 3, { mA: 3 }); w.syncAll();        // e scrive una spesa
    a1.removeMember(g, 'mB'); w.syncAll();                               // Anna lo rimuove
    const prima = bal(a1, g);
    const uscita = leave(t, conferma.id); w.syncAll();                   // Leave firmato dopo la rimozione
    expect(view(a1, g, uscita.id).leaveEffective).toBe(false);           // non chiude nulla
    expect([suspended(a1, g, conferma.id), suspended(a1, g, spesa.id)]).toEqual(['', '']);
    expect(bal(a1, g)).toEqual(prima);                                   // i conti non cambiano
  });
});
