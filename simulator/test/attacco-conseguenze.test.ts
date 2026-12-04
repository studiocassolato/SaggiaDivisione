// GIRO DI ATTACCO sulle CONSEGUENZE A VALLE della regola "chi sapeva viene dopo": membri, contenuti, soldi.
//
// Questi scenari li ha scritti un attaccante contro la prima versione della regola nuova, e allora
// passavano TUTTI come difetti. La radice era una sola: una decisione o una spesa onesta veniva
// rieseguita su una mappa dei posti che il suo autore non aveva mai visto (le decisioni nominavano un
// posto, non una persona). Succedeva già nella 0.5 con gli anelli del ladro in coda (S1, S2).
//
// La 0.6 chiude la radice con due regole, e qui ogni test fissa il comportamento CORRETTO:
//   - RemoveMember e Rebind dicono anche CHI si aspettano di trovare sul posto (`expect`):
//     se dopo il blocco lì c'è un altro, la decisione non fa nulla e resta visibile "senza effetto";
//   - spese e pagamenti portano l'impronta di chi occupava i posti che nominano (`seen`):
//     se nel punto del registro a cui si agganciano i posti risultano diversi, la voce è
//     "non applicabile: i posti sono cambiati" e va riscritta, non conta in silenzio.
// Le righe [spec] confrontano con la vecchia regola di spareggio (0.5), che resta selezionabile.
import fc from 'fast-check';
import { afterEach, expect, test } from 'vitest';
import { evaluate, experiments, type GroupState } from '../src/core/evaluate.js';
import type { Ev } from '../src/core/types.js';
import { zeroSum } from '../src/sim/invariants.js';
import { runStory, settle } from '../src/sim/story.js';
import { Replica, World, type Device, type User } from '../src/sim/world.js';

afterEach(() => { experiments.c3 = 'knowledge'; });

/** Stesso insieme di eventi, valutato con le due regole. */
function both(d: Replica, g: string): { spec: GroupState; know: GroupState } {
  const before = experiments.c3;
  experiments.c3 = 'spec'; const spec = d.state(g);
  experiments.c3 = 'knowledge'; const know = d.state(g);
  experiments.c3 = before;
  return { spec, know };
}
const reasons = (st: GroupState, id: string) => (st.events.get(id)!.activeReasons ?? []).join('');
const eur = (st: GroupState) => st.balances.EUR ?? {};
const excl = (st: GroupState, id: string) => st.expenses.find((x) => x.id === id)!.versions.find((v) => v.id === id)!.excluded;

/** Il ladro (telefono `dev` rubato) firma un anello agganciato a `auth`, macinando finché l'id è più basso di `below`. */
function thiefLink(dev: Device, g: string, type: string, payload: any, auth: string, prev: string, below?: string): Ev {
  for (let i = 0; ; i++) {
    const t = dev.sign(g, 'registry', type, { ...payload, grind: i }, [], { auth, prev, deps: [], detached: true });
    if (!below || t.id < below) { dev.add(t); return t; }
  }
}
/** Il proprietario firma un anello onesto (auth e deps normali); si ripete finché l'id è più alto di `above`,
 *  così con la regola scritta vince il ramo ORIGINALE e il confronto è col caso migliore di 'spec'. */
function honestLinkAbove(dev: Device, g: string, above: string, make: (o: any) => Ev): Ev {
  for (;;) {
    const x = make({ detached: true });
    if (x.id > above) { dev.add(x); dev.last.set(g, x); return x; }
    dev.msg(g, '.');
  }
}

/** Come trio() di helpers.ts (Anna proprietaria con a1 e a2, Bruno, Carla; posti mA, mB, mC), con una differenza:
 *  l'ultimo evento VERO di a2 (la frontiera del futuro blocco) è scritto PRIMA che Bruno e Carla vengano aggiunti.
 *  Così gli anelli del ladro, che proseguono la catena di a2 da lì, non hanno addB/addC nel proprio passato. */
function trio() {
  const w = new World();
  const anna = w.user('anna'), bruno = w.user('bruno'), carla = w.user('carla');
  const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 });
  const b1 = bruno.addDevice({ slot: 1 }), c1 = carla.addDevice({ slot: 1 });
  const g = a1.createGroup('mA');
  w.syncAll();
  const frontier = a2.msg(g, 'ultimo evento vero di a2');
  w.syncAll();
  const addB = a1.addMember(g, 'mB', bruno);
  const addC = a1.addMember(g, 'mC', carla);
  w.syncAll();
  return { w, g, anna, bruno, carla, a1, a2, b1, c1, addB, addC, frontier };
}

