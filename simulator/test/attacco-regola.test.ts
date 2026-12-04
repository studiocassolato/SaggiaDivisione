// Giro di attacco sulla correzione proposta per R1 ("chi sapeva viene dopo", experiments.c3 = 'knowledge').
// Scritto da un agent avversario; poi A1, C1 e C2 sono stati CORRETTI (vedi docs/SIMULATORE_RISULTATI.md)
// e i loro test ora fissano il comportamento corretto. Gli altri fissano il comportamento osservato. Le classi:
//   (a) difetto della regola nuova (non esiste, o non così, con la regola scritta 'spec');
//   (b) difetto che esiste identico anche con la regola scritta: non lo causa la correzione;
//   (c) difetto del simulatore/dell'attrezzatura di prova, non della regola;
//   (ok) attacco provato sul serio e NON riuscito: la regola ha retto.
import { afterEach, describe, expect, test } from 'vitest';
import { evaluate, experiments } from '../src/core/evaluate.js';
import type { Ev } from '../src/core/types.js';
import { Replica, World, type Device } from '../src/sim/world.js';
import { bal, suspended, trio, view } from './helpers.js';

afterEach(() => { experiments.c3 = 'knowledge'; });

type Mode = 'spec' | 'knowledge';

// =====================================================================================
// (a) A1 — "Avvelenamento del punto del registro": un anello del ladro con `auth` vecchio
//     ma che DICHIARA di conoscere tutto finisce in coda senza nessun allarme; dopo il blocco
//     giusto, tutto ciò che i membri onesti hanno scritto nel frattempo va in sospeso.
// =====================================================================================
function avvelenamento(mode: Mode) {
  experiments.c3 = mode;
  const { w, g, anna, carla, a1, a2, b1, c1, addB, addC } = trio();
  const frontier = a2.msg(g, 'ultimo evento vero di a2');
  w.syncAll();
  const cg = a1.state(g).path[0];
  // Il ladro (a2) scrive un anello innocuo (un posto vuoto) agganciato al CreateGroup.
  // NON mente sul passato: il suo `prev` è l'ultimo evento vero di a2, che conosce tutto il registro.
  // NON serve macinare identificativi: per dimostrarlo si sceglie apposta un id PIÙ ALTO di tutti gli anelli onesti.
  let t: Ev;
  for (let i = 0; ; i++) {
    t = a2.addMember(g, 'mT' + i, undefined, { auth: cg, prev: frontier.id, deps: [], detached: true });
    if (t.id > addB.id && t.id > addC.id) break;
  }
  a1.add(t); w.syncAll();
  const pre0 = c1.state(g);
  // La vita del gruppo continua: nessuno ha motivo di sospettare.
  const reg = a1.pay(g, 'mA', 'mB', 50); // Anna registra di aver dato 50 a Bruno
  w.syncAll();
  const conf = b1.confirm(g, reg.id); // Bruno conferma di averli ricevuti
  const spesa = b1.expense(g, 'mB', 300, { mA: 100, mB: 100, mC: 100 });
  w.syncAll();
  const leave = c1.leave(g); // Carla esce dal gruppo
  w.syncAll();
  const pre = a1.state(g);
  // Anna scopre il furto e blocca a2 con la frontiera giusta.
  anna.block(a2, { [g]: frontier.id }, a1);
  w.syncAll();
  return { w, g, a1, b1, c1, carla, t, cg, addB, addC, reg, conf, spesa, leave, pre0, pre, post: a1.state(g) };
}

