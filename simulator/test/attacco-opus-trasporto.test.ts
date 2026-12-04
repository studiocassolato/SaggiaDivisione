// Giro di attacco sul trasporto (4 dicembre 2026, sera). Ogni test fissa il comportamento CORRETTO: oggi fallisce.
import { describe, expect, test } from 'vitest';
import { DAY, MIN, SEC, type VirtualRelay } from '../src/sim/relay.js';
import type { Device } from '../src/sim/world.js';
import { giro, ownChain, rete } from './rete.js';
import { Phone } from '../src/sim/client.js';
import { H } from '../src/core/hash.js';
import type { Ev } from '../src/core/types.js';

type T = ReturnType<typeof rete>;
const sess = (d: Device, r: VirtualRelay) => r.session(d.deviceId, (m) => d.signRaw(m));
const cpDi = (t: T, d: Device) => t.r1.checkpoints(sess(t.a1, t.r1), t.g).find((c) => c.device === d.deviceId)!;

describe('T-01: prenotazione con contatore gonfiato blocca per sempre la casella', () => {
  test('Carla prenota b2 con un contatore enorme e tace: dopo un giorno gli onesti devono poter rispondere', () => {
    const t = rete();
    t.r1.withhold = (_env, reader) => reader === t.b2.deviceId;
    const e = t.a1.msg(t.g, 'nascosto a b2');
    t.net.clock.advance(SEC); t.pa1.sync(t.g);
    t.net.clock.advance(SEC); t.pb2.sync(t.g);
    t.net.clock.advance(SEC); t.pa1.pull(t.g);
    expect(t.b2.store.has(e.id)).toBe(false);
    // attacco: una sola chiamata, poi silenzio
    expect(t.r1.reserve(sess(t.c1, t.r1), t.b2.deviceId, cpDi(t, t.b2).counter + 1e12).ok).toBe(true);
    t.net.clock.advance(DAY);
    // oggi: "richiesta più vecchia di quella in corso" per sempre, anche se Carla tace da un giorno
    expect(t.r1.reserve(sess(t.a1, t.r1), t.b2.deviceId, cpDi(t, t.b2).counter)).toMatchObject({ ok: true });
  });

  test('stesso attacco, da capo a fondo: b2 non riceve mai più l\'evento', () => {
    const t = rete();
    t.r1.withhold = (_env, reader) => reader === t.b2.deviceId;
    const e = t.a1.msg(t.g, 'nascosto a b2');
    t.net.clock.advance(SEC); t.pa1.sync(t.g);
    t.net.clock.advance(SEC); t.pb2.sync(t.g);
    t.net.clock.advance(SEC); t.pa1.pull(t.g);
    t.r1.reserve(sess(t.c1, t.r1), t.b2.deviceId, 1e12);
    for (let i = 0; i < 20; i++) { t.net.clock.advance(10 * MIN); giro(t.all, t.g, 1); }
    expect(t.b2.store.get(e.id)?.erasable).toBe('nascosto a b2');
  });
});

describe('T-02: catena d\'identità senza limite con coppie AddDevice+BlockDevice', () => {
  test('in 30 giorni un utente (anche ex membro) non deposita più di 8 AddDevice nuovi', () => {
    const t = rete();
    // Carla esce dal gruppo: resta "ex membro" e può ancora depositare
    expect(t.pa1.publishList(t.g, { users: [t.anna.userId, t.bruno.userId], confirmRemovals: true }).ok).toBe(true);
    let accepted = 0;
    for (let i = 0; i < 100; i++) {
      const d = t.carla.addDevice({ slot: 3 });
      if (!t.r1.depositIdentity(d.addDeviceEvent).ok) break;
      accepted++;
      expect(t.r1.depositIdentity(t.carla.block(d, {})).ok).toBe(true);
    }
    // e Anna/Bruno leggono (e si portano sul telefono) tutta la catena
    const letti = t.r1.readIdentity(sess(t.a1, t.r1), t.carla.userId).length;
    expect(accepted, `eventi della catena di Carla letti da Anna: ${letti}`).toBeLessThanOrEqual(8);
  });
});