/** Il ladro, dal telefono a2 di Anna, aggancia all'INIZIO del registro due anelli che SCAMBIANO i posti:
 *  Carla nel posto mB (di Bruno), Bruno nel posto mC (di Carla). A video il gruppo sembra quello di prima. */
function swappedSeats() {
  experiments.c3 = 'knowledge'; // i telefoni onesti usano la regola nuova
  const t0 = trio();
  const { w, g, bruno, carla, a1, a2, addB, frontier } = t0;
  const cg = a1.state(g).path[0];
  const t1 = thiefLink(a2, g, 'AddMember', { memberId: 'mB', userId: carla.userId }, cg, frontier.id, addB.id);
  const t2 = thiefLink(a2, g, 'AddMember', { memberId: 'mC', userId: bruno.userId }, t1.id, t1.id);
  w.syncAll();
  const st = a1.state(g);
  expect(st.seats.get('mB')!.holder).toBe(carla.userId); // limite dichiarato: prima del blocco il ladro vince
  expect(st.seats.get('mC')!.holder).toBe(bruno.userId);
  return { ...t0, t1, t2 };
}

// A1 — soldi attribuiti alla persona sbagliata. CHIUSO dall'impronta dei posti.
test('A1 posti scambiati dal ladro: dopo il blocco la spesa di Bruno NON diventa un credito di Carla; va riscritta', () => {
  const { w, g, anna, dario, a1, b1, c1, addB, frontier } = (() => { const s = swappedSeats(); const dario = s.w.user('dario'); dario.addDevice(); return { ...s, dario }; })();
  // Anna, onesta, fa una cosa qualunque nel registro: aggiunge Dario. L'anello sta sopra quelli del ladro.
  const x = honestLinkAbove(a1, g, addB.id, (o) => a1.addMember(g, 'mD', dario, o));
  w.syncAll();
  // Bruno paga una cena da 900 per tutti e tre. Sul suo telefono il suo posto è mC: scrive "ha pagato mC".
  const mio = [...b1.state(g).seats.values()].find((s) => s.holder === b1.user.userId)!.memberId;
  expect(mio).toBe('mC');
  const cena = b1.expense(g, mio, 900, { mA: 300, mB: 300, mC: 300 });
  expect(cena.h.auth).toBe(x.id);
  w.syncAll();
  // Anna blocca il telefono rubato con la frontiera giusta.
  anna.block(a2Of(a1), { [g]: frontier.id }, a1);
  w.syncAll();
  const { spec, know } = both(c1, g);

  // Regola nuova: registro "pulito" (nessun anello nullo, nessun fork segnalato)...
  expect(know.nullLinks).toEqual([]);
  expect(know.seats.get('mB')!.holder).toBe(b1.user.userId); // i posti tornano quelli originali
  expect(know.seats.get('mC')!.holder).toBe(c1.user.userId);
  // ...e la cena di Bruno, che diceva "ha pagato mC" quando mC era lui, non viene girata a Carla:
  // è esclusa con un motivo chiaro, e Bruno la riscrive col posto giusto.
  expect(reasons(know, cena.id)).toBe('');
  expect(excl(know, cena.id)).toBe('non applicabile: i posti sono cambiati');
  expect(eur(know)).toEqual({});
  const nuova = b1.expense(g, 'mB', 900, { mA: 300, mB: 300, mC: 300 });
  w.syncAll();
  expect(excl(c1.state(g), nuova.id)).toBeUndefined();
  expect(eur(c1.state(g))).toEqual({ mA: '-300', mB: '600', mC: '-300' });

  // Regola scritta, stesso insieme di eventi: l'anello di Anna è nullo ("da rifare", tutti avvisati) e la
  // cena è IN SOSPESO (motivo c): visibile, fuori dai saldi, qualcuno deve guardarla prima che conti.
  expect(spec.nullLinks).toEqual([x.id]);
  expect(reasons(spec, cena.id)).toBe('c');
  expect(eur(spec)).toEqual({});
});
function a2Of(a1: Device): Device { return a1.user.devices[1]; }

