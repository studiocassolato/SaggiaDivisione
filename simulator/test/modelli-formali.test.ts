// Risultati dei modelli formali in formal/ (rami formal/tla e formal/crypto), rifatti nel simulatore con il
// comportamento corretto. Decisioni nel §13 di reviews/2026-12-04-protocol-v0.7-review-decisioni.md.
import { describe, expect, test } from 'vitest';
import { Phone } from '../src/sim/client.js';
import { DAY, SEC, entryMsg, type VirtualRelay } from '../src/sim/relay.js';
import type { Device } from '../src/sim/world.js';
import { trio } from './helpers.js';
import { giro, ownChain, rete } from './rete.js';

const NOHASH = 'f'.repeat(32);
const sess = (d: Device, r: VirtualRelay) => r.session(d.deviceId, (m) => d.signRaw(m));

describe('TLA+ S4: un telefono rubato della proprietaria non ferma il registro per sempre', () => {
  for (const veleno of ['auth', 'deps'] as const) {
    test(`veleno in ${veleno}: dopo il blocco la lacuna sparisce e Anna rimuove Bruno`, () => {
      const { w, g, anna, a1, a2, b1, c1 } = trio();
      const creaGruppo = a1.state(g).path[0];
      const avv = veleno === 'auth' ? a2.addMember(g, 'mD', undefined, { auth: NOHASH, deps: [] }) : a2.addMember(g, 'mD', undefined, { deps: [NOHASH] });
      w.syncAll();
      expect(a1.state(g).events.get(avv.id)!.status).toBe('pending');
      anna.block(a2, { [g]: creaGruppo }, a1); w.syncAll();
      for (const d of [a1, b1, c1]) expect(d.state(g).registryGaps).toEqual([]);
      a1.removeMember(g, 'mB'); w.syncAll();
      expect(c1.state(g).currentMembers).not.toContain(b1.user.userId);
    });
  }

  test('in rete: anche se il relay perde i dati, il gruppo si riprende dopo il blocco', () => {
    const t = rete();
    const rimasti = [t.pa1, t.pb1, t.pb2, t.pc1];
    t.a2.addMember(t.g, 'mD', undefined, { auth: NOHASH, deps: [] });
    giro(t.all, t.g);
    t.anna.block(t.a2, { [t.g]: t.a1.state(t.g).path[0] }, t.a1);
    giro(rimasti, t.g);
    expect(t.a1.state(t.g).registryGaps).toEqual([]);
    t.r1.wipe();
    giro(rimasti, t.g, 6);
    expect(t.r1.list(t.g)).toBeDefined();
    const spesa = t.b1.expense(t.g, 'mB', 10, { mC: 10 });
    giro(rimasti, t.g, 6);
    expect(t.c1.store.has(spesa.id) && t.a1.store.has(spesa.id)).toBe(true);
  });
});

describe('Tamarin N3: i blocchi viaggiano con gli eventi', () => {
  test('un telefono a cui il relay nasconde il blocco non rispedisce eventi nuovi al telefono bloccato', () => {
    const t = rete();
    const blk = t.bruno.block(t.b2, {}, t.b1);
    t.r1.hiddenIdentity.add(blk.id); // il relay nasconde il blocco a tutti...
    t.r1.dropMailbox = (env) => env.event.id === blk.id; // ...e lo fa sparire dalle caselle
    t.a1.add(blk); // Anna lo sa
    t.net.clock.advance(SEC); t.pa1.sync(t.g);
    const e = t.a1.msg(t.g, 'scritto sapendo del blocco');
    t.net.clock.advance(SEC); t.pa1.sync(t.g);
    t.net.clock.advance(SEC); t.pc1.sync(t.g);
    expect(t.c1.store.has(e.id)).toBe(true);
    expect(t.c1.store.has(blk.id)).toBe(true); // arrivato dentro la busta di Anna
    for (let i = 0; i < 4; i++) { t.net.clock.advance(40 * SEC); t.pb2.sync(t.g); t.net.clock.advance(SEC); t.pc1.sync(t.g); }
    expect(t.b2.store.has(e.id)).toBe(false);
  });

  test('un blocco falso dentro una busta non viene applicato', () => {
    const t = rete();
    const blk = t.bruno.block(t.b2, {}, t.b1);
    const falso = { ...blk, sig: 'firma-falsa' };
    t.b1.store.delete(blk.id);
    const e = t.a1.msg(t.g, 'x');
    const env = { groupId: t.g, sender: t.a1.deviceId, ttl: 30 * DAY, wraps: [t.c1.deviceId], event: e, blocks: [falso], nonce: 'n-falso' };
    expect(t.r1.postMailbox(sess(t.a1, t.r1), t.c1.deviceId, env).ok).toBe(true);
    t.net.clock.advance(SEC); t.pc1.pull(t.g);
    expect(t.c1.store.has(e.id)).toBe(true);
    expect(t.c1.store.has(blk.id)).toBe(false);
  });
});

