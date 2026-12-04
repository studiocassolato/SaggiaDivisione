// Difetti del protocollo 0.5 trovati costruendo il simulatore.
// Ogni test FISSA IL COMPORTAMENTO ATTUALE (quello che le regole scritte producono),
// così il giorno in cui la regola viene corretta il test cambia in modo visibile.
// Spiegazioni e proposte: docs/SIMULATORE_RISULTATI.md
import { expect, test } from 'vitest';
import { bal, suspended, trio, view } from './helpers.js';

test('R1 il ladro fa rifare una decisione; dopo il blocco la decisione rifatta e l\'originale si scontrano', () => {
  experiments.c3 = 'spec'; // la vecchia regola di spareggio della 0.5
  const { w, g, anna, a1, a2, c1 } = trio();
  const dario = w.user('dario'); const d1 = dario.addDevice();
  const frontier = a2.msg(g, 'ultimo evento vero di a2');
  w.syncAll();
  const head = a1.state(g).path.at(-1)!;
  // Anna aggiunge Dario. Il ladro (a2 rubato) scrive un anello "fratello" con eventId più basso.
  const first = a1.addMember(g, 'mD', dario);
  let t;
  for (let i = 0; ; i++) { t = a2.addMember(g, 'mT' + i, undefined, { auth: head, prev: frontier.id, deps: [], detached: true }); if (t.id < first.id) break; }
  a1.add(t); w.syncAll();
  expect(view(a1, g, first.id).registry).toBe('null'); // "da rifare"
  // Anna, avvisata, la rifà: l'anello nuovo sta sopra quello del ladro, che in quel momento è il ramo buono
  // (per rendere il test ripetibile si sceglie il caso in cui l'anello rifatto ha l'eventId più alto)
  let redo;
  for (;;) { redo = a1.addMember(g, 'mD', dario, { detached: true }); if (redo.id > first.id) break; a1.msg(g, '.'); }
  a1.add(redo); a1.last.set(g, redo);
  w.syncAll();
  expect(view(c1, g, redo.id).registry).toBe('link');
  const e = d1.expense(g, 'mD', 300, { mA: 300 }); // Dario comincia a usare il gruppo
  w.syncAll();
  expect(bal(c1, g)).toEqual({ mA: '-300', mD: '300' });
  // Anna blocca il telefono rubato con la frontiera giusta
  anna.block(a2, { [g]: frontier.id }, a1);
  w.syncAll();
  // L'anello del ladro diventa trasparente: `first` e `redo` risultano entrambi figli dello stesso
  // anello, cioè un fork tra due decisioni ONESTE prese una dopo l'altra. Una delle due è nulla.
  const st = c1.state(g);
  expect(st.nullLinks).toEqual([redo.id]);
  expect(st.seats.get('mD')!.holder).toBe(dario.userId); // le due decisioni erano identiche: il posto c'è
  // La spesa di Dario indicava `redo` come punto del registro: ora quel punto è nullo, la spesa viene
  // giudicata nel punto precedente, dove Dario non era ancora membro, e finisce in sospeso.
  expect(suspended(c1, g, e.id)).toBe('c');
  expect(bal(c1, g)).toEqual({});
  // Con le regole 0.6 sui posti, la conferma a mano toglie il sospeso ma la voce resta fuori dai conti:
  // nel punto in cui viene giudicata il posto mD non esisteva ancora. Va riscritta.
  c1.accept(g, e.id); w.syncAll();
  expect(suspended(a1, g, e.id)).toBe('');
  expect(bal(a1, g)).toEqual({});
});

// --- R1 trovato anche dalle partite a caso (partita numero 4581, ridotta dal programma a 12 mosse)
import { afterEach } from 'vitest';
import { experiments } from '../src/core/evaluate.js';
import { checkStory } from '../src/sim/invariants.js';
import { runStory } from '../src/sim/story.js';

afterEach(() => { experiments.c3 = 'knowledge'; });

const R1_MOVES = [
  { k: 13, a: 0, b: 0, c: 0, d: 0 }, // il telefono u01 del proprietario viene rubato
  { k: 21, a: 0, b: 0, c: 16, d: 21 }, // il ladro scrive una rimozione agganciata a un punto VECCHIO del registro
  { k: 0, a: 0, b: 0, c: 0, d: 0 },
  { k: 20, a: 0, b: 0, c: 0, d: 0 },
  { k: 20, a: 0, b: 0, c: 0, d: 0 },
  { k: 10, a: 0, b: 0, c: 0, d: 0 },
  { k: 11, a: 0, b: 0, c: 0, d: 0 },
  { k: 0, a: 0, b: 0, c: 0, d: 0 },
  { k: 0, a: 0, b: 0, c: 0, d: 0 },
  { k: 11, a: 0, b: 9, c: 0, d: 0 }, // l'altro telefono del proprietario riceve tutto
  { k: 20, a: 0, b: 0, c: 0, d: 0 },
  { k: 12, a: 0, b: 0, c: 0, d: 0 }, // il proprietario, onesto, aggiunge un posto: lo fa sopra l'anello del ladro
];