describe('(a) A1 avvelenamento del punto del registro', () => {
  test('regola nuova: l\'anello del ladro con auth vecchio finisce in coda senza allarmi; dopo il blocco giusto le voci oneste scritte nel frattempo RESTANO valide (corretto)', () => {
    const s = avvelenamento('knowledge');
    // Prima del blocco: nessun fork segnalato, nessun anello nullo, l'anello del ladro è la testa del registro.
    expect(s.pre0.registryForks).toEqual([]);
    expect(s.pre0.nullLinks).toEqual([]);
    expect(s.pre0.path).toEqual([s.cg, s.addB.id, s.addC.id, s.t.id]);
    // I client onesti, correttamente, indicano come punto del registro la testa: l'anello del ladro.
    expect(s.spesa.h.auth).toBe(s.t.id);
    expect(s.conf.h.auth).toBe(s.t.id);
    expect(s.leave.h.auth).toBe(s.t.id);
    expect(s.pre.balances.EUR).toEqual({ mA: '-50', mB: '150', mC: '-100' });
    expect(s.pre.events.get(s.leave.id)!.leaveEffective).toBe(true);
    expect(s.pre.currentMembers).not.toContain(s.carla.userId);

    // Dopo il blocco con la frontiera giusta: il registro è tornato quello vero...
    expect(s.post.path).toEqual([s.cg, s.addB.id, s.addC.id]);
    expect(s.post.events.get(s.t.id)!.registry).toBe('transparent');
    // CORRETTO (regola C7 nuova): una voce che indica un anello non più sul registro vale nell'ULTIMO punto
    // del registro efficace che quell'anello conosceva, non in fondo alla sua catena `auth`.
    // Prima della correzione qui la spesa e la conferma finivano in sospeso (c), i saldi sparivano
    // e l'uscita di Carla non valeva più.
    expect(s.post.events.get(s.spesa.id)!.activeReasons).toEqual([]);
    expect(s.post.events.get(s.conf.id)!.activeReasons).toEqual([]);
    expect(s.post.balances.EUR).toEqual({ mA: '-50', mB: '150', mC: '-100' });
    expect(s.post.events.get(s.leave.id)!.leaveEffective).toBe(true);
    expect(s.post.currentMembers).not.toContain(s.carla.userId);
  });

  test('regola scritta, stesso identico anello del ladro: è un fork VISIBILE che il ladro perde; nessuno lo cita e dopo il blocco non succede nulla', () => {
    const s = avvelenamento('spec');
    expect(s.pre0.registryForks).toEqual([s.cg]); // allarme: fork
    expect(s.pre0.nullLinks).toEqual([s.t.id]); // perso dal ladro (id più alto)
    expect(s.spesa.h.auth).toBe(s.addC.id);
    expect(s.post.events.get(s.spesa.id)!.activeReasons).toEqual([]);
    expect(s.post.events.get(s.conf.id)!.activeReasons).toEqual([]);
    expect(s.post.balances.EUR).toEqual({ mA: '-50', mB: '150', mC: '-100' });
    expect(s.post.events.get(s.leave.id)!.leaveEffective).toBe(true);
    // (Con la regola scritta il ladro ottiene lo stesso danno solo VINCENDO un fork al CreateGroup e
    //  riammettendo lui i membri: rumoroso, tutti avvisati. Con la regola nuova è gratis e invisibile.)
  });
});

// =====================================================================================
// (b) B1 — Una decisione onesta presa "nel mondo del ladro" cambia bersaglio dopo il blocco.
//     Esiste identica con la regola scritta; la correzione la rende il caso normale.
// =====================================================================================
describe('(b) B1 la riparazione onesta NON colpisce più la persona sbagliata (0.6: le rimozioni dicono chi si aspettano)', () => {
  for (const mode of ['spec', 'knowledge'] as Mode[]) {
    test(`[${mode}] il ladro ricollega il posto di Bruno a un complice; Anna toglie il complice; dopo il blocco Bruno resta`, () => {
      experiments.c3 = mode;
      const { w, g, anna, bruno, a1, a2, b1 } = trio();
      const sam = w.user('sam'); sam.addDevice();
      const frontier = a2.msg(g, 'ultimo evento vero di a2');
      w.syncAll();
      const t = a2.rebind(g, 'mB', sam); // il ladro: il posto di Bruno passa a Sam
      w.syncAll();
      expect(a1.state(g).seats.get('mB')!.holder).toBe(sam.userId);
      const fix = a1.removeMember(g, 'mB'); // Anna, onesta, caccia Sam dal posto mB
      w.syncAll();
      anna.block(a2, { [g]: frontier.id }, a1); // e blocca il telefono rubato con la frontiera giusta
      w.syncAll();
      const st = b1.state(g);
      expect(view(b1, g, t.id).registry).toBe('transparent');
      expect(view(b1, g, fix.id).registry).toBe('link');
      // Anna voleva togliere Sam. Tolto di mezzo il Rebind del ladro, su mB c'è Bruno: la rimozione
      // diceva "tolgo Sam", quindi non fa nulla e resta visibile come anello senza effetto.
      expect(view(b1, g, fix.id).effect).toBe(false);
      expect(st.nullLinks).toEqual([]);
      expect(st.seats.get('mB')!.holder).toBe(bruno.userId);
      expect(st.currentMembers).toContain(bruno.userId);
    });
  }
});

