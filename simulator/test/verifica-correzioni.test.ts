import { describe, expect, test } from 'vitest';
import { H, canon } from '../src/core/hash.js';
import { checkpointBody, Phone } from '../src/sim/client.js';
import { SigningApp } from '../src/sim/keystore.js';
import { DAY, inviteMsg, LIMITS, MIN, SEC, listHash, type AccessList, type VirtualRelay } from '../src/sim/relay.js';
import type { Device } from '../src/sim/world.js';
import { entra, giro, ownChain, rete } from './rete.js';
import { trio } from './helpers.js';

const NOHASH = 'f'.repeat(32);
const sess = (d: Device, r: VirtualRelay) => r.session(d.deviceId, (m) => d.signRaw(m));
const cpDi = (r: VirtualRelay, auth: Device, target: Device, g: string) =>
  r.checkpoints(sess(auth, r), g).find((c) => c.device === target.deviceId);

/**
 * Audit "verifica delle correzioni" del 5 dicembre (audit/2026-12-05-verifica-correzioni.md): le prove dell'audit,
 * con il comportamento corretto. Ognuna falliva sul codice di 59e2f8a.
 */
describe('Verifica delle correzioni: NUOVO-01…10', () => {
  // NUOVO-01 [ALTA - Regressione T-05]
  test('NUOVO-01: un estraneo che mette Anna tra i "former" del proprio gruppo non legge la sua identità né scrive nella sua casella', () => {
    const t = rete();
    const zed = t.w.user('zed');
    const z1 = zed.addDevice();
    ownChain(t.w, z1);
    const pz = new Phone(z1, t.net);
    const g2 = z1.createGroup('mZ');
    expect(pz.publishList(g2).ok).toBe(true);
    const cur = t.r1.readList(sess(z1, t.r1), g2)!;

    // Caso A: solo former (senza Anna in users) -> legge già tutta la catena d'identità di Anna via exMate
    const lOnlyFormer: AccessList = {
      groupId: g2, relayId: t.r1.id, users: [zed.userId],
      counter: cur.counter + 1, prevHash: listHash(cur), fromLink: cur.fromLink,
      former: [t.anna.userId], signer: { kind: 'device', deviceId: z1.deviceId }, sig: '',
    };
    lOnlyFormer.sig = z1.signRaw(listHash(lOnlyFormer));
    expect(t.r1.publishList(lOnlyFormer).ok).toBe(true);
    const idOnlyFormer = t.r1.readIdentity(sess(z1, t.r1), t.anna.userId);

    // Caso B: users + former -> accede anche a reserve e postMailbox sulle caselle di Anna
    const cur2 = t.r1.readList(sess(z1, t.r1), g2)!;
    const l: AccessList = {
      groupId: g2, relayId: t.r1.id, users: [zed.userId, t.anna.userId],
      counter: cur2.counter + 1, prevHash: listHash(cur2), fromLink: cur2.fromLink,
      former: [t.anna.userId], signer: { kind: 'device', deviceId: z1.deviceId }, sig: '',
    };
    l.sig = z1.signRaw(listHash(l));
    expect(t.r1.publishList(l).ok).toBe(true);

    const idLeaked = t.r1.readIdentity(sess(z1, t.r1), t.anna.userId);
    const res = t.r1.reserve(sess(z1, t.r1), t.a2.deviceId, 1e12);
    const box = t.r1.postMailbox(sess(z1, t.r1), t.a1.deviceId, {
      groupId: t.g, sender: z1.deviceId, ttl: 30 * DAY, wraps: [t.a1.deviceId], event: z1.addDeviceEvent, nonce: 'n-t05-reg',
    });
    // "former" nella lista di un gruppo altrui non fa diventare compagni di gruppo: niente identità, prenotazioni, casella
    expect(idOnlyFormer.length).toBe(0);
    expect(idLeaked.length).toBe(0);
    expect(res.ok).toBe(false);
    expect(box.ok).toBe(false);
  });

  // NUOVO-02 [ALTA - Variante V7-07 / T-01 / RTC-01]
  test('NUOVO-02: chi rinnova la prenotazione senza mai mandare buste non tiene fuori chi vuole aiutare', () => {
    const t = rete();
    t.r1.withhold = (_env, reader) => reader === t.b2.deviceId;
    const e = t.a1.msg(t.g, 'messaggio nascosto');
    t.net.clock.advance(SEC); t.pa1.sync(t.g);
    t.net.clock.advance(SEC); t.pb2.sync(t.g);
    t.net.clock.advance(SEC); t.pa1.pull(t.g);
    expect(t.b2.store.has(e.id)).toBe(false);

    const cp = cpDi(t.r1, t.a1, t.b2, t.g)!;
    expect(t.r1.reserve(sess(t.c1, t.r1), t.b2.deviceId, cp.counter + 1).ok).toBe(true);
    let annaOk = 0;
    for (let s = 1; s <= 180 * 6; s++) {
      t.net.clock.advance(10 * SEC);
      if (s % 3 === 0) t.r1.reserve(sess(t.c1, t.r1), t.b2.deviceId, cp.counter + 1);
      if (s % 6 === 2) {
        const r = t.r1.reserve(sess(t.a1, t.r1), t.b2.deviceId, cp.counter);
        if (r.ok) annaOk++;
      }
    }
    const turn = (t.r1 as any).s.turns.get(t.b2.deviceId);
    expect(annaOk).toBeGreaterThan(0);
    expect(Object.keys(turn?.wanted ?? {}).length + annaOk).toBeGreaterThan(0);
  });

  // NUOVO-03 [MEDIA - S8 followInvite]
  test('NUOVO-03: un invito con un relay estraneo non fa pubblicare lì scheda, lista e identità; un invito di 10 anni è rifiutato', () => {
    const t = rete();
    const rogue = t.net.addRelay('relay-rogue');
    const lungo = t.pb1.invite(t.g, 3650);
    lungo.relays = ['relay-1', 'relay-rogue'];
    lungo.sig = t.b1.signRaw(inviteMsg(lungo));
    expect(t.pa1.followInvite(lungo)).toBe(false);

    const inv = t.pb1.invite(t.g, 7);
    inv.relays = ['relay-1', 'relay-rogue'];
    inv.sig = t.b1.signRaw(inviteMsg(inv));
    expect(t.pa1.followInvite(inv)).toBe(true);
    expect(t.a1.state(t.g).relays).toEqual(['relay-1']);
    t.pa1.sync(t.g);
    expect(rogue.card(t.g)).toBeUndefined();
    expect(rogue.list(t.g)).toBeUndefined();
    expect(rogue.readIdentity(sess(t.a1, rogue), t.anna.userId).length).toBe(0);
    // il relay del registro continua a funzionare come prima
    expect(t.r1.list(t.g)?.users).toEqual([t.anna.userId, t.bruno.userId, t.carla.userId].sort());
  });

  // NUOVO-04 [MEDIA - Variante RTC-03 / C3]
  test('NUOVO-04: un anello con un pezzo mancante firmato da un telefono bloccato del proprietario non congela il registro', () => {
    const t = rete();
    const buono = t.a2.msg(t.g, 'ultimo ok');
    giro(t.all, t.g, 2);
    t.anna.block(t.a2, { [t.g]: buono.id }, t.a1);
    giro(t.all, t.g, 2);

    const veleno = t.a2.addMember(t.g, 'mFantasma', undefined, { deps: [NOHASH] });
    t.b1.add(veleno); t.a1.add(veleno); t.c1.add(veleno);
    t.anna.annul(t.a1, t.g, veleno.id);
    t.r1.wipe();
    giro([t.pa1, t.pb1, t.pc1], t.g, 2);
    expect(t.a1.state(t.g).registryGaps).not.toContain('anelli del registro in attesa');
    expect(t.r1.list(t.g)).toBeDefined(); // il proprietario ha potuto rimettere la lista dopo il wipe
  });

  // NUOVO-05 [MEDIA di specifica - S7 historyStatus]
  test('NUOVO-05: una fonte con meno eventi ma diversi (radici o catena d\'identità con un blocco) fa dire "con lacune note"', () => {
    const t = rete();
    for (let i = 0; i < 129; i++) {
      const a = t.anna.rootAccept(t.a1, t.g, t.a1.state(t.g).path[0]);
      t.a1.add(a); t.b1.add(a); t.c1.add(a);
    }
    const soloAnna = t.anna.rootAccept(t.a1, t.g, t.a1.state(t.g).path[0]);
    const soloCarla1 = t.carla.rootAccept(t.c1, t.g, t.c1.state(t.g).path[0]);
    const soloCarla2 = t.carla.rootAccept(t.c1, t.g, t.c1.state(t.g).path[0]);
    t.a1.add(soloAnna); t.c1.add(soloCarla1, soloCarla2);
    t.pa1.publishCheckpoint(t.g); t.pc1.pull(t.g);
    expect(t.c1.store.has(soloAnna.id)).toBe(false);
    expect(t.pc1.historyStatus(t.g)).toBe('con lacune note');

    const t2 = rete();
    const b3 = t2.bruno.addDevice({ slot: 3 });
    const b4 = t2.bruno.addDevice({ slot: 4 });
    t2.c1.add(b3.addDeviceEvent, b4.addDeviceEvent);
    const blkB2 = t2.bruno.block(t2.b2, {});
    t2.a1.add(blkB2); t2.b1.add(blkB2);
    t2.r1.hiddenIdentity.add(blkB2.id);
    t2.pa1.publishCheckpoint(t2.g); t2.pc1.pull(t2.g);
    const cpA = [...(t2.pc1.cps.get(t2.g)?.values() ?? [])].find((c) => c.device === t2.a1.deviceId)!;
    const cIdC = [...t2.c1.store.values()].filter((e) => e.h.family === 'identity' && e.h.groupId === t2.bruno.userId).length;
    expect(t2.c1.store.has(blkB2.id)).toBe(false);
    expect(cpA.body.identity[t2.bruno.userId].count).toBeLessThan(cIdC);
    expect(t2.pc1.historyStatus(t2.g)).toBe('con lacune note');
  });

  // NUOVO-06 [BASSA - admit su 2 relay, tetto 20 membri, registryGaps]
  test('NUOVO-06a: con due relay e liste diverse, chi viene ammesso entra in tutti e due', () => {
    const t = rete();
    const r2 = t.net.addRelay('relay-2');
    const g2 = t.a1.createGroup('mA', { relays: ['relay-1', 'relay-2'] });
    t.pa1.publishList(g2); t.pa1.sync(g2);
    entra(g2, t.pa1, t.pb1, 'mB', t.w);
    entra(g2, t.pa1, t.pc1, 'mC', t.w);
    giro([t.pa1, t.pb1, t.pc1], g2, 2);
    t.a1.removeMember(g2, 'mC');
    t.r1.wipe();
    const dario = t.w.user('dario'); const d1 = dario.addDevice(); ownChain(t.w, d1);
    const pd = new Phone(d1, t.net);
    expect(pd.requestEntry(t.pa1.invite(g2)).ok).toBe(true);
    const req = t.pa1.pendingRequests(g2).find((r) => r.userId === dario.userId)!;
    t.pa1.admit(g2, req, 'mD');
    expect(t.r1.list(g2)?.users ?? []).toContain(dario.userId);
    expect(r2.list(g2)?.users ?? []).toContain(dario.userId);
  });

  test('NUOVO-06a-bis: a gruppo pieno (20 membri) l\'ingresso è rifiutato e lo si dice', () => {
    const t = rete();
    for (let i = 4; i <= 20; i++) {
      const u = t.w.user('u' + i); const d = u.addDevice(); ownChain(t.w, d);
      entra(t.g, t.pa1, new Phone(d, t.net), 'm' + i, t.w);
    }
    expect(t.a1.state(t.g).currentMembers.length).toBe(20);
    const u21 = t.w.user('u21'); const d21 = u21.addDevice(); ownChain(t.w, d21);
    expect(new Phone(d21, t.net).requestEntry(t.pa1.invite(t.g)).ok).toBe(true);
    const req = t.pa1.pendingRequests(t.g).find((r) => r.userId === u21.userId)!;
    const res = t.pa1.admit(t.g, req, 'm21');
    expect(res).toMatchObject({ ok: false, why: 'gruppo pieno' });
    expect(t.a1.state(t.g).seats.has('m21')).toBe(false); // non firma nemmeno l'AddMember
    expect(t.a1.state(t.g).currentMembers).not.toContain(u21.userId);
    expect(t.r1.list(t.g)!.users).not.toContain(u21.userId);
  });

  test('NUOVO-06b: con anelli del registro in attesa l\'ingresso non si firma', () => {
    const t = rete();
    const dario = t.w.user('dario'); const d1 = dario.addDevice(); ownChain(t.w, d1);
    expect(new Phone(d1, t.net).requestEntry(t.pa1.invite(t.g)).ok).toBe(true);
    const req = t.pa1.pendingRequests(t.g).find((r) => r.userId === dario.userId)!;
    t.a1.add(t.a2.addMember(t.g, 'mX', undefined, { deps: [NOHASH] }));
    expect(t.pa1.st(t.g).registryGaps.length).toBeGreaterThan(0);
    expect(t.pa1.admit(t.g, req, 'mD').ok).toBe(false);
    expect(t.a1.state(t.g).seats.has('mD')).toBe(false);
  });

  // NUOVO-07 [BASSA - Variante P-01.3 / B7-01]
  test('NUOVO-07: dopo l\'Annul del proprietario un tipo sconosciuto del ladro non chiede più di aggiornare l\'app', () => {
    const { w, g, anna, a1, a2, b1 } = trio();
    const buono = a2.msg(g, 'buono'); w.syncAll();
    const boh = a2.sign(g, 'registry', 'TipoFuturo', {}, []);
    const invalido = a2.msg(g, 'seq-sbagliato', { seq: (boh.h.seq ?? 0) + 99, prev: boh.id });
    w.syncAll();
    expect(b1.state(g).events.get(invalido.id)?.status).toBe('discarded');
    anna.block(a2, { [g]: invalido.id }, a1);
    anna.annul(a1, g, boh.id);
    w.syncAll();
    expect(b1.state(g).toUpdate).toEqual([]);
    expect(b1.state(g).registryGaps).toContain('frontiera di blocco mancante');

    anna.block(a2, { [g]: buono.id }, a1);
    w.syncAll();
    expect(b1.state(g).toUpdate).toEqual([]);
    expect(b1.state(g).registryGaps).toContain('frontiera di blocco mancante');
  });

  // NUOVO-08 [BASSA - Variante TEL-07 / E9]
  test('NUOVO-08: il processo che firma non parte in un gruppo creato male (che per le regole non esiste)', () => {
    const t = rete();
    const gBad = t.a1.createGroup('mA', { relays: [] });
    expect(t.a1.state(gBad).exists).toBe(false);
    expect(t.pa1.mayStartSigning(gBad)).toBe(false);
    const app = new SigningApp(t.pa1);
    app.enter(gBad);
    expect(() => app.sign(gBad, () => t.a1.msg(gBad, 'firmato su gruppo inesistente'))).toThrow();
  });

  // NUOVO-09 [BASSA - postMailbox ttl=1ms & clockSkew purge in requestEntry]
  test('NUOVO-09: una busta in casella dura almeno 7 giorni; una richiesta accettata nella tolleranza resta visibile al proprietario', () => {
    const t = rete();
    const rShort = t.r1.postMailbox(sess(t.c1, t.r1), t.b1.deviceId, {
      groupId: t.g, sender: t.c1.deviceId, ttl: 1, wraps: [t.b1.deviceId], event: t.c1.addDeviceEvent, nonce: 'ttl1ms',
    });
    expect(rShort.ok).toBe(false);

    const inv = t.pa1.invite(t.g, 7);
    const dario = t.w.user('dario'); const d1 = dario.addDevice({ slot: 1 }); ownChain(t.w, d1);
    t.net.clock.advance(7 * DAY + 2 * MIN);
    const reqRes = new Phone(d1, t.net).requestEntry(inv);
    expect(reqRes.ok).toBe(true);
    expect(t.pa1.pendingRequests(t.g).filter((r) => r.userId === dario.userId).length).toBe(1);
  });

  // NUOVO-10: nota sul testo (il limite di 64 KB si può superare con 28 telefoni con 64 testi cancellati ciascuno):
  // il relay rifiuta e il telefono avvisa; il riepilogo a pagine è già tra i lavori aperti
  test('NUOVO-10: 28 dispositivi x 64 noErasable superano 64KB e il relay rifiuta il riepilogo', () => {
    const t = rete();
    const body = checkpointBody(t.a1.store, t.g, t.a1.state(t.g));
    for (let i = 0; i < 28; i++) {
      const devId = H('dev-x', String(i));
      body.heads[devId] = [H('head-x', String(i))];
      body.noErasable[devId] = Array.from({ length: 64 }, (_, k) => H('ne', String(i), String(k)));
    }
    expect(canon(body).length).toBeGreaterThan(LIMITS.checkpointBytes);
    const mio = t.r1.checkpoints(sess(t.a1, t.r1), t.g).find((c) => c.device === t.a1.deviceId)!;
    const put = t.r1.putCheckpoint(sess(t.a1, t.r1), {
      groupId: t.g, device: t.a1.deviceId, counter: mio.counter + 1, at: t.net.clock.now, ttl: 90 * DAY, wraps: t.pa1.recipients(t.g), body,
    });
    expect(put).toMatchObject({ ok: false, why: 'checkpoint troppo grande' });
  });
});
