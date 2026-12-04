import { expect, test } from 'vitest';
import { bal, trio } from './helpers.js';

test('una spesa divisa in tre e un pagamento confermato', () => {
  const { w, g, a1, b1, c1 } = trio();
  a1.expense(g, 'mA', 3000, { mA: 1000, mB: 1000, mC: 1000 });
  w.syncAll();
  expect(bal(c1, g)).toEqual({ mA: '2000', mB: '-1000', mC: '-1000' });
  const p = b1.pay(g, 'mB', 'mA', 1000);
  w.syncAll();
  expect(bal(c1, g).mB).toBe('-1000'); // non ancora confermato da chi riceve
  a1.confirm(g, p.id);
  w.syncAll();
  expect(bal(c1, g)).toEqual({ mA: '1000', mB: '0', mC: '-1000' });
  expect(c1.state(g).canonical()).toBe(b1.state(g).canonical());
});