describe('Tamarin modello 2 (RTC-20): il telefono del proprietario verifica da sé la richiesta d\'ingresso', () => {
  const nuovo = (t: ReturnType<typeof rete>, nome = 'dario') => { const u = t.w.user(nome); const d = u.addDevice(); ownChain(t.w, d); return { u, d, p: new Phone(d, t.net) }; };

  test('caso normale: la richiesta firmata passa', () => {
    const t = rete();
    const { u, p } = nuovo(t);
    expect(p.requestEntry(t.pa1.invite(t.g)).ok).toBe(true);
    const req = t.pa1.pendingRequests(t.g).find((r) => r.userId === u.userId)!;
    expect(req.sig).toBeDefined();
    expect(t.pa1.admit(t.g, req, 'mD').ok).toBe(true);
    expect(t.a1.state(t.g).currentMembers).toContain(u.userId);
  });

  test('una richiesta inventata dal relay, senza firma di chi entra, non compare e non si ammette', () => {
    const t = rete();
    const { u, d, p } = nuovo(t);
    expect(p.requestEntry(t.pa1.invite(t.g)).ok).toBe(true);
    const vera = (t.r1 as any).s.requests.find((r: any) => r.userId === u.userId);
    vera.sig = undefined; // il relay toglie la firma (o se la inventa)
    expect(t.pa1.pendingRequests(t.g).some((r) => r.userId === u.userId)).toBe(false);
    expect(t.pa1.admit(t.g, { ...vera, deviceId: d.deviceId }, 'mD').ok).toBe(false);
  });

  test('invito firmato da un ex membro con le sue vecchie chiavi: rifiutato dal telefono del proprietario', () => {
    const t = rete();
    const inv = t.pc1.invite(t.g);
    t.a1.removeMember(t.g, 'mC');
    const { u, d } = nuovo(t);
    // il relay ostile mostra la richiesta come se fosse buona (con la firma vera di chi entra)
    const req = { groupId: t.g, inviteId: inv.id, inviter: t.carla.userId, userId: u.userId, deviceId: d.deviceId, expiresAt: inv.expiresAt, invite: inv, sig: d.signRaw(entryMsg(inv, u.userId, d.deviceId)) };
    (t.r1 as any).s.requests.push(req);
    for (const e of t.w.identity) if (e.h.groupId === u.userId) t.r1.depositIdentity(e, true, [e]);
    expect(t.pa1.pendingRequests(t.g).some((r) => r.userId === u.userId)).toBe(false);
    expect(t.pa1.admit(t.g, req, 'mD').ok).toBe(false);
  });

  test('invito di un altro gruppo di Anna: rifiutato', () => {
    const t = rete();
    const g2 = t.a1.createGroup('mA', { relays: ['relay-1'] });
    t.pa1.publishList(g2);
    const inv2 = t.pa1.invite(g2);
    const { u, d } = nuovo(t);
    const inv = inv2; // invito valido e firmato da Anna, ma per g2
    const req = { groupId: t.g, inviteId: inv.id, inviter: t.anna.userId, userId: u.userId, deviceId: d.deviceId, expiresAt: inv.expiresAt, invite: inv, sig: d.signRaw(entryMsg(inv, u.userId, d.deviceId)) };
    (t.r1 as any).s.requests.push(req);
    expect(t.pa1.pendingRequests(t.g).some((r) => r.userId === u.userId)).toBe(false);
    expect(t.pa1.admit(t.g, req, 'mD').ok).toBe(false);
  });
});
