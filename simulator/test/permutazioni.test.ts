// "Stesso insieme, stesso stato, in ogni ordine di arrivo": una storia piccola ma cattiva
// (conflitto, pagamento doppio, rimozione, blocco) consegnata in TUTTI gli ordini possibili.
import { expect, test } from 'vitest';
import { evaluate } from '../src/core/evaluate.js';
import { zeroSum } from '../src/sim/invariants.js';
import type { Ev } from '../src/core/types.js';
import { trio } from './helpers.js';

function* permutations<T>(xs: T[]): Generator<T[]> {
  if (xs.length <= 1) { yield xs; return; }
  for (let i = 0; i < xs.length; i++) for (const p of permutations([...xs.slice(0, i), ...xs.slice(i + 1)])) yield [xs[i], ...p];
}

test('7 eventi in tutti i 5040 ordini di arrivo: stato finale identico, conti sempre a zero', () => {
  const { w, g, bruno, a1, b1, b2, c1 } = trio();
  const base = [...c1.store.values()];
  const x = a1.expense(g, 'mA', 300, { mB: 150, mC: 150 });
  w.syncAll();
  const evs: Ev[] = [
    x,
    b1.editExpense(g, [x.id], 'mA', 400, { mB: 400 }),
    c1.editExpense(g, [x.id], 'mA', 500, { mC: 500 }),
    b2.pay(g, 'mB', 'mA', 150),
    a1.pay(g, 'mB', 'mA', 150),
    a1.removeMember(g, 'mC'),
    bruno.block(b2, {}),
  ];
  const expected = evaluate([...base, ...evs], g).canonical();
  let n = 0;
  for (const p of permutations(evs)) {
    const got: Ev[] = [...base];
    for (const e of p) { got.push(e); expect(zeroSum(evaluate(got, g))).toEqual([]); }
    expect(evaluate(got, g).canonical()).toBe(expected);
    n++;
  }
  expect(n).toBe(5040);
}, 120000);