test('R1 (dalle partite a caso) con la vecchia regola (0.5): una decisione onesta resta nulla anche dopo il blocco', () => {
  experiments.c3 = 'spec'; // la vecchia regola di spareggio della 0.5
  const v = checkStory(runStory(R1_MOVES, { users: 3, thieves: true }));
  expect(v.some((x) => x.startsWith('DECISIONI'))).toBe(true);
});

test('R1 con la regola 0.6 ("chi sapeva viene dopo"): nessuna regola d\'oro si rompe', () => {
  experiments.c3 = 'knowledge';
  expect(checkStory(runStory(R1_MOVES, { users: 3, thieves: true }))).toEqual([]);
});

test('R1 con la regola 0.6: la decisione rifatta e l\'originale restano entrambe, niente va in sospeso', () => {
  experiments.c3 = 'knowledge';
  const { w, g, anna, a1, a2, c1 } = trio();
  const dario = w.user('dario'); const d1 = dario.addDevice();
  const frontier = a2.msg(g, 'ultimo evento vero di a2');
  w.syncAll();
  const head = a1.state(g).path.at(-1)!;
  const first = a1.addMember(g, 'mD', dario);
  let t;
  for (let i = 0; ; i++) { t = a2.addMember(g, 'mT' + i, undefined, { auth: head, prev: frontier.id, deps: [], detached: true }); if (t.id < first.id) break; }
  a1.add(t); w.syncAll();
  expect(view(a1, g, first.id).registry).toBe('null'); // prima del blocco il ladro vince ancora: limite dichiarato
  const redo = a1.addMember(g, 'mD', dario);
  w.syncAll();
  const e = d1.expense(g, 'mD', 300, { mA: 300 });
  anna.block(a2, { [g]: frontier.id }, a1);
  w.syncAll();
  const st = c1.state(g);
  expect(st.nullLinks).toEqual([]);
  expect(view(c1, g, first.id).registry).toBe('link');
  expect(view(c1, g, redo.id).registry).toBe('link');
  expect(view(c1, g, redo.id).effect).toBe(false); // il doppione è semplicemente senza effetto
  expect(suspended(c1, g, e.id)).toBe('');
  expect(bal(c1, g)).toEqual({ mA: '-300', mD: '300' });
});

// --- R1, caso peggiore: il ladro aggancia il suo anello all'INIZIO del registro
function worstCase() {
  const t0 = trio();
  const { w, g, anna, bruno, a1, a2, c1, addB } = t0;
  const spesa = c1.expense(g, 'mC', 900, { mA: 300, mB: 300, mC: 300 });
  const frontier = a2.msg(g, 'ultimo evento vero di a2');
  w.syncAll();
  const cg = a1.state(g).path[0];
  let t;
  for (let i = 0; ; i++) { t = a2.addMember(g, 'mT' + i, undefined, { auth: cg, prev: frontier.id, deps: [], detached: true }); if (t.id < addB.id) break; }
  a1.add(t); w.syncAll();
  // il ladro ha vinto: Bruno e Carla non risultano più membri. Anna, onesta, riammette Bruno.
  let redo;
  for (;;) { redo = a1.addMember(g, 'mB', bruno, { detached: true }); if (redo.id < addB.id) break; a1.msg(g, '.'); }
  a1.add(redo); a1.last.set(g, redo);
  anna.block(a2, { [g]: frontier.id }, a1); // e blocca il telefono rubato, con la frontiera giusta
  w.syncAll();
  return { ...t0, spesa, redo };
}

test('R1 caso peggiore, vecchia regola (0.5): dopo il blocco "giusto" tutto il registro originale resta nullo', () => {
  experiments.c3 = 'spec'; // la vecchia regola di spareggio della 0.5
  const { g, a1, c1, carla, spesa, addB, addC } = worstCase();
  const st = a1.state(g);
  expect(st.nullLinks.sort()).toEqual([addB.id, addC.id].sort());
  expect(st.currentMembers).not.toContain(carla.userId); // Carla non è più nel gruppo, e nessuno l'ha tolta
  expect(suspended(a1, g, spesa.id)).toBe('c'); // la sua spesa è in sospeso
  expect(bal(c1, g)).toEqual({});
});

test('R1 caso peggiore, regola 0.6: dopo il blocco tutto torna com\'era', () => {
  experiments.c3 = 'knowledge';
  const { g, a1, c1, carla, spesa } = worstCase();
  const st = a1.state(g);
  expect(st.nullLinks).toEqual([]);
  expect(st.currentMembers).toContain(carla.userId);
  expect(suspended(a1, g, spesa.id)).toBe('');
  expect(bal(c1, g)).toEqual({ mA: '-300', mB: '-300', mC: '600' });
});
