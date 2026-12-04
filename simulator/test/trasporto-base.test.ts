import { expect, test } from 'vitest';
import { rete, giro } from './rete.js';

test('il gruppo nasce, gli altri entrano con un invito e tutti finiscono con lo stesso stato passando solo dal relay', () => {
  const t = rete();
  const canon = t.all.map((p) => p.st(t.g).canonical());
  expect(new Set(canon).size).toBe(1);
  expect(t.pa1.st(t.g).currentMembers.length).toBe(3);
  const e = t.b1.expense(t.g, 'mB', 30, { mA: 10, mB: 10, mC: 10 });
  expect(t.pb1.delivery(t.g, e.id)).toMatchObject({ saved: true, replicated: false, reached: 0 });
  giro(t.all, t.g);
  expect(t.pb1.delivery(t.g, e.id)).toMatchObject({ replicated: true, reached: 4, total: 4, deliveredToAll: true });
  expect(t.pc1.st(t.g).balances.EUR).toEqual(t.pa1.st(t.g).balances.EUR);
  expect(t.pc1.historyStatus(t.g)).toBe('allineato a 2 fonti');
  expect(t.all.flatMap((p) => p.alerts)).toEqual([]);
});