// A2 — la rimozione onesta colpiva un innocente. CHIUSO da `expect`.
test('A2 posti scambiati dal ladro: Anna rimuove Carla; dopo il blocco la rimozione NON colpisce Bruno e risulta "senza effetto"', () => {
  const { w, g, anna, bruno, carla, a1, a2, b1, c1, addB, frontier } = swappedSeats();
  // Anna decide, per motivi suoi, di togliere Carla. Sul suo telefono Carla occupa il posto mB.
  expect([...a1.state(g).seats.values()].find((s) => s.holder === carla.userId)!.memberId).toBe('mB');
  const via = honestLinkAbove(a1, g, addB.id, (o) => a1.removeMember(g, 'mB', o));
  w.syncAll();
  expect(a1.state(g).currentMembers).not.toContain(carla.userId); // per tutti, in quel momento, Carla è fuori
  // Carla (o chi ha il suo telefono) continua a scrivere citando il punto del registro DOPO la propria rimozione.
  const furba = c1.expense(g, 'mC', 5000, { mA: 5000 }, 'EUR', { auth: via.id });
  w.syncAll();
  expect(reasons(a1.state(g), furba.id)).toBe('b'); // prima del blocco: in sospeso, com'è giusto
  anna.block(a2, { [g]: frontier.id }, a1);
  w.syncAll();
  const { spec, know } = both(a1, g);

  // L'anello di Anna diceva "tolgo dal posto mB chi c'è adesso, cioè Carla". Dopo il blocco su mB c'è Bruno:
  // la decisione non fa nulla, e resta visibile come anello senza effetto (l'app la mostra "da rifare").
  expect(know.nullLinks).toEqual([]);
  expect(know.events.get(via.id)).toMatchObject({ registry: 'link', effect: false });
  expect(know.currentMembers).toContain(bruno.userId);
  expect(know.currentMembers).toContain(carla.userId); // Carla va tolta di nuovo: lo dice l'anello senza effetto
  expect(know.seats.get('mB')!.holder).toBe(bruno.userId);
  // La voce che Carla ha scritto dopo essere stata rimossa NON conta: nominava i posti del mondo del ladro.
  expect(excl(know, furba.id)).toBe('non applicabile: i posti sono cambiati');
  expect(eur(know)).toEqual({});
  // E ciò che Bruno scrive da qui in poi vale normalmente.
  const diBruno = b1.msg(g, 'ci sono ancora?');
  w.syncAll();
  expect(reasons(a1.state(g), diBruno.id)).toBe('');

  // Regola scritta, stesso insieme di eventi: la rimozione è nulla e SEGNALATA "da rifare"; Bruno non è toccato;
  // la voce di Carla resta in sospeso finché qualcuno non la guarda.
  expect(spec.nullLinks).toEqual([via.id]);
  expect(spec.currentMembers).toContain(bruno.userId);
  expect(reasons(spec, furba.id)).toBe('c');
  expect(eur(spec)).toEqual({});
});

// A3 — Anna caccia l'intruso e NON caccia più Bruno.
test('A3 Anna toglie l\'intruso messo dal ladro nel posto di Bruno: dopo il blocco Bruno resta', () => {
  experiments.c3 = 'knowledge';
  const { w, g, anna, bruno, carla, a1, a2, addB, frontier } = trio();
  const mallory = w.user('mallory'); mallory.addDevice();
  w.syncAll();
  const cg = a1.state(g).path[0];
  thiefLink(a2, g, 'AddMember', { memberId: 'mB', userId: mallory.userId }, cg, frontier.id, addB.id);
  w.syncAll();
  expect(a1.state(g).currentMembers.sort()).toEqual([anna.userId, mallory.userId].sort());
  // Anna vede uno sconosciuto nel gruppo e lo toglie; poi capisce del furto e blocca il telefono.
  const kick = honestLinkAbove(a1, g, addB.id, (o) => a1.removeMember(g, 'mB', o));
  anna.block(a2, { [g]: frontier.id }, a1);
  w.syncAll();
  const { spec, know } = both(a1, g);
  expect(know.path.at(-1)).toBe(kick.id);
  expect(know.events.get(kick.id)!.effect).toBe(false); // "tolgo Mallory da mB": Mallory lì non c'è più
  expect(know.currentMembers.sort()).toEqual([anna.userId, bruno.userId, carla.userId].sort());
  expect(spec.currentMembers.sort()).toEqual([anna.userId, bruno.userId, carla.userId].sort());
  expect(spec.nullLinks).toEqual([kick.id]);
});

