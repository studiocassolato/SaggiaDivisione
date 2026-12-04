import { World, type Device, type User } from '../src/sim/world.js';

/** Gruppo standard: Anna (proprietaria, 2 telefoni), Bruno (2 telefoni), Carla (1). Posti mA, mB, mC. */
export function trio() {
  const w = new World();
  const anna = w.user('anna'), bruno = w.user('bruno'), carla = w.user('carla');
  const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 });
  const b1 = bruno.addDevice({ slot: 1 }), b2 = bruno.addDevice({ slot: 2 });
  const c1 = carla.addDevice({ slot: 1 });
  const g = a1.createGroup('mA');
  const addB = a1.addMember(g, 'mB', bruno);
  const addC = a1.addMember(g, 'mC', carla);
  w.syncAll();
  return { w, g, anna, bruno, carla, a1, a2, b1, b2, c1, addB, addC };
}
export const bal = (d: Device, g: string, cur = 'EUR') => d.state(g).balances[cur] ?? {};
export const view = (d: Device, g: string, id: string) => d.state(g).events.get(id)!;
export const suspended = (d: Device, g: string, id: string) => (view(d, g, id).activeReasons ?? []).join('');
export type { Device, User };