// =====================================================================================
// (c) C1 — Attrezzatura: `rootSign` taglia le teste a 16 senza pubblicare i Join (E6).
//     Con la regola nuova "sapere" decide chi sopravvive: un ladro che inonda di teste
//     fa sì che l'anello rifatto con le 24 parole NON conosca l'originale, e R1 ritorna.
// =====================================================================================
function inondazione(conLe24Parole: boolean) {
  experiments.c3 = 'knowledge';
  const { w, g, anna, a1, a2, c1 } = trio();
  const dario = w.user('dario'); dario.addDevice();
  const frontier = a2.msg(g, 'ultimo evento vero di a2');
  w.syncAll();
  const head = a1.state(g).path.at(-1)!;
  const first = a1.addMember(g, 'mD', dario);
  // il ladro vince il fork (limite dichiarato) e in più crea molte teste con id basso (fork di `prev`)
  let t: Ev;
  for (let i = 0; ; i++) { t = a2.addMember(g, 'mT' + i, undefined, { auth: head, prev: frontier.id, deps: [], detached: true }); if (t.id < first.id) break; }
  a1.add(t);
  let low = 0;
  for (let i = 0; low < 17; i++) {
    const m = a2.msg(g, 'rumore ' + i, { auth: head, prev: frontier.id, deps: [], detached: true });
    if (m.id < first.id) { a1.add(m); low++; }
  }
  w.syncAll();
  expect(view(a1, g, first.id).registry).toBe('null');
  expect(a1.state(g).heads.length).toBeGreaterThan(16);
  const redo = conLe24Parole
    ? anna.rootSign(a1, g, 'registry', 'AddMember', { memberId: 'mD', userId: dario.userId })
    : a1.addMember(g, 'mD', dario);
  anna.block(a2, { [g]: frontier.id }, a1);
  w.syncAll();
  const st = c1.state(g);
  return { st, first, redo, knows: st.past(redo.id).has(first.id) };
}

describe('(c) C1 rootSign taglia le teste: l\'anello rifatto con le 24 parole non "sa" dell\'originale', () => {
  test('rifatto con le 24 parole su un telefono con più di 16 teste: il telefono pubblica prima i Join (E6) e la decisione "sa" tutto (corretto)', () => {
    const s = inondazione(true);
    // Prima della correzione l'attrezzatura tagliava le teste a 16: l'anello radice non conosceva
    // l'originale e R1 tornava. Con la regola nuova le deps complete di un anello sono un obbligo di sicurezza.
    expect(s.redo.h.deps.length).toBeLessThanOrEqual(16);
    expect(s.knows).toBe(true);
    expect(s.st.nullLinks).toEqual([]);
  });
  test('rifatto dal telefono (che pubblica i Join di E6): tutto a posto', () => {
    const s = inondazione(false);
    expect(s.knows).toBe(true);
    expect(s.st.nullLinks).toEqual([]);
  });
});

// =====================================================================================
// (c)/(b) C2 — Annul "per sempre" (C5) contro secondo blocco con frontiera (I7): nel simulatore
//     vince il blocco. Identico nelle due regole; va deciso nel testo.
// =====================================================================================
describe('(b/c) C2 un anello annullato torna in vigore con un secondo blocco con frontiera', () => {
  for (const mode of ['spec', 'knowledge'] as Mode[]) {
    test(`[${mode}] Annul, poi blocco con frontiera che copre l'anello: l'anello resta annullato (corretto)`, () => {
      experiments.c3 = mode;
      const { w, g, anna, a1, a2 } = trio();
      const k = a2.addMember(g, 'mK'); // anello onesto di a2, prima che vada perso
      w.syncAll();
      anna.block(a2, {}, a1); w.syncAll(); // blocco in fretta, senza frontiera
      expect(view(a1, g, k.id).registry).toBe('transparent');
      anna.acceptControl(a1, g, k.id); w.syncAll();
      expect(view(a1, g, k.id).registry).toBe('link');
      anna.annul(a1, g, k.id); w.syncAll();
      expect(view(a1, g, k.id).registry).toBe('transparent'); // "senza azione per sempre" (C5)
      anna.block(a2, { [g]: k.id }, a1); w.syncAll(); // secondo blocco, con frontiera (I7)
      // AMBIGUITÀ nel testo: C5 dice che Annul è per sempre, I7 dice che la frontiera rimette in vigore tutto.
      // SCELTA (D15): vince Annul. Prima della correzione l'anello tornava in vigore.
      expect(view(a1, g, k.id).registry).toBe('transparent');
      expect(a1.state(g).seats.has('mK')).toBe(false);
    });
  }
});