// A4 — nessun ladro: solo telefoni onesti della proprietaria.
test('A4 senza ladri: telefono perso, decisioni rifatte, poi AcceptControl: NON viene rimosso chi non c\'entrava', () => {
  experiments.c3 = 'knowledge';
  const { w, g, anna, bruno, a1, a2, frontier } = trio(); // frontier = ultimo evento di a2 che a1 ha visto
  const dario = w.user('dario'); const d1 = dario.addDevice();
  w.syncAll();
  // Sul telefono a2, senza rete, Anna toglie Bruno e dà il suo posto a Dario (M1: RemoveMember, poi AddMember).
  const l1 = a2.removeMember(g, 'mB');
  const l2 = a2.addMember(g, 'mB', dario);
  // Anna perde a2 e lo blocca dall'altro telefono, indicando l'ultimo evento che conosce.
  anna.block(a2, { [g]: frontier.id }, a1);
  // Più tardi gli eventi di a2 arrivano (il telefono era solo scarico): l1 e l2 sono anelli senza azione.
  w.sync(a2, a1);
  expect(a1.state(g).events.get(l1.id)!.registry).toBe('transparent');
  expect(a1.state(g).currentMembers).toContain(bruno.userId);
  // Anna vede Bruno ancora dentro e lo toglie di nuovo da a1 (conoscendo l1 e l2)...
  const redo = honestLinkAbove(a1, g, l1.id, (o) => a1.removeMember(g, 'mB', o));
  expect(a1.state(g).past(redo.id).has(l2.id)).toBe(true);
  // ...poi l'app le propone di riconoscere le decisioni prese sul telefono perso (C5), e lei conferma.
  anna.acceptControl(a1, g, l1.id);
  anna.acceptControl(a1, g, l2.id);
  d1.add(...a1.store.values());
  w.syncAll();
  const { spec, know } = both(a1, g);
  // Registro: ..., l1, l2, redo. "redo" diceva "tolgo Bruno da mB"; lì ora c'è Dario: non fa nulla.
  expect(know.path.slice(-3)).toEqual([l1.id, l2.id, redo.id]);
  expect(know.events.get(redo.id)!.effect).toBe(false);
  expect(know.currentMembers).toContain(dario.userId);
  expect(know.currentMembers).not.toContain(bruno.userId); // Bruno l'aveva già tolto l1
  expect(know.seats.get('mB')!.holder).toBe(dario.userId);
  expect(know.nullLinks).toEqual([]);
  // Dario scrive e la sua voce conta.
  const e = d1.expense(g, 'mB', 100, { mA: 100 });
  w.syncAll();
  expect(reasons(a1.state(g), e.id)).toBe('');
  expect(eur(a1.state(g))).toEqual({ mA: '-100', mB: '100' });
  // Vecchio spareggio (caso in cui vince l1, l'id più basso): "redo" è nullo e segnalato, Dario è membro.
  expect(spec.nullLinks).toEqual([redo.id]);
  expect(spec.currentMembers).toContain(dario.userId);
});

// B1 — LIMITE DICHIARATO: se la riammissione usa un posto NUOVO, le voci scritte su quel posto vanno riscritte.
// La regola per l'app: per riammettere chi aveva già un posto si riusa LO STESSO posto (test B1-bis).
function redoWithNewSeats() {
  experiments.c3 = 'knowledge';
  const t0 = trio();
  const { w, g, anna, bruno, carla, a1, a2, b1, c1, addB, frontier } = t0;
  const cg = a1.state(g).path[0];
  thiefLink(a2, g, 'AddMember', { memberId: 'mT' }, cg, frontier.id, addB.id); // Bruno e Carla spariscono
  w.syncAll();
  // Anna li riammette dal normale "aggiungi membro": il memberId è casuale (C10), quindi NUOVO.
  const reB = honestLinkAbove(a1, g, addB.id, (o) => a1.addMember(g, 'mB2', bruno, o));
  const reC = a1.addMember(g, 'mC2', carla);
  w.syncAll();
  const cena = b1.expense(g, 'mB2', 900, { mC2: 900 }); // Bruno paga per Carla: Carla gli deve 900
  w.syncAll();
  const finto = c1.pay(g, 'mC2', 'mB2', 900); // Carla registra "ho già restituito 900 a Bruno". Bruno NON conferma.
  w.syncAll();
  expect(eur(a1.state(g))).toEqual({ mB2: '900', mC2: '-900' }); // il pagamento non confermato non conta
  anna.block(a2, { [g]: frontier.id }, a1);
  w.syncAll();
  return { ...t0, reB, reC, cena, finto };
}

