// Gruppo standard MESSO IN RETE: niente copie magiche tra telefoni, tutto passa dal relay finto.
// Anna (proprietaria, 2 telefoni), Bruno (2), Carla (1). Bruno e Carla entrano con un invito (S8).
import { Net, Phone } from '../src/sim/client.js';
import { SEC } from '../src/sim/relay.js';
import { World, type Device, type User } from '../src/sim/world.js';

/** un telefono nuovo conosce la catena d'identità del proprio utente (l'ha letta dal relay o dal QR, §12) */
export function ownChain(w: World, d: Device) { for (const e of w.identity) if (e.h.groupId === d.user.userId) d.add(e); }
export const giro = (phones: Phone[], g: string, n = 3) => { for (let i = 0; i < n; i++) for (const p of phones) { p.net.clock.advance(SEC); p.sync(g); } };

export function entra(g: string, owner: Phone, newcomer: Phone, memberId: string, w: World) {
  const inv = owner.invite(g);
  const res = newcomer.requestEntry(inv);
  if (!res.ok) throw new Error('richiesta rifiutata: ' + res.why);
  const req = owner.pendingRequests(g).find((r) => r.userId === newcomer.user.userId)!;
  if (req.code !== newcomer.code) throw new Error('codice diverso');
  owner.admit(g, req, memberId, newcomer.user);
  return inv;
}

export function rete(o: { soloAnna?: boolean } = {}) {
  const w = new World();
  const net = new Net();
  const r1 = net.addRelay('relay-1'); // il relay del gruppo: NON è nell'elenco iniziale dell'app
  const boot = net.addRelay('boot', { open: true, bootstrap: true }); // relay dell'elenco iniziale: accetta identità e manifest di chiunque
  const anna = w.user('anna'), bruno = w.user('bruno'), carla = w.user('carla');
  const a1 = anna.addDevice({ slot: 1 }), a2 = anna.addDevice({ slot: 2 });
  const b1 = bruno.addDevice({ slot: 1 }), b2 = bruno.addDevice({ slot: 2 });
  const c1 = carla.addDevice({ slot: 1 });
  for (const d of w.devices) ownChain(w, d);
  const [pa1, pa2, pb1, pb2, pc1] = [a1, a2, b1, b2, c1].map((d) => new Phone(d, net));
  const g = a1.createGroup('mA');
  const first = pa1.publishList(g);
  if (!first.ok) throw new Error('prima lista rifiutata: ' + first.why);
  pa1.sync(g);
  pa2.hints.set(g, ['relay-1']); // il secondo telefono di Anna sa del gruppo dal manifest (S9)
  const all = [pa1, pa2, pb1, pb2, pc1];
  if (!o.soloAnna) {
    entra(g, pa1, pb1, 'mB', w);
    entra(g, pa1, pc1, 'mC', w);
    pb2.hints.set(g, ['relay-1']);
    giro(all, g);
  } else giro([pa1, pa2], g);
  for (const p of o.soloAnna ? [pa1, pa2] : all) p.writeManifest([g]); // ognuno scrive il proprio elenco dei gruppi (S9)
  net.clock.advance(60 * SEC);
  return { w, net, r1, boot, g, anna, bruno, carla, a1, a2, b1, b2, c1, pa1, pa2, pb1, pb2, pc1, all };
}
export type { Device, User, Phone };