// =====================================================================================
// (a, lieve) A2 — R2 con la regola nuova: lo scontro sparisce (come sperato), ma al posto di un
//     anello nullo ben visibile c'è un cambio di effetto silenzioso.
// =====================================================================================
function r2(mode: Mode) {
  experiments.c3 = mode;
  const { w, g, anna, a1, a2 } = trio();
  const dario = w.user('dario'); dario.addDevice();
  const erin = w.user('erin'); const e1 = erin.addDevice();
  const k = a2.addMember(g, 'mD', dario); // a2, ancora onesto: Dario al posto mD
  w.syncAll();
  anna.block(a2, {}, a1); w.syncAll(); // a2 perso: blocco senza frontiera -> l'anello k è trasparente, mD non esiste
  const n = a1.addMember(g, 'mD', erin); // Anna (contro il consiglio di C3) usa il registro: mD a Erin
  w.syncAll();
  expect(a1.state(g).seats.get('mD')!.holder).toBe(erin.userId);
  const spesa = e1.expense(g, 'mD', 90, { mA: 90 });
  w.syncAll();
  expect(bal(a1, g)).toEqual({ mA: '-90', mD: '90' });
  anna.block(a2, { [g]: k.id }, a1); w.syncAll(); // secondo blocco, con la frontiera giusta
  return { g, a1, k, n, spesa, dario, erin, st: a1.state(g) };
}

describe('(a, lieve) A2 R2 con la regola nuova', () => {
  test('regola nuova: nessuno scontro e nessun anello nullo (verifica della frase "non verificato" di §4)...', () => {
    const s = r2('knowledge');
    expect(s.st.nullLinks).toEqual([]);
    expect(s.st.path.slice(-2)).toEqual([s.k.id, s.n.id]); // k torna in vigore PRIMA di n, perché n lo conosceva
    // ...ma l'ammissione di Erin, che aveva effetto, ora è "senza effetto": il posto è di Dario.
    // Non è nulla, quindi il proprietario NON riceve il "da rifare"; la spesa di Erin va in sospeso.
    expect(view(s.a1, s.g, s.n.id).registry).toBe('link');
    expect(view(s.a1, s.g, s.n.id).effect).toBe(false);
    expect(s.st.seats.get('mD')!.holder).toBe(s.dario.userId);
    expect(suspended(s.a1, s.g, s.spesa.id)).toBe('c');
    expect(bal(s.a1, s.g)).toEqual({});
  });
  test('regola scritta: lo stesso caso è uno scontro, un anello è nullo ("da rifare")', () => {
    const s = r2('spec');
    expect(s.st.nullLinks.length).toBe(1);
    expect(s.st.registryForks.length).toBe(1);
  });
});