test('B1 (limite dichiarato) riammissione con posto nuovo: dopo il blocco le voci su quel posto non contano e vanno riscritte', () => {
  const { g, a1, c1, reB, reC, cena } = redoWithNewSeats();
  const { spec, know } = both(a1, g);
  // Regola nuova: nessun anello nullo, ma le riammissioni sono senza effetto (Bruno e Carla hanno già un posto)
  expect(know.nullLinks).toEqual([]);
  expect(know.events.get(reB.id)).toMatchObject({ registry: 'link', effect: false });
  expect(know.events.get(reC.id)).toMatchObject({ registry: 'link', effect: false });
  expect(know.seats.has('mB2')).toBe(false);
  // La cena NON è in sospeso (nessun motivo), eppure non conta: nomina un posto che non esiste.
  expect(reasons(know, cena.id)).toBe('');
  expect(know.expenses.find((x) => x.id === cena.id)!.versions[0].excluded).toBe('non applicabile: posto inesistente');
  expect(eur(know)).toEqual({});
  // Un Accept non serve a nulla (non c'è nulla da rilasciare): il credito di Bruno è sparito dai saldi.
  c1.accept(g, cena.id);
  expect(eur(both(c1, g).know)).toEqual({});
  // Il motivo è visibile sulla voce; il rimedio è riscriverla sui posti veri (mB, mC).
  expect(reasons(spec, cena.id)).toBe('c');
  expect(eur(spec)).toEqual({});
});

test('B1-bis riammissione riusando lo stesso posto: dopo il blocco le voci scritte nel frattempo contano da sole', () => {
  experiments.c3 = 'knowledge';
  const { w, g, anna, bruno, carla, a1, a2, b1, addB, frontier } = trio();
  const cg = a1.state(g).path[0];
  thiefLink(a2, g, 'AddMember', { memberId: 'mT' }, cg, frontier.id, addB.id);
  w.syncAll();
  honestLinkAbove(a1, g, addB.id, (o) => a1.addMember(g, 'mB', bruno, o));
  a1.addMember(g, 'mC', carla);
  w.syncAll();
  const cena = b1.expense(g, 'mB', 900, { mC: 900 });
  w.syncAll();
  anna.block(a2, { [g]: frontier.id }, a1);
  w.syncAll();
  const st = a1.state(g);
  expect(st.nullLinks).toEqual([]);
  expect(excl(st, cena.id)).toBeUndefined();
  expect(eur(st)).toEqual({ mB: '900', mC: '-900' });
});

test('B2 creare DOPO il posto mancante non fa contare nulla: né la cena né il pagamento mai confermato', () => {
  const { w, g, a1, cena, finto } = redoWithNewSeats();
  // §9.1: "il proprietario crea il posto mancante con un AddMember che usa quel memberId".
  // Bruno e Carla occupano già mB e mC, quindi i posti si possono creare solo SENZA titolare.
  a1.addMember(g, 'mB2');
  a1.addMember(g, 'mC2');
  w.syncAll();
  const { spec, know } = both(a1, g);
  // Nella 0.5 questo "rimedio" faceva contare da solo il "ho già restituito" di Carla, mai confermato da Bruno.
  // Nella 0.6 una voce vale solo se i posti che nomina esistevano nel punto del registro a cui si aggancia.
  expect(know.registrations.find((r) => r.id === finto.id)!.excluded).toBe('non applicabile: posto inesistente');
  expect(know.payments.find((p) => p.registrations.includes(finto.id))).toMatchObject({ counts: false });
  expect(excl(know, cena.id)).toBe('non applicabile: posto inesistente');
  expect(eur(know)).toEqual({});
  // Vecchio spareggio (ramo originale vincente): cena e pagamento in sospeso (c).
  expect(reasons(spec, cena.id)).toBe('c');
  expect(reasons(spec, finto.id)).toBe('c');
  expect(eur(spec)).toEqual({});
});