describe('T-03: un ex membro riempie il relay di manifest (dispositivi usa-e-getta di T-02)', () => {
  test('in 30 giorni un ex membro non conserva più di 8 dispositivi di manifest da 16 KB sul relay', () => {
    const t = rete();
    expect(t.pa1.publishList(t.g, { users: [t.anna.userId, t.bruno.userId], confirmRemovals: true }).ok).toBe(true);
    const groups = Array.from({ length: 150 }, (_, i) => ({ groupId: 'g' + i, relays: ['relay-1'] }));
    let stored = 0;
    for (let i = 0; i < 60; i++) {
      const d = t.carla.addDevice({ slot: 3 });
      if (!t.r1.depositIdentity(d.addDeviceEvent).ok) break;
      const nonce = t.r1.challenge();
      const r = t.r1.putManifest({ user: t.carla.userId, device: d.deviceId, counter: 1, groups, recipients: [], writtenAt: 0 }, { nonce, sig: d.signRaw(H('challenge', t.r1.id, nonce)) });
      if (r.ok) stored++;
      t.r1.depositIdentity(t.carla.block(d, {}));
    }
    const kept = ((t.r1 as any).s.manifests.get(t.carla.userId) as Map<string, unknown>).size;
    expect(kept, `manifest conservati: ${kept}, ${stored} nuovi`).toBeLessThanOrEqual(8 + 1);
  });
});

describe('T-04: dopo nove testi mancanti, i MESSAGGI successivi dello stesso autore', () => {
  const strip = (e: Ev): Ev => ({ id: e.id, h: e.h, sig: e.sig });
  test('risultano replicati e nessuno li rispedisce a ogni giro', () => {
    const t = rete();
    for (let i = 0; i < 9; i++) { const m = t.b1.msg(t.g, 'vuoto ' + i); t.b1.store.set(m.id, strip(m)); }
    const dopo: Ev[] = [];
    for (let i = 0; i < 5; i++) dopo.push(t.b1.msg(t.g, 'dopo ' + i));
    giro(t.all, t.g, 4);
    expect(t.pa1.st(t.g).events.get(dopo[4].id)?.status).toBe('evaluated');
    expect(t.a1.store.get(dopo[4].id)?.erasable).toBe('dopo 4');
    let rispedite = 0;
    for (let k = 0; k < 3; k++) { t.net.clock.advance(MIN); for (const p of t.all) { p.pull(t.g); p.publishCheckpoint(t.g); rispedite += p.help(t.g); } }
    const rep = t.pb1.delivery(t.g, dopo[4].id);
    expect({ rispedite, replicated: rep.replicated }).toEqual({ rispedite: 0, replicated: true });
  });
});

describe('T-05: un estraneo mette Anna nella lista di un PROPRIO gruppo sullo stesso relay', () => {
  function zed(t: T) {
    const z = t.w.user('zed'); const z1 = z.addDevice(); ownChain(t.w, z1);
    const pz = new Phone(z1, t.net);
    const g2 = z1.createGroup('z');
    expect(pz.publishList(g2).ok).toBe(true);
    expect(pz.publishList(g2, { users: [z.userId, t.anna.userId] }).ok).toBe(true); // nessun consenso di Anna
    return { z, z1, pz, g2 };
  }
  test('S0: non legge la catena d\'identità di Anna ("nessun altro la legge")', () => {
    const t = rete();
    const { z1 } = zed(t);
    expect(t.r1.readIdentity(sess(z1, t.r1), t.anna.userId)).toEqual([]);
  });
  test('S7: non prenota (e non blocca per sempre) la risposta al telefono di Anna nel gruppo di Anna', () => {
    const t = rete();
    const { z1 } = zed(t);
    expect(t.r1.reserve(sess(z1, t.r1), t.a2.deviceId, 1e12).ok).toBe(false);
  });
  test('S7: non scrive nella casella dei telefoni di Anna', () => {
    const t = rete();
    const { z1 } = zed(t);
    const env = { groupId: t.g, sender: z1.deviceId, expiresAt: t.net.clock.now + 30 * DAY, wraps: [t.a1.deviceId], event: z1.addDeviceEvent, nonce: 'zz' };
    expect(t.r1.postMailbox(sess(z1, t.r1), t.a1.deviceId, env).ok).toBe(false);
  });
});