// =====================================================================================
// (limite dichiarato, esteso) D1 — Due telefoni onesti davvero in contemporanea: dopo il blocco lo
//     spareggio si RIGIOCA e può cambiare vincitore; un anello scritto più tardi, sapendo tutto,
//     sopra il ramo che allora valeva, resta nullo ("non si riattacca mai"). Identico nelle due regole.
// =====================================================================================
describe('(dichiarato) D1 lo spareggio tra due onesti si rigioca dopo il blocco', () => {
  for (const mode of ['spec', 'knowledge'] as Mode[]) {
    test(`[${mode}] un anello onesto che conosce TUTTO il registro efficace è nullo perché discende dal ramo perdente`, () => {
      experiments.c3 = mode;
      const t0 = trio();
      const { w, g, anna, a1, a2, c1 } = t0;
      const a3 = anna.addDevice({ slot: 3 });
      const frontier = a2.msg(g, 'ultimo evento vero di a2');
      w.syncAll();
      const head = a1.state(g).path.at(-1)!;
      const A = a1.addMember(g, 'mX'); // a1, non ancora consegnato ad a3
      let t: Ev;
      for (let i = 0; ; i++) { t = a2.addMember(g, 'mT' + i, undefined, { auth: head, prev: frontier.id, deps: [], detached: true }); if (t.id < A.id) break; }
      a3.add(t); // il ladro lo consegna solo ad a3
      let B: Ev; // a3 scrive sopra l'anello del ladro, senza sapere di A: vera contemporaneità. Serve A < B.
      for (;;) { B = a3.addMember(g, 'mY', undefined, { detached: true }); if (B.id > A.id) break; a3.msg(g, '.'); }
      a3.add(B); a3.last.set(g, B);
      w.syncAll();
      expect(a1.state(g).path.slice(-2)).toEqual([t.id, B.id]); // prima del blocco vale il ramo ladro -> B
      expect(view(a1, g, A.id).registry).toBe('null'); // A è "da rifare"
      const D = a1.addMember(g, 'mZ'); // a1, che ora sa tutto, scrive sopra B
      w.syncAll();
      anna.block(a2, { [g]: frontier.id }, a1);
      w.syncAll();
      const st = c1.state(g);
      // Dopo il blocco A e B sono fratelli veri: vince A (id più basso). B è nullo, e con lui D,
      // che pure conosceva A e tutto il resto. Un solo ramo perde (quello di a3), ma dentro c'è
      // una decisione che a1 aveva preso DOPO aver visto tutto.
      expect(st.path.at(-1)).toBe(A.id);
      expect(st.nullLinks.sort()).toEqual([B.id, D.id].sort());
      expect(st.past(D.id).has(A.id)).toBe(true);
    });
  }
});