// S — la stessa radice esisteva GIÀ nella 0.5, senza fork: un anello del ladro IN CODA cambia chi occupa
// un posto, gli onesti scrivono sopra, il blocco lo rende trasparente. Chiuso in entrambe le modalità.
for (const mode of ['spec', 'knowledge'] as const) {
  test(`S1 [${mode}] ladro in coda scambia i posti (4 anelli, nessun fork): dopo il blocco la cena di Bruno non passa a Carla`, () => {
    experiments.c3 = mode;
    const { w, g, anna, bruno, carla, a1, a2, b1, c1, addC, frontier } = trio();
    let prev = frontier.id, auth = addC.id;
    for (const [type, payload] of [['RemoveMember', { memberId: 'mB', expect: bruno.userId }], ['RemoveMember', { memberId: 'mC', expect: carla.userId }], ['AddMember', { memberId: 'mB', userId: carla.userId }], ['AddMember', { memberId: 'mC', userId: bruno.userId }]] as const) {
      const t = thiefLink(a2, g, type, payload, auth, prev);
      prev = auth = t.id;
    }
    w.syncAll();
    expect(a1.state(g).nullLinks).toEqual([]); // nessun fork: il ladro ha solo proseguito il registro
    expect(b1.state(g).seats.get('mC')!.holder).toBe(bruno.userId);
    const cena = b1.expense(g, 'mC', 900, { mA: 300, mB: 300, mC: 300 }); // Bruno: "ho pagato io (mC)"
    w.syncAll();
    expect(eur(c1.state(g))).toEqual({ mA: '-300', mB: '-300', mC: '600' });
    anna.block(a2, { [g]: frontier.id }, a1);
    w.syncAll();
    const st = c1.state(g);
    expect(st.seats.get('mC')!.holder).toBe(carla.userId); // i posti tornano quelli veri...
    expect(excl(st, cena.id)).toBe('non applicabile: i posti sono cambiati'); // ...e la cena, scritta su posti scambiati, non conta
    expect(eur(st)).toEqual({});
  });

  test(`S2 [${mode}] ladro in coda ricollega il posto di Bruno a un intruso; Anna toglie l'intruso; dopo il blocco Bruno resta`, () => {
    experiments.c3 = mode;
    const { w, g, anna, bruno, carla, a1, a2, addC, frontier } = trio();
    const mallory = w.user('mallory'); mallory.addDevice();
    w.syncAll();
    thiefLink(a2, g, 'Rebind', { memberId: 'mB', userId: mallory.userId, expect: bruno.userId }, addC.id, frontier.id);
    w.syncAll();
    expect(a1.state(g).seats.get('mB')!.holder).toBe(mallory.userId);
    const kick = a1.removeMember(g, 'mB'); // Anna toglie lo sconosciuto
    anna.block(a2, { [g]: frontier.id }, a1);
    w.syncAll();
    const st = a1.state(g);
    expect(st.events.get(kick.id)).toMatchObject({ registry: 'link', effect: false });
    expect(st.nullLinks).toEqual([]);
    expect(st.currentMembers.sort()).toEqual([anna.userId, bruno.userId, carla.userId].sort());
    expect(st.intervals.find((i) => i.user === bruno.userId)!.closures).toEqual([]);
  });
}

// =====================================================================================================
// N — cose provate e NON rotte (risultati negativi, fissati come test).
// =====================================================================================================
const n40 = fc.nat(40);
const kind = (weight: number, ...ks: number[]) => ({ weight, arbitrary: fc.constantFrom(...ks) });
const anyMove = fc.record({
  k: fc.oneof(kind(30, 0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 6, 7, 9, 9, 16), kind(14, 12), kind(22, 11), kind(12, 10), kind(3, 13), kind(14, 20, 21, 21, 22, 23, 24, 25), kind(3, 15)),
  a: n40, b: n40, c: n40, d: n40,
});

test('N1 senza blocchi le due regole coincidono: 400 partite oneste (due telefoni del proprietario, rete lenta), stato finale identico', () => {
  let compared = 0;
  fc.assert(fc.property(fc.array(anyMove, { minLength: 10, maxLength: 60, size: 'max' }), fc.integer({ min: 3, max: 5 }), (moves, users) => {
    const s = runStory(moves, { users, thieves: false });
    const all = settle(s);
    const { spec, know } = both(all, s.g);
    compared++;
    expect(know.canonical()).toBe(spec.canonical());
    // e anche ogni telefono, con la sua vista parziale
    for (const d of s.devices) { const v = both(d, s.g); expect(v.know.canonical()).toBe(v.spec.canonical()); }
  }), { numRuns: 400, seed: 4242 });
  expect(compared).toBeGreaterThanOrEqual(400);
}, 300_000);