// =====================================================================================
// (ok) Attacchi provati e NON riusciti
// =====================================================================================
describe('(ok) la regola nuova ha retto', () => {
  test('catena di riporti: tre fork vinti dal ladro in punti diversi, tre decisioni rifatte; dopo il blocco tutto in ordine di scrittura', () => {
    experiments.c3 = 'knowledge';
    const { w, g, anna, a1, a2, c1, addB, addC } = trio();
    const frontier = a2.msg(g, 'ultimo evento vero di a2');
    w.syncAll();
    const cg = a1.state(g).path[0];
    const honest: Ev[] = [];
    let prev = frontier.id;
    for (const [i, at] of [cg, addB.id, addC.id].entries()) {
      const victim = a1.state(g).path[a1.state(g).path.indexOf(at) + 1];
      let t: Ev;
      for (let j = 0; ; j++) { t = a2.addMember(g, `mT${i}_${j}`, undefined, { auth: at, prev, deps: [], detached: true }); if (!victim || t.id < victim) break; }
      prev = t.id; a2.add(t); a1.add(t); w.syncAll();
      honest.push(a1.addMember(g, 'mN' + i)); // Anna continua a lavorare sopra ciò che vede
      w.syncAll();
    }
    anna.block(a2, { [g]: frontier.id }, a1);
    w.syncAll();
    const st = c1.state(g);
    expect(st.nullLinks).toEqual([]);
    expect(st.path).toEqual([cg, addB.id, addC.id, ...honest.map((e) => e.id)]);
    expect(st.registryForks).toEqual([]);
  });

  test('tre fratelli in relazioni miste: A, B che conosce A, C che non conosce nessuno dei due', () => {
    for (const cWins of [true, false]) {
      experiments.c3 = 'knowledge';
      const { w, g, anna, a1 } = trio();
      const a3 = anna.addDevice({ slot: 3 });
      w.syncAll();
      const P = a1.state(g).path.at(-1)!;
      const A = a1.addMember(g, 'mX');
      const B = a1.addMember(g, 'mY', undefined, { auth: P }); // stesso punto, ma conosce A (via prev)
      const kid = a1.addMember(g, 'mK'); // figlio di B per auth
      let C: Ev;
      for (let i = 0; ; i++) { C = a3.addMember(g, 'mC' + i, undefined, { detached: true }); if (cWins ? C.id < A.id : C.id > A.id) break; }
      a3.add(C);
      w.syncAll();
      const st = a1.state(g);
      expect(st.registryForks).toEqual([P]);
      if (cWins) { // C vince: A, B e il figlio di B sono nulli (B non conosceva C) — un solo ramo perde, quello di a1
        expect(st.path.at(-1)).toBe(C.id);
        expect(st.nullLinks.sort()).toEqual([A.id, B.id, kid.id].sort());
      } else { // A vince, B viene dopo A, poi il figlio di B; C è nullo — un solo ramo perde, quello di a3
        expect(st.path.slice(-3)).toEqual([A.id, B.id, kid.id]);
        expect(st.nullLinks).toEqual([C.id]);
      }
    }
  });

  test('il ladro DICHIARA di conoscere solo una parte: finisce dopo l\'ultimo anello che dichiara, e lì è un fork normale (come auth su quel punto con la regola scritta)', () => {
    for (const mode of ['spec', 'knowledge'] as Mode[]) {
      experiments.c3 = mode;
      const { w, g, a1, a2, addB, addC } = trio();
      const frontier = a2.msg(g, 'ultimo evento vero di a2');
      w.syncAll();
      const cg = a1.state(g).path[0];
      // id più ALTO di addC: il ladro perde lo spareggio in entrambe le regole
      let t: Ev;
      for (let i = 0; ; i++) {
        t = mode === 'knowledge'
          ? a2.addMember(g, 'mT' + i, undefined, { auth: cg, prev: null, seq: 0, deps: [addB.id], detached: true }) // auth vecchio, "so solo di addB"
          : a2.addMember(g, 'mT' + i, undefined, { auth: addB.id, prev: null, seq: 0, deps: [], detached: true });
        if (t.id > addC.id) break;
      }
      a1.add(t); w.syncAll();
      const st = a1.state(g);
      expect(st.path).toEqual([cg, addB.id, addC.id]);
      expect(st.nullLinks).toEqual([t.id]);
      expect(st.registryForks).toEqual([addB.id]);
    }
  });

  test('AcceptControl parziale, anello onesto sopra, poi frontiera: tutti sul registro, nessun nullo', () => {
    experiments.c3 = 'knowledge';
    const { w, g, anna, a1, a2 } = trio();
    const k1 = a2.addMember(g, 'mK1'); const k2 = a2.addMember(g, 'mK2');
    w.syncAll();
    anna.block(a2, {}, a1); w.syncAll();
    anna.acceptControl(a1, g, k2.id); w.syncAll(); // solo il secondo
    expect(a1.state(g).path.at(-1)).toBe(k2.id);
    expect(view(a1, g, k1.id).registry).toBe('transparent');
    const n = a1.addMember(g, 'mN'); w.syncAll();
    anna.block(a2, { [g]: k2.id }, a1); w.syncAll();
    const st = a1.state(g);
    expect(st.path.slice(-3)).toEqual([k1.id, k2.id, n.id]);
    expect(st.nullLinks).toEqual([]);
  });

  test('anello rifatto con le 24 parole (poche teste): viene riportato in coda come quello firmato dal telefono', () => {
    experiments.c3 = 'knowledge';
    const { w, g, anna, a1, a2, c1 } = trio();
    const dario = w.user('dario'); dario.addDevice();
    const frontier = a2.msg(g, 'ultimo evento vero di a2');
    w.syncAll();
    const head = a1.state(g).path.at(-1)!;
    const first = a1.addMember(g, 'mD', dario);
    let t: Ev;
    for (let i = 0; ; i++) { t = a2.addMember(g, 'mT' + i, undefined, { auth: head, prev: frontier.id, deps: [], detached: true }); if (t.id < first.id) break; }
    a1.add(t); w.syncAll();
    const redo = anna.rootSign(a1, g, 'registry', 'RemoveMember', { memberId: 'mC' });
    anna.block(a2, { [g]: frontier.id }, a1); w.syncAll();
    const st = c1.state(g);
    expect(st.path.slice(-2)).toEqual([first.id, redo.id]);
    expect(st.nullLinks).toEqual([]);
  });

  // --- ricerca a caso mirata sul registro: il ladro sceglie `auth` tra TUTTI gli anelli che vede (anche nulli,
  //     anche suoi nascosti), dichiara deps vuote / complete / a caso, biforca `prev`, nasconde e rilascia.
  //     (Il fuzzer del repo non prova mai "auth vecchio + deps complete".)
  test('ricerca a caso mirata, onesti in sequenza (anche con blocco senza frontiera a metà): dopo il blocco giusto nessun anello del ladro conta, nessun anello onesto è nullo, l\'ordine è quello di scrittura', () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= 400; seed++) {
      experiments.c3 = 'knowledge';
      const s = play(seed, { concurrent: false, steps: 14, earlyBlock: seed % 2 === 0 });
      const st = evaluate(s.post.store.values(), s.g);
      for (const id of s.thief) { const v = st.events.get(id)!; if (v.status === 'evaluated' && (v.registry === 'link' || v.registry === 'null')) problems.push(seed + ': anello del ladro ancora in gioco'); }
      for (const l of s.honestLinks) if (st.events.get(l.id)!.registry !== 'link') problems.push(seed + ': anello onesto ' + st.events.get(l.id)!.registry);
      const order = [...s.honestLinks].sort((a, b) => st.past(a.id).size - st.past(b.id).size).map((e) => e.id);
      if (JSON.stringify(st.path.slice(3)) !== JSON.stringify(order)) problems.push(seed + ': ordine diverso da quello di scrittura');
      if (evaluate([...s.post.store.values()].reverse(), s.g).canonical() !== st.canonical()) problems.push(seed + ': convergenza');
    }
    expect(problems).toEqual([]);
  }, 120_000);

  test('ricerca a caso mirata, due telefoni onesti in contemporanea: dopo il blocco ogni anello onesto nullo o è un vero concorrente o discende (per auth) da un anello onesto nullo', () => {
    const problems: string[] = [];
    let withNulls = 0;
    for (let seed = 1; seed <= 400; seed++) {
      experiments.c3 = 'knowledge';
      const s = play(seed, { concurrent: true, steps: 14 });
      const st = evaluate(s.post.store.values(), s.g);
      for (const id of s.thief) { const v = st.events.get(id)!; if (v.status === 'evaluated' && (v.registry === 'link' || v.registry === 'null')) problems.push(seed + ': anello del ladro ancora in gioco'); }
      const nulls = s.honestLinks.filter((l) => st.events.get(l.id)!.registry === 'null');
      if (nulls.length) withNulls++;
      if (nulls.length && !st.registryForks.length) problems.push(seed + ': anelli nulli senza alcun fork segnalato');
      for (const l of nulls) {
        const comparable = st.path.every((p) => st.past(l.id).has(p) || st.past(p).has(l.id));
        if (!comparable) continue; // vero concorrente di qualcosa sul registro: limite dichiarato
        let cur: Ev | undefined = l; let viaNullHonest = false;
        while (cur && cur.h.auth) {
          cur = s.post.store.get(cur.h.auth)!;
          const rg = st.events.get(cur.id)!.registry;
          if (rg === 'null' && !s.thief.has(cur.id)) viaNullHonest = true;
          if (rg === 'link') break;
        }
        if (!viaNullHonest) problems.push(seed + ': anello onesto nullo senza un concorrente e senza un antenato nullo');
      }
      if (evaluate([...s.post.store.values()].reverse(), s.g).canonical() !== st.canonical()) problems.push(seed + ': convergenza');
    }
    expect(problems).toEqual([]);
    expect(withNulls).toBeGreaterThan(50); // la ricerca produce davvero dei fork
  }, 120_000);
});