// --- generatore mirato: un telefono del proprietario (rubato, oppure solo perso) scrive anelli che poi
// diventano trasparenti; il proprietario scrive sopra; poi blocco / frontiera / AcceptControl.
function rng(seed: number) { let x = (seed * 2654435761) >>> 0 || 1; return (n: number) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; }; }
function targeted(seed: number, withThief: boolean) {
  const r = rng(seed);
  const w = new World();
  const users: User[] = ['anna', 'bruno', 'carla', 'dario', 'eva'].map((n) => w.user(n));
  const anna = users[0];
  const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 });
  const devs = users.slice(1).map((u) => u.addDevice({ slot: 1 }));
  const g = a1.createGroup('mA');
  a1.addMember(g, 'm1', users[1]); a1.addMember(g, 'm2', users[2]);
  w.syncAll();
  const thief = new Set<string>();
  /** per ogni anello onesto: cosa voleva fare il suo autore (titolare del posto prima e dopo, sul suo telefono) */
  const intent = new Map<string, { seat: string; before: string | null; after: string | null }>();
  let seatN = 0;
  const content = (d: Device) => {
    const st = d.state(g);
    if (!st.currentMembers.includes(d.user.userId)) return;
    const seats = [...st.seats.keys()].sort();
    const my = [...st.seats.values()].find((s) => s.holder === d.user.userId)!.memberId;
    const k = r(8);
    if (k <= 1) d.expense(g, my, 100, { [seats[r(seats.length)]]: 100 });
    else if (k === 2) { const o = seats.filter((s) => s !== my); if (o.length) { const t = o[r(o.length)]; if (r(2)) d.pay(g, my, t, 50); else d.pay(g, t, my, 50); } }
    else if (k === 3) { const rg = st.registrations; if (rg.length) d.confirm(g, rg[r(rg.length)].id); }
    else if (k === 4) { const rg = st.registrations; if (rg.length && r(3) === 0) d.void(g, rg[r(rg.length)].id); }
    else if (k === 5) { if (d.user !== anna && r(6) === 0) d.leave(g); }
    else if (k === 6) { const q = [...st.events.values()].filter((v) => v.activeReasons?.length && !thief.has(v.id)); if (q.length) d.accept(g, q[r(q.length)].id); }
    else d.msg(g, 'm');
  };
  const reg = (d: Device, o?: any): Ev | undefined => {
    const st = d.state(g);
    const seats = [...st.seats.keys()].filter((s) => s !== 'mA').sort();
    const k = r(5);
    const u = users[1 + r(4)];
    let e: Ev | undefined;
    if (k === 0) e = d.sign(g, 'registry', 'AddMember', r(2) ? { memberId: 'mN' + ++seatN, userId: u.userId, x: r(1e6) } : { memberId: 'mN' + ++seatN, x: r(1e6) }, [], o);
    else if (!seats.length) return undefined;
    else if (k === 1) e = d.sign(g, 'registry', 'RemoveMember', (() => { const m = seats[r(seats.length)]; return { memberId: m, expect: st.seats.get(m)?.holder ?? null, x: r(1e6) }; })(), [], o);
    else if (k === 2) e = d.sign(g, 'registry', 'Rebind', (() => { const m = seats[r(seats.length)]; return { memberId: m, userId: u.userId, expect: st.seats.get(m)?.holder ?? null, x: r(1e6) }; })(), [], o);
    else e = d.sign(g, 'registry', 'AddMember', { memberId: seats[r(seats.length)], userId: u.userId, x: r(1e6) }, [], o);
    if (!o) { const m = e.h.payload.memberId; intent.set(e.id, { seat: m, before: st.seats.get(m)?.holder ?? null, after: d.state(g).seats.get(m)?.holder ?? null }); }
    return e;
  };
  const phase = (n: number, regP: number) => { for (let i = 0; i < n; i++) { if (r(100) < regP) reg(a1); else content([a1, ...devs][r(1 + devs.length)]); if (r(4)) w.syncAll(); } w.syncAll(); };
  phase(4 + r(8), 30);
  const frontier = a2.msg(g, 'frontier'); w.syncAll();
  const path0 = a1.state(g).path;
  if (withThief) {
    const at = path0[r(path0.length)];
    const sib = [...a1.store.values()].filter((e) => e.h.family === 'registry' && e.h.auth === at).map((e) => e.id).sort()[0];
    let t: Ev | undefined;
    for (let i = 0; i < 2000 && !t; i++) { const c = reg(a2, { auth: at, prev: frontier.id, deps: [], detached: true }); if (c && (!sib || c.id < sib)) t = c; }
    if (!t) return null;
    a2.add(t); thief.add(t.id);
    if (r(2)) { const t2 = reg(a2, { auth: t.id, prev: t.id, deps: [], detached: true }); if (t2) { a2.add(t2); thief.add(t2.id); } }
    w.syncAll();
    phase(3 + r(8), 40);
    anna.block(a2, { [g]: frontier.id }, a1);
  } else {
    const mine: Ev[] = [];
    for (let i = 0, n = 1 + r(2); i < n; i++) { const e = reg(a2); if (e) mine.push(e); }
    anna.block(a2, { [g]: frontier.id }, a1); // telefono perso: frontiera = ultimo evento noto ad a1
    w.syncAll();
    phase(3 + r(6), 40);
    for (const e of mine) anna.acceptControl(a1, g, e.id); // poi le decisioni del telefono perso vengono riconosciute
  }
  w.syncAll();
  phase(r(5), 20);
  const all = new Replica();
  for (const d of w.devices) w.sync(d, all);
  all.add(...w.identity);
  return { g, all, thief, intent };
}
const holderAt = (S: GroupState, seat: string, i: number) => S.intervals.find((iv) => iv.seat === seat && iv.start <= i && (iv.end === null || i < iv.end))?.user ?? null;