// --------------------------------------------------------------------------------------
// generatore deterministico (seme -> storia) usato dalle due ricerche qui sopra
function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return (n: number) => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 4294967296) * n); };
}

function play(seed: number, o: { concurrent: boolean; steps: number; earlyBlock?: boolean }) {
  const r = rng(seed);
  const w = new World();
  const anna = w.user('anna'), bruno = w.user('bruno'), carla = w.user('carla');
  const spare = [w.user('s0'), w.user('s1')];
  const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 }), a3 = anna.addDevice({ slot: 3 });
  const b1 = bruno.addDevice({ slot: 1 }), c1 = carla.addDevice({ slot: 1 });
  spare.forEach((u) => u.addDevice({ slot: 1 }));
  const g = a1.createGroup('mA');
  a1.addMember(g, 'mB', bruno); a1.addMember(g, 'mC', carla);
  w.syncAll();
  const preLink = a2.addMember(g, 'mPre'); // anello onesto di a2 prima del furto (dentro la frontiera)
  const frontier = a2.msg(g, 'frontiera');
  w.syncAll();
  const H: Device[] = [a1, a3, b1, c1];
  const thief = new Set<string>();
  const honestLinks: Ev[] = [preLink];
  const hidden: Ev[] = [];
  let tprev = frontier.id;
  let n = 0;
  const users = [bruno, carla, ...spare];
  const regLink = (d: Device, st: ReturnType<Device['state']>, so: any): Ev => {
    const seats = [...st.seats.keys()].sort();
    const k = r(6);
    const seat = seats[r(seats.length)];
    if (k === 0) return d.addMember(g, 'mN' + ++n, undefined, so);
    if (k === 1) return d.addMember(g, 'mN' + ++n, users[r(users.length)], so);
    if (k === 2) return d.addMember(g, seat, users[r(users.length)], so);
    if (k === 3) return d.removeMember(g, seat, so);
    if (k === 4) return d.rebind(g, seat, users[r(users.length)], so);
    return d.setRelays(g, r(2) ? ['relay-1', 'relay-' + (2 + r(2))] : ['relay-' + (1 + r(3))], so);
  };
  for (let i = 0; i < o.steps; i++) {
    if (o.earlyBlock && i === (o.steps >> 1)) anna.block(a2, {}, a1); // blocco in fretta, senza frontiera
    const k = r(10);
    if (k < 3) { // anello onesto
      const d = r(2) ? a1 : a3;
      if (!o.concurrent) w.syncAll(H);
      honestLinks.push(regLink(d, d.state(g), undefined));
      if (!o.concurrent) w.syncAll(H);
    } else if (k < 7) { // anello del ladro
      w.syncAll(H); for (const d of H) w.sync(d, a2);
      const st = a2.state(g);
      const allLinks = [...a2.store.values()].filter((e) => e.h.family === 'registry' && (e.h.groupId === g || e.h.groupId === null)).map((e) => e.id).sort();
      const heads = st.heads.filter((x) => x !== tprev);
      const dm = r(4);
      const deps = dm === 0 ? [] : dm === 1 ? heads.slice(0, 16) : heads.filter(() => r(2)).slice(0, 16);
      const fork = r(5) === 0;
      const am = r(3);
      const auth = am === 0 ? st.path[st.path.length - 1] : am === 1 ? st.path[r(st.path.length)] : allLinks[r(allLinks.length)];
      const e = regLink(a2, st, { auth, deps, prev: fork ? frontier.id : tprev, detached: true });
      a2.add(e); if (!fork) tprev = e.id;
      thief.add(e.id);
      if (r(3) === 0) hidden.push(e);
      else a1.add(...[...a2.store.values()].filter((x) => thief.has(x.id) && !hidden.includes(x)));
    } else if (k < 8) { // il ladro rilascia ciò che teneva nascosto
      a1.add(...hidden.splice(0));
    } else { // contenuto onesto
      const d = r(2) ? b1 : c1;
      if (!o.concurrent || r(2)) w.syncAll(H);
      const st = d.state(g);
      const seat = [...st.seats.values()].find((s) => s.holder === d.user.userId)?.memberId;
      if (seat && st.currentMembers.includes(d.user.userId)) d.expense(g, seat, 100, { mA: 100 });
    }
  }
  a1.add(...hidden.splice(0));
  w.syncAll(H);
  const pre = new Replica(); w.sync(a1, pre); w.sync(a2, pre);
  const blk = anna.block(a2, { [g]: frontier.id }, a1); // blocco con la frontiera giusta
  const post = new Replica(); w.sync(pre, post); post.add(blk);
  return { g, pre, post, thief, honestLinks };
}