const N2_OBSERVED = {
  true: { stories: 300, differ: 235, retargetK: 0, retargetSpec: 0, lostIntentK: 58 },
  false: { stories: 300, differ: 282, retargetK: 0, retargetSpec: 0, lostIntentK: 49 },
};
for (const withThief of [true, false]) {
  test(`N2 ${withThief ? 'con ladro' : 'senza ladro (telefono perso + AcceptControl)'}: 300 storie mirate, regola nuova. Aritmetica di intervalli, saldi e convergenza REGGONO, e nessun anello onesto colpisce un titolare diverso da quello che il suo autore vedeva`, () => {
    let stories = 0, differ = 0, retargetK = 0, retargetSpec = 0, lostIntentK = 0;
    for (let seed = 1; seed <= 300; seed++) {
      experiments.c3 = 'knowledge';
      const s = targeted(seed, withThief);
      if (!s) continue;
      stories++;
      const evs = [...s.all.store.values()];
      const { spec, know } = both(s.all, s.g);
      if (spec.canonical() !== know.canonical()) differ++;
      // --- ciò che NON si rompe con la regola nuova
      expect(zeroSum(know)).toEqual([]);
      experiments.c3 = 'knowledge';
      expect(evaluate(evs.slice().reverse(), s.g).canonical()).toBe(know.canonical()); // stesso insieme, altro ordine
      for (const iv of know.intervals) {
        expect(iv.end === null || iv.end > iv.start).toBe(true); // nessun intervallo che finisce prima di cominciare
        for (const c of iv.closures) if (s.all.store.get(c)!.h.family === 'registry') expect(know.path).toContain(c); // chiusure sul registro efficace
        for (const o of know.intervals) if (o !== iv && o.user === iv.user) expect(iv.start >= (o.end ?? Infinity) || o.start >= (iv.end ?? Infinity)).toBe(true); // mai due posti insieme
        for (const o of know.intervals) if (o !== iv && o.seat === iv.seat) expect(iv.start >= (o.end ?? Infinity) || o.start >= (iv.end ?? Infinity)).toBe(true); // mai due titolari insieme
      }
      const seen = new Set<string>();
      for (const p of know.payments) for (const rg of p.registrations) { expect(seen.has(rg)).toBe(false); seen.add(rg); }
      for (const id of s.thief) expect(know.events.get(id)!.registry).toBe('transparent'); // il ladro resta neutralizzato
      // --- "retarget": un RemoveMember/Rebind onesto che toglie il posto a un utente DIVERSO da quello che l'autore vedeva
      for (const [id, it] of s.intent) {
        for (const [S, isK] of [[spec, false], [know, true]] as const) {
          const i = S.path.indexOf(id);
          if (i < 0) continue;
          const hb = holderAt(S, it.seat, i - 1), ha = holderAt(S, it.seat, i);
          if (S.events.get(id)!.effect && hb !== null && hb !== it.before && hb !== ha) { if (isK) retargetK++; else retargetSpec++; }
          if (isK && it.after !== null && ha !== it.after && !S.currentMembers.includes(it.after)) lostIntentK++;
        }
      }
    }
    // Con la prima versione della regola nuova: 28 casi con ladro e 15 senza. Con `expect`: zero.
    expect(retargetK).toBe(0);
    // Valori osservati (deterministici). "lostIntent" = decisioni oneste rimaste senza effetto dopo il blocco:
    // non fanno danni, restano visibili e si rifanno.
    expect({ stories, differ, retargetK, retargetSpec, lostIntentK }).toEqual(N2_OBSERVED[String(withThief) as 'true' | 'false']);
  }, 300_000);
}
